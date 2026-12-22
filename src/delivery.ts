// Deliveries: a task note with a few more properties. The stage is in `delivery` (which is also what
// marks the note as one), the expected day is the task's `due` (with `scheduled` as the first day of a
// window), and `item` links the Brewin Inventory note made for it. Pure: no Obsidian imports.

export const STAGES = ["ordered", "dispatched", "out for delivery", "delivered", "missed", "returning"] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_LABEL: Record<Stage, string> = {
  ordered: "Ordered",
  dispatched: "Dispatched",
  "out for delivery": "Out for delivery",
  delivered: "Delivered",
  missed: "Missed",
  returning: "Going back",
};
/** Still to arrive: anything but delivered, or on its way back. */
export const isOpen = (s: Stage): boolean => s !== "delivered" && s !== "returning";
/** The usual next stage, for a tap on the chip. */
export function nextStage(s: Stage): Stage {
  if (s === "ordered") return "dispatched";
  if (s === "dispatched") return "out for delivery";
  if (s === "out for delivery" || s === "missed") return "delivered";
  return s;
}

export interface Delivery {
  stage: Stage;
  carrier: string;
  tracking: string;
  retailer: string;
  ordered: string | null;
  delivered: string | null;
  /** The Inventory note, as a link target (no brackets). */
  item: string | null;
  /** Restocking a consumable already in Inventory: how many are coming, and what was paid in all. */
  restock?: number | null;
  paid?: number | null;
}

type FM = Record<string, unknown>;
const text = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const iso = (v: unknown): string | null => {
  const t = text(v);
  return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : null;
};
const unlink = (v: unknown): string | null => {
  const t = text(v).replace(/^\[\[|\]\]$/g, "").split("|")[0].trim();
  return t || null;
};

/** A delivery from a task note's properties; null when the note isn't one. */
export function deliveryOf(fm: FM | null | undefined): Delivery | null {
  if (!fm) return null;
  const stage = text(fm.delivery).toLowerCase() as Stage;
  if (!STAGES.includes(stage)) return null;
  const d: Delivery = { stage, carrier: text(fm.carrier), tracking: text(fm.tracking).replace(/\s+/g, ""), retailer: text(fm.retailer), ordered: iso(fm.ordered), delivered: iso(fm.delivered), item: unlink(fm.item) };
  const n = Number(text(fm.restock));
  if (Number.isInteger(n) && n > 0) d.restock = n;
  const p = Number(text(fm.paid).replace(/[£$€,\s]/g, ""));
  if (text(fm.paid) && Number.isFinite(p) && p >= 0) d.paid = p;
  return d;
}

/** The properties to write: empty ones are left out of a new note, and cleared on an existing one. */
export function deliveryFm(d: Delivery): FM {
  return {
    delivery: d.stage,
    carrier: d.carrier || null,
    tracking: d.tracking || null,
    retailer: d.retailer || null,
    ordered: d.ordered,
    delivered: d.delivered,
    item: d.item ? `[[${d.item}]]` : null,
    restock: d.restock ?? null,
    paid: d.paid ?? null,
  };
}

// ── Carriers ────────────────────────────────────────────────────────────────

export interface Carrier {
  name: string;
  /** A page that opens straight on the parcel. */
  link?: (n: string) => string;
  /** Otherwise the carrier's own tracking page, where the number is pasted. */
  page: string;
}
// Checked against the live sites on 2026-12-12. Royal Mail and Parcelforce have no link format they
// stand behind, so those open the tracking page and the number is copied for pasting. Yodel is now
// part of InPost and its links go there.
export const CARRIERS: Carrier[] = [
  { name: "Royal Mail", page: "https://www.royalmail.com/track-your-item" },
  { name: "Parcelforce", page: "https://www.parcelforce.com/track-trace" },
  { name: "Evri", link: (n) => `https://www.evri.com/track/parcel/${n}`, page: "https://www.evri.com/track-a-parcel" },
  { name: "DPD", link: (n) => `https://track.dpd.co.uk/parcels/${n}`, page: "https://track.dpd.co.uk" },
  { name: "DHL", link: (n) => `https://www.dhl.com/gb-en/home/tracking.html?submit=1&tracking-id=${n}`, page: "https://www.dhl.com/gb-en/home/tracking.html" },
  { name: "UPS", link: (n) => `https://www.ups.com/track?tracknum=${n}`, page: "https://www.ups.com/track" },
  { name: "FedEx", link: (n) => `https://www.fedex.com/fedextrack/?trknbr=${n}`, page: "https://www.fedex.com/fedextrack/" },
  { name: "InPost", link: (n) => `https://inpost.co.uk/tracking/result?parcel_code=${n}`, page: "https://inpost.co.uk/tracking" },
  { name: "Yodel", link: (n) => `https://inpost.co.uk/tracking/result?parcel_code=${n}`, page: "https://inpost.co.uk/tracking" },
  { name: "Amazon", link: (n) => `https://track.amazon.co.uk/tracking/${n}`, page: "https://track.amazon.co.uk" },
];
export const findCarrier = (name: string): Carrier | null => CARRIERS.find((c) => c.name.toLowerCase() === name.trim().toLowerCase()) ?? null;

/** Where to follow a parcel: a link straight to it, or the page to paste the number into. Null: no carrier known. */
export function trackingTarget(carrier: string, number: string): { url: string; paste: boolean } | null {
  const c = findCarrier(carrier);
  if (!c) return null;
  const n = encodeURIComponent(number.replace(/\s+/g, ""));
  if (n && c.link) return { url: c.link(n), paste: false };
  return { url: c.page, paste: !!n };
}

/** The carrier when a number's shape leaves no doubt; otherwise empty, and the user picks. */
export function guessCarrier(number: string): string {
  const n = number.replace(/\s+/g, "").toUpperCase();
  if (/^1Z[0-9A-Z]{16}$/.test(n)) return "UPS";
  if (/^TBA\d{12}$/.test(n)) return "Amazon";
  if (/^[A-Z]{2}\d{9}GB$/.test(n)) return "Royal Mail";
  return "";
}

// ── Days ────────────────────────────────────────────────────────────────────

/** Past its last expected day and still to arrive. */
export const isLate = (d: Pick<Delivery, "stage">, due: string | null, today: string): boolean => isOpen(d.stage) && !!due && due < today;

/** "today", "tomorrow", "Fri 14", or a window "12–14 Dec": how the expected day reads. */
export function expectedText(scheduled: string | null, due: string | null, today: string): string {
  if (!due) return "no date yet";
  const day = (s: string) => {
    if (s === today) return "today";
    const t = new Date(`${today}T12:00:00Z`);
    t.setUTCDate(t.getUTCDate() + 1);
    if (s === t.toISOString().slice(0, 10)) return "tomorrow";
    const d = new Date(`${s}T12:00:00Z`);
    return `${d.toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" })} ${d.getUTCDate()} ${d.toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" })}`;
  };
  return scheduled && scheduled < due ? `${day(scheduled)} to ${day(due)}` : day(due);
}

// ── The Deliveries view ─────────────────────────────────────────────────────

export interface DeliveryTask {
  status: string;
  due: string | null;
  scheduled: string | null;
  completed?: string | null;
  delivery?: Delivery | null;
}
export interface DeliveryGroups<T> {
  late: T[];
  today: T[];
  coming: T[];
  /** No expected day given. */
  undated: T[];
  goingBack: T[];
  /** Arrived in the last `recentDays`, newest first. */
  delivered: T[];
}

/** Deliveries by when they're expected, soonest first; delivered ones only from the last `recentDays`. */
export function groupDeliveries<T extends DeliveryTask>(tasks: T[], today: string, recentDays = 14): DeliveryGroups<T> {
  const g: DeliveryGroups<T> = { late: [], today: [], coming: [], undated: [], goingBack: [], delivered: [] };
  const from = new Date(`${today}T12:00:00Z`);
  from.setUTCDate(from.getUTCDate() - recentDays);
  const since = from.toISOString().slice(0, 10);
  for (const t of tasks) {
    const d = t.delivery;
    if (!d) continue;
    if (d.stage === "delivered") {
      const day = d.delivered ?? t.completed ?? null;
      if (day && day >= since) g.delivered.push(t);
    } else if (d.stage === "returning") {
      if (t.status !== "done") g.goingBack.push(t);
    } else if (t.status === "done") continue;
    else if (!t.due) g.undated.push(t);
    else if (t.due < today) g.late.push(t);
    else if ((t.scheduled && t.scheduled <= today) || t.due === today) g.today.push(t);
    else g.coming.push(t);
  }
  const byDue = (a: T, b: T) => (a.due ?? "").localeCompare(b.due ?? "");
  for (const k of ["late", "today", "coming", "goingBack"] as const) g[k].sort(byDue);
  g.delivered.sort((a, b) => (b.delivery?.delivered ?? "").localeCompare(a.delivery?.delivered ?? ""));
  return g;
}

/** How many are still to come: the number beside the view. */
export const deliveriesToCome = (tasks: DeliveryTask[]): number => tasks.filter((t) => t.delivery && t.status !== "done" && isOpen(t.delivery.stage)).length;

/** A delivery task's title without its leading 📦, for messages that print their own. */
export function plainTitle(title: string): string {
  return title.replace(/^📦\s*/u, "");
}
