// The Schedule window: one place to put a task or a step on the calendar, all day or at a time.

import { App, FuzzySuggestModal, Modal, Notice } from "obsidian";
import type BrewinTasksPlugin from "./main";
import { isSubmitKey } from "./a11y";
import { freeGapsToday } from "./autoSchedule";
import { pickDate } from "./datePicker";
import { addMinutesHM, shiftISO, shortDate, todayISO } from "./dates";
import { planWindow } from "./dayLoad";
import { plainText } from "./projects";
import { ProjectTask, ProjectTaskSource } from "./projectTasks";
import { runAsync } from "./runAsync";
import { parseWhen } from "./scheduleText";
import { minutesOfDay } from "./dates";
import { Task } from "./types";

export type Schedulable = { task: Task } | { step: ProjectTask };

const LENGTHS: [string, number][] = [["15m", 15], ["30m", 30], ["1h", 60], ["2h", 120]];

const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const nameOf = (s: Schedulable) => ("task" in s ? s.task.title : plainText(s.step.text) || "(untitled step)");

export class ScheduleModal extends Modal {
  private day: string;
  private endDay: string | null;
  private timed: boolean;
  private start: string;
  private end: string;
  private typed = "";
  private body!: HTMLElement;
  private timesBox!: HTMLElement;
  /** A repeating task or one with fixed times: only its day is this window's to change. */
  private readonly repeats: boolean;
  private readonly slotted: boolean;

  constructor(private plugin: BrewinTasksPlugin, private what: Schedulable, private onDone: () => void) {
    super(plugin.app);
    const w = "task" in what ? what.task : what.step;
    this.repeats = "task" in what && !!what.task.recurrence;
    this.slotted = "task" in what && !!what.task.times?.length;
    this.day = w.scheduled ?? todayISO();
    this.endDay = w.scheduled ? (w.endDate ?? null) : null;
    this.timed = !!w.startTime;
    this.start = w.startTime ?? "09:00";
    const usual = ("task" in what && what.task.estimate) || plugin.settings.defaultTaskMinutes || 60;
    this.end = w.endTime ?? addMinutesHM(this.start, usual);
  }

  onOpen(): void {
    this.modalEl.addClass("brewin-planner-window", "brewin-schedule-modal");
    const { contentEl } = this;
    contentEl.createEl("h3", { text: "Schedule" });
    contentEl.createDiv({ cls: "brewin-schedule-name", text: nameOf(this.what) });

    const type = contentEl.createEl("input", { type: "text", cls: "brewin-schedule-type", attr: { placeholder: "Type it: fri 2-4pm, mon all day, 12-14 jan", "aria-label": "Type when" } });
    type.addEventListener("input", () => {
      this.typed = type.value;
      this.readTyped();
      this.paint();
    });
    type.addEventListener("keydown", (e) => {
      if (!isSubmitKey(e)) return;
      e.preventDefault();
      this.save();
    });

    this.body = contentEl.createDiv();
    this.paint();

    const btns = contentEl.createDiv({ cls: "brewin-capture-buttons" });
    const has = "task" in this.what ? this.what.task.scheduled : this.what.step.scheduled;
    if (has) btns.createEl("button", { text: "Take off" }).addEventListener("click", () => this.takeOff());
    btns.createEl("button", { text: "Cancel" }).addEventListener("click", () => this.close());
    btns.createEl("button", { text: "Save", cls: "mod-cta" }).addEventListener("click", () => this.save());
  }

  private readTyped(): void {
    const w = parseWhen(this.typed, todayISO());
    if (!w) return;
    if (w.date) {
      this.day = w.date;
      this.endDay = this.repeats || this.slotted ? null : w.endDate;
    }
    if (w.allDay) this.timed = false;
    else if (w.startTime && !this.slotted) {
      const length = this.length();
      this.timed = true;
      this.start = w.startTime;
      this.end = w.endTime ?? addMinutesHM(w.startTime, length);
    }
  }

  private length(): number {
    const a = minutesOfDay(this.start) ?? 0;
    const b = minutesOfDay(this.end) ?? a;
    return b > a ? b - a : 60;
  }

  private setStart(start: string): void {
    const length = this.length();
    this.start = start;
    this.end = addMinutesHM(start, length);
  }

  private chip(parent: HTMLElement, text: string, on: boolean, run: () => void, label?: string): void {
    const b = parent.createEl("button", { cls: "brewin-chip" + (on ? " brewin-chip-set" : ""), text, attr: { "aria-pressed": String(on) } });
    if (label) b.setAttr("aria-label", label);
    b.addEventListener("click", () => {
      run();
      this.paint();
    });
  }

  /** A day task spread over several days is all day; a step repeats its time on each of them. */
  private get spanOnly(): boolean {
    return "task" in this.what && !!this.endDay;
  }

  private paint(): void {
    const el = this.body;
    el.empty();
    const today = todayISO();
    const weekday = new Date(`${today}T12:00:00Z`).getUTCDay();
    const on = (n: number) => shiftISO(today, n) ?? today;
    const days: [string, string][] = [
      ["Today", today],
      ["Tomorrow", on(1)],
      ["Saturday", on((6 - weekday + 7) % 7 || 7)],
      ["Monday", on((1 - weekday + 7) % 7 || 7)],
    ];
    const dayRow = el.createDiv({ cls: "brewin-schedule-chips" });
    const seen = new Set<string>();
    for (const [label, iso] of days) {
      if (seen.has(iso)) continue;
      seen.add(iso);
      this.chip(dayRow, label, this.day === iso, () => this.setDay(iso));
    }
    const other = !seen.has(this.day);
    const pick = dayRow.createEl("button", { cls: "brewin-chip" + (other ? " brewin-chip-set" : ""), text: other ? shortDate(this.day) : "Pick a day…" });
    pick.addEventListener("click", () => runAsync(async () => {
      const r = await pickDate(this.app, this.day, this.plugin.settings.firstDayOfWeek, { selectedLabel: "Scheduled" });
      if (r) this.setDay(r);
      this.paint();
    }));
    if (!this.repeats && !this.slotted) {
      const until = dayRow.createEl("button", { cls: "brewin-chip" + (this.endDay ? " brewin-chip-set" : ""), text: this.endDay ? `to ${shortDate(this.endDay)}` : "Until…" });
      until.addEventListener("click", () => runAsync(async () => {
        const r = await pickDate(this.app, this.endDay ?? this.day, this.plugin.settings.firstDayOfWeek, { selectedLabel: "Last day" });
        if (r !== undefined) this.endDay = r && r > this.day ? r : null;
        this.paint();
      }));
    }

    if (this.slotted) return void el.createDiv({ cls: "brewin-capture-hint", text: "This task has fixed times; edit them in the task window." });
    if (this.spanOnly) return void el.createDiv({ cls: "brewin-capture-hint", text: "Over several days it is all day." });

    const mode = el.createDiv({ cls: "brewin-schedule-chips" });
    this.chip(mode, "All day", !this.timed, () => (this.timed = false));
    this.chip(mode, "At a time", this.timed, () => (this.timed = true));
    if (!this.timed) return;

    const times = el.createDiv({ cls: "brewin-schedule-times" });
    const from = times.createEl("input", { type: "time", attr: { "aria-label": "Starts" } });
    from.value = this.start;
    times.createSpan({ text: "to" });
    const to = times.createEl("input", { type: "time", attr: { "aria-label": "Ends" } });
    to.value = this.end;
    from.addEventListener("change", () => {
      if (!from.value) return;
      this.setStart(from.value);
      this.paint();
    });
    to.addEventListener("change", () => {
      if (to.value) this.end = to.value;
      this.paint();
    });

    const lengths = el.createDiv({ cls: "brewin-schedule-chips" });
    for (const [label, mins] of LENGTHS) this.chip(lengths, label, this.length() === mins, () => (this.end = addMinutesHM(this.start, mins)));

    this.timesBox = el.createDiv();
    const box = this.timesBox;
    runAsync(() => this.paintDay(box));
  }

  /** The day's free time as chips, and what the chosen block runs into. */
  private async paintDay(box: HTMLElement): Promise<void> {
    const items = await this.plugin.calendarItems(this.day, this.day);
    if (box !== this.timesBox || !box.isConnected) return;
    const path = "task" in this.what ? this.what.task.path : this.what.step.projectPath;
    const line = "step" in this.what ? this.what.step.line : undefined;
    const busy: [number, number][] = [];
    const taken: { title: string; a: number; b: number }[] = [];
    for (const it of items) {
      if (it.date !== this.day || it.allDay || it.done || (it.path === path && it.line === line)) continue;
      const a = minutesOfDay(it.start);
      const b = minutesOfDay(it.end);
      if (a == null || b == null || b <= a) continue;
      busy.push([a, b]);
      taken.push({ title: it.title, a, b });
    }
    const s = this.plugin.settings;
    const w = planWindow(s.autoScheduleStart, s.autoScheduleEnd);
    const length = this.length();
    const now = new Date();
    const from = this.day === todayISO() ? Math.max(w.from, Math.ceil((now.getHours() * 60 + now.getMinutes()) / 15) * 15) : w.from;
    const gaps = freeGapsToday(busy, from, w.to, Math.min(length, 15)).slice(0, 4);
    box.empty();
    if (gaps.length) {
      const row = box.createDiv({ cls: "brewin-schedule-chips" });
      row.createSpan({ cls: "brewin-schedule-label", text: "Free" });
      for (const [a, b] of gaps) this.chip(row, `${hm(a)}–${hm(b)}`, false, () => this.setStart(hm(a)), `Free ${hm(a)} to ${hm(b)}: start at ${hm(a)}`);
    } else box.createDiv({ cls: "brewin-capture-hint", text: `Nothing free between ${hm(w.from)} and ${hm(w.to)}.` });
    const a = minutesOfDay(this.start) ?? 0;
    const hit = taken.find((t) => a < t.b && a + length > t.a);
    if (hit) box.createDiv({ cls: "brewin-schedule-clash", text: `⚠ Overlaps ${hit.title} (${hm(hit.a)}–${hm(hit.b)})` });
  }

  private setDay(iso: string): void {
    const span = this.endDay ? Math.round((Date.parse(this.endDay) - Date.parse(this.day)) / 86400000) : 0;
    this.day = iso;
    this.endDay = span > 0 ? shiftISO(iso, span) : null;
  }

  private save(): void {
    if (this.typed.trim() && !parseWhen(this.typed, todayISO())) return void new Notice(`“${this.typed.trim()}” isn't a day or a time I can read.`);
    const timed = this.timed && !this.spanOnly && !this.slotted;
    if (timed && (minutesOfDay(this.end) ?? 0) <= (minutesOfDay(this.start) ?? 0)) return void new Notice("The end time needs to be after the start.");
    const startTime = timed ? this.start : null;
    const endTime = timed ? this.end : null;
    const range = this.endDay ? `${shortDate(this.day)} to ${shortDate(this.endDay)}` : shortDate(this.day);
    this.write(
      { scheduled: this.day, endDate: this.endDay, ...(this.slotted ? {} : { startTime, endTime }) },
      `“${nameOf(this.what)}” → ${range}${startTime ? `, ${startTime}–${endTime}` : ""}`
    );
  }

  private takeOff(): void {
    this.write({ scheduled: null, endDate: null, startTime: null, endTime: null }, `“${nameOf(this.what)}” is off the calendar`);
  }

  private write(f: { scheduled: string | null; endDate: string | null; startTime?: string | null; endTime?: string | null }, message: string): void {
    this.close();
    const what = this.what;
    runAsync(async () => {
      await this.plugin.act(async () => {
        if ("task" in what) {
          await this.plugin.store.updateFields(what.task, f);
          return message;
        }
        const src = new ProjectTaskSource(this.app, this.plugin.settings);
        const ok = await src.schedule(what.step, { startTime: null, endTime: null, ...f });
        return ok ? message : "That line has changed since it was read, so it was left as it is.";
      });
      this.onDone();
    });
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

/** "Schedule a task…": every open task and step, then the window. */
class SchedulePicker extends FuzzySuggestModal<Schedulable> {
  constructor(app: App, private list: Schedulable[], private pick: (s: Schedulable) => void) {
    super(app);
    this.setPlaceholder("Schedule which task or step?");
  }
  getItems(): Schedulable[] {
    return this.list;
  }
  getItemText(s: Schedulable): string {
    const w = "task" in s ? s.task : s.step;
    const where = "step" in s ? ` · ${s.step.projectName}` : "";
    return `${nameOf(s)}${where}${w.scheduled ? ` · ${shortDate(w.scheduled)}` : ""}`;
  }
  onChooseItem(s: Schedulable): void {
    this.pick(s);
  }
}

/** Every open task and step, the undated first. */
export async function openSchedulePicker(plugin: BrewinTasksPlugin, pick: (s: Schedulable) => void, only: (s: Schedulable) => boolean = () => true): Promise<void> {
  const tasks: Schedulable[] = plugin.store.getTasks().filter((t) => t.status !== "done").map((task) => ({ task }));
  const steps = [...(await new ProjectTaskSource(plugin.app, plugin.settings).getProjectTasks(true)), ...(await plugin.noteTasks())];
  const all: Schedulable[] = [...tasks, ...steps.map((step) => ({ step }))].filter(only);
  const dated = (s: Schedulable) => Number(!!("task" in s ? s.task : s.step).scheduled);
  all.sort((a, b) => dated(a) - dated(b));
  new SchedulePicker(plugin.app, all, pick).open();
}
