// The project window: make a project, or change one — its name, status, area, goal, dates, milestones
// and the attributes of the user's own. Saving a project as active when the cap is full asks which active
// project to park first (capGuard), as the Operating System's cap says.

import { App, Menu, Modal, Notice, Setting, setIcon, TFile } from "obsidian";
import { formatEstimate, parseEstimate } from "./estimate";
import type BrewinTasksPlugin from "./main";
import { AttributeModal } from "./attributeModal";
import { AttrValue, linkName, parseAttrInput, TaskAttribute } from "./attributes";
import { NewProject, PROJECT_FIELDS, PROJECT_STATUSES, ProjectInfo, ProjectStatus, STATUS_GLYPH, STATUS_LABEL } from "./projects";
import { ProjectTemplate } from "./projectTemplate";
import { PromptModal } from "./promptModal";
import { TripSuggestModal } from "./tripSuggestModal";
import { todayISO } from "./dates";
import { ensureRoom } from "./capGuard";
import { runAsync } from "./runAsync";
import { isSubmitKey, pressable } from "./a11y";
import { cleanMilestones, Milestone, readMilestones } from "./milestones";

export class ProjectModal extends Modal {
  private name: string;
  private status: ProjectStatus;
  private waitingOn: string;
  private area: string;
  private goal: string;
  private started: string;
  private due: string;
  private reviewEvery: string;
  /** Its time budget as typed: "20h", "90m", "1h30". */
  private budget: string;
  private doneLooksLike = "";
  private firstStep = "";
  private template: ProjectTemplate | null = null;
  private templates: ProjectTemplate[] = [];
  private attrValues: Record<string, AttrValue | null> = {};
  private attrShown = new Set<string>();
  private attrTouched = new Set<string>();
  private saving = false;
  /** Milestone rows in the window (undated ones are dropped on save), and what the note had. */
  private milestones: { date: string; label: string }[] = [];
  private milestonesRead: Milestone[] = [];

  constructor(
    app: App,
    private plugin: BrewinTasksPlugin,
    private existing: ProjectInfo | null,
    private onDone: (path: string) => void
  ) {
    super(app);
    const p = existing;
    this.name = p?.name ?? "";
    this.status = p?.status ?? "active";
    this.waitingOn = p?.waitingOn ?? "";
    this.area = p?.area ?? "";
    this.goal = p?.goal ?? "";
    this.started = p?.started ?? (p ? "" : todayISO());
    this.due = p?.due ?? "";
    this.reviewEvery = p?.reviewEvery ? String(p.reviewEvery) : "";
    this.budget = p?.timeBudget ? formatEstimate(p.timeBudget) : "";
    if (p) {
      const values = plugin.projects.attrsOf(p.path);
      for (const [k, v] of Object.entries(values)) {
        this.attrValues[k] = v;
        this.attrShown.add(k);
      }
    }
  }

  /** A brand-new project's name, carried from the capture window's Project switch. */
  withName(name: string): this {
    if (!this.existing && name.trim()) this.name = name.trim();
    return this;
  }

  async onOpen(): Promise<void> {
    if (!this.existing) this.templates = await this.plugin.projectTemplates();
    else {
      this.milestonesRead = readMilestones(await this.plugin.projects.read(this.existing.path));
      this.milestones = this.milestonesRead.map((m) => ({ ...m }));
    }
    this.draw();
  }

  private draw(): void {
    const { contentEl } = this;
    contentEl.empty();
    this.modalEl.addClass("brewin-project-modal");
    contentEl.createEl("h3", { text: this.existing ? "Edit project" : "New project" });

    const nameEl = contentEl.createEl("input", { type: "text", cls: "brewin-capture-title" });
    nameEl.placeholder = "What the project is called";
    nameEl.value = this.name;
    nameEl.setAttr("aria-label", "Project name");
    nameEl.addEventListener("input", () => (this.name = nameEl.value));
    nameEl.addEventListener("keydown", (e) => {
      if (isSubmitKey(e)) {
        e.preventDefault();
        this.save();
      }
    });
    if (!this.existing) window.setTimeout(() => nameEl.focus(), 0);

    // A template's steps come with it, dated from the deadline (or the start) the window is given.
    if (!this.existing && this.templates.length) {
      new Setting(contentEl)
        .setName("Start from a template")
        .setDesc(this.template ? `${this.template.steps} steps${this.template.offsets ? `, ${this.template.offsets} dated from the ${this.template.from === "start" ? "start" : "deadline"}` : ""}.` : "Or start with an empty project.")
        .addDropdown((d) => {
          d.addOption("", "No template");
          for (const t of this.templates) d.addOption(t.path, `${t.icon ? `${t.icon} ` : ""}${t.name}`);
          d.setValue(this.template?.path ?? "").onChange((v) => {
            this.template = this.templates.find((t) => t.path === v) ?? null;
            if (this.template && !this.area) this.area = this.template.area;
            if (this.template && !this.goal) this.goal = this.template.goal;
            this.draw();
          });
        });
    }

    new Setting(contentEl).setName("Status").addDropdown((d) => {
      for (const s of PROJECT_STATUSES) d.addOption(s, `${STATUS_GLYPH[s]} ${STATUS_LABEL[s]}`);
      d.setValue(this.status).onChange((v) => {
        this.status = v as ProjectStatus;
        this.draw();
      });
    });
    if (this.status === "waiting") {
      new Setting(contentEl).setName("Waiting on").addText((t) =>
        t.setPlaceholder("A reply from the landlord").setValue(this.waitingOn).onChange((v) => (this.waitingOn = v))
      );
    }

    this.areaRow(contentEl);
    this.goalRow(contentEl);

    const dateRow = (label: string, desc: string, get: () => string, set: (v: string) => void) =>
      new Setting(contentEl)
        .setName(label)
        .setDesc(desc)
        .addText((t) => {
          t.inputEl.type = "date";
          t.inputEl.addClass("brewin-project-date");
          t.setValue(get()).onChange((v) => set(v));
        });
    dateRow("Started", "The day it began, for the timeline and the burn-up.", () => this.started, (v) => (this.started = v));
    dateRow(
      "Deadline",
      this.template?.from === "deadline" && this.template.offsets ? "The template's steps are dated back from it." : "Optional. The forecast measures against it.",
      () => this.due,
      (v) => (this.due = v)
    );

    if (!this.existing) {
      new Setting(contentEl)
        .setName("Done looks like")
        .setDesc("What finished means, in a sentence or two.")
        .addTextArea((t) => {
          t.inputEl.rows = 2;
          t.setValue(this.doneLooksLike).onChange((v) => (this.doneLooksLike = v));
        });
      new Setting(contentEl)
        .setName("First next action")
        .setDesc("A specific, physical action. Tagged #next.")
        .addText((t) => t.setPlaceholder("Measure the plot").setValue(this.firstStep).onChange((v) => (this.firstStep = v)));
    }

    new Setting(contentEl)
      .setName("Review every")
      .setDesc("Weeks between this project's own reviews, shown in the weekly Review when one is due. Empty for none.")
      .addText((t) => {
        t.inputEl.inputMode = "numeric";
        t.inputEl.addClass("brewin-project-every");
        t.setPlaceholder("2").setValue(this.reviewEvery).onChange((v) => (this.reviewEvery = v));
        t.inputEl.insertAdjacentText("afterend", " weeks");
      });

    new Setting(contentEl)
      .setName("Time budget")
      .setDesc("How long you mean it to take, all told — like 20h or 1h30. The focus timer and the ⏱ Time view set what's logged on it and its tasks against this. Empty for none.")
      .addText((t) => {
        t.inputEl.addClass("brewin-project-budget");
        t.setPlaceholder("20h").setValue(this.budget).onChange((v) => (this.budget = v));
      });

    this.renderMilestones(contentEl.createDiv({ cls: "brewin-project-milestones" }));
    this.renderAttrs(contentEl.createDiv({ cls: "brewin-attrs" }));

    const btns = contentEl.createDiv({ cls: "brewin-capture-buttons" });
    if (this.existing) {
      const existing = this.existing;
      const open = btns.createEl("button", { cls: "brewin-project-open", text: "Open note" });
      open.addEventListener("click", () => {
        const f = this.app.vault.getAbstractFileByPath(existing.path);
        if (f instanceof TFile) void this.app.workspace.getLeaf(false).openFile(f);
        this.close();
      });
    }
    btns.createEl("button", { text: "Cancel" }).addEventListener("click", () => this.close());
    btns.createEl("button", { text: this.existing ? "Save" : "Create project", cls: "mod-cta" }).addEventListener("click", () => this.save());
  }

  /** Milestones: a date and a name per row, ✕ to remove, ＋ to add. Kept in the note's `## Milestones`. */
  private renderMilestones(host: HTMLElement): void {
    host.empty();
    new Setting(host)
      .setName("Milestones")
      .setDesc("Dated checkpoints, shown on the timeline and the burn-up.")
      .addExtraButton((b) =>
        b
          .setIcon("plus")
          .setTooltip("Add a milestone")
          .onClick(() => {
            this.milestones.push({ date: "", label: "" });
            this.renderMilestones(host);
            host.querySelector<HTMLInputElement>(".brewin-milestone-row:last-child input[type=date]")?.focus();
          })
      );
    this.milestones.forEach((m, i) => {
      const row = host.createDiv({ cls: "brewin-milestone-row" });
      const date = row.createEl("input", { type: "date", cls: ["brewin-project-date", "brewin-milestone-date"] });
      date.value = m.date;
      date.setAttr("aria-label", `Milestone ${i + 1} date`);
      date.addEventListener("change", () => (m.date = date.value));
      const name = row.createEl("input", { type: "text", cls: ["brewin-milestone-name", "brewin-milestone-input"] });
      name.placeholder = "What's true by then";
      name.value = m.label;
      name.setAttr("aria-label", `Milestone ${i + 1} name`);
      name.addEventListener("input", () => (m.label = name.value));
      const del = row.createDiv({ cls: "clickable-icon" });
      setIcon(del, "x");
      pressable(del, { label: `Remove milestone ${i + 1}` }).addEventListener("click", () => {
        this.milestones.splice(i, 1);
        this.renderMilestones(host);
      });
    });
  }

  /** Area: the ones the projects already use, or a new one. */
  private areaRow(parent: HTMLElement): void {
    const areas = [...new Set(this.plugin.projects.list().map((p) => p.area).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    new Setting(parent).setName("Area").addDropdown((d) => {
      d.addOption("", "—");
      for (const a of areas) d.addOption(a, a);
      if (this.area && !areas.includes(this.area)) d.addOption(this.area, this.area);
      d.addOption("\u0000new", "＋ New area…");
      d.setValue(this.area).onChange((v) => {
        if (v !== "\u0000new") return void (this.area = v);
        d.setValue(this.area);
        new PromptModal(this.app, {
          title: "A new area",
          placeholder: "Home, Work, Health…",
          cta: "Add",
          onSubmit: (text) => {
            this.area = text.trim();
            this.draw();
          },
        }).open();
      });
    });
  }

  /** Goal: one of the goal notes, written as a link. */
  private goalRow(parent: HTMLElement): void {
    if (this.plugin.settings.features?.goals === false) return;
    const o = this.plugin.goals();
    const goals = [...o.open, ...o.other].map((g) => g.goal).sort((a, b) => a.name.localeCompare(b.name));
    if (!goals.length && !this.goal) return;
    new Setting(parent)
      .setName("Goal")
      .setDesc("The goal it serves, from the Goals view.")
      .addDropdown((d) => {
        d.addOption("", "None");
        for (const g of goals) d.addOption(`[[${g.name}]]`, `🎯 ${g.name}`);
        if (this.goal && !goals.some((g) => `[[${g.name}]]` === this.goal)) d.addOption(this.goal, linkName(this.goal));
        d.setValue(this.goal).onChange((v) => (this.goal = v));
      });
  }

  // ── Attributes of the user's own ───────────────────────────────────────────

  private attrs(): TaskAttribute[] {
    return this.plugin.settings.projectAttributes;
  }

  private renderAttrs(host: HTMLElement): void {
    host.empty();
    const shown = this.attrs().filter((a) => this.attrShown.has(a.key));
    if (shown.length) host.createDiv({ cls: "brewin-attrs-head", text: "Your attributes" });
    for (const a of shown) this.attrRow(host, a);
    const add = host.createEl("button", { cls: "brewin-attrs-add", text: "＋ Add attribute…" });
    add.addEventListener("click", (e) => {
      const others = this.attrs().filter((a) => !this.attrShown.has(a.key));
      if (!others.length) return this.newAttribute(host);
      const menu = new Menu();
      for (const a of others) {
        menu.addItem((i) =>
          i.setTitle(`${a.icon} ${a.label}`).onClick(() => {
            this.attrShown.add(a.key);
            this.attrTouched.add(a.key);
            this.renderAttrs(host);
          })
        );
      }
      menu.addSeparator();
      menu.addItem((i) => i.setTitle("New attribute…").setIcon("plus").onClick(() => this.newAttribute(host)));
      menu.showAtMouseEvent(e);
    });
  }

  private newAttribute(host: HTMLElement): void {
    const s = this.plugin.settings;
    const shim = { attributes: s.projectAttributes, itemsFolder: s.projectsFolder, routinesFolder: s.projectsFolder };
    new AttributeModal(
      this.app,
      shim,
      (attr) => runAsync(async () => {
        s.projectAttributes.push(attr);
        await this.plugin.saveSettings();
        this.attrShown.add(attr.key);
        this.attrTouched.add(attr.key);
        new Notice(`“${attr.label}” added: every project's window now offers it.`);
        this.renderAttrs(host);
      }),
      "",
      { noun: "project", reserved: PROJECT_FIELDS }
    ).open();
  }

  private attrRow(host: HTMLElement, a: TaskAttribute): void {
    const row = new Setting(host).setName(`${a.icon} ${a.label}`);
    row.settingEl.addClass("brewin-attr-row");
    const off = row.nameEl.createSpan({ cls: "brewin-attr-off clickable-icon", text: "✕" });
    off.setAttr("aria-label", `Take ${a.label} off this project`);
    off.addEventListener("click", () => {
      this.attrShown.delete(a.key);
      this.attrTouched.add(a.key);
      this.attrValues[a.key] = null;
      this.renderAttrs(host);
    });
    const cur = this.attrValues[a.key] ?? null;
    const set = (v: AttrValue | null) => {
      this.attrValues[a.key] = v;
      this.attrTouched.add(a.key);
    };
    switch (a.kind) {
      case "bool":
        row.addToggle((t) => t.setValue(cur === true).onChange((v) => set(v ? true : null)));
        break;
      case "choice":
        row.addDropdown((d) => {
          const opts = a.options ?? [];
          d.addOption("", "—");
          for (const o of opts) d.addOption(o, o);
          if (cur !== null && !opts.includes(String(cur))) d.addOption(String(cur), String(cur));
          d.addOption("\u0000new", "＋ New choice…");
          d.setValue(cur === null ? "" : String(cur)).onChange((v) => {
            if (v !== "\u0000new") return set(v || null);
            d.setValue(cur === null ? "" : String(cur));
            new PromptModal(this.app, {
              title: `A new choice for ${a.label}`,
              placeholder: "very high",
              cta: "Add",
              onSubmit: (text) => runAsync(async () => {
                const choice = text.trim();
                if (!choice) return;
                if (!(a.options ?? []).includes(choice)) a.options = [...(a.options ?? []), choice];
                await this.plugin.saveSettings();
                set(choice);
                this.renderAttrs(host);
              }),
            }).open();
          });
        });
        break;
      case "date":
        row.addText((t) => {
          t.inputEl.type = "date";
          t.setValue(cur === null ? "" : String(cur)).onChange((v) => set(v || null));
        });
        break;
      case "number":
        row.setDesc(a.unit ? `In ${a.unit}` : "");
        row.addText((t) => {
          t.inputEl.inputMode = "decimal";
          t.setPlaceholder(a.unit ?? "").setValue(cur === null ? "" : String(cur)).onChange((v) => set(parseAttrInput(a, v)));
        });
        break;
      case "link":
        row.setDesc(cur === null ? "None" : linkName(String(cur)));
        row.addButton((b) =>
          b.setButtonText(cur === null ? "Choose…" : "Change…").onClick(() => {
            const notes = this.app.vault.getMarkdownFiles().sort((x, y) => x.basename.localeCompare(y.basename));
            new TripSuggestModal(this.app, notes, (file) => {
              set(`[[${file.basename}]]`);
              this.renderAttrs(host);
            }, `${a.label}: choose a note…`).open();
          })
        );
        break;
      default:
        row.addText((t) => t.setValue(cur === null ? "" : String(cur)).onChange((v) => set(v.trim() || null)));
    }
  }

  // ── Saving ─────────────────────────────────────────────────────────────────

  private save(): void {
    if (this.saving) return;
    const name = this.name.trim();
    if (!name) return void new Notice("Give the project a name first.");
    if (this.due && this.started && this.due < this.started) return void new Notice("The deadline is before the day it started.");
    const every = this.reviewEvery.trim() ? Number(this.reviewEvery.trim()) : null;
    if (every !== null && !(Number.isInteger(every) && every >= 1 && every <= 52)) return void new Notice("Review every: a whole number of weeks, 1 to 52.");
    const budget = this.budget.trim() ? parseEstimate(this.budget) : null;
    if (this.budget.trim() && budget === null) return void new Notice("Time budget: try 20h, 90m or 1h30.");
    this.saving = true;
    runAsync(async () => {
      try {
        // Going active with the cap full: park one first, or stay in the window.
        const becomesActive = this.status === "active" && this.existing?.status !== "active";
        if (becomesActive && !(await ensureRoom(this.app, this.plugin, this.existing?.path ?? null, name))) return;
        const milestones = cleanMilestones(this.milestones);
        const attrs: Record<string, AttrValue | null> = {};
        for (const key of this.attrTouched) attrs[key] = this.attrShown.has(key) ? this.attrValues[key] ?? null : null;
        let path: string;
        if (this.existing) {
          const p = this.existing;
          let out: ProjectInfo | null = null;
          await this.plugin.act(async () => {
            out = await this.plugin.projects.update(p, {
              name,
              patch: {
                status: this.status,
                waiting_on: this.status === "waiting" ? this.waitingOn.trim() : "",
                area: this.area,
                goal: this.goal,
                started: this.started || null,
                due: this.due || null,
                ...(every !== (p.reviewEvery ?? null) ? { review_every: every } : {}),
                ...(budget !== (p.timeBudget ?? null) ? { time_budget: budget } : {}),
              },
              attrs,
              milestones: sameMilestones(milestones, this.milestonesRead) ? undefined : milestones,
            });
            return `Saved ${name}`;
          });
          path = (out as ProjectInfo | null)?.path ?? p.path;
        } else {
          const np: NewProject = {
            name,
            status: this.status,
            waitingOn: this.waitingOn,
            area: this.area,
            goal: this.goal,
            started: this.started || null,
            due: this.due || null,
            doneLooksLike: this.doneLooksLike,
            firstStep: this.firstStep,
            attrs: Object.fromEntries(Object.entries(attrs).filter((e): e is [string, AttrValue] => e[1] !== null)),
          };
          let file: TFile | null = null;
          await this.plugin.act(async () => {
            const made = await this.plugin.projects.create(np, this.template);
            if (milestones.length) await this.plugin.projects.setMilestones(made.path, milestones);
            if (every || budget) await this.plugin.projects.setFields(made.path, { ...(every ? { review_every: every } : {}), ...(budget ? { time_budget: budget } : {}) });
            file = made;
            return `Started “${made.basename}”${this.template ? ` from ${this.template.name}` : ""}`;
          });
          path = (file as TFile | null)?.path ?? "";
        }
        this.close();
        if (path) this.onDone(path);
      } catch (e) {
        new Notice(e instanceof Error ? e.message : String(e));
      } finally {
        this.saving = false;
      }
    });
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

const sameMilestones = (a: Milestone[], b: Milestone[]) => a.length === b.length && a.every((m, i) => m.date === b[i].date && m.label === b[i].label);
