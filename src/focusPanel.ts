// A task's, event's or project's focus window: its clock, start / pause (/ done, for a task), the time
// logged against what was planned (estimate, booked length, budget), and
// every session (editable, and time can be added by hand).
//
// It is a panel inside one Planner tab — the one it was opened from — not a modal over the whole app,
// so the other tabs stay usable while it's up. Switching tabs leaves it where it is; closing it while
// its clock runs asks first. Neither ever stops the clock: whenever the panel isn't on screen, the
// floating timer (floatingTimer.ts) shows it and brings you back.

import { App, EventRef, Modal, Notice, setIcon, TFile, WorkspaceLeaf } from "obsidian";
import type BrewinTasksPlugin from "./main";
import { ConfirmModal } from "./confirmModal";
import { PromptModal } from "./promptModal";
import { formatEstimate } from "./estimate";
import { todayISO } from "./dates";
import { clockText, minutesInRange, minutesText, parseManualSession, pomodoroPhase, TimeSession, totalMinutes } from "./timeTrack";
import { relativeDay } from "./status";
import type { Task } from "./types";
import { planLine, projectEstimates, projectMinutes, Trackable } from "./tracking";
import { pressable, restoreFocus, saveFocus } from "./a11y";
import { runAsync } from "./runAsync";

const pad = (n: number) => String(n).padStart(2, "0");
const hm = (ms: number) => {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const dayLabel = (iso: string) => {
  const d = new Date(`${iso}T12:00:00`);
  return d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
};

export class FocusPanel {
  /** The focus window open now, if any — the floating timer hides while it's on screen. */
  static current: FocusPanel | null = null;

  contentEl!: HTMLElement;
  private overlayEl: HTMLElement | null = null;
  private cardEl: HTMLElement | null = null;
  private opener: HTMLElement | null = null;
  private layoutRef: EventRef | null = null;
  private closed = false;
  private leaving = false;
  private tick: number | null = null;
  private clockEl: HTMLElement | null = null;
  private phaseEl: HTMLElement | null = null;
  private stateEl: HTMLElement | null = null;
  private offTimer: (() => void) | null = null;
  private cacheRef: EventRef | null = null;
  private showAll = false;

  constructor(private app: App, private plugin: BrewinTasksPlugin, readonly path: string, readonly host: WorkspaceLeaf) {}

  /** The tab's own element: the panel sits over its content, beside — not inside — what the view redraws. */
  private get hostEl(): HTMLElement {
    return this.host.view.containerEl;
  }

  /** On screen: its tab is the one showing in its pane. */
  isShown(): boolean {
    return !this.closed && this.hostEl.isConnected && this.hostEl.isShown();
  }

  open(): void {
    const doc = this.hostEl.doc;
    const active = doc.activeElement;
    this.opener = active?.instanceOf(HTMLElement) ? active : null;
    this.hostEl.addClass("brewin-focus-host");
    const overlay = this.hostEl.createDiv({ cls: "brewin-focus-overlay" });
    this.overlayEl = overlay;
    this.place();
    // A tap on the dimmed part of the tab closes it, as a tap outside a window does.
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) this.close();
    });
    overlay.addEventListener("keydown", (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      this.close();
    });
    const card = overlay.createDiv({ cls: "brewin-focus-card", attr: { role: "dialog" } });
    this.cardEl = card;
    const shut = card.createEl("button", { cls: "clickable-icon brewin-focus-close", attr: { "aria-label": "Close the focus window" } });
    setIcon(shut, "x");
    shut.addEventListener("click", () => this.close());
    this.contentEl = card.createDiv({ cls: "brewin-focus-body" });
    // Its tab closed: the panel goes quietly with it; the clock carries on and the floating timer shows.
    this.layoutRef = this.app.workspace.on("layout-change", () => {
      if (!this.hostEl.isConnected) this.teardown();
      else {
        this.place();
        this.plugin.floating.update();
      }
    });
    this.onOpen();
    card.querySelector<HTMLElement>('[data-focus="clock"]')?.focus({ preventScroll: true });
  }

  /** Bring the keyboard back to it — asked for again while it's open. */
  focus(): void {
    this.cardEl?.querySelector<HTMLElement>('[data-focus="clock"]')?.focus({ preventScroll: true });
  }

  /** Over the tab's content, under its header (which may be hidden, or a phone's). */
  private place(): void {
    const content = this.hostEl.querySelector<HTMLElement>(":scope > .view-content");
    this.overlayEl?.setCssProps({ "--brewin-focus-top": `${content?.offsetTop ?? 0}px` });
  }

  private onOpen(): void {
    FocusPanel.current = this;
    this.plugin.floating.update();
    this.offTimer = this.plugin.timer.onChange(() => this.render());
    // Sessions are read from the note, so redraw once a write of ours has reached the cache.
    this.cacheRef = this.app.metadataCache.on("changed", (file: TFile) => {
      if (file.path === this.path) this.render();
    });
    // The clock every second; the figures under it (which count the running session) every minute.
    let ticks = 0;
    this.tick = window.setInterval(() => {
      if (++ticks % 60 === 0 && this.plugin.timer.isRunning(this.path)) this.render();
      else this.paintClock();
    }, 1000);
    this.render();
  }

  /** Every way out — ✕, Escape, a tap outside, the phone's back gesture — comes through here. */
  close(): void {
    this.closeThen();
  }

  /** Close, asking first while this task's clock runs; `after` happens only if the window does close. */
  closeThen(after?: () => void): void {
    if (this.closed) return void after?.();
    if (!this.leaving && this.plugin.settings.timerConfirmLeave && this.plugin.timer.isRunning(this.path)) {
      new LeaveModal(this.app, this.title(), () => {
        this.leaving = true;
        this.teardown();
        after?.();
      }).open();
      return;
    }
    this.teardown();
    after?.();
  }

  private teardown(): void {
    if (this.closed) return;
    this.closed = true;
    const hadFocus = !!this.overlayEl?.contains(this.hostEl.doc.activeElement);
    if (this.layoutRef) this.app.workspace.offref(this.layoutRef);
    this.onClose();
    this.overlayEl?.remove();
    this.overlayEl = this.cardEl = null;
    this.hostEl.removeClass("brewin-focus-host");
    // The keyboard goes back to what opened it, if that's still there.
    if (hadFocus && this.opener?.isConnected) this.opener.focus({ preventScroll: true });
  }

  private onClose(): void {
    if (this.tick !== null) window.clearInterval(this.tick);
    this.offTimer?.();
    if (this.cacheRef) this.app.metadataCache.offref(this.cacheRef);
    if (FocusPanel.current === this) FocusPanel.current = null;
    this.contentEl.empty();
    this.plugin.floating.update();
  }

  private title(): string {
    return this.plugin.trackable(this.path)?.title ?? this.path.split("/").pop()!.replace(/\.md$/, "");
  }

  private paintClock(): void {
    const timer = this.plugin.timer;
    const mine = timer.isRunning(this.path);
    this.clockEl?.setText(clockText(mine ? timer.elapsed() : 0));
    this.clockEl?.toggleClass("is-running", mine);
    // Pomodoro: which round or break, and what's left of it.
    const pom = timer.pomodoro();
    const ph = mine && pom ? pomodoroPhase(timer.elapsed(), pom) : null;
    this.phaseEl?.setText(ph ? (ph.kind === "work" ? `🍅 Round ${ph.round} — ${clockText(ph.left)} left` : `☕ ${ph.kind === "long" ? "Long break" : "Break"} — ${clockText(ph.left)} left`) : "");
    this.phaseEl?.toggleClass("brewin-hidden", !ph);
  }

  private render(): void {
    const item = this.plugin.trackable(this.path);
    const { contentEl } = this;
    this.cardEl?.setAttr("aria-label", `Focus — ${item?.title ?? "gone"}`);
    // This redraws every minute while timing, and on Start and Pause: keep the keyboard on its button.
    const focus = saveFocus(contentEl);
    contentEl.empty();
    this.draw(item, this.plugin.store.getByPath(this.path));
    restoreFocus(contentEl, focus);
  }

  private draw(item: Trackable | null, task: Task | null): void {
    const { contentEl } = this;
    if (!item) {
      contentEl.createEl("p", { text: "This note has gone — it was deleted or renamed." });
      return;
    }
    const timer = this.plugin.timer;
    const mine = timer.isRunning(this.path);
    const today = todayISO();
    const log: TimeSession[] = [...item.log];

    const root = contentEl.createDiv({ cls: "brewin-focus" });
    root.createDiv({ cls: "brewin-focus-kicker", text: mine ? "⏱ Focus · timing" : "⏱ Focus" });
    // A heading, read as the task's name; the name inside it opens the note.
    const title = root.createEl("h2", { cls: "brewin-focus-title" });
    const name = pressable(title.createSpan({ text: item.title, attr: { title: "Open its note", "data-focus": "title" } }));
    name.addEventListener("click", () => this.openNote());

    const meta = task
      ? [
          task.scheduled ? `📅 ${relativeDay(task.scheduled, today)}` : "",
          task.due ? `🚩 due ${relativeDay(task.due, today)}` : "",
          task.flag ? `${task.flag.icon} ${task.flag.label}` : "",
          task.status === "done" ? "✓ done" : "",
        ].filter(Boolean)
      : this.metaOf(item, today);
    if (meta.length) root.createDiv({ cls: "brewin-focus-meta", text: meta.join(" · ") });

    this.clockEl = root.createDiv({ cls: "brewin-focus-clock" });
    this.phaseEl = root.createDiv({ cls: "brewin-focus-phase", attr: { "aria-live": "polite" } });
    this.paintClock();
    this.stateEl = root.createDiv({ cls: "brewin-focus-state" });
    const run = timer.running;
    if (mine && run) this.stateEl.setText(`Started ${hm(run.start)} — leave whenever; the clock keeps going.`);
    else if (log.length) this.stateEl.setText(`Paused · last session ${minutesText(log[log.length - 1].minutes)}`);
    else this.stateEl.setText("Not started yet.");

    const actions = root.createDiv({ cls: "brewin-focus-actions" });
    // Start and Pause share a key: pressing one draws the other in its place, with the focus on it.
    if (mine) {
      this.button(actions, "⏸ Pause", "mod-cta", async () => {
        const min = await timer.pause();
        new Notice(min ? `${minutesText(min)} logged on “${item.title}”.` : "Under half a minute — not logged.");
      });
    } else {
      this.button(actions, log.length ? "▶ Resume" : "▶ Start", "mod-cta", () => timer.start(this.path));
    }
    if (task && task.status !== "done") {
      this.button(actions, "✓ Done", "", async () => {
        const refused = await timer.finish(task);
        if (refused) {
          new Notice(`“${task.title}” can't be done yet — ${refused}. The time is logged.`);
          return;
        }
        new Notice(`“${task.title}” done.`);
        this.leaving = true;
        this.close();
      });
    }
    if (run && !mine) {
      const other = this.plugin.trackable(run.path)?.title ?? "something else";
      root.createDiv({ cls: "brewin-focus-note", text: `“${other}” is being timed. Starting here pauses it and logs its time.` });
    }

    // How much, against the estimate — the running session counted in, as it will be once logged.
    const running = mine ? Math.floor(timer.elapsed() / 60_000) : 0;
    const total = totalMinutes(log) + running;
    const weekStart = (() => {
      const d = new Date(`${today}T12:00:00`);
      const back = (d.getDay() - this.plugin.settings.firstDayOfWeek + 7) % 7;
      d.setDate(d.getDate() - back);
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    })();
    const stats = root.createDiv({ cls: "brewin-focus-stats" });
    const stat = (label: string, min: number) => {
      const s = stats.createDiv({ cls: "brewin-focus-stat" });
      s.createDiv({ cls: "brewin-focus-stat-value", text: minutesText(min) });
      s.createDiv({ cls: "brewin-focus-stat-label", text: label });
    };
    stat("today", minutesInRange(log, today, today) + running);
    stat("this week", minutesInRange(log, weekStart, today) + running);
    stat("total", total);
    // Planned against actual: a task's estimate, an event's booked length (today's occurrence, for a
    // repeating one), a project's budget — else its tasks' estimates — against everything logged on it.
    const all = this.plugin.trackables();
    let planned = item.planned;
    let actual = total;
    let noun = item.kind === "task" ? "estimated" : item.kind === "event" ? "booked" : "budgeted";
    if (item.kind === "event" && item.repeats) actual = minutesInRange(log, today, today) + running;
    if (item.kind === "project") {
      const est = projectEstimates(item, all);
      if (!planned && est) {
        planned = est;
        noun = "estimated for its tasks";
      }
      actual = projectMinutes(item, all, "0000-01-01", "9999-12-31") + running;
    }
    const line = planLine(planned, actual, (m) => (m >= 60 && m % 60 === 0 ? formatEstimate(m) : minutesText(m)), noun);
    if (line.share != null || item.kind !== "task") this.planBar(root, line);
    if (item.kind === "project" && actual !== total) root.createDiv({ cls: "brewin-focus-note", text: `Includes ${minutesText(actual - total)} logged on its tasks.` });

    // The sessions, newest first.
    const sessions = root.createDiv({ cls: "brewin-focus-sessions" });
    const head = sessions.createDiv({ cls: "brewin-focus-sessions-head" });
    head.createSpan({ text: log.length ? `Sessions · ${log.length}` : "Sessions" });
    this.button(head, "＋ Add time", "brewin-focus-add", () => this.addTime());
    const shown = [...log].reverse();
    const limit = this.showAll ? shown.length : 6;
    if (!shown.length) sessions.createDiv({ cls: "brewin-focus-empty", text: "None yet. Start the clock, or add time you've already put in." });
    for (const s of shown.slice(0, limit)) {
      const row = sessions.createDiv({ cls: "brewin-focus-session" });
      row.createSpan({ cls: "brewin-focus-session-day", text: s.day === today ? "Today" : dayLabel(s.day) });
      row.createSpan({ cls: "brewin-focus-session-times", text: `${hm(s.start)}–${hm(s.end)}` });
      row.createSpan({ cls: "brewin-focus-session-len", text: minutesText(s.minutes) });
      const edit = row.createEl("button", { cls: "clickable-icon brewin-focus-icon", text: "✎" });
      edit.setAttr("aria-label", "Change this session");
      edit.addEventListener("click", () => this.editSession(s));
      const del = row.createEl("button", { cls: "clickable-icon brewin-focus-icon", text: "🗑" });
      del.setAttr("aria-label", "Delete this session");
      del.addEventListener("click", () => this.deleteSession(s));
    }
    if (shown.length > limit) {
      const more = sessions.createEl("button", { cls: "brewin-focus-more", text: `Show all ${shown.length}` });
      more.addEventListener("click", () => {
        this.showAll = true;
        this.render();
      });
    }

    const foot = root.createDiv({ cls: "brewin-focus-foot" });
    this.button(foot, "Open note", "", () => this.openNote());
  }

  /** What an event or project is, under its name: when it's booked, or its budget and tasks. */
  private metaOf(item: Trackable, today: string): string[] {
    if (item.kind === "event") {
      const ev = this.plugin.events.getByPath(item.path);
      if (!ev) return [];
      const when = ev.recurrence ? "🔁 repeats" : `📅 ${relativeDay(ev.date, today)}`;
      return [when, ev.startTime && ev.endTime ? `booked ${ev.startTime}–${ev.endTime}` : "all day", ev.originalCategory];
    }
    const all = this.plugin.trackables();
    const est = projectEstimates(item, all);
    return ["📁 project", item.planned ? `budget ${formatEstimate(item.planned)}` : "no budget", est ? `tasks ${formatEstimate(est)}` : ""].filter(Boolean);
  }

  /** The planned-against-actual bar and its words. */
  private planBar(root: HTMLElement, line: { share: number | null; text: string }): void {
    const over = (line.share ?? 0) > 1;
    const est = root.createDiv({ cls: "brewin-focus-estimate" + (over ? " is-over" : "") });
    if (line.share != null) {
      const bar = est.createDiv({ cls: "brewin-focus-bar" });
      bar.createDiv({ cls: "brewin-focus-bar-fill" }).setCssStyles({ width: `${Math.min(100, Math.round(line.share * 100))}%` });
    }
    est.createDiv({ cls: "brewin-focus-estimate-text", text: line.text });
  }

  private button(parent: HTMLElement, text: string, cls: string, run: () => unknown): HTMLButtonElement {
    // A key for focus to come back to after a redraw — Start, Resume and Pause are the same place.
    const key = /Pause|Start|Resume/.test(text) ? "clock" : text;
    const b = parent.createEl("button", { text, cls: `brewin-focus-btn ${cls}`.trim(), attr: { "data-focus": key } });
    // Busy, not disabled: a disabled button drops the keyboard focus, which the redraw then can't restore.
    let busy = false;
    b.addEventListener("click", () => runAsync(async () => {
      if (busy) return;
      busy = true;
      b.setAttr("aria-disabled", "true");
      try {
        await run();
      } finally {
        busy = false;
        b.removeAttribute("aria-disabled");
      }
    }));
    return b;
  }

  /** The note behind it, in a tab of its own beside this one: the window and its clock stay put. */
  private openNote(): void {
    const file = this.app.vault.getAbstractFileByPath(this.path);
    if (!(file instanceof TFile)) return;
    void this.app.workspace.getLeaf("tab").openFile(file);
  }

  private addTime(): void {
    new PromptModal(this.app, {
      title: "Add time",
      body: "A time today, like 14:05–14:47 — or how long, like 45m or 1h 30m, ending now.",
      placeholder: "45m",
      cta: "Add",
      onSubmit: (text) => runAsync(async () => {
        const span = parseManualSession(text, todayISO(), Date.now());
        if (!span) return void new Notice("Couldn't read that — try 14:05–14:47, or 45m.");
        await this.plugin.timer.addSession(this.path, span[0], span[1]);
      }),
    }).open();
  }

  private editSession(s: TimeSession): void {
    new PromptModal(this.app, {
      title: `Change ${s.day === todayISO() ? "today's" : dayLabel(s.day)} session`,
      body: "Its start and end, like 14:05–14:47 — or how long it was, like 45m, ending when it did.",
      initial: `${hm(s.start)}–${hm(s.end)}`,
      cta: "Save",
      onSubmit: (text) => runAsync(async () => {
        const span = parseManualSession(text, s.day, s.end);
        if (!span) return void new Notice("Couldn't read that — try 14:05–14:47, or 45m.");
        await this.plugin.timer.editSession(this.path, s.raw, span[0], span[1]);
      }),
    }).open();
  }

  private deleteSession(s: TimeSession): void {
    new ConfirmModal(this.app, {
      title: "Delete this session?",
      danger: true,
      body: `${s.day === todayISO() ? "Today" : dayLabel(s.day)}, ${hm(s.start)}–${hm(s.end)} (${minutesText(s.minutes)}).`,
      cta: "Delete",
      onConfirm: () => void this.plugin.timer.deleteSession(this.path, s.raw),
    }).open();
  }
}

/** "The timer is still running" — stay is the default; leaving keeps the clock going. */
class LeaveModal extends Modal {
  constructor(app: App, private taskTitle: string, private onLeave: () => void) {
    super(app);
  }

  onOpen(): void {
    this.modalEl.addClass("brewin-planner-window");
    const { contentEl } = this;
    this.modalEl.addClass("brewin-focus-leave");
    contentEl.createEl("h3", { text: "The timer is still running" });
    contentEl.createEl("p", { text: `Stay focused on “${this.taskTitle}”? If you leave, the clock keeps going and a small timer stays on screen to bring you back.` });
    const btns = contentEl.createDiv({ cls: "brewin-capture-buttons" });
    const leave = btns.createEl("button", { text: "Leave — keep timing" });
    const stay = btns.createEl("button", { text: "Stay", cls: "mod-cta" });
    stay.addEventListener("click", () => this.close());
    leave.addEventListener("click", () => {
      this.close();
      this.onLeave();
    });
    window.setTimeout(() => stay.focus(), 0);
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
