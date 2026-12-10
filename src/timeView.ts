import { ItemView, WorkspaceLeaf } from "obsidian";
import { restoreFocus, saveFocus } from "./a11y";
import { TimeReport } from "./timeReport";
import type BrewinTasksPlugin from "./main";

export const TIME_VIEW_TYPE = "brewin-time";

/** The time report in a pane of its own — the same report as the dashboard's ⏱ Time view (timeReport.ts). */
export class TimeView extends ItemView {
  private report: TimeReport;

  constructor(leaf: WorkspaceLeaf, private plugin: BrewinTasksPlugin) {
    super(leaf);
    this.report = new TimeReport(plugin, () => this.render(), () => this.leaf);
  }

  getViewType(): string {
    return TIME_VIEW_TYPE;
  }
  getDisplayText(): string {
    return "Time";
  }
  getIcon(): string {
    return "clock";
  }

  async onOpen(): Promise<void> {
    this.render();
  }

  render(): void {
    const root = this.contentEl;
    // Each button redraws the report; the keyboard stays on the one pressed.
    const focus = saveFocus(root);
    root.empty();
    this.report.render(root);
    restoreFocus(root, focus);
  }
}
