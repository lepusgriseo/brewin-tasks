// "?" — the keys a view answers to.

import { App, Modal } from "obsidian";
import { CAL_KEYS, DASH_KEYS, PROJECT_KEYS } from "./keys";

export class KeysModal extends Modal {
  constructor(app: App, private which: "dashboard" | "calendar" | "project") {
    super(app);
  }

  onOpen(): void {
    this.modalEl.addClass("brewin-planner-window");
    const { contentEl } = this;
    this.modalEl.addClass("brewin-keys-modal");
    contentEl.createEl("h3", { text: this.which === "calendar" ? "Keys on the calendar" : this.which === "project" ? "Keys in a project" : "Keys on the dashboard" });
    const keys = (rows: [string, string][]) => {
      const list = contentEl.createEl("dl", { cls: "brewin-keys" });
      for (const [key, does] of rows) {
        list.createEl("dt").createEl("kbd", { text: key });
        list.createEl("dd", { text: does });
      }
    };
    if (this.which === "project") {
      keys(PROJECT_KEYS);
      contentEl.createEl("h4", { text: "And on its tasks, as on the dashboard" });
    }
    keys(this.which === "calendar" ? CAL_KEYS : DASH_KEYS);
    contentEl.createEl("p", { cls: "setting-item-description", text: "They work while the view is the active pane, and never while you're typing in a box." });
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
