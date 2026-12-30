import { plainText } from "./projects";
import { openSchedulePicker, type Schedulable } from "./scheduleModal";
import { ItemView, Menu, Notice, Platform, Scope, setIcon, TFile, WorkspaceLeaf } from "obsidian";
import { addDays, addMinutesHM, dayDelta, durationMinutes, formatHM, formatISO, isoWeekOf, minutesOfDay, monthMatrix, monthOf, nowMinutes, parseISO, shiftISO, shortDate, todayISO, weekDates, weekdayHeaders } from "./dates";
import { blockRange, CalView, stepAnchor, timeBox, shortTitle, viewTitle, visibleRange } from "./calendar";
import { slotProgress } from "./slots";
import { completionRefusal } from "./status";
import { featureOn } from "./settings";
import { dayPlan, projectToPlan, TOP_LIMIT } from "./planDay";
import { ProjectTaskSource, type ProjectTask } from "./projectTasks";
import { attachLongPressDrag, attachLongPressTap, hapticTick } from "./dragHandle";
import { isSubmitKey, pressable, restoreFocus, saveFocus } from "./a11y";
import { groupItemsByDay, stepDrop } from "./calendarItem";
import { allDaySpans, BarSegment, laneCount, packOverlaps, segmentsForWeek, taskSpans } from "./calendarLayout";
import { EventModal } from "./eventModal";
import type { DropIntent } from "./eventStore";
import { CaptureModal } from "./captureModal";
import { RecurrenceScopeModal } from "./recurrenceScopeModal";
import { ConfirmModal } from "./confirmModal";
import { categoryColor, HOUR_PX_BY_SLOT } from "./settings";
import { timeTotals } from "./timeReport";
import { formatDuration, grandTotalMinutes } from "./timeTracking";
import { monthPanelSections, MonthPanelSection } from "./views";
import { fieldsOf, type NewTaskFields } from "./taskStore";
import { currentOccurrenceISO } from "./recurrence";
import { CAL_BINDINGS, calKey, isTyping } from "./keys";
import { KeysModal } from "./keysModal";
import { CalendarItem, EventItem, Task } from "./types";
import type BrewinTasksPlugin from "./main";
import { runAsync } from "./runAsync";

export const CALENDAR_VIEW_TYPE = "brewin-calendar";

const BAR_H = 20; // px per all-day bar lane

/** What a calendar item is, in words, for its accessible name. */
const KIND_WORD: Record<CalendarItem["kind"], string> = {
  task: "Task",
  event: "Event",
  project: "Project step",
  training: "Training",
  birthday: "Birthday",
  note: "Task in a note",
  external: "From another calendar",
  session: "Focus session",
};

/** "Event: 09:00–10:00 Dentist" — what a chip, block or bar is, as a screen reader says it. */
function itemLabel(it: { kind: CalendarItem["kind"]; title: string; start?: string | null; end?: string | null }): string {
  const when = it.start ? `${it.start}${it.end ? `–${it.end}` : ""} ` : "";
  return `${KIND_WORD[it.kind] ?? "Item"}: ${when}${it.title}`;
}
/** How long after a drop its trailing click is ignored. */
const CLICK_AFTER_DROP_MS = 400;

/** True for items that render as per-day chips (everything except all-day events, which are bars). */
function isChipItem(it: CalendarItem): boolean {
  return !(it.kind === "event" && it.allDay);
}

/** One section of a task side-panel: a `monthPanelSections` view-model row (or a synthetic
 *  single section for the Week panel) plus the section's add-box wiring. */
/**
 * What dropping a calendar item on a panel section does: file it under a week or a month bucket,
 * send it back to the inbox (no date), or nothing (the section is a list to drag from, not onto).
 */
type PanelDrop = "week" | "month" | "inbox" | "none";

type TaskPanelSection = Omit<MonthPanelSection, "kind"> & {
  kind: PanelDrop;
  /** Undated project steps, listed after the tasks. */
  steps?: ProjectTask[];
  addPlaceholder: string;
  emptyText: string;
  /** Where a title typed into the section's box goes; no box without it. */
  onAdd?: (title: string) => Promise<void>;
};

/**
 * The calendar itself, drawn into any element: the Calendar tab (CalendarView, below) and the
 * dashboard's 📆 Calendar view both host one, as the Time report is hosted in two places. It holds
 * what you were looking at (view, day, folded sections); the host only supplies somewhere to draw.
 */
export class CalendarPane {
  private view: CalView;
  private anchor: string = todayISO();
  /** The project a project tab asked to plan: its section in "To plan" is shown even when it isn't active. */
  private planProject: string | null = null;
  /** Active projects' open steps with no day yet, for the To plan panel. */
  private planSteps: ProjectTask[] = [];
  /**
   * Until when a click is the tail of a drop rather than a tap (epoch ms). A time, not a flag: a mouse
   * drop is followed by a click, but a finger that moved sends none — and a flag left set then ate
   * the next real tap.
   */
  private suppressClickUntil = 0;
  /**
   * The mouse range-select under way on a time column, if any. A press there starts both it and
   * the hold-for-a-menu; whichever the press turns out to be ends the other.
   */
  private rangeSelect: { drawing: () => boolean; cancel: () => void } | null = null;
  private snapEl: HTMLElement | null = null;
  private renderToken = 0;
  /** Current-time indicators rendered this pass, nudged every minute. */
  private nowLines: HTMLElement[] = [];
  /** Re-fits month cells when the pane resizes. Replaced on every render. */
  private monthResize: ResizeObserver | null = null;
  /** Per-week-section fold state for the Month panel, keyed by ISO week ("2026-W37") or month
   *  ("2026-09"). Absent = use the section's computed default. In-memory: survives `render()`
   *  and month navigation, resets when the pane is reopened (like `this.view`). */
  private sectionOpen = new Map<string, boolean>();
  /** Put at the head of a phone's bar by whoever hosts this: the dashboard's ☰. */
  lead: ((bar: HTMLElement) => void) | null = null;
  /** What the last render counted as time tracked, for ⋯ on a phone. */
  private trackedText = "";
  /** Phones only: whether the kinds/categories legend is showing. */
  private legendOpen = false;
  /**
   * What the last render showed (view, day, zoom), and where its hour grid was scrolled to when the
   * next one began. A redraw follows every edit and every sync; for the same view it keeps the place
   * rather than jumping back to the current time.
   */
  private shownKey: string | null = null;
  private keepGridScroll: number | null = null;

  /** The element it draws into, and the pane the host belongs to (a project's focus window opens over that). */
  private host: HTMLElement;
  private readonly getLeaf: () => WorkspaceLeaf;
  private timer: number | null;
  /** Scroll places taken just before a host was emptied and replaced (the dashboard redraws whole). */
  private carried: { grid: number | null; page: number } | null = null;

  constructor(private plugin: BrewinTasksPlugin, host: HTMLElement, getLeaf: () => WorkspaceLeaf) {
    this.host = host;
    this.getLeaf = getLeaf;
    // Nothing persists which view was open, so every fresh pane opens on the configured default —
    // except that a phone's "week" is three days: seven columns cannot be read at that width.
    const preferred = this.plugin.settings.defaultCalendarView;
    this.view = Platform.isPhone && preferred === "week" ? "3day" : preferred;
    // Move the line rather than re-rendering — a full redraw every minute would fight
    // with scrolling and drag operations.
    this.timer = window.setInterval(() => this.positionNowLines(), 60_000);
  }

  private get contentEl(): HTMLElement {
    return this.host;
  }
  private get app() {
    return this.plugin.app;
  }
  private get leaf(): WorkspaceLeaf {
    return this.getLeaf();
  }

  /** Draw into another element from now on — the dashboard builds a new one each time it redraws. */
  mount(host: HTMLElement): void {
    if (host === this.host) return;
    this.host = host;
  }

  /**
   * Remember where the hour grid and the page were scrolled, for the next render into a new host.
   * Called just before the old host is emptied: a detached element forgets its scroll.
   */
  carryScroll(): void {
    const root = this.host;
    if (!root.isConnected) return;
    this.carried = { grid: root.querySelector<HTMLElement>(".brewin-tg-body")?.scrollTop ?? null, page: root.scrollTop };
  }

  /** Stop the timer and the month grid's observer. */
  dispose(): void {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    this.monthResize?.disconnect();
    this.monthResize = null;
  }

  /** Place each now-line at the current time. */
  private positionNowLines(): void {
    const y = (nowMinutes() / 60) * this.hourPx;
    const label = formatHM(nowMinutes());
    for (const el of this.nowLines) {
      el.style.top = `${y}px`;
      el.setAttr("aria-label", `Now — ${label}`);
    }
  }

  /** Grid resolution in minutes (60 / 30 / 15). */
  private get slotMinutes(): number {
    return this.plugin.settings.timeSlotMinutes ?? 60;
  }
  /** Height of one hour at the current resolution — everything positional derives from this. */
  private get hourPx(): number {
    return HOUR_PX_BY_SLOT[this.slotMinutes] ?? 44;
  }

  /** A key pressed while the calendar is the active pane. True when it was one of its own. */
  onKey(e: KeyboardEvent): boolean {
    if (isTyping(e.target) || isTyping(this.contentEl.doc.activeElement)) return false;
    const a = calKey(e);
    if (!a) return false;
    switch (a.kind) {
      case "today":
        this.anchor = todayISO();
        void this.render();
        return true;
      case "step":
        this.step(a.by);
        return true;
      case "view":
        // A phone shows three days where a desktop shows the week.
        this.view = a.view === "week" && Platform.isPhone ? "3day" : a.view;
        void this.render();
        return true;
      case "new":
        this.newEvent(this.anchor);
        return true;
      case "undo":
        void this.plugin.undo();
        return true;
      case "help":
        new KeysModal(this.app, "calendar").open();
        return true;
    }
  }

  async render(): Promise<void> {
    const token = ++this.renderToken;
    const settings = this.plugin.settings;
    const { from, to } = visibleRange(this.view, this.anchor, settings.firstDayOfWeek);

    // Gather all data first (project tasks are read async) before touching the DOM.
    const events = this.plugin.events.getEvents();
    const catShown = (cat: string) => !settings.hiddenCategories.includes(cat);
    const items = await this.plugin.calendarItems(from, to, {
      tasks: settings.showTasksOnCalendar,
      events: settings.showEventsOnCalendar,
      projectTasks: settings.showProjectTasksOnCalendar && settings.features?.projects !== false,
      sessions: settings.timerToCalendar,
      shown: catShown,
    });
    // A multi-day task ("Run 10k" Fri→Sun) gets ONE spanning bar, same as an all-day event —
    // calendarItems dropped its per-day chips so it isn't shown twice.
    const taskDaySpans = settings.showTasksOnCalendar
      ? taskSpans(this.plugin.store.getTasks().filter((t) => !t.recurrence), from, to)
      : [];
    const planSteps = settings.showPlanPanel && featureOn(settings, "projects") ? await new ProjectTaskSource(this.app, settings).getProjectTasks() : [];
    if (token !== this.renderToken) return; // a newer render superseded this one
    this.planSteps = planSteps.filter((t) => !t.scheduled);

    const byDay = groupItemsByDay(items);
    const eventDaySpans = settings.showEventsOnCalendar
      ? allDaySpans(events, from, to).filter((sp) => catShown(sp.category))
      : [];
    const spans = [...eventDaySpans, ...taskDaySpans];

    const root = this.contentEl;
    const key = `${this.view}|${this.anchor}|${this.slotMinutes}`;
    const same = key === this.shownKey;
    const carried = this.carried;
    this.carried = null;
    this.keepGridScroll = same ? carried?.grid ?? root.querySelector<HTMLElement>(".brewin-tg-body")?.scrollTop ?? null : null;
    const pageScroll = same ? carried?.page ?? root.scrollTop : 0;
    this.shownKey = key;
    // Every button here redraws the calendar; put the keyboard back where it was.
    const focus = saveFocus(root);
    root.empty();
    this.nowLines = []; // the previous pass's nodes are gone with root.empty()
    // The month grid's resize observer watched a node that root.empty() just detached;
    // renderMonth makes a fresh one if we're still on Month.
    this.monthResize?.disconnect();
    this.monthResize = null;
    root.addClass("brewin-calendar");
    this.toolbar(root);
    this.renderLegend(root);
    this.renderTimePanel(root, from, to);

    if (this.view === "month") {
      // The "this month" task panel sits beside the grid, not above it, so both need a shared row —
      // the grid keeps all its own scrolling/sizing, the panel gets a fixed-width column.
      const row = root.createDiv({ cls: "brewin-month-row" });
      this.renderMonth(row, byDay, spans);
      if (settings.showMonthTasks) this.renderMonthTasksPanel(row);
    } else {
      const days =
        this.view === "week"
          ? weekDates(parseISO(this.anchor)!, settings.firstDayOfWeek).map(formatISO)
          : this.view === "3day"
            ? [0, 1, 2].map((n) => formatISO(addDays(parseISO(this.anchor)!, n)))
            : [this.anchor];
      if (settings.showPlanPanel && settings.features?.planDay !== false) {
        // Time blocking: the "To plan" panel beside the hour grid — drag its rows onto the clock.
        const row = root.createDiv({ cls: "brewin-week-row brewin-timeblock-row" });
        this.renderTimeGrid(row, byDay, spans, days);
        this.renderPlanPanel(row, days);
      } else if (this.view === "week" && settings.showWeekTasks) {
        // Same arrangement as Month: the time grid keeps its own sizing, the "this week"
        // panel takes a fixed-width column beside it.
        const row = root.createDiv({ cls: "brewin-week-row" });
        this.renderTimeGrid(row, byDay, spans, days);
        this.renderWeekTasksPanel(row, days);
      } else {
        this.renderTimeGrid(root, byDay, spans, days);
      }
    }
    // On a phone the page itself scrolls (the grid, then the panels under it): keep that place too.
    if (pageScroll) root.scrollTop = pageScroll;
    restoreFocus(root, focus, root.querySelector<HTMLElement>("[data-focus='cal:today']"));
  }

  private toolbar(root: HTMLElement): void {
    const bar = root.createDiv({ cls: "brewin-toolbar brewin-cal-toolbar" });
    const nav = bar.createDiv({ cls: "brewin-cal-nav" });
    const unit = this.view === "month" ? "month" : this.view === "week" ? "week" : this.view === "3day" ? "three days" : "day";
    const phone = Platform.isPhone;
    const right = bar.createDiv({ cls: "brewin-cal-right" });
    const title = () => (phone ? nav : bar).createSpan({ cls: "brewin-cal-title", text: (phone ? shortTitle : viewTitle)(this.view, this.anchor, this.plugin.settings.firstDayOfWeek) });
    const arrow = (dir: 1 | -1) => {
      const b = nav.createEl("button", { cls: phone ? "clickable-icon brewin-bar-btn" : "", attr: { "aria-label": `${dir < 0 ? "Previous" : "Next"} ${unit}`, "data-focus": dir < 0 ? "cal:prev" : "cal:next" } });
      setIcon(b, dir < 0 ? "chevron-left" : "chevron-right");
      b.addEventListener("click", () => this.step(dir));
    };
    const todayBtn = (host: HTMLElement) =>
      host.createEl("button", { text: "Today", cls: "brewin-cal-today", attr: { "data-focus": "cal:today" } }).addEventListener("click", () => { this.anchor = todayISO(); void this.render(); });
    // A phone: ☰ dates ‹ › ⋯ ＋ on one row, Today and the views on the next. Desktop: ‹ Today › and the dates.
    if (phone) {
      this.lead?.(nav);
      title();
      arrow(-1);
      arrow(1);
      todayBtn(right);
    } else {
      arrow(-1);
      todayBtn(nav);
      arrow(1);
      title();
      bar.appendChild(right);
    }

    const seg = right.createDiv({ cls: "brewin-cal-seg" });
    const views: [CalView, string][] = Platform.isPhone
      ? [["month", "Month"], ["3day", "3 days"], ["day", "Day"]]
      : [["month", "Month"], ["week", "Week"], ["day", "Day"]];
    views.forEach(([v, label]) => {
      const b = seg.createEl("button", { text: label, cls: this.view === v ? "active" : "", attr: { "data-focus": `cal:view:${v}` } });
      b.setAttr("aria-pressed", String(this.view === v));
      b.addEventListener("click", () => { this.view = v; void this.render(); });
    });
    const setZoom = async (m: 60 | 30 | 15) => {
      this.plugin.settings.timeSlotMinutes = m;
      await this.plugin.saveSettings();
      void this.render();
    };
    const zooms: [60 | 30 | 15, string][] = [[60, "1 hour"], [30, "30 min"], [15, "15 min"]];
    if (Platform.isPhone) {
      // A phone's bar holds what's used every day; the rest is one tap away, so nothing runs off the edge.
      const more = nav.createEl("button", { cls: "clickable-icon brewin-bar-btn brewin-cal-more", attr: { "data-focus": "cal:more", "aria-label": "Calendar options" } });
      setIcon(more, "more-horizontal");
      more.addEventListener("click", (e) => {
        const menu = new Menu();
        const s = this.plugin.settings;
        if (this.view !== "month" && s.showPlanPanel && s.features?.planDay !== false) {
          menu.addItem((i) => i.setTitle("Tasks to plan").setIcon("compass").setChecked(s.planPanelOpen).onClick(() => runAsync(async () => {
            s.planPanelOpen = !s.planPanelOpen;
            await this.plugin.saveSettings();
            void this.render();
          })));
        }
        if (s.showTimePanel) menu.addItem((i) => i.setTitle(`Time tracked: ${this.trackedText}`).setIcon("timer").onClick(() => void this.plugin.activateTime()));
        menu.addItem((i) => i.setTitle("Show or hide kinds and categories").setIcon("filter").setChecked(this.legendOpen).onClick(() => {
          this.legendOpen = !this.legendOpen;
          void this.render();
        }));
        // Grid resolution: only meaningful where there's an hour grid to zoom.
        if (this.view !== "month") {
          menu.addSeparator();
          for (const [m, label] of zooms) menu.addItem((i) => i.setTitle(`Hour grid: ${label}`).setIcon("clock").setChecked(this.slotMinutes === m).onClick(() => runAsync(() => setZoom(m))));
        }
        menu.showAtMouseEvent(e);
      });
    } else {
      if (this.view !== "month") {
        const zoom = right.createEl("select", { cls: "brewin-zoom" });
        zoom.setAttr("aria-label", "Time grid resolution");
        zooms.forEach(([m, label]) => zoom.createEl("option", { text: label, value: String(m) }));
        zoom.value = String(this.slotMinutes);
        zoom.addEventListener("change", () => runAsync(() => setZoom(Number(zoom.value) as 60 | 30 | 15)));
      }
      const archiveBtn = right.createEl("button", { cls: "clickable-icon brewin-cal-archive" });
      setIcon(archiveBtn, "archive");
      archiveBtn.setAttr("aria-label", "Archive past events");
      archiveBtn.addEventListener("click", () => this.plugin.archivePastEventsFlow());
    }
    const add = (phone ? nav : right).createEl("button", { text: phone ? "" : "＋ Event", cls: `mod-cta brewin-cal-add${phone ? " brewin-bar-btn brewin-bar-add" : ""}` });
    if (phone) setIcon(add, "plus");
    add.setAttr("aria-label", "New event");
    add.addEventListener("click", () => this.newEvent(this.anchor));
  }

  /** Show one day — Plan my day's "place them on the calendar". */
  showDay(iso: string): void {
    this.view = "day";
    this.anchor = iso;
    void this.render();
  }

  /** A project tab's 🗓 Time-block: today's hour grid with "To plan" open on that project's undated tasks. */
  async planFor(projectPath: string): Promise<void> {
    this.planProject = projectPath;
    this.sectionOpen.set(`plan-project:${projectPath}`, true);
    if (!this.plugin.settings.planPanelOpen) {
      this.plugin.settings.planPanelOpen = true;
      await this.plugin.saveSettings();
    }
    this.showDay(todayISO());
  }

  private step(dir: number): void {
    this.anchor = stepAnchor(this.view, this.anchor, dir);
    void this.render();
  }

  /**
   * One line under the legend: what the Time report counts for the range on screen, up to today, and
   * a way into the report. The totals come from the report's own function, so the two agree.
   */
  private renderTimePanel(root: HTMLElement, from: string, to: string): void {
    if (!this.plugin.settings.showTimePanel) return;
    const today = todayISO();
    const end = to > today ? today : to;
    const minutes = from > end ? 0 : grandTotalMinutes(timeTotals(this.plugin, this.plugin.trackables(), from, end, to > today).totals);
    this.trackedText = minutes ? formatDuration(minutes) : "nothing yet";
    if (Platform.isPhone) return; // under ⋯ there

    const wrap = root.createDiv({ cls: "brewin-time-panel" });
    const head = wrap.createDiv({ cls: "brewin-time-panel-head" });
    pressable(head, { label: "Open the time report" });
    head.setAttr("data-focus", "cal:timepanel");
    head.createSpan({ text: "Time tracked" });
    head.createSpan({ cls: "brewin-count", text: this.trackedText });
    head.createSpan({ cls: "brewin-time-panel-open", text: "Open the report ↗", attr: { "aria-hidden": "true" } });
    head.addEventListener("click", () => void this.plugin.activateTime());
  }

  /**
   * The Month-view task panel: one section per ISO week of the visible month ("do X the week
   * of the 14th"), plus a trailing "Anytime this month" catch-all. Drag works both ways —
   * press-and-hold a row and drop it on a day cell to schedule it, or drag a task chip off the
   * grid onto a section to file it under that week/month. Week-filed tasks also show in the
   * Week panel (both read `Task.week`).
   */
  private renderMonthTasksPanel(root: HTMLElement): void {
    const s = this.plugin.settings;
    const month = monthOf(this.anchor);
    const sections: TaskPanelSection[] = monthPanelSections(
      month,
      this.plugin.store.getTasks(),
      todayISO()
    ).map((sec) => ({
      ...sec,
      addPlaceholder: sec.kind === "week" ? `＋ Add to ${sec.label}…` : "＋ Add a task for this month…",
      emptyText: sec.kind === "week" ? "Nothing here yet." : "Nothing month-wide yet.",
      onAdd: async (title: string) => {
        await this.plugin.store.createTask({
          title,
          scheduled: null,
          due: null,
          priority: "normal",
          contexts: [],
          ...(sec.kind === "week" ? { week: sec.key } : { month: sec.key }),
        });
      },
    }));

    this.renderTasksPanel(root, {
      open: s.monthTasksOpen,
      openLabel: "This month",
      name: "this month's tasks",
      toggle: () => runAsync(async () => {
        s.monthTasksOpen = !s.monthTasksOpen;
        await this.plugin.saveSettings();
        void this.render();
      }),
      fallbackBucket: { kind: "month", key: month },
      sections,
    });
  }

  /**
   * The Week-view sibling: a single loose "do this sometime this week" bucket (rendered as one
   * headerless section). Drag both ways — a row onto a day/time slot to commit it, or a task
   * chip off the grid onto the panel to drop its day/time and file it back under the week.
   */
  private renderWeekTasksPanel(root: HTMLElement, days: string[]): void {
    const s = this.plugin.settings;
    // ISO weeks are keyed by their Thursday; `days` is the seven displayed dates, so pick
    // whichever of them is a Thursday — the answer is the same however `firstDayOfWeek` is set.
    const thursday = days.find((iso) => parseISO(iso)!.getUTCDay() === 4) ?? days[0];
    const week = isoWeekOf(thursday);
    const tasks = this.plugin.store
      .tasksForWeek(week)
      .sort((a, b) => Number(a.status === "done") - Number(b.status === "done") || a.title.localeCompare(b.title));

    this.renderTasksPanel(root, {
      open: s.weekTasksOpen,
      openLabel: "This week",
      name: "this week's tasks",
      toggle: () => runAsync(async () => {
        s.weekTasksOpen = !s.weekTasksOpen;
        await this.plugin.saveSettings();
        void this.render();
      }),
      fallbackBucket: { kind: "week", key: week },
      sections: [
        {
          key: week,
          kind: "week",
          label: "", // headerless — the panel header already says "This week"
          start: null,
          end: null,
          tasks,
          defaultOpen: true,
          isCurrent: false,
          fallbackDate: days[0],
          addPlaceholder: "＋ Add a task for this week…",
          emptyText: "Nothing for this week yet — add one, or drag a task here.",
          onAdd: async (title: string) => {
            await this.plugin.store.createTask({ title, scheduled: null, due: null, priority: "normal", contexts: [], week });
          },
        },
      ],
    });
  }

  /**
   * "To plan": beside the Day, 3-day and Week grids, the work still to place — the planned day's top
   * three and what it holds without a time, what's late (when that day is today),
   * this week's bucket, and the inbox. Every row drags onto the clock, where its estimate becomes the
   * block's length; a grid item dragged onto Inbox loses its date.
   */
  private renderPlanPanel(root: HTMLElement, days: string[]): void {
    const s = this.plugin.settings;
    const today = todayISO();
    const day = days.includes(today) ? today : days[0];
    const plan = dayPlan({ tasks: this.plugin.store.getTasks(), items: [], day, trackedMinutes: s.trackedDayHours * 60 });
    const untimed = (list: Task[]) => list.filter((t) => !t.startTime);
    const thursday = days.find((iso) => parseISO(iso)!.getUTCDay() === 4) ?? days[0];
    const week = isoWeekOf(thursday);
    const label = day === today ? "today" : shortDate(day);
    const topPaths = new Set(plan.top.map((t) => t.path));
    const base = { start: null, end: null, isCurrent: false, fallbackDate: day, emptyText: "" };
    const sections: TaskPanelSection[] = [
      { ...base, key: `plan-top:${day}`, kind: "none", label: `Top ${TOP_LIMIT}`, tasks: untimed(plan.top.filter((t) => t.status !== "done")), defaultOpen: true, addPlaceholder: "", emptyText: day === today ? "None starred — Plan my day, or ⋯ → Top 3." : "None starred." },
      {
        ...base,
        key: `plan-day:${day}`,
        kind: "none",
        label: `No time yet · ${label}`,
        tasks: untimed(plan.planned).filter((t) => !topPaths.has(t.path)),
        defaultOpen: true,
        addPlaceholder: `＋ Add to ${label}…`,
        emptyText: "Everything planned has a time.",
        onAdd: async (title) => {
          await this.plugin.store.createTask({ title, scheduled: day, due: null, priority: "normal", contexts: [] });
        },
      },
    ];
    if (day === today && plan.leftovers.length) {
      sections.push({ ...base, key: "plan-left", kind: "none", label: "Late", tasks: plan.leftovers, defaultOpen: true, addPlaceholder: "" });
    }
    // Each active project's task notes with no day yet (and the project a tab sent here, active or not):
    // drag one onto the clock to time-block it.
    if (featureOn(s, "projects")) {
      const all = this.plugin.store.getTasks();
      const projects = this.plugin.projects.list().filter((p) => p.status === "active" || p.path === this.planProject);
      for (const p of projects) {
        const list = projectToPlan(all, p.path);
        const steps = this.planSteps.filter((t) => t.projectPath === p.path && t.text);
        if (!list.length && !steps.length && p.path !== this.planProject) continue;
        sections.push({
          ...base,
          key: `plan-project:${p.path}`,
          kind: "none",
          label: `📁 ${p.name}`,
          tasks: list,
          steps,
          defaultOpen: p.path === this.planProject,
          addPlaceholder: `＋ Add to ${p.name}…`,
          emptyText: "Every task here has a day.",
          onAdd: async (title) => {
            await this.plugin.store.createTask({ title, scheduled: null, due: null, priority: "normal", contexts: [], project: new ProjectTaskSource(this.app, s).linkTo(p.path) });
          },
        });
      }
    }
    sections.push(
      {
        ...base,
        key: week,
        kind: "week",
        label: `This week · ${week.slice(5)}`,
        tasks: this.plugin.store.tasksForWeek(week).filter((t) => t.status !== "done"),
        defaultOpen: false,
        addPlaceholder: "＋ Add for this week…",
        emptyText: "Nothing for this week — drag a task here.",
        onAdd: async (title) => {
          await this.plugin.store.createTask({ title, scheduled: null, due: null, priority: "normal", contexts: [], week });
        },
      },
      {
        ...base,
        key: "plan-inbox",
        kind: "inbox",
        label: "Inbox",
        tasks: plan.inbox,
        defaultOpen: false,
        addPlaceholder: "＋ Add to the inbox…",
        emptyText: "Inbox zero. Drag a task here to take its date off.",
        onAdd: async (title) => {
          await this.plugin.store.createTask({ title, scheduled: null, due: null, priority: "normal", contexts: [] });
        },
      }
    );
    this.renderTasksPanel(root, {
      open: s.planPanelOpen,
      openLabel: "To plan",
      name: "the tasks to plan",
      cls: "brewin-plan-panel",
      toggle: () => runAsync(async () => {
        s.planPanelOpen = !s.planPanelOpen;
        await this.plugin.saveSettings();
        void this.render();
      }),
      fallbackBucket: null,
      sections,
    });
  }

  /** The draggable `CalendarItem` for a Month/Week panel row. `fallbackDate` is only read for
   *  recurring-scope maths (a bucket task is almost never recurring), so any in-view day does. */
  private bucketDragItem(t: Task, fallbackDate: string): CalendarItem {
    return {
      kind: "task",
      path: t.path,
      title: t.title,
      date: t.scheduled ?? fallbackDate,
      allDay: true,
      start: null,
      end: null,
      done: t.status === "done",
      category: "General",
      recurring: !!t.recurrence,
    };
  }

  /**
   * Shared renderer for the Month / Week side panels: a collapsible panel header, then one or
   * more sections (each a labelled or headerless fold with its own add-box and task list).
   * Each section's wrapper is a `data-drop` target, so a grid task dropped on it files to that
   * bucket; `fallbackBucket` on the panel wrap catches drops on the chrome between sections.
   */
  private renderTasksPanel(
    root: HTMLElement,
    cfg: {
      open: boolean;
      openLabel: string;
      name: string;
      toggle: () => void;
      /** Where a drop on the panel's chrome (between sections) files the task; none for a panel to drag from. */
      fallbackBucket: { kind: "week" | "month"; key: string } | null;
      sections: TaskPanelSection[];
      cls?: string;
    }
  ): void {
    const { open } = cfg;
    // Shut, a phone's To plan is only its entry under ⋯.
    if (!open && Platform.isPhone && !cfg.fallbackBucket) return;
    const openCount = cfg.sections.reduce(
      (n, sec) => n + sec.tasks.filter((t) => t.status !== "done").length,
      0
    );
    const wrap = root.createDiv({ cls: "brewin-caltasks-panel" + (open ? "" : " is-collapsed") + (cfg.cls ? ` ${cfg.cls}` : "") });
    if (cfg.fallbackBucket) {
      wrap.setAttr("data-drop", cfg.fallbackBucket.kind); // "week" | "month" → handled in handleDrop
      wrap.setAttr("data-bucket", cfg.fallbackBucket.key);
    }

    // The header doubles as the collapse toggle: the panel's fixed width squeezes the grid
    // off a phone screen, so it folds to a thin strip that still shows the open count.
    const head = wrap.createDiv({ cls: "brewin-caltasks-head" });
    head.createSpan({ cls: "brewin-expander", text: open ? "▾" : "▸" });
    head.createSpan({ cls: "brewin-caltasks-head-label", text: open || Platform.isPhone ? cfg.openLabel : "🗓" });
    if (openCount) head.createSpan({ cls: "brewin-count", text: String(openCount) });
    head.setAttr("role", "button");
    head.setAttr("tabindex", "0");
    head.setAttr("aria-expanded", String(open));
    head.setAttr("aria-label", open ? `Collapse ${cfg.name}` : `Expand ${cfg.name} (${openCount} open)`);
    head.addEventListener("click", cfg.toggle);
    head.addEventListener("keydown", (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        cfg.toggle();
      }
    });

    if (!open) return;
    for (const sec of cfg.sections) this.renderPanelSection(wrap, sec);
  }

  /** One section of a task panel: a `data-drop` fold with an optional header, an add-box and
   *  a task list (or empty text). A headerless section (Week panel) is always expanded. */
  private renderPanelSection(wrap: HTMLElement, sec: TaskPanelSection): void {
    const headed = sec.label !== "";
    const isOpen = headed ? this.sectionOpen.get(sec.key) ?? sec.defaultOpen : true;
    const openCount = sec.tasks.filter((t) => t.status !== "done").length + (sec.steps?.length ?? 0);

    const el = wrap.createDiv({
      cls:
        "brewin-caltasks-section" +
        (isOpen ? "" : " is-collapsed") +
        (sec.isCurrent ? " is-current" : ""),
    });
    // The section is its own drop target — a grid task dropped anywhere in it files to this
    // bucket. A collapsed section keeps the attr on its header, so you can drop onto a fold.
    if (sec.kind !== "none") {
      el.setAttr("data-drop", sec.kind);
      el.setAttr("data-bucket", sec.key);
    }

    if (headed) {
      const h = el.createDiv({ cls: "brewin-caltasks-section-head" });
      h.createSpan({ cls: "brewin-expander", text: isOpen ? "▾" : "▸" });
      h.createSpan({ text: sec.label });
      if (sec.start && sec.end) {
        h.createSpan({
          cls: "brewin-caltasks-section-sub",
          text: `· ${shortDate(sec.start)} – ${shortDate(sec.end)}`,
        });
      }
      if (openCount) h.createSpan({ cls: "brewin-count", text: String(openCount) });
      h.setAttr("role", "button");
      h.setAttr("tabindex", "0");
      h.setAttr("aria-expanded", String(isOpen));
      h.setAttr("aria-label", `${isOpen ? "Collapse" : "Expand"} ${sec.label} (${openCount} open)`);
      const toggle = () => {
        this.sectionOpen.set(sec.key, !isOpen);
        void this.render();
      };
      h.addEventListener("click", toggle);
      h.addEventListener("keydown", (e: KeyboardEvent) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          toggle();
        }
      });
    }

    if (!isOpen) return;

    const onAdd = sec.onAdd;
    if (onAdd) {
      const addInput = el
        .createDiv({ cls: "brewin-caltasks-add" })
        .createEl("input", { type: "text", placeholder: sec.addPlaceholder });
      addInput.setAttr("aria-label", sec.addPlaceholder.replace(/^＋\s*/, "").replace(/…$/, ""));
      addInput.setAttr("data-focus", `add:${sec.key}`);
      addInput.addEventListener("keydown", (e) => {
        if (!isSubmitKey(e)) return;
        const title = addInput.value.trim();
        if (!title) return;
        addInput.value = "";
        void this.plugin
          .act(async () => {
            await onAdd(title);
            return `Added “${title}”`;
          })
          .then(() => this.render());
      });
    }

    const steps = sec.steps ?? [];
    if (!sec.tasks.length && !steps.length) {
      el.createDiv({ cls: "brewin-caltasks-empty", text: sec.emptyText });
      return;
    }
    const list = el.createDiv({ cls: "brewin-caltasks-list" });
    for (const t of sec.tasks) list.appendChild(this.panelTaskRow(t, this.bucketDragItem(t, sec.fallbackDate)));
    for (const step of steps) list.appendChild(this.panelStepRow(step, sec.fallbackDate));
  }

  /** A step in To plan: ticked, opened or dragged onto the clock, like a task's row. */
  private panelStepRow(step: ProjectTask, fallbackDate: string): HTMLElement {
    const words = plainText(step.text);
    const row = createDiv({ cls: "brewin-caltask-row" });
    const cb = row.createEl("input", { type: "checkbox", attr: { "data-focus": `check:${step.projectPath}:${step.line}` } });
    cb.setAttr("aria-label", `Complete “${words}”`);
    cb.addEventListener("click", (e) => runAsync(async () => {
      e.stopPropagation();
      e.preventDefault();
      await this.plugin.act(async () => ((await new ProjectTaskSource(this.app, this.plugin.settings).complete(step)) ? `✓ “${words}”` : null));
      void this.render();
    }));
    const title = pressable(row.createDiv({ cls: "brewin-caltask-title", text: words }));
    title.setAttr("data-focus", `title:${step.projectPath}:${step.line}`);
    title.addEventListener("click", () => {
      if (this.consumeClick()) return;
      this.plugin.openStep(step, () => runAsync(async () => this.render()));
    });
    this.makeDraggable(row, { kind: "project", path: step.projectPath, title: words, date: fallbackDate, allDay: true, start: null, end: null, done: false, category: "Projects", recurring: false, line: step.line });
    return row;
  }

  private panelTaskRow(task: Task, dragItem?: CalendarItem): HTMLElement {
    const done = task.status === "done";
    const row = createDiv({ cls: "brewin-caltask-row" + (done ? " done" : "") });

    const cb = row.createEl("input", { type: "checkbox", attr: { "data-focus": `check:${task.path}` } });
    cb.checked = done;
    cb.setAttr("aria-label", done ? `Reopen “${task.title}”` : `Complete “${task.title}”`);
    cb.addEventListener("click", (e) => runAsync(async () => {
      e.stopPropagation();
      e.preventDefault();
      await this.plugin.act(async () => {
        if (task.status === "done") {
          await this.plugin.store.reopen(task);
          return `Reopened “${task.title}”`;
        }
        const res = await this.plugin.store.complete(task);
        return res.ok ? `✓ “${task.title}”` : `Can't complete “${task.title}” — ${completionRefusal(res)}.`;
      });
      void this.render();
    }));

    const title = pressable(row.createDiv({ cls: "brewin-caltask-title", text: task.title }));
    title.setAttr("data-focus", `title:${task.path}`);
    title.addEventListener("click", () => {
      // A draggable row's click can be the tail of a press-and-hold drop — swallow that one.
      if (dragItem && this.consumeClick()) return;
      new CaptureModal(this.app, this.plugin.store, this.plugin.settings, () => runAsync(async () => this.render()), task).open();
    });

    if (dragItem) this.makeDraggable(row, dragItem);
    return row;
  }

  /** Interactive legend: click a layer or category to show/hide it (persisted in settings). */
  private renderLegend(root: HTMLElement): void {
    if (Platform.isPhone && !this.legendOpen) return;
    const s = this.plugin.settings;
    const bar = root.createDiv({ cls: "brewin-cal-legend" });

    const toggle = async (mutate: () => void) => {
      mutate();
      await this.plugin.saveSettings();
      void this.render();
    };

    // Layer toggles
    const layer = (label: string, glyph: string, on: boolean, flip: () => void) => {
      const item = bar.createDiv({ cls: "brewin-legend-toggle" + (on ? "" : " off"), attr: { "data-focus": `legend:${label}` } });
      item.createSpan({ cls: "brewin-legend-glyph", text: glyph, attr: { "aria-hidden": "true" } });
      item.createSpan({ text: label });
      pressable(item, { label: `${label} on the calendar`, pressed: on });
      item.addEventListener("click", () => runAsync(async () => toggle(flip)));
    };
    layer("Tasks", "●", s.showTasksOnCalendar, () => (s.showTasksOnCalendar = !s.showTasksOnCalendar));
    layer("Events", "▮", s.showEventsOnCalendar, () => (s.showEventsOnCalendar = !s.showEventsOnCalendar));
    if (s.features?.projects !== false) layer("Projects", "◆", s.showProjectTasksOnCalendar, () => (s.showProjectTasksOnCalendar = !s.showProjectTasksOnCalendar));

    bar.createDiv({ cls: "brewin-legend-sep" });

    // Category toggles (affect events; dimmed when the Events layer is off)
    for (const c of s.categories) {
      const hidden = s.hiddenCategories.includes(c.name);
      const item = bar.createDiv({ cls: "brewin-legend-toggle" + (hidden || !s.showEventsOnCalendar ? " off" : ""), attr: { "data-focus": `legend:cat:${c.name}` } });
      item.createSpan({ cls: "brewin-legend-swatch" }).style.background = c.color;
      item.createSpan({ text: c.name });
      pressable(item, { label: `${c.name} events`, pressed: !hidden });
      item.addEventListener("click", () => runAsync(async () => toggle(() => {
          const set = new Set(s.hiddenCategories);
          set.has(c.name) ? set.delete(c.name) : set.add(c.name);
          s.hiddenCategories = [...set];
        }))
      );
    }
  }

  // ── Month ──
  private renderMonth(root: HTMLElement, byDay: Map<string, CalendarItem[]>, spans: ReturnType<typeof allDaySpans>): void {
    const wrap = root.createDiv({ cls: "brewin-month" });
    const ws = this.plugin.settings.firstDayOfWeek;
    const dowRow = wrap.createDiv({ cls: "brewin-month-dowrow" });
    weekdayHeaders(ws).forEach((h) => dowRow.createDiv({ cls: "brewin-month-dow", text: h }));

    const anchor = parseISO(this.anchor)!;
    const curMonth = anchor.getUTCMonth();
    const today = todayISO();

    for (const week of monthMatrix(anchor.getUTCFullYear(), curMonth, ws)) {
      const weekISO = week.map(formatISO);
      const segs = segmentsForWeek(spans, weekISO);
      const lanes = laneCount(segs);

      const row = wrap.createDiv({ cls: "brewin-month-week" });
      row.style.setProperty("--bars-h", `${lanes * BAR_H}px`);

      for (const day of week) {
        const iso = formatISO(day);
        const cell = row.createDiv({ cls: "brewin-month-cell", attr: { "data-drop": "day", "data-date": iso } });
        if (day.getUTCMonth() !== curMonth) cell.addClass("othermonth");
        if (iso === today) cell.addClass("istoday");
        const head = cell.createDiv({ cls: "brewin-month-daynum", text: String(day.getUTCDate()), attr: { "data-focus": `day:${iso}` } });
        pressable(head, { label: `${day.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })}${iso === today ? ", today" : ""} — open the day` });
        head.addEventListener("click", () => { this.view = "day"; this.anchor = iso; void this.render(); });
        // Monday cell → the ISO week number ("W37"), tucked top-left; click opens that week.
        if (day.getUTCDay() === 1) {
          const wnum = isoWeekOf(iso).slice(6); // "37" | "07"
          const wk = cell.createDiv({ cls: "brewin-month-weeknum", text: "W" + wnum });
          pressable(wk, { label: `Week ${Number(wnum)} — open` });
          wk.addEventListener("click", (e) => {
            e.stopPropagation();
            this.view = "week";
            this.anchor = iso;
            void this.render();
          });
        }
        cell.addEventListener("dblclick", () => this.newEvent(iso));
        this.wireCreateOnHold(cell, iso, ".brewin-chip-item, .brewin-month-daynum, .brewin-month-more, .brewin-month-weeknum");

        // Every chip is rendered; fitMonthCells() then hides whatever doesn't fit the cell
        // at its current height. Keeping them in the DOM means a window resize can reveal
        // them again without a full re-render.
        const itemsWrap = cell.createDiv({ cls: "brewin-month-items" });
        const items = (byDay.get(iso) ?? []).filter(isChipItem);
        items.forEach((it) => itemsWrap.appendChild(this.chip(it)));
        const more = pressable(itemsWrap.createDiv({ cls: "brewin-month-more brewin-hidden" }));
        more.addEventListener("click", () => { this.view = "day"; this.anchor = iso; void this.render(); });
      }

      if (segs.length) {
        const overlay = row.createDiv({ cls: "brewin-month-bars" });
        segs.forEach((seg) => overlay.appendChild(this.bar(seg, 7)));
      }
    }

    // Fit after layout, then again whenever the pane is resized — the whole point is that
    // the grid tracks the window rather than a fixed row height.
    window.requestAnimationFrame(() => this.fitMonthCells(wrap));
    this.monthResize = new ResizeObserver(() => this.fitMonthCells(wrap));
    this.monthResize.observe(wrap);
  }

  /**
   * Show as many chips per day cell as actually fit, and summarise the rest as "＋N more".
   *
   * Measured rather than a fixed cap: rows now stretch to fill the window, so a tall pane
   * shows eight items where a short one shows two. At least one chip always survives, so a
   * day with anything on it never looks empty.
   */
  private fitMonthCells(wrap: HTMLElement): void {
    const cells = Array.from(wrap.querySelectorAll<HTMLElement>(".brewin-month-items"));
    for (const itemsWrap of cells) {
      const chips = Array.from(itemsWrap.children).filter(
        (c): c is HTMLElement => c.instanceOf(HTMLElement) && c.hasClass("brewin-chip-item")
      );
      const more = itemsWrap.querySelector<HTMLElement>(".brewin-month-more");
      if (!chips.length) continue;

      chips.forEach((c) => c.removeClass("brewin-hidden"));
      more?.addClass("brewin-hidden");

      const avail = itemsWrap.clientHeight;
      if (avail <= 0) continue; // not laid out yet (pane hidden) — leave it alone

      let visible = chips.length;
      while (visible > 1 && itemsWrap.scrollHeight > avail) {
        chips[--visible].addClass("brewin-hidden");
      }

      let hidden = chips.length - visible;
      if (hidden > 0 && more) {
        more.removeClass("brewin-hidden");
        // The "＋N more" line occupies a row itself, so it can push things over again.
        if (itemsWrap.scrollHeight > avail && visible > 1) {
          chips[--visible].addClass("brewin-hidden");
          hidden++;
        }
        more.setText(`＋${hidden} more`);
      }
    }
  }

  /** A spanning all-day event bar. Positioned by column across `colCount` columns. */
  private bar(seg: BarSegment, colCount: number): HTMLElement {
    const s = seg.span;
    const isTask = s.kind === "task";
    const el = createDiv({
      cls: `brewin-bar${s.done ? " done" : ""}${seg.continuesLeft ? " cont-left" : ""}${seg.continuesRight ? " cont-right" : ""}`,
    });
    // A task has no category of its own — style it the same accent colour its chip already
    // uses (`.brewin-chip-item.kind-task`) rather than routing it through categoryColor.
    const color = isTask ? "var(--interactive-accent)" : categoryColor(this.plugin.settings, s.category);
    el.style.background = `color-mix(in srgb, ${color} 30%, var(--background-primary))`;
    el.style.borderLeft = `3px solid ${color}`;
    if (s.category === "Archived") el.addClass("brewin-archived");
    el.style.left = `calc(${(seg.startCol / colCount) * 100}% + 2px)`;
    el.style.width = `calc(${((seg.endCol - seg.startCol + 1) / colCount) * 100}% - 4px)`;
    el.style.top = `${seg.lane * BAR_H}px`;
    el.setText((isTask ? "● " : "") + (s.recurring ? "🔁 " : "") + (seg.continuesLeft ? "◀ " : "") + s.title);
    if (s.location) el.setAttr("title", `📍 ${s.location}`);
    pressable(el, { label: itemLabel({ kind: s.kind, title: s.title }) + (s.recurring ? ", repeats" : "") });
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      if (this.consumeClick()) return;
      if (isTask) this.openEdit({ kind: "task", path: s.path, title: s.title, date: s.start, allDay: true, start: null, end: null, done: s.done, category: s.category, recurring: s.recurring });
      else this.openEventByPath(s.path, s.start);
    });
    // Right-click: an event's menu (edit, open, delete), or a task's (edit, postpone, skip, open).
    if (!isTask) el.addEventListener("contextmenu", (e) => this.eventContextMenu(e, s.path, s.start));
    else el.addEventListener("contextmenu", (e) => this.taskContextMenu(e, s.path, s.start));
    // Reuse the generic pointer-drag: a whole-span move sets the item's start to the drop day.
    this.makeDraggable(el, {
      kind: s.kind,
      path: s.path,
      title: s.title,
      date: s.start,
      allDay: true,
      start: null,
      end: null,
      done: s.done,
      category: s.category,
      recurring: s.recurring,
    });
    return el;
  }

  private chip(it: CalendarItem): HTMLElement {
    const el = createDiv({ cls: `brewin-chip-item kind-${it.kind} ${it.done ? "done" : ""}` });
    if (it.kind === "event" || it.kind === "project" || it.kind === "training" || it.kind === "external" || it.kind === "session") {
      const color = it.external?.color ?? categoryColor(this.plugin.settings, it.category);
      el.style.borderLeftColor = color;
      el.style.background = `color-mix(in srgb, ${color} 20%, var(--background-modifier-hover))`;
    }
    const project = it.kind === "project" || it.kind === "note" ? ` (${it.path.split("/").pop()?.replace(/\.md$/, "") ?? ""})` : "";
    pressable(el, { label: itemLabel(it) + project + (it.done ? ", done" : "") });
    el.setAttr("data-focus", `item:${it.path}:${it.date}:${it.start ?? ""}:${it.slotTime ?? ""}`);
    if (it.kind === "event" && it.location) el.setAttr("title", `📍 ${it.location}`);
    if (it.category === "Archived") el.addClass("brewin-archived");
    const glyph =
      it.kind === "task" ? "●" : it.kind === "event" ? "▮" : it.kind === "project" ? "◆" : it.kind === "training" ? "▲" : it.kind === "birthday" ? "🎂" : it.kind === "note" ? "☐" : it.kind === "external" ? "📆" : it.kind === "session" ? "⏱" : "◇";
    el.createSpan({ cls: "g", text: glyph + " " });
    // A training session repeats by plan, not by RRULE — the 🔁 would be noise on every one.
    const label = (it.recurring && it.kind !== "training" ? "🔁 " : "") + (it.start ? `${it.start} ${it.title}` : it.title);
    el.createSpan({ text: label });
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      if (this.consumeClick()) return;
      else if (it.kind === "project" || it.kind === "note") void this.plugin.openStepAt(it.path, it.line ?? 0, () => runAsync(async () => this.render()));
      else if (it.kind === "training") void this.plugin.openTraining(it);
      else if (it.kind === "birthday") void this.plugin.openPath(it.path);
      else if (it.kind === "external") this.plugin.openExternal(it);
      else if (it.kind === "session") this.plugin.openFocus(it.path, this.leaf);
      else this.openEdit(it);
    });
    if (it.kind === "event") {
      el.addEventListener("contextmenu", (e) => this.eventContextMenu(e, it.path, it.date));
    } else if (it.kind === "task") {
      el.addEventListener("contextmenu", (e) => this.taskContextMenu(e, it.path, it.date));
    }
    this.makeDraggable(el, it);
    return el;
  }

  // ── Week / Day (time grid) ──
  private renderTimeGrid(root: HTMLElement, byDay: Map<string, CalendarItem[]>, spans: ReturnType<typeof allDaySpans>, days: string[]): void {
    const wrap = root.createDiv({ cls: "brewin-timegrid" });

    // Header row (day labels)
    const header = wrap.createDiv({ cls: "brewin-tg-header" });
    header.createDiv({ cls: "brewin-tg-gutter" });
    const today = todayISO();
    for (const iso of days) {
      const d = parseISO(iso)!;
      const h = header.createDiv({ cls: "brewin-tg-daycol" + (iso === today ? " istoday" : ""), attr: { "data-focus": `dayhead:${iso}` } });
      pressable(h, { label: `${d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })}${iso === today ? ", today" : ""} — open the day` });
      h.createDiv({ cls: "brewin-tg-dow", text: d.toLocaleString("default", { weekday: "short", timeZone: "UTC" }) });
      h.createDiv({ cls: "brewin-tg-date", text: String(d.getUTCDate()) });
      h.addEventListener("click", () => { this.view = "day"; this.anchor = iso; void this.render(); });
    }

    // All-day band: spanning event bars overlaid on per-day task/habit chips.
    // Collapsible, because on a phone it can push the actual hour grid off screen.
    const segs = segmentsForWeek(spans, days);
    const lanes = laneCount(segs);
    const open = this.plugin.settings.allDayOpen;
    const chipsByDay = new Map(
      days.map((iso) => [iso, (byDay.get(iso) ?? []).filter((i) => i.allDay && i.kind !== "event")])
    );
    const hiddenCount =
      segs.length + [...chipsByDay.values()].reduce((sum, list) => sum + list.length, 0);

    const allday = wrap.createDiv({ cls: "brewin-tg-allday" + (open ? "" : " is-collapsed") });
    const alldayGutter = allday.createDiv({ cls: "brewin-tg-gutter brewin-tg-allday-toggle" });
    alldayGutter.createSpan({ cls: "brewin-expander", text: open ? "▾" : "▸" });
    alldayGutter.createSpan({ text: "all-day" });
    // Collapsed, the count is the only clue anything is up there — so always show it.
    if (!open && hiddenCount) alldayGutter.createSpan({ cls: "brewin-count", text: String(hiddenCount) });
    alldayGutter.setAttr("role", "button");
    alldayGutter.setAttr("tabindex", "0");
    alldayGutter.setAttr("aria-expanded", String(open));
    alldayGutter.setAttr(
      "aria-label",
      open ? "Collapse the all-day row" : `Expand the all-day row (${hiddenCount} item${hiddenCount === 1 ? "" : "s"})`
    );
    const toggle = async () => {
      this.plugin.settings.allDayOpen = !this.plugin.settings.allDayOpen;
      await this.plugin.saveSettings();
      void this.render();
    };
    alldayGutter.addEventListener("click", () => runAsync(toggle));
    alldayGutter.addEventListener("keydown", (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        void toggle();
      }
    });

    if (open) {
      const area = allday.createDiv({ cls: "brewin-tg-allday-area" });
      area.style.setProperty("--bars-h", `${lanes * BAR_H}px`);
      const cols = area.createDiv({ cls: "brewin-tg-allday-cols" });
      cols.style.gridTemplateColumns = `repeat(${days.length}, 1fr)`;
      for (const iso of days) {
        const col = cols.createDiv({ cls: "brewin-tg-allday-col", attr: { "data-drop": "allday", "data-date": iso } });
        (chipsByDay.get(iso) ?? []).forEach((it) => col.appendChild(this.chip(it)));
        col.addEventListener("dblclick", () => this.newEvent(iso));
        this.wireCreateOnHold(col, iso, ".brewin-chip-item");
      }
      if (segs.length) {
        const overlay = area.createDiv({ cls: "brewin-tg-bars" });
        segs.forEach((seg) => overlay.appendChild(this.bar(seg, days.length)));
      }
    } else {
      // A thin strip rather than nothing, so the row stays visible and tappable.
      // Deliberately NOT a drop target: collapsed, there's no column under the pointer to
      // say which day was meant, and silently dropping onto the first day would be wrong.
      allday.createDiv({ cls: "brewin-tg-allday-stub" }).addEventListener("click", () => runAsync(toggle));
    }

    // Scrollable hour grid, drawn one row per slot at the chosen resolution.
    const hourPx = this.hourPx;
    const slot = this.slotMinutes;
    const slotPx = (hourPx * slot) / 60;
    const slotCount = (24 * 60) / slot;

    const body = wrap.createDiv({ cls: "brewin-tg-body" });
    const gutter = body.createDiv({ cls: "brewin-tg-gutter-col" });
    for (let i = 0; i < slotCount; i++) {
      const mins = i * slot;
      const onHour = mins % 60 === 0;
      const cell = gutter.createDiv({ cls: "brewin-tg-hour" + (onHour ? "" : " sub") });
      cell.style.height = `${slotPx}px`;
      // Label hours and half-hours; quarter lines stay unlabelled so 15-min zoom
      // gains precision without turning the gutter into 96 numbers.
      if (mins % 30 === 0) cell.setText(formatHM(mins));
    }

    for (const iso of days) {
      const col = body.createDiv({ cls: "brewin-tg-col", attr: { "data-drop": "time", "data-date": iso } });
      col.style.height = `${24 * hourPx}px`;
      for (let i = 0; i < slotCount; i++) {
        const mins = i * slot;
        const line = col.createDiv({ cls: "brewin-tg-line" + (mins % 60 === 0 ? "" : " sub") });
        line.style.top = `${(mins / 60) * hourPx}px`;
      }
      // Live "now" indicator, on today's column only.
      if (iso === today) {
        const nowEl = col.createDiv({ cls: "brewin-now-line" });
        nowEl.createDiv({ cls: "brewin-now-dot" });
        this.nowLines.push(nowEl);
      }
      col.addEventListener("dblclick", () => this.newEvent(iso));
      this.wireCreateOnHold(col, iso, ".brewin-tg-event", (y) => formatHM(this.timeFromY(col, y)));
      // Overlapping blocks share the column side by side instead of covering each other.
      const timed = (byDay.get(iso) ?? []).filter((i) => !i.allDay);
      const places = packOverlaps(timed.map((it) => blockRange(it.start, it.end)));
      timed.forEach((it, idx) => {
        const box = timeBox(it.start, it.end, hourPx);
        const place = places[idx];
        const ev = col.createDiv({ cls: `brewin-tg-event kind-${it.kind} ${it.done ? "done" : ""}` });
        if (it.kind === "event" || it.kind === "training" || it.kind === "external" || it.kind === "session") {
          const color = it.external?.color ?? categoryColor(this.plugin.settings, it.category);
          ev.style.borderLeftColor = color;
          ev.style.background = `color-mix(in srgb, ${color} 25%, var(--background-primary))`;
        }
        ev.style.top = `${box.topPx}px`;
        ev.style.height = `${box.heightPx}px`;
        // 2px inset each side leaves a visible gap between neighbouring blocks.
        ev.style.left = `calc(${(place.column / place.columns) * 100}% + 2px)`;
        ev.style.width = `calc(${(place.span / place.columns) * 100}% - 4px)`;
        if (place.columns > 1) ev.addClass("shared");
        pressable(ev, { label: itemLabel(it) + (it.done ? ", done" : "") });
        ev.setAttr("data-focus", `item:${it.path}:${it.date}:${it.start ?? ""}:${it.slotTime ?? ""}`);
        ev.createDiv({ cls: "t", text: (it.kind === "training" ? (it.done ? "✓ " : "▲ ") : it.recurring ? "🔁 " : "") + it.title });
        if (it.start) ev.createDiv({ cls: "time", text: it.end ? `${it.start}–${it.end}` : it.start });
        if (it.location) ev.createDiv({ cls: "loc", text: `📍 ${it.location}` });
        ev.addEventListener("click", (e) => {
          e.stopPropagation();
          if (this.consumeClick()) return;
          // One slot of a multi-slot task: ticking it is the frequent action, not editing —
          // but only for the task's actual CURRENT occurrence. A future virtual occurrence
          // (now that recurring tasks expand across the whole visible range) can't be ticked
          // before it arrives; it opens edit instead, same as a plain future chip would.
          const currentTask = it.slotTime ? this.plugin.store.getByPath(it.path) : null;
          const currentOcc = currentTask ? (currentTask.recurrenceAnchor === "due" ? currentTask.due : currentTask.scheduled) : null;
          if (it.kind === "training") void this.plugin.openTraining(it);
          else if (it.kind === "external") this.plugin.openExternal(it);
          else if (it.kind === "session") this.plugin.openFocus(it.path, this.leaf);
          else if (it.slotTime && currentTask && it.date === currentOcc) void this.toggleSlot(it);
          else this.openEdit(it);
        });
        if (it.kind === "event") {
          ev.addEventListener("contextmenu", (e) => this.eventContextMenu(e, it.path, it.date));
        } else if (it.kind === "task") {
          ev.addEventListener("contextmenu", (e) => this.taskContextMenu(e, it.path, it.date));
        }
        this.makeDraggable(ev, it);
        if ((it.kind === "task" || it.kind === "event" || it.kind === "project" || it.kind === "note") && it.start && it.end && !it.slotTime) this.addResizeHandle(ev, it, col);
      });
      this.wireRangeSelect(col, iso);
    }
    this.positionNowLines();

    // Focus the grid on the current time when today is on screen, otherwise 07:00 — unless this is a
    // redraw of the same view, which stays where it was scrolled to.
    const showsToday = days.includes(today);
    const focusMinutes = showsToday ? nowMinutes() : 7 * 60;
    const keep = this.keepGridScroll;
    window.setTimeout(() => {
      if (keep !== null) {
        body.scrollTop = keep;
        return;
      }
      const y = (focusMinutes / 60) * hourPx;
      // Sit the moment about a third down the viewport so there's context either side.
      body.scrollTop = Math.max(0, y - body.clientHeight / 3);
    }, 0);
  }

  // ── Resize and mark-a-span (pointer-based → works on desktop and touch) ──

  /**
   * The bottom edge of a timed task or event: drag it to change when the block ends — snapped as a
   * drop is, and never shorter than one snap. Its own handle, so it never starts the block's drag.
   */
  private addResizeHandle(block: HTMLElement, it: CalendarItem, col: HTMLElement): void {
    const handle = block.createDiv({ cls: "brewin-tg-resize", attr: { "aria-hidden": "true", title: "Drag to change when it ends" } });
    handle.addEventListener("pointerdown", (down: PointerEvent) => {
      if (down.button !== 0 && down.pointerType === "mouse") return;
      down.preventDefault();
      down.stopPropagation(); // not the block's press-and-hold drag, and not its click
      const start = minutesOfDay(it.start) ?? 0;
      const snap = Math.min(15, this.slotMinutes);
      let end = minutesOfDay(it.end) ?? start + 60;
      const doc = handle.doc;
      const timeEl = block.querySelector<HTMLElement>(".time");
      try {
        handle.setPointerCapture(down.pointerId);
      } catch {
        /* best-effort */
      }
      block.addClass("brewin-resizing");
      const move = (m: PointerEvent) => {
        end = Math.max(start + snap, this.timeFromY(col, m.clientY));
        block.style.height = `${((end - start) / 60) * this.hourPx}px`;
        timeEl?.setText(`${it.start}–${formatHM(end)}`);
      };
      const finish = (keep: boolean) => {
        doc.removeEventListener("pointermove", move);
        doc.removeEventListener("pointerup", up);
        doc.removeEventListener("pointercancel", cancel);
        block.removeClass("brewin-resizing");
        this.suppressClickUntil = Date.now() + CLICK_AFTER_DROP_MS;
        if (keep) void this.resizeTo(it, formatHM(end));
        else void this.render();
      };
      const up = () => finish(true);
      const cancel = () => finish(false);
      doc.addEventListener("pointermove", move);
      doc.addEventListener("pointerup", up);
      doc.addEventListener("pointercancel", cancel);
    });
  }

  /** A block's new end: written for a one-off; a repeating one asks which occurrences, as a move does. */
  private async resizeTo(it: CalendarItem, end: string): Promise<void> {
    if (end === it.end || !it.start) return void this.render();
    const start = it.start;
    if (it.kind === "project" || it.kind === "note") {
      const step = await this.plugin.findStep(it.path, it.line ?? -1);
      if (!step) new Notice("That line has changed in its note since it was read.");
      else await this.writeStep(step, { scheduled: step.scheduled ?? it.date, endDate: step.endDate ?? null, startTime: start, endTime: end }, `“${plainText(step.text)}” now ends at ${end}`);
    } else if (it.kind === "task") {
      const task = this.plugin.store.getByPath(it.path);
      if (!task) return;
      if (task.recurrence) {
        new RecurrenceScopeModal(
          this.app,
          (scope) => runAsync(async () => {
            if (!scope) return void this.render();
            await this.plugin.act(async () => {
              await this.plugin.store.applyRecurringEdit(task, it.date, scope, { ...this.taskFields(task, it.date), startTime: start, endTime: end });
              return `“${task.title}” now ends at ${end}${scope === "single" ? " — this time only" : ""}`;
            });
            void this.render();
          }),
          { title: "Change a repeating task", prompt: `“${task.title}” repeats. Which occurrences should end at ${end}?` }
        ).open();
        return;
      }
      await this.plugin.act(async () => {
        await this.plugin.store.scheduleAt(task, it.date, start, end);
        return `“${task.title}” now ends at ${end}`;
      });
    } else if (it.kind === "event") {
      const ev = this.plugin.events.getByPath(it.path);
      if (!ev) return;
      if (ev.endDate) {
        new Notice("A block running over several days is changed in its window.");
        return void this.render();
      }
      if (ev.recurrence) {
        new RecurrenceScopeModal(
          this.app,
          (scope) => runAsync(async () => {
            if (!scope) return void this.render();
            await this.plugin.act(async () => {
              await this.plugin.events.applyRecurringEdit(ev, it.date, scope, {
                title: ev.title,
                date: it.date,
                endDate: null,
                allDay: false,
                startTime: start,
                endTime: end,
                category: ev.originalCategory,
                recurrence: ev.recurrence,
              });
              return `“${ev.title}” now ends at ${end}${scope === "single" ? " — this time only" : ""}`;
            });
            void this.render();
          }),
          { title: "Change a repeating event", prompt: `“${ev.title}” repeats. Which occurrences should end at ${end}?` }
        ).open();
        return;
      }
      await this.plugin.act(async () => {
        await this.plugin.events.setEnd(ev, end);
        return `“${ev.title}” now ends at ${end}`;
      });
    }
    void this.render();
  }

  /**
   * With a mouse, press on empty grid and drag to mark a span — then choose a task or an event for it.
   * (A finger keeps press-and-hold, which asks the same for one point.)
   */
  private wireRangeSelect(col: HTMLElement, dateISO: string): void {
    col.addEventListener("pointerdown", (down: PointerEvent) => {
      if (down.pointerType !== "mouse" || down.button !== 0) return;
      if ((down.target as HTMLElement | null)?.closest(".brewin-tg-event")) return;
      const doc = col.doc;
      const snap = Math.min(15, this.slotMinutes);
      const from = this.timeFromY(col, down.clientY);
      let to = from;
      let box: HTMLElement | null = null;
      const span = () => [Math.min(from, to), Math.max(from, to) + snap] as const;
      const end = () => {
        doc.removeEventListener("pointermove", move);
        doc.removeEventListener("pointerup", up, true);
        doc.removeEventListener("pointercancel", cancel, true);
        box?.remove();
        if (this.rangeSelect === select) this.rangeSelect = null;
      };
      const cancel = () => end();
      const select = { drawing: () => !!box, cancel };
      const move = (m: PointerEvent) => {
        // The button came up without a pointerup reaching us — a menu opened under the pointer
        // takes the release — so the drag is over. Without this the block followed the mouse.
        if (!(m.buttons & 1)) return cancel();
        if (!box && Math.abs(m.clientY - down.clientY) < 6) return;
        to = this.timeFromY(col, m.clientY);
        box ??= col.createDiv({ cls: "brewin-snap-preview brewin-range-preview" });
        const [lo, hi] = span();
        box.style.top = `${(lo / 60) * this.hourPx}px`;
        box.style.height = `${((hi - lo) / 60) * this.hourPx}px`;
        box.setText(`${formatHM(lo)}–${formatHM(hi)}`);
      };
      const up = (u: PointerEvent) => {
        const drew = !!box;
        end();
        if (!drew) return; // a click, not a drag
        const [lo, hi] = span();
        this.createMenuAt(u.clientX, u.clientY, dateISO, formatHM(lo), formatHM(Math.min(hi, 24 * 60 - 1)));
      };
      this.rangeSelect?.cancel();
      this.rangeSelect = select;
      doc.addEventListener("pointermove", move);
      // Caught on the way down, so nothing under the pointer can stop it reaching us.
      doc.addEventListener("pointerup", up, true);
      doc.addEventListener("pointercancel", cancel, true);
    });
  }

  /** A task's fields, for writing an edited occurrence of it. */
  private taskFields(task: Task, scheduled: string): NewTaskFields {
    return fieldsOf(task, scheduled);
  }

  // ── Drag & drop (pointer-based → works on desktop and touch) ──

  /** Wire an item element for dragging. Project tasks are fixed (surfaced from a project note,
   *  not owned by this store). Recurring tasks and events both drag — the drop asks which
   *  occurrences to move, same "single/following/all" scope either kind. */
  private makeDraggable(el: HTMLElement, item: CalendarItem): void {
    // Training belongs to the Fitness plan and a birthday to the person; neither is this calendar's
    // to move. A project's step is: dragging it rewrites its line in the note.
    // Another calendar's events are that calendar's.
    if (item.kind === "training" || item.kind === "birthday" || item.kind === "external" || item.kind === "session") return;
    el.addClass("brewin-draggable");

    let ghost: HTMLElement | null = null;
    const teardown = () => {
      ghost?.remove();
      ghost = null;
      el.removeClass("brewin-drag-src");
      el.removeClass("brewin-drag-ready");
      this.contentEl.removeClass("brewin-is-dragging");
      this.clearHighlight();
      this.hideSnap();
    };

    attachLongPressDrag(el, {
      holdMs: this.plugin.settings.dragHoldMs,
      onArm: () => {
        // The hold is only discoverable if arming is visible — and felt, where supported.
        el.addClass("brewin-drag-ready");
        el.addClass("brewin-drag-src");
        this.contentEl.addClass("brewin-is-dragging");
        // On this pane's own document: in a pop-out window the main window's body is elsewhere.
        ghost = el.doc.body.createDiv({ cls: "brewin-drag-ghost" });
        ghost.setText(item.title);
        hapticTick();
      },
      onMove: (x, y) => {
        if (ghost) {
          ghost.style.left = x + 10 + "px";
          ghost.style.top = y + 10 + "px";
        }
        this.highlightDrop(x, y);
        this.updateSnapPreview(item, x, y);
      },
      onDrop: (x, y) => {
        teardown();
        // A mouse drag ends with a click; swallow it so the note doesn't also open.
        this.suppressClickUntil = Date.now() + CLICK_AFTER_DROP_MS;
        void this.handleDrop(item, x, y);
      },
      onCancel: teardown,
    });
  }

  private dropTargetAt(x: number, y: number): HTMLElement | null {
    const el = this.contentEl.doc.elementFromPoint(x, y) as HTMLElement | null;
    return el?.closest("[data-drop]") as HTMLElement | null;
  }

  private highlightDrop(x: number, y: number): void {
    this.clearHighlight();
    this.dropTargetAt(x, y)?.addClass("brewin-drop-hover");
  }

  private clearHighlight(): void {
    this.contentEl.findAll(".brewin-drop-hover").forEach((e) => e.removeClass("brewin-drop-hover"));
  }

  private async handleDrop(item: CalendarItem, x: number, y: number): Promise<void> {
    const target = this.dropTargetAt(x, y);
    if (!target) return;
    const type = target.getAttribute("data-drop");

    // The "This week" / "This month" panel: dropped here, a task loses its day/time and goes
    // back into that bucket.
    if (type === "week" || type === "month") {
      await this.dropIntoBucket(item, target, type);
      return;
    }
    // The "To plan" panel's Inbox: no date at all.
    if (type === "inbox") {
      const task = item.kind === "task" ? this.plugin.store.getByPath(item.path) : null;
      if (!task) return void new Notice("Only tasks can go back to the inbox.");
      if (task.recurrence) return void new Notice(`“${task.title}” repeats — edit the series to change when it happens.`);
      await this.plugin.act(async () => {
        await this.plugin.store.backToInbox({ ...task, week: null, month: null });
        return `“${task.title}” is back in the inbox`;
      });
      void this.render();
      return;
    }

    const date = target.getAttribute("data-date");
    if (!date) return; // day / all-day / time targets all carry a concrete date

    // A step or a checkbox task: the day and time are written on its line.
    if (item.kind === "note" || item.kind === "project") {
      const step = await this.plugin.findStep(item.path, item.line ?? -1);
      if (!step) return void new Notice("That line has changed in its note since it was read.");
      const to = type === "time" ? "time" : type === "allday" ? "allday" : "day";
      const when = stepDrop(step, item.date, date, to, to === "time" ? this.timeFromY(target, y) : null, this.plugin.settings.defaultTaskMinutes);
      await this.writeStep(step, when, `“${plainText(step.text)}” → ${shortDate(when.scheduled)}${to === "time" ? ` ${when.startTime}` : to === "allday" ? ", all day" : ""}`);
      void this.render();
      return;
    }

    if (item.kind === "task") {
      const stored = this.plugin.store.getByPath(item.path);
      if (!stored) return;
      // Dropping onto a real day or time slot commits the task to that day, so it leaves the
      // loose week/month bucket — strip both here so the same persist that sets the date also
      // clears them.
      const task = stored.week || stored.month ? { ...stored, week: null, month: null } : stored;
      if (task.recurrence) {
        // item.date is the occurrence actually dragged, which is rarely the anchor date —
        // the scope maths needs the occurrence, not task.scheduled.
        this.moveRecurringTask(task, item.date, date, type, target, y);
        return;
      }
      await this.plugin.act(async () => {
        if (type === "time") {
          // Dropped into the hour grid → give it a time block, keeping its duration if it
          // already had one, otherwise the default length.
          const minutes = this.timeFromY(target, y);
          const start = formatHM(minutes);
          // Its own length when it had times; else its estimate; else the default block.
          const dur = (task.startTime && task.endTime ? durationMinutes(task.startTime, task.endTime) : null) ?? (task.estimate || null);
          await this.plugin.store.scheduleAt(
            task,
            date,
            start,
            dur ? addMinutesHM(start, dur) : null,
            this.plugin.settings.defaultTaskMinutes
          );
          return `“${task.title}” → ${shortDate(date)} ${start}`;
        }
        if (type === "allday") {
          // The ALL DAY band explicitly means "no particular time".
          await this.plugin.store.scheduleAt(task, date, null, null);
          return `“${task.title}” → ${shortDate(date)}, all day`;
        }
        // A month cell just changes the day — keep any time the task already had, or
        // dragging a 09:00 task across the month would silently strip it.
        await this.plugin.store.setScheduled(task, date);
        return `“${task.title}” → ${shortDate(date)}`;
      });
      void this.render();
      return;
    } else if (item.kind === "event") {
      const ev = this.plugin.events.getByPath(item.path);
      if (!ev) return;
      // The three targets mean three different things — conflating "allday" with "day"
      // is what let a timed event land in the ALL DAY band while staying timed.
      const intent: DropIntent =
        type === "time"
          ? { kind: "time", start: formatHM(this.timeFromY(target, y)) }
          : type === "allday"
            ? { kind: "allDay" }
            : { kind: "date" };

      if (ev.recurrence) {
        // item.date is the occurrence that was actually dragged, which is rarely the
        // series' anchor date — the scope maths needs the occurrence, not ev.date.
        this.moveRecurring(ev, item.date, date, intent);
        return;
      }

      await this.plugin.act(async () => {
        await this.plugin.events.reschedule(ev, date, intent);
        return intent.kind === "time"
          ? `“${ev.title}” → ${shortDate(date)} ${intent.start}`
          : intent.kind === "allDay"
            ? `“${ev.title}” → ${shortDate(date)}, all day`
            : `“${ev.title}” → ${shortDate(date)}`;
      });
      void this.render();
      return;
    }
  }

  /**
   * A calendar item dragged onto the "This week" / "This month" panel: strip its concrete day
   * and time and file the task under that bucket instead — the reverse of dragging a panel row
   * out onto the grid. Tasks only; events have no bucket, and a recurring task's dates belong
   * to its series. Filing into one bucket clears the other.
   */
  private async dropIntoBucket(item: CalendarItem, target: HTMLElement, kind: "week" | "month"): Promise<void> {
    if (item.kind !== "task") {
      new Notice(`Only tasks can be moved to the ${kind} list.`);
      return;
    }
    const task = this.plugin.store.getByPath(item.path);
    if (!task) return;
    if (task.recurrence) {
      new Notice(`"${task.title}" repeats — edit the series to change when it happens.`);
      return;
    }
    const key = target.getAttribute("data-bucket");
    if (!key) return;
    await this.plugin.act(async () => {
      await this.plugin.store.updateFields(task, {
        scheduled: null,
        startTime: null,
        endTime: null,
        endDate: null,
        week: kind === "week" ? key : null,
        month: kind === "month" ? key : null,
      });
      return `“${task.title}” → this ${kind}`;
    });
    void this.render();
  }

  /**
   * Dropping one occurrence of a repeating event: ask what it should apply to, then hand
   * off to the same `applyRecurringEdit` the edit window uses, so a dragged change and a
   * typed one can't diverge.
   */
  private moveRecurring(
    ev: EventItem,
    occurrenceISO: string,
    newDate: string,
    intent: DropIntent
  ): void {
    // Preserve the event's length rather than the old clock time.
    const dur = ev.startTime && ev.endTime ? durationMinutes(ev.startTime, ev.endTime) : null;
    const toAllDay = intent.kind === "allDay" || (intent.kind === "date" && ev.allDay);
    const start = intent.kind === "time" ? intent.start : toAllDay ? null : ev.startTime;
    const end = start ? (dur ? addMinutesHM(start, dur) : ev.endTime) : null;
    // A multi-day event keeps its LENGTH, not its old end date — dropping endDate here
    // would silently flatten a three-day event into one.
    const spanDays = ev.endDate && ev.endDate > ev.date ? dayDelta(ev.date, ev.endDate) : 0;
    const endDate = spanDays > 0 ? shiftISO(newDate, spanDays) : null;

    new RecurrenceScopeModal(
      this.app,
      (scope) => runAsync(async () => {
        if (!scope) return; // dismissed — leave the series untouched
        await this.plugin.act(async () => {
          await this.plugin.events.applyRecurringEdit(ev, occurrenceISO, scope, {
            title: ev.title,
            date: newDate,
            endDate,
            allDay: toAllDay,
            startTime: start,
            endTime: end,
            category: ev.originalCategory,
            recurrence: ev.recurrence,
          });
          return scope === "single"
            ? `“${ev.title}” moved to ${shortDate(newDate)} — this occurrence only`
            : scope === "following"
              ? `“${ev.title}” and later occurrences moved to ${shortDate(newDate)}`
              : `Every “${ev.title}” moved`;
        });
        void this.render();
      }),
      {
        title: "Move recurring event",
        prompt: `"${ev.title}" repeats. Which occurrences should move to ${newDate}?`,
        labels: {
          single: `This occurrence only (${occurrenceISO})`,
          following: "This and all following occurrences",
          all: "Every occurrence — shift the whole series",
        },
      }
    ).open();
  }

  /** The task-side mirror of `moveRecurring` — same scope prompt, `applyRecurringEdit` instead
   *  of the event store's. */
  private moveRecurringTask(
    task: Task,
    occurrenceISO: string,
    newDate: string,
    type: string | null,
    target: HTMLElement,
    y: number
  ): void {
    let startTime: string | null;
    let endTime: string | null;
    if (type === "time") {
      startTime = formatHM(this.timeFromY(target, y));
      const dur = task.startTime && task.endTime
        ? durationMinutes(task.startTime, task.endTime)
        : task.estimate || this.plugin.settings.defaultTaskMinutes;
      endTime = addMinutesHM(startTime, dur);
    } else if (type === "allday") {
      startTime = null;
      endTime = null;
    } else {
      // Month cell: keep whatever time it already had.
      startTime = task.startTime;
      endTime = task.endTime;
    }

    const fields: NewTaskFields = { ...this.taskFields(task, newDate), startTime, endTime };

    new RecurrenceScopeModal(
      this.app,
      (scope) => runAsync(async () => {
        if (!scope) return; // dismissed — leave the series untouched
        await this.plugin.act(async () => {
          await this.plugin.store.applyRecurringEdit(task, occurrenceISO, scope, fields);
          return scope === "single"
            ? `“${task.title}” moved to ${shortDate(newDate)} — this occurrence only`
            : scope === "following"
              ? `“${task.title}” and later occurrences moved to ${shortDate(newDate)}`
              : `Every “${task.title}” moved`;
        });
        void this.render();
      }),
      {
        title: "Move recurring task",
        prompt: `"${task.title}" repeats. Which occurrences should move to ${newDate}?`,
        labels: {
          single: `This occurrence only (${occurrenceISO})`,
          following: "This and all following occurrences",
          all: "Every occurrence — shift the whole series",
        },
      }
    ).open();
  }

  /**
   * Snap the pointer Y within a time column to a grid slot. Snapping follows the visible
   * resolution but never coarser than 15 min, so a drop always lands on a line you can see.
   */
  private timeFromY(colEl: HTMLElement, clientY: number): number {
    const rect = colEl.getBoundingClientRect();
    const mins = ((clientY - rect.top) / this.hourPx) * 60;
    const snap = Math.min(15, this.slotMinutes);
    const snapped = Math.round(mins / snap) * snap;
    return Math.max(0, Math.min(24 * 60 - snap, snapped));
  }

  /** Returns true (and resets) if the pending click should be swallowed after a drag. */
  private consumeClick(): boolean {
    if (Date.now() < this.suppressClickUntil) {
      this.suppressClickUntil = 0;
      return true;
    }
    return false;
  }

  private newEvent(dateISO: string): void {
    new EventModal(this.app, this.plugin.events, this.plugin.settings, () => runAsync(async () => this.render()), dateISO)
      .withTemplateLibrary(this.plugin.templates)
      .open();
  }

  /**
   * Long-press empty grid space → a small menu offering to create a task or event there.
   * `exclude` is a selector for the item elements sharing this container (chips, blocks) —
   * a press that lands on one of those is somebody else's gesture (drag, tap-to-open), not
   * a request to create something new here.
   */
  private wireCreateOnHold(
    el: HTMLElement,
    dateISO: string,
    exclude: string,
    timeAt?: (clientY: number) => string
  ): void {
    attachLongPressTap(el, {
      holdMs: this.plugin.settings.dragHoldMs,
      onLongPress: (x, y, target) => {
        if (target instanceof HTMLElement && target.closest(exclude)) return;
        // A mouse that has started marking out a block is dragging, not holding; one that hasn't
        // has chosen the menu, so the range-select stops listening.
        if (this.rangeSelect?.drawing()) return;
        this.rangeSelect?.cancel();
        hapticTick();
        this.createMenuAt(x, y, dateISO, timeAt ? timeAt(y) : null);
      },
    });
  }

  /** The menu itself — same choice either way, just prefilled with where the press landed. */
  private createMenuAt(x: number, y: number, dateISO: string, time: string | null, end: string | null = null): void {
    const menu = new Menu();
    const label = time ? `${dateISO} ${time}${end ? `–${end}` : ""}` : dateISO;
    menu.addItem((i) =>
      i
        .setTitle(`New task · ${label}`)
        .setIcon("check-circle")
        .onClick(() =>
          new CaptureModal(this.app, this.plugin.store, this.plugin.settings, () => runAsync(async () => this.render()), undefined, undefined, {
            scheduled: dateISO,
            startTime: time ?? undefined,
            endTime: end ?? undefined,
          })
            .withTemplateLibrary(this.plugin.templates)
            .open()
        )
    );
    menu.addItem((i) =>
      i
        .setTitle(`New event · ${label}`)
        .setIcon("calendar")
        .onClick(() =>
          new EventModal(this.app, this.plugin.events, this.plugin.settings, () => runAsync(async () => this.render()), dateISO, undefined, time ?? undefined, end ?? undefined)
            .withTemplateLibrary(this.plugin.templates)
            .open()
        )
    );
    // Or give this slot to something already on a list. Repeating tasks move by dragging, which asks
    // which times; fixed-time ones keep theirs.
    menu.addItem((i) =>
      i
        .setTitle(`Existing task or step… · ${label}`)
        .setIcon("calendar-clock")
        .onClick(() =>
          void openSchedulePicker(this.plugin, (what) => void this.placeExisting(what, dateISO, time, end), (w) => !("task" in w) || (!w.task.recurrence && !w.task.times?.length))
        )
    );
    // The point of long-pressing a day is that you already know what you want to put there, so
    // the library belongs in this menu rather than two modals away.
    if (this.plugin.templates.list().length > 0) {
      menu.addItem((i) =>
        i
          .setTitle(`From template… · ${label}`)
          .setIcon("copy-plus")
          .onClick(() => this.plugin.pickTemplate(dateISO, time ?? undefined))
      );
    }
    menu.showAtPosition({ x, y });
  }

  /** An existing task or step, put on the held day or slot, with Undo. */
  private async placeExisting(what: Schedulable, date: string, time: string | null, end: string | null): Promise<void> {
    if ("task" in what) {
      const t = what.task;
      const startTime = time;
      const endTime = time ? (end ?? addMinutesHM(time, t.estimate || this.plugin.settings.defaultTaskMinutes)) : null;
      await this.plugin.act(async () => {
        await this.plugin.store.updateFields(t, { scheduled: date, endDate: null, startTime, endTime, week: null, month: null });
        return `“${t.title}” → ${shortDate(date)}${time ? ` ${time}` : ", all day"}`;
      });
    } else {
      const step = what.step;
      const length = end && time ? durationMinutes(time, end) : null;
      const when = stepDrop(step, step.scheduled ?? date, date, time ? "time" : "allday", time ? minutesOfDay(time) : null, length ?? this.plugin.settings.defaultTaskMinutes);
      // A block marked out on the grid sets the length, whatever the step had.
      if (end) when.endTime = end;
      await this.writeStep(step, when, `“${plainText(step.text)}” → ${shortDate(when.scheduled)}${time ? ` ${time}` : ", all day"}`);
    }
    void this.render();
  }

  private async writeStep(step: ProjectTask, when: Parameters<ProjectTaskSource["schedule"]>[1], message: string): Promise<void> {
    await this.plugin.act(async () =>
      (await new ProjectTaskSource(this.app, this.plugin.settings).schedule(step, when)) ? message : "That line has changed since it was read, so it was left as it is."
    );
  }

  /** Click an event/task → open its edit modal (with an Open-note button inside). */
  private openEdit(item: CalendarItem): void {
    if (item.kind === "event") this.openEventByPath(item.path, item.date);
    else if (item.kind === "task") {
      const t = this.plugin.store.getByPath(item.path);
      if (t) new CaptureModal(this.app, this.plugin.store, this.plugin.settings, () => runAsync(async () => this.render()), t).open();
    }
  }

  private openEventByPath(path: string, occurrenceISO?: string): void {
    const ev = this.plugin.events.getByPath(path);
    if (ev) new EventModal(this.app, this.plugin.events, this.plugin.settings, () => runAsync(async () => this.render()), ev, occurrenceISO).open();
  }

  /** Right-click an event on the calendar → edit, open its note, or delete it. */
  private eventContextMenu(e: MouseEvent, path: string, occurrenceISO: string): void {
    const ev = this.plugin.events.getByPath(path);
    if (!ev) return;
    e.preventDefault();
    const menu = new Menu();

    menu.addItem((i) => i.setTitle("Edit event…").setIcon("pencil").onClick(() => this.openEventByPath(path, occurrenceISO)));
    menu.addItem((i) => i.setTitle("Open note").setIcon("file").onClick(() => this.openNote(path)));
    if (this.plugin.settings.features?.focus !== false) {
      const timing = this.plugin.timer.isRunning(path);
      menu.addItem((i) => i.setTitle(timing ? "Focus timer (timing)" : "Focus timer").setIcon("timer").onClick(() => this.plugin.openFocus(path, this.leaf)));
    }
    menu.addSeparator();
    menu.addItem((i) =>
      i
        .setTitle(ev.recurrence ? "Delete occurrences…" : "Delete event…")
        .setIcon("trash")
        .onClick(() => this.deleteEvent(ev, occurrenceISO))
    );
    menu.showAtMouseEvent(e);
  }

  /**
   * Right-click a task on the calendar → edit, postpone, skip this time, or open its note. A repeating
   * task's later dates are previews: postponing or skipping is offered on the date it is on now.
   */
  private taskContextMenu(e: MouseEvent, path: string, dateISO: string): void {
    const task = this.plugin.store.getByPath(path);
    if (!task) return;
    e.preventDefault();
    const menu = new Menu();
    menu.addItem((i) =>
      i.setTitle("Edit task…").setIcon("pencil").onClick(() => new CaptureModal(this.app, this.plugin.store, this.plugin.settings, () => runAsync(async () => this.render()), task, undefined, undefined, dateISO).open())
    );
    menu.addItem((i) => i.setTitle("Open note").setIcon("file").onClick(() => this.openNote(path)));
    if (!task.recurrence || dateISO === currentOccurrenceISO(task)) {
      menu.addSeparator();
      this.plugin.addPostponeItems(menu, task, () => runAsync(async () => this.render()));
    }
    menu.showAtMouseEvent(e);
  }

  /** Shared delete flow — recurring events ask which occurrences to remove. */
  private deleteEvent(ev: EventItem, occurrenceISO: string): void {
    // Undoable: the toast brings the note back, or the occurrence.
    const finish = async (msg: string, work: () => Promise<void>) => {
      await this.plugin.act(async () => {
        await work();
        return msg;
      });
      void this.render();
    };
    if (ev.recurrence) {
      new RecurrenceScopeModal(
        this.app,
        (scope) => runAsync(async () => {
          if (!scope) return;
          await finish(scope === "all" ? `Deleted “${ev.title}”` : `Updated “${ev.title}”`, () => this.plugin.events.deleteOccurrence(ev, occurrenceISO, scope));
        }),
        {
          title: "Delete recurring event",
          prompt: "Which occurrences should be deleted?",
          labels: {
            single: `This occurrence only (${occurrenceISO})`,
            following: "This and all following occurrences",
            all: "Every occurrence — delete the event",
          },
          danger: true,
        }
      ).open();
      return;
    }
    new ConfirmModal(this.app, {
      title: "Delete event",
      body: `"${ev.title}" will be moved to your vault's trash — recoverable via Obsidian's "Deleted files" setting.`,
      cta: "Delete",
      danger: true,
      onConfirm: () => void finish(`Deleted “${ev.title}”`, () => this.plugin.events.deleteEvent(ev)),
    }).open();
  }

  /** Show a preview box at the snapped time while dragging a timed event over a day column. */
  private updateSnapPreview(item: CalendarItem, x: number, y: number): void {
    const target = this.dropTargetAt(x, y);
    const timeable = item.kind === "event" || item.kind === "task" || item.kind === "note" || item.kind === "project";
    if (timeable && target?.getAttribute("data-drop") === "time") {
      const mins = this.timeFromY(target, y);
      // An all-day item being given a time has no duration yet — preview its estimate, or the default block.
      const estimate = item.kind === "task" ? this.plugin.store.getByPath(item.path)?.estimate : null;
      const dur = item.allDay ? estimate || this.plugin.settings.defaultTaskMinutes : durationMinutes(item.start, item.end);
      if (!this.snapEl || this.snapEl.parentElement !== target) {
        this.hideSnap();
        this.snapEl = target.createDiv({ cls: "brewin-snap-preview" });
      }
      this.snapEl.style.top = `${(mins / 60) * this.hourPx}px`;
      this.snapEl.style.height = `${(dur / 60) * this.hourPx}px`;
      this.snapEl.setText(formatHM(mins));
    } else {
      this.hideSnap();
    }
  }

  private hideSnap(): void {
    this.snapEl?.remove();
    this.snapEl = null;
  }

  /**
   * Tick or untick one time-slot of a multi-slot task straight from the calendar.
   * When this closes the day the store rolls the task to its next occurrence, so it
   * vanishes from today and returns tomorrow with a clean sheet.
   */
  private async toggleSlot(item: CalendarItem): Promise<void> {
    const task = this.plugin.store.getByPath(item.path);
    if (!task || !item.slotTime) return;
    const slot = item.slotTime;
    // Counted from before the tick — the note itself may not have been re-read yet.
    const before = slotProgress(task.times ?? [], task.completeSlots ?? {}, item.date);
    const wasDone = !!task.completeSlots?.[item.date]?.includes(slot);
    await this.plugin.act(async () => {
      const res = await this.plugin.store.toggleSlot(task, slot, item.date);
      if (!res.ok) return `Can't complete “${task.title}” — ${completionRefusal(res)}.`;
      if (wasDone) return `${slot} unticked — “${task.title}”`;
      return before.done + 1 >= before.total ? `“${task.title}” done for the day` : `${slot} ticked — “${task.title}”`;
    });
    void this.render();
  }

  private openNote(path: string): void {
    const f = this.app.vault.getAbstractFileByPath(path);
    if (f instanceof TFile) void this.app.workspace.getLeaf(false).openFile(f);
  }
}

/** The Calendar tab: a pane that draws the calendar into its own content area. */
export class CalendarView extends ItemView {
  private pane: CalendarPane;

  constructor(leaf: WorkspaceLeaf, plugin: BrewinTasksPlugin) {
    super(leaf);
    this.pane = new CalendarPane(plugin, this.contentEl, () => this.leaf);
  }

  getViewType(): string {
    return CALENDAR_VIEW_TYPE;
  }
  getDisplayText(): string {
    return "Calendar";
  }
  getIcon(): string {
    return "calendar";
  }

  async onOpen(): Promise<void> {
    // Its own keys (keys.ts) while it is the active pane — see the dashboard's for why exact modifiers.
    this.scope = new Scope(this.app.scope);
    for (const [mods, key] of CAL_BINDINGS) this.scope.register(mods, key, (e) => (this.onKey(e) ? false : undefined));
    await this.pane.render();
  }

  async onClose(): Promise<void> {
    this.pane.dispose();
  }

  /** A key pressed while the calendar is the active pane. True when it was one of its own. */
  onKey(e: KeyboardEvent): boolean {
    return this.pane.onKey(e);
  }
  render(): Promise<void> {
    return this.pane.render();
  }
  showDay(iso: string): void {
    this.pane.showDay(iso);
  }
  planFor(projectPath: string): Promise<void> {
    return this.pane.planFor(projectPath);
  }
}
