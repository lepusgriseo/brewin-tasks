// The dashboard's state: its fields, constructor and the few things a project tab overrides.
// One layer of the dashboard view, split out of dashboardView.ts: a chain of abstract classes, each a
// layer on the one before, ending in DashboardView. Members were moved as they were written.

import { ItemView, Platform, WorkspaceLeaf } from "obsidian";
import { todayISO } from "./dates";
import { ProjectTask } from "./projectTasks";
import type { ChecklistItem } from "./checklist";
import { Milestone } from "./milestones";
import { buildIndex, TaskIndex } from "./hierarchy";
import { TimeReport } from "./timeReport";
import { CalendarPane } from "./calendarView";
import type BrewinTasksPlugin from "./main";
import { LogEntry } from "./projects";
import { StepCounts } from "./projectStats";
import { GroupBy, viewCounts } from "./dashMenu";
import { DashView } from "./views";
import { Task } from "./types";
import { BREWIN_VIEW_TYPE, MenuProject } from "./dashShared";

export abstract class DashBase extends ItemView {
  // Provided by a layer further down the chain.
  abstract render(): Promise<void>;

  protected contextFilter: string | null = null;

  /** A status flag's id: the list narrowed to tasks carrying it. */
  protected flagFilter: string | null = null;

  protected groupBy: GroupBy = "date";

  /** One of the user's attributes and a value: the list narrowed to tasks with it. */
  protected attrFilter: { key: string; value: string } | null = null;

  /** Which dashboard view is showing. */
  protected view: DashView = "today";

  /** Hierarchy index for the current render pass. */
  protected index: TaskIndex = buildIndex([]);

  /** Every task (unfiltered), for the current render pass — lets a row check its own
   *  dependencies without a redundant full re-fetch. */
  protected allTasks: Task[] = [];

  /** Each project note's steps (with their completion dates) and log, read when a project view shows. */
  protected details = new Map<string, { steps: StepCounts; log: LogEntry[]; milestones: Milestone[] }>();

  /** Paths of parents whose subtasks are expanded (survives re-render). */
  protected expanded = new Set<string>();

  /** Tasks whose checklist is open beneath their row (survives re-render)… */
  protected checklistOpen = new Set<string>();

  /** …and those checklists' items, read before each full render draws them. */
  protected checklists = new Map<string, ChecklistItem[]>();

  /** Checkbox tasks from the rest of the vault (noteTasks.ts), read with each full render. */
  protected noteTaskList: ProjectTask[] = [];

  /**
   * Until when a click is the tail of a drop, so it doesn't also open the task (epoch ms). A time,
   * not a flag: on a touch screen a drag sends no click at all, and a flag left set ate the next tap.
   */
  protected suppressClickUntil = 0;

  /** Free-text filter applied to the current view. */
  protected query = "";

  /** Selection mode: rows gain a tick box and the bulk bar appears. */
  protected selecting = false;
  /** A phone keeps search shut behind its icon until it is asked for. */
  protected searchOpen = false;

  /** Paths of selected tasks (survives re-render). */
  protected selected = new Set<string>();

  constructor(leaf: WorkspaceLeaf, protected plugin: BrewinTasksPlugin) {
    super(leaf);
  }

  /**
   * A project's own tab (ProjectView): the dashboard locked to one project, with no menu. Null for
   * the dashboard itself. `isProjectTab` is true for a project tab before it knows its project.
   */
  protected standalonePath: string | null = null;

  protected isProjectTab = false;

  /** Lock this view to one project's page. */
  protected lockTo(path: string): void {
    this.standalonePath = path;
    this.project = path;
    this.view = "projects";
  }

  getViewType(): string {
    return BREWIN_VIEW_TYPE;
  }

  getDisplayText(): string {
    return "Brewin Planner";
  }

  getIcon(): string {
    return "checkmark";
  }

  /** The list area under the controls. Search and filters redraw only this. */
  protected bodyEl: HTMLElement | null = null;

  /** The task column — the one that scrolls — and the menu pane beside it (or, when narrow, over it). */
  protected mainEl: HTMLElement | null = null;

  protected menuEl: HTMLElement | null = null;

  /** Narrow — a phone, or a pane under `MENU_DRAWER_BELOW` wide: the menu is a drawer behind ☰. */
  protected drawer = false;

  /** The drawer is showing. Kept across redraws, so ticking a box doesn't slam it shut. */
  protected menuOpen = false;

  /** The menu is in reorder-and-hide mode. */
  protected menuEditing = false;

  /** One project shown on its own (its note's path) in place of a view. */
  protected project: string | null = null;

  /** Every project not yet done, with its open checkbox lines, read once per full render. */
  protected projects: MenuProject[] = [];

  /** What each view has left to do, for the menu and the ☰ dot. */
  protected counts: Record<DashView, number | null> = viewCounts([], todayISO());

  /** The ⏱ Time view's report; it keeps its period and tab between redraws. */
  protected timeReportState: TimeReport | null = null;

  protected get timeReport(): TimeReport {
    return (this.timeReportState ??= new TimeReport(this.plugin, () => void this.render(), () => this.leaf));
  }

  /** How many finished days the Logbook shows; it grows by two weeks each time you ask for more. */
  protected logbookDays = 14;

  protected abstract renderBurger(bar: HTMLElement): void;

  /** The 📆 Calendar view's calendar; it keeps its view, day and folded sections between redraws. */
  protected calendarPaneState: CalendarPane | null = null;

  /** Made when first needed, drawn into whichever element the redraw has just built. */
  protected calendarPane(host: HTMLElement): CalendarPane {
    if (!this.calendarPaneState) this.calendarPaneState = new CalendarPane(this.plugin, host, () => this.leaf);
    else this.calendarPaneState.mount(host);
    this.calendarPaneState.lead = Platform.isPhone ? (bar) => this.renderBurger(bar) : null;
    return this.calendarPaneState;
  }

  /** Project steps for Today, read with each full render (only while Today is shown). */
  protected stepList: ProjectTask[] = [];

  /** Bumped by every render, so an earlier one that finishes late can't draw over a newer one. */
  protected renderSeq = 0;

  /** ☰, when the menu is a drawer — where focus goes back to as it shuts. */
  protected burgerEl: HTMLElement | null = null;

  /** Ties ☰ to the drawer it opens, for screen readers. */
  protected readonly menuId = `brewin-menu-${Math.random().toString(36).slice(2, 8)}`;

  /** Sections folded away this session, by key — they stay folded across redraws. The Birthdays
   *  page's long tail (everyone without a date) starts folded. */
  protected folded = new Set<string>(["bday-nodate", "bday-hidden", "bday-died"]);

  /** Whether Today's "Overdue in projects" group is unfolded (kept across redraws). */
  protected lateStepsOpen = false;
}
