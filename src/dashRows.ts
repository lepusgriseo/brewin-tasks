// Rows and dragging: a task, project or event as one line, its menu, keys and the drag helpers.
// One layer of the dashboard view, split out of dashboardView.ts: a chain of abstract classes, each a
// layer on the one before, ending in DashboardView. Members were moved as they were written.

import { isLate, isOpen as deliveryOpen, STAGE_LABEL } from "./delivery";
import { Menu, Notice, Platform, setIcon, TFile } from "obsidian";
import { relativeDay } from "./status";
import { todayISO } from "./dates";
import { pickDate } from "./datePicker";
import { ProjectTask, ProjectTaskSource } from "./projectTasks";
import { dashKey, DashKeyAction, isTyping } from "./keys";
import { KeysModal } from "./keysModal";
import { CaptureModal } from "./captureModal";
import { canComplete, childrenOf, progressOf, validParentCandidates } from "./hierarchy";
import { openDependencies } from "./dependencies";
import { isSlotDone, slotProgress, slotTitle } from "./slots";
import { TaskSuggestModal } from "./taskSuggestModal";
import { DeleteTaskModal } from "./deleteTaskModal";
import { attachLongPressDrag, hapticTick } from "./dragHandle";
import { pressable, showMenuFor } from "./a11y";
import { isTop, toggleTop, TOP_LIMIT } from "./planDay";
import { isEvening } from "./evening";
import { undatedHome } from "./views";
import { featureOn } from "./settings";
import { ProjectSuggestModal } from "./projectSuggestModal";
import { completionRefusal } from "./status";
import { plainText } from "./projects";
import type { ProjectInfo } from "./projects";
import { DashState, orderedViews } from "./dashMenu";
import { formatEstimate } from "./estimate";
import { flagRefusal, flagText } from "./statusFlags";
import { minutesInRange, minutesText, totalMinutes } from "./timeTrack";
import { attrChip, attrMatches, attrMenuValues, TaskAttribute } from "./attributes";
import { Task } from "./types";
import { runAsync } from "./runAsync";
import { DashBase } from "./dashBase";
import { PRIORITY_ICON, shortDate } from "./dashShared";
import { SubtaskPrompt } from "./dashModals";

export abstract class DashRows extends DashBase {
  // Provided by a layer further down the chain.
  abstract render(): Promise<void>;
  protected abstract applyBoardDrop(target: string, from: string | null, task: Task): Promise<void>;
  protected abstract applyMenuDrop(key: string, task: Task): Promise<void>;
  protected abstract editProject(info: ProjectInfo): void;
  protected abstract go(next: Partial<DashState>): void;
  /** What to say when a task is dropped on a day that ends up over what a day holds; null while it fits. */
  protected abstract dayDropWarning(iso: string, task: Task): string | null;
  protected abstract moveMenu(ev: MouseEvent, tasks: Task[], today: string): void;
  protected abstract newTask(): void;
  protected abstract projectNotes(tasks: Task[], path: string): Task[];
  protected abstract renderBulkBar(): void;

  /**
   * Press-and-hold drag for a task — a board card or, beside the menu, a list row. It lands on a
   * day column of the week board, or on a menu entry: Today, Inbox, a project, a context, or one
   * of the drop-only targets the menu shows while a drag is under way.
   *
   * A recurring task's dates belong to its rule, so the day targets refuse it; it can still be
   * given a context or a project.
   */
  protected makeDraggable(el: HTMLElement, task: Task, isCard: boolean): void {
    el.addClass("brewin-draggable");

    let ghost: HTMLElement | null = null;
    // Where the pointer last was, for scrolling the menu while it is held near an edge.
    let lastX = 0;
    let lastY = 0;
    let frame = 0;
    const tick = () => {
      if (this.scrollMenuNear(lastX, lastY)) this.highlightColumn(lastX, lastY);
      frame = window.requestAnimationFrame(tick);
    };
    const teardown = () => {
      window.cancelAnimationFrame(frame);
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
        // On this pane's own document: in a pop-out window the main window's body is elsewhere.
        ghost = el.doc.body.createDiv({ cls: "brewin-drag-ghost" });
        ghost.setText(task.title);
        hapticTick();
        if (!this.drawer) frame = window.requestAnimationFrame(tick); // the drawer is shut mid-drag
      },
      onMove: (x, y) => {
        lastX = x;
        lastY = y;
        if (ghost) {
          ghost.style.left = x + 10 + "px";
          ghost.style.top = y + 10 + "px";
        }
        this.highlightColumn(x, y);
      },
      onDrop: (x, y) => runAsync(async () => {
        const target = this.columnAt(x, y);
        teardown();
        // The trailing click lands on a card (it has its own click handler) — not on a row.
        if (isCard) this.suppressClickUntil = Date.now() + 400;
        const iso = target?.getAttribute("data-drop-date");
        const key = target?.getAttribute("data-drop-menu");
        const col = target?.getAttribute("data-drop-col");
        if (col) {
          await this.applyBoardDrop(col, el.closest("[data-drop-col]")?.getAttribute("data-drop-col") ?? null, task);
        } else if (iso) {
          if (task.recurrence) {
            new Notice(`“${task.title}” repeats on its own schedule.`);
            return;
          }
          // A drop is never refused; the day is said to be over when it is, and Undo is in the notice.
          const warning = task.scheduled === iso ? null : this.dayDropWarning(iso, task);
          await this.change(`“${task.title}” moved to ${shortDate(iso)}${warning ? ` · ${warning}` : ""}`, () => this.plugin.store.setScheduled(task, iso));
        } else if (key) {
          await this.applyMenuDrop(key, task);
        }
      }),
      onCancel: teardown,
    });
  }

  /**
   * Mid-drag, holding a task near the top or bottom of the menu scrolls it, so projects and
   * contexts below the fold can be reached. Returns whether it moved.
   */
  protected scrollMenuNear(x: number, y: number): boolean {
    const scroller = this.menuEl?.querySelector<HTMLElement>(".brewin-menu-scroll");
    if (!scroller) return false;
    const r = scroller.getBoundingClientRect();
    if (x < r.left || x > r.right) return false;
    const edge = 56;
    const before = scroller.scrollTop;
    if (y > r.bottom - edge) scroller.scrollTop += Math.ceil((y - (r.bottom - edge)) / 4);
    else if (y < r.top + edge) scroller.scrollTop -= Math.ceil((r.top + edge - y) / 4);
    return scroller.scrollTop !== before;
  }

  protected columnAt(x: number, y: number): HTMLElement | null {
    const el = this.contentEl.doc.elementFromPoint(x, y) as HTMLElement | null;
    return (el?.closest("[data-drop-date], [data-drop-menu], [data-drop-col]") as HTMLElement | null) ?? null;
  }

  protected highlightColumn(x: number, y: number): void {
    this.clearColumnHighlight();
    this.columnAt(x, y)?.addClass("brewin-drop-active");
  }

  protected clearColumnHighlight(): void {
    this.contentEl.findAll(".brewin-drop-active").forEach((e) => e.removeClass("brewin-drop-active"));
  }

  /** Tap a section header to fold it; remembered for the rest of the session. */
  protected foldable(head: HTMLElement, body: HTMLElement, key: string): void {
    this.foldHeading(head, body, !this.folded.has(key), (open) => {
      if (open) this.folded.delete(key);
      else this.folded.add(key);
    });
  }

  /**
   * A project step's row, draggable among its siblings: dropped on the top half of another row it
   * goes before it, on the bottom half after it. The note's line moves (with its sub-lines); undo
   * puts it back.
   */
  protected makeStepDraggable(el: HTMLElement, pt: ProjectTask, list: HTMLElement, steps: ProjectTask[]): void {
    let ghost: HTMLElement | null = null;
    let target: { i: number; place: "before" | "after" } | null = null;
    const rows = () => Array.from(list.children) as HTMLElement[];
    const clear = () => rows().forEach((r) => r.removeClass("brewin-step-drop-before", "brewin-step-drop-after"));
    const teardown = () => {
      ghost?.remove();
      ghost = null;
      el.removeClass("brewin-drag-src", "brewin-drag-ready");
      this.contentEl.removeClass("brewin-is-dragging");
      clear();
    };
    attachLongPressDrag(el, {
      holdMs: this.plugin.settings.dragHoldMs,
      onArm: () => {
        el.addClass("brewin-drag-ready", "brewin-drag-src");
        this.contentEl.addClass("brewin-is-dragging");
        ghost = el.doc.body.createDiv({ cls: "brewin-drag-ghost" });
        ghost.setText(plainText(pt.text) || "(untitled step)");
        hapticTick();
      },
      onMove: (x, y) => {
        if (ghost) ghost.setCssStyles({ left: `${x + 10}px`, top: `${y + 10}px` });
        clear();
        target = null;
        rows().forEach((r, i) => {
          const box = r.getBoundingClientRect();
          if (y < box.top || y >= box.bottom || r === el) return;
          const place = y < box.top + box.height / 2 ? "before" : "after";
          target = { i, place };
          r.addClass(place === "before" ? "brewin-step-drop-before" : "brewin-step-drop-after");
        });
      },
      onDrop: () => {
        const t: { i: number; place: "before" | "after" } | null = target;
        teardown();
        this.suppressClickUntil = Date.now() + 400;
        if (!t || !steps[t.i]) return;
        const to = steps[t.i];
        runAsync(async () =>
          this.change(`Moved “${plainText(pt.text) || "step"}”`, () => this.plugin.projects.moveStep(pt.projectPath, pt, to, t.place))
        );
      },
      onCancel: teardown,
    });
  }

  protected sectionHeader(root: HTMLElement, title: string, count: number): HTMLElement {
    const h = root.createDiv({ cls: "brewin-section-header" });
    h.createSpan({ cls: "brewin-section-title", text: title });
    h.createSpan({ cls: "brewin-count", text: String(count) });
    return h;
  }

  /**
   * A heading that folds the list under it: tap anywhere on it, or reach its name with the keyboard
   * (the name is the control, so a button inside the heading — "All to today" — stays its own).
   */
  protected foldHeading(head: HTMLElement, body: HTMLElement, open: boolean, onToggle?: (open: boolean) => void): void {
    const name = head.querySelector<HTMLElement>(".brewin-section-title") ?? head;
    pressable(name, { expanded: open });
    name.setAttr("data-focus", `fold:${name.textContent ?? ""}`);
    body.toggleClass("brewin-collapsed", !open);
    head.addClass("is-foldable");
    head.addEventListener("click", () => {
      const nowOpen = body.hasClass("brewin-collapsed");
      body.toggleClass("brewin-collapsed", !nowOpen);
      name.setAttr("aria-expanded", String(nowOpen));
      onToggle?.(nowOpen);
    });
  }

  protected section(root: HTMLElement, title: string, items: Task[], cls = ""): void {
    if (!items.length) return;
    const head = this.sectionHeader(root, title, items.length);
    if (cls) head.addClass(cls); // classList.add("") throws — never pass an empty class
    const body = root.createDiv();
    this.foldHeading(head, body, true);
    items.forEach((t) => this.taskRow(body, t));
  }

  /** 📦 and the stage: tap for the menu (track it, other stages, the Inventory item). */
  protected deliveryChip(meta: HTMLElement, task: Task, today: string): void {
    const d = task.delivery!;
    const late = isLate(d, task.due, today);
    const text = `📦 ${STAGE_LABEL[d.stage]}${late ? " · late" : ""}${d.carrier && deliveryOpen(d.stage) ? ` · ${d.carrier}` : ""}`;
    const chip = pressable(meta.createSpan({ cls: `brewin-meta-delivery is-${d.stage.replace(/\s+/g, "-")}${late ? " is-late" : ""}`, text }), {
      label: `Delivery, ${STAGE_LABEL[d.stage].toLowerCase()}${late ? ", late" : ""}: track it or change its stage`,
    });
    chip.setAttr("aria-haspopup", "menu");
    chip.addEventListener("click", (e) => {
      e.stopPropagation();
      this.plugin.deliveryMenu(task, chip);
    });
  }

  protected taskRow(parent: HTMLElement, task: Task, isDone = false, isSubtask = false, opts: { late?: boolean; quickFocus?: boolean } = {}): void {
    const row = parent.createDiv({ cls: "brewin-task-row" + (isSubtask ? " brewin-subtask-row" : "") });

    const kids = childrenOf(this.index, task);
    const prog = progressOf(this.index, task);
    const blocked = kids.length > 0 && !canComplete(this.index, task);
    const openDeps = openDependencies(this.allTasks, task);

    // Multi-slot task: several fixed times in the day, ticked one at a time.
    const slots = task.times ?? [];
    const today = todayISO();
    const slotDay = task.scheduled && task.scheduled <= today ? task.scheduled : today;
    const sp = slots.length ? slotProgress(slots, task.completeSlots ?? {}, slotDay) : null;

    if (this.selecting) {
      const pick = row.createEl("input", { type: "checkbox", cls: "brewin-select-box" });
      pick.checked = this.selected.has(task.path);
      pick.setAttr("aria-label", `Select ${task.title}`);
      pick.addEventListener("click", (e) => {
        e.stopPropagation();
        if (pick.checked) this.selected.add(task.path);
        else this.selected.delete(task.path);
        this.renderBulkBar();
      });
    }

    const cb = row.createEl("input", { type: "checkbox", attr: { "data-focus": `check:${task.path}` } });
    cb.checked = isDone || task.status === "done";
    cb.setAttr(
      "aria-label",
      cb.checked ? `Reopen “${task.title}”` : sp?.next && !sp.dayComplete ? `Tick ${slotTitle(sp.next)} of “${task.title}”` : `Complete “${task.title}”`
    );
    if (blocked || openDeps.length) cb.addClass("brewin-locked");
    cb.addEventListener("click", (e) => runAsync(async () => {
      e.preventDefault();
      await this.plugin.act(async () => {
        if (task.status === "done") {
          await this.plugin.store.reopen(task);
          return `Reopened “${task.title}”`;
        }
        // A delivery that's ticked has arrived: the Delivered flow (place, Inventory) instead.
        if (task.delivery && featureOn(this.plugin.settings, "deliveries")) {
          window.setTimeout(() => void this.plugin.markDelivered(task), 0);
          return null;
        }
        // For a slot task the checkbox ticks the NEXT open slot rather than the whole task.
        const res = await this.plugin.store.complete(task);
        // Hard block: open subtasks and/or unfinished dependencies both refuse completion.
        if (!res.ok) return `Can't complete “${task.title}” — ${completionRefusal(res)}.`;
        if (sp?.next) {
          // Counted from before the tick — the note itself may not have been re-read yet.
          const done = sp.done + 1;
          return done >= sp.total ? `“${task.title}” done for the day` : `${slotTitle(sp.next)} ticked — ${done}/${sp.total} today`;
        }
        return task.recurrence ? `✓ “${task.title}” — back on its next date` : `✓ “${task.title}”`;
      });
      void this.render();
    }));

    const main = row.createDiv({ cls: "brewin-task-main" });
    const titleLine = main.createDiv({ cls: "brewin-task-title" });

    // Expander for parents
    if (kids.length) {
      const open = this.expanded.has(task.path);
      const exp = titleLine.createSpan({ cls: "brewin-expander", text: open ? "▾" : "▸" });
      pressable(exp, { label: `${open ? "Hide" : "Show"} the subtasks of “${task.title}”`, expanded: open }).setAttr("data-focus", `expand:${task.path}`);
      exp.addEventListener("click", (e) => {
        e.stopPropagation();
        open ? this.expanded.delete(task.path) : this.expanded.add(task.path);
        void this.render();
      });
    }

    const pri = PRIORITY_ICON[task.priority];
    if (pri) setIcon(titleLine.createSpan({ cls: `brewin-pri is-${task.priority}`, attr: { role: "img", "aria-label": `${task.priority} priority` } }), task.priority === "high" ? "chevrons-up" : "chevron-down");
    // Its name is the title — every row used to be announced as "Edit task".
    const link = pressable(titleLine.createSpan({ cls: "brewin-task-link", text: task.title }));
    link.setAttr("aria-haspopup", "dialog");
    link.setAttr("data-focus", `title:${task.path}`);
    link.addEventListener("click", () => this.editTask(task));

    if (kids.length) {
      const chip = titleLine.createSpan({
        cls: "brewin-progress-chip" + (blocked ? " blocked" : " ready"),
        text: `${blocked ? "🔒 " : ""}${prog.done}/${prog.total}`,
      });
      chip.setAttr("aria-label", blocked ? `${prog.total - prog.done} subtasks still open` : "All subtasks done");
    }

    if (openDeps.length) {
      const chip = titleLine.createSpan({ cls: "brewin-progress-chip blocked", text: `⛓ ${openDeps.length}` });
      chip.setAttr("aria-label", `Waiting on: ${openDeps.map((d) => d.title).join(", ")}`);
    }

    // Slot progress: how much of today's rhythm is done, and what's next.
    if (sp) {
      const open = this.expanded.has(task.path);
      const chip = titleLine.createSpan({
        cls: "brewin-slot-chip" + (sp.dayComplete ? " ready" : ""),
        text: `${sp.done}/${sp.total}${sp.next && !sp.dayComplete ? ` · next ${slotTitle(sp.next)}` : ""}`,
      });
      chip.setAttr(
        "aria-label",
        sp.dayComplete ? "Done for today" : `${sp.total - sp.done} of ${sp.total} times still to do today`
      );
      pressable(chip, { expanded: open });
      chip.addEventListener("click", (e) => {
        e.stopPropagation();
        open ? this.expanded.delete(task.path) : this.expanded.add(task.path);
        void this.render();
      });
    }

    const meta = main.createDiv({ cls: "brewin-task-meta" });
    if (isTop(task, today) && task.status !== "done") meta.createSpan({ cls: "brewin-meta-top", text: "top 3", attr: { "aria-label": "One of today's top three", title: "One of today's top three" } });
    // The checklist in its note — tap to tick its items here, beneath the row.
    const cl = task.checklist;
    if (cl) {
      const open = this.checklistOpen.has(task.path);
      const chip = pressable(meta.createSpan({ cls: "brewin-meta-check" + (cl.done === cl.total ? " is-done" : ""), text: `☑ ${cl.done}/${cl.total}` }), {
        label: `Checklist, ${cl.done} of ${cl.total} done — ${open ? "hide" : "show"} it`,
        expanded: open,
      });
      chip.setAttr("data-focus", `checklist:${task.path}`);
      chip.addEventListener("click", (e) => {
        e.stopPropagation();
        open ? this.checklistOpen.delete(task.path) : this.checklistOpen.add(task.path);
        void this.render();
      });
    }
    // Dates said the way they matter — "16 days ago", "Fri", "24 Dec" — with the exact date a
    // long-press away, rather than an ISO string to decode.
    // Planned and due the same day: the deadline says it once, rather than the same date twice.
    if (task.scheduled && !(task.due === task.scheduled && !task.startTime)) {
      const time = task.startTime ? ` ${task.startTime}${task.endTime ? `–${task.endTime}` : ""}` : "";
      const s = meta.createSpan({ cls: "brewin-meta-sched" + (task.scheduled < today && task.status !== "done" ? " is-late" : ""), text: `${relativeDay(task.scheduled, today)}${time}` });
      s.setAttr("title", task.scheduled);
    }
    if (task.due) {
      const d = meta.createSpan({ cls: "brewin-meta-due" + (task.due < today && task.status !== "done" ? " is-late" : ""), text: `due ${relativeDay(task.due, today)}` });
      d.setAttr("title", `Due ${task.due}`);
    }
    if (task.recurrence) setIcon(meta.createSpan({ cls: "brewin-recur", attr: { role: "img", "aria-label": "Repeats" } }), "repeat");
    // The task's own status, when it has one — tap to see everything else that has it.
    const flag = task.flag;
    if (flag) {
      const chip = pressable(meta.createSpan({ cls: "brewin-meta-flag", text: flagText(flag) }), { label: `${flag.label} — show every task with it` });
      chip.addEventListener("click", (e) => {
        e.stopPropagation();
        this.go({ view: "all", project: null, flag: flag.id });
      });
    }
    // A delivery's stage, said in words (late too): tap for tracking and the other stages.
    if (task.delivery && featureOn(this.plugin.settings, "deliveries")) this.deliveryChip(meta, task, today);
    // Time on it: a running focus clock says so; otherwise what's logged, against any estimate.
    const spent = totalMinutes(task.timeLog ?? []);
    if (this.plugin.timer.isRunning(task.path)) {
      const chip = pressable(meta.createSpan({ cls: "brewin-meta-timing", text: "⏱ timing" }), { label: "Timing — open the focus window" });
      chip.addEventListener("click", (e) => {
        e.stopPropagation();
        this.plugin.openFocus(task.path, this.leaf);
      });
    } else if (spent) {
      meta.createSpan({ cls: "brewin-meta-spent", text: `⌛ ${minutesText(spent)}${task.estimate ? ` of ${formatEstimate(task.estimate)}` : ""}` });
    }
    // The user's own attributes marked "show on rows" — tap one to see every task with that value.
    for (const a of this.plugin.settings.attributes) {
      const v = task.attrs?.[a.key];
      if (!a.onRow || v === undefined) continue;
      const text = attrChip(a, v);
      if (!text) continue;
      const chip = pressable(meta.createSpan({ cls: "brewin-meta-attr", text }), { label: `${a.label} ${text.replace(/^\S+\s/, "")} — show every task with it` });
      chip.addEventListener("click", (e) => {
        e.stopPropagation();
        const value = a.kind === "bool" ? "yes" : a.kind === "number" || a.kind === "date" ? "any" : attrMenuValues(a, [{ status: "todo", attrs: { [a.key]: v } }])[0]?.value;
        if (value) this.go({ view: "all", project: null, attr: { key: a.key, value } });
      });
    }
    task.contexts.forEach((c) => meta.createSpan({ cls: "brewin-meta-ctx", text: c }));
    // The project it belongs to — tap to see the rest of that project. Not repeated on the project's own page.
    if (task.projectPath && task.projectPath !== this.project) {
      const path = task.projectPath;
      const projectName = path.split("/").pop()?.replace(/\.md$/, "") ?? path;
      const chip = pressable(meta.createSpan({ cls: "brewin-meta-project", text: projectName }), { label: `Project ${projectName} — show it` });
      chip.addEventListener("click", (e) => {
        e.stopPropagation();
        if (this.projects.some((p) => p.path === path)) this.go({ project: path });
        else this.openNote(path); // not an active project, so it has no page here
      });
    }
    // Parent breadcrumb (skip when already shown nested under that parent)
    if (task.parentPath && !isSubtask) {
      const p = this.index.byPath.get(task.parentPath);
      if (p) {
        const crumb = pressable(meta.createSpan({ cls: "brewin-parent-crumb", text: `↳ ${p.title}` }), { label: `Part of “${p.title}” — open it` });
        crumb.addEventListener("click", () => this.openNote(p.path));
      }
    }

    // Late: the row asks "when, then?", so that one button is always showing and stands in for 📅.
    const late = !!opts.late && task.status !== "done";

    if (!isDone) {
      const actions = row.createDiv({ cls: "brewin-task-actions" });
      if (opts.quickFocus && featureOn(this.plugin.settings, "focus")) this.quickFocusButton(actions, task);
      this.iconBtn(actions, "pencil", `Edit “${task.title}”`, () => this.editTask(task), `edit:${task.path}`);
      if (!late) {
        this.iconBtn(actions, "calendar", `Reschedule “${task.title}”`, () => runAsync(async () => {
          const r = await pickDate(this.app, task.scheduled, this.plugin.settings.firstDayOfWeek, {
            selectedLabel: "Scheduled",
            relatedISO: task.due,
            relatedLabel: "Due",
          });
          if (r !== undefined) await this.change(r ? `“${task.title}” → ${shortDate(r)}` : `“${task.title}” has no date now`, () => this.plugin.store.setScheduled(task, r));
        }));
      }
      if (featureOn(this.plugin.settings, "focus")) this.iconBtn(actions, "timer", this.plugin.timer.isRunning(task.path) ? "Focus timer (timing)" : "Focus timer", () => this.plugin.openFocus(task.path, this.leaf), `focus:${task.path}`);
      this.iconBtn(actions, "more-horizontal", `More for “${task.title}”`, (ev) => this.rowMenu(ev, task), `more:${task.path}`);
    }
    // On a phone the days are the first thing under ⋯ instead, so the title keeps the row.
    if (late && !Platform.isPhone) {
      const move = row.createEl("button", { text: "Move ▾", cls: "brewin-move-btn", attr: { "data-focus": `move:${task.path}` } });
      move.setAttr("aria-label", `Move “${task.title}” to another day`);
      move.addEventListener("click", (e) => {
        e.stopPropagation();
        this.moveMenu(e, [task], today);
      });
    }
    // Beside the menu, a row can be dragged onto it. Not in the drawer: the menu is shut while you drag.
    if (!this.drawer && !isDone && task.status !== "done") this.makeDraggable(row, task, false);

    // Expanded slot list — tick any specific time, not just the next one.
    if (sp && this.expanded.has(task.path)) {
      const group = parent.createDiv({ cls: "brewin-slot-group" });
      for (const slot of slots) {
        const done = isSlotDone(task.completeSlots ?? {}, slotDay, slot.time);
        const line = group.createDiv({ cls: "brewin-slot-row" + (done ? " done" : "") });
        const box = line.createEl("input", { type: "checkbox", attr: { "data-focus": `slot:${task.path}:${slot.time}` } });
        box.checked = done;
        box.setAttr("aria-label", `${slotTitle(slot)} — ${done ? "untick" : "tick"}`);
        box.addEventListener("click", (e) => runAsync(async () => {
          e.preventDefault();
          await this.plugin.act(async () => {
            const res = await this.plugin.store.toggleSlot(task, slot.time, slotDay);
            return res.ok ? `${slotTitle(slot)} ${done ? "unticked" : "ticked"} — “${task.title}”` : `Can't complete “${task.title}” — ${completionRefusal(res)}.`;
          });
          void this.render();
        }));
        line.createSpan({ cls: "brewin-slot-label", text: slotTitle(slot) });
      }
    }

    // The checklist, as its note reads — ticked in place, and offered back with Undo.
    const items = this.checklistOpen.has(task.path) ? this.checklists.get(task.path) : undefined;
    if (items) {
      const group = parent.createDiv({ cls: "brewin-slot-group brewin-checklist-group" });
      if (!items.length) group.createDiv({ cls: "brewin-slot-row", text: "The checklist has gone from the note." });
      for (const item of items) {
        const line = group.createDiv({ cls: "brewin-slot-row" + (item.done ? " done" : "") });
        const box = line.createEl("input", { type: "checkbox", attr: { "data-focus": `check:${task.path}:${item.line}` } });
        box.checked = item.done;
        box.setAttr("aria-label", `${item.text} — ${item.done ? "untick" : "tick"}`);
        box.addEventListener("click", (e) => runAsync(async () => {
          e.preventDefault();
          await this.plugin.act(async () =>
            (await this.plugin.store.tickChecklist(task, item, !item.done)) ? `${item.done ? "☐" : "☑"} ${item.text}` : `“${item.text}” has changed in the note since it was read.`
          );
          void this.render();
        }));
        line.createSpan({ cls: "brewin-slot-label", text: item.text });
      }
    }

    // Nested subtasks
    if (kids.length && this.expanded.has(task.path)) {
      const sub = parent.createDiv({ cls: "brewin-subtask-group" });
      kids.forEach((k) => this.taskRow(sub, k, k.status === "done", true));
    }
  }

  /** Tick a project step in its note — with its completion date, and offered back with Undo. */
  protected async tickStep(src: ProjectTaskSource, pt: ProjectTask): Promise<void> {
    const name = plainText(pt.text) || "untitled step";
    await this.plugin.act(async () =>
      (await src.complete(pt)) ? `✓ ${name}` : `“${name}” has changed in ${pt.projectName} since it was read.`
    );
    void this.render();
  }

  /** Open the same window used to create a task, pre-filled for editing. */
  protected editTask(task: Task): void {
    // Re-read so the modal always opens on current data, not a stale render snapshot.
    const fresh = this.plugin.store.getByPath(task.path) ?? task;
    new CaptureModal(this.app, this.plugin.store, this.plugin.settings, () => runAsync(async () => this.render()), fresh).open();
  }

  /**
   * Menu values are lower case so that matching ignores case; a drop writes the value back as it is
   * spelt — a choice as listed, text or a link as another task already has it.
   */
  protected attrValueAsWritten(a: TaskAttribute, value: string): string {
    if (a.kind === "choice") return (a.options ?? []).find((o) => o.toLowerCase() === value) ?? value;
    for (const t of this.plugin.store.getTasks()) {
      const v = t.attrs?.[a.key];
      if (typeof v === "string" && attrMatches(a, t.attrs, value)) return v;
    }
    return value;
  }

  /** Star a task as one of today's top three, or take the star off — never a fourth. */
  /** A key pressed while the dashboard is the active pane (keys.ts). True when it was one of its own. */
  onKey(e: KeyboardEvent): boolean {
    const active = this.contentEl.doc.activeElement;
    if (isTyping(e.target) || isTyping(active)) return false;
    const a = dashKey(e);
    if (!a) return false;
    switch (a.kind) {
      case "move":
        return this.moveRow(a.by);
      case "row": {
        if (this.rowKey(a.act, active && active.instanceOf(HTMLElement) ? active : null)) return true;
        return this.projectKey(a.act);
      }
      case "new":
        this.newTask();
        return true;
      case "search": {
        const input = Array.from(this.contentEl.querySelectorAll<HTMLInputElement>(".brewin-search")).find((el) => el.offsetParent !== null);
        input?.focus();
        input?.select();
        return !!input;
      }
      case "view": {
        const id = orderedViews(this.plugin.settings.menuOrder)[a.index];
        if (id) this.go({ view: id, project: null });
        return !!id;
      }
      case "undo":
        void this.plugin.undo();
        return true;
      case "help":
        new KeysModal(this.app, this.project ? "project" : "dashboard").open();
        return true;
    }
  }

  /** On a project's page with no task chosen: e edits the project, f times its first open task note. */
  protected projectKey(act: Extract<DashKeyAction, { kind: "row" }>["act"]): boolean {
    const p = this.project ? this.projects.find((x) => x.path === this.project) : undefined;
    if (!p) return false;
    if (act === "edit") {
      this.editProject(p.info);
      return true;
    }
    if (act === "focus") {
      const first = this.projectNotes(this.plugin.store.getTasks(), p.path)[0];
      if (!first) {
        new Notice(`${p.name} has no task notes to time: checkbox steps can't be timed. ＋ makes a task.`);
        return true;
      }
      return this.focusTask(first);
    }
    return false;
  }

  /** f: the focus timer on a task, when the feature is on. */
  protected focusTask(task: Task): boolean {
    if (!featureOn(this.plugin.settings, "focus")) return false;
    runAsync(async () => this.plugin.quickFocus(task));
    return true;
  }

  /** j / k: the next or previous row's title — what every row key acts from. */
  protected moveRow(by: 1 | -1): boolean {
    const found = this.bodyEl?.querySelectorAll<HTMLElement>(".brewin-task-row .brewin-task-link, .brewin-card [data-focus^='title:']");
    const titles = Array.from(found ?? []).filter((t) => t.offsetParent !== null);
    if (!titles.length) return false;
    const rowOf = (el: Element | null) => el?.closest(".brewin-task-row, .brewin-card") ?? null;
    const at = titles.findIndex((t) => rowOf(t) === rowOf(this.contentEl.doc.activeElement));
    const next = titles[at < 0 ? (by > 0 ? 0 : titles.length - 1) : Math.min(titles.length - 1, Math.max(0, at + by))];
    next.focus();
    next.scrollIntoView({ block: "nearest" });
    return true;
  }

  /** x e s d p t Delete, on the row the keyboard is on. A project step or a note's task ticks and opens only. */
  protected rowKey(act: Extract<DashKeyAction, { kind: "row" }>["act"], active: HTMLElement | null): boolean {
    const row = active?.closest<HTMLElement>(".brewin-task-row, .brewin-card");
    if (!row || !this.contentEl.contains(row)) return false;
    const title = row.querySelector<HTMLElement>(".brewin-task-link, [data-focus^='title:']");
    if (act === "tick") {
      const box = row.querySelector<HTMLInputElement>(":scope > input[type=checkbox]");
      box?.click();
      return !!box;
    }
    if (act === "edit") {
      title?.click();
      return !!title;
    }
    const key = title?.getAttribute("data-focus") ?? "";
    const task = key.startsWith("title:") ? this.plugin.store.getByPath(key.slice(6)) : null;
    if (!task) return false;
    const fdow = this.plugin.settings.firstDayOfWeek;
    switch (act) {
      case "schedule":
        void pickDate(this.app, task.scheduled, fdow, { selectedLabel: "Scheduled", relatedISO: task.due, relatedLabel: "Due" }).then((r) => {
          if (r !== undefined) void this.change(r ? `“${task.title}” → ${shortDate(r)}` : `“${task.title}” has no date now`, () => this.plugin.store.setScheduled(task, r));
        });
        return true;
      case "due":
        void pickDate(this.app, task.due, fdow, { selectedLabel: "Due", relatedISO: task.scheduled, relatedLabel: "Scheduled" }).then((r) => {
          if (r !== undefined) void this.change(r ? `“${task.title}” due ${shortDate(r)}` : `“${task.title}”: due date cleared`, () => this.plugin.store.setDue(task, r));
        });
        return true;
      case "postpone": {
        if (task.status === "done" || task.status === "someday") return false;
        const menu = new Menu();
        this.plugin.addPostponeItems(menu, task, () => runAsync(async () => this.render()));
        const r = row.getBoundingClientRect();
        menu.showAtPosition({ x: r.left + 24, y: r.bottom });
        return true;
      }
      case "top":
        void this.toggleTop(task);
        return true;
      case "focus":
        return this.focusTask(task);
      case "delete":
        this.deleteTask(task);
        return true;
    }
  }

  /** For this evening, which also plans it for today; or take the mark off. */
  protected async toggleEvening(task: Task): Promise<void> {
    const next = isEvening(task, todayISO()) ? null : todayISO();
    await this.change(next ? `🌙 “${task.title}” is for this evening` : `“${task.title}” isn't for this evening`, () => this.plugin.store.setEvening(task, next));
  }

  protected async toggleTop(task: Task): Promise<void> {
    const today = todayISO();
    const next = toggleTop(this.plugin.store.getTasks(), task, today);
    if (next === undefined) return void new Notice(`${TOP_LIMIT} are starred for today already — unstar one first.`);
    await this.change(next ? `⭐ “${task.title}” is one of today's top ${TOP_LIMIT}` : `“${task.title}” isn't a top task now`, () => this.plugin.store.setTop(task, next));
  }

  /** One change to a task, offered back with Undo, then a redraw. */
  protected async change(message: string, fn: () => Promise<unknown>): Promise<void> {
    await this.plugin.act(async () => {
      await fn();
      return message;
    });
    void this.render();
  }

  /** The user's status flags, as menu items: each one this task could take, and taking its own off. */
  protected flagMenuItems(menu: Menu, task: Task): void {
    const flags = this.plugin.settings.statusFlags.filter((f) => !flagRefusal(task, f));
    if (!flags.length && !task.flag) return;
    menu.addSeparator();
    for (const f of flags) {
      menu.addItem((i) =>
        i.setTitle(flagText(f)).onClick(async () => {
          await this.plugin.act(async () => {
            const refused = await this.plugin.store.setFlag(task, f);
            return refused ? `“${task.title}” ${refused}.` : `“${task.title}” is now ${flagText(f)}`;
          });
          void this.render();
        })
      );
    }
    const own = task.flag;
    if (own) {
      menu.addItem((i) =>
        i.setTitle(`Clear ${flagText(own)}`).setIcon("x").onClick(() => void this.change(`“${task.title}”: ${flagText(own)} cleared`, () => this.plugin.store.clearFlag(task)))
      );
    }
    menu.addSeparator();
  }

  protected rowMenu(ev: MouseEvent, task: Task): void {
    const menu = new Menu();
    if (Platform.isPhone && task.status !== "done" && task.status !== "someday") {
      const now = todayISO();
      if (task.scheduled !== now) menu.addItem((i) => i.setTitle("Move to today").setIcon("calendar-check").onClick(() => void this.change(`“${task.title}” → ${shortDate(now)}`, () => this.plugin.store.setScheduled(task, now))));
      this.plugin.addPostponeItems(menu, task, () => runAsync(async () => this.render()));
      menu.addSeparator();
    }
    menu.addItem((i) => i.setTitle("Edit task…").setIcon("pencil").onClick(() => this.editTask(task)));
    if (featureOn(this.plugin.settings, "focus")) menu.addItem((i) => i.setTitle("Focus timer…").setIcon("timer").onClick(() => this.plugin.openFocus(task.path, this.leaf)));
    if (task.status !== "done") {
      const today = todayISO();
      const starred = isTop(task, today);
      menu.addItem((i) =>
        i.setTitle(starred ? "Not one of today's top 3" : "⭐ One of today's top 3").setIcon("star").onClick(() => void this.toggleTop(task))
      );
      if (task.status === "todo") {
        const evening = isEvening(task, today);
        menu.addItem((i) =>
          i.setTitle(evening ? "Not this evening" : "🌙 This evening").setIcon("moon").onClick(() => void this.toggleEvening(task))
        );
      }
    }
    menu.addSeparator();
    menu.addItem((i) => i.setTitle("Set due date").setIcon("flag").onClick(async () => {
      const r = await pickDate(this.app, task.due, this.plugin.settings.firstDayOfWeek, {
        selectedLabel: "Due",
        relatedISO: task.scheduled,
        relatedLabel: "Scheduled",
      });
      if (r !== undefined) await this.change(r ? `“${task.title}” due ${shortDate(r)}` : `“${task.title}”: due date cleared`, () => this.plugin.store.setDue(task, r));
    }));
    if (!Platform.isPhone) this.plugin.addPostponeItems(menu, task, () => runAsync(async () => this.render()));
    const t = `“${task.title}”`;
    if (task.status === "hold") {
      menu.addItem((i) => i.setTitle("Un-hold").setIcon("play").onClick(() => void this.change(`${t} is off hold`, () => this.plugin.store.setStatus(task, "todo"))));
    } else if (task.status !== "someday") {
      menu.addItem((i) => i.setTitle("Put on hold").setIcon("pause").onClick(() => void this.change(`${t} put on hold`, () => this.plugin.store.setStatus(task, "hold"))));
    }
    if (task.status === "someday") {
      const home = undatedHome(task) === "anytime" ? "Anytime" : "the inbox";
      menu.addItem((i) => i.setTitle(`Out of Someday, to ${home}`).setIcon("inbox").onClick(() => void this.change(`${t} is back in ${home}`, () => this.plugin.store.setStatus(task, "todo"))));
    } else if (!task.recurrence && task.status !== "done") {
      menu.addItem((i) => i.setTitle("Move to Someday").setIcon("cloud").onClick(() => void this.change(`${t} moved to Someday`, () => this.plugin.store.setStatus(task, "someday"))));
    }
    this.flagMenuItems(menu, task);
    menu.addItem((i) =>
      i.setTitle(task.project ? "Move to another project…" : "Move to project…").setIcon("folder-input").onClick(() => {
        new ProjectSuggestModal(this.app, this.projects.map(({ path, name }) => ({ path, name })), (p) =>
          void this.change(`${t} is now in ${p.name}`, () => this.plugin.store.setProject(task, p.path))
        ).open();
      })
    );
    if (task.project) {
      menu.addItem((i) => i.setTitle("Remove from project").setIcon("folder-minus").onClick(() => void this.change(`${t} taken out of its project`, () => this.plugin.store.setProject(task, null))));
    }
    menu.addSeparator();

    // ── Hierarchy ──
    menu.addItem((i) =>
      i.setTitle("Add subtask…").setIcon("plus").onClick(() => this.promptSubtask(task))
    );
    menu.addItem((i) =>
      i.setTitle("Set parent…").setIcon("link").onClick(() => {
        const candidates = validParentCandidates(
          this.index,
          task,
          this.plugin.store.getTasks().filter((t) => t.status !== "done")
        );
        new TaskSuggestModal(this.app, candidates, (picked) => runAsync(async () => {
          await this.plugin.act(async () =>
            (await this.plugin.store.setParent(task, picked)) ? `${t} is now under “${picked.title}”` : "That would create a loop — pick a different parent."
          );
          void this.render();
        })).open();
      })
    );
    if (task.parentPath) {
      menu.addItem((i) =>
        i.setTitle("Clear parent").setIcon("unlink").onClick(() => void this.change(`${t} is a task of its own again`, () => this.plugin.store.setParent(task, null)))
      );
    }

    menu.addSeparator();
    (["high", "normal", "low"] as const).forEach((p) =>
      menu.addItem((i) => i.setTitle(`Priority: ${p}`).onClick(() => void this.change(`${t}: ${p} priority`, () => this.plugin.store.setPriority(task, p))))
    );
    menu.addItem((i) => i.setTitle("Open note").setIcon("file").onClick(() => this.openNote(task.path)));
    menu.addSeparator();
    menu.addItem((i) =>
      i.setTitle("Delete task…").setIcon("trash").onClick(() => this.deleteTask(task))
    );
    showMenuFor(menu, ev);
  }

  /** Confirm and delete, making the fate of any subtasks explicit. */
  protected deleteTask(task: Task): void {
    const kids = childrenOf(this.index, task);
    new DeleteTaskModal(this.app, task.title, kids.length, (choice) => runAsync(async () => {
      if (!choice) return;
      await this.plugin.act(async () => {
        const n = await this.plugin.store.deleteTask(task, choice === "with-subtasks");
        return n === 1 ? `Deleted “${task.title}”` : `Deleted ${n} tasks`;
      });
      this.expanded.delete(task.path);
      void this.render();
    })).open();
  }

  /** Quick inline prompt for adding one subtask to an existing task. */
  protected promptSubtask(task: Task): void {
    new SubtaskPrompt(this.app, task.title, (title) => runAsync(async () => {
      this.expanded.add(task.path); // reveal what was just added
      await this.change(`Added “${title}” under “${task.title}”`, () => this.plugin.store.addSubtask(task, title));
    })).open();
  }

  /** A project's step, or a checkbox task from another note — `showNote` says which note on the row. */
  protected projectRow(parent: HTMLElement, src: ProjectTaskSource, pt: ProjectTask, today: string, showNote = true): void {
    const row = parent.createDiv({ cls: "brewin-task-row brewin-project-row" });
    const cb = row.createEl("input", { type: "checkbox" });
    cb.setAttr("aria-label", `Tick “${plainText(pt.text) || "untitled step"}” in ${pt.fromNote ? pt.projectName : "the project note"}`);
    cb.addEventListener("click", (e) => runAsync(async () => {
      e.preventDefault();
      await this.tickStep(src, pt);
    }));
    const main = row.createDiv({ cls: "brewin-task-main" });
    const titleLine = main.createDiv({ cls: "brewin-task-title" });
    if (pt.isNext) titleLine.createSpan({ cls: "brewin-next", text: "⚡ " });
    // An empty "- [ ]" line in the note still deserves a visible row, or it reads as a stray checkbox.
    // Its words open the step's own window: words, dates and #next changed in place on the line.
    const words = titleLine.createSpan({ cls: "brewin-task-link" + (pt.text ? "" : " brewin-untitled"), text: plainText(pt.text) || "(untitled task)" });
    pressable(words).addEventListener("click", () => {
      if (Date.now() < this.suppressClickUntil) return; // the tail of a drag, not a tap
      this.plugin.openStep(pt, () => runAsync(async () => this.render()));
    });
    const meta = main.createDiv({ cls: "brewin-task-meta" });
    // The note a checkbox task lives in — tap to open it at the line.
    if (pt.fromNote && showNote) {
      const chip = pressable(meta.createSpan({ cls: "brewin-meta-note", text: pt.projectName }), { label: `Open ${pt.projectName} at this line` });
      chip.addEventListener("click", (e) => {
        e.stopPropagation();
        const file = this.app.vault.getAbstractFileByPath(pt.projectPath);
        if (file instanceof TFile) void this.app.workspace.getLeaf(false).openFile(file, { eState: { line: pt.line } });
      });
    }
    // Dates said the way task rows say them, with the exact date a long-press away.
    if (pt.scheduled) meta.createSpan({ cls: "brewin-meta-sched", text: relativeDay(pt.scheduled, today), attr: { title: pt.scheduled } });
    if (pt.due) {
      const overdue = pt.due < today;
      meta.createSpan({ cls: overdue ? "brewin-meta-overdue" : "brewin-meta-due", text: `due ${relativeDay(pt.due, today)}`, attr: { title: `Due ${pt.due}` } });
    }
    const actions = row.createDiv({ cls: "brewin-task-actions" });
    // On the project's own page, a step of its note can be made the next action in one tap.
    if (this.project === pt.projectPath && !pt.fromNote) {
      this.quickNextButton(actions, pt);
      actions.toggleClass("has-next", pt.isNext); // the current next action's button stays in view
    }
    this.iconBtn(actions, "calendar", "Schedule", () => runAsync(async () => {
      const r = await pickDate(this.app, pt.scheduled, this.plugin.settings.firstDayOfWeek, {
        selectedLabel: "Scheduled",
        relatedISO: pt.due,
        relatedLabel: "Due",
      });
      if (r === undefined) return;
      await this.plugin.act(async () => ((await src.setDate(pt, "scheduled", r)) ? `“${plainText(pt.text)}” → ${r ?? "no date"}` : null));
      void this.render();
    }));
  }

  /**
   * ⚡ Next — make this step the project's next action, in place of the one before (one tap, undoable);
   * on the step that already is, the button is lit and a tap clears it.
   */
  protected quickNextButton(parent: HTMLElement, pt: ProjectTask): void {
    const words = plainText(pt.text) || "this step";
    const b = parent.createEl("button", { cls: "brewin-quick-next" + (pt.isNext ? " is-next" : ""), text: "⚡ Next" });
    b.setAttr("aria-pressed", String(pt.isNext));
    b.setAttr("aria-label", pt.isNext ? `“${words}” is the next action — tap to clear it` : `Make “${words}” the next action`);
    b.setAttr("data-focus", `quicknext:${pt.line}`);
    b.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const p = this.projects.find((x) => x.path === pt.projectPath);
      if (!p) return;
      void this.change(pt.isNext ? `${p.name}: no next action` : `${p.name} — next: ${words}`, () => this.plugin.projects.setNext(p.info, pt, !pt.isNext));
    });
  }

  /** ▶ Focus — start the clock on the task at once; ⏸ Stop while it is the one timing. */
  /**
   * One of the Planner's own events in Today's ⏰ Timed: its name opens the note; ▶ times it, so what it
   * really took can be set against what was booked (⌛ logged today of the booked time).
   */
  protected timedEventRow(body: HTMLElement, row: { path: string; title: string; time: string; location?: string | null }, today: string): void {
    const item = this.plugin.trackable(row.path);
    const timing = this.plugin.timer.isRunning(row.path);
    const line = body.createDiv({ cls: "brewin-agenda-row is-event is-timeable" + (timing ? " is-timing" : "") });
    line.createSpan({ cls: "brewin-agenda-time", text: row.time });
    const title = pressable(line.createSpan({ cls: "brewin-agenda-title", text: row.title, attr: { "data-focus": `event:${row.path}` } }));
    title.setAttr("aria-label", `${row.time} ${row.title}${row.location ? `, ${row.location}` : ""} — open the event's note`);
    title.addEventListener("click", () => this.openNote(row.path));
    if (row.location) line.createSpan({ cls: "brewin-agenda-location", text: `📍 ${row.location}` });
    const logged = item ? minutesInRange(item.log, today, today) : 0;
    if (logged || timing) {
      const chip = line.createSpan({ cls: "brewin-meta-spent", text: `⌛ ${minutesText(logged) || "0m"}${item?.planned ? ` of ${formatEstimate(item.planned)}` : ""}` });
      if (item?.planned && logged > item.planned) chip.addClass("is-over");
    }
    const b = line.createEl("button", { cls: "brewin-quick-focus" + (timing ? " is-timing" : ""), text: timing ? "⏸ Stop" : "▶", attr: { "data-focus": `quickfocus:${row.path}` } });
    b.setAttr("aria-label", timing ? `Stop the clock on “${row.title}” and log the time` : `Time “${row.title}” — how long it really takes`);
    b.addEventListener("click", () => runAsync(async () => {
      if (timing) await this.plugin.pauseTimer();
      else await this.plugin.focus(row.path);
      void this.render();
    }));
  }

  protected quickFocusButton(parent: HTMLElement, task: Task): void {
    const timing = this.plugin.timer.isRunning(task.path);
    const b = parent.createEl("button", { cls: "brewin-quick-focus" + (timing ? " is-timing" : ""), text: timing ? "⏸ Stop" : "▶ Focus" });
    b.setAttr("aria-label", timing ? `Stop the clock on “${task.title}” and log the time` : `Start the focus timer on “${task.title}”`);
    b.setAttr("data-focus", `quickfocus:${task.path}`);
    b.addEventListener("click", () => runAsync(async () => {
      if (timing) await this.plugin.pauseTimer();
      else await this.plugin.quickFocus(task);
      void this.render();
    }));
  }

  protected iconBtn(parent: HTMLElement, icon: string, tip: string, onClick: (ev: MouseEvent) => void, focusKey?: string): void {
    const b = parent.createEl("button", { cls: "clickable-icon brewin-icon-btn" });
    setIcon(b, icon);
    b.setAttr("aria-label", tip);
    if (focusKey) b.setAttr("data-focus", focusKey);
    b.addEventListener("click", (ev) => onClick(ev));
  }

  protected openNote(path: string): void {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (file instanceof TFile) void this.app.workspace.getLeaf(false).openFile(file);
    else new Notice("Note not found: " + path);
  }
}
