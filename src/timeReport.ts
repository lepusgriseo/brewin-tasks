// The time report, drawn the same in two places: the Time pane (timeView.ts) and the dashboard's
// ⏱ Time view. Four tabs over a week, month or year (so far):
//   Planned vs actual — tasks against their estimates, events against their booked time, projects
//     against their budgets (else their tasks' estimates); the furthest over; time logged unplanned.
//   Time — where the hours went, by event category; focus sessions on tasks and projects count under
//     the focus category.
//   Completion — what got done, and when.
//   Focus — the focus time on tasks, events and projects, split by project or context.

import type { WorkspaceLeaf } from "obsidian";
import { nowMinutes, todayISO } from "./dates";
import { categoryColor } from "./settings";
import { renderColumns, renderPlanBars, renderTimeBars, renderValueBars, renderWeekTrend } from "./timeBars";
import { completionInsight, estimateInsight, focusInsight } from "./insights";
import { minutesText, TimeSession } from "./timeTrack";
import { FocusBy, focusSplit, focusTotals, FocusTask, NONE, OTHER, stackedFocus } from "./focusSplit";
import { renderFocusSplit, renderStackedColumns } from "./focusChart";
import { formatDuration, grandTotalMinutes, periodRange, timeBudget, totalsByCategory, weeklyTotals } from "./timeTracking";
import { planVsActual, sessionsAsEvents, sessionsInRange, Trackable, TrackKind } from "./tracking";
import { pressable } from "./a11y";
import type BrewinTasksPlugin from "./main";

export type Period = "week" | "month" | "year";
type Tab = "plan" | "time" | "completion" | "focus";
const TABS: [Tab, string][] = [
  ["plan", "Planned vs actual"],
  ["time", "Time"],
  ["completion", "Completion"],
  ["focus", "Focus"],
];
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const KIND_LABEL: Record<TrackKind, string> = { task: "Tasks", event: "Events", project: "Projects" };
const KIND_PLAN: Record<TrackKind, string> = { task: "estimated", event: "booked", project: "budgeted" };

/**
 * What the Time tab totals over a stretch: events by category, and focus sessions on tasks and projects
 * under the focus category. The calendar's time row reads the same, so the two never disagree.
 */
export function timeTotals(plugin: BrewinTasksPlugin, items: Trackable[], from: string, to: string, projected: boolean) {
  const s = plugin.settings;
  const category = s.timerCategory.trim() || "Focus";
  // Sessions on an event are inside the event's own booked time, so only tasks' and projects' count.
  const sessions = sessionsInRange(items.filter((i) => i.kind !== "event"), from, to, plugin.events.filedSessions());
  const events = [...plugin.events.getEvents(), ...sessionsAsEvents(sessions, category)];
  const budget = timeBudget(events, from, to, s.trackedDayHours * 60, projected ? nowMinutes() : undefined);
  const totals = s.showUnallocated ? budget.totals : totalsByCategory(events, from, to);
  return { events, budget, totals };
}

export class TimeReport {
  period: Period = "week";
  tab: Tab = "plan";
  /** The Focus tab splits its time by project or by context. */
  focusBy: FocusBy = "project";

  constructor(private plugin: BrewinTasksPlugin, private redraw: () => void, private leaf: () => WorkspaceLeaf | null = () => null) {}

  render(root: HTMLElement): void {
    root.addClass("brewin-time");
    // A *tracking* report counts time that has actually elapsed — recurring events would
    // otherwise project weeks of future occurrences into the total. So the range stops at today.
    const today = todayISO();
    const period = periodRange(this.period, today);
    const from = period.from;
    const to = period.to > today ? today : period.to;
    const projected = period.to > today;

    // ── Toolbar: period switch ──
    const bar = root.createDiv({ cls: "brewin-toolbar" });
    const seg = bar.createDiv({ cls: "brewin-cal-seg" });
    (["week", "month", "year"] as Period[]).forEach((p) => {
      const b = seg.createEl("button", {
        text: p[0].toUpperCase() + p.slice(1),
        cls: this.period === p ? "active" : "",
        attr: { "aria-pressed": String(this.period === p), "data-focus": `period:${p}` },
      });
      b.addEventListener("click", () => {
        this.period = p;
        this.redraw();
      });
    });
    bar.createEl("button", { text: "⟳", attr: { "aria-label": "Refresh the report", "data-focus": "refresh" } }).addEventListener("click", () => this.redraw());

    // ── Tabs ──
    const tabs = root.createDiv({ cls: "brewin-cal-seg brewin-time-tabs", attr: { role: "tablist" } });
    for (const [id, label] of TABS) {
      const b = tabs.createEl("button", { text: label, cls: this.tab === id ? "active" : "", attr: { role: "tab", "aria-selected": String(this.tab === id), "data-focus": `tab:${id}` } });
      b.addEventListener("click", () => {
        this.tab = id;
        this.redraw();
      });
    }
    root.createDiv({ cls: "brewin-time-range", text: `${from} → ${to}${projected ? " (so far)" : ""}` });

    const items = this.plugin.trackables();
    if (this.tab === "plan") return this.renderPlan(root, items, from, to);
    if (this.tab === "time") return this.renderTime(root, items, from, to, projected);
    if (this.tab === "completion") return this.renderCompletion(root, from, to);
    return this.renderFocus(root, items, from, to, today);
  }

  private hero(root: HTMLElement, num: string, cap: string): void {
    const h = root.createDiv({ cls: "brewin-time-hero" });
    h.createDiv({ cls: "brewin-time-hero-num", text: num });
    h.createDiv({ cls: "brewin-time-hero-cap", text: cap });
  }

  private sub(root: HTMLElement, text: string): void {
    root.createDiv({ cls: "brewin-tb-subhead", text });
  }

  /** Planned vs actual: the headline ratio, each kind's pair of bars, projects, categories, the furthest over. */
  private renderPlan(root: HTMLElement, items: Trackable[], from: string, to: string): void {
    const r = planVsActual(items, from, to);
    const kinds = (["task", "event", "project"] as TrackKind[]).filter((k) => r.byKind[k].count || r.byKind[k].unplanned);
    if (!kinds.length) {
      root.createDiv({ cls: "brewin-tb-empty", text: `No time logged this ${this.period}. ▶ on a task, an event in Today's ⏰ Timed, or a project starts its clock.` });
      return;
    }
    // The headline: tasks and events together (projects contain their tasks, so they'd count twice).
    const planned = r.byKind.task.planned + r.byKind.event.planned;
    const actual = r.byKind.task.actual + r.byKind.event.actual;
    if (planned) {
      const m = actual / planned;
      this.hero(root, `×${m.toFixed(2)}`, m > 1.05 ? `took ${Math.round((m - 1) * 100)}% longer than planned` : m < 0.95 ? `took ${Math.round((1 - m) * 100)}% less time than planned` : "took about as long as planned");
      root.createDiv({ cls: "brewin-time-range", text: `${minutesText(actual)} logged against ${minutesText(planned)} planned, on the tasks and events worked on this ${this.period}.` });
    } else {
      const loose = kinds.reduce((n, k) => n + r.byKind[k].unplanned, 0);
      this.hero(root, minutesText(loose), `logged this ${this.period}, none of it planned`);
    }

    this.sub(root, "By kind");
    renderPlanBars(
      root,
      kinds
        .filter((k) => r.byKind[k].count)
        .map((k) => {
          const b = r.byKind[k];
          return { label: `${KIND_LABEL[k]} · ${b.count}`, planned: b.planned, actual: b.actual, text: `${minutesText(b.actual)} / ${minutesText(b.planned)} ${KIND_PLAN[k]}` };
        })
    );
    const loose = kinds.filter((k) => r.byKind[k].unplanned).map((k) => `${KIND_LABEL[k].toLowerCase()} ${minutesText(r.byKind[k].unplanned)}`);
    if (loose.length) root.createDiv({ cls: "brewin-tb-foot", text: `Logged with nothing planned: ${loose.join(" · ")}. Give tasks an estimate and projects a budget to compare them.` });

    if (r.projects.length) {
      this.sub(root, "Projects");
      renderPlanBars(
        root,
        r.projects.map((p) => ({
          label: p.title,
          planned: p.planned ?? 0,
          actual: p.actual,
          text: p.planned ? `${minutesText(p.actual)} / ${minutesText(p.planned)}${p.budget ? "" : " est."}` : `${minutesText(p.actual)} in all · no budget`,
          aria: `${p.title}: ${minutesText(p.actual)} logged in all, ${minutesText(p.period)} this ${this.period}${p.budget ? `, budget ${minutesText(p.budget)}` : ""}${p.estimates ? `, tasks estimated ${minutesText(p.estimates)}` : ""}`,
          onClick: () => void this.plugin.openProjectTab(p.path),
        }))
      );
    }
    if (r.categories.length) {
      this.sub(root, "Events by category");
      renderPlanBars(
        root,
        r.categories.map((c) => ({ label: c.category, planned: c.planned, actual: c.actual, text: `${minutesText(c.actual)} / ${minutesText(c.planned)} booked`, color: categoryColor(this.plugin.settings, c.category) }))
      );
    }
    if (r.over.length) {
      this.sub(root, "Furthest over");
      renderValueBars(root, r.over.map((o) => ({ label: `${o.kind === "event" ? "▮ " : ""}${o.title}`, value: o.ratio, text: `${minutesText(o.planned ?? 0)} → ${minutesText(o.actual)}`, aria: `${o.title}: planned ${minutesText(o.planned ?? 0)}, took ${minutesText(o.actual)}` })));
    }
    // Finished tasks only, as the old Estimates tab had them: how far off, by context.
    const e = estimateInsight(this.plugin.store.getTasks(), from, to);
    if (e.byContext.length) {
      this.sub(root, "Finished tasks by context");
      renderValueBars(root, e.byContext.map((c) => ({ label: `@${c.context}`, value: c.median, text: `×${c.median.toFixed(2)} · ${c.count}` })));
    }
    root.createDiv({
      cls: "brewin-tb-foot",
      text: "A task, a one-off event and a project are compared on everything logged on them; a repeating event on this period's occurrences. A project's plan is its budget, else its tasks' estimates.",
    });
  }

  /** Where the hours went: events by category, and focus sessions on tasks and projects under the focus category. */
  private renderTime(root: HTMLElement, items: Trackable[], from: string, to: string, projected: boolean): void {
    const s = this.plugin.settings;
    const category = s.timerCategory.trim() || "Focus";
    const { events, budget, totals } = timeTotals(this.plugin, items, from, to, projected);
    this.hero(root, formatDuration(grandTotalMinutes(totals)), "tracked this " + this.period);
    renderTimeBars(root, totals, (c) => categoryColor(s, c), s.showUnallocated ? { minutes: budget.unallocated, capacity: budget.capacity } : undefined);
    if (this.period !== "week") renderWeekTrend(root, weeklyTotals(events, from, to));
    root.createDiv({
      cls: "brewin-tb-foot",
      text:
        "Counts events with a start and end time, up to today — all-day events have no duration and are excluded. " +
        `Recurring events count once per occurrence; archived events still count under their original category. Focus sessions on tasks and projects count under ${category}.`,
    });
  }

  private renderCompletion(root: HTMLElement, from: string, to: string): void {
    const c = completionInsight(this.plugin.store.getTasks(), from, to);
    this.hero(root, String(c.total), `done this ${this.period}`);
    if (c.onTime + c.late) root.createDiv({ cls: "brewin-time-range", text: `With a deadline: ${c.onTime} on time, ${c.late} late` });
    if (!c.total) return;
    if (c.byWeek.length > 1) {
      this.sub(root, "By week");
      renderColumns(root, c.byWeek.map((w) => ({ label: w.weekStart.slice(5), value: w.count, aria: `Week of ${w.weekStart}: ${w.count} done` })));
    }
    this.sub(root, "By weekday");
    renderColumns(root, c.byWeekday.map((n, i) => ({ label: WEEKDAYS[i], value: n, aria: `${WEEKDAYS[i]}: ${n} done` })));
    this.sub(root, "By context");
    renderValueBars(root, c.byContext.map((x) => ({ label: x.label, value: x.count, text: String(x.count) })));
    this.sub(root, "By project");
    renderValueBars(root, c.byProject.map((x) => ({ label: x.label, value: x.count, text: String(x.count) })));
  }

  /** Focus time on everything timed: a task goes to its project, a project's own time to itself, an event to none. */
  private renderFocus(root: HTMLElement, items: Trackable[], from: string, to: string, today: string): void {
    const tasks = new Map(this.plugin.store.getTasks().map((t) => [t.path, t]));
    const all: (FocusTask & { path: string; title: string; timeLog: TimeSession[] })[] = items
      .filter((i) => i.log.length)
      .map((i) => ({
        path: i.path,
        title: i.kind === "event" ? `▮ ${i.title}` : i.kind === "project" ? `📁 ${i.title}` : i.title,
        projectPath: i.kind === "project" ? i.path : i.projectPath,
        contexts: tasks.get(i.path)?.contexts ?? [],
        timeLog: [...i.log],
      }));
    const f = focusInsight(all, from, to, today);
    this.hero(root, minutesText(f.total) || "0m", `of focus time this ${this.period}`);
    root.createDiv({ cls: "brewin-time-range", text: f.streak ? `🔥 ${f.streak} day${f.streak === 1 ? "" : "s"} in a row · longest this ${this.period}: ${f.longest}` : `Longest run this ${this.period}: ${f.longest} day${f.longest === 1 ? "" : "s"}` });
    if (!f.total) return;

    const seg = root.createDiv({ cls: "brewin-cal-seg brewin-focus-by" });
    for (const [by, text] of [["project", "By project"], ["context", "By context"]] as [FocusBy, string][]) {
      const b = seg.createEl("button", { text, cls: this.focusBy === by ? "active" : "", attr: { "aria-pressed": String(this.focusBy === by), "data-focus": `focus-by:${by}` } });
      b.addEventListener("click", () => {
        this.focusBy = by;
        this.redraw();
      });
    }
    const by = this.focusBy;
    const label = (key: string, other?: number) =>
      key === OTHER ? `Other (${other ?? 0})` : key === NONE ? (by === "project" ? "No project" : "No context") : by === "project" ? key.split("/").pop()!.replace(/\.md$/, "") : `@${key}`;
    const split = focusSplit(focusTotals(all, by, from, to), focusTotals(all, by, null, null));
    renderFocusSplit(root, split, label);

    const bucket = this.period === "year" ? "week" : "day";
    this.sub(root, bucket === "week" ? "By week" : "By day");
    const keys = split.parts.map((p) => p.key).filter((k) => k !== OTHER);
    // A week belongs to the month its Sunday is in, so the week of 29 Dec is January's first.
    const sunday = (w: string) => new Date(Date.parse(`${w}T00:00:00Z`) + 6 * 86400000).toISOString().slice(0, 10);
    const dayName = (d: string) => WEEKDAYS[(new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7];
    renderStackedColumns(
      root,
      stackedFocus(all, by, from, to, bucket, keys),
      split,
      (b, i, list) =>
        bucket === "week"
          ? i === 0 || sunday(list[i - 1]).slice(5, 7) !== sunday(b).slice(5, 7) ? new Date(`${sunday(b)}T00:00:00Z`).toLocaleString("en-GB", { month: "short", timeZone: "UTC" }) : ""
          : this.period === "week" ? dayName(b) : list.length <= 14 || i % 7 === 0 ? String(Number(b.slice(8))) : "",
      (b) => (bucket === "week" ? `Week of ${b}` : `${dayName(b)} ${b}`),
      label
    );
    this.sub(root, "Most time");
    const rows = root.createDiv();
    renderValueBars(rows, f.top.map((t) => ({ label: t.title, value: t.minutes, text: minutesText(t.minutes) })));
    // Each row opens its focus window.
    Array.from(rows.children).forEach((el, i) => {
      const path = f.top[i]?.path;
      if (!path) return;
      pressable(el as HTMLElement);
      el.addEventListener("click", () => this.plugin.openFocus(path, this.leaf()));
    });
  }
}
