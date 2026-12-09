// The focus timer: one clock at a time, on one task, event or project. It lives on that note
// (`timer_started:`), so it survives Obsidian closing, a phone sleeping, and shows on another device
// after a sync; and every stopped session is logged there (`time_log:`, `time_spent:`). Sessions show
// on the calendar as a layer drawn from those logs (tracking.ts), not as notes of their own — the
// Focus event notes made before 1.78 stay, and the layer leaves their sessions to them.
// The maths is in timeTrack.ts and tracking.ts.

import { Notice, TFile } from "obsidian";
import type BrewinTasksPlugin from "./main";
import { formatSession, formatStarted, parseTimeLog, PomodoroSettings, sessionMinutes, totalMinutes, workStretches } from "./timeTrack";
import { todayISO } from "./dates";
import { Task } from "./types";
import { completionRefusal } from "./status";
import { runningClock } from "./tracking";

/** Long enough for our own write to reach the metadata cache before the cache is trusted again. */
const OWN_WRITE_MS = 3000;

const asList = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : v == null || v === "" ? [] : [String(v)]);

export class TimeTracker {
  private run: { path: string; start: number } | null = null;
  private listeners = new Set<() => void>();
  /** Until then, the cache may still hold what we just overwrote — `reload` leaves the clock alone. */
  private ownWriteUntil = 0;

  constructor(private plugin: BrewinTasksPlugin) {}

  /** The running clock, if any: which note, and since when (epoch ms). */
  get running(): { path: string; start: number } | null {
    return this.run;
  }

  isRunning(path?: string): boolean {
    return !!this.run && (path === undefined || this.run.path === path);
  }

  elapsed(now = Date.now()): number {
    return this.run ? now - this.run.start : 0;
  }

  /** Told whenever the clock starts or stops, here or (after a sync) elsewhere. */
  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private changed(): void {
    for (const fn of this.listeners) fn();
  }

  /**
   * Read the clock from the notes: one left running before Obsidian closed, or started on another
   * device. With two running (two devices, one sync apart), the later one is shown.
   */
  reload(): void {
    if (Date.now() < this.ownWriteUntil) return;
    const next = runningClock(this.plugin.trackables());
    if (next?.path === this.run?.path && next?.start === this.run?.start) return;
    this.run = next;
    this.changed();
  }

  /** Start timing a task, event or project. Another clock is paused (and logged) first: one at a time. */
  async start(path: string): Promise<void> {
    if (this.run?.path === path) return;
    if (this.run) {
      const other = this.plugin.trackable(this.run.path)?.title ?? "the other one";
      const min = await this.pause();
      new Notice(min ? `Paused “${other}” — ${min} min logged.` : `Paused “${other}”.`);
    }
    const start = Date.now();
    this.run = { path, start };
    this.changed();
    await this.write(path, (fm) => {
      fm.timer_started = formatStarted(start);
    });
  }

  /** The Pomodoro rounds, when the clock runs in them. */
  pomodoro(): PomodoroSettings | null {
    const s = this.plugin.settings;
    return s.pomodoro ? { work: s.pomodoroWork, short: s.pomodoroShort, long: s.pomodoroLong, every: s.pomodoroEvery } : null;
  }

  /** Stop the clock and log the session — in Pomodoro rounds, each stretch of work. Returns the minutes logged. */
  async pause(): Promise<number> {
    const run = this.run;
    if (!run) return 0;
    this.run = null;
    this.changed();
    const end = Date.now();
    const pom = this.pomodoro();
    const stretches = (pom ? workStretches(run.start, end, pom) : [[run.start, end]]).filter(([s, e]) => sessionMinutes(s, e) > 0);
    const lines = stretches.map(([s, e]) => formatSession(s, e));
    await this.write(run.path, (fm) => {
      delete fm.timer_started;
      for (const line of lines) appendSession(fm, line);
    });
    return stretches.reduce((n, [s, e]) => n + sessionMinutes(s, e), 0);
  }

  /** Stop the clock if it's on this task, then tick the task done. Returns why not, if it can't be. */
  async finish(task: Task): Promise<string | null> {
    if (this.run?.path === task.path) await this.pause();
    const fresh = this.plugin.store.getByPath(task.path) ?? task;
    const res = await this.plugin.store.complete(fresh);
    if (res.ok) return null;
    return completionRefusal(res);
  }

  /** Log time worked without the clock — typed in the focus window. */
  async addSession(path: string, start: number, end: number): Promise<void> {
    const line = formatSession(start, end);
    await this.write(path, (fm) => appendSession(fm, line));
  }

  /** Change a logged session's times. A Focus note filed for it before 1.78 goes; the layer shows it now. */
  async editSession(path: string, old: string, start: number, end: number): Promise<void> {
    const line = formatSession(start, end);
    await this.write(path, (fm) => {
      const log = asList(fm.time_log).map((l) => (l.trim() === old ? line : l));
      setLog(fm, log);
    });
    await this.unfileSession(path, old);
  }

  /** Remove a logged session, and a Focus note filed for it before 1.78. */
  async deleteSession(path: string, line: string): Promise<void> {
    await this.write(path, (fm) => setLog(fm, asList(fm.time_log).filter((l) => l.trim() !== line)));
    await this.unfileSession(path, line);
  }

  private async write(path: string, fn: (fm: Record<string, unknown>) => void): Promise<void> {
    const file = this.plugin.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return;
    this.ownWriteUntil = Date.now() + OWN_WRITE_MS;
    await this.plugin.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
      fn(fm);
      fm.modified = todayISO();
    });
  }

  private async unfileSession(path: string, line: string): Promise<void> {
    for (const file of this.plugin.events.sessionEvents(path, line)) await this.plugin.app.fileManager.trashFile(file);
  }
}

function setLog(fm: Record<string, unknown>, log: string[]): void {
  if (log.length) {
    fm.time_log = log;
    fm.time_spent = totalMinutes(parseTimeLog(log));
  } else {
    delete fm.time_log;
    delete fm.time_spent;
  }
}

function appendSession(fm: Record<string, unknown>, line: string): void {
  setLog(fm, [...asList(fm.time_log), line]);
}
