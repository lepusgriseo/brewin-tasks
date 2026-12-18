// Projects and goals: the project list, a project's own page, its progress, timeline and status changes.
// One layer of the dashboard view, split out of dashboardView.ts: a chain of abstract classes, each a
// layer on the one before, ending in DashboardView. Members were moved as they were written.

import type { HabitLinkRow } from "./main";
import { Menu, Platform, setIcon } from "obsidian";
import { pickDate } from "./datePicker";
import { ProjectTask, ProjectTaskSource } from "./projectTasks";
import type { ChecklistItem } from "./checklist";
import type { GoalProgress, GoalProject } from "./goals";
import { buildTimeline } from "./timeline";
import { Milestone, readMilestones } from "./milestones";
import { cumulativeByWeek, projectTime } from "./tracking";
import { renderPlanBars } from "./timeBars";
import { pressable, showMenuFor } from "./a11y";
import { ConfirmModal, InfoModal } from "./confirmModal";
import { parseQuery, ParsedQuery, search } from "./search";
import { featureOn } from "./settings";
import { PromptModal } from "./promptModal";
import { isOpen } from "./status";
import { deadline, deadlineLabel, isStalled, LogEntry, nextSteps, plainText, PROJECT_STATUSES, ProjectStatus, readLog, STATUS_GLYPH, STATUS_LABEL } from "./projects";
import type { ProjectInfo } from "./projects";
import { burnUp, doneDates, durationDays, explainForecast, forecast, Forecast, OUTLOOK_LABEL, progressOf as projectProgress, ProjectWork, readSteps, StepCounts, timeByWeek, weekOf, weeklyCounts } from "./projectStats";
import { burnUpChart, hours, seriesColor, sparkline, stackedWeeks, timeBurnChart, weekBars } from "./projectCharts";
import { ProjectModal } from "./projectModal";
import { ensureRoom } from "./capGuard";
import { NextActionModal } from "./nextActionModal";
import { DashState } from "./dashMenu";
import { attrChip } from "./attributes";
import { groupByProject } from "./views";
import { Task } from "./types";
import { runAsync } from "./runAsync";
import { DashBoards } from "./dashBoards";
import { MenuProject, shortDate } from "./dashShared";

export abstract class DashProjects extends DashBoards {
  // Provided by a layer further down the chain.
  abstract render(): Promise<void>;
  protected abstract followRename(path: string): void;
  protected abstract go(next: Partial<DashState>): void;
  protected abstract newTask(): void;
  protected abstract renderBody(): Promise<void>;

  /**
   * Projects not yet done. Waiting and Someday ones are loaded too: the menu lists what the waiting
   * ones wait on, and any of them can be opened on its own page.
   */
  protected async loadProjects(): Promise<MenuProject[]> {
    const src = new ProjectTaskSource(this.app, this.plugin.settings);
    const lines = new Map(groupByProject(await src.getProjectTasks()).map((g) => [g.path, g.tasks]));
    return this.plugin.projects
      .list()
      .filter((info) => info.status !== "done")
      .map((info) => ({ path: info.path, name: info.name, info, inline: lines.get(info.path) ?? [] }));
  }

  /** Every project note's steps and log, for progress, the forecast and the activity list. */
  protected async loadDetails(): Promise<Map<string, { steps: StepCounts; log: LogEntry[]; milestones: Milestone[] }>> {
    const out = new Map<string, { steps: StepCounts; log: LogEntry[]; milestones: Milestone[] }>();
    await Promise.all(
      this.plugin.projects.list().map(async (info) => {
        const text = await this.plugin.projects.read(info.path);
        out.set(info.path, { steps: readSteps(text), log: readLog(text), milestones: readMilestones(text) });
      })
    );
    return out;
  }

  /** A project's work: its steps, and its task notes done or not. */
  protected work(path: string): ProjectWork {
    const steps = this.details.get(path)?.steps ?? { open: 0, done: [] };
    const tasks = this.allTasks.filter((t) => t.projectPath === path).map((t) => ({ done: t.status === "done", completed: t.completed }));
    return { steps, tasks };
  }

  /** The open checklists' items, read from their notes. */
  protected async loadChecklists(): Promise<Map<string, ChecklistItem[]>> {
    const out = new Map<string, ChecklistItem[]>();
    for (const path of this.checklistOpen) {
      const task = this.plugin.store.getByPath(path);
      if (task) out.set(path, await this.plugin.store.checklist(task));
    }
    return out;
  }

  /** The projects being worked on now — the ones whose steps count, and that the calendar shows. */
  protected activeProjects(): MenuProject[] {
    return this.projects.filter((p) => p.info.status === "active");
  }

  /**
   * Checkbox lines (project steps, tasks in other notes) under a search: they have words but no
   * contexts, statuses or attributes, so a query with any filter leaves them out.
   */
  protected narrowSteps(list: ProjectTask[], q: ParsedQuery): ProjectTask[] {
    if (!this.query.trim()) return list;
    if (q.filters.length) return [];
    const kept = list.filter((pt) => {
      const words = plainText(pt.text).toLowerCase();
      return q.phrases.every((p) => words.includes(p)) && !q.exclude.some((w) => words.includes(w));
    });
    return q.text.trim() ? search(kept.map((pt) => ({ pt, title: plainText(pt.text), contexts: [] as string[] })), q.text).map((h) => h.pt) : kept;
  }

  /**
   * Projects: each active project with its next action and deadline, then its open work — task
   * notes, then the checkbox lines in its note. Waiting and Someday projects follow, as names.
   * A project's name opens it on its own page.
   */
  protected renderProjects(root: HTMLElement, tasks: Task[], today: string): void {
    const src = new ProjectTaskSource(this.app, this.plugin.settings);
    const groups = this.activeProjects().map((p) => ({ p, notes: this.projectNotes(tasks, p.path) }));
    const waiting = this.projects.filter((p) => p.info.status === "waiting");
    const parkedOnes = this.projects.filter((p) => p.info.status === "parked");
    // Someday, and any project whose status HQ wouldn't recognise.
    const parked = this.projects.filter((p) => p.info.status === "someday" || p.info.status === null);
    this.newProjectBar(root);
    if (!groups.length && !waiting.length && !parked.length && !parkedOnes.length && !this.doneProjects().length) {
      root.createDiv({ cls: "brewin-empty", text: `No projects in ${this.plugin.settings.projectsFolder} yet. Start one with ＋ New project.` });
      return;
    }
    if (this.layout() === "overview") {
      this.renderProjectOverview(root, today);
      this.doneSection(root);
      return;
    }
    if (this.layout() === "board") {
      this.renderProjectBoard(root, today);
      return;
    }
    if (!groups.length) root.createDiv({ cls: "brewin-empty", text: "No active projects." });

    if (groups.length && this.layout() === "timeline") {
      this.renderTimeline(root, tasks, today);
      return;
    }
    {
      for (const { p, notes } of groups) {
        const label = root.createDiv({ cls: "brewin-date-label brewin-project-label" });
        const link = pressable(label.createSpan({ cls: "brewin-task-link", text: p.name }));
        link.addEventListener("click", () => this.go({ project: p.path }));
        const n = notes.length + p.inline.length;
        if (n) label.createSpan({ cls: "brewin-count", text: String(n) });
        this.projectMeta(root, p, today);
        this.projectBrief(root, p, today);
        // What to work on next, not the whole note: five things a project until "Show all".
        const all = this.folded.has(`proj-list-all:${p.path}`);
        const LIMIT = 5;
        let shown = 0;
        for (const t of notes) if (all || shown++ < LIMIT) this.taskRow(root, t);
        // The box above already shows the first next step: the list carries on from there.
        const boxed = nextSteps(p.inline)[0];
        const rest = p.inline.filter((i) => i !== boxed);
        for (const item of rest) if (all || shown++ < LIMIT) this.projectRow(root, src, item, today);
        if (!all && notes.length + rest.length > LIMIT) {
          const more = root.createEl("button", { cls: "brewin-chip-mini brewin-proj-more-steps", text: `Show all ${n}` });
          more.addEventListener("click", () => {
            this.folded.add(`proj-list-all:${p.path}`);
            void this.renderBody();
          });
        }
      }
    }

    const parkedList = (key: string, title: string, list: MenuProject[]) => {
      if (!list.length) return;
      const head = this.sectionHeader(root, title, list.length);
      const body = root.createDiv();
      this.foldable(head, body, key);
      for (const p of list) {
        const row = body.createDiv({ cls: "brewin-proj-row" });
        const link = pressable(row.createSpan({ cls: "brewin-task-link", text: p.name }));
        link.addEventListener("click", () => this.go({ project: p.path }));
        const next = nextSteps(p.inline)[0];
        const then = next ? plainText(next.text) : "";
        const meta =
          p.info.status === "waiting"
            ? [p.info.waitingOn ? `waiting on ${p.info.waitingOn}` : "waiting", then ? `then: ${then}` : ""]
            : [p.info.status === null ? "no status" : "", then];
        const text = meta.filter(Boolean).join(" · ");
        if (text) row.createSpan({ cls: "brewin-proj-row-meta", text });
      }
    };
    parkedList("proj-waiting", "⏳ Waiting", waiting);
    parkedList("proj-parked", "⏸ Parked", parkedOnes);
    parkedList("proj-someday", "💭 Someday", parked);
    this.doneSection(root);
  }

  // ── 1.73: making and editing projects, their progress, the overview ──────────

  /** The finished projects, most recently finished first. */
  protected doneProjects(): ProjectInfo[] {
    return this.plugin.projects
      .list()
      .filter((p) => p.status === "done")
      .sort((a, b) => (b.completed ?? "").localeCompare(a.completed ?? "") || a.name.localeCompare(b.name));
  }

  /** "＋ New project", above every layout of the Projects view. */
  protected newProjectBar(root: HTMLElement): void {
    const bar = root.createDiv({ cls: "brewin-proj-newbar" });
    const cap = this.plugin.settings.projectCap;
    if (cap > 0) {
      const active = this.activeProjects().length;
      const dots = "●".repeat(Math.min(active, cap)) + "○".repeat(Math.max(0, cap - active));
      bar.createSpan({ cls: "brewin-proj-cap" + (active >= cap ? " is-full" : ""), text: `${dots} ${active} of ${cap} active`, attr: { title: `The cap: at most ${cap} projects active at once` } });
    }
    const b = bar.createEl("button", { cls: "mod-cta brewin-proj-new", text: "＋ New project" });
    b.addEventListener("click", () => this.newProject());
  }

  newProject(): void {
    new ProjectModal(this.app, this.plugin, null, (path) => this.go({ view: "projects", project: path })).open();
  }

  protected editProject(info: ProjectInfo): void {
    new ProjectModal(this.app, this.plugin, info, (path) => {
      if (this.project === info.path) this.project = path;
      if (this.standalonePath === info.path) this.followRename(path);
      void this.render();
    }).open();
  }

  /** The ⋯ menu on a project's page. */
  protected projectMenu(ev: MouseEvent, p: MenuProject): void {
    const m = new Menu();
    m.addItem((i) => i.setTitle("Edit project…").setIcon("pencil").onClick(() => this.editProject(p.info)));
    m.addItem((i) => i.setTitle("Add to the log…").setIcon("notebook-pen").onClick(() => this.addLogEntry(p.info)));
    m.addItem((i) => i.setTitle("Save as a template…").setIcon("copy-plus").onClick(() => this.saveAsTemplate(p.info)));
    m.addSeparator();
    m.addItem((i) => i.setTitle("Open the project note").setIcon("file-text").onClick(() => this.openNote(p.path)));
    showMenuFor(m, ev);
  }

  protected addLogEntry(info: ProjectInfo): void {
    new PromptModal(this.app, {
      title: `Log — ${info.name}`,
      body: "A line under today's date in the project's log.",
      placeholder: "Called the council: permit in two weeks",
      cta: "Add",
      onSubmit: (text) => {
        if (text.trim()) void this.change(`Logged in ${info.name}`, () => this.plugin.projects.addLog(info, text));
      },
    }).open();
  }

  protected saveAsTemplate(info: ProjectInfo): void {
    new PromptModal(this.app, {
      title: `Save ${info.name} as a template`,
      body: `Its steps become a template for ＋ New project, open again, each dated step counted from the ${info.due ? "deadline" : "start"}. The log stays behind.`,
      initial: `${info.name} template`,
      cta: "Save template",
      onSubmit: (name) => runAsync(async () => {
        await this.plugin.act(async () => {
          const r = await this.plugin.projects.saveAsTemplate(info, name);
          return `Template “${r.file.basename}”: ${r.steps} step${r.steps === 1 ? "" : "s"}${r.offsets ? `, ${r.offsets} dated` : ""}`;
        });
      }),
    }).open();
  }

  /** Area and the user's own attributes, as chips. */
  protected projectChips(parent: HTMLElement, info: ProjectInfo, onlyOnRow: boolean): void {
    const values = this.plugin.projects.attrsOf(info.path);
    const chips: string[] = [];
    if (info.area) chips.push(`🗂 ${info.area}`);
    for (const a of this.plugin.settings.projectAttributes) {
      if (onlyOnRow && !a.onRow) continue;
      const v = values[a.key];
      if (v === undefined) continue;
      const c = attrChip(a, v);
      if (c) chips.push(c);
    }
    if (!chips.length) return;
    const row = parent.createDiv({ cls: "brewin-proj-attrs" });
    for (const c of chips) row.createSpan({ cls: "brewin-chip-mini brewin-proj-attr", text: c });
  }

  /** How it's going, in a few words: "On track · 3/10 · done about 12 Jan". */
  protected outlookText(f: Forecast, info: ProjectInfo): string {
    if (f.outlook === "finished") return OUTLOOK_LABEL.finished;
    const finish = f.finish ? `finished about ${shortDate(f.finish)}` : "";
    if (f.outlook === "on-track" || f.outlook === "at-risk") return `${OUTLOOK_LABEL[f.outlook]} · ${finish}${info.due ? `, deadline ${shortDate(info.due)}` : ""}`;
    if (f.outlook === "open-ended") return finish ? `No deadline · ${finish}` : OUTLOOK_LABEL["open-ended"];
    if (f.outlook === "late") return `${OUTLOOK_LABEL.late}${finish ? ` · ${finish}` : ""}`;
    return OUTLOOK_LABEL[f.outlook];
  }

  /** A thin progress bar with its numbers, and the outlook beside it. */
  protected progressLine(parent: HTMLElement, info: ProjectInfo, today: string): void {
    const w = this.work(info.path);
    const prog = projectProgress(w);
    const line = parent.createDiv({ cls: "brewin-proj-progress" });
    if (prog.total) {
      // One pill per step or task: the done ones filled, from the left.
      const pills = line.createDiv({
        cls: "brewin-proj-pills" + (prog.total > 20 ? " is-many" : ""),
        attr: { role: "progressbar", "aria-valuemin": "0", "aria-valuemax": String(prog.total), "aria-valuenow": String(prog.done), "aria-label": `${prog.done} of ${prog.total} done` },
      });
      for (let i = 0; i < prog.total; i++) pills.createSpan({ cls: "brewin-proj-pill" + (i < prog.done ? " is-done" : "") });
      line.createSpan({ cls: "brewin-proj-progress-num", text: `${prog.done}/${prog.total}` });
    }
    if (info.status !== "active" && info.status !== "waiting") return;
    const f = forecast(w, { today, due: info.due, started: info.started });
    if (!prog.total && f.outlook === "early") return;
    // Tap for the reasoning: the pace, what's left, the finish it gives and the deadline.
    const chip = pressable(line.createSpan({ cls: `brewin-proj-outlook is-${f.outlook}`, text: this.outlookText(f, info) }), {
      label: `${this.outlookText(f, info)} — why?`,
    });
    chip.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const o = { today, due: info.due, started: info.started };
      new InfoModal(this.app, { title: `${info.name}: ${OUTLOOK_LABEL[f.outlook].toLowerCase()}`, lines: explainForecast(w, o, f, shortDate), cls: "brewin-outlook-modal" }).open();
    });
  }

  /** Under a project's name in the list and on the board: its chips and its progress. */
  protected projectMeta(parent: HTMLElement, p: MenuProject, today: string): void {
    this.projectChips(parent, p.info, true);
    this.progressLine(parent, p.info, today);
  }

  /** 📈 Progress on a project's page: the bar, the forecast, the burn-up, and focus time by week. */
  protected renderProjectProgress(root: HTMLElement, p: MenuProject, today: string): void {
    const w = this.work(p.path);
    const prog = projectProgress(w);
    const head = this.sectionHeader(root, "📈 Progress", prog.done);
    const body = root.createDiv({ cls: "brewin-proj-section" });
    this.foldable(head, body, "proj-progress");
    if (!prog.total) {
      body.createDiv({ cls: "brewin-empty", text: "No steps yet. Add some to the project note, or tasks with ＋, and progress shows here." });
      return;
    }
    this.progressLine(body, p.info, today);
    const f = forecast(w, { today, due: p.info.due, started: p.info.started });
    const { undated } = doneDates(w);
    const words = [
      `${prog.done} of ${prog.total} done`,
      f.pace ? `${f.pace % 1 ? f.pace.toFixed(1) : f.pace} a week lately` : "nothing done in the last 4 weeks",
      undated ? `${undated} ticked without a date (counted from the start)` : "",
    ].filter(Boolean);
    body.createDiv({ cls: "brewin-proj-forecast", text: words.join(" · ") });
    const chart = body.createDiv({ cls: "brewin-chart-box" });
    const milestones = this.details.get(p.path)?.milestones ?? [];
    burnUpChart(chart, burnUp(w, { started: p.info.started, due: p.info.due, today }), f, milestones);
    chart.createDiv({ cls: "brewin-chart-legend", text: `Line: done by week · dashed: forecast · level line: all the work · 🏁 deadline${milestones.length ? " · ◆ milestone" : ""}` });
    if (milestones.length) {
      const list = body.createDiv({ cls: "brewin-proj-milestones" });
      for (const m of milestones) {
        const passed = m.date < today;
        list.createDiv({ cls: "brewin-proj-milestone" + (passed ? " is-passed" : ""), text: `◆ ${shortDate(m.date)} · ${m.label}${passed ? " (passed)" : m.date === today ? " (today)" : ""}` });
      }
    }
  }

  /**
   * ⏱ Time on a project's page: its budget and its tasks' estimates against everything logged on it
   * and them — the line, the running total by week against both, and the tasks furthest over.
   */
  protected renderProjectTime(root: HTMLElement, p: MenuProject, today: string): void {
    if (!featureOn(this.plugin.settings, "focus")) return;
    const items = this.plugin.trackables();
    const self = items.find((i) => i.path === p.path);
    if (!self) return;
    const t = projectTime(self, items);
    const head = this.sectionHeader(root, "⏱ Time", 0);
    // Its count is the time logged, not a number of things.
    head.querySelector(".brewin-count")?.setText(t.actual ? hours(t.actual) : "0m");
    const body = root.createDiv({ cls: "brewin-proj-section brewin-proj-time" });
    this.foldable(head, body, "proj-time");
    const plan = t.budget ?? (t.estimates || null);
    const words = [
      t.budget ? `Budget ${hours(t.budget)}` : "No budget",
      t.estimates ? `tasks estimated ${hours(t.estimates)}` : "",
      `logged ${t.actual ? hours(t.actual) : "nothing yet"}`,
      t.own && t.own !== t.actual ? `${hours(t.own)} on the project itself` : "",
    ].filter(Boolean);
    body.createDiv({ cls: "brewin-proj-forecast", text: words.join(" · ") });
    if (plan) {
      renderPlanBars(body, [{ label: t.budget ? "Against the budget" : "Against its tasks' estimates", planned: plan, actual: t.actual, text: `${hours(t.actual)} / ${hours(plan)}${t.actual > plan ? ` — ${hours(t.actual - plan)} over` : ` · ${Math.round((t.actual / plan) * 100)}%`}` }]);
    } else {
      const set = body.createEl("button", { cls: "brewin-chip-mini", text: "＋ Set a time budget" });
      set.addEventListener("click", () => this.editProject(p.info));
    }
    if (t.actual) {
      const from = p.info.started && p.info.started < today ? weekOf(p.info.started) : null;
      const all = weeklyCounts([], today, 26).map((w) => w.week);
      const weeks = from ? all.filter((w) => w >= from) : all.slice(-8);
      const box = body.createDiv({ cls: "brewin-chart-box" });
      timeBurnChart(box, weeks.length >= 2 ? weeks : all.slice(-8), cumulativeByWeek(self, items, weeks.length >= 2 ? weeks : all.slice(-8), weekOf), t.budget, t.estimates, hours);
      box.createDiv({ cls: "brewin-chart-legend", text: `Line: time logged, running total${t.budget ? " · level line: budget" : ""}${t.estimates && t.estimates !== t.budget ? " · dashed: tasks' estimates" : ""}` });
    }
    const over = t.tasks.filter((x) => x.planned && x.actual > x.planned).sort((a, b) => b.actual / b.planned! - a.actual / a.planned!).slice(0, 5);
    if (over.length) {
      body.createDiv({ cls: "brewin-tb-subhead", text: "Furthest over their estimate" });
      renderPlanBars(body, over.map((x) => ({ label: x.title, planned: x.planned!, actual: x.actual, text: `${hours(x.planned!)} → ${hours(x.actual)}`, onClick: () => this.plugin.openFocus(x.path, this.leaf) })));
    }
    const unestimated = t.tasks.filter((x) => !x.planned && x.actual).length;
    if (unestimated) body.createDiv({ cls: "brewin-tb-foot", text: `${unestimated} task${unestimated === 1 ? "" : "s"} with time logged but no estimate.` });
  }

  /** 🗒 Activity: the project's log, newest first, and a line of your own. */
  protected renderActivity(root: HTMLElement, p: MenuProject): void {
    const log = this.details.get(p.path)?.log ?? [];
    const head = this.sectionHeader(root, "🗒 Activity", log.length);
    const body = root.createDiv({ cls: "brewin-proj-section brewin-proj-log" });
    this.foldable(head, body, "proj-activity");
    const add = body.createEl("button", { cls: "brewin-chip-mini brewin-proj-log-add", text: "＋ Add to the log" });
    add.addEventListener("click", () => this.addLogEntry(p.info));
    if (!log.length) {
      body.createDiv({ cls: "brewin-empty", text: "Nothing logged yet. Steps finished here, status and deadline changes, and your own notes are kept in the note's ## Log." });
      return;
    }
    const shown = this.folded.has("proj-log-all") ? log : log.slice(0, 12);
    let day = "";
    for (const e of shown) {
      if (e.date !== day) {
        day = e.date;
        body.createDiv({ cls: "brewin-proj-log-day", text: e.date ? shortDate(e.date) : "Undated" });
      }
      body.createDiv({ cls: "brewin-proj-log-entry", text: plainText(e.text) });
    }
    if (log.length > shown.length) {
      const more = body.createEl("button", { cls: "brewin-chip-mini", text: `Show all ${log.length}` });
      more.addEventListener("click", () => {
        this.folded.add("proj-log-all");
        void this.renderBody();
      });
    }
  }

  /** ✓ Done: finished projects, how long they ran and what got done; reopen one from here. */
  protected doneSection(root: HTMLElement): void {
    const done = this.doneProjects();
    if (!done.length) return;
    const head = this.sectionHeader(root, "✓ Done", done.length);
    const body = root.createDiv();
    // Folded until opened: the finished pile isn't what the view is for.
    if (!this.folded.has("proj-done-open")) this.folded.add("proj-done");
    this.foldable(head, body, "proj-done");
    head.addEventListener("click", () => this.folded.add("proj-done-open"));
    for (const info of done) {
      const row = body.createDiv({ cls: "brewin-proj-row brewin-proj-done-row" });
      row.createSpan({ cls: "brewin-task-link", text: info.name }).addEventListener("click", () => this.openNote(info.path));
      const w = this.work(info.path);
      const prog = projectProgress(w);
      const days = durationDays(info.started, info.completed);
      const meta = [info.completed ? `finished ${shortDate(info.completed)}` : "", days ? `${days} day${days === 1 ? "" : "s"}` : "", prog.total ? `${prog.done}/${prog.total} done` : ""].filter(Boolean).join(" · ");
      if (meta) row.createSpan({ cls: "brewin-proj-row-meta", text: meta });
      const again = row.createEl("button", { cls: "brewin-chip-mini", text: "Reopen" });
      again.setAttr("aria-label", `Reopen ${info.name} as active`);
      again.addEventListener("click", () => runAsync(async () => {
        if (!(await ensureRoom(this.app, this.plugin, info.path, info.name))) return;
        await this.change(`${info.name} is active again`, () => this.plugin.projects.setStatus(info, "active"));
      }));
    }
  }

  /**
   * 📊 Overview: the cap, this week in numbers, a card per live project (progress, outlook, a
   * sparkline of its burn-up, its next action), things done per week, and focus time per project.
   */
  protected renderProjectOverview(root: HTMLElement, today: string): void {
    const live = this.projects.filter((p) => p.info.status === "active" || p.info.status === "waiting");
    const all = this.plugin.projects.list();
    const dates = all.flatMap((info) => doneDates(this.work(info.path)).dated);
    const weeks = weeklyCounts(dates, today, 12);
    const thisWeek = weeks[weeks.length - 1]?.count ?? 0;
    const lastWeek = weeks[weeks.length - 2]?.count ?? 0;
    const forecasts = live.map((p) => ({ p, f: forecast(this.work(p.path), { today, due: p.info.due, started: p.info.started }) }));
    const count = (o: string[]) => forecasts.filter((x) => o.includes(x.f.outlook)).length;
    const time = timeByWeek(this.allTasks, today, 8);
    const minutesThisWeek = Object.values(time[time.length - 1]?.minutes ?? {}).reduce((a, b) => a + b, 0);

    const tiles = root.createDiv({ cls: "brewin-proj-tiles" });
    const tile = (big: string, small: string, cls = "") => {
      const t = tiles.createDiv({ cls: `brewin-proj-tile ${cls}` });
      t.createDiv({ cls: "brewin-proj-tile-big", text: big });
      t.createDiv({ cls: "brewin-proj-tile-small", text: small });
    };
    const cap = this.plugin.settings.projectCap;
    const active = this.activeProjects().length;
    tile(cap ? `${active}/${cap}` : String(active), cap ? "active, of the cap" : "active", cap && active > cap ? "is-bad" : "");
    tile(String(thisWeek), `done this week · ${lastWeek} last week`);
    tile(String(count(["on-track", "finished"])), `on track · ${count(["at-risk", "late"])} at risk · ${count(["stalled"])} stalled`, count(["at-risk", "late", "stalled"]) ? "is-warn" : "");
    tile(hours(minutesThisWeek), "focus time this week");

    if (!live.length) root.createDiv({ cls: "brewin-empty", text: "No active or waiting projects." });
    const order: Record<string, number> = { late: 0, "at-risk": 1, stalled: 2, early: 3, "open-ended": 4, "on-track": 5, finished: 6 };
    const cards = root.createDiv({ cls: "brewin-proj-cards" });
    for (const { p, f } of forecasts.sort((a, b) => order[a.f.outlook] - order[b.f.outlook] || a.p.name.localeCompare(b.p.name))) {
      const card = cards.createDiv({ cls: `brewin-proj-card is-${f.outlook}` });
      const head = card.createDiv({ cls: "brewin-proj-card-head" });
      const name = pressable(head.createSpan({ cls: "brewin-task-link brewin-proj-card-name", text: p.name }), { label: `${p.name} — show the project` });
      name.addEventListener("click", () => this.go({ project: p.path }));
      const st = p.info.status;
      if (st) head.createSpan({ cls: `brewin-proj-card-status is-${st}`, text: `${STATUS_GLYPH[st]} ${STATUS_LABEL[st]}` });
      this.projectChips(card, p.info, true);
      this.progressLine(card, p.info, today);
      const b = burnUp(this.work(p.path), { started: p.info.started, due: null, today });
      sparkline(card, b.weeks.slice(-12).map((x) => x.done), `${p.name}: done by week, last 12 weeks`);
      const next = nextSteps(p.inline)[0];
      card.createDiv({ cls: "brewin-proj-card-next", text: next ? `→ ${plainText(next.text)}` : isStalled(p.info, p.inline) ? "🚩 No next action" : "No next action" });
    }

    const chartBox = (title: string) => {
      const box = root.createDiv({ cls: "brewin-chart-box" });
      box.createDiv({ cls: "brewin-chart-title", text: title });
      return box;
    };
    weekBars(chartBox("Done per week, all projects"), weeks, `Steps and tasks done per week, last 12 weeks: ${thisWeek} this week`);
    const series = all
      .filter((info) => time.some((r) => r.minutes[info.path]))
      .map((info) => ({ key: info.path, name: info.name }));
    const tbox = chartBox("Focus time per project");
    if (!series.length) {
      tbox.createDiv({ cls: "brewin-empty", text: "Time logged with the focus timer on a project's tasks shows here, week by week." });
    } else {
      stackedWeeks(tbox, time, series, "Focus time per project, by week");
      const legend = tbox.createDiv({ cls: "brewin-chart-keys" });
      series.forEach((s, i) => {
        const k = legend.createSpan({ cls: "brewin-chart-key" });
        k.createSpan({ cls: "brewin-chart-swatch" }).style.setProperty("background", seriesColor(i));
        const total = time.reduce((n, r) => n + (r.minutes[s.key] ?? 0), 0);
        k.createSpan({ text: `${s.name} · ${hours(total)}` });
      });
    }
  }

  /**
   * Under a project's name: its next action — its first open `#next` step (tap to edit it, ✓ when
   * it's done) — or, when it has none, what to do about that; and its deadline, when it has one.
   */
  protected projectBrief(parent: HTMLElement, p: MenuProject, today: string, showDue = true): void {
    const box = parent.createDiv({ cls: "brewin-proj-brief" });
    const next = box.createDiv({ cls: "brewin-proj-next" });
    const steps = nextSteps(p.inline);
    if (steps.length) {
      const first = steps[0];
      next.createSpan({ cls: "brewin-proj-next-label", text: "Next" });
      const text = next.createSpan({ cls: "brewin-proj-next-text", text: plainText(first.text) });
      pressable(text, { label: `Next action: ${plainText(first.text)} — edit it` });
      text.addEventListener("click", () => this.plugin.openStep(first, () => runAsync(async () => this.render())));
      if (steps.length > 1) {
        next.createSpan({ cls: "brewin-count", text: `+${steps.length - 1}`, attr: { title: steps.slice(1).map((s) => plainText(s.text)).join("\n") } });
      }
      const done = next.createEl("button", { cls: "brewin-chip-mini", text: "✓ Done" });
      done.setAttr("aria-label", "The next action is done — choose the one after it");
      done.addEventListener("click", () => this.advanceNext(p, first));
    } else {
      const stalled = isStalled(p.info, p.inline);
      next.addClass(stalled ? "is-stalled" : "is-unset");
      box.toggleClass("is-stalled", stalled);
      next.createSpan({ cls: "brewin-proj-next-text", text: stalled ? "🚩 No next action" : "No next action" });
      next.createEl("button", { cls: "brewin-chip-mini", text: "Choose…" }).addEventListener("click", () => this.advanceNext(p, null));
    }
    const d = showDue ? deadline(p.info, today) : null;
    if (d) {
      const due = box.createDiv({ cls: "brewin-proj-due" + (d.overdue ? " is-overdue" : "") });
      due.setText(`🏁 ${shortDate(d.iso)} · ${deadlineLabel(d)}`);
      pressable(due, { label: `Deadline ${shortDate(d.iso)}, ${deadlineLabel(d)} — change it` });
      due.addEventListener("click", () => runAsync(async () => this.setProjectDue(p)));
    }
  }

  /** The top of a project's own page: its status and deadline, what it waits on, and its next action. */
  protected projectHead(root: HTMLElement, p: MenuProject, today: string): void {
    const head = root.createDiv({ cls: "brewin-proj-head" });
    const chips = head.createDiv({ cls: "brewin-proj-chips" });
    const st = p.info.status;
    const status = chips.createEl("button", {
      cls: "brewin-proj-status" + (st ? ` is-${st}` : ""),
      text: st ? `${STATUS_GLYPH[st]} ${STATUS_LABEL[st]}` : "No status",
    });
    status.setAttr("aria-label", "Change the project's status");
    status.addEventListener("click", (ev) => this.statusMenu(ev, p));
    const add = chips.createEl("button", { cls: "brewin-proj-status brewin-proj-addtask", text: "＋ New task" });
    add.setAttr("aria-label", `New task in ${p.name}`);
    add.addEventListener("click", () => this.newTask());
    const edit = chips.createEl("button", { cls: "brewin-proj-status brewin-proj-edit", text: "✎ Edit" });
    edit.setAttr("aria-label", "Edit the project: name, status, area, goal, dates and your attributes");
    edit.addEventListener("click", () => this.editProject(p.info));
    // Its task notes with no day yet, in the calendar's "To plan" panel beside today's hours: drag to time-block.
    const block = chips.createEl("button", { cls: "brewin-proj-status brewin-proj-timeblock", text: "🗓 Time-block" });
    block.setAttr("aria-label", `Plan ${p.name}'s undated tasks on today's calendar`);
    block.addEventListener("click", () => runAsync(async () => this.plugin.openCalendarForProject(p.path)));
    // Time the project itself — work that isn't one of its task notes (a checkbox step, a think).
    if (featureOn(this.plugin.settings, "focus")) {
      const timing = this.plugin.timer.isRunning(p.path);
      const clock = chips.createEl("button", { cls: "brewin-proj-status brewin-proj-focus" + (timing ? " is-timing" : ""), text: timing ? "⏸ Stop" : "▶ Focus" });
      clock.setAttr("aria-label", timing ? `Stop the clock on ${p.name} and log the time` : `Time ${p.name} itself — the ⏱ Time section sets it against the budget`);
      clock.addEventListener("click", () => runAsync(async () => {
        if (timing) await this.plugin.pauseTimer();
        else await this.plugin.focus(p.path);
        void this.render();
      }));
    }

    const d = deadline(p.info, today);
    const due = chips.createEl("button", {
      cls: "brewin-proj-status brewin-proj-deadline" + (d?.overdue ? " is-overdue" : ""),
      text: d ? `🏁 ${shortDate(d.iso)} · ${deadlineLabel(d)}` : "🏁 Add a deadline",
    });
    if (!d) due.addClass("is-quiet");
    due.setAttr("aria-label", d ? "Change the deadline" : "Give the project a deadline");
    due.addEventListener("click", () => runAsync(async () => this.setProjectDue(p)));
    // The goal it serves (`goal:`) — tap for the Goals view.
    const goal = featureOn(this.plugin.settings, "goals") ? this.plugin.goalOf(p.path) : null;
    if (goal) {
      const chip = chips.createEl("button", { cls: "brewin-proj-status brewin-proj-goal", text: `🎯 ${goal.basename}` });
      chip.setAttr("aria-label", `Serves the goal ${goal.basename} — show the goals`);
      chip.addEventListener("click", () => this.go({ view: "goals", project: null }));
    }
    const more = chips.createEl("button", { cls: "clickable-icon brewin-proj-more" });
    setIcon(more, "more-horizontal");
    more.setAttr("aria-label", "More: log, template, note");
    more.addEventListener("click", (ev) => this.projectMenu(ev, p));
    if (st === "waiting") {
      const w = pressable(head.createDiv({ cls: "brewin-proj-waiting", text: p.info.waitingOn ? `⏳ Waiting on ${p.info.waitingOn}` : "⏳ Waiting — on what?" }));
      w.addEventListener("click", () => this.changeStatus(p, "waiting"));
    }
    this.projectChips(head, p.info, false);
    // The deadline is a chip above, so the brief below carries only the next action.
    this.projectBrief(head, p, today, false);
  }

  /** 🎯 Goals: each goal being worked towards, with its projects and how far along they are; then the rest. */
  protected renderGoals(root: HTMLElement, today: string): void {
    const o = this.plugin.goals();
    if (!o.open.length && !o.other.length) {
      root.createDiv({ cls: "brewin-empty", text: `No goal notes in ${this.plugin.settings.goalsFolder} — notes tagged #goal, with a target_date. Projects join one with goal: [[…]].` });
    }
    const habits = this.plugin.habitLinks();
    for (const g of o.open) this.goalCard(root, g, today, false, habits);
    // Brewin Habits: habits grouped by the Self pillar they name (`pillar:`).
    const pillars = new Map<string, typeof habits>();
    for (const h of habits) if (h.pillar) pillars.set(h.pillar, [...(pillars.get(h.pillar) ?? []), h]);
    if (pillars.size) {
      this.sectionHeader(root, "🧭 Pillars", pillars.size);
      for (const [pillar, list] of [...pillars].sort((a, b) => a[0].localeCompare(b[0]))) {
        const card = root.createDiv({ cls: "brewin-goal" });
        card.createDiv({ cls: "brewin-goal-head" }).createSpan({ cls: "brewin-goal-name", text: pillar });
        for (const h of list) this.goalHabitRow(card, h);
      }
    }
    if (o.unlinked.length) {
      this.sectionHeader(root, "⚡ Projects serving no goal", o.unlinked.length);
      const body = root.createDiv({ cls: "brewin-goal-unlinked" });
      for (const p of o.unlinked) this.goalProjectRow(body, p, today);
    }
    if (o.other.length) {
      this.sectionHeader(root, "💤 Parked or finished", o.other.length);
      const body = root.createDiv();
      for (const g of o.other) this.goalCard(body, g, today, true);
    }
  }

  protected goalCard(parent: HTMLElement, g: GoalProgress, today: string, quiet = false, habits: HabitLinkRow[] = []): void {
    const card = parent.createDiv({ cls: "brewin-goal" + (quiet ? " is-quiet" : "") });
    const head = card.createDiv({ cls: "brewin-goal-head" });
    const name = pressable(head.createSpan({ cls: "brewin-goal-name brewin-task-link", text: `🎯 ${g.goal.name}` }), { label: `${g.goal.name} — open the goal's note` });
    name.addEventListener("click", () => this.openNote(g.goal.path));
    if (g.daysLeft !== null && !quiet) {
      const left = g.daysLeft < 0 ? `${-g.daysLeft} days past` : g.daysLeft === 0 ? "due today" : `${g.daysLeft} days left`;
      head.createSpan({ cls: "brewin-goal-left" + (g.daysLeft < 0 ? " is-overdue" : ""), text: left, attr: { title: g.goal.targetDate ?? "" } });
    }
    const meta = [g.goal.area, g.goal.period, quiet ? g.goal.status || "no status" : ""].filter(Boolean).join(" · ");
    if (meta) card.createDiv({ cls: "brewin-goal-meta", text: meta });
    if (g.total) {
      const pct = Math.round((g.done / g.total) * 100);
      const bar = card.createDiv({ cls: "brewin-goal-bar", attr: { role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(pct), "aria-label": `${g.done} of ${g.total} steps and tasks done` } });
      bar.createDiv({ cls: "brewin-goal-fill" }).style.width = `${pct}%`;
    }
    if (quiet) return;
    const mine = habits.filter((h) => h.goalPath === g.goal.path);
    if (!g.projects.length && !mine.length) card.createDiv({ cls: "brewin-goal-empty", text: "No project or habit serves it yet — give one goal: [[…]] in its properties." });
    for (const p of g.projects) this.goalProjectRow(card, p, today);
    for (const h of mine) this.goalHabitRow(card, h);
  }

  /** A habit under its goal or pillar: how the last 7 days went, and its streak. */
  protected goalHabitRow(parent: HTMLElement, h: HabitLinkRow): void {
    const row = parent.createDiv({ cls: "brewin-goal-project brewin-goal-habit" });
    const name = pressable(row.createSpan({ cls: "brewin-task-link", text: `${h.vice ? "🚭" : "🔥"} ${h.title}` }), { label: `${h.title} — open the habit's note` });
    name.addEventListener("click", () => this.openNote(h.path));
    const meta = row.createDiv({ cls: "brewin-task-meta" });
    meta.createSpan({ text: h.due ? `${h.hit}/${h.due} ${h.vice ? "clean" : "done"} this week` : "not due this week" });
    if (h.streak) meta.createSpan({ text: h.vice ? `🌱 ${h.streak} clean` : `🔥 ${h.streak}` });
  }

  /** A project under its goal: status, how much is done, its deadline and its next action. */
  protected goalProjectRow(parent: HTMLElement, p: GoalProject, today: string): void {
    const row = parent.createDiv({ cls: "brewin-goal-project" });
    const name = pressable(row.createSpan({ cls: "brewin-task-link", text: p.name }), { label: `${p.name} — show the project` });
    name.addEventListener("click", () => this.go({ project: p.path }));
    const meta = row.createDiv({ cls: "brewin-task-meta" });
    const st = (PROJECT_STATUSES as string[]).includes(p.status ?? "") ? (p.status as ProjectStatus) : null;
    if (st) meta.createSpan({ text: `${STATUS_GLYPH[st]} ${STATUS_LABEL[st]}` });
    if (p.total) meta.createSpan({ text: `${p.done}/${p.total} done` });
    if (p.due) meta.createSpan({ cls: p.due < today ? "brewin-meta-overdue" : "brewin-meta-due", text: `🏁 ${shortDate(p.due)}`, attr: { title: p.due } });
    const next = nextSteps(this.projects.find((x) => x.path === p.path)?.inline ?? [])[0];
    if (next) row.createDiv({ cls: "brewin-goal-next", text: `→ ${plainText(next.text)}` });
  }

  protected statusMenu(ev: MouseEvent, p: MenuProject): void {
    const m = new Menu();
    for (const s of PROJECT_STATUSES) {
      m.addItem((i) =>
        i
          .setTitle(`${STATUS_GLYPH[s]} ${STATUS_LABEL[s]}${s === "waiting" ? "…" : ""}`)
          .setChecked(p.info.status === s)
          .onClick(() => this.changeStatus(p, s))
      );
    }
    showMenuFor(m, ev);
  }

  /** Move a project to another status. Waiting asks on what; done asks first. */
  protected changeStatus(p: MenuProject, status: ProjectStatus): void {
    const store = this.plugin.projects;
    if (status === "waiting") {
      new PromptModal(this.app, {
        title: `Waiting — ${p.name}`,
        body: "Who or what is it waiting on?",
        placeholder: "A reply from the landlord",
        initial: p.info.waitingOn,
        cta: "Save",
        onSubmit: (value) => void this.change(`${p.name}: waiting${value ? ` on ${value}` : ""}`, () => store.setStatus(p.info, "waiting", value)),
      }).open();
      return;
    }
    if (status === p.info.status) return;
    if (status === "done") {
      const open = p.inline.length + this.projectNotes(this.plugin.store.getTasks(), p.path).length;
      new ConfirmModal(this.app, {
        title: `Mark ${p.name} done?`,
        body:
          (open ? `Its ${open} open step${open === 1 ? " stays" : "s stay"} as they are. ` : "") +
          "It leaves the Planner and moves to Recently done in Project HQ.",
        cta: "Mark done",
        onConfirm: () => runAsync(async () => {
          if (this.project === p.path) {
            this.project = null;
            this.view = "projects";
          }
          await this.change(`✓ ${p.name} is done`, () => store.setStatus(p.info, "done"));
        }),
      }).open();
      return;
    }
    if (status === "active") {
      runAsync(async () => {
        if (!(await ensureRoom(this.app, this.plugin, p.path, p.name))) return;
        await this.change(`${p.name}: ${STATUS_LABEL[status]}`, () => store.setStatus(p.info, status));
      });
      return;
    }
    void this.change(`${p.name}: ${STATUS_LABEL[status]}`, () => store.setStatus(p.info, status));
  }

  /** Finish the `#next` step `done` and choose the one after it — or, with `done` null, just choose one. */
  protected advanceNext(p: MenuProject, done: ProjectTask | null): void {
    const steps = [...p.inline].sort((a, b) => a.line - b.line); // offered in the note's own order
    new NextActionModal(this.app, {
      project: p.info,
      steps,
      done,
      onSubmit: (c) => {
        const chosen = c.add || (c.promote ? c.promote.text : "");
        const label = chosen ? `${p.name} — next: ${plainText(chosen)}` : done ? `✓ ${plainText(done.text)}` : `${p.name}: no next action yet`;
        void this.change(label, () => this.plugin.projects.advance(p.info, { done, ...c }));
      },
    }).open();
  }

  protected async setProjectDue(p: MenuProject): Promise<void> {
    const r = await pickDate(this.app, p.info.due, this.plugin.settings.firstDayOfWeek, { selectedLabel: "Deadline" });
    if (r === undefined || r === p.info.due) return;
    await this.change(r ? `${p.name}: deadline ${shortDate(r)}` : `${p.name}: deadline cleared`, () => this.plugin.projects.setDue(p.info, r));
  }

  /** A project's open task notes, soonest first. */
  /** Projects as a timeline: bars from start to deadline, dated work as marks, a line for today. */
  protected renderTimeline(root: HTMLElement, tasks: Task[], today: string): void {
    const live = this.projects.filter((p) => p.info.status === "active" || p.info.status === "waiting");
    const tl = buildTimeline(
      live.map((p) => ({
        path: p.path,
        name: p.name,
        status: p.info.status,
        started: p.info.started,
        due: p.info.due,
        items: [
          ...p.inline.filter((s) => s.scheduled || s.due).map((s) => ({ key: `step:${s.line}`, label: plainText(s.text) || "(untitled step)", date: (s.scheduled ?? s.due)!, kind: "step" as const })),
          ...this.projectNotes(tasks, p.path)
            .filter((t) => t.scheduled || t.due)
            .map((t) => ({ key: `task:${t.path}`, label: t.title, date: (t.scheduled ?? t.due)!, end: t.endDate, kind: "task" as const })),
          ...(this.details.get(p.path)?.milestones ?? []).map((m, i) => ({ key: `milestone:${i}`, label: `◆ ${m.label}`, date: m.date, kind: "milestone" as const })),
        ],
      })),
      today
    );
    const dayPx = Platform.isPhone ? 5 : 8;
    const wrap = root.createDiv({ cls: "brewin-tl" });
    const grid = wrap.createDiv({ cls: "brewin-tl-grid" });
    grid.style.setProperty("--tl-width", `${tl.days * dayPx}px`);
    const head = grid.createDiv({ cls: "brewin-tl-row brewin-tl-head" });
    // The range can run past a year, so it is said with years: "Apr 2026 – Jul 2027".
    const monthYear = (iso: string) => `${new Date(`${iso}T00:00:00Z`).toLocaleString("en-GB", { month: "short", timeZone: "UTC" })} ${iso.slice(0, 4)}`;
    head.createDiv({ cls: "brewin-tl-name", text: `${monthYear(tl.from)} – ${monthYear(tl.to)}` });
    const scale = head.createDiv({ cls: "brewin-tl-track" });
    for (const m of tl.months) scale.createDiv({ cls: "brewin-tl-month", text: m.label }).style.left = `${m.at * dayPx}px`;
    for (const row of tl.rows) {
      const r = grid.createDiv({ cls: "brewin-tl-row" });
      const name = pressable(r.createDiv({ cls: "brewin-tl-name brewin-task-link", text: row.name }), { label: `${row.name} — show the project` });
      name.addEventListener("click", () => this.go({ project: row.path }));
      const track = r.createDiv({ cls: "brewin-tl-track" });
      track.createDiv({ cls: "brewin-tl-today" }).style.left = `${tl.today * dayPx + dayPx / 2}px`;
      if (row.bar) {
        const b = track.createDiv({
          cls: `brewin-tl-bar is-${row.status ?? "none"}` + (row.bar.openStart ? " open-start" : "") + (row.bar.openEnd ? " open-end" : "") + (row.bar.overdue ? " is-overdue" : ""),
        });
        b.style.left = `${row.bar.from * dayPx}px`;
        b.style.width = `${(row.bar.to - row.bar.from + 1) * dayPx}px`;
        const p = live.find((x) => x.path === row.path)!;
        b.setAttr("title", `${p.info.started ? `Started ${shortDate(p.info.started)}` : "No start date"} · ${p.info.due ? `deadline ${shortDate(p.info.due)}` : "no deadline"}`);
      }
      for (const m of row.marks) {
        const el = pressable(track.createDiv({ cls: `brewin-tl-mark is-${m.kind}` + (m.to > m.at ? " is-span" : "") + (m.overdue ? " is-overdue" : "") }), {
          label: `${m.label}, ${shortDate(m.date)}${m.overdue ? ", overdue" : ""}`,
        });
        el.style.left = `${m.at * dayPx + (m.to > m.at ? 0 : dayPx / 2)}px`;
        if (m.to > m.at) el.style.width = `${(m.to - m.at + 1) * dayPx}px`;
        el.setAttr("title", `${m.label} · ${shortDate(m.date)}`);
        el.addEventListener("click", () => {
          if (m.key.startsWith("milestone:")) this.go({ project: row.path });
          else if (m.key.startsWith("step:")) void this.plugin.openStepAt(row.path, Number(m.key.slice(5)), () => runAsync(async () => this.render()));
          else {
            const t = this.plugin.store.getByPath(m.key.slice(5));
            if (t) this.editTask(t);
          }
        });
      }
    }
    if (!tl.rows.length) root.createDiv({ cls: "brewin-empty", text: "No active or waiting projects." });
    // Opened on today, with a little of what came before.
    window.requestAnimationFrame(() => (wrap.scrollLeft = Math.max(0, tl.today * dayPx - wrap.clientWidth / 3)));
  }

  protected projectNotes(tasks: Task[], path: string): Task[] {
    return tasks
      .filter((t) => t.projectPath === path && isOpen(t))
      .sort((a, b) => (a.scheduled ?? a.due ?? "9999").localeCompare(b.scheduled ?? b.due ?? "9999") || a.title.localeCompare(b.title));
  }

  /** One project on its own: its task notes, then the checkbox lines in its note. */
  protected renderProjectScope(root: HTMLElement, tasks: Task[], today: string): void {
    const p = this.projects.find((x) => x.path === this.project);
    if (!p) return;
    this.projectHead(root, p, today);
    this.renderProjectProgress(root, p, today);
    this.renderProjectTime(root, p, today);
    const src = new ProjectTaskSource(this.app, this.plugin.settings);
    const notes = this.projectNotes(tasks, p.path);
    // Checkbox lines carry no contexts, so narrowing to a context leaves only the task notes.
    const lines = this.contextFilter ? [] : this.narrowSteps(p.inline, parseQuery(this.query, this.plugin.settings.attributes.map((a) => a.key)));

    if (!notes.length && !lines.length) {
      const narrowed = !!this.query.trim() || !!this.contextFilter;
      root.createDiv({
        cls: "brewin-empty",
        text: narrowed ? "Nothing in this project matches." : "Nothing open in this project. Add a task with ＋, or move one here from its ⋯ menu.",
      });
      this.renderActivity(root, p);
      return;
    }
    if (notes.length) {
      this.sectionHeader(root, "📝 Tasks", notes.length);
      const body = root.createDiv();
      // Not on the calendar yet: one tap starts the clock on it.
      notes.forEach((t) => this.taskRow(body, t, false, false, { quickFocus: !t.scheduled }));
    }
    if (lines.length) {
      const head = this.sectionHeader(root, "📄 In the project note", lines.length);
      head.setAttr("title", "Checkbox lines in the note itself");
      const body = root.createDiv({ cls: "brewin-step-list" });
      lines.forEach((pt) => this.projectRow(body, src, pt, today));
      // Hold a step and drag it up or down to reorder the note. Not while a search narrows the list:
      // the gaps between the steps shown would hide where it lands.
      if (!this.query.trim()) {
        const rows = Array.from(body.children) as HTMLElement[];
        rows.forEach((row, i) => this.makeStepDraggable(row, lines[i], body, lines));
      }
    }
    this.renderActivity(root, p);
  }
}
