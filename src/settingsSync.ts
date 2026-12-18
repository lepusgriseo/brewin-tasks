// Settings that Obsidian Sync shares between devices. The settings file is one file, so two devices
// that each wrote the whole of it overwrote each other: a reminder firing on the phone put the phone's
// older copy of everything over the desktop's menu order. Each device now writes only the settings it
// changed itself, laid over what is on disk at that moment. No Obsidian imports → unit-testable.

type Bag = Record<string, unknown>;

/** The settings whose value differs between two copies (a setting one copy lacks counts as different). */
export function changedKeys(before: Bag, now: Bag): string[] {
  const keys = new Set([...Object.keys(before), ...Object.keys(now)]);
  return [...keys].filter((k) => JSON.stringify(before[k]) !== JSON.stringify(now[k]));
}

/**
 * What to write: the file as it is on disk now, with this device's own changes laid over it.
 * `before` is this device's copy as it last read or wrote the file, `now` is its copy today;
 * everything they agree on is left as the disk has it, so another device's change survives.
 */
export function mergeSettings(disk: Bag, before: Bag, now: Bag): Bag {
  const out: Bag = { ...disk };
  for (const k of changedKeys(before, now)) {
    if (now[k] === undefined) delete out[k];
    else out[k] = now[k];
  }
  return out;
}

/** A plain copy of the settings, for remembering what the file held (JSON, not structuredClone: older iPhones). */
export function snapshot(settings: Bag): Bag {
  return JSON.parse(JSON.stringify(settings)) as Bag;
}
