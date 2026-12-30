// What's typed into the Schedule window: "fri 2-4pm", "mon all day", "12-14 jan". Pure.

import { parseCapture } from "./nlp";

export interface TypedWhen {
  /** Null when only a time was typed. */
  date: string | null;
  endDate: string | null;
  startTime: string | null;
  endTime: string | null;
  allDay: boolean;
  /** Words that meant nothing, so the window can say so. */
  rest: string;
}

const MONTH = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*";
const DAY = "(\\d{1,2})(?:st|nd|rd|th)?";
/** "12-14 jan", "12 jan to 14 jan", "30 dec - 2 jan". */
const SPAN = new RegExp(`\\b${DAY}(?:\\s+(${MONTH}))?\\s*(?:-|–|to|until)\\s*${DAY}\\s+(${MONTH})\\b`, "i");

export function parseWhen(input: string, today: string): TypedWhen | null {
  const now = new Date(`${today}T12:00:00Z`);
  let text = input.trim();
  const allDay = /\ball[\s-]?day\b/i.test(text);
  text = text.replace(/\ball[\s-]?day\b/i, " ");

  let date: string | null = null;
  let endDate: string | null = null;
  const span = SPAN.exec(text);
  if (span) {
    const to = parseCapture(`${span[3]} ${span[4]}`, now).date;
    let from = parseCapture(`${span[1]} ${span[2] ?? span[4]}`, now).date;
    // "30 dec - 2 jan": the start is in the year before the end.
    if (from && to && from > to) from = `${Number(from.slice(0, 4)) - 1}${from.slice(4)}`;
    if (from && to && from <= to) {
      date = from;
      endDate = to > from ? to : null;
      text = text.replace(span[0], " ");
    }
  }

  const p = parseCapture(text, now);
  date ??= p.date ?? p.due;
  const startTime = allDay ? null : p.startTime;
  const endTime = startTime ? p.endTime : null;
  if (!date && !startTime && !allDay) return null;
  return { date, endDate, startTime, endTime, allDay, rest: p.title };
}
