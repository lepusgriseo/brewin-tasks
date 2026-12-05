// ```brewin-project-tasks``` in a project note: the task notes that belong to the project, listed in
// the note itself — open ones first, soonest first, each with a box to tick and a tap to open its
// window; then the done ones, folded. The Planner's own reading of `project:` decides what belongs,
// so a task whose link Obsidian alone would send to another note of the same name still shows here.

import { MarkdownPostProcessorContext, MarkdownRenderChild, TAbstractFile } from "obsidian";
import type BrewinTasksPlugin from "./main";
import { CaptureModal } from "./captureModal";
import { ProjectTaskSource } from "./projectTasks";
import { pressable } from "./a11y";
import { runAsync } from "./runAsync";
import type { Task } from "./types";

import { PROJECT_TASKS_BLOCK } from "./projects";
import { todayISO } from "./dates";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const short = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1] ?? ""}`;

export function registerProjectTasksBlock(plugin: BrewinTasksPlugin): void {
  plugin.registerMarkdownCodeBlockProcessor(PROJECT_TASKS_BLOCK, (_source: string, el: HTMLElement, ctx: MarkdownPostProcessorContext) => {
    ctx.addChild(new ProjectTasksBlock(plugin, el, ctx.sourcePath));
  });
}

class ProjectTasksBlock extends MarkdownRenderChild {
  private timer: number | null = null;

  constructor(private plugin: BrewinTasksPlugin, el: HTMLElement, private path: string) {
    super(el);
  }

  onload(): void {
    this.draw();
    // Redrawn when a task note or this note changes — ticked here, on the dashboard, or by sync.
    const folder = this.plugin.settings.itemsFolder + "/";
    const relevant = (f: TAbstractFile) => f.path === this.path || f.path.startsWith(folder);
    this.registerEvent(this.plugin.app.metadataCache.on("changed", (f) => relevant(f) && this.soon()));
    this.registerEvent(this.plugin.app.vault.on("delete", (f) => relevant(f) && this.soon()));
    this.registerEvent(this.plugin.app.vault.on("rename", (f, old) => {
      if (old === this.path) this.path = f.path;
      if (relevant(f) || old.startsWith(folder)) this.soon();
    }));
  }

  onunload(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
  }

  private soon(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.timer = null;
      this.draw();
    }, 300);
  }

  private draw(): void {
    const el = this.containerEl;
    el.empty();
    el.addClass("brewin-ptb");
    if (this.plugin.settings.features?.projects === false) {
      el.createDiv({ cls: "brewin-ptb-empty", text: "Projects are switched off in Brewin Planner's settings." });
      return;
    }
    const mine = this.plugin.store.getTasks().filter((t) => t.projectPath === this.path);
    const day = (t: Task) => t.scheduled ?? t.due ?? "9999";
    const open = mine.filter((t) => t.status !== "done").sort((a, b) => day(a).localeCompare(day(b)) || a.title.localeCompare(b.title));
    const done = mine.filter((t) => t.status === "done").sort((a, b) => (b.completed ?? "").localeCompare(a.completed ?? ""));

    const head = el.createDiv({ cls: "brewin-ptb-head" });
    head.createSpan({ cls: "brewin-ptb-count", text: open.length ? `${open.length} open` : "Nothing open" });
    const add = head.createEl("button", { cls: "brewin-ptb-add", text: "＋ New task" });
    add.addEventListener("click", () => this.newTask());

    if (!mine.length) {
      el.createDiv({ cls: "brewin-ptb-empty", text: "No task notes in this project yet. ＋ New task makes one here; the Planner's task window can move one in." });
      return;
    }
    const list = el.createDiv({ cls: "brewin-ptb-list" });
    for (const t of open) this.row(list, t);
    if (done.length) {
      const details = el.createEl("details", { cls: "brewin-ptb-done" });
      details.createEl("summary", { text: `✓ ${done.length} done` });
      for (const t of done) this.row(details, t);
    }
  }

  private row(parent: HTMLElement, t: Task): void {
    const today = todayISO();
    const isDone = t.status === "done";
    const row = parent.createDiv({ cls: "brewin-ptb-row" + (isDone ? " is-done" : "") });
    const box = row.createEl("input", { type: "checkbox", cls: "task-list-item-checkbox" });
    box.checked = isDone;
    box.setAttr("aria-label", isDone ? `Reopen ${t.title}` : `Complete ${t.title}`);
    box.addEventListener("click", (e) => {
      e.preventDefault();
      runAsync(async () => {
        await this.plugin.act(async () => {
          if (isDone) {
            await this.plugin.store.reopen(t);
            return `Reopened “${t.title}”`;
          }
          const res = await this.plugin.store.complete(t);
          if (!res.ok) return `Can't complete “${t.title}” yet: ${res.open ? `${res.open} subtask${res.open === 1 ? "" : "s"} open` : "it waits on another task"}.`;
          return `✓ “${t.title}”`;
        });
        this.plugin.refreshViews();
        this.soon();
      });
    });
    const main = row.createDiv({ cls: "brewin-ptb-main" });
    const title = pressable(main.createSpan({ cls: "brewin-ptb-title", text: t.title }), { label: `${t.title} — open its window` });
    title.addEventListener("click", () => this.plugin.editPath(t.path));
    const meta: string[] = [];
    if (isDone && t.completed) meta.push(`done ${short(t.completed)}`);
    if (!isDone) {
      if (t.status === "someday") meta.push("someday");
      if (t.status === "hold") meta.push("on hold");
      if (t.scheduled) meta.push(`📅 ${short(t.scheduled)}`);
      if (t.due) meta.push(`${t.due < today ? "⚠️" : "🏁"} ${short(t.due)}`);
      if (t.priority === "high") meta.push("🔴 high");
      for (const c of t.contexts ?? []) meta.push(`@${c}`);
    }
    if (meta.length) main.createSpan({ cls: "brewin-ptb-meta", text: meta.join(" · ") });
    // Not on the calendar yet: one tap starts the focus timer on it.
    if (!isDone && !t.scheduled && this.plugin.settings.features?.focus !== false) {
      const timing = this.plugin.timer.isRunning(t.path);
      const b = row.createEl("button", { cls: "brewin-quick-focus" + (timing ? " is-timing" : ""), text: timing ? "⏸ Stop" : "▶ Focus" });
      b.setAttr("aria-label", timing ? `Stop the clock on “${t.title}” and log the time` : `Start the focus timer on “${t.title}”`);
      b.addEventListener("click", () => runAsync(async () => {
        if (timing) await this.plugin.pauseTimer();
        else await this.plugin.quickFocus(t);
        this.plugin.refreshViews();
        this.draw();
      }));
    }
  }

  private newTask(): void {
    const src = new ProjectTaskSource(this.plugin.app, this.plugin.settings);
    const name = this.path.split("/").pop()?.replace(/\.md$/, "") ?? this.path;
    new CaptureModal(this.plugin.app, this.plugin.store, this.plugin.settings, () => {
      this.plugin.refreshViews();
      this.soon();
    })
      .withPreset({ project: { link: src.linkTo(this.path), name } })
      .open();
  }
}
