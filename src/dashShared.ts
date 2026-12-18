// What the dashboard's layers share: which views a feature owns, board defaults, small date labels.

import { ProjectTask } from "./projectTasks";
import { featureOn, FeatureKey } from "./settings";
import type { ProjectInfo } from "./projects";
import { BoardField } from "./board";
import { DashView } from "./views";

/** The views that belong to a feature, shown only while it is on. */
export const VIEW_FEATURE: Partial<Record<DashView, FeatureKey>> = { projects: "projects", goals: "goals", birthdays: "birthdays", deliveries: "deliveries" };

export function viewOn(s: Parameters<typeof featureOn>[0], view: DashView): boolean {
  const f = VIEW_FEATURE[view];
  return !f || featureOn(s, f);
}

export const BREWIN_VIEW_TYPE = "brewin-tasks-dashboard";

/** The views that can be a board, and what their columns are until the user picks. */
export const BOARD_DEFAULT: Partial<Record<DashView, BoardField>> = {
  today: "status",
  week: "day",
  inbox: "status",
  anytime: "context",
  attention: "status",
  all: "status",
  projects: "project",
};

/** Below this width the menu stops being a column and becomes a drawer behind ☰. */
export const MENU_DRAWER_BELOW = 620;

/** A project as the dashboard shows it: the note's own fields, and its open checkbox lines. */
export interface MenuProject {
  path: string;
  name: string;
  info: ProjectInfo;
  inline: ProjectTask[];
}

export const PRIORITY_ICON: Record<string, string> = { high: "🔴", normal: "", low: "🔽" };

/** "Fri 31 Jul" — compact enough for a board column header. */
export function shortDate(iso: string): string {
  const d = new Date(iso + "T00:00:00Z");
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

/** "Monday 27 July" — UTC-parsed so it can't drift a day across a timezone boundary. */
export function prettyDate(iso: string): string {
  const d = new Date(iso + "T00:00:00Z");
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
}
