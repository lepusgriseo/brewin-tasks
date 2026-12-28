import { Menu, setIcon } from "obsidian";
import { showMenuFor } from "./a11y";

export interface WindowExtra {
  title: string;
  icon: string;
  run: () => void;
}

/** ⋯ at the start of a window's buttons: what is done now and then, so Save keeps its room on a phone. */
export function extrasButton(btns: HTMLElement, label: string, extras: WindowExtra[]): void {
  if (!extras.length) return;
  const dots = btns.createEl("button", { cls: "brewin-capture-dots", attr: { "aria-label": label, "aria-haspopup": "menu" } });
  setIcon(dots, "more-horizontal");
  dots.addEventListener("click", (e) => {
    const menu = new Menu();
    for (const x of extras) menu.addItem((i) => i.setTitle(x.title).setIcon(x.icon).onClick(x.run));
    showMenuFor(menu, e);
  });
}
