// Brewin Inventory, when it's installed and new enough (1.4.0's api, version 1): deliveries can add
// the item they bring, and say when it came. Nothing here is needed for deliveries to work without it.

import type { App } from "obsidian";

export interface InventoryApi {
  version: 1;
  addItem(o: { name: string; retailer?: string | null; price?: number | null; category?: string | null; arriving: string; ordered?: string | null }): Promise<string>;
  delivered(path: string, o: { date: string; place?: string | null }): Promise<{ returnBy: string | null; reminded: boolean }>;
  /** Inventory 1.5+: more of a consumable came. */
  restocked?(path: string, o: { count: number; paid?: number | null; date: string }): Promise<{ stock: number }>;
  places(): string[];
  categories(): string[];
  open(path: string): Promise<void>;
}

export function inventoryApi(app: App): InventoryApi | null {
  const p = (app as unknown as { plugins?: { plugins?: Record<string, { api?: Partial<InventoryApi> & { version?: number } }> } }).plugins?.plugins?.["brewin-inventory"];
  const api = p?.api;
  return api?.version === 1 && typeof api.addItem === "function" && typeof api.delivered === "function" ? (api as InventoryApi) : null;
}

/** A link target for an Inventory note: its path without `.md`, so it's never ambiguous. */
export const itemTarget = (path: string): string => path.replace(/\.md$/, "");
