import { App, Modal } from "obsidian";

/**
 * Minimal confirm dialog used before bulk/irreversible-ish actions. The main button has the focus,
 * so Enter confirms and Escape cancels — except for a deletion (`danger`), where Cancel has it and
 * the button says what it does in red.
 */
export class ConfirmModal extends Modal {
  constructor(
    app: App,
    private opts: { title: string; body: string; cta: string; onConfirm: () => void; danger?: boolean }
  ) {
    super(app);
  }

  onOpen(): void {
    this.modalEl.addClass("brewin-planner-window");
    const { contentEl } = this;
    contentEl.createEl("h3", { text: this.opts.title });
    contentEl.createEl("p", { text: this.opts.body });
    const btns = contentEl.createDiv({ cls: "brewin-capture-buttons" });
    const cancel = btns.createEl("button", { text: "Cancel" });
    cancel.addEventListener("click", () => this.close());
    const cta = btns.createEl("button", { text: this.opts.cta, cls: this.opts.danger ? "mod-warning" : "mod-cta" });
    cta.addEventListener("click", () => {
      this.close();
      this.opts.onConfirm();
    });
    window.setTimeout(() => (this.opts.danger ? cancel : cta).focus(), 0);
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

/** A few lines of explanation with an OK button: "why does it say At risk?". */
export class InfoModal extends Modal {
  constructor(
    app: App,
    private opts: { title: string; lines: string[]; cls?: string }
  ) {
    super(app);
  }

  onOpen(): void {
    this.modalEl.addClass("brewin-planner-window");
    const { contentEl } = this;
    if (this.opts.cls) this.modalEl.addClass(this.opts.cls);
    contentEl.createEl("h3", { text: this.opts.title });
    const list = contentEl.createEl("ul", { cls: "brewin-info-lines" });
    for (const line of this.opts.lines) list.createEl("li", { text: line });
    const btns = contentEl.createDiv({ cls: "brewin-capture-buttons" });
    const ok = btns.createEl("button", { text: "OK", cls: "mod-cta" });
    ok.addEventListener("click", () => this.close());
    window.setTimeout(() => ok.focus(), 0);
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
