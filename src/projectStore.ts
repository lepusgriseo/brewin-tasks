import { App, normalizePath, TFile } from "obsidian";
import { createNote, moveNote, writeText } from "./undo";
import { readAttrs, AttrValue } from "./attributes";
import { sanitizeFilename } from "./task";
import { projectNoteFromTemplate, ProjectTemplate } from "./projectTemplate";
import { BrewinSettings } from "./settings";
import { ProjectTask, ProjectTaskSource } from "./projectTasks";
import { todayISO } from "./dates";
import { Milestone, withMilestones } from "./milestones";
import {
  applyPatch,
  newProjectNote,
  NewProject,
  withTaskList,
  ProjectInfo,
  statusLogLine,
  templateFromProject,
  ProjectPatch,
  projectFromFrontmatter,
  ProjectStatus,
  statusPatch,
  makeNext,
  moveStepLine,
  tagStep,
  tickStep,
  untagStep,
  withLogEntry,
  withNewStep,
  withProjectFields,
} from "./projects";

/**
 * The project notes' own fields — status, waiting on, deadline — read from the
 * metadata cache. Straight after the Planner writes a note the cache still holds the old
 * frontmatter, until Obsidian re-indexes it; so what was written is kept here and laid over the
 * cache until that note's own `changed` event says the cache has caught up.
 */
export class ProjectStore {
  private written = new Map<string, ProjectInfo>();
  private writtenAttrs = new Map<string, Record<string, AttrValue>>();

  constructor(private app: App, private settings: BrewinSettings) {}

  /** Every project note, any status, by name. */
  list(): ProjectInfo[] {
    const src = new ProjectTaskSource(this.app, this.settings);
    return src
      .listProjectFiles()
      .map((f) => this.written.get(f.path) ?? projectFromFrontmatter(f.path, f.basename, this.app.metadataCache.getFileCache(f)?.frontmatter));
  }

  /** The cache has re-read this note, so it is the truth again. */
  forget(path: string): void {
    this.written.delete(path);
    this.writtenAttrs.delete(path);
  }

  /** The project's values for the user's own project attributes. */
  attrsOf(path: string): Record<string, AttrValue> {
    const kept = this.writtenAttrs.get(path);
    if (kept) return kept;
    const file = this.app.vault.getAbstractFileByPath(path);
    const fm = file instanceof TFile ? this.app.metadataCache.getFileCache(file)?.frontmatter : undefined;
    return fm ? readAttrs(this.settings.projectAttributes, fm) : {};
  }

  /** The note's text, as it last landed on disk. */
  async read(path: string): Promise<string> {
    const file = this.app.vault.getAbstractFileByPath(path);
    return file instanceof TFile ? this.app.vault.cachedRead(file) : "";
  }

  /**
   * A new project note in the projects folder, from the project window — empty, or a template's
   * steps dated from its deadline (or start), with the window's fields laid over its frontmatter.
   */
  async create(np: NewProject, template: ProjectTemplate | null = null): Promise<TFile> {
    const folder = this.settings.projectsFolder;
    if (!this.app.vault.getAbstractFileByPath(folder)) await this.app.vault.createFolder(folder);
    const base = sanitizeFilename(np.name) || "New project";
    let path = normalizePath(`${folder}/${base}.md`);
    for (let n = 2; this.app.vault.getAbstractFileByPath(path); n++) path = normalizePath(`${folder}/${base} ${n}.md`);
    const today = todayISO();
    const hub = folder.split("/").pop() ?? folder;
    let text: string;
    if (!template) text = newProjectNote({ ...np, name: base }, { today, hub });
    else {
      text = projectNoteFromTemplate(template, { deadline: np.due, today, hub }).text;
      text = withProjectFields(
        text,
        { status: np.status, waiting_on: np.status === "waiting" ? np.waitingOn.trim() : "", area: np.area, goal: np.goal, started: np.started, modified: today },
        np.attrs
      );
      if (np.doneLooksLike.trim() && !/^##\s+Done looks like/m.test(text)) {
        text = text.replace(/\n---\n/, `\n---\n## Done looks like\n${np.doneLooksLike.trim()}\n\n`);
      }
      if (np.firstStep.trim()) text = withNewStep(text, np.firstStep);
      text = withLogEntry(withTaskList(text), today, `Project created from ${template.name}`);
    }
    return createNote(this.app, path, text);
  }

  /**
   * The project window's Save: a new name (the note is renamed, links follow), its fields, its
   * attributes, and a line in the log for a status or deadline that changed.
   */
  async update(p: ProjectInfo, o: { name: string; patch: ProjectPatch; attrs: Record<string, AttrValue | null>; milestones?: Milestone[] }): Promise<ProjectInfo | null> {
    let info = p;
    const name = sanitizeFilename(o.name.trim());
    if (name && name !== p.name) {
      const file = this.app.vault.getAbstractFileByPath(p.path);
      if (!(file instanceof TFile)) return null;
      const dest = normalizePath(`${file.parent?.path ?? this.settings.projectsFolder}/${name}.md`);
      if (this.app.vault.getAbstractFileByPath(dest)) throw new Error(`There is already a note called “${name}”.`);
      await moveNote(this.app, file, dest);
      info = { ...p, path: dest, name };
    }
    const today = todayISO();
    const log: string[] = [];
    let patch = { ...o.patch };
    const status = patch.status;
    if (status && status !== info.status) {
      patch = { ...statusPatch(info, status, today, patch.waiting_on ?? ""), ...patch };
      log.push(statusLogLine(info.status, status, patch.waiting_on ?? ""));
    }
    if (patch.due !== undefined && patch.due !== info.due) log.push(patch.due ? `Deadline: ${patch.due}` : "Deadline cleared");
    const ms = o.milestones;
    return this.write(info, patch, (text) => log.reduce((t, line) => withLogEntry(t, today, line), ms ? withMilestones(text, ms) : text), o.attrs);
  }

  /** Set fields on a note just made, before the cache has read it (no log line, no `modified`). */
  async setFields(path: string, patch: ProjectPatch): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (file instanceof TFile) await writeText(this.app, file, (text) => withProjectFields(text, patch));
  }

  /** A step dragged to a new place on its project's page: its line (and sub-lines) moved in the note. */
  async moveStep(path: string, from: { line: number; raw: string }, to: { line: number; raw: string }, place: "before" | "after"): Promise<boolean> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return false;
    let moved = false;
    await writeText(this.app, file, (text) => {
      const out = moveStepLine(text, from, to, place);
      moved = out !== null;
      return out ?? text;
    });
    return moved;
  }

  /** Write a project's milestones (the `## Milestones` list in its note). */
  async setMilestones(path: string, list: Milestone[]): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (file instanceof TFile) await writeText(this.app, file, (text) => withMilestones(text, list));
  }

  setStatus(p: ProjectInfo, status: ProjectStatus, waitingOn = ""): Promise<ProjectInfo | null> {
    const line = statusLogLine(p.status, status, waitingOn);
    return this.write(p, statusPatch(p, status, todayISO(), waitingOn), (text) => withLogEntry(text, todayISO(), line));
  }

  /** Its own review done: `reviewed:` today, and a line in the log. */
  markReviewed(p: ProjectInfo): Promise<ProjectInfo | null> {
    const today = todayISO();
    return this.write(p, { reviewed: today }, (text) => withLogEntry(text, today, "Reviewed"));
  }

  setDue(p: ProjectInfo, iso: string | null): Promise<ProjectInfo | null> {
    return this.write(p, { due: iso }, (text) => withLogEntry(text, todayISO(), iso ? `Deadline: ${iso}` : "Deadline cleared"));
  }

  /** Put the task-notes list into the note, before its log. False when it was there already. */
  async addTaskList(path: string): Promise<boolean> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return false;
    let added = false;
    await writeText(this.app, file, (text) => {
      const out = withTaskList(text);
      added = out !== text;
      return out;
    });
    return added;
  }

  /** A line of your own in the project's log, under today. */
  addLog(p: ProjectInfo, entry: string): Promise<ProjectInfo | null> {
    return this.write(p, {}, (text) => withLogEntry(text, todayISO(), entry.replace(/\s+/g, " ").trim()));
  }

  /** The project's steps as a new project template in the templates folder. */
  async saveAsTemplate(p: ProjectInfo, name: string): Promise<{ file: TFile; steps: number; offsets: number }> {
    const t = templateFromProject(await this.read(p.path), p);
    const folder = this.settings.templatesFolder;
    if (!this.app.vault.getAbstractFileByPath(folder)) await this.app.vault.createFolder(folder);
    const base = sanitizeFilename(name.trim()) || `${p.name} template`;
    let path = normalizePath(`${folder}/${base}.md`);
    for (let n = 2; this.app.vault.getAbstractFileByPath(path); n++) path = normalizePath(`${folder}/${base} ${n}.md`);
    return { file: await createNote(this.app, path, t.text), steps: t.steps, offsets: t.offsets };
  }

  /**
   * Finish a next action, choose the one after it, or both — in a single write. The finished
   * `#next` step is ticked with today's date and logged under today; the chosen step is tagged
   * `#next`, or a typed one is added as a new `#next` step.
   */
  /** One tap on a step: it becomes the project's one next action (on), or stops being it (off). */
  setNext(p: ProjectInfo, step: ProjectTask, on: boolean): Promise<ProjectInfo | null> {
    return this.write(p, {}, (text) => {
      const lines = text.split("\n");
      const changed = on ? makeNext(lines, step.line, step.raw) : untagStep(lines, step.line, step.raw);
      return changed ? lines.join("\n") : text;
    });
  }

  advance(p: ProjectInfo, o: { done: ProjectTask | null; promote: ProjectTask | null; add: string }): Promise<ProjectInfo | null> {
    return this.write(p, {}, (text) => {
      const lines = text.split("\n");
      if (o.done) tickStep(lines, o.done.line, o.done.raw, todayISO());
      if (o.promote) tagStep(lines, o.promote.line, o.promote.raw);
      let out = lines.join("\n");
      if (o.add.trim()) out = withNewStep(out, o.add);
      return o.done ? withLogEntry(out, todayISO(), `Done: ${o.done.text}`) : out;
    });
  }

  private async write(
    p: ProjectInfo,
    patch: ProjectPatch,
    body: (text: string) => string = (t) => t,
    attrs: Record<string, AttrValue | null> = {}
  ): Promise<ProjectInfo | null> {
    const file = this.app.vault.getAbstractFileByPath(p.path);
    if (!(file instanceof TFile)) return null;
    const after = applyPatch(p, patch);
    const keptAttrs = Object.keys(attrs).length ? { ...this.attrsOf(p.path) } : null;
    if (keptAttrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === null || v === "") delete keptAttrs[k];
        else keptAttrs[k] = v;
      }
    }
    await writeText(this.app, file, (text) => {
      // Kept before the write lands, so the cache's change event for it always comes after.
      this.written.set(p.path, after);
      if (keptAttrs) this.writtenAttrs.set(p.path, keptAttrs);
      return withProjectFields(body(text), { ...patch, modified: todayISO() }, attrs);
    });
    return after;
  }
}
