// The menu pane: its entries, counts, filters, search and what dropping a task on an entry does.
// One layer of the dashboard view, split out of dashboardView.ts: a chain of abstract classes, each a
// layer on the one before, ending in DashboardView. Members were moved as they were written.

import { Menu, Notice, Platform, setIcon } from "obsidian";
import { todayISO } from "./dates";
import { filterableContexts } from "./contexts";
import { ConfirmModal } from "./confirmModal";
import { QUERY_HELP } from "./search";
import { featureOn } from "./settings";
import { PromptModal } from "./promptModal";
import { isStalled } from "./projects";
import { canHideView, contextKey, DashState, flagKey, attrValueKey, DROP_ONLY, linkedTaskCounts, matchesFilter, MenuSection, moveView, newFilterId, orderedViews, projectKey, resolveDrop, SavedFilter, sectionKey, suggestFilterName, todayProgress, toggleHidden, viewKey } from "./dashMenu";
import { flagCounts, flagText, StatusFlag } from "./statusFlags";
import { attrChip, attrMenuValues, parseAttrInput, TaskAttribute } from "./attributes";
import { DASH_VIEWS, DashView, todayAgenda, undatedHome } from "./views";
import { agoText, lastTimed } from "./tracking";
import { CalendarItem, Task } from "./types";
import { runAsync } from "./runAsync";
import { DashProjects } from "./dashProjects";
import { viewOn, MENU_DRAWER_BELOW, shortDate } from "./dashShared";

/** The menu draws the Planner's own symbols as line icons; the emoji stay in data, settings and links. */
const LINE_ICON: Record<string, string> = {
  "📅": "calendar-check", "🗓": "calendar-days", "📆": "calendar", "📥": "inbox", "🗂": "layers", "⚡": "zap",
  "🎯": "target", "🔴": "alert-circle", "☰": "list", "📓": "book-open", "🎂": "cake", "⏱": "timer", "📦": "package",
  "⏳": "hourglass", "🚩": "flag", "＠": "at-sign", "＋": "plus", "🔖": "bookmark", "☀️": "sun", "⏭": "skip-forward", "💭": "cloud",
};

export abstract class DashMenuPane extends DashProjects {
  // Provided by a layer further down the chain.
  abstract render(): Promise<void>;
  protected abstract birthdaysSoon(today: string): number;
  protected abstract currentTitle(): string;
  protected abstract go(next: Partial<DashState>): void;
  protected abstract newTask(): void;
  protected abstract renderBody(): Promise<void>;
  protected abstract state(): DashState;
  protected abstract todayEvents(today: string): CalendarItem[];

  /** Narrow enough that a menu column would squeeze the list: a phone, or a narrow pane. */
  protected isDrawerMode(): boolean {
    if (Platform.isPhone) return true;
    const w = this.contentEl.clientWidth;
    return w > 0 && w < MENU_DRAWER_BELOW; // 0 = a background tab not laid out yet: assume there's room
  }

  /** Dragging the pane narrower (or wider) than the threshold swaps column and drawer. */
  onResize(): void {
    if (this.isDrawerMode() !== this.drawer) void this.render();
  }

  protected setMenuOpen(open: boolean): void {
    const was = this.menuOpen && this.drawer;
    this.menuOpen = open;
    this.contentEl.toggleClass("is-menu-open", open && this.drawer);
    this.burgerEl?.setAttr("aria-expanded", String(open && this.drawer));
    if (!this.drawer || was === open) return;
    // Into the drawer as it opens; back to ☰ as it shuts, if the keyboard was in it.
    if (open) this.menuEl?.querySelector<HTMLElement>(".brewin-menu-top button")?.focus({ preventScroll: true });
    else if (this.menuEl?.contains(this.contentEl.doc.activeElement)) this.burgerEl?.focus({ preventScroll: true });
  }

  /** ☰ on a phone; fold to icons and back on a wide screen. Also the "Toggle menu" command. */
  async toggleMenu(): Promise<void> {
    if (this.drawer) {
      this.setMenuOpen(!this.menuOpen);
      return;
    }
    this.plugin.settings.menuCollapsed = !this.plugin.settings.menuCollapsed;
    await this.plugin.saveSettings();
    await this.render();
  }

  /** The search box lives in the menu only when the menu is a full-width column. */
  protected searchInMenu(): boolean {
    return !this.drawer && !this.plugin.settings.menuCollapsed;
  }

  /** One of the user's attributes, by key. */
  protected attr(key: string | null | undefined): TaskAttribute | null {
    return (key && this.plugin.settings.attributes.find((a) => a.key === key)) || null;
  }

  /** "Client: Mum" — the attribute filter as words. */
  protected attrFilterLabel(f: { key: string; value: string } | null | undefined): string | null {
    const a = this.attr(f?.key);
    if (!a || !f) return null;
    const entry = attrMenuValues(a, this.plugin.store.getTasks()).find((e) => e.value === f.value);
    return `${a.label}: ${entry?.label ?? (f.value === "yes" ? "Yes" : f.value === "any" ? "has one" : f.value)}`;
  }

  /** One of the user's status flags, by id. */
  protected flag(id: string | null | undefined): StatusFlag | null {
    return (id && this.plugin.settings.statusFlags.find((f) => f.id === id)) || null;
  }

  protected matchedFilter(): SavedFilter | null {
    const state = this.state();
    return this.plugin.settings.savedFilters.find((f) => matchesFilter(f, state)) ?? null;
  }

  protected renderSearch(parent: HTMLElement): void {
    const searchEl = parent.createEl("input", { cls: "brewin-search", type: "search" });
    searchEl.placeholder = this.project ? "Search this project… (? for filters)" : this.view === "birthdays" ? "Search people…" : "Search tasks… (? for filters)";
    searchEl.setAttr("aria-label", this.project ? "Search this project" : this.view === "birthdays" ? "Search people" : "Search tasks — type ? for filters");
    searchEl.value = this.query;
    searchEl.addEventListener("input", () => {
      this.query = searchEl.value;
      void this.renderBody();
    });
  }

  // ── The menu pane ──────────────────────────────────────────────────────────

  protected renderMenu(menu: HTMLElement): void {
    const s = this.plugin.settings;
    const today = todayISO();
    const tasks = this.plugin.store.getTasks();
    const hidden = new Set(s.menuHidden);
    const editing = this.menuEditing;
    const shows = (key: string) => editing || !hidden.has(key);
    menu.toggleClass("is-editing", editing);

    const head = menu.createDiv({ cls: "brewin-menu-head" });
    if (this.drawer) {
      const top = head.createDiv({ cls: "brewin-menu-top" });
      top.createDiv({ cls: "brewin-menu-heading", text: "Planner" });
      const close = top.createEl("button", { cls: "clickable-icon" });
      setIcon(close, "x");
      close.setAttr("aria-label", "Close the menu");
      close.addEventListener("click", () => this.setMenuOpen(false));
    }
    const add = head.createEl("button", { cls: "mod-cta brewin-menu-new" });
    setIcon(add.createSpan({ cls: "brewin-menu-icon" }), "plus");
    add.createSpan({ cls: "brewin-menu-label", text: "New task" });
    this.railLabel(add, "New task");
    add.addEventListener("click", () => this.newTask());
    if (this.searchInMenu()) this.renderSearch(head);

    const scroll = menu.createDiv({ cls: "brewin-menu-scroll" });

    // Places to drop a task that aren't views. Only shown mid-drag, so they cost nothing otherwise.
    const drops = scroll.createDiv({ cls: "brewin-menu-drops" });
    for (const d of DROP_ONLY) this.menuItem(drops, { icon: d.icon, label: d.label, drop: d.key });

    if (shows(sectionKey("progress"))) this.renderProgress(scroll, tasks, today, hidden.has(sectionKey("progress")));

    // ── Views ──
    const views = scroll.createDiv({ cls: "brewin-menu-views" });
    const linked = linkedTaskCounts(tasks);
    for (const id of orderedViews(s.menuOrder)) {
      const key = viewKey(id);
      if (!shows(key) || !viewOn(s, id)) continue;
      const v = DASH_VIEWS.find((x) => x.id === id);
      if (!v) continue;
      const count =
        id === "projects"
          ? this.activeProjects().reduce((n, p) => n + p.inline.length + (linked.get(p.path) ?? 0), 0)
          : id === "birthdays"
            ? this.birthdaysSoon(today)
            : id === "goals"
              ? this.plugin.goals().open.length
              : this.counts[id];
      const item = this.menuItem(views, {
        icon: v.icon,
        label: v.label,
        count,
        alert: id === "attention",
        active: !this.project && this.view === id,
        hidden: hidden.has(key),
        drop: id === "today" || id === "inbox" ? key : undefined,
        onClick: () => this.go({ view: id, project: null }),
      });
      if (editing) this.editControls(item, key, id);
    }

    // ── Projects ── active ones, a 🚩 on any with nothing to do next; then what is waiting, and on what.
    const projBody = featureOn(s, "projects") ? this.menuSection(scroll, "projects", "Projects") : null;
    if (projBody) {
      const listed = this.projects.filter((p) => p.info.status === "active" || p.info.status === "waiting");
      listed.sort((a, b) => Number(a.info.status === "waiting") - Number(b.info.status === "waiting"));
      for (const p of listed) {
        const key = projectKey(p.path);
        if (!shows(key)) continue;
        const waiting = p.info.status === "waiting";
        const stalled = isStalled(p.info, p.inline);
        const item = this.menuItem(projBody, {
          icon: waiting ? "⏳" : stalled ? "🚩" : "⚡",
          label: p.name,
          sub: waiting ? (p.info.waitingOn ? `on ${p.info.waitingOn}` : "waiting") : undefined,
          note: stalled ? "no next action" : undefined,
          count: waiting ? null : p.inline.length + (linked.get(p.path) ?? 0),
          active: this.project === p.path,
          hidden: hidden.has(key),
          drop: key,
          onClick: () => this.go({ project: p.path }),
        });
        item.addEventListener("contextmenu", (e) => {
          e.preventDefault();
          const m = new Menu();
          m.addItem((i) => i.setTitle("Open project note").setIcon("file-text").onClick(() => this.openNote(p.path)));
          m.showAtMouseEvent(e);
        });
        if (editing) this.editControls(item, key);
      }
      if (!listed.length) projBody.createDiv({ cls: "brewin-menu-empty", text: "No active projects." });
      const add = projBody.createEl("button", { cls: "brewin-menu-add", text: "＋ New project" });
      add.addEventListener("click", () => this.newProject());
    }

    // ── Contexts ── (they replace the old dropdown: tap to narrow the list, tap again to undo)
    const ctxBody = this.menuSection(scroll, "contexts", "Contexts");
    if (ctxBody) {
      const contexts = filterableContexts(tasks);
      for (const c of contexts) {
        const key = contextKey(c.value);
        if (!shows(key)) continue;
        const on = !!this.contextFilter && this.contextFilter.toLowerCase() === c.value.toLowerCase();
        const item = this.menuItem(ctxBody, {
          icon: "＠",
          label: c.value,
          count: c.count,
          active: on,
          hidden: hidden.has(key),
          drop: `context:${c.value}`,
          onClick: () => this.go({ context: on ? null : c.value }),
        });
        if (editing) this.editControls(item, key);
      }
      if (!contexts.length) ctxBody.createDiv({ cls: "brewin-menu-empty", text: "No contexts on open tasks." });
    }

    // ── Statuses ── the user's own flags: tap to show only those tasks, drop a task to flag it.
    const flagBody = this.menuSection(scroll, "statuses", "Statuses");
    if (flagBody) {
      const flags = s.statusFlags;
      const counts = flagCounts(tasks, flags);
      for (const f of flags) {
        const key = flagKey(f.id);
        if (!shows(key)) continue;
        const on = this.flagFilter === f.id;
        const item = this.menuItem(flagBody, {
          icon: f.icon,
          label: f.label,
          count: counts.get(f.id) ?? null,
          active: on,
          hidden: hidden.has(key),
          drop: key,
          // Most flags stand for statuses that Today and Week leave out, so the filter shows All.
          onClick: () => this.go(on ? { flag: null } : { view: "all", project: null, flag: f.id }),
        });
        if (editing) this.editControls(item, key);
      }
      if (!flags.length && !editing) {
        const add = this.menuItem(flagBody, { icon: "＋", label: "Add your own…", onClick: () => this.plugin.openSettings() });
        add.addClass("is-quiet");
      }
    }

    // ── The user's own attributes ── a section each: its values on open tasks; tap to show only those,
    // drop a task on one to give it that value. Numbers and dates list just "Has one".
    for (const a of s.attributes) {
      const body = this.menuSection(scroll, `attr:${a.key}`, `${a.icon} ${a.label}`);
      if (!body) continue;
      const values = attrMenuValues(a, tasks);
      for (const v of values) {
        const key = attrValueKey(a.key, v.value);
        if (!shows(key)) continue;
        const on = this.attrFilter?.key === a.key && this.attrFilter.value === v.value;
        const item = this.menuItem(body, {
          icon: a.icon,
          label: v.label,
          count: v.count,
          active: on,
          hidden: hidden.has(key),
          drop: v.value === "any" ? undefined : key,
          onClick: () => this.go(on ? { attr: null } : { view: "all", project: null, attr: { key: a.key, value: v.value } }),
        });
        if (editing) this.editControls(item, key);
      }
      if (!values.length) body.createDiv({ cls: "brewin-menu-empty", text: `No open task has ${a.label.toLowerCase()} yet.` });
    }

    // ── Saved filters ──
    const filterBody = this.menuSection(scroll, "filters", "Saved filters");
    if (filterBody) {
      const state = this.state();
      for (const f of s.savedFilters) {
        const item = this.menuItem(filterBody, {
          icon: "🔖",
          label: f.name,
          active: matchesFilter(f, state),
          onClick: () => this.go({ view: f.view, project: f.project, context: f.context, flag: f.flag ?? null, attr: f.attr ?? null, query: f.query, groupBy: f.groupBy }),
        });
        if (editing) this.filterControls(item, f);
      }
      if (!editing) {
        const save = this.menuItem(filterBody, { icon: "＋", label: "Save this view…", onClick: () => this.saveCurrentFilter() });
        save.addClass("is-quiet");
      }
    }

    // ── Elsewhere in the Planner ──
    const linkBody = this.menuSection(scroll, "links", "Go to");
    if (linkBody) {
      this.menuItem(linkBody, {
        icon: "📆",
        label: "Calendar in its own tab",
        onClick: () => {
          this.setMenuOpen(false);
          void this.plugin.activateCalendar();
        },
      });
      this.menuItem(linkBody, {
        icon: "⏱",
        label: "Time report",
        onClick: () => {
          this.setMenuOpen(false);
          void this.plugin.activateTime();
        },
      });
    }

    const foot = menu.createDiv({ cls: "brewin-menu-foot" });
    const edit = foot.createEl("button", { cls: "brewin-menu-edit-btn" + (editing ? " mod-cta" : ""), text: editing ? "Done" : "✎ Edit menu" });
    edit.addEventListener("click", () => {
      this.menuEditing = !editing;
      this.redrawMenu();
    });
    if (editing) {
      foot.createEl("button", { cls: "brewin-menu-edit-btn", text: "Reset" }).addEventListener("click", () => runAsync(async () => {
        s.menuOrder = [];
        s.menuHidden = [];
        s.menuFolded = [];
        await this.plugin.saveSettings();
        this.redrawMenu();
      }));
    }
    if (!this.drawer) {
      const rail = s.menuCollapsed;
      const fold = foot.createEl("button", { cls: "clickable-icon brewin-menu-fold" });
      setIcon(fold, rail ? "chevrons-right" : "chevrons-left");
      fold.setAttr("aria-label", rail ? "Expand the menu" : "Fold the menu to icons");
      fold.addEventListener("click", () => void this.toggleMenu());
    }
  }

  /** Rebuild only the menu — for folding sections and editing it, where the list hasn't changed. */
  protected redrawMenu(): void {
    const menu = this.menuEl;
    if (!menu) return;
    const scroll = menu.querySelector(".brewin-menu-scroll")?.scrollTop ?? 0;
    menu.empty();
    this.renderMenu(menu);
    const scroller = menu.querySelector(".brewin-menu-scroll");
    if (scroller) scroller.scrollTop = scroll;
  }

  /** Folded to icons, an entry's name is its tooltip; at full width the name is right there. */
  protected railLabel(el: HTMLElement, label: string): void {
    if (!this.drawer && this.plugin.settings.menuCollapsed) el.setAttr("aria-label", label);
    else el.setAttr("title", label); // long project names are cut short at full width
  }

  protected menuItem(
    parent: HTMLElement,
    o: {
      icon: string;
      label: string;
      /** A second, quieter line under the label. */
      sub?: string;
      /** Said in the tooltip only. */
      note?: string;
      count?: number | null;
      alert?: boolean;
      active?: boolean;
      hidden?: boolean;
      drop?: string;
      onClick?: () => void;
    }
  ): HTMLElement {
    const el = parent.createDiv({ cls: "brewin-menu-item", attr: { "data-focus": `menu:${o.drop ?? o.label}` } });
    el.toggleClass("is-active", !!o.active);
    el.toggleClass("is-hidden", !!o.hidden);
    el.setAttr("role", "button");
    el.tabIndex = 0;
    if (o.active) el.setAttr("aria-current", "page");
    const glyph = el.createSpan({ cls: "brewin-menu-icon" });
    const line = LINE_ICON[o.icon];
    if (line) setIcon(glyph, line);
    else glyph.setText(o.icon); // one you picked yourself
    if (o.sub) {
      const text = el.createDiv({ cls: "brewin-menu-text" });
      text.createSpan({ cls: "brewin-menu-label", text: o.label });
      text.createSpan({ cls: "brewin-menu-sub", text: o.sub });
    } else el.createSpan({ cls: "brewin-menu-label", text: o.label });
    if (o.count) el.createSpan({ cls: "brewin-menu-count" + (o.alert ? " is-alert" : ""), text: String(o.count) });
    this.railLabel(el, [o.label, o.sub, o.note, o.count ? String(o.count) : ""].filter(Boolean).join(" · "));
    if (o.drop) el.setAttr("data-drop-menu", o.drop);
    const run = o.onClick;
    if (run && !this.menuEditing) {
      el.addEventListener("click", run);
      el.addEventListener("keydown", (e: KeyboardEvent) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        run();
      });
    }
    return el;
  }

  /**
   * A foldable group in the menu. Returns where its entries go, or null when it is folded (or
   * hidden, outside edit mode). Folding is remembered in settings, so it holds across devices.
   */
  protected menuSection(parent: HTMLElement, id: MenuSection, label: string): HTMLElement | null {
    const s = this.plugin.settings;
    const key = sectionKey(id);
    const hidden = s.menuHidden.includes(key);
    if (hidden && !this.menuEditing) return null;
    const section = parent.createDiv({ cls: "brewin-menu-section" + (hidden ? " is-hidden" : "") });
    const folded = s.menuFolded.includes(id);
    const head = section.createDiv({ cls: "brewin-menu-section-head", attr: { "data-focus": `section:${id}` } });
    head.setAttr("role", "button");
    head.setAttr("aria-expanded", String(!folded));
    head.tabIndex = 0;
    head.createSpan({ cls: "brewin-menu-chevron", text: folded ? "▸" : "▾" });
    head.createSpan({ cls: "brewin-menu-section-label", text: label });
    const fold = async () => {
      s.menuFolded = folded ? s.menuFolded.filter((f) => f !== id) : [...s.menuFolded, id];
      await this.plugin.saveSettings();
      this.redrawMenu();
    };
    head.addEventListener("click", () => void fold());
    head.addEventListener("keydown", (e: KeyboardEvent) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      void fold();
    });
    if (this.menuEditing) this.hideButton(head, key, true);
    return folded ? null : section.createDiv({ cls: "brewin-menu-section-body" });
  }

  /** Today's progress, and what Brewin Habits and Brewin Fitness say is behind. */
  protected renderProgress(parent: HTMLElement, tasks: Task[], today: string, hidden: boolean): void {
    const p = todayProgress(tasks, today);
    const box = parent.createDiv({ cls: "brewin-menu-progress" + (hidden ? " is-hidden" : "") });
    const line = box.createDiv({ cls: "brewin-menu-progress-line" });
    line.createSpan({ cls: "brewin-menu-progress-label", text: "Today" });
    // A day with no tasks but nine things on the clock is not "nothing planned".
    const timed = p.total ? 0 : todayAgenda([], [...this.todayEvents(today), ...this.plugin.trainingItems(today, today)], today).timed.length;
    const none = timed ? `no tasks · ${timed} event${timed === 1 ? "" : "s"}` : "nothing planned";
    line.createSpan({ cls: "brewin-menu-progress-figure", text: p.total ? `${p.done} of ${p.total} done` : none });
    line.createSpan({ cls: "brewin-menu-progress-short", text: `${p.done}/${p.total}` });
    if (this.menuEditing) this.hideButton(line, sectionKey("progress"), true);
    const bar = box.createDiv({ cls: "brewin-menu-progress-bar" });
    bar.createDiv({ cls: "brewin-menu-progress-fill" }).style.width = `${p.total ? Math.round((100 * p.done) / p.total) : 0}%`;
    this.railLabel(box, p.total ? `Today: ${p.done} of ${p.total} done` : `Today: ${none}`);
    this.renderContinue(box);

    const habits = this.plugin.backlog.readHabitsBacklog().habitsBehind;
    const missed = this.plugin.backlog.readFitnessBacklog().missedSessionsCount;
    if (!habits && !missed) return;
    const backlog = box.createDiv({ cls: "brewin-menu-backlog" });
    if (habits) {
      const chip = backlog.createEl("button", { cls: "brewin-chip-mini", text: `🔥 ${habits} habit${habits === 1 ? "" : "s"} behind` });
      chip.addEventListener("click", () => void this.plugin.openSibling("brewin-habits"));
    }
    if (missed) {
      const chip = backlog.createEl("button", { cls: "brewin-chip-mini", text: `🏋 ${missed} session${missed === 1 ? "" : "s"} missed` });
      chip.addEventListener("click", () => void this.plugin.openSibling("brewin-fitness"));
    }
  }

  /** ▶ the last thing timed, while the clock is stopped: one tap to carry on with it. */
  protected renderContinue(box: HTMLElement): void {
    if (!featureOn(this.plugin.settings, "focus")) return;
    const now = Date.now();
    const last = lastTimed(this.plugin.trackables(), now, (it) => it.kind !== "task" || this.plugin.store.getByPath(it.path)?.status !== "done");
    if (!last) return;
    const ago = agoText(now, last.endedAt);
    const btn = box.createEl("button", { cls: "brewin-chip-mini brewin-menu-continue", attr: { "data-focus": "continue", "aria-label": `Continue timing “${last.title}”, last timed ${ago}` } });
    btn.createSpan({ cls: "brewin-menu-continue-play", text: "▶" });
    btn.createSpan({ cls: "brewin-menu-continue-title", text: last.title });
    btn.createSpan({ cls: "brewin-menu-continue-ago", text: ago });
    btn.addEventListener("click", () => runAsync(async () => {
      this.setMenuOpen(false);
      await this.plugin.focus(last.path);
      void this.render();
    }));
  }

  /** Edit mode: ↑ ↓ for views, and a show/hide eye for everything. */
  protected editControls(item: HTMLElement, key: string, view?: DashView): void {
    const s = this.plugin.settings;
    const ctl = item.createDiv({ cls: "brewin-menu-edit" });
    if (view) {
      ([
        [-1, "arrow-up", "Move up"],
        [1, "arrow-down", "Move down"],
      ] as const).forEach(([delta, icon, tip]) => {
        const b = ctl.createEl("button", { cls: "clickable-icon" });
        setIcon(b, icon);
        b.setAttr("aria-label", tip);
        b.addEventListener("click", (e) => runAsync(async () => {
          e.stopPropagation();
          s.menuOrder = moveView(s.menuOrder, view, delta);
          await this.plugin.saveSettings();
          this.redrawMenu();
        }));
      });
    }
    this.hideButton(ctl, key, false, view);
  }

  protected hideButton(parent: HTMLElement, key: string, inHeader: boolean, view?: DashView): void {
    const s = this.plugin.settings;
    const hidden = s.menuHidden.includes(key);
    const b = parent.createEl("button", { cls: "clickable-icon brewin-menu-eye" + (inHeader ? " is-in-header" : "") });
    setIcon(b, hidden ? "eye-off" : "eye");
    b.setAttr("aria-label", hidden ? "Show in the menu" : "Hide from the menu");
    b.addEventListener("click", (e) => runAsync(async () => {
      e.stopPropagation();
      if (view && !canHideView(s.menuHidden, view)) {
        new Notice("Keep at least one view in the menu.");
        return;
      }
      s.menuHidden = toggleHidden(s.menuHidden, key);
      await this.plugin.saveSettings();
      this.redrawMenu();
    }));
  }

  /** Edit mode for a saved filter: rename it, point it at what's showing now, or delete it. */
  protected filterControls(item: HTMLElement, f: SavedFilter): void {
    const s = this.plugin.settings;
    const ctl = item.createDiv({ cls: "brewin-menu-edit" });
    const btn = (icon: string, tip: string, fn: () => void) => {
      const b = ctl.createEl("button", { cls: "clickable-icon" });
      setIcon(b, icon);
      b.setAttr("aria-label", tip);
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        fn();
      });
    };
    const replace = async (next: SavedFilter | null) => {
      s.savedFilters = next ? s.savedFilters.map((x) => (x.id === f.id ? next : x)) : s.savedFilters.filter((x) => x.id !== f.id);
      await this.plugin.saveSettings();
      this.redrawMenu();
    };
    btn("pencil", "Rename", () =>
      new PromptModal(this.app, {
        title: "Rename filter",
        initial: f.name,
        cta: "Rename",
        onSubmit: (name) => {
          if (name.trim()) void replace({ ...f, name: name.trim() });
        },
      }).open()
    );
    btn("refresh-cw", "Update to what's showing now", () => void replace({ ...f, ...this.state(), query: this.query.trim() }));
    btn("trash", "Delete", () =>
      new ConfirmModal(this.app, {
        title: `Delete “${f.name}”`,
        danger: true,
        body: "Only the saved filter goes — no tasks are touched.",
        cta: "Delete",
        onConfirm: () => void replace(null),
      }).open()
    );
  }

  protected saveCurrentFilter(): void {
    const state = this.state();
    const projectName = this.project ? this.projects.find((p) => p.path === this.project)?.name ?? null : null;
    new PromptModal(this.app, {
      title: "Save this view",
      body: "Keeps the view, project, context and search together under one name in the menu.",
      initial: suggestFilterName(state, projectName, this.flag(state.flag)?.label ?? null, this.attrFilterLabel(state.attr)),
      cta: "Save",
      onSubmit: (name) => runAsync(async () => {
        const s = this.plugin.settings;
        if (!name.trim()) return;
        s.savedFilters = [...s.savedFilters, { ...state, query: state.query.trim(), id: newFilterId(s.savedFilters, Date.now()), name: name.trim() }];
        await this.plugin.saveSettings();
        this.redrawMenu();
        // The title becomes the filter's name now that the state has one.
        this.contentEl.querySelector(".brewin-dash-title")?.setText(this.currentTitle());
      }),
    }).open();
  }

  /** A task dropped on a menu entry: do what the entry means, or say why not. */
  protected async applyMenuDrop(key: string, task: Task): Promise<void> {
    const fresh = this.plugin.store.getByPath(task.path) ?? task;
    const today = todayISO();
    const action = resolveDrop(key, fresh, today, this.plugin.settings.firstDayOfWeek, this.plugin.settings.statusFlags, this.plugin.settings.attributes);
    if (!action) return;
    const store = this.plugin.store;
    const t = `“${fresh.title}”`;
    if (action.kind === "refuse") return void new Notice(`${t} ${action.reason}.`);
    await this.plugin.act(async () => {
      switch (action.kind) {
        case "schedule":
          await store.moveToDay(fresh, action.iso);
          return `${t} → ${action.iso === today ? "today" : shortDate(action.iso)}`;
        case "inbox":
          await store.backToInbox(fresh);
          return `${t} is back in ${undatedHome(fresh) === "anytime" ? "Anytime" : "the inbox"}${fresh.due ? " — it keeps its due date" : ""}`;
        case "someday":
          await store.setStatus(fresh, "someday");
          return `${t} moved to Someday`;
        case "context":
          await store.bulkAddContext([fresh], action.value);
          return `Added @${action.value} to ${t}`;
        case "project":
          await store.setProject(fresh, action.path);
          return `${t} is now in ${this.projects.find((p) => p.path === action.path)?.name ?? "the project"}`;
        case "attr": {
          const a = action.attr;
          const value = a.kind === "bool" ? true : parseAttrInput(a, this.attrValueAsWritten(a, action.value));
          await store.setAttrs(fresh.path, { [a.key]: value });
          return `${t}: ${a.label} → ${a.kind === "bool" ? "yes" : attrChip(a, value ?? "")?.replace(/^\S+\s/, "") ?? action.value}`;
        }
        case "flag": {
          const refused = await store.setFlag(fresh, action.flag);
          return refused ? `${t} ${refused}.` : `${t} is now ${flagText(action.flag)}`;
        }
      }
    });
    void this.render();
  }

  /** What the search box understands, for "?". */
  protected renderSearchHelp(root: HTMLElement): void {
    const box = root.createDiv({ cls: "brewin-search-help" });
    box.createEl("h4", { text: "The search box understands" });
    const list = box.createEl("dl");
    for (const [what, means] of QUERY_HELP) {
      list.createEl("dt").createEl("code", { text: what });
      list.createEl("dd", { text: means });
    }
    box.createEl("p", { cls: "setting-item-description", text: "Mix them with words: @home due:week bins. A saved filter keeps them too." });
  }
}
