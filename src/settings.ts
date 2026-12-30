import { TASK_WINDOW_FIELDS, TaskWindowField } from "./taskWindow";
import { App, Notice, PluginSettingTab, TextComponent, TFolder, SettingDefinitionItem, SettingDefinition, SettingDefinitionPage } from "obsidian";
import { Defs, grouped, heading, note, settingRow, Heading, group } from "./settingDefs";
import type { CalView } from "./calendar";
import type { SavedFilter } from "./dashMenu";
import { BUILTIN_STATUSES, FLAG_SUGGESTIONS, flagText, moveFlag, StatusFlag, uniqueFlagId } from "./statusFlags";
import { ConfirmModal } from "./confirmModal";
import { PromptModal } from "./promptModal";
import type { Status } from "./types";
import { ATTR_KINDS, TaskAttribute } from "./attributes";
import { AttributeModal } from "./attributeModal";
import { PROJECT_FIELDS } from "./projects";
import type BrewinTasksPlugin from "./main";
import { cleanFolder, matchFolderCase } from "./paths";
import { runAsync } from "./runAsync";

/** The settings that are folders — tidied on load and as they're typed (see paths.ts). */
export const FOLDER_KEYS = [
  "itemsFolder",
  "routinesFolder",
  "doneFolder",
  "projectsFolder",
  "eventsFolder",
  "eventsArchiveFolder",
  "tripsFolder",
  "templatesFolder",
  "peopleFolder",
  "accountabilityFolder",
  "dayNotesFolder",
  "goalsFolder",
] as const;
export type FolderKey = (typeof FOLDER_KEYS)[number];

/** Another calendar the Planner shows (an .ics subscription). Its address is kept per device, not here. */
export interface IcsCalendar {
  id: string;
  name: string;
  color: string;
  /** Its timed events take up time: Today's free time, Plan my day. */
  busy: boolean;
  show: boolean;
}

/** What a calendar is called until its first fetch gives its own name. */
export const NEW_CALENDAR_NAME = "New calendar";

export interface Category {
  name: string;
  color: string; // hex
}

/** Features with a switch of their own in settings. Reminders and the Fitness plan keep their older switches. */
export type FeatureKey = "projects" | "goals" | "birthdays" | "focus" | "planDay" | "noteTasks" | "deliveries";
export const FEATURE_KEYS: FeatureKey[] = ["projects", "goals", "birthdays", "focus", "planDay", "noteTasks", "deliveries"];

/** Is this feature switched on? (Missing from older settings: on.) */
export function featureOn(s: { features?: Partial<Record<FeatureKey, boolean>> }, key: FeatureKey): boolean {
  return s.features?.[key] !== false;
}

export interface BrewinSettings {
  itemsFolder: string;
  routinesFolder: string;
  doneFolder: string;
  projectsFolder: string;
  /** Goal notes (tagged #goal) — the 🎯 Goals view, with the projects that name each in `goal:`. */
  goalsFolder: string;
  eventsFolder: string;
  eventsArchiveFolder: string;
  /** Scanned by the event modal's "Link trip…" picker. */
  tripsFolder: string;
  /** Where the task/event template library lives — one note per template. */
  templatesFolder: string;
  /** Show the "this month" task panel to the right of the Month calendar view. */
  showMonthTasks: boolean;
  /** Whether that month-tasks panel is expanded (persisted, like the other panels).
   *  Collapsed it's a thin strip — its fixed width makes the Month grid unusable on a phone. */
  monthTasksOpen: boolean;
  /** Show the "this week" task panel beside the Week calendar view — the loose bucket for
   *  tasks to do sometime this week, draggable onto a day or time slot. */
  showWeekTasks: boolean;
  /** Whether that week-tasks panel is expanded (persisted). */
  weekTasksOpen: boolean;
  hubNote: string;
  contexts: string[];
  categories: Category[];
  showProjectTasks: boolean;
  showCompleted: boolean;
  showTasksOnCalendar: boolean;
  showEventsOnCalendar: boolean;
  showProjectTasksOnCalendar: boolean;
  /** Event categories currently hidden on the calendar (toggled from the legend). */
  hiddenCategories: string[];
  /** Show the time-tracked line, with its way into the Time report, in the calendar view. */
  showTimePanel: boolean;
  /** 0 = Sunday, 1 = Monday. */
  firstDayOfWeek: number;
  /** Which view the calendar pane opens on (month/week/day always reset to this — nothing persists it). */
  defaultCalendarView: CalView;
  /** Default block length (minutes) when a task is dropped onto a time slot. */
  defaultTaskMinutes: number;
  /** "Fill free time" (in Plan my day) only ever searches within this window — never into the past. */
  autoScheduleStart: string; // "HH:MM"
  autoScheduleEnd: string; // "HH:MM"
  /** Week/Day grid resolution: one row per 60, 30 or 15 minutes. */
  timeSlotMinutes: 60 | 30 | 15;
  /** Hours a day you consider trackable — the denominator for unallocated time. */
  trackedDayHours: number;
  /** Include an "unallocated" slice in the time breakdown. */
  showUnallocated: boolean;
  /** Whether the ALL DAY band in Week/Day view is expanded (it eats phone screen). */
  allDayOpen: boolean;
  /** Block length on the hour grid for one time-slot of a multi-slot task. */
  slotBlockMinutes: number;
  /** Press-and-hold duration (ms) before an item becomes draggable. */
  dragHoldMs: number;

  // ── Reminders (foreground only — nothing fires while Obsidian is closed) ──
  remindersEnabled: boolean;
  /** Minutes of warning before a timed item. */
  reminderLeadMinutes: number;
  /** Also fire as the item begins. */
  reminderAtStart: boolean;
  /** How late a reminder may be and still fire, so a restart isn't an alarm storm. */
  reminderGraceMinutes: number;
  reminderSound: boolean;
  reminderVibrate: boolean;
  /** Desktop only: also raise a real OS notification, which reaches you when unfocused. */
  reminderSystemNotification: boolean;
  /** "HH:MM" morning summary of what's due; blank turns it off. */
  reminderDigestTime: string;

  // ── Cross-plugin backlog ───────────────────────────────────────────────────
  /** Where the shared backlog notes (this plugin's own + the sibling Brewin plugins') live. */
  accountabilityFolder: string;
  /** Fold Brewin Habits' and Brewin Fitness's backlog into the morning digest, not just tasks. */
  digestIncludeCrossPlugin: boolean;
  /** Brewin Habits' routines (habit stacks) as cards on Today. */
  showRoutines: boolean;
  /** A fresh dashboard leaf opens on Attention instead of Today when there's backlog. Only
   *  checked once per leaf open — never yanks you off a tab you're already on. */
  dashboardDefaultToAttentionWhenBehind: boolean;

  // ── 1.51: phone-first review ────────────────────────────────────────────────
  /** Draw Brewin Fitness's active plan on the calendar and in Today. */
  trainingOnCalendar: boolean;
  /** When each of a day's sessions starts, in order — "06:15, 20:00" is morning then evening. */
  trainingTimes: string;
  /** How long a session block is drawn. */
  trainingMinutes: number;
  /** File done tasks into the Done folder this many days after completion; 0 turns it off. */
  autoArchiveDoneDays: number;
  /** Desktop only: dashboard and time report in the right sidebar. Phones always use the main area. */
  dashboardInSidebar: boolean;

  // ── 1.52: the dashboard's menu pane ─────────────────────────────────────────
  /** Wide screens: the menu folded to a rail of icons. A phone always uses the drawer instead. */
  menuCollapsed: boolean;
  /** The views in the menu, top to bottom. Empty means the default order. */
  menuOrder: string[];
  /** Menu entries the user has hidden, by key (`view:all`, `section:links`, `project:<path>`…). */
  menuHidden: string[];
  /** Menu sections folded shut, by id. */
  menuFolded: string[];
  /** Named dashboard states, in the order they were saved. */
  savedFilters: SavedFilter[];

  // ── 1.57: the user's own statuses ──────────────────────────────────────────
  /** Status flags, in menu order. Each stands for a built-in status — see `statusFlags.ts`. */
  statusFlags: StatusFlag[];

  // ── 1.58: the focus timer ───────────────────────────────────────────────────
  /** Each focus session also becomes a calendar event. */
  timerToCalendar: boolean;
  /** The event category (a subfolder of the events folder) focus sessions are filed under. */
  timerCategory: string;
  /** Closing a focus window while its clock runs asks first. */
  timerConfirmLeave: boolean;
  /** While a clock runs and its window is shut, a small timer floats over the workspace. */
  timerFloating: boolean;
  /** 1.69: the clock runs in Pomodoro rounds — work, a short break, and a long one every few rounds. */
  pomodoro: boolean;
  pomodoroWork: number;
  pomodoroShort: number;
  pomodoroLong: number;
  pomodoroEvery: number;

  // ── 1.59: attributes of the user's own ─────────────────────────────────────
  /** Made from the task window; one frontmatter property each — see `attributes.ts`. */
  attributes: TaskAttribute[];

  // ── 1.74: features that can be switched off ────────────────────────────────
  /** Each feature on or off; off hides it everywhere (views, buttons, calendar layers, commands). */
  features: Record<FeatureKey, boolean>;

  // ── 1.73: projects ──────────────────────────────────────────────────────────
  /** Attributes of the user's own on projects — a budget, a client — one property each on the project note. */
  projectAttributes: TaskAttribute[];
  /** Most projects active at once; making one more active asks which to park. 0: no cap. */
  projectCap: number;
  /**
   * Fields the task window offers only when switched on here. A task that already uses one always
   * shows it, so nothing is hidden from a task that has it.
   */
  taskWindowFields: Record<TaskWindowField, boolean>;
  /** A project opened from the dashboard opens in a tab of its own (one per project), which can be pinned. */
  projectsInOwnTab: boolean;

  // ── 1.60: a board for every view ────────────────────────────────────────────
  /** List or board, per view (`today`, `week`, `inbox`, `attention`, `all`, `projects`). */
  /** Each view's list or board — and for Projects, a timeline. */
  layouts: Record<string, "list" | "board" | "timeline" | "overview" | "gantt">;
  /** How far the project Gantt chart is zoomed. */
  ganttZoom: "day" | "week" | "month";
  /** What a view's board columns are (`BoardField`), per view. */
  boardBy: Record<string, string>;
  /** Today's ✅ Completed section is open. */
  todayDoneOpen: boolean;
  /** The first-run "Start here" card was put away. */
  startHereHidden: boolean;

  // ── 1.65: planning the day ──────────────────────────────────────────────────
  /** Show the "To plan" panel beside the Day, 3-day and Week calendars. */
  showPlanPanel: boolean;
  /** Whether that panel is open. */
  planPanelOpen: boolean;
  /** "HH:MM" — a notice offering Shut down; blank for none. */
  shutdownTime: string;
  /** Where the day notes are (`YYYY-MM-DD.md`) — Shut down opens today's. */
  dayNotesFolder: string;

  // ── 1.66: tasks from the rest of the vault ───────────────────────────────────
  /** Every open checkbox in a day note is a task on that day. */
  noteTasksDayNotes: boolean;
  /** Elsewhere, an open checkbox with a date (or #task) is a task. */
  noteTasksDated: boolean;
  /** Folders whose checkboxes are never read as tasks (beside the Planner's own and the templates). */
  noteTaskExclude: string[];

  // ── 1.68: other calendars ────────────────────────────────────────────────────
  icsCalendars: IcsCalendar[];

  // ── 1.62: task notes Bases can read ─────────────────────────────────────────
  /** Which round of property types has been set (`propertyTypes.ts`); 0 = never. */
  propertyTypesVersion: number;

  // ── 1.53: birthdays, from the people notes ─────────────────────────────────
  /** Where the people notes are; each one's `DOB::` line is its birthday. */
  peopleFolder: string;
  /** Draw birthdays on the calendar. */
  birthdaysOnCalendar: boolean;
  /** Name birthdays in the morning digest. */
  birthdayReminders: boolean;
  /** Days of warning before a birthday, as well as on the day itself; 0 is on the day only. */
  birthdayRemindDays: number;
}

/**
 * Folders whose path matches `path` ignoring case, found by walking down from the vault root one
 * segment at a time, so naming a folder never means listing every file in the vault.
 */
function foldersMatching(app: App, path: string): string[] {
  let level: TFolder[] = [app.vault.getRoot()];
  for (const segment of path.split("/")) {
    const want = segment.toLowerCase();
    level = level.flatMap((f) => f.children.filter((c): c is TFolder => c instanceof TFolder && c.name.toLowerCase() === want));
    if (!level.length) return [];
  }
  return level.map((f) => f.path);
}

export const DEFAULT_SETTINGS: BrewinSettings = {
  itemsFolder: "Planner/Tasks",
  routinesFolder: "Planner/Routines",
  doneFolder: "Planner/Tasks/Done",
  projectsFolder: "Projects",
  goalsFolder: "Planner/Goals",
  eventsFolder: "Planner/Events",
  eventsArchiveFolder: "Planner/Events/Archived",
  tripsFolder: "Planner/Trips",
  templatesFolder: "Planner/Templates",
  showMonthTasks: true,
  monthTasksOpen: true,
  showWeekTasks: true,
  weekTasksOpen: true,
  hubNote: "Planner",
  contexts: ["home", "work", "shopping", "errand", "journal"],
  categories: [
    { name: "General", color: "#6b7280" },
    { name: "Personal", color: "#22c55e" }, // green
    { name: "Professional", color: "#3b82f6" }, // blue
    { name: "Social", color: "#ec4899" }, // pink
    { name: "Projects", color: "#f59e0b" }, // amber
    { name: "Archived", color: "#94a3b8" }, // grey — past events kept visible
  ],
  showProjectTasks: true,
  showCompleted: false,
  showTasksOnCalendar: true,
  showEventsOnCalendar: true,
  showProjectTasksOnCalendar: true,
  hiddenCategories: [],
  showTimePanel: true,
  firstDayOfWeek: 1,
  defaultCalendarView: "month",
  defaultTaskMinutes: 60,
  autoScheduleStart: "09:00",
  autoScheduleEnd: "18:00",
  timeSlotMinutes: 60,
  trackedDayHours: 16, // waking hours, so "unallocated" isn't dominated by sleep
  showUnallocated: true,
  allDayOpen: true,
  slotBlockMinutes: 15,
  dragHoldMs: 450,
  trainingOnCalendar: true,
  trainingTimes: "06:15, 20:00",
  trainingMinutes: 45,
  autoArchiveDoneDays: 7,
  dashboardInSidebar: false,
  menuCollapsed: false,
  menuOrder: [],
  menuHidden: [],
  menuFolded: [],
  savedFilters: [],
  statusFlags: [],
  timerToCalendar: true,
  timerCategory: "Focus",
  pomodoro: false,
  pomodoroWork: 25,
  pomodoroShort: 5,
  pomodoroLong: 15,
  pomodoroEvery: 4,
  timerConfirmLeave: true,
  timerFloating: true,
  attributes: [],
  projectAttributes: [],
  projectCap: 3,
  taskWindowFields: { reminder: false, depends: false, checklist: false, endDate: false },
  projectsInOwnTab: true,
  features: { projects: true, goals: true, birthdays: true, focus: true, planDay: true, noteTasks: true, deliveries: true },
  layouts: {},
  ganttZoom: "week",
  boardBy: {},
  todayDoneOpen: false,
  startHereHidden: false,
  propertyTypesVersion: 0,
  showPlanPanel: true,
  planPanelOpen: true,
  shutdownTime: "",
  dayNotesFolder: "Daily notes",
  noteTasksDayNotes: true,
  noteTasksDated: true,
  noteTaskExclude: ["Templates", "Archive"],
  icsCalendars: [],
  peopleFolder: "People",
  birthdaysOnCalendar: true,
  birthdayReminders: true,
  birthdayRemindDays: 7,
  remindersEnabled: true,
  reminderLeadMinutes: 10,
  reminderAtStart: true,
  reminderGraceMinutes: 15,
  reminderSound: true,
  reminderVibrate: true,
  reminderSystemNotification: true,
  reminderDigestTime: "08:00",
  accountabilityFolder: "00_Systems/Accountability",
  digestIncludeCrossPlugin: true,
  showRoutines: true,
  dashboardDefaultToAttentionWhenBehind: true,
};

/** A number box: a phone shows its number pad for it, not the full keyboard. */
function numeric(t: TextComponent, mode: "numeric" | "decimal" = "numeric"): TextComponent {
  t.inputEl.inputMode = mode;
  return t;
}

/** Pixel height of one hour at each grid resolution — finer slots get a taller hour. */
export const HOUR_PX_BY_SLOT: Record<number, number> = { 60: 44, 30: 72, 15: 120 };

/** The category name used to colour project tasks surfaced on the calendar. */
export const PROJECTS_CATEGORY = "Projects";

/** Look up an event category's colour, defaulting to a neutral grey. */
export function categoryColor(settings: BrewinSettings, name: string): string {
  const c = settings.categories.find((x) => x.name.toLowerCase() === (name || "").toLowerCase());
  return c?.color ?? "#6b7280";
}

export class BrewinSettingTab extends PluginSettingTab {
  plugin: BrewinTasksPlugin;

  constructor(app: App, plugin: BrewinTasksPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  /**
   * A typed folder as the Planner keeps it: tidied as Obsidian spells paths, with the existing
   * folder's own capitals when only they differ, and the default when the box is emptied.
   */
  private folderValue(key: FolderKey, typed: string): string {
    const clean = cleanFolder(typed);
    if (!clean) return DEFAULT_SETTINGS[key];
    return matchFolderCase(clean, foldersMatching(this.app, clean));
  }

  /**
   * The settings window: general pages (folders, tasks, calendar, dashboard, the link to Habits and
   * Fitness), then a page per feature that says On or Off. A feature's page starts with its switch;
   * while it is off, that switch is all the page shows. Every row is built as it always was (allRows)
   * and filed onto its page by the heading it sits under, or by its own name where it sat under the
   * wrong one.
   */
  getSettingDefinitions(): SettingDefinitionItem[] {
    const s = this.plugin.settings;
    const rows = this.allRows();

    type PageKey = "folders" | "tasks" | "calendar" | "dashboard" | "link" | "projects" | "goals" | "birthdays" | "focus" | "reminders" | "training" | "planDay" | "noteTasks" | "calendars";
    const BY_HEADING: Record<string, PageKey> = {
      "Dashboard menu": "dashboard",
      Statuses: "tasks",
      Attributes: "tasks",
      "Event categories": "calendar",
      "Focus timer": "focus",
      Projects: "projects",
      Birthdays: "birthdays",
      "Training (Brewin Fitness)": "training",
      "Planning the day": "planDay",
      "Other calendars": "calendars",
      "Tasks in your notes": "noteTasks",
      Housekeeping: "tasks",
      Reminders: "reminders",
      "Cross-plugin backlog": "link",
    };
    const BY_NAME: Record<string, PageKey> = {
      "One-off tasks folder": "folders", "Recurring tasks folder": "folders", "Done folder": "folders", "Events folder": "folders",
      "Events archive folder": "folders", "Trips folder": "folders", "Templates folder": "folders",
      "Projects folder": "projects", "Goals folder": "goals",
      "Contexts to offer": "tasks", "Show what's done today": "tasks",
      "Reminder in the task window": "tasks", "Depends on in the task window": "tasks", "Checklist in the task window": "tasks", "End date in the task window": "tasks",
      "Project steps on the dashboard": "projects", "Project steps on the calendar": "projects",
      "Open the dashboard in the right sidebar": "dashboard",
      "Vibrate with a reminder": "reminders", "Also as a system notification": "reminders", "Test a reminder": "reminders",
      "Hold before dragging (ms)": "calendar", "Trackable hours per day": "calendar", "Task block length (minutes)": "calendar",
      "Calendar opens on": "calendar", "Weeks start on": "calendar",
      "Fill free time window start": "planDay", "Fill free time window end": "planDay",
    };
    /** Headings kept as sections inside a page that gathers more than one. */
    const SUBHEADINGS = new Set(["Statuses", "Attributes", "Event categories"]);

    const pages = new Map<PageKey, Defs>();
    let heading = "";
    for (const d of rows) {
      if (d instanceof Heading) {
        heading = d.text;
        if (SUBHEADINGS.has(heading)) {
          const key = BY_HEADING[heading];
          if (key) (pages.get(key) ?? pages.set(key, []).get(key)!).push(d);
        }
        continue;
      }
      const key: PageKey = BY_NAME[d.name] ?? BY_HEADING[heading] ?? (heading ? "tasks" : "calendar");
      (pages.get(key) ?? pages.set(key, []).get(key)!).push(d);
    }

    const save = async () => {
      await this.plugin.saveSettings();
      this.plugin.refreshViews();
    };
    /** A feature's switch, at the top of its page; it hides the rest of the page while off. */
    const SWITCH: Record<FeatureKey, string> = {
      projects: "Use projects",
      goals: "Use goals",
      birthdays: "Use birthdays",
      focus: "Use the focus timer",
      planDay: "Use day planning",
      noteTasks: "Read tasks in your notes",
      deliveries: "Use deliveries",
    };
    const featureSwitch = (key: FeatureKey, label: string, desc: string): SettingDefinition =>
      settingRow(label, desc, (row) => row.addToggle((t) =>
        t.setValue(featureOn(s, key)).onChange(async (v) => {
          s.features = { ...s.features, [key]: v };
          await save();
          this.update();
        })
      ));
    const onlyWhen = (items: Defs, on: () => boolean): Defs =>
      items.map((d) => (d instanceof Heading ? d : { ...d, visible: on }));
    const page = (name: string, desc: string, items: Defs, displayValue?: () => string): SettingDefinitionPage => ({
      type: "page",
      name,
      desc,
      ...(displayValue ? { displayValue } : {}),
      items: grouped(items),
    });
    const onOff = (on: () => boolean) => () => (on() ? "On" : "Off");
    const take = (key: PageKey) => pages.get(key) ?? [];
    /** A feature page: its switch, then everything else only while it is on. */
    const feature = (key: FeatureKey, page_: PageKey, title: string, desc: string, switchDesc: string) => {
      const on = () => featureOn(s, key);
      return page(title, desc, [featureSwitch(key, SWITCH[key], switchDesc), ...onlyWhen(take(page_), on)], onOff(on));
    };
    /** A feature whose switch is an older row of its own: that row first, the rest only while on. */
    const legacy = (page_: PageKey, switchName: string, on: () => boolean, title: string, desc: string) => {
      const items = take(page_);
      const sw = items.filter((d) => !(d instanceof Heading) && d.name === switchName);
      const rest = items.filter((d) => d instanceof Heading || d.name !== switchName);
      return page(title, desc, [...sw, ...onlyWhen(rest, on)], onOff(on));
    };
    const count = (n: () => number, one: string, many: string) => () => (n() ? `${n()} ${n() === 1 ? one : many}` : "None");

    // What a delivery is, and what Brewin Inventory adds when it's installed.
    const deliveryNote = (): SettingDefinition => {
      const inv = (this.app as unknown as { plugins?: { plugins?: Record<string, { api?: { version?: number; addItem?: unknown } }> } }).plugins?.plugins?.["brewin-inventory"]?.api;
      const withInv = inv?.version === 1 && typeof inv.addItem === "function";
      return note(`A delivery is a task with its stage, carrier and tracking number; the day it's due is the day it's expected. ${withInv ? "Brewin Inventory is installed: Something I'll keep adds the item too, and Delivered sets its bought date, place and the last day to send it back (Inventory's settings say how many days)." : "With Brewin Inventory installed, one window can add the item too."}`);
    };
    const general: SettingDefinitionPage[] = [
      page("📁 Folders", "Where tasks, events, trips and templates live.", take("folders")),
      page("☑️ Tasks", "Contexts, finished tasks, statuses and your own attributes.", take("tasks")),
      page("📅 Calendar", "What the calendar shows, its panels, dragging and event categories.", take("calendar")),
      page("☰ Dashboard and menu", "The menu, and where the dashboard opens.", take("dashboard")),
      page("🔗 Habits and Fitness", "The shared backlog with Brewin Habits and Brewin Fitness.", take("link")),
    ];
    const features: SettingDefinitionPage[] = [
      feature("projects", "projects", "⚡ Projects", "Project notes, the Projects view, the cap and project attributes.", "The Projects view, project tasks on the dashboard and calendar, the task list in project notes, and the project commands."),
      feature("goals", "goals", "🎯 Goals", "Goal notes, and the projects that serve them.", "The Goals view, and a project's goal."),
      feature("birthdays", "birthdays", "🎂 Birthdays", "Birthdays from your people notes.", "The Birthdays view, 🎂 on the calendar and birthdays in the morning summary."),
      feature("focus", "focus", "⏱️ Focus timer", "Timing a task, Pomodoro, and sessions on the calendar.", "⏱ and ▶ Focus buttons, the floating timer and the focus commands."),
      legacy("reminders", "Use reminders", () => s.remindersEnabled, "🔔 Reminders", "Reminders before tasks and events, and the morning summary."),
      legacy("training", "Show the Fitness plan", () => s.trainingOnCalendar, "🏋️ Training", "Brewin Fitness's plan on the calendar."),
      feature("planDay", "planDay", "🗓️ Planning the day", "Plan my day, Shut down the day, and the “To plan” panel.", "Plan my day and Shut down the day, and the “To plan” panel beside the calendar."),
      feature("noteTasks", "noteTasks", "📝 Tasks in your notes", "Checkboxes in other notes, read as tasks.", "Dated checkboxes and #task lines in your notes show with your tasks."),
      page("📦 Deliveries", "Parcels on their way: stages, carriers and tracking, and Brewin Inventory joined in.", [
        featureSwitch("deliveries", SWITCH.deliveries, "The Deliveries view, Delivery in the ＋ window, 📦 on Today, and the Add a delivery command."),
        ...onlyWhen([deliveryNote()], () => featureOn(s, "deliveries")),
      ], onOff(() => featureOn(s, "deliveries"))),
      page("📡 Other calendars", "Calendars from elsewhere, shown read-only.", take("calendars"), count(() => s.icsCalendars.length, "calendar", "calendars")),
    ];
    const out: SettingDefinitionItem[] = [group("General", general), group("Features", features)];
    // Anything filed nowhere is still shown, rather than lost.
    const leftover = [...pages.entries()].filter(([k]) => !["folders", "tasks", "calendar", "dashboard", "link", "projects", "goals", "birthdays", "focus", "reminders", "training", "planDay", "noteTasks", "calendars"].includes(k));
    for (const [, items] of leftover) out.push(...grouped(items));
    return out;
  }

  /** Every settings row, in the order they were written, under the headings they were written with. */
  private allRows(): Defs {
    const defs: Defs = [];

    const folder = (name: string, desc: string, key: FolderKey) =>
      defs.push(settingRow(name, desc, (sr) => sr.addText((t) =>
          t
            .setValue(String(this.plugin.settings[key]))
            .onChange(async (v) => {
              this.plugin.settings[key] = this.folderValue(key, v);
              await this.plugin.saveSettings();
            })
        )));

    folder("One-off tasks folder", "Where new task notes are created.", "itemsFolder");
    folder("Recurring tasks folder", "Where recurring task notes live.", "routinesFolder");
    folder("Done folder", "Where 'Archive done' moves completed one-offs.", "doneFolder");
    folder("Projects folder", "Scanned for #project notes to surface their tasks.", "projectsFolder");
    folder("Goals folder", "Goal notes (tagged #goal, with a target_date) — the 🎯 Goals view shows each with the projects that name it in goal:.", "goalsFolder");
    folder("Events folder", "Where calendar event notes live.", "eventsFolder");
    folder("Events archive folder", "Where 'Archive past events' moves past events. Keep it inside the Events folder to keep them visible on the calendar (greyed).", "eventsArchiveFolder");
    folder("Trips folder", "Scanned by the event modal's 'Link trip…' picker.", "tripsFolder");
    folder(
      "Templates folder",
      "The library of task and event templates — one note each, carrying `planner_template: event` or `: task`. Adding a note adds a template; a per-template command appears after a reload.",
      "templatesFolder"
    );

    defs.push(settingRow("Contexts to offer", "Comma-separated. Offered as @tags when you capture a task.", (sr) => sr.addText((t) =>
        t.setValue(this.plugin.settings.contexts.join(", ")).onChange(async (v) => {
          this.plugin.settings.contexts = v
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean);
          await this.plugin.saveSettings();
        })
      )));

    // A note would be filed on the Calendar page (no heading above these rows), so the explanation rides on each row.
    for (const f of TASK_WINDOW_FIELDS) {
      defs.push(settingRow(f.name, `${f.desc} Left out of the task window unless switched on here, or the task already uses it.`, (sr) => sr.addToggle((t) =>
          t.setValue(this.plugin.settings.taskWindowFields[f.key]).onChange(async (v) => {
            this.plugin.settings.taskWindowFields[f.key] = v;
            await this.plugin.saveSettings();
          })
        )));
    }

    defs.push(settingRow("Project steps on the dashboard", "Open checkboxes in your project notes, shown with your tasks on Today and in the dashboard.", (sr) => sr.addToggle((t) =>
        t.setValue(this.plugin.settings.showProjectTasks).onChange(async (v) => {
          this.plugin.settings.showProjectTasks = v;
          await this.plugin.saveSettings();
          this.plugin.refreshViews();
        })
      )));

    defs.push(settingRow("Show what's done today", "A folding “Done today” list at the foot of the dashboard.", (sr) => sr.addToggle((t) =>
        t.setValue(this.plugin.settings.showCompleted).onChange(async (v) => {
          this.plugin.settings.showCompleted = v;
          await this.plugin.saveSettings();
          this.plugin.refreshViews();
        })
      )));

    defs.push(note("What the calendar draws. The legend on the calendar switches these too, and single event categories."));

    defs.push(settingRow("Tasks on the calendar", undefined, (sr) => sr.addToggle((t) =>
        t.setValue(this.plugin.settings.showTasksOnCalendar).onChange(async (v) => {
          this.plugin.settings.showTasksOnCalendar = v;
          await this.plugin.saveSettings();
          this.plugin.refreshViews();
        })
      )));

    defs.push(settingRow("Events on the calendar", undefined, (sr) => sr.addToggle((t) =>
        t.setValue(this.plugin.settings.showEventsOnCalendar).onChange(async (v) => {
          this.plugin.settings.showEventsOnCalendar = v;
          await this.plugin.saveSettings();
          this.plugin.refreshViews();
        })
      )));

    defs.push(settingRow("“This month” panel", "A panel beside the Month view for tasks to do sometime this month rather than on one day. Press-and-hold a row to drag it onto a day, or drag a task off the calendar onto the panel.", (sr) => sr.addToggle((t) =>
        t.setValue(this.plugin.settings.showMonthTasks).onChange(async (v) => {
          this.plugin.settings.showMonthTasks = v;
          await this.plugin.saveSettings();
          this.plugin.refreshViews();
        })
      )));

    defs.push(settingRow("“This week” panel", "A panel beside the Week view for tasks to do sometime this week. Press-and-hold a row to drag it onto a day or time slot, or drag a task off the calendar onto the panel.", (sr) => sr.addToggle((t) =>
        t.setValue(this.plugin.settings.showWeekTasks).onChange(async (v) => {
          this.plugin.settings.showWeekTasks = v;
          await this.plugin.saveSettings();
          this.plugin.refreshViews();
        })
      )));

    defs.push(settingRow("Time-tracked line", "Under the calendar legend: the hours tracked in the range you're viewing, and a way into the Time report.", (sr) => sr.addToggle((t) =>
        t.setValue(this.plugin.settings.showTimePanel).onChange(async (v) => {
          this.plugin.settings.showTimePanel = v;
          await this.plugin.saveSettings();
          this.plugin.refreshViews();
        })
      )));

    defs.push(settingRow("Project steps on the calendar", "Dated checkboxes from your project notes, in the Projects category's colour. Tap one to open its project.", (sr) => sr.addToggle((t) =>
        t.setValue(this.plugin.settings.showProjectTasksOnCalendar).onChange(async (v) => {
          this.plugin.settings.showProjectTasksOnCalendar = v;
          await this.plugin.saveSettings();
          this.plugin.refreshViews();
        })
      )));

    defs.push(settingRow("Count unallocated time", "In the time-by-category panel, the time no event covers.", (sr) => sr.addToggle((t) =>
        t.setValue(this.plugin.settings.showUnallocated).onChange(async (v) => {
          this.plugin.settings.showUnallocated = v;
          await this.plugin.saveSettings();
          this.plugin.refreshViews();
        })
      )));

    defs.push(heading("Dashboard menu"));
    defs.push(settingRow("Fold the menu to icons", "Wide screens only — the « at the foot of the menu does the same. A phone always opens it from ☰.", (sr) => sr.addToggle((t) =>
        t.setValue(this.plugin.settings.menuCollapsed).onChange(async (v) => {
          this.plugin.settings.menuCollapsed = v;
          await this.plugin.saveSettings();
          this.plugin.refreshViews();
        })
      )));
    defs.push(settingRow("Reset the menu", "Put the views back in their default order and show every hidden entry again. Saved filters are kept.", (sr) => sr.addButton((b) =>
        b.setButtonText("Reset").onClick(async () => {
          this.plugin.settings.menuOrder = [];
          this.plugin.settings.menuHidden = [];
          this.plugin.settings.menuFolded = [];
          await this.plugin.saveSettings();
          this.plugin.refreshViews();
        })
      )));

    this.displayStatusFlags(defs);
    this.displayTimer(defs);
    this.displayAttributes(defs);
    this.displayProjects(defs);

    defs.push(heading("Birthdays"));
    defs.push(settingRow("People folder", "Each note here is a person; the date in its DOB:: line is their birthday. Add Birthday:: hidden to a note to leave someone out.", (sr) => sr.addText((t) =>
        t.setValue(this.plugin.settings.peopleFolder).onChange(async (v) => {
          this.plugin.settings.peopleFolder = this.folderValue("peopleFolder", v);
          await this.plugin.saveSettings();
          await this.plugin.birthdays.loadAll();
          this.plugin.refreshViews();
        })
      )));
    defs.push(settingRow("Birthdays on the calendar", undefined, (sr) => sr.addToggle((t) =>
        t.setValue(this.plugin.settings.birthdaysOnCalendar).onChange(async (v) => {
          this.plugin.settings.birthdaysOnCalendar = v;
          await this.plugin.saveSettings();
          this.plugin.refreshViews();
        })
      )));
    defs.push(settingRow("Birthdays in the morning summary", "On the day, and a warning ahead of it. With the summary off, they get a notification of their own at 09:00.", (sr) => sr.addToggle((t) =>
        t.setValue(this.plugin.settings.birthdayReminders).onChange(async (v) => {
          this.plugin.settings.birthdayReminders = v;
          this.plugin.reminders?.markStale();
          await this.plugin.saveSettings();
        })
      )));
    defs.push(settingRow("Days of warning", "How many days before a birthday to mention it, to get a card or present in time. 0 is on the day only.", (sr) => sr.addText((t) =>
        numeric(t).setValue(String(this.plugin.settings.birthdayRemindDays)).onChange(async (v) => {
          const n = Number(v);
          this.plugin.settings.birthdayRemindDays = Number.isFinite(n) && n >= 0 && n <= 60 ? Math.round(n) : 7;
          this.plugin.reminders?.markStale();
          await this.plugin.saveSettings();
        })
      )));

    defs.push(heading("Training (Brewin Fitness)"));
    defs.push(settingRow("Show the Fitness plan", "Draw each day's sessions from Brewin Fitness's active plan on the calendar and in Today. Needs Brewin Fitness enabled.", (sr) => sr.addToggle((tg) =>
        tg.setValue(this.plugin.settings.trainingOnCalendar).onChange(async (v) => {
          this.plugin.settings.trainingOnCalendar = v;
          await this.plugin.saveSettings();
          this.plugin.refreshViews();
        })
      )));
    defs.push(settingRow("Session times", "When a day's sessions start, in order: morning first. A day with more sessions than times spaces the extras an hour apart.", (sr) => sr.addText((tx) =>
        tx.setPlaceholder("06:15, 20:00").setValue(this.plugin.settings.trainingTimes).onChange(async (v) => {
          this.plugin.settings.trainingTimes = v;
          await this.plugin.saveSettings();
          this.plugin.refreshViews();
        })
      )));
    defs.push(settingRow("Session length (minutes)", undefined, (sr) => sr.addText((tx) =>
        numeric(tx).setValue(String(this.plugin.settings.trainingMinutes)).onChange(async (v) => {
          const n = Number(v);
          if (Number.isFinite(n) && n >= 10 && n <= 300) {
            this.plugin.settings.trainingMinutes = Math.round(n);
            await this.plugin.saveSettings();
            this.plugin.refreshViews();
          }
        })
      )));

    defs.push(heading("Planning the day"));
    defs.push(note("Plan my day and Shut down are commands, buttons in Today, and buttons on the morning summary and the shut-down notice (Reminders)."));
    defs.push(settingRow("“To plan” panel on the calendar", "Beside the Day, 3-day and Week views: today's top three, what has no time yet, what's late and the inbox — drag any of them onto the clock.", (sr) => sr.addToggle((t) =>
        t.setValue(this.plugin.settings.showPlanPanel).onChange(async (v) => {
          this.plugin.settings.showPlanPanel = v;
          await this.plugin.saveSettings();
          this.plugin.refreshViews();
        })
      )));
    folder("Day notes folder", "Where the day notes (YYYY-MM-DD) are — Shut down opens today's.", "dayNotesFolder");

    this.otherCalendars(defs);

    defs.push(heading("Tasks in your notes"));
    defs.push(note("Checkbox lines in other notes show beside your task notes — in Today, Week, Needs attention, All and the calendar — " +
        "and are ticked, dated and changed in place on their lines. Task notes, projects and templates are never read this way."));
    const noteToggle = (name: string, desc: string, key: "noteTasksDayNotes" | "noteTasksDated") =>
      defs.push(settingRow(name, desc, (sr) => sr.addToggle((t) =>
          t.setValue(this.plugin.settings[key]).onChange(async (v) => {
            this.plugin.settings[key] = v;
            await this.plugin.saveSettings();
            this.plugin.refreshViews();
          })
        )));
    noteToggle("Every open box in a day note", "A to-do jotted in a day note is a task on that day, unless its line gives another date.", "noteTasksDayNotes");
    noteToggle("Dated or #task boxes in any other note", "A box with a date (📅 2026-11-02, [due:: 2026-11-02]…) or tagged #task. Other boxes stay plain checklists.", "noteTasksDated");
    defs.push(settingRow("Leave these folders out", "One folder per line. Their checkboxes are never read as tasks.", (sr) => sr.addTextArea((ta) => {
        ta.inputEl.rows = 3;
        ta.setValue(this.plugin.settings.noteTaskExclude.join("\n")).onChange(async (v) => {
          this.plugin.settings.noteTaskExclude = v.split("\n").map((f) => cleanFolder(f)).filter(Boolean);
          await this.plugin.saveSettings();
        });
      })));

    defs.push(heading("Housekeeping"));
    defs.push(settingRow("File done tasks after (days)", "Completed tasks move to the Done folder this many days after they were ticked, so the Items folder holds only live work. 0 turns it off.", (sr) => sr.addText((tx) =>
        numeric(tx).setValue(String(this.plugin.settings.autoArchiveDoneDays)).onChange(async (v) => {
          const n = Number(v);
          if (Number.isFinite(n) && n >= 0 && n <= 365) {
            this.plugin.settings.autoArchiveDoneDays = Math.round(n);
            await this.plugin.saveSettings();
          }
        })
      )));
    defs.push(settingRow("Open the dashboard in the right sidebar", "Desktop only: phones always open the dashboard and the time report in the main area.", (sr) => sr.addToggle((tg) =>
        tg.setValue(this.plugin.settings.dashboardInSidebar).onChange(async (v) => {
          this.plugin.settings.dashboardInSidebar = v;
          await this.plugin.saveSettings();
        })
      )));

    defs.push(heading("Reminders"));
    defs.push(note("Foreground only: reminders fire while Obsidian is open. Nothing fires when the app is " +
        "closed, or backgrounded on Android — plugins get no background execution."));

    defs.push(settingRow("Use reminders", undefined, (sr) => sr.addToggle((t) =>
        t.setValue(this.plugin.settings.remindersEnabled).onChange(async (v) => {
          this.plugin.settings.remindersEnabled = v;
          await this.plugin.saveSettings();
        })
      )));

    defs.push(settingRow("Remind me before", "Minutes of warning. Override per item with `remind: 30m`, or silence one with `remind: none`.", (sr) => sr.addText((t) =>
        numeric(t).setValue(String(this.plugin.settings.reminderLeadMinutes)).onChange(async (v) => {
          const n = Number(v);
          this.plugin.settings.reminderLeadMinutes = Number.isFinite(n) && n >= 0 && n <= 720 ? Math.round(n) : 10;
          await this.plugin.saveSettings();
        })
      )));

    defs.push(settingRow("Also remind at the start", undefined, (sr) => sr.addToggle((t) =>
        t.setValue(this.plugin.settings.reminderAtStart).onChange(async (v) => {
          this.plugin.settings.reminderAtStart = v;
          await this.plugin.saveSettings();
        })
      )));

    defs.push(settingRow("Ignore reminders older than", "Minutes. Stops a launch after lunch replaying the whole morning.", (sr) => sr.addText((t) =>
        numeric(t).setValue(String(this.plugin.settings.reminderGraceMinutes)).onChange(async (v) => {
          const n = Number(v);
          this.plugin.settings.reminderGraceMinutes = Number.isFinite(n) && n >= 0 ? Math.round(n) : 15;
          await this.plugin.saveSettings();
        })
      )));

    defs.push(settingRow("Morning summary at", "HH:MM: what's due today, in one notice. Blank for none.", (sr) => sr.addText((t) =>
        t.setPlaceholder("08:00").setValue(this.plugin.settings.reminderDigestTime).onChange(async (v) => {
          const s = v.trim();
          this.plugin.settings.reminderDigestTime = s === "" || /^\d{1,2}:\d{2}$/.test(s) ? s : "08:00";
          await this.plugin.saveSettings();
        })
      )));

    defs.push(settingRow("Shut down at", "HH:MM — a notice to close the day: what got done, and an answer for what's still open. Blank for none.", (sr) => sr.addText((t) =>
        t.setPlaceholder("18:00").setValue(this.plugin.settings.shutdownTime).onChange(async (v) => {
          const s = v.trim();
          this.plugin.settings.shutdownTime = s === "" || /^\d{1,2}:\d{2}$/.test(s) ? s : "";
          this.plugin.reminders?.markStale();
          await this.plugin.saveSettings();
        })
      )));

    defs.push(settingRow("Play a sound", "A short chime. Audio needs one tap anywhere in the app per session before it can play.", (sr) => sr.addToggle((t) =>
        t.setValue(this.plugin.settings.reminderSound).onChange(async (v) => {
          this.plugin.settings.reminderSound = v;
          await this.plugin.saveSettings();
        })
      )));

    defs.push(heading("Cross-plugin backlog"));
    defs.push(note("The morning summary and the Attention tab can also report what Brewin Habits and Brewin " +
        "Fitness say you're behind on, read from their shared backlog notes."));

    defs.push(settingRow("Accountability folder", "Where the shared backlog notes (this plugin's own + the sibling plugins') live.", (sr) => sr.addText((t) =>
        t.setValue(this.plugin.settings.accountabilityFolder).onChange(async (v) => {
          this.plugin.settings.accountabilityFolder = this.folderValue("accountabilityFolder", v);
          await this.plugin.saveSettings();
        })
      )));

    defs.push(settingRow("Show habit routines on Today", "Brewin Habits' morning and evening routines as cards on Today, ticked off in order there.", (sr) => sr.addToggle((t) =>
        t.setValue(this.plugin.settings.showRoutines).onChange(async (v) => {
          this.plugin.settings.showRoutines = v;
          await this.plugin.saveSettings();
          this.plugin.refreshViews();
        })
      )));

    defs.push(settingRow("Habits and training in the morning summary", "Off: the morning summary counts tasks only.", (sr) => sr.addToggle((t) =>
        t.setValue(this.plugin.settings.digestIncludeCrossPlugin).onChange(async (v) => {
          this.plugin.settings.digestIncludeCrossPlugin = v;
          this.plugin.reminders?.markStale();
          await this.plugin.saveSettings();
        })
      )));

    defs.push(settingRow("Open on Attention when behind", "A freshly opened dashboard opens on the Attention tab instead of Today when there's backlog.", (sr) => sr.addToggle((t) =>
        t.setValue(this.plugin.settings.dashboardDefaultToAttentionWhenBehind).onChange(async (v) => {
          this.plugin.settings.dashboardDefaultToAttentionWhenBehind = v;
          await this.plugin.saveSettings();
        })
      )));

    defs.push(settingRow("Vibrate with a reminder", "Android, where the device supports it.", (sr) => sr.addToggle((t) =>
        t.setValue(this.plugin.settings.reminderVibrate).onChange(async (v) => {
          this.plugin.settings.reminderVibrate = v;
          await this.plugin.saveSettings();
        })
      )));

    defs.push(settingRow("Also as a system notification", "Desktop: also raise an OS notification, so it reaches you when Obsidian isn't the focused window.", (sr) => sr.addToggle((t) =>
        t.setValue(this.plugin.settings.reminderSystemNotification).onChange(async (v) => {
          this.plugin.settings.reminderSystemNotification = v;
          await this.plugin.saveSettings();
        })
      )));

    defs.push(settingRow("Test a reminder", "Fires one right now — the quickest way to check sound and permissions.", (sr) => sr.addButton((b) => b.setButtonText("Test").onClick(() => this.plugin.reminders.testFire()))));

    defs.push(settingRow("Hold before dragging (ms)", "Milliseconds to press and hold before an item can be dragged. A plain tap always " +
          "opens the item instead. Lower is quicker; higher is harder to trigger by accident.", (sr) => sr.addText((t) =>
        numeric(t).setValue(String(this.plugin.settings.dragHoldMs)).onChange(async (v) => {
          const n = Number(v);
          this.plugin.settings.dragHoldMs = Number.isFinite(n) && n >= 100 && n <= 2000 ? Math.round(n) : 450;
          await this.plugin.saveSettings();
          this.plugin.refreshViews();
        })
      )));

    defs.push(settingRow("Trackable hours per day", "Your waking day — what unallocated time is measured against. Use 24 to count the whole day.", (sr) => sr.addText((t) =>
        numeric(t, "decimal").setValue(String(this.plugin.settings.trackedDayHours)).onChange(async (v) => {
          const n = Number(v);
          this.plugin.settings.trackedDayHours = Number.isFinite(n) && n > 0 && n <= 24 ? n : 16;
          await this.plugin.saveSettings();
          this.plugin.refreshViews();
        })
      )));


    defs.push(settingRow("Task block length (minutes)", "How long a task dragged onto a time on the calendar is, when it has no estimate.", (sr) => sr.addText((t) =>
        numeric(t).setValue(String(this.plugin.settings.defaultTaskMinutes)).onChange(async (v) => {
          const n = Number(v);
          this.plugin.settings.defaultTaskMinutes = Number.isFinite(n) && n > 0 ? Math.round(n) : 60;
          await this.plugin.saveSettings();
        })
      )));

    const timeOfDay = (name: string, desc: string, key: "autoScheduleStart" | "autoScheduleEnd", dflt: string) =>
      defs.push(settingRow(name, desc, (sr) => sr.addText((t) =>
          t.setPlaceholder(dflt).setValue(this.plugin.settings[key]).onChange(async (v) => {
            const s = v.trim();
            this.plugin.settings[key] = /^\d{1,2}:\d{2}$/.test(s) ? s : dflt;
            await this.plugin.saveSettings();
          })
        )));
    timeOfDay("Fill free time window start", "\"Fill free time\" in Plan my day never places anything before this time. Also where a day starts on the Week board, which shows how much of it is booked.", "autoScheduleStart", "09:00");
    timeOfDay("Fill free time window end", "...or after this time. Also where a day ends on the Week board: a day booked past it is shown as over.", "autoScheduleEnd", "18:00");

    defs.push(settingRow("Calendar opens on", "The view a newly opened calendar shows. It doesn't remember the one you last left it on.", (sr) => sr.addDropdown((d) =>
        d
          .addOption("month", "Month")
          .addOption("week", "Week")
          .addOption("day", "Day")
          .setValue(this.plugin.settings.defaultCalendarView)
          .onChange(async (v) => {
            this.plugin.settings.defaultCalendarView = v as CalView;
            await this.plugin.saveSettings();
          })
      )));

    defs.push(settingRow("Weeks start on", "Used by the date picker.", (sr) => sr.addDropdown((d) =>
        d
          .addOption("1", "Monday")
          .addOption("0", "Sunday")
          .setValue(String(this.plugin.settings.firstDayOfWeek))
          .onChange(async (v) => {
            this.plugin.settings.firstDayOfWeek = Number(v);
            await this.plugin.saveSettings();
          })
      )));

    // ── Event categories (name + colour, add / remove) ──
    defs.push(heading("Event categories"));
    defs.push(note("Colours events on the calendar. Add as many as you like — they appear in the event window's Category dropdown. ↑ and ↓ set their order there and in the calendar's legend."));

    this.plugin.settings.categories.forEach((cat, idx) => {
      defs.push(settingRow("", undefined, (s) => {

      s.addText((t) =>
        t.setPlaceholder("Category name").setValue(cat.name).onChange(async (v) => {
          cat.name = v.trim();
          await this.plugin.saveSettings();
          this.plugin.refreshViews();
        })
      );
      s.addColorPicker((c) =>
        c.setValue(cat.color).onChange(async (v) => {
          cat.color = v;
          await this.plugin.saveSettings();
          this.plugin.refreshViews();
        })
      );
      // Named for a screen reader: a setting's row has no name of its own here.
      s.controlEl.querySelector('input[type="text"]')?.setAttr("aria-label", "Category name");
      s.controlEl.querySelector('input[type="color"]')?.setAttr("aria-label", `Colour for ${cat.name || "this category"}`);
      // The order here is the order of the calendar's legend and the event window's Category list.
      const move = (by: -1 | 1) => async () => {
        const list = this.plugin.settings.categories;
        const to = idx + by;
        if (to < 0 || to >= list.length) return;
        [list[idx], list[to]] = [list[to], list[idx]];
        await this.plugin.saveSettings();
        this.plugin.refreshViews();
        this.update();
      };
      s.addExtraButton((b) => b.setIcon("arrow-up").setTooltip(`Move ${cat.name || "this category"} up`).setDisabled(idx === 0).onClick(move(-1)));
      s.addExtraButton((b) =>
        b.setIcon("arrow-down").setTooltip(`Move ${cat.name || "this category"} down`).setDisabled(idx === this.plugin.settings.categories.length - 1).onClick(move(1))
      );
      s.addExtraButton((b) =>
        b
          .setIcon("trash")
          .setTooltip("Remove category")
          .onClick(async () => {
            this.plugin.settings.categories.splice(idx, 1);
            await this.plugin.saveSettings();
            this.plugin.refreshViews();
            this.update();
          })
      );
}));
    });

    defs.push(settingRow("", undefined, (sr) => sr.addButton((b) =>
      b
        .setButtonText("＋ Add category")
        .setCta()
        .onClick(async () => {
          this.plugin.settings.categories.push({ name: "New category", color: "#9c6ade" });
          await this.plugin.saveSettings();
          this.update();
        })
    )));
    return defs;
  }

  // ── Statuses: the four built in, and the user's own flags ──────────────────────────────

  private displayStatusFlags(defs: Defs): void {
    const settings = this.plugin.settings;
    defs.push(heading("Statuses"));
    defs.push(note("Four statuses are built in. Add your own when they aren't enough: each one acts as one of the four, so it is " +
        "listed and counted exactly like it, but shows its own icon and name on the task, in the ⋯ menu and the edit " +
        "window, and in the dashboard menu's Statuses section. Notes keep the built-in status in “status:” and yours in “flag:”."));
    defs.push(
      note(
        createFragment((f) => {
          const builtIn = f.createEl("ul", { cls: "brewin-status-builtins" });
          for (const b of BUILTIN_STATUSES) builtIn.createEl("li", { text: `${b.icon} ${b.label} — ${b.meaning}` });
        })
      )
    );

    const tasks = this.plugin.store.getTasks();
    const save = async () => {
      await this.plugin.saveSettings();
      this.plugin.refreshViews();
    };
    const baseLabel = (b: Status) => BUILTIN_STATUSES.find((x) => x.id === b)?.label ?? b;
    const plural = (n: number) => `${n} task${n === 1 ? "" : "s"}`;

    settings.statusFlags.forEach((flag, idx) => {
      const using = tasks.filter((t) => t.flag?.id === flag.id);
      defs.push(settingRow(flagText(flag), `Saved as flag: ${flag.id} · ${using.length ? plural(using.length) : "no tasks yet"}`, (row) => {

      row.settingEl.addClass("brewin-flag-setting");
      row.addText((t) => {
        t.inputEl.addClass("brewin-flag-icon");
        t.inputEl.setAttr("aria-label", "Icon");
        t.setPlaceholder("🏷").setValue(flag.icon).onChange(async (v) => {
          flag.icon = v.trim() || "🏷";
          row.setName(flagText(flag));
          await save();
        });
      });
      row.addText((t) => {
        t.inputEl.setAttr("aria-label", "Name");
        t.setPlaceholder("Name").setValue(flag.label).onChange(async (v) => {
          flag.label = v.trim() || flag.id;
          row.setName(flagText(flag));
          await save();
        });
      });
      row.addDropdown((d) => {
        for (const b of BUILTIN_STATUSES) d.addOption(b.id, `acts as ${b.label}`);
        d.setValue(flag.base).onChange((v) => {
          const base = v as Status;
          const move = async () => {
            flag.base = base;
            await this.plugin.saveSettings();
            // Its tasks follow it to the new status — that is what changing it means.
            let refused = 0;
            for (const t of using) {
              if (await this.plugin.store.setFlag({ ...t, flag: null }, flag)) {
                refused++;
                await this.plugin.store.clearFlag(t);
              }
            }
            if (refused) new Notice(`${plural(refused)} couldn't become ${baseLabel(base)} (repeating, or with open subtasks) and lost the ${flag.label} status.`);
            this.plugin.refreshViews();
            this.update();
          };
          if (!using.length) return void move();
          new ConfirmModal(this.app, {
            title: `${flagText(flag)} acts as ${baseLabel(base)}?`,
            body: `${plural(using.length)} ${using.length === 1 ? "is" : "are"} ${flag.label} now. ${using.length === 1 ? "It" : "They"} will become ${baseLabel(base)} too.`,
            cta: "Change it",
            onConfirm: () => void move(),
          }).open();
          d.setValue(flag.base); // until confirmed
        });
      });
      row.addExtraButton((b) =>
        b.setIcon("arrow-up").setTooltip("Move up").setDisabled(idx === 0).onClick(async () => {
          settings.statusFlags = moveFlag(settings.statusFlags, flag.id, -1);
          await save();
          this.update();
        })
      );
      row.addExtraButton((b) =>
        b.setIcon("arrow-down").setTooltip("Move down").setDisabled(idx === settings.statusFlags.length - 1).onClick(async () => {
          settings.statusFlags = moveFlag(settings.statusFlags, flag.id, 1);
          await save();
          this.update();
        })
      );
      row.addExtraButton((b) =>
        b.setIcon("trash").setTooltip("Remove this status").onClick(() => {
          const remove = async () => {
            for (const t of using) await this.plugin.store.clearFlag(t);
            settings.statusFlags = settings.statusFlags.filter((f) => f.id !== flag.id);
            settings.savedFilters = settings.savedFilters.map((f) => (f.flag === flag.id ? { ...f, flag: null } : f));
            settings.menuHidden = settings.menuHidden.filter((k) => k !== `flag:${flag.id}`);
            await save();
            this.update();
          };
          if (!using.length) return void remove();
          new ConfirmModal(this.app, {
            title: `Remove ${flagText(flag)}?`,
            body: `${plural(using.length)} ${using.length === 1 ? "has" : "have"} it. ${using.length === 1 ? "It stays" : "They stay"} ${baseLabel(flag.base)}, without the ${flag.label} label.`,
            cta: "Remove",
            onConfirm: () => void remove(),
          }).open();
        })
      );
}));
    });

    const add = (flag: StatusFlag) => {
      settings.statusFlags = [...settings.statusFlags, flag];
      void save().then(() => this.update());
    };
    defs.push(settingRow("Add a status", "Its name is fixed into your notes as `flag:` when you add it; renaming it later keeps every task.", (sr) => sr.addButton((b) =>
        b
          .setButtonText("＋ Add a status")
          .setCta()
          .onClick(() =>
            new PromptModal(this.app, {
              title: "New status",
              body: "What is it called? You can pick its icon and what it acts as next.",
              placeholder: "In review",
              cta: "Add",
              onSubmit: (name) => {
                const label = name.trim();
                if (label) add({ id: uniqueFlagId(label, settings.statusFlags), label, icon: "🏷", base: "todo" });
              },
            }).open()
          )
      )));
    const ideas = FLAG_SUGGESTIONS.filter((f) => !settings.statusFlags.some((x) => x.id === f.id));
    if (ideas.length) {
      defs.push(settingRow("Or start from one of these", ideas.map((f) => `${flagText(f)} acts as ${baseLabel(f.base)}`).join(" · "), (row) => {

      for (const f of ideas) row.addButton((b) => b.setButtonText(`＋ ${flagText(f)}`).onClick(() => add({ ...f })));
}));
    }
  }

  // ── The focus timer ──────────────────────────────────────────────────────────

  private displayTimer(defs: Defs): void {
    const s = this.plugin.settings;
    const save = async () => {
      await this.plugin.saveSettings();
      this.plugin.refreshViews();
    };
    defs.push(heading("Focus timer"));
    defs.push(note("▶ or ⏱ on a task, an event or a project starts its clock or opens its focus window: the time logged against " +
        "what was planned (a task's estimate, an event's booked time, a project's budget), and every session. Sessions are saved " +
        "on that note (time_log, time_spent); the ⏱ Time view sets planned against actual for everything."));
    defs.push(settingRow("Ask before leaving a running timer", "Closing the focus window while its clock runs asks whether to stay. Switching to another tab never closes it, and leaving never stops the clock.", (sr) => sr.addToggle((t) => t.setValue(s.timerConfirmLeave).onChange(async (v) => { s.timerConfirmLeave = v; await save(); }))));
    defs.push(settingRow("Floating timer", "While a clock runs and its window is shut, a small timer stays on screen, over any note. Tap it to go back.", (sr) => sr.addToggle((t) => t.setValue(s.timerFloating).onChange(async (v) => { s.timerFloating = v; await save(); this.plugin.floating?.update(); }))));
    defs.push(settingRow("Show focus sessions on the calendar", "A ⏱ layer on the Calendar showing when you worked, read from the time logs — no notes are made. Tap one for its focus window.", (sr) => sr.addToggle((t) => t.setValue(s.timerToCalendar).onChange(async (v) => { s.timerToCalendar = v; await save(); }))));
    defs.push(settingRow("Calendar category", "The category whose colour the ⏱ layer takes, and that the Time report counts focus time under. Focus notes made before 1.78 live in its folder.", (sr) => sr.addText((t) =>
        t.setPlaceholder("Focus").setValue(s.timerCategory).onChange(async (v) => {
          s.timerCategory = v.trim() || "Focus";
          await save();
        })
      )));
    defs.push(settingRow("Pomodoro", "The clock runs in rounds: work, a short break, and a long break every few rounds — a chime and a note at each change. Only the work is logged.", (sr) => sr.addToggle((t) => t.setValue(s.pomodoro).onChange(async (v) => { s.pomodoro = v; await save(); this.update(); }))));
    if (s.pomodoro) {
      const minutes = (name: string, key: "pomodoroWork" | "pomodoroShort" | "pomodoroLong" | "pomodoroEvery", min: number, max: number) =>
        defs.push(settingRow(name, undefined, (sr) => sr.setClass("brewin-ics-detail")
.addText((tx) =>
          numeric(tx).setValue(String(s[key])).onChange(async (v) => {
            const n = Number(v);
            if (Number.isFinite(n) && n >= min && n <= max) {
              s[key] = Math.round(n);
              await save();
            }
          })
        )));
      minutes("Work (minutes)", "pomodoroWork", 1, 180);
      minutes("Short break (minutes)", "pomodoroShort", 0, 60);
      minutes("Long break (minutes)", "pomodoroLong", 0, 120);
      minutes("Rounds before a long break", "pomodoroEvery", 1, 12);
    }
  }

  // ── Attributes of the user's own ─────────────────────────────────────────────

  private displayAttributes(defs: Defs): void {
    const settings = this.plugin.settings;
    const save = async () => {
      await this.plugin.saveSettings();
      this.plugin.refreshViews();
    };
    defs.push(heading("Attributes"));
    defs.push(note("Your own fields on tasks — a cost, a client, a room. Make one with “＋ Add attribute…” in any task's window or " +
        "here; each is a property on the task's note, filled in from the task window, shown on rows if you like, listed " +
        "in the dashboard menu to filter by (drop a task on a value to set it), a way to group All, and found by search."));
    const tasks = this.plugin.store.getTasks();
    settings.attributes.forEach((attr, idx) => {
      const using = tasks.filter((t) => t.attrs?.[attr.key] !== undefined).length;
      const kind = ATTR_KINDS.find((k) => k.kind === attr.kind)!;
      defs.push(settingRow(`${attr.icon} ${attr.label}`, `${kind.label} · saved as ${attr.key}: · ${using ? `${using} task${using === 1 ? "" : "s"}` : "no tasks yet"}`, (row) => {

      row.settingEl.addClass("brewin-flag-setting");
      row.addText((t) => {
        t.inputEl.addClass("brewin-flag-icon");
        t.inputEl.setAttr("aria-label", "Icon");
        t.setValue(attr.icon).onChange(async (v) => {
          attr.icon = v.trim() || kind.icon;
          row.setName(`${attr.icon} ${attr.label}`);
          await save();
        });
      });
      row.addText((t) => {
        t.inputEl.setAttr("aria-label", "Name");
        t.setValue(attr.label).onChange(async (v) => {
          attr.label = v.trim() || attr.key;
          row.setName(`${attr.icon} ${attr.label}`);
          await save();
        });
      });
      if (attr.kind === "number")
        row.addText((t) => {
          t.inputEl.addClass("brewin-flag-icon");
          t.inputEl.setAttr("aria-label", "Unit");
          t.setPlaceholder("unit").setValue(attr.unit ?? "").onChange(async (v) => {
            attr.unit = v.trim() || undefined;
            await save();
          });
        });
      if (attr.kind === "choice")
        row.addText((t) => {
          t.inputEl.setAttr("aria-label", "Choices, separated by commas");
          t.setPlaceholder("choices, comma separated").setValue((attr.options ?? []).join(", ")).onChange(async (v) => {
            attr.options = [...new Set(v.split(",").map((o) => o.trim()).filter(Boolean))];
            await save();
          });
        });
      row.addToggle((t) => {
        t.setTooltip("Show on task rows");
        t.setValue(attr.onRow).onChange(async (v) => {
          attr.onRow = v;
          await save();
        });
      });
      row.addExtraButton((b) =>
        b.setIcon("arrow-up").setTooltip("Move up").setDisabled(idx === 0).onClick(async () => {
          const list = settings.attributes;
          [list[idx - 1], list[idx]] = [list[idx], list[idx - 1]];
          await save();
          this.update();
        })
      );
      row.addExtraButton((b) =>
        b.setIcon("arrow-down").setTooltip("Move down").setDisabled(idx === settings.attributes.length - 1).onClick(async () => {
          const list = settings.attributes;
          [list[idx + 1], list[idx]] = [list[idx], list[idx + 1]];
          await save();
          this.update();
        })
      );
      row.addExtraButton((b) =>
        b.setIcon("trash").setTooltip("Remove this attribute").onClick(() => {
          const remove = async () => {
            settings.attributes = settings.attributes.filter((a) => a.key !== attr.key);
            settings.savedFilters = settings.savedFilters.map((f) => (f.attr?.key === attr.key ? { ...f, attr: null } : f));
            settings.menuHidden = settings.menuHidden.filter((k) => !k.startsWith(`attrval:${attr.key}=`) && k !== `section:attr:${attr.key}`);
            await save();
            this.update();
          };
          if (!using) return void remove();
          new ConfirmModal(this.app, {
            title: `Remove ${attr.icon} ${attr.label}?`,
            body: `${using} task${using === 1 ? " has" : "s have"} a value. The values stay in the notes, as the property “${attr.key}”, but the Planner stops showing and offering it. Adding an attribute with the same name later brings them back.`,
            cta: "Remove",
            onConfirm: () => void remove(),
          }).open();
        })
      );
}));
    });
    defs.push(settingRow("", undefined, (sr) => sr.addButton((b) =>
      b
        .setButtonText("＋ Add attribute")
        .setCta()
        .onClick(() =>
          new AttributeModal(this.app, settings, (attr) => runAsync(async () => {
            settings.attributes.push(attr);
            await save();
            this.update();
          })).open()
        )
    )));
  }

  /** Projects: the cap, and attributes of the user's own on project notes. */
  private displayProjects(defs: Defs): void {
    const settings = this.plugin.settings;
    const save = async () => {
      await this.plugin.saveSettings();
      this.plugin.refreshViews();
    };
    defs.push(heading("Projects"));
    defs.push(settingRow("Active projects at most", "Making one more project active asks which one to park first. 0: no cap.", (row) => row.addText((t) => {
      t.inputEl.inputMode = "numeric";
      t.inputEl.addClass("brewin-flag-icon");
      t.setValue(String(settings.projectCap)).onChange(async (v) => {
        const n = Math.round(Number(v));
        if (Number.isFinite(n) && n >= 0 && n <= 50) {
          settings.projectCap = n;
          await save();
        }
      });
    })));
    defs.push(settingRow("Open a project in its own tab", "A tab for each project, which you can pin, split beside the calendar or move into a window. Off: projects open inside the dashboard.", (row) => row.addToggle((t) =>
      t.setValue(settings.projectsInOwnTab).onChange(async (v) => {
        settings.projectsInOwnTab = v;
        await save();
      })
    )));
    defs.push(note("Your own fields on projects: a budget, a client, a priority. Make one with “＋ Add attribute…” in a project's window " +
        "or here. Each is a property on the project note, edited in the project window and shown as a chip on the project."));
    const projects = this.plugin.projects.list();
    settings.projectAttributes.forEach((attr, idx) => {
      const using = projects.filter((p) => this.plugin.projects.attrsOf(p.path)[attr.key] !== undefined).length;
      const kind = ATTR_KINDS.find((k) => k.kind === attr.kind)!;
      defs.push(settingRow(`${attr.icon} ${attr.label}`, `${kind.label} · saved as ${attr.key}: · ${using ? `${using} project${using === 1 ? "" : "s"}` : "no projects yet"}`, (row) => {
        row.settingEl.addClass("brewin-flag-setting");
        row.addText((t) => {
          t.inputEl.addClass("brewin-flag-icon");
          t.inputEl.setAttr("aria-label", "Icon");
          t.setValue(attr.icon).onChange(async (v) => {
            attr.icon = v.trim() || kind.icon;
            await save();
          });
        });
        row.addText((t) => {
          t.inputEl.setAttr("aria-label", "Name");
          t.setValue(attr.label).onChange(async (v) => {
            attr.label = v.trim() || attr.key;
            await save();
          });
        });
        if (attr.kind === "number")
          row.addText((t) => {
            t.inputEl.addClass("brewin-flag-icon");
            t.inputEl.setAttr("aria-label", "Unit");
            t.setPlaceholder("unit").setValue(attr.unit ?? "").onChange(async (v) => {
              attr.unit = v.trim() || undefined;
              await save();
            });
          });
        if (attr.kind === "choice")
          row.addText((t) => {
            t.inputEl.setAttr("aria-label", "Choices, separated by commas");
            t.setPlaceholder("choices, comma separated").setValue((attr.options ?? []).join(", ")).onChange(async (v) => {
              attr.options = [...new Set(v.split(",").map((o) => o.trim()).filter(Boolean))];
              await save();
            });
          });
        row.addToggle((t) => {
          t.setTooltip("Show on project cards");
          t.setValue(attr.onRow).onChange(async (v) => {
            attr.onRow = v;
            await save();
          });
        });
        row.addExtraButton((b) =>
          b.setIcon("arrow-up").setTooltip("Move up").setDisabled(idx === 0).onClick(async () => {
            const list = settings.projectAttributes;
            [list[idx - 1], list[idx]] = [list[idx], list[idx - 1]];
            await save();
            this.update();
          })
        );
        row.addExtraButton((b) =>
          b.setIcon("trash").setTooltip("Remove this attribute").onClick(() => {
            const remove = async () => {
              settings.projectAttributes = settings.projectAttributes.filter((a) => a.key !== attr.key);
              await save();
              this.update();
            };
            if (!using) return void remove();
            new ConfirmModal(this.app, {
              title: `Remove ${attr.icon} ${attr.label}?`,
              body: `${using} project${using === 1 ? " has" : "s have"} a value. The values stay in the notes, as the property “${attr.key}”, but the Planner stops showing and offering it. Adding an attribute with the same name later brings them back.`,
              cta: "Remove",
              onConfirm: () => void remove(),
            }).open();
          })
        );
      }));
    });
    defs.push(settingRow("", undefined, (sr) => sr.addButton((b) =>
      b
        .setButtonText("＋ Add project attribute")
        .setCta()
        .onClick(() =>
          new AttributeModal(
            this.app,
            { attributes: settings.projectAttributes, itemsFolder: settings.projectsFolder, routinesFolder: settings.projectsFolder },
            (attr) => runAsync(async () => {
              settings.projectAttributes.push(attr);
              await save();
              this.update();
            }),
            "",
            { noun: "project", reserved: PROJECT_FIELDS }
          ).open()
        )
    )));
  }

  /** Other calendars: each one's name, colour and switches (synced), and its address on this device. */
  private otherCalendars(defs: Defs): void {
    defs.push(heading("Other calendars"));
    defs.push(note("Calendars from elsewhere — Google, Outlook, iCloud, a club's fixtures — shown read-only beside your events. Paste each one's " +
        "secret .ics address. It stays on this device (never in the Planner's synced settings), so give it on each device you want " +
        "the calendar on. They're fetched when Obsidian starts and every half hour while it's open."));
    const plugin = this.plugin;
    const save = async () => {
      await plugin.saveSettings();
      plugin.refreshViews();
    };
    for (const cal of plugin.settings.icsCalendars) {
      const st = plugin.ics.statusOf(cal.id);
      const said = st.error
        ? `⚠️ Couldn't fetch it: ${st.error}.${st.fetched ? " Showing the last copy." : ""}`
        : st.fetched
          ? `${st.events} event${st.events === 1 ? "" : "s"} · fetched ${new Date(st.fetched).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}`
          : plugin.ics.url(cal.id)
            ? "Not fetched yet."
            : "No address on this device yet.";
      defs.push(settingRow(cal.name, said, (row) => { row
        .addText((t) => t.setValue(cal.name).setPlaceholder("Its name").onChange(async (v) => {
          cal.name = v.trim() || NEW_CALENDAR_NAME;
          await save();
        }))
        .addColorPicker((c) => c.setValue(cal.color).onChange(async (v) => {
          cal.color = v;
          await save();
        }))
        .addToggle((t) => t.setTooltip("Show it").setValue(cal.show).onChange(async (v) => {
          cal.show = v;
          await save();
        }))
        .addExtraButton((b) => b.setIcon("refresh-cw").setTooltip("Fetch it now").onClick(async () => {
          await plugin.ics.refresh(cal.id);
          this.update();
        }))
        .addExtraButton((b) => b.setIcon("trash").setTooltip("Take this calendar out").onClick(async () => {
          plugin.ics.forget(cal.id);
          plugin.settings.icsCalendars = plugin.settings.icsCalendars.filter((c) => c.id !== cal.id);
          await save();
          this.update();
        }));
      row.controlEl.querySelector('input[type="text"]')?.setAttr("aria-label", "Calendar name");
      row.controlEl.querySelector('input[type="color"]')?.setAttr("aria-label", `Colour for ${cal.name}`);
      }));
      defs.push(settingRow("Address on this device", undefined, (sr) => sr.setClass("brewin-ics-detail")
.addText((t) => {
          t.setPlaceholder("https://…/basic.ics").setValue(plugin.ics.url(cal.id));
          t.inputEl.addClass("brewin-ics-url");
          t.inputEl.setAttr("aria-label", `Address of ${cal.name} on this device`);
          t.onChange((v) => plugin.ics.setUrl(cal.id, v));
          // Fetched once the address is in, not at every keystroke.
          t.inputEl.addEventListener("change", () => runAsync(async () => {
            await plugin.ics.refresh(cal.id);
            this.update();
          }));
        })));
      defs.push(settingRow("Counts as busy", "Its timed events take up time in Today's free time and Plan my day.", (sr) => sr.setClass("brewin-ics-detail")
.addToggle((t) => t.setValue(cal.busy).onChange(async (v) => {
          cal.busy = v;
          await save();
        }))));
    }
    defs.push(settingRow("", undefined, (sr) => sr.addButton((b) =>
      b.setButtonText("＋ Add a calendar").onClick(async () => {
        plugin.settings.icsCalendars.push({ id: `cal-${Date.now().toString(36)}`, name: NEW_CALENDAR_NAME, color: "#0ea5e9", busy: true, show: true });
        await save();
        this.update();
      })
    )));
  }
}
