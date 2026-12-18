// A project's own tab: the dashboard locked to one project, with no menu.

import { WorkspaceLeaf, ViewStateResult } from "obsidian";
import type BrewinTasksPlugin from "./main";
import { DashboardView } from "./dashboardView";

export const PROJECT_VIEW_TYPE = "brewin-tasks-project";

/**
 * One project in a tab of its own — the project's page from the dashboard, without the menu — so
 * it can be pinned, split beside the calendar or dragged into a window. Remembers its project
 * across restarts, and follows the note when it's renamed.
 */
export class ProjectView extends DashboardView {
  constructor(leaf: WorkspaceLeaf, plugin: BrewinTasksPlugin) {
    super(leaf, plugin);
    this.isProjectTab = true;
  }

  getViewType(): string {
    return PROJECT_VIEW_TYPE;
  }
  getDisplayText(): string {
    return this.standalonePath?.split("/").pop()?.replace(/\.md$/, "") ?? "Project";
  }
  getIcon(): string {
    return "zap";
  }
  getState(): Record<string, unknown> {
    return { path: this.standalonePath };
  }

  async setState(state: unknown, result: ViewStateResult): Promise<void> {
    const path = (state as { path?: unknown } | null)?.path;
    if (typeof path === "string" && path) this.lockTo(path);
    await super.setState(state, result);
    this.showName();
    await this.render();
  }

  /** The project this tab shows, for the plugin's rename handling. */
  get path(): string | null {
    return this.standalonePath;
  }

  /** The project's note was renamed or moved: show it under its new path. */
  retarget(path: string): void {
    this.followRename(path);
  }
}
