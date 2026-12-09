// A project note's own fields — status, next action, what it waits on, its deadline — and the
// rules Project HQ runs on. No Obsidian imports → unit-testable.
//
// Project HQ (03_Projects.md) reads the same frontmatter through Dataview. The rules here are its
// rules, so the Planner and the HQ note can never disagree about which projects are stalled.

import { coerceISO, dayDelta, shiftISO } from "./dates";
import { parseEstimate } from "./estimate";
import { parseStarted, parseTimeLog, TimeSession } from "./timeTrack";
import { displayText, parseInlineTask, writeInlineTask } from "./inlineTask";
import { AttrValue } from "./attributes";
import { yamlString } from "./yaml";

/**
 * Parked is a real project put away on purpose, with its state kept (the cap's "everything else is
 * Parked or Someday"); Someday is an idea not yet a commitment. Both are out of the active three.
 */
export type ProjectStatus = "active" | "waiting" | "parked" | "someday" | "done";
export const PROJECT_STATUSES: ProjectStatus[] = ["active", "waiting", "parked", "someday", "done"];

export const STATUS_LABEL: Record<ProjectStatus, string> = {
  active: "Active",
  waiting: "Waiting",
  parked: "Parked",
  someday: "Someday",
  done: "Done",
};

/** The glyphs Project HQ's weekly transfer already uses on paper: ● active, ◐ waiting. */
export const STATUS_GLYPH: Record<ProjectStatus, string> = {
  active: "●",
  waiting: "◐",
  parked: "⏸",
  someday: "○",
  done: "✓",
};

export interface ProjectInfo {
  path: string;
  name: string;
  /** Null when the note has no status, or one HQ wouldn't recognise. */
  status: ProjectStatus | null;
  waitingOn: string;
  due: string | null;
  /** The day it began (`started:`), for the timeline. */
  started: string | null;
  completed: string | null;
  /** Its area of life or work (`area:`), "" for none. */
  area: string;
  /** The goal it serves, as written (`goal: "[[…]]"`), "" for none. */
  goal: string;
  /** Its own review rhythm (`review_every:` weeks), null for none; and when it was last reviewed (`reviewed:`). */
  reviewEvery: number | null;
  reviewed: string | null;
  /** Its time budget in minutes (`time_budget:`, also "20h", "1h30"), null for none. */
  timeBudget: number | null;
  /** Time logged on the project itself (not its tasks), and a running clock. */
  timeLog: TimeSession[];
  timerStarted: number | null;
}

const text = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");

/** Read a project note's frontmatter. Missing and null fields read as empty. */
export function projectFromFrontmatter(path: string, name: string, fm: Record<string, unknown> | undefined): ProjectInfo {
  const raw = text(fm?.status).toLowerCase();
  return {
    path,
    name,
    status: (PROJECT_STATUSES as string[]).includes(raw) ? (raw as ProjectStatus) : null,
    waitingOn: text(fm?.waiting_on),
    due: coerceISO(fm?.due),
    started: coerceISO(fm?.started),
    completed: coerceISO(fm?.completed),
    area: text(fm?.area),
    goal: text(fm?.goal),
    reviewEvery: weeksOf(fm?.review_every),
    reviewed: coerceISO(fm?.reviewed),
    timeBudget: parseEstimate(fm?.time_budget),
    timeLog: parseTimeLog(fm?.time_log),
    timerStarted: parseStarted(fm?.timer_started),
  };
}

/** A whole number of weeks, 1–52, from `review_every: 2` (or "2", "2w", "2 weeks"); else null. */
function weeksOf(v: unknown): number | null {
  const m = /^\s*(\d{1,2})\s*(?:w|wk|wks|weeks?)?\s*$/i.exec(typeof v === "number" ? String(v) : typeof v === "string" ? v : "");
  const n = m ? Number(m[1]) : NaN;
  return n >= 1 && n <= 52 ? n : null;
}

/**
 * A project's own review: due when `review_every` weeks have passed since it was last reviewed (else
 * since it started; never reviewed and no start = due now). Done projects are never due.
 */
export function reviewState(p: Pick<ProjectInfo, "status" | "reviewEvery" | "reviewed" | "started">, today: string): { due: boolean; next: string | null; late: number } {
  if (!p.reviewEvery || p.status === "done") return { due: false, next: null, late: 0 };
  const base = p.reviewed ?? p.started;
  if (!base) return { due: true, next: null, late: 0 };
  const next = shiftISO(base, p.reviewEvery * 7) ?? base;
  const late = next <= today ? dayDelta(next, today) : 0;
  return { due: next <= today, next, late };
}

/**
 * A project's next actions: its open steps tagged `#next`, in the note's order. The tag is the one
 * place a next action lives — Life HQ and Project HQ read the same thing.
 */
export function nextSteps<T extends { isNext: boolean; line: number }>(steps: readonly T[]): T[] {
  return steps.filter((s) => s.isNext).sort((a, b) => a.line - b.line);
}

/** The 🚩 Stalled rule, as Life HQ has it: an active project with no open `#next` step. */
export function isStalled(p: ProjectInfo, openSteps: readonly { isNext: boolean }[]): boolean {
  return p.status === "active" && !openSteps.some((s) => s.isNext);
}

const dayNumber = (iso: string) => Math.round(Date.parse(iso + "T00:00:00Z") / 86400000);

/** How far off the project's deadline is. Null with no deadline, or once the project is done. */
export function deadline(p: ProjectInfo, today: string): { iso: string; days: number; overdue: boolean } | null {
  if (!p.due || p.status === "done") return null;
  const days = dayNumber(p.due) - dayNumber(today);
  return { iso: p.due, days, overdue: days < 0 };
}

/** "17 days overdue", "due today", "due tomorrow", "in 12 days". */
export function deadlineLabel(d: { days: number }): string {
  if (d.days < 0) return `${-d.days} day${d.days === -1 ? "" : "s"} overdue`;
  if (d.days === 0) return "due today";
  if (d.days === 1) return "due tomorrow";
  return `in ${d.days} days`;
}

// ── Steps (the checkbox lines in the note) ────────────────────────────────────

/** A checkbox line read as an action: inline fields, `#next` and HTML comments taken out. */
export function stepText(body: string): string {
  return displayText(body); // one reading of a step's words, shared with inlineTask.ts
}

/**
 * A next action or step as it reads on screen: `[[Note|label]]` shows its label, `[[Note]]` its
 * name, and bold, italic and code marks drop away. The note keeps its own markdown — Project HQ
 * renders it.
 */
export function plainText(s: string): string {
  return s
    // [label](address) — a web or obsidian:// link — reads as its label.
    .replace(/(^|[^!])\[([^\]]+)\]\([^)\s]+(?:\s+"[^"]*")?\)/g, "$1$2")
    .replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, "$2")
    .replace(/\[\[([^\]]*)\]\]/g, (_, target: string) => target.split("#")[0].split("/").pop() ?? target)
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/(^|[\s(])[*_]([^*_\s][^*_]*?)[*_](?=[\s).,;:!?]|$)/g, "$1$2");
}

/** Steps to offer as the next action: any already tagged `#next` first, then the rest in note order. */
export function promoteCandidates<T extends { isNext: boolean }>(steps: readonly T[], except: T | null = null): T[] {
  const rest = steps.filter((s) => s !== except);
  return [...rest.filter((s) => s.isNext), ...rest.filter((s) => !s.isNext)];
}

// ── Writing the note ──────────────────────────────────────────────────────────

export interface ProjectPatch {
  status?: ProjectStatus;
  waiting_on?: string;
  area?: string;
  goal?: string;
  due?: string | null;
  started?: string | null;
  completed?: string | null;
  review_every?: number | null;
  reviewed?: string | null;
  time_budget?: number | null;
  modified?: string;
}

type FieldKey = keyof ProjectPatch;

/** Where a key goes when the note doesn't have it yet — beside the field it is read with. */
const AFTER: Record<FieldKey, string[]> = {
  status: ["tags"],
  waiting_on: ["status"],
  area: ["waiting_on", "status"],
  goal: ["area", "waiting_on", "status"],
  due: ["goal", "area", "waiting_on"],
  started: ["due", "goal", "area"],
  completed: ["started", "due"],
  review_every: ["completed", "started", "due"],
  reviewed: ["review_every", "completed", "started"],
  time_budget: ["due", "started", "goal"],
  modified: ["reviewed", "completed", "started"],
};

const STRING_KEYS = new Set<FieldKey>(["waiting_on", "goal"]);

function yamlLine(key: FieldKey, raw: string | number | null): string {
  const value = raw === null ? null : String(raw);
  if (STRING_KEYS.has(key)) return `${key}: ${JSON.stringify(value ?? "")}`; // a JSON string is a valid YAML one
  if (key === "area") return `${key}: ${value ? yamlString(value) : '""'}`;
  return value ? `${key}: ${value}` : `${key}:`;
}

/**
 * An attribute's value as one frontmatter line: text and links quoted where YAML needs it (a link
 * always, as Obsidian writes them), numbers, yes/no and dates bare.
 */
export function attrLine(key: string, v: AttrValue): string {
  if (typeof v === "number" || typeof v === "boolean") return `${key}: ${String(v)}`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return `${key}: ${v}`;
  if (v.startsWith("[[")) return `${key}: ${JSON.stringify(v)}`;
  return `${key}: ${yamlString(v)}`;
}

/**
 * Set project fields in a note's frontmatter, line by line. Every other byte stays as it was, so a
 * change is a one-line diff in git — re-serialising the whole block would requote every field.
 * Strings are written quoted (`waiting_on: "…"`), dates bare, and a cleared date as `due:`, the way the
 * project template writes them.
 */
export function withProjectFields(text: string, patch: ProjectPatch, extra: Record<string, AttrValue | null> = {}): string {
  const m = /^---\n(?:([\s\S]*?)\n)?---(\n|$)/.exec(text);
  const lines = m?.[1] ? m[1].split("\n") : [];
  const keyAt = (key: string) => lines.findIndex((l) => l.startsWith(`${key}:`));
  /** A key's line and any lines its value runs on to (a list, a folded string). */
  const span = (at: number) => {
    let end = at + 1;
    while (end < lines.length && /^(\s|- )/.test(lines[end])) end++;
    return end - at;
  };
  // Attributes of the user's own: set, replaced, or taken out of the note when cleared.
  for (const [key, v] of Object.entries(extra)) {
    const at = keyAt(key);
    if (v === null || v === "") {
      if (at >= 0) lines.splice(at, span(at));
      continue;
    }
    const line = attrLine(key, v);
    if (at >= 0) lines.splice(at, span(at), line);
    else {
      const mod = keyAt("modified");
      if (mod >= 0) lines.splice(mod, 0, line);
      else lines.push(line);
    }
  }
  for (const key of Object.keys(patch) as FieldKey[]) {
    const line = yamlLine(key, patch[key] ?? null);
    const at = keyAt(key);
    if (at >= 0) {
      // A value can run on below its key (a list or a folded string); it goes with the key.
      let end = at + 1;
      while (end < lines.length && /^(\s|- )/.test(lines[end])) end++;
      lines.splice(at, end - at, line);
      continue;
    }
    const anchor = AFTER[key].map(keyAt).find((i) => i >= 0);
    if (anchor === undefined) {
      lines.push(line);
      continue;
    }
    let end = anchor + 1;
    while (end < lines.length && /^(\s|- )/.test(lines[end])) end++;
    lines.splice(end, 0, line);
  }
  const block = `---\n${lines.length ? lines.join("\n") + "\n" : ""}---`;
  return m ? block + m[2] + text.slice(m[0].length) : `${block}\n${text}`;
}

/** Tick the open checkbox on `line`, if it still says `raw` (or find `raw` if the note moved). */
export function tickStep(lines: string[], line: number, raw: string, doneISO?: string): boolean {
  const at = lines[line] === raw ? line : lines.indexOf(raw);
  if (at < 0 || !/- \[ \]/.test(lines[at])) return false;
  // With a date, the tick records it as the line writes dates — `[completion:: …]` or ✅.
  lines[at] = doneISO ? writeInlineTask(lines[at], { done: true }, doneISO) : lines[at].replace(/- \[ \]/, "- [x]");
  return true;
}

/** Tag a step `#next` — the project's next action — in the line's own style. */
export function tagStep(lines: string[], line: number, raw: string): boolean {
  const at = lines[line] === raw ? line : lines.indexOf(raw);
  if (at < 0 || /#next\b/.test(lines[at])) return false;
  lines[at] = writeInlineTask(lines[at], { next: true }, "");
  return true;
}

/**
 * Make one step THE next action: tag it `#next` and untag every other open step in the note, so the
 * choice replaces the old one rather than adding to it. Done steps keep their tags; they are history.
 * False when the step can't be found.
 */
export function makeNext(lines: string[], line: number, raw: string): boolean {
  const at = lines[line] === raw ? line : lines.indexOf(raw);
  if (at < 0 || !/- \[ \]/.test(lines[at])) return false;
  for (let i = 0; i < lines.length; i++) {
    const t = parseInlineTask(lines[i]);
    if (!t || t.mark !== " ") continue;
    if (i === at && !t.next) lines[i] = writeInlineTask(lines[i], { next: true }, "");
    else if (i !== at && t.next) lines[i] = writeInlineTask(lines[i], { next: false }, "");
  }
  return true;
}

/** Take `#next` off a step: the project is left without that next action. */
export function untagStep(lines: string[], line: number, raw: string): boolean {
  const at = lines[line] === raw ? line : lines.indexOf(raw);
  if (at < 0 || !/#next\b/.test(lines[at])) return false;
  lines[at] = writeInlineTask(lines[at], { next: false }, "");
  return true;
}

/**
 * A next action typed rather than chosen: a new open step tagged `#next`, first under the note's
 * `## Tasks` (it reads first because it is next) — or in a Tasks section of its own, before the log.
 */
export function withNewStep(text: string, words: string): string {
  const step = `- [ ] ${words.replace(/\s+/g, " ").trim()} #next`;
  const lines = text.split("\n");
  const tasks = lines.findIndex((l) => /^##\s+Tasks\s*$/.test(l));
  if (tasks >= 0) {
    lines.splice(tasks + 1, 0, step);
    return lines.join("\n");
  }
  const log = lines.findIndex((l) => /^##\s+Log\s*$/.test(l));
  if (log >= 0) {
    lines.splice(log, 0, "## Tasks", step, "");
    return lines.join("\n");
  }
  return `${text.replace(/\s*$/, "")}\n\n## Tasks\n${step}\n`;
}

/**
 * Add an entry to the note's `## Log`, under a `### YYYY-MM-DD` heading for the day — added after
 * the last entry, so the time-tracking callout that follows the log in older notes stays last.
 * A note without a log gets one at the end.
 */
export function withLogEntry(text: string, dateISO: string, entry: string): string {
  const lines = text.split("\n");
  const start = lines.findIndex((l) => /^##\s+Log\s*$/.test(l));
  const bullet = `- ${entry}`;
  if (start < 0) return `${text.replace(/\s*$/, "")}\n\n## Log\n### ${dateISO}\n${bullet}\n`;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^#{1,2}\s/.test(lines[i])) {
      end = i;
      break;
    }
  }
  let lastEntry = start; // the last heading or bullet in the log
  let lastHeading = "";
  for (let i = start + 1; i < end; i++) {
    if (/^###\s/.test(lines[i])) {
      lastEntry = i;
      lastHeading = lines[i].replace(/^###\s+/, "").trim();
    } else if (/^\s*[-*]\s/.test(lines[i])) lastEntry = i;
  }
  const insert = lastHeading === dateISO ? [bullet] : [...(lastEntry > start ? [""] : []), `### ${dateISO}`, bullet];
  lines.splice(lastEntry + 1, 0, ...insert);
  return lines.join("\n");
}

/** The project as it reads once `patch` is written. */
export function applyPatch(p: ProjectInfo, patch: ProjectPatch): ProjectInfo {
  return {
    ...p,
    status: patch.status ?? p.status,
    waitingOn: patch.waiting_on !== undefined ? patch.waiting_on.trim() : p.waitingOn,
    due: patch.due !== undefined ? patch.due : p.due,
    started: patch.started !== undefined ? patch.started : p.started,
    completed: patch.completed !== undefined ? patch.completed : p.completed,
    area: patch.area !== undefined ? patch.area.trim() : p.area,
    goal: patch.goal !== undefined ? patch.goal : p.goal,
    reviewEvery: patch.review_every !== undefined ? patch.review_every : p.reviewEvery,
    reviewed: patch.reviewed !== undefined ? patch.reviewed : p.reviewed,
    timeBudget: patch.time_budget !== undefined ? patch.time_budget : p.timeBudget,
  };
}

/** What changes when a project moves to a new status. Waiting needs to say on what. */
export function statusPatch(p: ProjectInfo, status: ProjectStatus, today: string, waitingOn = ""): ProjectPatch {
  const patch: ProjectPatch = { status };
  if (status === "waiting") patch.waiting_on = waitingOn.trim();
  else if (p.waitingOn) patch.waiting_on = "";
  if (status === "done") patch.completed = today;
  else if (p.completed) patch.completed = null;
  return patch;
}

/** The log line a status change leaves: "Status: Active → Waiting (on the landlord)". */
export function statusLogLine(from: ProjectStatus | null, to: ProjectStatus, waitingOn = ""): string {
  const was = from ? STATUS_LABEL[from] : "No status";
  return `Status: ${was} → ${STATUS_LABEL[to]}${to === "waiting" && waitingOn.trim() ? ` (on ${waitingOn.trim()})` : ""}`;
}

/** Properties a project note uses for itself: a project attribute can't take one. */
export const PROJECT_FIELDS = ["status", "waiting_on", "area", "goal", "due", "started", "completed", "season", "type", "up", "tags", "modified", "aliases", "cssclasses", "planner_template", "from", "review_every", "reviewed", "time_budget", "time_log", "time_spent", "timer_started"];

// ── The cap ───────────────────────────────────────────────────────────────────

/**
 * Whether making `path` active would go over the cap: the other active projects, and whether there
 * is room. A cap of 0 means no cap.
 */
export function capRoom(projects: readonly ProjectInfo[], cap: number, path: string | null): { active: ProjectInfo[]; room: boolean } {
  const active = projects.filter((p) => p.status === "active" && p.path !== path);
  return { active, room: cap <= 0 || active.length < cap };
}

// ── The log ───────────────────────────────────────────────────────────────────

export interface LogEntry {
  date: string;
  text: string;
}

/**
 * The note's `## Log`, newest day first, each day's lines in the order written. A bullet before any
 * dated heading (an old hand-kept log) is kept with no date as "".
 */
export function readLog(text: string): LogEntry[] {
  const lines = text.split("\n");
  const start = lines.findIndex((l) => /^##\s+Log\s*$/.test(l));
  if (start < 0) return [];
  const days: { date: string; items: string[] }[] = [];
  let cur: { date: string; items: string[] } | null = null;
  for (let i = start + 1; i < lines.length; i++) {
    const l = lines[i];
    if (/^#{1,2}\s/.test(l)) break;
    const h = /^###\s+(.*)$/.exec(l);
    if (h) {
      cur = { date: coerceISO(h[1].trim()) ?? h[1].trim(), items: [] };
      days.push(cur);
      continue;
    }
    const b = /^\s*[-*]\s+(.*)$/.exec(l);
    if (!b || /^\[.\]/.test(b[1])) continue;
    if (!cur) {
      cur = { date: "", items: [] };
      days.push(cur);
    }
    cur.items.push(b[1].trim());
  }
  const dated = days.filter((d) => d.date).sort((a, b) => b.date.localeCompare(a.date));
  const undated = days.filter((d) => !d.date);
  return [...dated, ...undated].flatMap((d) => d.items.map((t) => ({ date: d.date, text: t })));
}

// ── A new project ─────────────────────────────────────────────────────────────

export interface NewProject {
  name: string;
  status: ProjectStatus;
  waitingOn: string;
  area: string;
  goal: string;
  due: string | null;
  started: string | null;
  /** What finished looks like, a sentence or two. */
  doneLooksLike: string;
  /** The first next action, if one is known. */
  firstStep: string;
  attrs: Record<string, AttrValue>;
}

/**
 * The note for a project made from the project window: frontmatter as the vault's project notes
 * have it, then *Done looks like*, *Tasks* (the first step tagged `#next`) and a *Log* that records
 * the start.
 */
export function newProjectNote(p: NewProject, o: { today: string; hub: string }): string {
  const fm = [
    "---",
    `up: ${JSON.stringify(`[[${o.hub}]]`)}`,
    "tags:",
    "  - project",
    `status: ${p.status}`,
    `waiting_on: ${JSON.stringify(p.status === "waiting" ? p.waitingOn.trim() : "")}`,
    `area: ${p.area.trim() ? yamlString(p.area.trim()) : '""'}`,
    `goal: ${JSON.stringify(p.goal)}`,
    p.due ? `due: ${p.due}` : "due:",
    p.started ? `started: ${p.started}` : "started:",
    p.status === "done" ? `completed: ${o.today}` : "completed:",
    ...Object.entries(p.attrs)
      .filter(([, v]) => v !== "" && v !== null)
      .map(([k, v]) => attrLine(k, v)),
    `modified: ${o.today}`,
    "---",
  ];
  const step = p.firstStep.replace(/\s+/g, " ").trim();
  const body = [
    `# ${p.name.trim()}`,
    "",
    "## Done looks like",
    p.doneLooksLike.trim() || "",
    "",
    "## Tasks",
    ...(step ? [`- [ ] ${step} #next`] : []),
    "",
    ...PROJECT_TASKS_SECTION.split("\n"),
    "## Log",
    `### ${o.today}`,
    "- Project created",
    "",
  ];
  return `${fm.join("\n")}\n${body.join("\n")}`;
}

// ── A project as a template ───────────────────────────────────────────────────

/**
 * A project note turned into a project template: its frontmatter replaced by the template's own
 * (area and goal kept), every step open again, and each dated step's date turned into an offset —
 * from the deadline when the project has one, else from the day it started. Steps without a date
 * stay undated. The log is left out: it is this project's history, not the next one's.
 */
export function templateFromProject(text: string, p: { area: string; goal: string; due: string | null; started: string | null }): { text: string; steps: number; offsets: number } {
  const from: "deadline" | "start" = p.due ? "deadline" : "start";
  const base = p.due ?? p.started;
  const days = (a: string, b: string) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);
  // The project's own title goes too: a project made from the template is called something else.
  const body = text.replace(/^---\n[\s\S]*?\n---\n?/, "").replace(/^\s*#\s[^\n]*\n?/, "");
  const lines = body.split("\n");
  // Up to the log, which is history.
  const log = lines.findIndex((l) => /^##\s+Log\s*$/.test(l));
  const kept = log >= 0 ? lines.slice(0, log) : lines;
  let steps = 0;
  let offsets = 0;
  const out = kept.map((line) => {
    const t = parseInlineTask(line);
    if (!t) return line;
    steps++;
    const day = t.scheduled ?? t.due ?? null;
    let l = writeInlineTask(line, { done: false, scheduled: null, due: null, start: null, next: false }, "");
    // Unticking leaves a completion date behind in some styles; it means nothing in a template.
    l = l.replace(/\s*\[completion::[^\]]*\]/gi, "").replace(/\s*✅\uFE0F?\s*\d{4}-\d{2}-\d{2}/g, "").replace(/- \[[^ ]\]/, "- [ ]");
    if (day && base) {
      offsets++;
      const n = days(base, day);
      l = `${l.replace(/\s+$/, "")} [offset:: ${n >= 0 ? "+" : ""}${n}d]`;
    }
    return l;
  });
  const fm = [
    "---",
    "planner_template: project",
    `from: ${from}`,
    `area: ${p.area.trim() ? yamlString(p.area.trim()) : '""'}`,
    `goal: ${JSON.stringify(p.goal)}`,
    "---",
  ];
  return { text: `${fm.join("\n")}\n${out.join("\n").replace(/\n+$/, "")}\n`, steps, offsets };
}

// ── The task list in the note ────────────────────────────────────────────────

export const PROJECT_TASKS_BLOCK = "brewin-project-tasks";

/** The Planner's list of the project's task notes, as written into the note under its own heading. */
export const PROJECT_TASKS_SECTION = "## Task notes\n```" + PROJECT_TASKS_BLOCK + "\n```\n";

/**
 * The note with the task-notes list in it: before the log (so the log stays last), else at the end.
 * A note that has the block already is left as it is.
 */
export function withTaskList(text: string): string {
  if (text.includes("```" + PROJECT_TASKS_BLOCK)) return text;
  const lines = text.split("\n");
  const log = lines.findIndex((l) => /^##\s+Log\s*$/.test(l));
  if (log >= 0) {
    lines.splice(log, 0, ...PROJECT_TASKS_SECTION.split("\n"));
    return lines.join("\n");
  }
  return `${text.replace(/\s*$/, "")}\n\n${PROJECT_TASKS_SECTION}`;
}

/**
 * Move a step's line — with the lines indented under it (its sub-steps and notes) — to just before or
 * after another step's line. Each is found by its line number, or by its text if the note moved since
 * it was read. Returns null when either is gone or the target is inside the moved block.
 */
export function moveStepLine(text: string, from: { line: number; raw: string }, to: { line: number; raw: string }, place: "before" | "after"): string | null {
  const lines = text.split("\n");
  const find = (s: { line: number; raw: string }) => (lines[s.line] === s.raw ? s.line : lines.indexOf(s.raw));
  const a = find(from);
  const b = find(to);
  if (a < 0 || b < 0 || a === b) return null;
  const indent = (l: string) => /^\s*/.exec(l)![0].replace(/\t/g, "    ").length;
  const blockEnd = (i: number) => {
    let end = i + 1;
    while (end < lines.length && lines[end].trim() && indent(lines[end]) > indent(lines[i])) end++;
    return end;
  };
  const aEnd = blockEnd(a);
  if (b > a && b < aEnd) return null;
  const block = lines.slice(a, aEnd);
  const at = place === "before" ? b : blockEnd(b);
  const out = [...lines];
  out.splice(a, block.length);
  out.splice(at > a ? at - block.length : at, 0, ...block);
  return out.join("\n");
}
