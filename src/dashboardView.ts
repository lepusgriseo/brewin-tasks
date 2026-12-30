import { groupDeliveries } from "./delivery";
import { Menu, Notice, Platform, Scope, setIcon } from "obsidian";
import { groupSomeday, nextWeekStart, relativeDay } from "./status";
import { classify, groupByContext, groupByDate } from "./buckets";
import { nowMinutes, shiftISO, todayISO } from "./dates";
import { pickDate } from "./datePicker";
import { ProjectTask, ProjectTaskSource } from "./projectTasks";
import { DASH_BINDINGS } from "./keys";
import { buildIndex } from "./hierarchy";
import { openDependencies } from "./dependencies";
import { eventsToItems } from "./calendarItem";
import { pressable, restoreFocus, saveFocus, showMenuFor } from "./a11y";
import { isTop } from "./planDay";
import { buildContextIndex, filterableContexts, hasContext } from "./contexts";
import { ConfirmModal } from "./confirmModal";
import { parseQuery, searchTasks } from "./search";
import { featureOn } from "./settings";
import { PromptModal } from "./promptModal";
import { completionRefusal } from "./status";
import { birthdayPage, birthdaysBetween, formatBirthDate, parseBirthDate, Person } from "./birthdays";
import { DashState, GroupBy, viewCounts } from "./dashMenu";
import { formatEstimate, workload } from "./estimate";
import { dayLoad, DayLoad, dropWarning, loadLabel, planWindow } from "./dayLoad";
import { splitEvening } from "./evening";
import { logbook } from "./logbook";
import { flagText } from "./statusFlags";
import { attrMatches, groupByAttr } from "./attributes";
import { boardFields } from "./board";
import { AgendaRow, anytimeTasks, attentionTasks, showStartHere, DASH_VIEWS, DashView, inboxTasks, movedNote, todayHeadline, eventMinutesOn, todayAgenda, weekAgenda, weekTaskReview } from "./views";
import { CalendarItem, Task } from "./types";
import { runAsync } from "./runAsync";
import { DashMenuPane } from "./dashMenuPane";
import { viewOn, BREWIN_VIEW_TYPE, BOARD_DEFAULT, shortDate, prettyDate } from "./dashShared";
import { ContextPromptModal, EstimatePromptModal } from "./dashModals";

export { BREWIN_VIEW_TYPE } from "./dashShared";

/** Days the Logbook adds each time it is asked for more. */
const LOGBOOK_STEP = 14;

export class DashboardView extends DashMenuPane {
  async onClose(): Promise<void> {
    this.calendarPaneState?.dispose();
    this.calendarPaneState = null;
  }

  async onOpen(): Promise<void> {
    this.registerDomEvent(this.contentEl, "keydown", (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !this.drawer || !this.menuOpen) return;
      e.preventDefault();
      this.setMenuOpen(false);
    });
    // Its own keys (keys.ts) while it is the active pane: exact modifiers, so Obsidian's hotkeys still
    // work, and a key not taken (returning undefined) goes on to whatever is being typed into.
    this.scope = new Scope(this.app.scope);
    for (const [mods, key] of DASH_BINDINGS) this.scope.register(mods, key, (e) => (this.onKey(e) ? false : undefined));
    // Checked ONCE per fresh leaf open, not on every render — otherwise clearing your own
    // backlog mid-session would yank you back to Today while you're still looking at Attention.
    if (this.plugin.settings.dashboardDefaultToAttentionWhenBehind) {
      const today = todayISO();
      const att = attentionTasks(this.plugin.store.getTasks(), today);
      if (att.overdue.length + att.slipped.length > 0) this.view = "attention";
    }
    await this.render();
  }

  async render(): Promise<void> {
    const seq = ++this.renderSeq;
    // Checkbox tasks in other notes and open checklists are read here too, before anything is drawn,
    // so a redraw that has been overtaken stops before it touches the page.
    const wantsNotes = !this.project && (["today", "week", "attention", "all"] as DashView[]).includes(this.view);
    const wantsDetails = this.view === "projects" || !!this.project;
    // Today also lists the project steps planned or due by today (a step given a date in its window).
    const wantsSteps = !this.project && this.view === "today" && this.plugin.settings.showProjectTasks && featureOn(this.plugin.settings, "projects");
    const [projects, notes, checklists, details, steps] = await Promise.all([
      this.loadProjects(),
      wantsNotes ? this.plugin.noteTasks() : Promise.resolve([]),
      this.loadChecklists(),
      wantsDetails ? this.loadDetails() : Promise.resolve(this.details),
      wantsSteps ? new ProjectTaskSource(this.app, this.plugin.settings).getProjectTasks() : Promise.resolve([]),
    ]);
    if (seq !== this.renderSeq) return;
    // A view or a project page whose feature was switched off falls back to Today.
    // A saved filter from before a view was taken away (Review, 1.83) falls back to Today.
    if (!DASH_VIEWS.some((v) => v.id === this.view) || !viewOn(this.plugin.settings, this.view)) this.view = "today";
    if (this.project && !featureOn(this.plugin.settings, "projects")) this.project = null;
    this.projects = projects;
    this.details = details;
    this.noteTaskList = notes;
    this.stepList = steps;
    this.checklists = checklists;
    // The project shown on its own was finished, archived or renamed: fall back to the view under it.
    if (this.project && !projects.some((p) => p.path === this.project)) this.project = null;
    if (this.isProjectTab) {
      const root = this.contentEl;
      if (!this.standalonePath) return void root.empty();
      if (!this.project) {
        root.empty();
        root.addClass("brewin-dashboard", "is-standalone");
        const name = this.standalonePath.split("/").pop()?.replace(/\.md$/, "") ?? "This project";
        root.createDiv({ cls: "brewin-empty", text: featureOn(this.plugin.settings, "projects") ? `${name} is finished, or its note has moved. Reopen it from ✓ Done in the Projects view.` : "Projects are switched off in Brewin Planner's settings." });
        return;
      }
    }

    const root = this.contentEl;
    // Keep your place in both columns: this redraws after every tick and every relevant vault change.
    const mainScroll = this.mainEl?.scrollTop ?? 0;
    const menuScroll = this.menuEl?.querySelector(".brewin-menu-scroll")?.scrollTop ?? 0;
    const active = root.doc.activeElement;
    const typing = !!active && active.instanceOf(HTMLInputElement) && active.classList.contains("brewin-search") && root.contains(active) ? active.selectionStart : null;
    // Where the keyboard was — this redraw follows every tick, and used to drop focus to the page.
    const focus = typing === null ? saveFocus(root) : null;

    const today = todayISO();
    const tasks = this.plugin.store.getTasks();
    this.counts = viewCounts(tasks, today);
    // A context filter whose last open task has gone would leave an empty list with no menu entry to undo it.
    if (this.contextFilter && !filterableContexts(tasks).some((c) => c.value.toLowerCase() === this.contextFilter!.toLowerCase())) {
      this.contextFilter = null;
    }
    // Likewise a flag or an attribute taken out of settings.
    if (this.flagFilter && !this.flag(this.flagFilter)) this.flagFilter = null;
    if (this.attrFilter && !this.attr(this.attrFilter.key)) this.attrFilter = null;
    if (this.groupBy.startsWith("attr:") && !this.attr(this.groupBy.slice(5))) this.groupBy = "date";

    // A redraw empties the page the calendar sits on; a detached element forgets its scroll.
    this.calendarPaneState?.carryScroll();
    root.empty();
    this.drawer = this.standalonePath ? false : this.isDrawerMode();
    if (this.standalonePath) {
      root.removeClass("has-menu", "is-drawer", "is-menu-open", "is-menu-collapsed");
      root.addClass("brewin-dashboard", "is-standalone");
      this.menuEl = null;
      const main = root.createDiv({ cls: "brewin-dash-main" });
      this.mainEl = main;
      this.renderChrome(main);
      this.bodyEl = main.createDiv({ cls: "brewin-dash-body" });
      await this.renderBody();
      main.scrollTop = mainScroll;
      restoreFocus(root, focus, null);
      return;
    }
    root.addClass("brewin-dashboard", "has-menu");
    root.toggleClass("is-drawer", this.drawer);
    root.toggleClass("is-menu-open", this.drawer && this.menuOpen);
    root.toggleClass("is-menu-collapsed", !this.drawer && this.plugin.settings.menuCollapsed);

    this.menuEl = root.createDiv({ cls: "brewin-menu", attr: { id: this.menuId } });
    if (this.drawer) {
      this.menuEl.setAttr("role", "dialog");
      this.menuEl.setAttr("aria-label", "Planner menu");
    }
    this.renderMenu(this.menuEl);
    if (this.drawer) root.createDiv({ cls: "brewin-menu-scrim" }).addEventListener("click", () => this.setMenuOpen(false));

    const main = root.createDiv({ cls: "brewin-dash-main" });
    this.mainEl = main;
    // The calendar fills the pane and scrolls inside itself, where a list scrolls as a page.
    main.toggleClass("is-calendar", this.showsCalendar());
    this.renderChrome(main);
    this.bodyEl = main.createDiv({ cls: "brewin-dash-body" });
    await this.renderBody();
    main.scrollTop = mainScroll;
    const menuScroller = this.menuEl.querySelector(".brewin-menu-scroll");
    if (menuScroller) menuScroller.scrollTop = menuScroll;
    // A redraw mid-search (a sync landed, a reminder fired) must not take the keyboard away.
    if (typing !== null) {
      const input = root.querySelector<HTMLInputElement>("input.brewin-search");
      input?.focus();
      input?.setSelectionRange(typing, typing);
    } else restoreFocus(root, focus, this.burgerEl ?? this.menuEl?.querySelector<HTMLElement>(".brewin-menu-new"));
  }

  protected state(): DashState {
    return { view: this.view, project: this.project, context: this.contextFilter, flag: this.flagFilter, attr: this.attrFilter, query: this.query, groupBy: this.groupBy };
  }

  /** Change what the list shows, close the drawer, and start the new list from the top. */
  /** Open on one view, out of any project or filter — a link from outside Obsidian (uri.ts). */
  showView(view: DashView): void {
    this.go({ view, project: null, context: null, flag: null, attr: null, query: "" });
  }

  /** A project tab whose note was renamed: show the new path, keep the tab's title in step. */
  protected followRename(path: string): void {
    this.lockTo(path);
    this.showName();
    this.app.workspace.requestSaveLayout();
  }

  /**
   * The tab and the header above the page take the project's name. Obsidian reads it once, before
   * the tab knows its project; the header's title element is set here as well.
   */
  protected showName(): void {
    (this.leaf as unknown as { updateHeader?: () => void }).updateHeader?.();
    (this as unknown as { titleEl?: HTMLElement }).titleEl?.setText(this.getDisplayText());
  }

  /** Open on one project's page — after the New project command makes one. */
  showProject(path: string): void {
    this.go({ view: "projects", project: path, context: null, flag: null, attr: null, query: "" });
  }

  protected go(next: Partial<DashState>): void {
    // In a project's own tab: another project opens in its own tab, any view on the dashboard.
    if (this.standalonePath) {
      if (next.project && next.project !== this.standalonePath) return void this.plugin.openProjectTab(next.project);
      if (next.project === null || (next.view !== undefined && next.view !== "projects")) {
        const view = next.view && next.view !== "projects" ? next.view : "projects";
        return void runAsync(async () => {
          await this.plugin.activateView();
          for (const leaf of this.app.workspace.getLeavesOfType(BREWIN_VIEW_TYPE)) if (leaf.view instanceof DashboardView) leaf.view.showView(view);
        });
      }
    } else if (next.project && this.plugin.settings.projectsInOwnTab && featureOn(this.plugin.settings, "projects")) {
      return void this.plugin.openProjectTab(next.project);
    }
    if (next.view !== undefined) this.view = next.view;
    if (next.project !== undefined) this.project = next.project;
    if (next.context !== undefined) this.contextFilter = next.context;
    if (next.flag !== undefined) this.flagFilter = next.flag;
    if (next.attr !== undefined) this.attrFilter = next.attr;
    if (next.query !== undefined) this.query = next.query;
    if (next.groupBy !== undefined) this.groupBy = next.groupBy;
    this.menuOpen = false;
    if (this.mainEl) this.mainEl.scrollTop = 0;
    void this.render();
  }

  /** A new task starts inside the project, and with the context, that the list is showing. */
  /**
   * First run, nothing in the Planner yet: three lines on where things live — Today, Projects and
   * the calendar — each one a way in, a button for the first task, and Hide.
   */
  protected renderStartHere(root: HTMLElement): void {
    const s = this.plugin.settings;
    const show = showStartHere({
      tasks: this.plugin.store.getTasks().length,
      projects: featureOn(s, "projects") ? this.plugin.projects.list().length : 0,
      events: this.plugin.events.getEvents().length,
      hidden: s.startHereHidden,
    });
    if (!show) return;
    const card = root.createDiv({ cls: "brewin-start-here" });
    card.createDiv({ cls: "brewin-start-here-title", text: "Start here" });
    const line = (icon: string, text: string, label: string, go: () => void) => {
      const row = pressable(card.createDiv({ cls: "brewin-start-here-line" }), { label });
      row.createSpan({ cls: "brewin-start-here-icon", text: icon });
      row.createSpan({ text });
      row.addEventListener("click", go);
    };
    line("📌", "Today: what's planned for today, and what's left over. Press ＋ to add a task; type “tomorrow 3pm @home” and it understands.", "Add a task", () => this.newTask());
    if (featureOn(s, "projects")) line("📁", "Projects: bigger things made of steps, each with a next action. The ☰ menu lists them.", "Show the projects", () => this.go({ view: "projects" }));
    line("🗓", "Calendar: your day, week and month, with tasks and events on the clock. Drag one to move it.", "Open the calendar", () => runAsync(async () => this.plugin.activateCalendar()));
    const btns = card.createDiv({ cls: "brewin-start-here-buttons" });
    const add = btns.createEl("button", { cls: "mod-cta", text: "＋ Add your first task" });
    add.addEventListener("click", () => this.newTask());
    const hide = btns.createEl("button", { text: "Hide" });
    hide.setAttr("aria-label", "Hide this card for good");
    hide.addEventListener("click", () => runAsync(async () => {
      s.startHereHidden = true;
      await this.plugin.saveSettings();
      void this.render();
    }));
  }

  protected newTask(): void {
    this.setMenuOpen(false);
    const proj = this.project ? this.projects.find((p) => p.path === this.project) : undefined;
    this.plugin.newAnything(
      () => runAsync(async () => this.render()),
      (m) =>
        m.withPreset({
          project: proj ? { link: new ProjectTaskSource(this.app, this.plugin.settings).linkTo(proj.path), name: proj.name } : null,
          contexts: this.contextFilter ? [this.contextFilter] : [],
        })
    );
  }

  /** Is the 📆 Calendar view what the page shows? A project page is never the calendar. */
  protected showsCalendar(): boolean {
    return this.view === "calendar" && !this.project && !this.standalonePath;
  }

  protected currentTitle(): string {
    const saved = this.matchedFilter();
    if (saved) return saved.name;
    if (this.project) return this.projects.find((p) => p.path === this.project)?.name ?? "Project";
    const v = DASH_VIEWS.find((x) => x.id === this.view);
    return v?.label ?? "";
  }

  /**
   * Above the list: where you are, and the controls that belong to this list. Built once per full
   * render — typing in search must never rebuild the input itself: on iOS that breaks autocorrect
   * and makes the keyboard flicker.
   */
  protected renderChrome(root: HTMLElement): void {
    this.burgerEl = null;
    // A phone's calendar has one bar of its own, with the dates in it; ☰ joins that (calendarPane's lead).
    if (Platform.isPhone && this.showsCalendar()) return;
    const header = root.createDiv({ cls: "brewin-dash-header" });
    const bar = header.createDiv({ cls: "brewin-dash-titlebar" });
    if (this.drawer) this.renderBurger(bar);
    bar.createDiv({ cls: "brewin-dash-title", text: this.currentTitle() });
    if (Platform.isPhone) {
      this.renderPhoneBar(bar, header);
      root.createDiv({ cls: "brewin-bulk-host" });
      return;
    }
    if (this.project) {
      const open = bar.createEl("button", { cls: "clickable-icon" });
      setIcon(open, "file-text");
      open.setAttr("aria-label", "Open the project note");
      const path = this.project;
      open.addEventListener("click", () => this.openNote(path));
    }

    const actions = bar.createDiv({ cls: "brewin-dash-actions" });
    // Grouping only exists in All, and only as a list — a board has its columns instead.
    if (this.view === "all" && !this.project && !this.isBoard()) {
      const grp = actions.createEl("select", { cls: "brewin-groupby dropdown", attr: { "aria-label": "Group the list by", "data-focus": "groupby" } });
      grp.createEl("option", { text: "Group: date", value: "date" });
      grp.createEl("option", { text: "Group: context", value: "context" });
      for (const a of this.plugin.settings.attributes) grp.createEl("option", { text: `Group: ${a.label}`, value: `attr:${a.key}` });
      grp.value = this.groupBy;
      grp.addEventListener("change", () => {
        const v = grp.value;
        this.groupBy = v === "context" ? "context" : v.startsWith("attr:") && this.attr(v.slice(5)) ? (v as GroupBy) : "date";
        void this.renderBody();
      });
    }
    // List or board, for every view that can be one; a board's columns by the field picked beside it.
    if (!this.project && BOARD_DEFAULT[this.view]) {
      const current = this.layout();
      const lay = actions.createDiv({ cls: "brewin-layout-seg" });
      this.layoutOptions().forEach(([value, name]) => {
        const b = lay.createEl("button", { text: name, cls: current === value ? "active" : "" });
        b.setAttr("aria-label", name);
        b.setAttr("aria-pressed", String(current === value));
        b.setAttr("data-focus", `layout:${value}`);
        b.addEventListener("click", () => runAsync(() => this.setLayout(value)));
      });
// The columns picker, beside it.
      if (current === "board") this.renderBoardPicker(actions);
    }
    const selBtn = actions.createEl("button", { cls: "brewin-select-toggle" + (this.selecting ? " mod-cta" : ""), attr: { "data-focus": "select" } });
    if ((this.view === "birthdays" || this.view === "goals" || this.view === "time" || this.view === "calendar") && !this.project) selBtn.addClass("brewin-hidden"); // there are no tasks to select
    selBtn.setText(this.selecting ? "Done" : "☑");
    selBtn.setAttr("aria-label", this.selecting ? "Finish selecting" : "Select tasks");
    selBtn.addEventListener("click", () => this.toggleSelecting());
    // A narrow desktop pane has no menu, and so no ＋ of the menu's.
    if (this.drawer) {
      const add = actions.createEl("button", { cls: "mod-cta", text: "＋" });
      add.setAttr("aria-label", "New task, event or project");
      add.addEventListener("click", () => this.newTask());
    }

    // Search (when the menu isn't showing it) and the context the list is narrowed to.
    const tools = header.createDiv({ cls: "brewin-toolbar" });
    if (!this.searchInMenu() && !this.showsCalendar()) this.renderSearch(tools);
    this.renderFilterChips(tools);
    if (!tools.childElementCount) tools.remove();

    // A fixed host so ticking a box redraws only the bar — a full re-render would drop
    // scroll position and search focus on every tick.
    root.createDiv({ cls: "brewin-bulk-host" });
  }

  /** ☰, which opens the menu drawer. Something overdue shows on it, since the menu with its red count is shut. */
  protected renderBurger(bar: HTMLElement): void {
    const burger = bar.createEl("button", { cls: "clickable-icon brewin-menu-btn" });
    setIcon(burger, "menu");
    burger.setAttr("aria-label", this.counts.attention ? `Menu — ${this.counts.attention} need attention` : "Menu");
    burger.setAttr("aria-controls", this.menuId);
    burger.setAttr("aria-expanded", String(this.menuOpen));
    burger.setAttr("data-focus", "burger");
    if (this.counts.attention) burger.createSpan({ cls: "brewin-menu-btn-dot" });
    burger.addEventListener("click", () => this.setMenuOpen(!this.menuOpen));
    this.burgerEl = burger;
  }

  protected layoutOptions(): (readonly ["list" | "board" | "timeline" | "overview", string])[] {
    const both = [["list", "List"], ["board", "Board"]] as const;
    return this.view === "projects" ? [["overview", "Overview"], ...both, ["timeline", "Timeline"]] : [...both];
  }

  protected async setLayout(value: "list" | "board" | "timeline" | "overview"): Promise<void> {
    this.plugin.settings.layouts[this.view] = value;
    await this.plugin.saveSettings();
    void this.render();
  }

  /** Which field a board's columns stand for. */
  protected renderBoardPicker(parent: HTMLElement): void {
    const projects = this.view === "projects";
    const pick = parent.createEl("select", { cls: "brewin-groupby dropdown brewin-board-pick", attr: { "aria-label": "Board columns" } });
    const options: [string, string][] = projects
      ? [["status", "Status"], ["area", "Area"], ...this.plugin.settings.projectAttributes.map((a): [string, string] => [`attr:${a.key}`, a.label])]
      : boardFields(this.plugin.settings.attributes, this.view === "week").map((f): [string, string] => [f.field, f.label]);
    for (const [value, label] of options) pick.createEl("option", { text: `Columns: ${label}`, value });
    pick.value = projects ? this.projectBoardBy() : this.boardField();
    pick.addEventListener("change", () => runAsync(async () => {
      this.plugin.settings.boardBy[this.view] = pick.value;
      await this.plugin.saveSettings();
      void this.renderBody();
    }));
  }

  /**
   * A phone's bar: ☰, the title, search, ⋯ and ＋, the same in every view. What a view can do besides
   * is under ⋯, so nothing runs off the edge; search and any filters open a row beneath.
   */
  protected renderPhoneBar(bar: HTMLElement, header: HTMLElement): void {
    const icon = (name: string, label: string, key: string, onClick: (e: MouseEvent) => void) => {
      const b = bar.createEl("button", { cls: "clickable-icon brewin-bar-btn", attr: { "aria-label": label, "data-focus": key } });
      setIcon(b, name);
      b.addEventListener("click", onClick);
      return b;
    };
    if (this.selecting) {
      bar.createEl("button", { text: "Done", cls: "brewin-link-btn", attr: { "data-focus": "select", "aria-label": "Finish selecting" } }).addEventListener("click", () => this.toggleSelecting());
    } else {
      const searchable = this.view !== "time" || !!this.project;
      if (searchable) {
        const open = this.searchOpen || !!this.query;
        icon("search", open ? "Close search" : "Search", "search-btn", () => runAsync(async () => {
          this.searchOpen = !open;
          if (open) this.query = "";
          await this.render();
          if (!open) this.contentEl.querySelector<HTMLInputElement>("input.brewin-search")?.focus();
        })).setAttr("aria-expanded", String(open));
      }
      icon("more-horizontal", "More for this view", "view-more", (e) => this.viewMenu(e)).setAttr("aria-haspopup", "menu");
      const add = icon("plus", "New task, event or project", "add", () => this.newTask());
      add.removeClass("clickable-icon");
      add.addClass("mod-cta", "brewin-bar-add");
    }

    const tools = header.createDiv({ cls: "brewin-toolbar" });
    if (this.searchOpen || this.query) this.renderSearch(tools);
    if (!this.project && BOARD_DEFAULT[this.view] && this.layout() === "board") this.renderBoardPicker(tools);
    this.renderFilterChips(tools);
    if (!tools.childElementCount) tools.remove();
  }

  protected toggleSelecting(): void {
    this.selecting = !this.selecting;
    if (!this.selecting) this.selected.clear();
    void this.render();
  }

  /** ⋯ in a phone's bar: the view's layout, grouping, selecting, and the day's two rituals. */
  protected viewMenu(e: MouseEvent): void {
    const menu = new Menu();
    if (this.project) {
      const path = this.project;
      menu.addItem((i) => i.setTitle("Open the project note").setIcon("file-text").onClick(() => this.openNote(path)));
    } else if (BOARD_DEFAULT[this.view]) {
      const current = this.layout();
      const icons = { list: "list", board: "layout-grid", timeline: "calendar-range", overview: "layout-dashboard" };
      for (const [value, name] of this.layoutOptions()) menu.addItem((i) => i.setTitle(name).setIcon(icons[value]).setChecked(current === value).onClick(() => runAsync(() => this.setLayout(value))));
    }
    if (this.view === "all" && !this.project && !this.isBoard()) {
      menu.addSeparator();
      const by: [GroupBy, string][] = [["date", "date"], ["context", "context"], ...this.plugin.settings.attributes.map((a): [GroupBy, string] => [`attr:${a.key}`, a.label])];
      for (const [value, label] of by) menu.addItem((i) => i.setTitle(`Group by ${label}`).setIcon("group").setChecked(this.groupBy === value).onClick(() => {
        this.groupBy = value;
        void this.renderBody();
      }));
    }
    if (this.view === "today" && !this.project) {
      menu.addSeparator();
      menu.addItem((i) => i.setTitle("Plan my day").setIcon("sun").onClick(() => this.plugin.planDay()));
      menu.addItem((i) => i.setTitle("Shut down the day").setIcon("moon").onClick(() => this.plugin.shutDown()));
    }
    // There are no tasks to select in these.
    if (this.project || !["birthdays", "goals", "time"].includes(this.view)) {
      menu.addSeparator();
      menu.addItem((i) => i.setTitle("Select tasks").setIcon("check-square").onClick(() => this.toggleSelecting()));
    }
    showMenuFor(menu, e);
  }

  /** What the list is narrowed to, each with its ✕. */
  protected renderFilterChips(tools: HTMLElement): void {
    if (this.contextFilter) {
      const chip = tools.createEl("button", { cls: "brewin-filter-chip", text: `@${this.contextFilter} ✕` });
      chip.setAttr("aria-label", `Stop filtering by @${this.contextFilter}`);
      chip.addEventListener("click", () => this.go({ context: null }));
    }
    const shownFlag = this.flag(this.flagFilter);
    if (shownFlag) {
      const chip = tools.createEl("button", { cls: "brewin-filter-chip", text: `${flagText(shownFlag)} ✕` });
      chip.setAttr("aria-label", `Stop showing only ${shownFlag.label}`);
      chip.addEventListener("click", () => this.go({ flag: null }));
    }
    const attrLabel = this.attrFilterLabel(this.attrFilter);
    if (attrLabel) {
      const a = this.attr(this.attrFilter?.key)!;
      const chip = tools.createEl("button", { cls: "brewin-filter-chip", text: `${a.icon} ${attrLabel} ✕` });
      chip.setAttr("aria-label", `Stop showing only ${attrLabel}`);
      chip.addEventListener("click", () => this.go({ attr: null }));
    }
  }

  /** The list for the current view, filtered by context and search. */
  protected async renderBody(): Promise<void> {
    const root = this.bodyEl;
    if (!root) return;
    this.calendarPaneState?.carryScroll();
    root.empty();
    const today = todayISO();
    const allTasks = this.plugin.store.getTasks();
    this.allTasks = allTasks;
    // Index over ALL tasks so parent/child relations survive context filtering.
    this.index = buildIndex(allTasks);
    // The calendar is a page of its own kind: no search, filter or selection applies to it.
    if (this.showsCalendar()) {
      await this.calendarPane(root.createDiv({ cls: "brewin-cal-embed" })).render();
      return;
    }
    let tasks = allTasks;
    // Case-insensitive, so filtering `obsidian` also catches a note tagged `Obsidian`.
    if (this.contextFilter) tasks = tasks.filter((t) => hasContext(t.contexts, this.contextFilter!));
    const flag = this.flag(this.flagFilter);
    if (flag) tasks = tasks.filter((t) => t.flag?.id === flag.id);
    const attrF = this.attr(this.attrFilter?.key);
    if (attrF && this.attrFilter) {
      const want = this.attrFilter.value;
      tasks = tasks.filter((t) => attrMatches(attrF, t.attrs, want));
    }
    // Search narrows whatever view is showing rather than replacing it — by what a task says, and by
    // what it is: `@home !high due:week -bins` (search.ts). "?" lists what the box understands.
    if (this.query.trim() === "?") {
      this.renderSearchHelp(root);
      return;
    }
    const query = parseQuery(this.query, this.plugin.settings.attributes.map((a) => a.key));
    if (this.query.trim()) tasks = searchTasks(tasks, query, { today, blocked: (t) => openDependencies(allTasks, t).length > 0 });
    if (query.unknown.length) {
      root.createDiv({ cls: "brewin-search-note", text: `Not understood: ${query.unknown.join(", ")} — type ? for what the search box knows.` });
    }
    // Checkbox tasks in other notes have no contexts, statuses or attributes: any such filter leaves them out.
    const notes = this.contextFilter || flag || attrF ? [] : this.narrowSteps(this.noteTaskList, query);

    // A flag standing for Done (Cancelled, Won't do…) gathers finished tasks, which no view lists:
    // show them on their own, the most recently closed first.
    if (flag?.base === "done" && !this.project) {
      const closed = [...tasks].sort((a, b) => (b.completed ?? "").localeCompare(a.completed ?? "") || a.title.localeCompare(b.title));
      if (!closed.length) root.createDiv({ cls: "brewin-empty", text: `Nothing is ${flag.label} yet.` });
      else this.section(root, flagText(flag), closed);
      return this.renderBulkBar();
    }

    if (this.project) {
      this.renderProjectScope(root, tasks, today);
      return this.renderBulkBar();
    }
    if (this.view === "birthdays") {
      this.renderBirthdays(root, today);
      return;
    }
    if (this.view === "deliveries") {
      this.renderDeliveries(root, tasks, today);
      return this.renderBulkBar();
    }
    if (this.view === "goals") {
      this.renderGoals(root, today);
      return;
    }
    if (this.view === "time") {
      // The time report — planned vs actual, where the hours went, completion, focus — as the Time pane has it.
      this.timeReport.render(root.createDiv({ cls: "brewin-time-dash" }));
      return;
    }

    const buckets = classify(tasks, today);

    // Group-by-context is an "All" refinement; the focused views have their own shape.
    if (this.view === "all" && this.groupBy === "context") {
      this.renderByContext(root, tasks);
      return this.renderBulkBar();
    }
    const groupAttr = this.view === "all" && this.groupBy.startsWith("attr:") ? this.attr(this.groupBy.slice(5)) : null;
    if (groupAttr) {
      const groups = groupByAttr(groupAttr, tasks);
      if (!groups.length) root.createDiv({ cls: "brewin-empty", text: "Nothing to group." });
      for (const g of groups) this.section(root, g.label === null ? `No ${groupAttr.label.toLowerCase()}` : `${groupAttr.icon} ${g.label}`, g.tasks);
      return this.renderBulkBar();
    }

    // A board, in any view that can be one — except Week by day and Projects, which draw their own.
    if (this.isBoard() && this.view !== "projects" && !(this.view === "week" && this.boardField() === "day")) {
      this.renderBoard(root, this.boardField(), this.boardTasks(tasks, today), today);
      return this.renderBulkBar();
    }

    if (this.view === "today") {
      this.renderStartHere(root);
      this.renderToday(root, tasks, today, notes);
      return this.renderBulkBar();
    }
    if (this.view === "week") { this.renderWeek(root, tasks, today, notes); return this.renderBulkBar(); }
    if (this.view === "inbox") { this.renderInbox(root, tasks); return this.renderBulkBar(); }
    if (this.view === "anytime") { this.renderAnytime(root, tasks); return this.renderBulkBar(); }
    if (this.view === "logbook") { this.renderLogbook(root, tasks); return this.renderBulkBar(); }
    if (this.view === "attention") { this.renderAttention(root, tasks, today, notes); return this.renderBulkBar(); }
    if (this.view === "projects") { this.renderProjects(root, tasks, today); return this.renderBulkBar(); }

    // ── Buckets (All) ──
    const late = [...buckets.overdue, ...buckets.carried];
    if (late.length) this.renderLate(root, late, today);
    this.section(root, "Today", buckets.today, "brewin-today");

    if (buckets.upcoming.length) {
      const head = this.sectionHeader(root, "Upcoming", buckets.upcoming.length);
      const body = root.createDiv();
      this.foldHeading(head, body, true);
      for (const group of groupByDate(buckets.upcoming)) {
        body.createDiv({ cls: "brewin-date-label", text: relativeDay(group.date, today) });
        group.tasks.forEach((t) => this.taskRow(body, t));
      }
    }

    this.section(root, "Unplanned", buckets.unplanned, "brewin-unplanned");
    this.section(root, "On hold", buckets.onhold, "brewin-onhold");
    if (buckets.someday.length) this.renderSomeday(root, buckets.someday);

    // ── Project tasks ──
    if (this.plugin.settings.showProjectTasks && featureOn(this.plugin.settings, "projects") && !this.contextFilter && !this.flagFilter && !this.attrFilter) {
      const src = new ProjectTaskSource(this.app, this.plugin.settings);
      const projTasks = await src.getProjectTasks();
      if (projTasks.length) {
        this.sectionHeader(root, "Project tasks", projTasks.length);
        const byProject = new Map<string, ProjectTask[]>();
        projTasks.forEach((p) => {
          if (!byProject.has(p.projectName)) byProject.set(p.projectName, []);
          byProject.get(p.projectName)!.push(p);
        });
        for (const [name, items] of byProject) {
          root.createDiv({ cls: "brewin-date-label", text: name });
          items.forEach((p) => this.projectRow(root, src, p, today));
        }
      }
    }

    // ── Checkbox tasks in other notes, by note ──
    if (notes.length) {
      this.sectionHeader(root, "In your notes", notes.length);
      const src = new ProjectTaskSource(this.app, this.plugin.settings);
      const byNote = new Map<string, ProjectTask[]>();
      for (const pt of notes) byNote.set(pt.projectPath, [...(byNote.get(pt.projectPath) ?? []), pt]);
      for (const list of [...byNote.values()].sort((a, b) => a[0].projectName.localeCompare(b[0].projectName))) {
        root.createDiv({ cls: "brewin-date-label", text: list[0].projectName });
        list.forEach((pt) => this.projectRow(root, src, pt, today, false));
      }
    }

    // ── Done today (optional) ──
    if (this.plugin.settings.showCompleted) {
      const done = tasks.filter((t) => t.status === "done" && t.completed === today);
      if (done.length) {
        this.sectionHeader(root, "Done today", done.length);
        done.forEach((t) => this.taskRow(root, t, true));
      }
    }

    const anything = ["overdue", "carried", "today", "upcoming", "unplanned", "onhold", "someday"] as const;
    if (anything.every((k) => !buckets[k].length) && !notes.length) {
      root.createDiv({ cls: "brewin-empty", text: "No tasks. Press ＋ to capture one." });
    }
    this.renderBulkBar();
  }

  // ── Bulk triage ────────────────────────────────────────────────────────────

  /** The tasks currently ticked, resolved fresh so they reflect the latest file state. */
  protected selectedTasks(): Task[] {
    const byPath = new Map(this.plugin.store.getTasks().map((t) => [t.path, t]));
    return [...this.selected].map((p) => byPath.get(p)).filter((t): t is Task => !!t);
  }

  /**
   * Redraw just the bulk bar. Ticking a box must not re-render the whole list — that would
   * lose scroll position and search focus on every single tick.
   */
  protected renderBulkBar(): void {
    const host = this.contentEl.querySelector<HTMLElement>(".brewin-bulk-host");
    if (!host) return;
    host.empty();
    const n = this.selected.size;
    if (!n) return;

    const bar = host.createDiv({ cls: "brewin-bulk-bar" });
    bar.createSpan({ cls: "brewin-bulk-count", text: `${n} selected` });

    const act = (label: string, fn: () => Promise<void> | void, cls = "") =>
      bar.createEl("button", { text: label, cls }).addEventListener("click", () => runAsync(async () => {
        await fn();
      }));

    // Each bulk change is one step Undo can take back, whole.
    const run = async (work: () => Promise<string>) => {
      await this.plugin.act(work);
      this.selected.clear();
      void this.render();
    };

    act("📅 Schedule…", async () => {
      const picked = await pickDate(this.app, todayISO(), this.plugin.settings.firstDayOfWeek, {
        selectedLabel: "Scheduled",
      });
      if (picked === undefined) return; // dismissed
      const tasks = this.selectedTasks();
      await run(async () => {
        const changed = await this.plugin.store.bulkSchedule(tasks, picked);
        return picked ? `Scheduled ${changed} task${changed === 1 ? "" : "s"} for ${picked}` : `Cleared the date on ${changed}`;
      });
    });

    act("＠ Context…", () => {
      const idx = buildContextIndex(
        this.plugin.store.getTasks().flatMap((t) => t.contexts),
        this.plugin.settings.contexts
      );
      new ContextPromptModal(this.app, idx, (value) => runAsync(async () => {
        if (!value) return;
        await run(async () => {
          const changed = await this.plugin.store.bulkAddContext(this.selectedTasks(), value);
          return `Added @${value} to ${changed} task${changed === 1 ? "" : "s"}`;
        });
      })).open();
    });

    act("⏱ Estimate…", () => {
      new EstimatePromptModal(this.app, (minutes) => runAsync(async () => {
        await run(async () => {
          const changed = await this.plugin.store.bulkSetEstimate(this.selectedTasks(), minutes);
          return minutes ? `Set ${formatEstimate(minutes)} on ${changed}` : `Cleared the estimate on ${changed}`;
        });
      })).open();
    });

    act("🔴 Priority", () =>
      run(async () => {
        const changed = await this.plugin.store.bulkSetPriority(this.selectedTasks(), "high");
        return `${changed} task${changed === 1 ? "" : "s"} set to high`;
      })
    );

    act("⏸ Hold", () =>
      run(async () => {
        const changed = await this.plugin.store.bulkSetStatus(this.selectedTasks(), "hold");
        return `${changed} task${changed === 1 ? "" : "s"} put on hold`;
      })
    );

    act("💭 Someday", () =>
      run(async () => {
        // Recurring tasks keep their schedule; a wishlist is for one-offs.
        const changed = await this.plugin.store.bulkSetStatus(this.selectedTasks().filter((x) => !x.recurrence), "someday");
        return `${changed} task${changed === 1 ? "" : "s"} moved to Someday`;
      })
    );

    act("✓ Complete", () =>
      run(async () => {
        const { done, blocked } = await this.plugin.store.bulkComplete(this.selectedTasks());
        return blocked.length
          ? `Completed ${done}. ${blocked.length} blocked (open subtasks or unfinished dependencies): ${blocked.map((b) => b.title).join(", ")}`
          : `Completed ${done} task${done === 1 ? "" : "s"}`;
      })
    );

    act(
      "🗑 Delete",
      () => {
        const tasks = this.selectedTasks();
        new ConfirmModal(this.app, {
          title: `Delete ${tasks.length} task${tasks.length === 1 ? "" : "s"}`,
          danger: true,
          body:
            `They'll go to your vault's trash (recoverable via Obsidian's "Deleted files" setting). ` +
            `Any subtasks are kept and un-parented rather than deleted with them.`,
          cta: "Delete",
          onConfirm: () =>
            void run(async () => {
              const removed = await this.plugin.store.bulkDelete(tasks);
              return `Deleted ${removed} note${removed === 1 ? "" : "s"}`;
            }),
        }).open();
      },
      "mod-warning"
    );

    bar.createEl("button", { text: "Clear" }).addEventListener("click", () => {
      this.selected.clear();
      void this.render();
    });
  }

  /**
   * Late work — past its due date, or planned for a day that has gone — as one group with one way
   * to move it. It was three names on three screens, with four buttons under every row.
   */
  protected renderLate(root: HTMLElement, tasks: Task[], today: string): void {
    const head = this.sectionHeader(root, "Late", tasks.length);
    // Red when a deadline has been missed; the rows say which.
    if (tasks.some((t) => t.due && t.due < today)) head.addClass("brewin-overdue");
    const all = head.createEl("button", { text: "Move all", cls: "brewin-link-btn", attr: { "data-focus": "move-late", "aria-haspopup": "menu", "aria-label": "Move all the late tasks to…" } });
    all.addEventListener("click", (e) => {
      e.stopPropagation();
      this.moveMenu(e, tasks, today);
    });
    const body = root.createDiv({ cls: "brewin-late" });
    this.foldable(head, body, "late");
    tasks.forEach((t) => this.taskRow(body, t, false, false, { late: true }));
  }

  /** Where late work can go: a near day, any date, or Someday — one Undo for however many it moves. */
  protected moveMenu(ev: MouseEvent, tasks: Task[], today: string): void {
    const first = this.plugin.settings.firstDayOfWeek;
    const what = tasks.length === 1 ? `“${tasks[0].title}”` : `${tasks.length} tasks`;
    const moveTo = (iso: string | null) =>
      this.change(
        `${what} ${iso ? `→ ${shortDate(iso)}` : "cleared of a date"}${movedNote(tasks, iso, today)}`,
        () => this.plugin.store.bulkReschedule(tasks, iso)
      );
    const menu = new Menu();
    const days = [
      { label: "Today", iso: today },
      { label: "Tomorrow", iso: shiftISO(today, 1) ?? today },
      { label: "Next week", iso: nextWeekStart(today, first) },
    ];
    for (const d of days) {
      menu.addItem((i) => i.setTitle(`${d.label} · ${shortDate(d.iso)}`).setIcon("calendar-clock").onClick(() => void moveTo(d.iso)));
    }
    menu.addItem((i) =>
      i.setTitle("Pick a date…").setIcon("calendar-search").onClick(async () => {
        const r = await pickDate(this.app, null, first, { selectedLabel: "Move to" });
        if (r !== undefined) await moveTo(r);
      })
    );
    // A repeating task's next occurrence is not a wish; it stays on its schedule.
    const park = tasks.filter((t) => !t.recurrence);
    if (park.length) {
      menu.addSeparator();
      menu.addItem((i) =>
        i.setTitle(park.length < tasks.length ? `Someday (${park.length} that don't repeat)` : "Someday").setIcon("cloud").onClick(() =>
          void this.change(
            park.length === 1 ? `“${park[0].title}” moved to Someday` : `${park.length} tasks moved to Someday`,
            async () => {
              for (const t of park) await this.plugin.store.setStatus(t, "someday");
            }
          )
        )
      );
    }
    showMenuFor(menu, ev);
  }

  /** Someday: things that will never get a date, read as lists — one per context. */
  protected renderSomeday(root: HTMLElement, tasks: Task[]): void {
    const head = this.sectionHeader(root, "Someday", tasks.length);
    const body = root.createDiv({ cls: "brewin-someday" });
    this.foldable(head, body, "someday");
    for (const g of groupSomeday(tasks)) {
      const label = body.createDiv({ cls: "brewin-date-label" });
      label.createSpan({ text: g.context ? `@${g.context}` : "No context" });
      label.createSpan({ cls: "brewin-count", text: String(g.tasks.length) });
      g.tasks.forEach((t) => this.taskRow(body, t));
    }
  }

  // ── Birthdays ──────────────────────────────────────────────────────────────

  /** How many birthdays fall within the warning window (at least a week) — the menu's count. */
  protected birthdaysSoon(today: string): number {
    const days = Math.max(7, this.plugin.settings.birthdayRemindDays);
    return birthdaysBetween(this.plugin.birthdays.getPeople(), today, shiftISO(today, days) ?? today).length;
  }

  /** Birthdays: the year ahead month by month, then everyone whose note still needs a date. */
  /** 📦 Deliveries: late, today, coming, then going back and the last fortnight's arrivals (folded). */
  protected renderDeliveries(root: HTMLElement, tasks: Task[], today: string): void {
    const add = root.createEl("button", { cls: "brewin-deliveries-add", text: "＋ Add a delivery" });
    add.addEventListener("click", () => this.plugin.newDelivery("", () => void this.render()));
    const g = groupDeliveries(tasks, today);
    const none = !g.late.length && !g.today.length && !g.coming.length && !g.undated.length && !g.goingBack.length;
    if (none) root.createDiv({ cls: "brewin-empty", text: this.query.trim() ? "No deliveries match." : "Nothing on its way. Add a delivery when you order something, and it shows here and on the day it's due." });
    this.section(root, "Late", g.late, "brewin-deliveries-late");
    this.section(root, "Today", g.today);
    this.section(root, "Coming", g.coming);
    this.section(root, "No date yet", g.undated);
    this.section(root, "Going back", g.goingBack);
    if (g.delivered.length) {
      const head = this.sectionHeader(root, "Delivered in the last 14 days", g.delivered.length);
      const body = root.createDiv();
      this.foldHeading(head, body, false);
      g.delivered.forEach((t) => this.taskRow(body, t, true));
    }
  }

  protected renderBirthdays(root: HTMLElement, today: string): void {
    const everyone = this.plugin.birthdays.getPeople();
    if (!everyone.length) {
      root.createDiv({
        cls: "brewin-empty",
        text: `No people notes found in ${this.plugin.settings.peopleFolder}. The folder is set under Birthdays in the Planner's settings.`,
      });
      return;
    }
    const q = this.query.trim().toLowerCase();
    const page = birthdayPage(q ? everyone.filter((p) => p.name.toLowerCase().includes(q)) : everyone, today);

    if (!page.months.length) {
      root.createDiv({ cls: "brewin-empty", text: q ? "Nobody by that name has a birthday set." : "No birthdays yet — set one below." });
    }
    for (const m of page.months) {
      const label = root.createDiv({ cls: "brewin-date-label" });
      label.createSpan({ text: m.label });
      label.createSpan({ cls: "brewin-count", text: String(m.rows.length) });
      for (const r of m.rows) {
        const row = root.createDiv({ cls: "brewin-bday-row" + (r.inDays === 0 ? " is-today" : "") });
        row.createSpan({ cls: "brewin-bday-date", text: shortDate(r.date) });
        const main = row.createDiv({ cls: "brewin-bday-main" });
        const name = pressable(main.createSpan({ cls: "brewin-task-link", text: r.person.name }));
        name.addEventListener("click", () => this.openNote(r.person.path));
        const when = r.inDays === 0 ? "today 🎉" : r.inDays === 1 ? "tomorrow" : r.inDays <= 31 ? `in ${r.inDays} days` : "";
        const meta = [r.age != null ? `turns ${r.age}` : "", when].filter(Boolean).join(" · ");
        if (meta) main.createSpan({ cls: "brewin-bday-meta", text: meta });
        this.iconBtn(row, "pencil", `Change ${r.person.name}'s birthday`, () => this.promptBirthday(r.person));
      }
    }

    const listSection = (key: string, title: string, people: Person[], action: string | null, showRaw: boolean) => {
      if (!people.length) return;
      const head = this.sectionHeader(root, title, people.length);
      const body = root.createDiv();
      this.foldable(head, body, key);
      for (const p of people) {
        const row = body.createDiv({ cls: "brewin-bday-row is-missing" });
        const main = row.createDiv({ cls: "brewin-bday-main" });
        const name = pressable(main.createSpan({ cls: "brewin-task-link", text: p.name }));
        name.addEventListener("click", () => this.openNote(p.path));
        if (showRaw && p.raw) main.createSpan({ cls: "brewin-bday-meta", text: p.raw });
        if (action) {
          const b = row.createEl("button", { cls: "brewin-chip-mini", text: action });
          b.addEventListener("click", () => this.promptBirthday(p));
        }
      }
    };
    // What can't be read is a mistake to fix, so it is open; the rest is reference, folded.
    listSection("bday-unreadable", "⚠️ Can't read the date", page.unreadable, "Fix…", true);
    listSection("bday-nodate", "No birthday yet", page.noDate, "Set…", false);
    listSection("bday-hidden", "Hidden — Birthday:: hidden", page.hidden, null, true);
    listSection("bday-died", "Died", page.died, null, true);
  }

  /** Ask for a birthday and write it into the person's note, in one consistent format. */
  protected promptBirthday(p: Person): void {
    new PromptModal(this.app, {
      title: `Birthday — ${p.name}`,
      body: "With the year (1990-03-18) or without it (5 November).",
      placeholder: "5 November",
      initial: p.dob ? formatBirthDate(p.dob) : p.raw,
      cta: "Save",
      onSubmit: (value) => runAsync(async () => {
        const d = parseBirthDate(value);
        if (!d) {
          new Notice(`Couldn't read “${value}” as a date — try 1990-03-18 or 5 November.`);
          return;
        }
        await this.plugin.birthdays.setDob(p, formatBirthDate(d));
        new Notice(`${p.name}: ${formatBirthDate(d)}`);
        void this.render();
      }),
    }).open();
  }

  // ── Views ──────────────────────────────────────────────────────────────────

  /** Today: overdue pinned on top, then the day in clock order, then anything undated. */
  /**
   * Brewin Habits' routines, on Today: the next habit of each as one big tick, the rest in order as
   * chips that tick too. A finished routine is one ✓ line. Nothing without Brewin Habits 1.9.
   */
  protected renderRoutines(root: HTMLElement): void {
    if (!this.plugin.settings.showRoutines) return;
    const api = this.plugin.habitsRoutines();
    if (!api) return;
    const days = api.stacks().filter((d) => d.total > 0);
    if (!days.length) return;
    const wrap = root.createDiv({ cls: "brewin-routines" });
    const amountOf = (s: { kind: string; amount: number; unit: string }) => (s.kind === "count" ? ` · ${Number(s.amount.toFixed(2))}${s.unit ? " " + s.unit : ""}` : "");
    const tick = (fn: () => Promise<string | null>) =>
      runAsync(async () => {
        const msg = await fn();
        if (msg) new Notice(msg);
        void this.render();
      });
    for (const d of days) {
      const finished = d.done === d.total;
      const card = wrap.createDiv({ cls: "brewin-routine" + (finished ? " is-done" : "") });
      const head = card.createDiv({ cls: "brewin-routine-head" });
      head.createSpan({ cls: "brewin-routine-title", text: `${finished ? "✓" : d.icon} ${d.title}` });
      head.createSpan({ cls: "brewin-count", text: `${d.done}/${d.total}` });
      if (finished || !d.next) continue;
      const next = d.next;
      const big = card.createEl("button", { cls: "brewin-routine-next mod-cta", text: `✓ ${next.title}${amountOf(next)}` });
      big.setAttr("aria-label", `Tick ${next.title}, next in ${d.title}`);
      big.addEventListener("click", () => tick(() => api.tick(d.path, next.key)));
      const chips = card.createDiv({ cls: "brewin-routine-steps" });
      d.steps.forEach((st, i) => {
        if (st.skip) return;
        const chip = chips.createEl("button", { cls: "brewin-chip-mini brewin-routine-step" + (st.done ? " is-done" : "") + (st.key === next.key ? " is-next" : ""), text: `${st.done ? "✓" : i + 1} ${st.title}` });
        chip.setAttr("aria-pressed", String(st.done));
        chip.setAttr("aria-label", `${st.title}${amountOf(st)}: ${st.done ? "done, tap to untick" : "tap to tick"}`);
        chip.addEventListener("click", () => tick(() => api.tick(d.path, st.key)));
      });
    }
  }

  /** Today's events — the Planner's own and subscribed calendars' — when events are shown at all. */
  protected todayEvents(today: string): CalendarItem[] {
    return this.eventsBetween(today, today);
  }

  protected eventsBetween(from: string, to: string): CalendarItem[] {
    return this.plugin.settings.showEventsOnCalendar
      ? [...eventsToItems(this.plugin.events.getEvents(), from, to), ...this.plugin.ics.items(from, to)]
      : [];
  }

  /** What books time between two days: events, other calendars' events, and training sessions. */
  protected bookedItems(from: string, to: string): CalendarItem[] {
    return [...this.eventsBetween(from, to), ...this.plugin.trainingItems(from, to)];
  }

  /** The load of one day of the week: its tasks and note steps against the planning window. */
  protected loadOn(iso: string, tasks: Task[], loose: number, items: CalendarItem[]): DayLoad {
    const s = this.plugin.settings;
    return dayLoad({ day: iso, tasks, loose, items, window: planWindow(s.autoScheduleStart, s.autoScheduleEnd) });
  }

  protected dayDropWarning(iso: string, task: Task): string | null {
    const day = weekAgenda(this.plugin.store.getTasks(), todayISO(), 7).find((d) => d.date === iso);
    if (!day) return null;
    const mine = day.tasks.filter((t) => t.path !== task.path);
    const after = this.loadOn(iso, [...mine, task], 0, this.bookedItems(iso, iso));
    return dropWarning(after);
  }

  protected renderToday(root: HTMLElement, tasks: Task[], today: string, notes: ProjectTask[]): void {
    const events = this.todayEvents(today);
    // Today's training from the Fitness plan sits in the timeline with everything else.
    const a = todayAgenda(tasks, [...events, ...this.plugin.trainingItems(today, today)], today);

    const head = root.createDiv({ cls: "brewin-today-head" });
    head.createSpan({ cls: "brewin-today-date", text: prettyDate(today) });
    // "Left" is today's plan; late tasks are counted apart until they are moved back into it.
    head.createSpan({
      cls: "brewin-count",
      text: todayHeadline({
        left: a.openCount - a.overdue.length,
        late: a.overdue.length + a.carried.length,
        done: a.doneCount,
      }),
    });
    const planBtn = () => head.createEl("button", { text: "Plan my day", cls: "brewin-chip-mini", attr: { "data-focus": "plan-day" } }).addEventListener("click", () => this.plugin.planDay());
    const shutBtn = () => head.createEl("button", { text: "Shut down", cls: "brewin-chip-mini", attr: { "data-focus": "shut-down" } }).addEventListener("click", () => this.plugin.shutDown());
    // A phone shows the one the time of day calls for; both are always under ⋯.
    const evening = nowMinutes() >= planWindow(this.plugin.settings.autoScheduleStart, this.plugin.settings.autoScheduleEnd).to;
    if (!Platform.isPhone || !evening) planBtn();
    if (!Platform.isPhone || evening) shutBtn();

    this.renderRoutines(root);

    // ── Does today's intended work fit the time left in it? ──
    // Free time = the trackable day minus what events already occupy. Compared against the
    // estimates on today's open tasks; unestimated ones are reported separately so the
    // figure is never a total that quietly treats unmeasured work as free.
    const s = this.plugin.settings;
    const eventMins = eventMinutesOn(events, today);
    const openToday = [...a.overdue, ...a.anytime, ...a.timed.filter((r) => r.task && !r.done).map((r) => r.task!)];
    const uniqueOpen = [...new Map(openToday.map((x) => [x.path, x])).values()];
    const w = workload(uniqueOpen.map((x) => x.estimate), s.trackedDayHours * 60 - eventMins);

    if (w.withEstimate || w.withoutEstimate) {
      const line = root.createDiv({ cls: "brewin-workload" + (w.over > 0 ? " is-over" : "") });
      line.createSpan({
        text:
          `${formatEstimate(w.estimated) || "0m"} of work` +
          (w.withoutEstimate ? ` (+${w.withoutEstimate} unestimated)` : "") +
          ` · ${formatEstimate(w.free) || "0m"} free`,
      });
      if (w.over > 0 && w.withEstimate) {
        line.createSpan({ cls: "brewin-workload-over", text: `over by ${formatEstimate(w.over)}` });
      }
      line.setAttr(
        "aria-label",
        `${w.withEstimate} estimated task(s) totalling ${formatEstimate(w.estimated)}, against ${formatEstimate(w.free)} not already taken by events`
      );
    }

    if (a.allDayEvents.length) {
      const strip = root.createDiv({ cls: "brewin-allday-strip" });
      a.allDayEvents.forEach((e) => {
        const isTraining = e.path.startsWith("training:");
        const chip = strip.createSpan({ cls: "brewin-allday-chip" + (isTraining ? " is-training" : ""), text: e.title });
        if (e.location) chip.setAttr("title", `📍 ${e.location}`);
        // A rest day from the Fitness plan has no note behind it to open; another calendar's event, its details.
        const external = this.plugin.ics.item(e.path);
        if (external) pressable(chip, { label: `${e.title}, from ${external.category} — see the details` }).addEventListener("click", () => this.plugin.openExternal(external));
        else if (!isTraining) pressable(chip).addEventListener("click", () => this.openNote(e.path));
      });
    }

    // ⭐ The day's top three head the list (Plan my day, or ⋯ → Top 3); they aren't repeated below,
    // except on the clock, which stays a complete timeline.
    const top = tasks.filter((t) => isTop(t, today));
    const topOpen = new Set(top.filter((t) => t.status !== "done").map((t) => t.path));
    if (top.length) {
      this.sectionHeader(root, "Top 3", topOpen.size).querySelector(".brewin-count")?.remove(); // "Top 3 1" reads as a slip
      const band = root.createDiv({ cls: "brewin-top" });
      for (const t of top) this.taskRow(band, t, t.status === "done");
    }
    const notTop = (list: Task[]) => list.filter((t) => !topOpen.has(t.path));
    const late = notTop([...a.overdue, ...a.carried]);
    const anytime = notTop(a.anytime);

    if (late.length) this.renderLate(root, late, today);

    // The day's timed rows, then the evening's (from the end of the planning window on), with what you said is for this evening.
    const eveningFrom = planWindow(this.plugin.settings.autoScheduleStart, this.plugin.settings.autoScheduleEnd).to;
    const split = splitEvening({ timed: a.timed, anytime }, today, eveningFrom);
    if (split.day.length) {
      this.sectionHeader(root, "Timed", split.day.length);
      this.renderTimedRows(root.createDiv(), split.day, today);
    }

    if (split.anytime.length) {
      this.sectionHeader(root, "Anytime", split.anytime.length);
      const body = root.createDiv();
      split.anytime.forEach((t) => this.taskRow(body, t));
    }
    if (split.evening.length || split.eveningTasks.length) {
      this.sectionHeader(root, "This evening", split.evening.length + split.eveningTasks.length);
      const body = root.createDiv();
      this.renderTimedRows(body, split.evening, today);
      split.eveningTasks.forEach((t) => this.taskRow(body, t));
    }

    // Checkbox tasks in other notes planned or due by today — a to-do in a day note, a dated line elsewhere.
    const noteDue = notes.filter((pt) => (pt.scheduled !== null && pt.scheduled <= today) || (pt.due !== null && pt.due <= today));
    if (noteDue.length) this.noteSection(root, "In your notes", noteDue, today);
    this.renderStepsToday(root, today);

    if (!a.overdue.length && !a.timed.length && !a.anytime.length && !a.carried.length && !top.length && !noteDue.length) {
      root.createDiv({
        cls: "brewin-empty",
        text: a.doneCount ? "Everything for today is done." : "Nothing scheduled for today.",
      });
    }

    this.renderDoneToday(root, tasks, today);
  }

  /**
   * Today's timed rows, in clock order: a training session (tap to start or open it), an event (context
   * only, or ▶ for your own), a slot of a task with several daily times, or a task at its time.
   */
  protected renderTimedRows(body: HTMLElement, rows: AgendaRow[], today: string): void {
    const trainingByTitle = new Map(this.plugin.trainingItems(today, today).map((it) => [it.title, it]));
    for (const row of rows) {
      if (row.kind === "training") {
        // A session from the Fitness plan: tap to start it, or to open it once it is going.
        const item = trainingByTitle.get(row.title);
        const line = body.createDiv({ cls: "brewin-agenda-row is-training" + (row.done ? " done" : "") });
        line.createSpan({ cls: "brewin-agenda-time", text: row.time });
        line.createSpan({ cls: "brewin-agenda-title", text: `${row.done ? "✓" : "▲"} ${row.title}` });
        // Named by what it is, then what a press does — not the same words on every row.
        line.setAttr("aria-label", `${row.time} ${row.title} — ${row.done ? "open the session" : "start the session"}`);
        if (item) pressable(line).addEventListener("click", () => void this.plugin.openTraining(item));
        continue;
      }
      // The Planner's own events take ▶ — not another calendar's, and not the Focus notes that recorded
      // sessions before 1.78 (they are time already spent, not something booked).
      const own = row.kind === "event" && !this.plugin.ics.item(row.path) && featureOn(this.plugin.settings, "focus") ? this.plugin.events.getByPath(row.path) : null;
      if (own && own.originalCategory !== (this.plugin.settings.timerCategory.trim() || "Focus")) {
        this.timedEventRow(body, row, today);
        continue;
      }
      if (row.kind === "event") {
        // Context only — an event isn't yours to tick from the task dashboard.
        const line = body.createDiv({ cls: "brewin-agenda-row is-event" });
        line.createSpan({ cls: "brewin-agenda-time", text: row.time });
        line.createSpan({ cls: "brewin-agenda-title", text: row.title });
        if (row.location) line.createSpan({ cls: "brewin-agenda-location", text: `📍 ${row.location}` });
        // Another calendar's event opens its details; the Planner's own, its note.
        const external = this.plugin.ics.item(row.path);
        line.setAttr("aria-label", `${row.time} ${row.title}${row.location ? `, ${row.location}` : ""} — ${external ? `from ${external.category}, see the details` : "open the event's note"}`);
        pressable(line).addEventListener("click", () => (external ? this.plugin.openExternal(external) : this.openNote(row.path)));
        continue;
      }
      if (row.kind === "slot" && row.task) {
        const line = body.createDiv({ cls: "brewin-agenda-row" + (row.done ? " done" : "") });
        line.createSpan({ cls: "brewin-agenda-time", text: row.time });
        const box = line.createEl("input", { type: "checkbox", attr: { "data-focus": `slot:${row.path}:${row.slotTime}` } });
        box.checked = row.done;
        box.setAttr("aria-label", `${row.title} at ${row.time} — ${row.done ? "untick" : "tick"}`);
        box.addEventListener("click", (e) => runAsync(async () => {
          e.preventDefault();
          await this.plugin.act(async () => {
            const res = await this.plugin.store.toggleSlot(row.task!, row.slotTime!, today);
            return res.ok ? `${row.title} at ${row.time} ${row.done ? "unticked" : "ticked"}` : `Can't complete “${row.task!.title}” — ${completionRefusal(res)}.`;
          });
          void this.render();
        }));
        line.createSpan({ cls: "brewin-agenda-title", text: row.title });
        continue;
      }
      if (row.task) this.taskRow(body, row.task);

    }
  }

  /**
   * ✅ Completed: what was finished today, folded away under its heading (the fold is remembered).
   * A one-off unticks to reopen. A repeating task has already moved on to its next date when ticked,
   * so it is shown done, but can't be unticked from here.
   */
  protected renderDoneToday(root: HTMLElement, tasks: Task[], today: string): void {
    const done = weekTaskReview(tasks, today, today, today);
    const n = done.doneOneOff.length + done.doneRecurring.length;
    if (!n) return;
    const s = this.plugin.settings;
    const head = this.sectionHeader(root, "Completed", n);
    head.addClass("brewin-done-head");
    const chevron = head.createSpan({ cls: "brewin-fold-chevron", text: s.todayDoneOpen ? "▾" : "▸" });
    chevron.setAttr("aria-hidden", "true");
    head.prepend(chevron);
    const body = root.createDiv({ cls: "brewin-done-today" });
    this.foldHeading(head, body, s.todayDoneOpen, (open) => {
      s.todayDoneOpen = open;
      chevron.setText(open ? "▾" : "▸");
      void this.plugin.saveSettings();
    });
    for (const t of done.doneOneOff) this.taskRow(body, t, true);
    for (const r of done.doneRecurring) {
      const row = body.createDiv({ cls: "brewin-task-row brewin-done-recurring" });
      const box = row.createEl("input", { type: "checkbox" });
      box.checked = true;
      box.disabled = true;
      box.setAttr("aria-label", "Done today — it is already on its next date");
      const main = row.createDiv({ cls: "brewin-task-main" });
      const title = main.createDiv({ cls: "brewin-task-title" });
      title.createSpan({ cls: "brewin-recur", text: "🔁 " });
      const link = pressable(title.createSpan({ cls: "brewin-task-link", text: r.task.title }));
      link.addEventListener("click", () => this.editTask(r.task));
      const next = r.task.scheduled && r.task.scheduled > today ? ` · next ${relativeDay(r.task.scheduled, today)}` : "";
      main.createDiv({ cls: "brewin-task-meta", text: `done today${next}` });
    }
  }

  /** Week: the next 7 days, one group per day, empty days kept as visible breathing room. */
  protected renderWeek(root: HTMLElement, tasks: Task[], today: string, notes: ProjectTask[]): void {
    const days = weekAgenda(tasks, today, 7);
    // Checkbox tasks in other notes, on their do-date (else their deadline).
    const src = new ProjectTaskSource(this.app, this.plugin.settings);
    const notesOn = (iso: string) => notes.filter((pt) => (pt.scheduled ?? pt.due) === iso);
    const total = days.reduce((n, d) => n + d.tasks.length + notesOn(d.date).length, 0);
    // How much of each day is booked: its events and the tasks that have a length, against the planning window.
    const booked = this.bookedItems(days[0].date, days[days.length - 1].date);
    const loadOf = (day: { date: string; tasks: Task[] }) => loadLabel(this.loadOn(day.date, day.tasks, notesOn(day.date).length, booked));

    // Seven board columns on a phone showed a day and a half; the list reads the whole week.
    if (this.layout() === "board" && !Platform.isPhone) {
      // The board stays up even when empty — its columns ARE the information. Its width is the pane's:
      // seven columns, or fewer to a row as the pane narrows, never a sideways scroll.
      const wrap = root.createDiv({ cls: "brewin-weekboard-wrap" });
      const board = wrap.createDiv({ cls: "brewin-board brewin-weekboard" });
      for (const day of days) {
        const load = loadOf(day);
        const col = board.createDiv({
          cls: "brewin-board-col" + (day.date === today ? " is-today" : "") + (load.full ? " is-full" : ""),
          attr: { "data-drop-date": day.date },
        });
        const head = col.createDiv({ cls: "brewin-board-head" });
        head.createSpan({ text: shortDate(day.date) });
        const dayNotes = notesOn(day.date);
        const n = day.tasks.length + dayNotes.length;
        if (n) head.createSpan({ cls: "brewin-count", text: String(n) });
        const meter = col.createDiv({ cls: "brewin-dayload", attr: { role: "group", "aria-label": `${shortDate(day.date)}: ${load.sentence}` } });
        meter.createSpan({ cls: "brewin-dayload-text", text: load.text });
        if (load.note) meter.createSpan({ cls: "brewin-dayload-note", text: load.note });
        meter.createDiv({ cls: "brewin-dayload-bar", attr: { "aria-hidden": "true" } }).createDiv({ cls: "brewin-dayload-fill" }).style.setProperty("--fill", `${Math.round(load.fill * 100)}%`);
        const body = col.createDiv({ cls: "brewin-board-body" });
        if (!n) body.createDiv({ cls: "brewin-board-empty", text: "—" });
        day.tasks.forEach((t) => this.card(body, t, day.date));
        dayNotes.forEach((pt) => this.projectRow(body, src, pt, today));
      }
      return;
    }

    if (!total) {
      root.createDiv({ cls: "brewin-empty", text: "Nothing scheduled in the next 7 days." });
      return;
    }
    for (const day of days) {
      const label = root.createDiv({ cls: "brewin-date-label" + (day.date === today ? " is-today" : "") });
      label.createSpan({ text: prettyDate(day.date) });
      const dayNotes = notesOn(day.date);
      const n = day.tasks.length + dayNotes.length;
      if (n) label.createSpan({ cls: "brewin-count", text: String(n) });
      const load = loadOf(day);
      if (n || load.full) label.createSpan({ cls: "brewin-dayload-inline" + (load.full ? " is-full" : ""), text: load.text, attr: { "aria-label": load.sentence } });
      if (!n) {
        root.createDiv({ cls: "brewin-day-clear", text: "clear" });
        continue;
      }
      day.tasks.forEach((t) => this.taskRow(root, t));
      dayNotes.forEach((pt) => this.projectRow(root, src, pt, today));
    }
  }

  /** Inbox: captures with no date and no context, to be sorted until empty. */
  protected renderInbox(root: HTMLElement, tasks: Task[]): void {
    const list = inboxTasks(tasks);
    const someday = tasks.filter((t) => t.status === "someday");
    if (!list.length) {
      root.createDiv({ cls: "brewin-empty", text: "Inbox zero — everything has a date, a context or a Someday." });
    } else {
      this.sectionHeader(root, "Needs a context or a day", list.length);
      list.forEach((t) => this.taskRow(root, t));
    }
    if (someday.length) this.renderSomeday(root, someday);
  }

  /** Anytime: sorted (it has a context) but with no day yet, grouped by context. */
  protected renderAnytime(root: HTMLElement, tasks: Task[]): void {
    const list = anytimeTasks(tasks);
    if (!list.length) {
      root.createDiv({ cls: "brewin-empty", text: "Nothing is waiting for a day: everything with a context has one." });
      return;
    }
    for (const g of groupByContext(list, null)) this.section(root, g.context ? `@${g.context}` : "No context", g.tasks);
  }

  /** Logbook: what was finished, by day, newest first; older days a tap away. A task unticks to reopen. */
  protected renderLogbook(root: HTMLElement, tasks: Task[]): void {
    const book = logbook(tasks);
    if (!book.total) {
      root.createDiv({ cls: "brewin-empty", text: "Nothing finished yet." });
      return;
    }
    const shown = book.days.slice(0, this.logbookDays);
    root.createDiv({ cls: "brewin-groupby-note", text: `${book.total} finished${book.days.length ? `, since ${prettyDate(book.days[book.days.length - 1].date)}` : ""}.` });
    for (const day of shown) {
      const label = root.createDiv({ cls: "brewin-date-label" + (day.date === todayISO() ? " is-today" : "") });
      label.createSpan({ text: prettyDate(day.date) });
      label.createSpan({ cls: "brewin-count", text: String(day.tasks.length) });
      day.tasks.forEach((t) => this.taskRow(root, t, true));
    }
    const more = book.days.length - shown.length;
    if (more > 0) {
      const btn = root.createEl("button", { cls: "brewin-chip-mini brewin-logbook-more", text: `Show ${Math.min(LOGBOOK_STEP, more)} more day${Math.min(LOGBOOK_STEP, more) === 1 ? "" : "s"}` });
      btn.addEventListener("click", () => {
        this.logbookDays += LOGBOOK_STEP;
        void this.renderBody();
      });
    } else if (book.undated.length) {
      this.sectionHeader(root, "Finished before days were recorded", book.undated.length);
      book.undated.forEach((t) => this.taskRow(root, t, true));
    }
  }

  /** Attention: a broken promise and a slipped plan are different problems. */
  protected renderAttention(root: HTMLElement, tasks: Task[], today: string, notes: ProjectTask[]): void {
    const g = attentionTasks(tasks, today);
    const notesPast = notes.filter((pt) => (pt.scheduled !== null && (pt.endDate ?? pt.scheduled) < today) || (pt.due !== null && pt.due < today));
    const late = [...g.overdue, ...g.slipped];
    if (!late.length && !g.onhold.length && !notesPast.length) {
      root.createDiv({ cls: "brewin-empty", text: "Nothing late or parked." });
      return;
    }
    if (late.length) this.renderLate(root, late, today);
    if (g.onhold.length) {
      this.sectionHeader(root, "On hold", g.onhold.length);
      g.onhold.forEach((t) => this.taskRow(root, t));
    }
    if (notesPast.length) this.noteSection(root, "In your notes — past their date", notesPast, today);
  }

  /** Checkbox tasks from other notes, earliest first, each saying which note it is in. */
  /**
   * Steps in project notes with a date: those planned or due today, by project; the overdue ones under
   * them, folded, so a project's old deadlines don't bury today's steps.
   */
  protected renderStepsToday(root: HTMLElement, today: string): void {
    const dates = (pt: ProjectTask) => [pt.scheduled, pt.due].filter((d): d is string => !!d);
    const dated = this.stepList.filter((pt) => dates(pt).some((d) => d <= today));
    const isToday = (pt: ProjectTask) => dates(pt).includes(today);
    const now = dated.filter(isToday);
    const late = dated.filter((pt) => !isToday(pt));
    if (!now.length && !late.length) return;
    const src = new ProjectTaskSource(this.app, this.plugin.settings);
    const byProject = (parent: HTMLElement, list: ProjectTask[]) => {
      const groups = new Map<string, ProjectTask[]>();
      for (const pt of list) groups.set(pt.projectName, [...(groups.get(pt.projectName) ?? []), pt]);
      for (const [name, items] of [...groups].sort((a, b) => a[0].localeCompare(b[0]))) {
        parent.createDiv({ cls: "brewin-date-label", text: name });
        items.forEach((pt) => this.projectRow(parent, src, pt, today, false));
      }
    };
    this.sectionHeader(root, "From your projects", now.length);
    if (now.length) byProject(root.createDiv(), now);
    else root.createDiv({ cls: "brewin-empty", text: "No project steps planned for today." });
    if (late.length) {
      const head = this.sectionHeader(root, "Late in projects", late.length);
      head.addClass("brewin-subsection");
      const chevron = head.createSpan({ cls: "brewin-fold-chevron", text: this.lateStepsOpen ? "▾" : "▸", attr: { "aria-hidden": "true" } });
      head.prepend(chevron);
      const body = root.createDiv();
      byProject(body, late);
      this.foldHeading(head, body, this.lateStepsOpen, (open) => {
        this.lateStepsOpen = open;
        chevron.setText(open ? "▾" : "▸");
      });
    }
  }

  protected noteSection(root: HTMLElement, title: string, list: ProjectTask[], today: string): void {
    this.sectionHeader(root, title, list.length);
    const src = new ProjectTaskSource(this.app, this.plugin.settings);
    const day = (pt: ProjectTask) => [pt.scheduled, pt.due].filter((d): d is string => !!d).sort()[0] ?? "";
    const body = root.createDiv();
    [...list].sort((a, b) => day(a).localeCompare(day(b)) || a.text.localeCompare(b.text)).forEach((pt) => this.projectRow(body, src, pt, today));
  }

  /**
   * Group the (already context-filtered) tasks by their OTHER contexts — the one you
   * filtered by is excluded, since every task here shares it. A task carrying several
   * other contexts appears under each of them.
   */
  protected renderByContext(root: HTMLElement, tasks: Task[]): void {
    const active = this.contextFilter;
    const groups = groupByContext(tasks, active);

    if (!groups.length) {
      root.createDiv({ cls: "brewin-empty", text: "Nothing to group." });
      return;
    }
    if (active) {
      root.createDiv({
        cls: "brewin-groupby-note",
        text: `@${active} tasks — those with additional contexts are grouped below.`,
      });
    }
    for (const g of groups) {
      const label = g.context
        ? `@${g.context}`
        : active
          ? `@${active} only` // the "pure" set — no additional contexts
          : "No context";
      this.section(root, label, g.tasks);
    }
  }
}
