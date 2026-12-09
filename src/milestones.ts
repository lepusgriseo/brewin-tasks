// A project's milestones: dated checkpoints, kept in the project note as a plain list under
// `## Milestones`, one per line: `- 2027-01-15 Beta out`. They are not steps (no checkbox, so
// progress doesn't count them); the timeline draws them as diamonds and the burn-up as dotted lines.
// Pure, no Obsidian imports.

import { coerceISO } from "./dates";

export interface Milestone {
  date: string;
  label: string;
}

const HEADING = /^##\s+Milestones\s*$/;
const LINE = /^\s*[-*]\s+(?:\[[ xX]\]\s+)?(\d{4}-\d{2}-\d{2})\s*[—–:-]?\s*(.*)$/;

/** The section's line range [start, end): its heading, to the next `#`/`##` heading or the end. */
function section(lines: string[]): { start: number; end: number } | null {
  const start = lines.findIndex((l) => HEADING.test(l));
  if (start < 0) return null;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^#{1,2}\s/.test(lines[i])) {
      end = i;
      break;
    }
  }
  return { start, end };
}

/** The milestones written in a project note, soonest first. Lines without a date are left out. */
export function readMilestones(text: string): Milestone[] {
  const lines = text.split("\n");
  const s = section(lines);
  if (!s) return [];
  const out: Milestone[] = [];
  for (let i = s.start + 1; i < s.end; i++) {
    const m = LINE.exec(lines[i]);
    const date = m ? coerceISO(m[1]) : null;
    if (m && date) out.push({ date, label: m[2].trim() || "Milestone" });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label));
}

/** Clean what the window gives: dated rows only, trimmed, soonest first. */
export function cleanMilestones(rows: { date: string; label: string }[]): Milestone[] {
  return rows
    .map((r) => ({ date: coerceISO(r.date.trim()) ?? "", label: r.label.trim().replace(/\s+/g, " ") }))
    .filter((r) => r.date)
    .map((r) => ({ date: r.date, label: r.label || "Milestone" }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label));
}

/**
 * The note with its milestones as given. An existing section is rewritten in place (lines in it
 * that aren't milestones, such as a sentence about them, are kept above the list); a new one goes
 * before `## Tasks`, else before the task-notes list or the log, else at the end. No milestones and
 * no section: the note is returned unchanged.
 */
export function withMilestones(text: string, list: Milestone[]): string {
  const lines = text.split("\n");
  const body = list.map((m) => `- ${m.date} ${m.label}`);
  const s = section(lines);
  if (s) {
    const kept = lines.slice(s.start + 1, s.end).filter((l) => l.trim() && !LINE.test(l));
    const block = [lines[s.start], ...kept, ...body, ""];
    lines.splice(s.start, s.end - s.start, ...block);
    return lines.join("\n");
  }
  if (!list.length) return text;
  const block = ["## Milestones", ...body, ""];
  const at = ["Tasks", "Task notes", "Log"].map((h) => lines.findIndex((l) => new RegExp(`^##\\s+${h}\\s*$`).test(l))).find((i) => i >= 0);
  if (at === undefined) return `${text.replace(/\s*$/, "")}\n\n${block.join("\n")}`;
  lines.splice(at, 0, ...block);
  return lines.join("\n");
}

/** The next milestone still to come, for the project card: "◆ Beta out in 12 days". */
export function nextMilestone(list: Milestone[], today: string): Milestone | null {
  return list.find((m) => m.date >= today) ?? null;
}
