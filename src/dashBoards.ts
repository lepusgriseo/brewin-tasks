// Boards: a view as columns of cards (tasks and projects) and what dropping a card does.
// One layer of the dashboard view, split out of dashboardView.ts: a chain of abstract classes, each a
// layer on the one before, ending in DashboardView. Members were moved as they were written.

import { Notice } from "obsidian";
import { ProjectTask, ProjectTaskSource } from "./projectTasks";
import { slotProgress } from "./slots";
import { attachLongPressDrag, hapticTick } from "./dragHandle";
import { pressable } from "./a11y";
import { completionRefusal } from "./status";
import { deadline, deadlineLabel, isStalled, nextSteps, plainText, PROJECT_STATUSES, ProjectStatus, STATUS_GLYPH, STATUS_LABEL } from "./projects";
import type { ProjectInfo } from "./projects";
import { ensureRoom } from "./capGuard";
import { DashState } from "./dashMenu";
import { formatEstimate } from "./estimate";
import { BUILTIN_STATUSES, flagText } from "./statusFlags";
import { attrChip, parseAttrInput } from "./attributes";
import { boardColumns, boardDrop, BoardField, boardFields } from "./board";
import { anytimeTasks, attentionTasks, inboxTasks, spanLabel, todayAgenda, weekAgenda, weekTaskReview } from "./views";
import { Task } from "./types";
import { runAsync } from "./runAsync";
import { DashRows } from "./dashRows";
import { BOARD_DEFAULT, MenuProject, PRIORITY_ICON, shortDate } from "./dashShared";

export abstract class DashBoards extends DashRows {
  // Provided by a layer further down the chain.
  abstract render(): Promise<void>;
  protected abstract activeProjects(): MenuProject[];
  protected abstract changeStatus(p: MenuProject, status: ProjectStatus): void;
  protected abstract doneProjects(): ProjectInfo[];
  protected abstract go(next: Partial<DashState>): void;
  protected abstract progressLine(parent: HTMLElement, info: ProjectInfo, today: string): void;
  protected abstract projectChips(parent: HTMLElement, info: ProjectInfo, onlyOnRow: boolean): void;
  protected abstract renderBody(): Promise<void>;

  /** This view as a list or a board. */
  protected layout(): "list" | "board" | "timeline" | "overview" {
    const l = BOARD_DEFAULT[this.view] ? this.plugin.settings.layouts[this.view] ?? "list" : "list";
    // A timeline and an overview are the Projects view's alone.
    if (l === "gantt") return "list"; // a single project's page reads it for itself
    return (l === "timeline" || l === "overview") && this.view !== "projects" ? "list" : l;
  }

  protected isBoard(): boolean {
    return !this.project && this.layout() === "board";
  }

  /** What this view's board columns are: the user's pick while it is still offered, else the view's own. */
  protected boardField(): BoardField {
    const picked = this.plugin.settings.boardBy[this.view];
    const offered = boardFields(this.plugin.settings.attributes, this.view === "week").map((f) => f.field as string);
    return (picked && offered.includes(picked) ? picked : BOARD_DEFAULT[this.view] ?? "status") as BoardField;
  }

  /** The tasks a view shows, for its board — the same ones its list does. */
  protected boardTasks(tasks: Task[], today: string): Task[] {
    const unique = (list: Task[]) => [...new Map(list.map((t) => [t.path, t])).values()];
    switch (this.view) {
      case "today": {
        const a = todayAgenda(tasks, [], today);
        const open = [...a.overdue, ...a.carried, ...a.timed.flatMap((r) => (r.task && !r.done ? [r.task] : [])), ...a.anytime];
        // On a status board, what was finished today fills Done.
        const done = this.boardField() === "status" ? weekTaskReview(tasks, today, today, today).doneOneOff : [];
        return unique([...open, ...done]);
      }
      case "week":
        return unique(weekAgenda(tasks, today, 7).flatMap((d) => d.tasks));
      case "inbox":
        return unique([...inboxTasks(tasks), ...tasks.filter((t) => t.status === "someday")]);
      case "anytime":
        return anytimeTasks(tasks);
      case "attention": {
        const g = attentionTasks(tasks, today);
        return unique([...g.overdue, ...g.slipped, ...g.onhold]);
      }
      default:
        return tasks.filter((t) => t.status !== "done");
    }
  }

  /** A view as a board: a column per value of the chosen field; drag a card across to change it. */
  protected renderBoard(root: HTMLElement, field: BoardField, tasks: Task[], today: string): void {
    const ctx = {
      flags: this.plugin.settings.statusFlags,
      attributes: this.plugin.settings.attributes,
      projects: this.activeProjects().map((p) => ({ path: p.path, name: p.name })),
      today,
    };
    const cols = boardColumns(field, tasks, ctx);
    // The matrix is a square (urgent across, important down) that gives way to one column when narrow.
    const host = field === "matrix" ? root.createDiv({ cls: "brewin-matrix-wrap" }) : root;
    const board = host.createDiv({ cls: "brewin-board brewin-kanban" + (field === "matrix" ? " brewin-matrix" : "") });
    for (const c of cols) {
      const col = board.createDiv({ cls: "brewin-board-col", attr: { "data-drop-col": `${field}|${c.key}` } });
      const head = col.createDiv({ cls: "brewin-board-head" });
      head.createSpan({ text: `${c.icon} ${c.label}` });
      if (c.tasks.length) head.createSpan({ cls: "brewin-count", text: String(c.tasks.length) });
      if (c.hint) head.createSpan({ cls: "brewin-board-hint", text: c.hint });
      const body = col.createDiv({ cls: "brewin-board-body" });
      if (!c.tasks.length) body.createDiv({ cls: "brewin-board-empty", text: "—" });
      for (const t of c.tasks) this.card(body, t, t.scheduled && t.scheduled > today ? t.scheduled : today);
    }
    if (!tasks.length) root.createDiv({ cls: "brewin-board-note", text: "Nothing here yet — drop a card on a column to change it." });
  }

  /** A card dropped on a board column: change the field the columns are, or say why not. */
  protected async applyBoardDrop(target: string, from: string | null, task: Task): Promise<void> {
    const [field, toKey] = target.split("|") as [BoardField, string];
    const fromKey = from?.split("|")[1] ?? null;
    const fresh = this.plugin.store.getByPath(task.path) ?? task;
    const ctx = {
      flags: this.plugin.settings.statusFlags,
      attributes: this.plugin.settings.attributes,
      projects: this.activeProjects().map((p) => ({ path: p.path, name: p.name })),
    };
    const action = boardDrop(field, fresh, fromKey, toKey, ctx);
    const store = this.plugin.store;
    const t = `“${fresh.title}”`;
    if (action.kind === "none") return;
    if (action.kind === "refuse") return void new Notice(`${t} ${action.reason}.`);
    await this.plugin.act(async () => {
      switch (action.kind) {
        case "status": {
          if (action.status === "done") {
            const res = await store.complete(fresh);
            return res.ok ? `✓ ${t}` : `${t} can't be done yet — ${completionRefusal(res)}.`;
          }
          // Out of Done, its completed date goes in the same write. (Reading the task back between two
          // writes gave the old one, completed date and all, which the second write then kept.)
          if (fresh.status === "done" && action.status === "todo") await store.reopen(fresh);
          else await store.setStatus({ ...fresh, completed: null }, action.status);
          return `${t} → ${BUILTIN_STATUSES.find((s) => s.id === action.status)?.label ?? action.status}`;
        }
        case "flag": {
          const refused = await store.setFlag(fresh, action.flag);
          return refused ? `${t} ${refused}.` : `${t} → ${flagText(action.flag)}`;
        }
        case "priority":
          await store.setPriority(fresh, action.priority);
          return `${t} → ${action.priority} priority`;
        case "contexts":
          await store.updateFields(fresh, { contexts: action.contexts });
          return `${t} → ${action.contexts.length ? action.contexts.map((c) => `@${c}`).join(" ") : "no context"}`;
        case "project":
          await store.setProject(fresh, action.path);
          return `${t} → ${action.path ? this.projects.find((p) => p.path === action.path)?.name ?? "the project" : "no project"}`;
        case "attr": {
          const a = action.attr;
          const value = action.value === null ? null : a.kind === "bool" ? true : parseAttrInput(a, this.attrValueAsWritten(a, action.value));
          await store.setAttrs(fresh.path, { [a.key]: value });
          return `${t}: ${a.label} → ${value === null ? "none" : a.kind === "bool" ? "yes" : attrChip(a, value ?? "")?.replace(/^\S+\s/, "") ?? action.value}`;
        }
      }
    });
    void this.render();
  }

  // ── Board cards ────────────────────────────────────────────────────────────

  /** A draggable task card. Dropping it on another day column reschedules it. */
  protected card(parent: HTMLElement, task: Task, dayISO: string): void {
    const el = parent.createDiv({ cls: "brewin-card" + (task.status === "hold" ? " is-hold" : "") });

    const top = el.createDiv({ cls: "brewin-card-top" });
    const cb = top.createEl("input", { type: "checkbox", attr: { "data-focus": `check:${task.path}` } });
    cb.checked = task.status === "done";
    cb.setAttr("aria-label", task.status === "done" ? `Reopen “${task.title}”` : `Complete “${task.title}”`);
    cb.addEventListener("click", (e) => runAsync(async () => {
      e.preventDefault();
      e.stopPropagation();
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
    const pri = PRIORITY_ICON[task.priority];
    // The title is the card's control for a keyboard: Enter clicks it, and the card's click opens the task.
    const cardTitle = top.createSpan({ cls: "brewin-card-title", text: `${pri ? pri + " " : ""}${task.recurrence ? "🔁 " : ""}${task.title}` });
    pressable(cardTitle, { label: `Edit “${task.title}”` }).setAttr("data-focus", `title:${task.path}`);

    const meta = el.createDiv({ cls: "brewin-card-meta" });
    const span = spanLabel(task, dayISO);
    if (span) meta.createSpan({ cls: "brewin-card-span", text: span });
    if (task.times?.length) {
      const p = slotProgress(task.times, task.completeSlots ?? {}, dayISO);
      meta.createSpan({ cls: "brewin-slot-chip", text: `${p.done}/${p.total}` });
    }
    if (task.startTime) meta.createSpan({ text: task.startTime });
    if (task.due) meta.createSpan({ cls: "brewin-meta-due", text: `🚩 ${task.due}` });
    if (task.estimate) meta.createSpan({ cls: "brewin-meta-est", text: `⏱ ${formatEstimate(task.estimate)}` });
    if (task.flag) meta.createSpan({ cls: "brewin-meta-flag", text: task.flag.icon, attr: { "aria-label": task.flag.label } });
    task.contexts.forEach((c) => meta.createSpan({ cls: "brewin-meta-ctx", text: `@${c}` }));

    el.addEventListener("click", () => {
      if (Date.now() < this.suppressClickUntil) {
        this.suppressClickUntil = 0;
        return;
      }
      this.editTask(task);
    });
    this.makeDraggable(el, task, true);
  }

  /** A project checkbox as a card. Read-only position — the column IS its project note. */
  protected projectCard(parent: HTMLElement, src: ProjectTaskSource, pt: ProjectTask, today: string): void {
    void today;
    const el = parent.createDiv({ cls: "brewin-card" });
    const top = el.createDiv({ cls: "brewin-card-top" });
    const cb = top.createEl("input", { type: "checkbox" });
    cb.setAttr("aria-label", `Tick “${plainText(pt.text) || "untitled step"}” in the project note`);
    cb.addEventListener("click", (e) => runAsync(async () => {
      e.preventDefault();
      e.stopPropagation(); // the card's own click opens the step — not wanted on a tick
      await this.tickStep(src, pt);
    }));
    const ptTitle = top.createSpan({ cls: "brewin-card-title", text: plainText(pt.text) || "(untitled task)" });
    pressable(ptTitle, { label: `Edit the step “${plainText(pt.text) || "untitled step"}”` });

    const meta = el.createDiv({ cls: "brewin-card-meta" });
    if (pt.scheduled) meta.createSpan({ text: `📅 ${pt.scheduled}` });
    if (pt.due) meta.createSpan({ cls: "brewin-meta-due", text: `🚩 ${pt.due}` });
    el.addEventListener("click", () => this.plugin.openStep(pt, () => runAsync(async () => this.render())));
  }

  // ── 1.74: the board of projects ───────────────────────────────────────────────

  /** What the projects board's columns are: status (the default), area, or one of the user's project attributes. */
  protected projectBoardBy(): string {
    const v = this.plugin.settings.boardBy.projects ?? "status";
    if (v === "status" || v === "area") return v;
    if (v.startsWith("attr:") && this.plugin.settings.projectAttributes.some((a) => `attr:${a.key}` === v)) return v;
    return "status";
  }

  /**
   * The Projects board: a card per project, in columns by status, area or attribute. A card shows
   * where the project stands; tapping it opens the project; holding and dragging it to another column
   * changes its status, area or attribute. The cap, the waiting question and the done check all apply.
   * Someday (and, by status, Done) start folded: there are many of them and they aren't the work.
   */
  protected renderProjectBoard(root: HTMLElement, today: string): void {
    const s = this.plugin.settings;
    const by = this.projectBoardBy();
    const live = this.projects;
    const done: MenuProject[] = this.doneProjects().map((info) => ({ path: info.path, name: info.name, info, inline: [] }));
    const isSomeday = (p: MenuProject) => p.info.status === "someday" || p.info.status === null;
    const showSomeday = this.folded.has("pboard-someday");
    type Col = { key: string; label: string; list: MenuProject[]; foldKey?: string; hint?: string };
    const cols: Col[] = [];

    if (by === "status") {
      const cap = s.projectCap;
      const active = live.filter((p) => p.info.status === "active");
      cols.push({ key: "active", label: `${STATUS_GLYPH.active} Active${cap ? ` · ${active.length}/${cap}` : ""}`, list: active });
      cols.push({ key: "waiting", label: `${STATUS_GLYPH.waiting} Waiting`, list: live.filter((p) => p.info.status === "waiting") });
      cols.push({ key: "parked", label: `${STATUS_GLYPH.parked} Parked`, list: live.filter((p) => p.info.status === "parked") });
      cols.push({ key: "someday", label: `${STATUS_GLYPH.someday} Someday`, list: live.filter(isSomeday), foldKey: "pboard-someday" });
      cols.push({ key: "done", label: `${STATUS_GLYPH.done} Done`, list: done, foldKey: "pboard-done" });
    } else {
      // By area or attribute: what's under way; Someday only when asked for.
      const shown = live.filter((p) => showSomeday || !isSomeday(p));
      const hidden = live.length - shown.length;
      const bar = root.createDiv({ cls: "brewin-pboard-bar" });
      if (hidden || showSomeday) {
        const t = bar.createEl("button", { cls: "brewin-chip-mini", text: showSomeday ? "Hide Someday" : `＋ ${hidden} Someday` });
        t.setAttr("aria-pressed", String(showSomeday));
        t.addEventListener("click", () => {
          if (showSomeday) this.folded.delete("pboard-someday");
          else this.folded.add("pboard-someday");
          void this.renderBody();
        });
      }
      const valueOf = this.boardValue(by);
      const keys: string[] = [];
      const attr = by.startsWith("attr:") ? s.projectAttributes.find((a) => `attr:${a.key}` === by) ?? null : null;
      if (attr?.kind === "choice") keys.push(...(attr.options ?? []));
      if (attr?.kind === "bool") keys.push("yes");
      for (const p of shown) {
        const v = valueOf(p);
        if (v && !keys.includes(v)) keys.push(v);
      }
      if (by === "area") keys.sort((a, b) => a.localeCompare(b));
      for (const k of keys) cols.push({ key: k, label: attr?.kind === "bool" ? `${attr.icon} ${attr.label}` : `${by === "area" ? "🗂" : attr?.icon ?? ""} ${k}`.trim(), list: shown.filter((p) => valueOf(p) === k) });
      cols.push({
        key: "",
        label: by === "area" ? "No area" : attr?.kind === "bool" ? `Not ${attr.label.toLowerCase()}` : `No ${attr?.label.toLowerCase() ?? "value"}`,
        list: shown.filter((p) => !valueOf(p)),
      });
    }

    const board = root.createDiv({ cls: "brewin-board brewin-pboard" });
    for (const c of cols) {
      const folded = !!c.foldKey && !this.folded.has(c.foldKey);
      const col = board.createDiv({ cls: "brewin-board-col brewin-pboard-col" + (folded ? " is-folded" : ""), attr: { "data-drop-col": `pboard|${c.key}` } });
      const head = col.createDiv({ cls: "brewin-board-head" });
      head.createSpan({ cls: "brewin-pboard-title", text: c.label });
      head.createSpan({ cls: "brewin-count", text: String(c.list.length) });
      if (c.foldKey) {
        const key = c.foldKey;
        const t = head.createEl("button", { cls: "brewin-chip-mini brewin-pboard-fold", text: folded ? "Show" : "Hide" });
        t.setAttr("aria-expanded", String(!folded));
        t.setAttr("aria-label", `${folded ? "Show" : "Hide"} ${c.label}`);
        t.addEventListener("click", () => {
          if (folded) this.folded.add(key);
          else this.folded.delete(key);
          void this.renderBody();
        });
      }
      const body = col.createDiv({ cls: "brewin-board-body" });
      if (folded) {
        body.createDiv({ cls: "brewin-pboard-folded", text: c.list.length ? `${c.list.length} project${c.list.length === 1 ? "" : "s"}. Drop one here to move it.` : "Drop a project here." });
        continue;
      }
      if (!c.list.length) body.createDiv({ cls: "brewin-pboard-empty", text: "Drop a project here." });
      for (const p of c.list.sort((a, b) => a.name.localeCompare(b.name))) this.projectBoardCard(body, p, by, today);
    }
  }

  /** A project's value for a board grouped by area or by an attribute ("" for none). */
  protected boardValue(by: string): (p: MenuProject) => string {
    if (by === "area") return (p) => p.info.area;
    const key = by.slice(5);
    const attr = this.plugin.settings.projectAttributes.find((a) => a.key === key);
    return (p) => {
      const v = this.plugin.projects.attrsOf(p.path)[key];
      if (v === undefined || v === null || v === "") return "";
      if (attr?.kind === "bool") return v === true ? "yes" : "";
      return String(v);
    };
  }

  /** One project on the board: where it stands, in a card that opens it and can be dragged. */
  protected projectBoardCard(parent: HTMLElement, p: MenuProject, by: string, today: string): void {
    const card = parent.createDiv({ cls: `brewin-pboard-card is-${p.info.status ?? "none"}` });
    const head = card.createDiv({ cls: "brewin-pboard-card-head" });
    const name = pressable(head.createSpan({ cls: "brewin-task-link brewin-pboard-name", text: p.name }), { label: `${p.name} — open the project` });
    const st = p.info.status;
    if (by !== "status" && st) head.createSpan({ cls: "brewin-proj-card-status", text: `${STATUS_GLYPH[st]} ${STATUS_LABEL[st]}` });
    this.projectChips(card, p.info, true);
    this.progressLine(card, p.info, today);
    const d = deadline(p.info, today);
    if (d) card.createDiv({ cls: "brewin-pboard-due" + (d.overdue ? " is-overdue" : ""), text: `🏁 ${shortDate(d.iso)} · ${deadlineLabel(d)}` });
    if (st === "waiting" && p.info.waitingOn) card.createDiv({ cls: "brewin-pboard-next", text: `⏳ ${p.info.waitingOn}` });
    else if (st !== "done") {
      const next = nextSteps(p.inline)[0];
      card.createDiv({ cls: "brewin-pboard-next", text: next ? `→ ${plainText(next.text)}` : isStalled(p.info, p.inline) ? "🚩 No next action" : "No next action" });
    } else if (p.info.completed) card.createDiv({ cls: "brewin-pboard-next", text: `Finished ${shortDate(p.info.completed)}` });
    const open = () => (st === "done" ? this.openNote(p.path) : this.go({ project: p.path }));
    card.addEventListener("click", () => {
      if (Date.now() < this.suppressClickUntil) return;
      open();
    });
    name.addEventListener("keydown", (e) => {
      if (e.key === "Enter") open();
    });
    this.makeProjectDraggable(card, p, by);
  }

  /** Hold and drag a project card onto another column. */
  protected makeProjectDraggable(el: HTMLElement, p: MenuProject, by: string): void {
    el.addClass("brewin-draggable");
    let ghost: HTMLElement | null = null;
    const teardown = () => {
      ghost?.remove();
      ghost = null;
      el.removeClass("brewin-drag-src");
      el.removeClass("brewin-drag-ready");
      this.contentEl.removeClass("brewin-is-dragging");
      this.clearColumnHighlight();
    };
    attachLongPressDrag(el, {
      holdMs: this.plugin.settings.dragHoldMs,
      onArm: () => {
        el.addClass("brewin-drag-ready");
        el.addClass("brewin-drag-src");
        this.contentEl.addClass("brewin-is-dragging");
        ghost = el.doc.body.createDiv({ cls: "brewin-drag-ghost" });
        ghost.setText(p.name);
        hapticTick();
      },
      onMove: (x, y) => {
        if (ghost) {
          ghost.style.left = x + 10 + "px";
          ghost.style.top = y + 10 + "px";
        }
        this.highlightColumn(x, y);
      },
      onDrop: (x, y) => {
        const target = this.columnAt(x, y)?.getAttr("data-drop-col") ?? null;
        teardown();
        this.suppressClickUntil = Date.now() + 400;
        if (target?.startsWith("pboard|")) this.dropProject(p, by, target.slice(7));
      },
      onCancel: teardown,
    });
  }

  /** A project dropped on a column: its status, area or attribute becomes the column's. */
  protected dropProject(p: MenuProject, by: string, key: string): void {
    if (by === "status") {
      const status = (key === "someday" ? "someday" : key) as ProjectStatus;
      if (!(PROJECT_STATUSES as string[]).includes(status) || status === p.info.status) return;
      if (p.info.status === "done" && status !== "done") {
        // Out of Done: reopen it, past the cap for an active one.
        runAsync(async () => {
          if (status === "active" && !(await ensureRoom(this.app, this.plugin, p.path, p.name))) return;
          await this.change(`${p.name}: ${STATUS_LABEL[status]}`, () => this.plugin.projects.setStatus(p.info, status));
        });
        return;
      }
      this.changeStatus(p, status);
      return;
    }
    if (by === "area") {
      if (key === p.info.area) return;
      void this.change(key ? `${p.name} → 🗂 ${key}` : `${p.name}: no area`, () => this.plugin.projects.update(p.info, { name: p.name, patch: { area: key }, attrs: {} }));
      return;
    }
    const attrKey = by.slice(5);
    const attr = this.plugin.settings.projectAttributes.find((a) => a.key === attrKey);
    if (!attr || this.boardValue(by)(p) === key) return;
    const value = !key ? null : attr.kind === "bool" ? true : attr.kind === "number" ? Number(key) : key;
    void this.change(key ? `${p.name}: ${attr.label} → ${key}` : `${p.name}: no ${attr.label.toLowerCase()}`, () =>
      this.plugin.projects.update(p.info, { name: p.name, patch: {}, attrs: { [attrKey]: value } })
    );
  }
}
