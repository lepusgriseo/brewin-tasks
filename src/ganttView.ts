// The Gantt chart: one row per task and step, grouped under its project's milestones. Drag a bar to
// move it, its right end to make it longer; tap it for the Schedule window; link one to another to
// say it waits for it. A project's page shows one project; the Projects timeline shows them all, each
// folded to a line until opened.

import { Menu, Notice, Platform, setIcon, TFile } from "obsidian";
import type BrewinTasksPlugin from "./main";
import { pressable } from "./a11y";
import { ConfirmModal } from "./confirmModal";
import { wouldCreateDependencyCycle } from "./dependencies";
import { shortDate, todayISO } from "./dates";
import { attachLongPressDrag, hapticTick } from "./dragHandle";
import { ganttAt, ganttClash, ganttDrag, ganttGroups, GanttItem, ganttPath, GanttRange, ganttRange, GanttZoom } from "./gantt";
import { lineAsTask, parseInlineTask } from "./inlineTask";
import { forgetNoteTasks } from "./noteTasks";
import { parentLinkpath, toWikilink } from "./task";
import { writeText } from "./undo";
import { Milestone } from "./milestones";
import { plainText } from "./projects";
import { ProjectTask, ProjectTaskSource } from "./projectTasks";
import { runAsync } from "./runAsync";
import { Schedulable } from "./scheduleModal";
import { Task } from "./types";

interface Row extends GanttItem {
  done: boolean;
  /** Null for a finished step, which is only shown. */
  what: Schedulable | null;
}

/** One project's share of a chart. */
export interface GanttSection {
  path: string;
  name: string;
  tasks: Task[];
  steps: ProjectTask[];
  doneTasks: Task[];
  milestones: Milestone[];
  started: string | null;
  due: string | null;
}

export interface GanttOptions {
  plugin: BrewinTasksPlugin;
  sections: GanttSection[];
  /** All projects: each has a line of its own that opens and closes. */
  overview: boolean;
  openTask: (task: Task) => void;
  openProject: (path: string) => void;
  redraw: () => void;
}

/** Where each chart was scrolled to, which projects are open, and where finished work is showing. */
const scrolled = new Map<string, number>();
const unfolded = new Set<string>();
const showDone = new Set<string>();
/** A click that ends a drag is not a tap. */
let draggedAt = 0;
/** Linking by tapping: the chart it is on, and the row picked first. */
let linking: { chart: string; first: string | null } | null = null;

const chartKey = (o: GanttOptions) => (o.overview ? "*" : (o.sections[0]?.path ?? ""));

const taskRow = (task: Task): Row => ({ key: `task:${task.path}`, label: task.title, scheduled: task.scheduled, endDate: task.endDate, due: task.due, done: task.status === "done", what: { task } });

interface Drawn {
  row: Row;
  el: HTMLElement;
  track: HTMLElement;
  left: number;
  right: number;
}

const stepRow = (step: ProjectTask): Row => ({ key: `step:${step.projectPath}:${step.line}`, label: plainText(step.text), scheduled: step.scheduled, endDate: step.endDate ?? null, due: step.due, done: false, what: { step } });

/** A row that can wait for another, or be waited for. */
const linkable = (row: Row) => !row.done && !!row.scheduled && !!row.what && !("task" in row.what && row.what.task.recurrence);

export async function renderGantt(root: HTMLElement, o: GanttOptions): Promise<void> {
  const box = root.createDiv({ cls: "brewin-gantt-box" });
  const today = todayISO();
  const chart = chartKey(o);
  const single = o.overview ? null : o.sections[0];
  const done = single ? [...single.doneTasks.map(taskRow), ...(await doneSteps(o, single.path))].filter((r) => r.scheduled || r.due) : [];
  if (!box.isConnected) return;
  const showing = !!single && showDone.has(single.path);

  const sections = o.sections.map((s) => ({
    s,
    open: !o.overview || unfolded.has(s.path),
    rows: [...s.tasks.map(taskRow), ...s.steps.filter((x) => x.text).map(stepRow), ...(showing ? done : [])],
  }));
  const zoom: GanttZoom = o.plugin.settings.ganttZoom;
  // A project's own start and deadline count towards the range on the all-projects chart.
  const spans: Row[] = o.overview ? o.sections.map((s) => ({ key: s.path, label: s.name, scheduled: s.started, endDate: null, due: s.due, done: false, what: null })) : [];
  const range = ganttRange([...spans, ...sections.flatMap((x) => x.rows)], o.sections.flatMap((s) => s.milestones), today, zoom);
  const px = range.dayPx;

  const bar = box.createDiv({ cls: "brewin-gantt-controls" });
  for (const [value, label] of [["day", "Days"], ["week", "Weeks"], ["month", "Months"]] as const) {
    const b = bar.createEl("button", { cls: "brewin-chip" + (zoom === value ? " brewin-chip-set" : ""), text: label, attr: { "aria-pressed": String(zoom === value), "data-focus": `zoom:${value}` } });
    b.addEventListener("click", () => runAsync(async () => {
      o.plugin.settings.ganttZoom = value;
      scrolled.delete(chart);
      await o.plugin.saveSettings();
      o.redraw();
    }));
  }
  if (single && done.length) {
    const b = bar.createEl("button", { cls: "brewin-chip" + (showing ? " brewin-chip-set" : ""), text: `Done ${done.length}`, attr: { "aria-pressed": String(showing), "data-focus": "gantt:done" } });
    b.addEventListener("click", () => {
      if (showing) showDone.delete(single.path);
      else showDone.add(single.path);
      o.redraw();
    });
  }
  const isLinking = linking?.chart === chart;
  if (isLinking || sections.filter((x) => x.open).flatMap((x) => x.rows).filter(linkable).length > 1) {
    const b = bar.createEl("button", { cls: "brewin-chip" + (isLinking ? " brewin-chip-set" : ""), text: isLinking ? "Cancel linking" : "Link", attr: { "aria-pressed": String(isLinking), "data-focus": "gantt:link" } });
    b.addEventListener("click", () => {
      linking = isLinking ? null : { chart, first: null };
      o.redraw();
    });
  }
  if (isLinking) box.createDiv({ cls: "brewin-gantt-hint", text: linking!.first ? "Now tap the one that waits for it." : "Tap the one that has to finish first." });

  const drawn = new Map<string, Drawn>();
  const undated: Row[] = [];
  const anyRows = o.overview ? sections.length > 0 : sections.some((x) => x.rows.some((r) => r.scheduled || r.due)) || !!single?.milestones.length;
  if (anyRows) {
    const wrap = box.createDiv({ cls: `brewin-gantt is-${zoom}` });
    const grid = wrap.createDiv({ cls: "brewin-gantt-grid" });
    grid.style.setProperty("--gantt-width", `${range.days * px}px`);
    const line = (cls: string, name: string) => {
      const r = grid.createDiv({ cls: `brewin-gantt-row ${cls}` });
      return { name: r.createDiv({ cls: "brewin-gantt-name", text: name }), track: r.createDiv({ cls: "brewin-gantt-track" }) };
    };
    const head = line("is-head", "");
    for (const t of range.ticks) head.track.createDiv({ cls: "brewin-gantt-tick", text: t.label }).style.left = `${t.at * px}px`;
    const todayLine = (track: HTMLElement) => (track.createDiv({ cls: "brewin-gantt-today" }).style.left = `${range.today * px + px / 2}px`);
    const diamond = (track: HTMLElement, m: Milestone) => {
      const mark = track.createDiv({ cls: "brewin-gantt-diamond" + (m.date < today ? " is-past" : ""), attr: { title: `${m.label} · ${shortDate(m.date)}` } });
      mark.style.left = `${ganttAt(range, m.date) * px + px / 2}px`;
    };
    for (const { s, open: isOpen, rows } of sections) {
      const { groups, undated: none } = ganttGroups(rows, isOpen ? s.milestones : []);
      if (isOpen) undated.push(...none);
      if (o.overview) projectLine(o, line("is-project" + (isOpen ? " is-open" : ""), ""), s, rows, isOpen, range, todayLine, diamond);
      if (!isOpen) continue;
      for (const group of groups) {
        const m = group.milestone;
        if (m) {
          const { track } = line("is-milestone", `◆ ${m.label}`);
          todayLine(track);
          diamond(track, m);
        }
        for (const row of group.items) {
          const { name, track } = line(row.done ? "is-done" : "", "");
          todayLine(track);
          const title = pressable(name.createSpan({ cls: "brewin-task-link", text: row.label, attr: { "data-focus": `gantt:${row.key}` } }));
          title.addEventListener("click", () => open(o, row));
          if (row.due) {
            const late = !row.done && row.due < today;
            const due = track.createDiv({ cls: "brewin-gantt-due" + (late ? " is-overdue" : ""), text: "⚑", attr: { title: `Due ${shortDate(row.due)}` } });
            due.style.left = `${ganttAt(range, row.due) * px}px`;
            due.style.width = `${px}px`;
          }
          if (!row.scheduled) continue;
          const el = drawBar(o, track, row, row.scheduled, range, today, drawn);
          const end = row.endDate && row.endDate > row.scheduled ? row.endDate : row.scheduled;
          drawn.set(row.key, { row, el, track, left: ganttAt(range, row.scheduled) * px, right: (ganttAt(range, end) + 1) * px });
        }
      }
    }
    wrap.addEventListener("scroll", () => scrolled.set(chart, wrap.scrollLeft), { passive: true });
    window.requestAnimationFrame(() => {
      drawLinks(o, grid, drawn);
      wrap.scrollLeft = scrolled.get(chart) ?? Math.max(0, range.today * px - px * 3);
    });
  } else box.createDiv({ cls: "brewin-empty", text: o.overview ? "No active or waiting projects." : "Nothing has a date yet. Schedule something below and it appears here." });

  if (undated.length) {
    box.createDiv({ cls: "brewin-gantt-undated-head", text: `No date yet · ${undated.length}` });
    for (const row of undated) {
      const r = box.createDiv({ cls: "brewin-gantt-undated" });
      const title = pressable(r.createSpan({ cls: "brewin-task-link", text: row.label }));
      title.addEventListener("click", () => open(o, row));
      const b = r.createEl("button", { cls: "brewin-chip", text: "Schedule", attr: { "aria-label": `Schedule “${row.label}”`, "data-focus": `schedule:${row.key}` } });
      b.addEventListener("click", () => schedule(o, row));
    }
  }
}

/** A project's own line on the all-projects chart: start to deadline, with its work marked while folded. */
function projectLine(
  o: GanttOptions,
  { name, track }: { name: HTMLElement; track: HTMLElement },
  s: GanttSection,
  rows: Row[],
  isOpen: boolean,
  range: GanttRange,
  todayLine: (track: HTMLElement) => void,
  diamond: (track: HTMLElement, m: Milestone) => void
): void {
  const px = range.dayPx;
  const today = todayISO();
  const fold = name.createEl("button", { cls: "brewin-gantt-fold", attr: { "aria-expanded": String(isOpen), "aria-label": `${isOpen ? "Close" : "Open"} ${s.name}`, "data-focus": `gantt:fold:${s.path}` } });
  setIcon(fold, isOpen ? "chevron-down" : "chevron-right");
  fold.addEventListener("click", () => {
    if (isOpen) unfolded.delete(s.path);
    else unfolded.add(s.path);
    o.redraw();
  });
  const title = pressable(name.createSpan({ cls: "brewin-task-link", text: s.name }), { label: `${s.name} — show the project` });
  title.addEventListener("click", () => o.openProject(s.path));
  todayLine(track);
  if (s.started || s.due) {
    const from = s.started ? ganttAt(range, s.started) : range.today;
    const to = s.due ? ganttAt(range, s.due) : Math.max(from, range.today);
    const span = track.createDiv({
      cls: "brewin-gantt-span" + (s.started ? "" : " open-start") + (s.due ? "" : " open-end") + (s.due && s.due < today ? " is-overdue" : ""),
      attr: { title: `${s.started ? `Started ${shortDate(s.started)}` : "No start date"} · ${s.due ? `deadline ${shortDate(s.due)}` : "no deadline"}` },
    });
    span.style.left = `${Math.min(from, to) * px}px`;
    span.style.width = `${(Math.abs(to - from) + 1) * px}px`;
  }
  if (isOpen) return;
  for (const row of rows) {
    const day = row.scheduled ?? row.due;
    if (day) track.createDiv({ cls: "brewin-gantt-mark", attr: { title: `${row.label} · ${shortDate(day)}` } }).style.left = `${ganttAt(range, day) * px + px / 2}px`;
  }
  for (const m of s.milestones) diamond(track, m);
}

/** The lines between a task and the ones it waits for, where both have a bar on the chart. */
function drawLinks(o: GanttOptions, grid: HTMLElement, drawn: Map<string, Drawn>): void {
  if (!grid.isConnected) return;
  const svg = grid.createSvg("svg", { cls: "brewin-gantt-links" });
  const mid = (d: Drawn) => d.track.parentElement!.offsetTop + d.track.parentElement!.offsetHeight / 2;
  for (const after of drawn.values()) {
    if (!after.row.what || !("task" in after.row.what)) continue;
    const task = after.row.what.task;
    for (const path of task.dependsOnPaths) {
      const before = drawn.get(`task:${path}`);
      if (!before) continue;
      const d = ganttPath(before.track.offsetLeft + before.right, mid(before), after.track.offsetLeft + after.left, mid(after));
      const clash = ganttClash(before.row, after.row);
      const words = `“${after.row.label}” waits for “${before.row.label}”`;
      svg.createSvg("path", { cls: clash ? ["brewin-gantt-link", "is-clash"] : "brewin-gantt-link", attr: { d } });
      const hit = svg.createSvg("path", { cls: "brewin-gantt-link-hit", attr: { d } });
      hit.createSvg("title").textContent = clash ? `${words}, but starts before it ends` : words;
      hit.addEventListener("click", (e) => {
        const menu = new Menu();
        menu.addItem((i) => i.setTitle(`Remove: ${words}`).setIcon("unlink").onClick(() => void unlink(o, task, path, words)));
        menu.showAtMouseEvent(e);
      });
    }
  }
}

async function unlink(o: GanttOptions, task: Task, path: string, words: string): Promise<void> {
  const dest = (link: string) => o.plugin.app.metadataCache.getFirstLinkpathDest(parentLinkpath(link) ?? link, task.path)?.path;
  await o.plugin.act(async () => {
    await o.plugin.store.updateFields(task, { dependsOn: task.dependsOn.filter((l) => dest(l) !== path) });
    return `No longer: ${words}`;
  });
  o.redraw();
}

/** `after` waits for `before`. A step is made a task note first: its line can't hold the link. */
function link(o: GanttOptions, before: Row, after: Row): void {
  if (before.key === after.key || !before.what || !after.what) return;
  const all = o.plugin.store.getTasks();
  if ("task" in before.what && "task" in after.what) {
    if (after.what.task.dependsOnPaths.includes(before.what.task.path)) return void new Notice("Those two are linked already.");
    if (wouldCreateDependencyCycle(all, after.what.task, before.what.task.path)) return void new Notice(`“${before.label}” already waits for “${after.label}”.`);
  }
  const steps = [before, after].filter((r) => r.what && "step" in r.what);
  const run = () => runAsync(async () => {
    await o.plugin.act(async () => {
      const first = "task" in before.what! ? before.what.task.path : (await toTask(o, before.what!.step))?.path;
      if (!first) return "That line has changed since it was read, so nothing was linked.";
      const wikilink = toWikilink(first.split("/").pop()!.replace(/\.md$/, ""));
      if ("task" in after.what!) await o.plugin.store.updateFields(after.what.task, { dependsOn: [...after.what.task.dependsOn, wikilink] });
      else if (!(await toTask(o, after.what!.step, wikilink))) return "That line has changed since it was read, so nothing was linked.";
      return `“${after.label}” waits for “${before.label}”`;
    });
    o.redraw();
  });
  if (!steps.length) return run();
  new ConfirmModal(o.plugin.app, {
    title: steps.length > 1 ? "Make these two steps tasks?" : "Make this step a task?",
    body: `A link needs a task note. ${steps.map((r) => `“${r.label}”`).join(" and ")} will become ${steps.length > 1 ? "task notes" : "a task note"}; the line in the project note turns into a link to it.`,
    cta: "Make it and link",
    onConfirm: run,
  }).open();
}

/** A step as a task note of its project, its line now a link to it. Null when the line has changed. */
async function toTask(o: GanttOptions, step: ProjectTask, dependsOn?: string): Promise<{ path: string } | null> {
  const app = o.plugin.app;
  const file = app.vault.getAbstractFileByPath(step.projectPath);
  const found = lineAsTask(step.raw);
  if (!(file instanceof TFile) || !found || (await app.vault.read(file)).split("\n")[step.line] !== step.raw) return null;
  const note = await o.plugin.store.createTask({
    title: plainText(step.text),
    scheduled: step.scheduled,
    startTime: step.startTime,
    endTime: step.endTime,
    endDate: step.endDate,
    due: step.due,
    priority: "normal",
    contexts: [],
    project: new ProjectTaskSource(app, o.plugin.settings).linkTo(step.projectPath),
    ...(dependsOn ? { dependsOn: [dependsOn] } : {}),
  });
  await writeText(app, file, (text) => {
    const lines = text.split("\n");
    if (lines[step.line] === step.raw) lines[step.line] = found.lead + app.fileManager.generateMarkdownLink(note, file.path);
    return lines.join("\n");
  });
  forgetNoteTasks(file.path);
  return note;
}

function open(o: GanttOptions, row: Row): void {
  if (!row.what) return;
  if ("task" in row.what) o.openTask(row.what.task);
  else o.plugin.openStep(row.what.step, o.redraw);
}

function schedule(o: GanttOptions, row: Row): void {
  if (row.what) o.plugin.openSchedule(row.what, o.redraw);
}

function drawBar(o: GanttOptions, track: HTMLElement, row: Row, start: string, range: GanttRange, today: string, drawn: Map<string, Drawn>): HTMLElement {
  const px = range.dayPx;
  const end = row.endDate && row.endDate > start ? row.endDate : start;
  const at = ganttAt(range, start);
  const span = ganttAt(range, end) - at + 1;
  const late = !row.done && end < today;
  const when = end > start ? `${shortDate(start)} to ${shortDate(end)}` : shortDate(start);
  const el = track.createDiv({ cls: "brewin-gantt-bar" + (row.done ? " is-done" : "") + (late ? " is-overdue" : ""), attr: { title: `${row.label} · ${when}` } });
  el.style.left = `${at * px}px`;
  const width = (n: number) => (el.style.width = `${Math.max(n * px, 8)}px`);
  width(span);
  if (!row.what) return el;
  if (linking?.chart === chartKey(o)) {
    if (!linkable(row)) return el;
    if (linking.first === row.key) el.addClass("is-picked");
    pressable(el, { label: `${row.label}: link` });
    el.addEventListener("click", () => {
      const first = linking?.first ? drawn.get(linking.first)?.row : null;
      if (!linking) return;
      if (!first) {
        linking.first = row.key;
        o.redraw();
        return;
      }
      linking = null;
      link(o, first, row);
      o.redraw();
    });
    return el;
  }
  pressable(el, { label: `${row.label}, ${when}${late ? ", late" : ""}: schedule` });
  el.addEventListener("click", () => {
    if (Date.now() - draggedAt > 400) schedule(o, row);
  });
  // A repeating task's dates belong to its series, and finished work stays where it was done.
  const task = "task" in row.what ? row.what.task : null;
  if (row.done || task?.recurrence) return el;
  // With a mouse, drag the dot onto another bar to say that one waits for this.
  if (!Platform.isMobile) linkDot(o, el, row, drawn);

  const save = (how: "move" | "resize", days: number) => runAsync(async () => {
    const next = ganttDrag({ scheduled: start, endDate: row.endDate }, how, days);
    await write(o, row, next);
    o.redraw();
  });
  let x0 = 0;
  let days = 0;
  el.addEventListener("pointerdown", (e) => (x0 = e.clientX));
  attachLongPressDrag(el, {
    holdMs: Platform.isMobile ? o.plugin.settings.dragHoldMs : 150,
    onArm: () => {
      days = 0;
      el.addClass("is-moving");
      hapticTick();
    },
    onMove: (x) => {
      days = Math.round((x - x0) / px);
      el.style.left = `${(at + days) * px}px`;
    },
    onDrop: () => {
      draggedAt = Date.now();
      el.removeClass("is-moving");
      if (days) save("move", days);
    },
    onCancel: () => {
      el.removeClass("is-moving");
      el.style.left = `${at * px}px`;
    },
  });

  // Fixed-time tasks have their own times within a day; a span would lose them.
  if (task?.times?.length) return el;
  const handle = el.createDiv({ cls: "brewin-gantt-resize", attr: { "aria-hidden": "true" } });
  handle.addEventListener("pointerdown", (down: PointerEvent) => {
    if (down.button !== 0 && down.pointerType === "mouse") return;
    down.preventDefault();
    down.stopPropagation();
    const doc = handle.doc;
    let pulled = 0;
    const move = (m: PointerEvent) => {
      pulled = Math.max(1 - span, Math.round((m.clientX - down.clientX) / px));
      width(span + pulled);
    };
    const finish = (keep: boolean) => {
      doc.removeEventListener("pointermove", move);
      doc.removeEventListener("pointerup", up);
      doc.removeEventListener("pointercancel", cancel);
      draggedAt = Date.now();
      if (keep && pulled) save("resize", pulled);
      else width(span);
    };
    const up = () => finish(true);
    const cancel = () => finish(false);
    doc.addEventListener("pointermove", move);
    doc.addEventListener("pointerup", up);
    doc.addEventListener("pointercancel", cancel);
  });
  return el;
}

function linkDot(o: GanttOptions, el: HTMLElement, row: Row, drawn: Map<string, Drawn>): void {
  const dot = el.createDiv({ cls: "brewin-gantt-dot", attr: { "aria-hidden": "true", title: "Drag onto the task that waits for this one" } });
  dot.addEventListener("click", (e) => e.stopPropagation());
  dot.addEventListener("pointerdown", (down: PointerEvent) => {
    if (down.button !== 0) return;
    down.preventDefault();
    down.stopPropagation();
    const doc = dot.doc;
    let target: Drawn | null = null;
    const move = (m: PointerEvent) => {
      const under = doc.elementFromPoint(m.clientX, m.clientY)?.closest(".brewin-gantt-bar");
      target?.el.removeClass("is-picked");
      target = [...drawn.values()].find((d) => d.el === under && d.row.key !== row.key && linkable(d.row)) ?? null;
      target?.el.addClass("is-picked");
    };
    const finish = (keep: boolean) => {
      doc.removeEventListener("pointermove", move);
      doc.removeEventListener("pointerup", up);
      doc.removeEventListener("pointercancel", cancel);
      draggedAt = Date.now();
      el.removeClass("is-linking");
      target?.el.removeClass("is-picked");
      if (keep && target) link(o, row, target.row);
    };
    const up = () => finish(true);
    const cancel = () => finish(false);
    el.addClass("is-linking");
    doc.addEventListener("pointermove", move);
    doc.addEventListener("pointerup", up);
    doc.addEventListener("pointercancel", cancel);
  });
}

async function write(o: GanttOptions, row: Row, next: { scheduled: string; endDate: string | null }): Promise<void> {
  const what = row.what!;
  const message = `“${row.label}” → ${shortDate(next.scheduled)}${next.endDate ? ` to ${shortDate(next.endDate)}` : ""}`;
  await o.plugin.act(async () => {
    if ("task" in what) {
      // A task over several days is all day.
      await o.plugin.store.updateFields(what.task, { ...next, ...(next.endDate ? { startTime: null, endTime: null } : {}) });
      return message;
    }
    const step = what.step;
    const ok = await new ProjectTaskSource(o.plugin.app, o.plugin.settings).schedule(step, { ...next, startTime: step.startTime ?? null, endTime: step.endTime ?? null });
    return ok ? message : "That line has changed since it was read, so it was left as it is.";
  });
}

/** The project note's ticked lines, which the open-step readers leave out. */
async function doneSteps(o: GanttOptions, path: string): Promise<Row[]> {
  const file = o.plugin.app.vault.getAbstractFileByPath(path);
  if (!(file instanceof TFile)) return [];
  const text = await o.plugin.app.vault.cachedRead(file);
  return text.split("\n").flatMap((raw, line): Row[] => {
    const t = parseInlineTask(raw);
    if (!t?.done || !t.text) return [];
    return [{ key: `done:${path}:${line}`, label: plainText(t.text), scheduled: t.scheduled, endDate: t.end, due: t.due, done: true, what: null }];
  });
}
