// The small prompts the dashboard opens: a subtask, a context, an estimate.

import { App, Modal, Notice } from "obsidian";
import { isSubmitKey } from "./a11y";
import { canonicaliseContext, ContextIndex } from "./contexts";
import { parseEstimate } from "./estimate";

/** One-field prompt for adding a subtask under an existing task. */
export class SubtaskPrompt extends Modal {
  constructor(app: App, private parentTitle: string, private onSubmit: (title: string) => void) {
    super(app);
  }

  onOpen(): void {
    this.modalEl.addClass("brewin-planner-window");
    const { contentEl } = this;
    contentEl.createEl("h3", { text: "Add subtask" });
    contentEl.createDiv({ cls: "brewin-capture-hint", text: `Under: ${this.parentTitle}` });
    const input = contentEl.createEl("input", { type: "text", cls: "brewin-capture-title", placeholder: "What needs doing?" });
    input.setAttr("aria-label", "Subtask");
    const submit = () => {
      const v = input.value.trim();
      if (!v) return;
      this.onSubmit(v);
      this.close();
    };
    input.addEventListener("keydown", (e) => {
      if (isSubmitKey(e)) submit();
    });
    window.setTimeout(() => input.focus(), 0);
    const btns = contentEl.createDiv({ cls: "brewin-capture-buttons" });
    btns.createEl("button", { text: "Cancel" }).addEventListener("click", () => this.close());
    btns.createEl("button", { text: "Add", cls: "mod-cta" }).addEventListener("click", submit);
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

/** One-field prompt for a context, with the vault's existing values offered. */
export class ContextPromptModal extends Modal {
  private value = "";
  constructor(app: App, private index: ContextIndex, private onSubmit: (v: string) => void) {
    super(app);
  }
  onOpen(): void {
    this.modalEl.addClass("brewin-planner-window");
    const { contentEl } = this;
    contentEl.createEl("h3", { text: "Add a context" });
    const input = contentEl.createEl("input", { type: "text" });
    input.placeholder = this.index.suggestions.slice(0, 3).join(", ") || "home";
    input.setAttr("aria-label", "Context");
    input.addClass("brewin-input-full");
    input.addEventListener("input", () => (this.value = input.value));
    input.addEventListener("keydown", (e: KeyboardEvent) => {
      if (isSubmitKey(e)) {
        e.preventDefault();
        this.submit();
      }
    });
    window.setTimeout(() => input.focus(), 0);

    const chips = contentEl.createDiv({ cls: "brewin-ctx-chips" });
    for (const c of this.index.suggestions.slice(0, 12)) {
      chips.createEl("button", { cls: "brewin-chip-mini", text: c }).addEventListener("click", () => {
        this.value = c;
        this.submit();
      });
    }
    const btns = contentEl.createDiv({ cls: "brewin-modal-btns" });
    btns.createEl("button", { text: "Cancel" }).addEventListener("click", () => this.close());
    btns.createEl("button", { text: "Add", cls: "mod-cta" }).addEventListener("click", () => this.submit());
  }
  private submit(): void {
    // Snap to the vault's preferred spelling, exactly as the task window does.
    const v = canonicaliseContext(this.value, this.index);
    this.close();
    if (v) this.onSubmit(v);
  }
  onClose(): void {
    this.contentEl.empty();
  }
}

/** One-field prompt for an effort estimate. */
export class EstimatePromptModal extends Modal {
  private raw = "";
  constructor(app: App, private onSubmit: (minutes: number | null) => void) {
    super(app);
  }
  onOpen(): void {
    this.modalEl.addClass("brewin-planner-window");
    const { contentEl } = this;
    contentEl.createEl("h3", { text: "Set an estimate" });
    contentEl.createEl("p", {
      cls: "brewin-modal-sub",
      text: "45 · 45m · 1h · 1h30 · 1.5h — leave blank to clear.",
    });
    const input = contentEl.createEl("input", { type: "text" });
    input.placeholder = "30m";
    input.setAttr("aria-label", "Estimate");
    input.addClass("brewin-input-full");
    input.addEventListener("input", () => (this.raw = input.value));
    input.addEventListener("keydown", (e: KeyboardEvent) => {
      if (isSubmitKey(e)) {
        e.preventDefault();
        this.submit();
      }
    });
    window.setTimeout(() => input.focus(), 0);

    const quick = contentEl.createDiv({ cls: "brewin-ctx-chips" });
    for (const preset of ["15m", "30m", "45m", "1h", "2h"]) {
      quick.createEl("button", { cls: "brewin-chip-mini", text: preset }).addEventListener("click", () => {
        this.raw = preset;
        this.submit();
      });
    }
    const btns = contentEl.createDiv({ cls: "brewin-modal-btns" });
    btns.createEl("button", { text: "Cancel" }).addEventListener("click", () => this.close());
    btns.createEl("button", { text: "Set", cls: "mod-cta" }).addEventListener("click", () => this.submit());
  }
  private submit(): void {
    const raw = this.raw.trim();
    const minutes = raw ? parseEstimate(raw) : null;
    if (raw && minutes == null) {
      new Notice("Couldn't read that — try 45m, 1h or 1h30.");
      return;
    }
    this.close();
    this.onSubmit(minutes);
  }
  onClose(): void {
    this.contentEl.empty();
  }
}
