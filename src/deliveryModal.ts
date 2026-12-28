// Add a delivery: what's coming, from where, when, and how to follow it. With Brewin Inventory installed,
// "Something I'll keep" adds the item too, as on its way.

import { App, Modal, Notice, Setting, SuggestModal } from "obsidian";
import { CARRIERS, Delivery, expectedText, guessCarrier } from "./delivery";
import { inventoryApi, itemTarget } from "./inventoryBridge";
import { todayISO } from "./dates";
import type { TaskStore } from "./taskStore";

export class DeliveryModal extends Modal {
  constructor(
    app: App,
    private store: TaskStore,
    private onCreated: () => void,
    private title = "",
    /** From Brewin Inventory: who it's from, and the consumable it restocks. */
    private preset: { retailer?: string | null; restock?: { path: string; name: string } | null } = {},
  ) {
    super(app);
  }

  onOpen(): void {
    this.modalEl.addClass("brewin-planner-window");
    const { contentEl } = this;
    this.modalEl.addClass("brewin-delivery-modal");
    const today = todayISO();
    const inv = inventoryApi(this.app);
    // Restocking a consumable already in Inventory (Inventory 1.5+): no new item, just how many.
    const restock = this.preset.restock && inv && typeof inv.restocked === "function" ? this.preset.restock : null;
    contentEl.createEl("h3", { text: restock ? `Order more ${restock.name}` : "Add a delivery" });

    const what = contentEl.createEl("input", { type: "text", cls: "brewin-capture-title", placeholder: "What's coming", attr: { "aria-label": "What's coming" } });
    what.value = this.title;
    window.setTimeout(() => what.focus(), 0);

    const field = (name: string, desc = "") => new Setting(contentEl).setName(name).setDesc(desc);
    let retailer = this.preset.retailer?.trim() ?? "";
    field("From", "The shop or the person sending it.").addText((t) => t.setPlaceholder("Optional").setValue(retailer).onChange((v) => (retailer = v.trim())));
    let count = "";
    let paidIn = "";
    if (restock) {
      field("How many are coming", "Added to what's left in Inventory when it's delivered.").addText((t) => {
        t.inputEl.setAttr("inputmode", "numeric");
        t.setPlaceholder("6").onChange((v) => (count = v.trim()));
      });
      field("Paid in all", "Optional. Recorded with the restock.").addText((t) => {
        t.inputEl.setAttr("inputmode", "decimal");
        t.setPlaceholder("0.00").onChange((v) => (paidIn = v.trim()));
      });
    }
    let first = "";
    let due = today;
    const when = contentEl.createDiv({ cls: "brewin-delivery-when setting-item-description" });
    const showWhen = () => when.setText(`Expected ${expectedText(first || null, due, today)}.`);
    field("Expected", "The day it should arrive, or the last day of the window it's given.").addText((t) => {
      t.inputEl.type = "date";
      t.setValue(due).onChange((v) => {
        due = v;
        showWhen();
      });
    });
    field("From the day (optional)", "For a window: the first day it may come.").addText((t) => {
      t.inputEl.type = "date";
      t.onChange((v) => {
        first = v;
        showWhen();
      });
    });
    showWhen();

    let tracking = "";
    let carrier = "";
    let carrierPicked = false;
    let pick: HTMLSelectElement | null = null;
    field("Tracking number", "Optional. Pasting it often tells the carrier.").addText((t) => {
      t.inputEl.setAttr("autocapitalize", "characters");
      t.onChange((v) => {
        tracking = v.replace(/\s+/g, "");
        const g = guessCarrier(tracking);
        if (g && !carrierPicked && pick) {
          carrier = g;
          pick.value = g;
        }
      });
    });
    field("Carrier").addDropdown((d) => {
      d.addOption("", "Not known yet");
      for (const c of CARRIERS) d.addOption(c.name, c.name);
      d.onChange((v) => {
        carrier = v;
        carrierPicked = true;
      });
      pick = d.selectEl;
    });
    let ordered = today;
    field("Ordered on").addText((t) => {
      t.inputEl.type = "date";
      t.setValue(ordered).onChange((v) => (ordered = v));
    });

    // With Inventory: the item too, on its way until it's delivered.
    let keep = false;
    let price = "";
    let category = "";
    if (inv && !restock) {
      const extra = contentEl.createDiv({ cls: "brewin-delivery-keep" });
      const rows: HTMLElement[] = [];
      new Setting(contentEl).setName("Something I'll keep").setDesc("Adds it to Brewin Inventory as on its way. When it's delivered, you say where it went.").addToggle((t) =>
        t.setValue(false).onChange((v) => {
          keep = v;
          for (const r of rows) r.toggleClass("brewin-hidden", !v);
        }),
      );
      contentEl.appendChild(extra);
      const p = new Setting(extra).setName("Price").addText((t) => {
        t.inputEl.setAttr("inputmode", "decimal");
        t.setPlaceholder("0.00").onChange((v) => (price = v));
      });
      const list = extra.createEl("datalist", { attr: { id: "brewin-delivery-categories" } });
      for (const c of inv.categories()) list.createEl("option", { attr: { value: c } });
      const c = new Setting(extra).setName("Category").setDesc("As in Inventory, such as Kitchen / Appliances.").addText((t) => {
        t.inputEl.setAttr("list", "brewin-delivery-categories");
        t.onChange((v) => (category = v));
      });
      rows.push(p.settingEl, c.settingEl);
      for (const r of rows) r.addClass("brewin-hidden");
    }

    const foot = contentEl.createDiv({ cls: "modal-button-container" });
    const save = foot.createEl("button", { cls: "mod-cta", text: "Add delivery" });
    const run = async () => {
      const title = what.value.trim();
      if (!title) return void new Notice("Say what's coming.");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) return void new Notice("Give the day it's expected.");
      if (first && first > due) return void new Notice("The window starts after it ends.");
      const pounds = price.trim() ? Number(price.replace(/[£,\s]/g, "")) : null;
      if (keep && pounds !== null && !Number.isFinite(pounds)) return void new Notice("That price isn't a number. Try 12.50.");
      const n = Number(count);
      if (restock && (!Number.isInteger(n) || n < 1)) return void new Notice("How many are coming? A whole number, such as 6.");
      const paid = paidIn ? Number(paidIn.replace(/[£,\s]/g, "")) : null;
      if (restock && paid !== null && !Number.isFinite(paid)) return void new Notice("That price isn't a number. Try 7.20.");
      save.disabled = true;
      try {
        const file = await this.store.createTask({ title: title.startsWith("📦") ? title : `📦 ${title}`, scheduled: first && first < due ? first : null, due, priority: "normal", contexts: ["delivery"] });
        let item: string | null = restock ? itemTarget(restock.path) : null;
        if (keep && inv) {
          try {
            item = itemTarget(await inv.addItem({ name: title, retailer: retailer || null, price: pounds, category: category || null, arriving: due, ordered: /^\d{4}-\d{2}-\d{2}$/.test(ordered) ? ordered : null }));
          } catch (e) {
            new Notice(`Added the delivery, but not to Inventory: ${(e as Error).message}`);
          }
        }
        const d: Delivery = { stage: tracking ? "dispatched" : "ordered", carrier, tracking, retailer, ordered: /^\d{4}-\d{2}-\d{2}$/.test(ordered) ? ordered : null, delivered: null, item, ...(restock ? { restock: n, paid } : {}) };
        await this.store.setDelivery(file.path, d);
        new Notice(`📦 ${title}: expected ${expectedText(first || null, due, today)}${restock ? `. ${n} more when it comes` : item ? ". In Inventory as on its way" : ""}.`);
        this.onCreated();
        this.close();
      } catch (e) {
        save.disabled = false;
        new Notice((e as Error).message);
      }
    };
    save.addEventListener("click", () => void run());
    what.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.isComposing) void run();
    });
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

type PlaceChoice = { place: string | null; label: string };

/** Where a delivered item went: one of Inventory's places, a new one as typed, or not said. */
class PlacePicker extends SuggestModal<PlaceChoice> {
  private chosen = false;
  constructor(app: App, private name: string, private places: string[], private done: (p: PlaceChoice | null) => void) {
    super(app);
    this.setPlaceholder(`Where did ${name} go? Type to find a place, or a new one.`);
    this.setInstructions([{ command: "↵", purpose: "put it there" }, { command: "esc", purpose: "not delivered yet" }]);
  }
  getSuggestions(query: string): PlaceChoice[] {
    const q = query.trim().toLowerCase();
    const found = this.places.filter((p) => p.toLowerCase().includes(q)).slice(0, 30).map((p) => ({ place: p, label: p }));
    const exact = this.places.some((p) => p.toLowerCase() === q);
    return [...(q && !exact ? [{ place: query.trim(), label: `New place: ${query.trim()}` }] : []), ...found, { place: null, label: "Don't say where yet" }];
  }
  renderSuggestion(c: PlaceChoice, el: HTMLElement): void {
    el.setText(c.label);
  }
  onChooseSuggestion(c: PlaceChoice): void {
    this.chosen = true;
    this.done(c);
  }
  onClose(): void {
    super.onClose();
    // Obsidian closes the window before it reports the choice.
    window.setTimeout(() => {
      if (!this.chosen) this.done(null);
    }, 0);
  }
}

/** Asks where a delivered item went. Null: the user backed out, so nothing is marked delivered. */
export function pickPlace(app: App, name: string, places: string[]): Promise<PlaceChoice | null> {
  return new Promise((resolve) => new PlacePicker(app, name, places, resolve).open());
}
