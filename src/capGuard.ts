// The cap: a few projects active at once (three by default). Making one more active asks which active
// project to park first — a swap, never an addition, as the Operating System puts it. A cap of 0 in
// settings turns this off.

import { App, Modal } from "obsidian";
import type BrewinTasksPlugin from "./main";
import { capRoom, ProjectInfo } from "./projects";
import { runAsync } from "./runAsync";

class CapModal extends Modal {
  private settled = false;

  constructor(
    app: App,
    private o: { cap: number; name: string; active: ProjectInfo[]; park: (p: ProjectInfo) => Promise<void>; done: (room: boolean) => void }
  ) {
    super(app);
  }

  onOpen(): void {
    this.modalEl.addClass("brewin-planner-window");
    const { contentEl } = this;
    this.modalEl.addClass("brewin-cap-modal");
    contentEl.createEl("h3", { text: "The cap is full" });
    contentEl.createEl("p", {
      cls: "setting-item-description",
      text: `${this.o.active.length} projects are active, and the cap is ${this.o.cap}. To make “${this.o.name}” active, park one of them first: it keeps its note and its steps exactly as they are.`,
    });
    const list = contentEl.createDiv({ cls: "brewin-cap-list" });
    for (const p of this.o.active) {
      const row = list.createDiv({ cls: "brewin-cap-row" });
      row.createSpan({ cls: "brewin-cap-name", text: p.name });
      const b = row.createEl("button", { text: "⏸ Park" });
      b.setAttr("aria-label", `Park ${p.name}`);
      b.addEventListener("click", () => runAsync(async () => {
        b.disabled = true;
        await this.o.park(p);
        this.finish(true);
      }));
    }
    const btns = contentEl.createDiv({ cls: "brewin-capture-buttons" });
    btns.createEl("button", { text: "Keep things as they are" }).addEventListener("click", () => this.finish(false));
  }

  private finish(room: boolean): void {
    if (this.settled) return;
    this.settled = true;
    this.close();
    this.o.done(room);
  }

  onClose(): void {
    this.contentEl.empty();
    if (!this.settled) {
      this.settled = true;
      this.o.done(false);
    }
  }
}

/**
 * Room for `path` (or a new project, with null) to be active: at once when the cap allows it,
 * otherwise after one of the active projects is parked. False when the user keeps things as they are.
 */
export function ensureRoom(app: App, plugin: BrewinTasksPlugin, path: string | null, name: string): Promise<boolean> {
  const cap = plugin.settings.projectCap;
  const { active, room } = capRoom(plugin.projects.list(), cap, path);
  if (room) return Promise.resolve(true);
  return new Promise((resolve) => {
    new CapModal(app, {
      cap,
      name,
      active,
      park: async (p) => {
        await plugin.act(async () => {
          await plugin.projects.setStatus(p, "parked");
          return `⏸ ${p.name} is parked`;
        });
      },
      done: resolve,
    }).open();
  });
}
