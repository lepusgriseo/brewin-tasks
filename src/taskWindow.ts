// Which of the task window's rarely used fields are on offer. The window opens on a title, the dates
// and a few contexts; these stay out of it until switched on in Settings, unless the task already uses
// one, so a field is never hidden from a task that has it. No Obsidian imports → unit-testable.

/** The fields that can wait for a switch. */
export type TaskWindowField = "reminder" | "depends" | "checklist" | "endDate";

export const TASK_WINDOW_FIELDS: { key: TaskWindowField; name: string; desc: string }[] = [
  { key: "reminder", name: "Reminder in the task window", desc: "Override the warning time for one task. Reminders still fire from your defaults without it." },
  { key: "depends", name: "Depends on in the task window", desc: "Tasks that must be done first." },
  { key: "checklist", name: "Checklist in the task window", desc: "The ☑ Add a checklist button. A task that already has boxes in its notes always shows them." },
  { key: "endDate", name: "End date in the task window", desc: "The → Ends chip, for a task that runs over several days." },
];

/** What the saved settings say, with anything missing or not a plain true counting as off. */
export function cleanTaskWindowFields(raw: unknown): Record<TaskWindowField, boolean> {
  const given = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<TaskWindowField, unknown>>;
  return Object.fromEntries(TASK_WINDOW_FIELDS.map((f) => [f.key, given[f.key] === true])) as Record<TaskWindowField, boolean>;
}

/** Is this field drawn? When it is switched on, or this task already uses it. */
export function fieldShown(on: Record<TaskWindowField, boolean>, key: TaskWindowField, usedByTask: boolean): boolean {
  return on[key] || usedByTask;
}
