# Brewin Planner

Plan your day in Obsidian, on your phone or your computer. Brewin Planner keeps your tasks, routines and events
as ordinary notes, and puts them on one calendar you can drag things around on.

Switch the plugin off and your tasks are still there, readable and searchable like any other note.

*Its plugin id is `brewin-tasks`: it started as a task list.*

---

## At a glance

**Plan**
- [**Today, Week, Inbox and more**](#the-dashboard): one dashboard, as a list or a board.
- [**A calendar**](#the-calendar): day, 3-day, week and month. Drag to reschedule.
- [**Plan my day and Shut down**](#planning-the-day): a guided start and end to the day, with a top three.

**Capture**
- [**Quick capture**](#capturing-tasks) that understands "call the bank thursday 2pm".
- [**Tasks in your other notes**](#tasks-in-your-other-notes): the checkboxes you've already written.

**Do**
- [**Repeating tasks**](#repeating-tasks): every Sunday, or 3 days after you last did it.
- [**Checklists**](#checklists) inside a task.
- [**A focus timer**](#the-focus-timer) that sets what you planned against what it took.
- [**Reminders**](#reminders) and a morning summary.
- [**Undo**](#undo) for nearly everything.

**Organise**
- [**Contexts, priorities, statuses and your own fields**](#organising-tasks).
- [**Projects**](#projects): next actions, progress and a timeline.
- [**Goals**](#goals) that projects and habits work towards.
- [**Search**](#search) by words or by what a task is: `@home due:week`.

**See**
- [**Insights**](#insights): where your time went.
- [**Birthdays**](#birthdays) from your people notes.
- [**Deliveries**](#deliveries): what's on its way, with tracking, and Brewin Inventory told when it comes.
- [**Other calendars**](#other-calendars): Google, Outlook or iCloud beside your own.

**Works with**
- [**Obsidian Bases**](#your-own-views-with-bases): your own tables and boards of tasks.
- [**Brewin Habits and Brewin Fitness**](#brewin-habits-and-brewin-fitness).

## Installing

In Obsidian, go to *Settings → Community plugins → Browse*, search for **Brewin Planner**, then install and
enable it.

To install by hand, copy `main.js`, `manifest.json` and `styles.css` from the latest release into
`<vault>/.obsidian/plugins/brewin-tasks/`.

## Getting started

1. Open the dashboard from the ✓ icon in the ribbon.
2. Type a task into the capture box, such as `Pay the gas bill friday`, and press Enter.
3. Open **Today** each morning, or run **Plan my day**.
4. Look through *Settings → Brewin Planner* when you're ready. Features you don't want can be switched off.

Tasks, events, goals and templates go in a `Planner/` folder, and projects in `Projects/`. You can change every
folder.

---

## Features in more detail

Each section says what the feature is for. Open **More** for the details.

### The dashboard

A menu holds **Today, Week, Calendar, Inbox, Anytime, Projects, Needs attention, All** and **Logbook**, each with
what's left in it. On a phone it's behind ☰.

<details><summary>More</summary>

- **Late** is one list: tasks past their due date, or planned for a day that has gone. **Move** sends one, and
  **Move all to…** the lot, to today, tomorrow, next week, a date you pick or Someday, in one Undo. Moving changes
  the planned day, not the deadline, so a task past its deadline stays listed.
- **Drag a task** onto a day, Someday, Inbox, a project or a context to send it there.
- **Inbox and Anytime.** A task with no date and no context is unsorted and waits in the **Inbox**. Give it a context
  and it moves to **Anytime**, grouped by context: sorted, with no day yet. A task with a date is in neither.
- **This evening** is the last part of Today: timed things from the end of your planning window on (18:00 until you
  change it), and tasks you marked **🌙 This evening** in their ⋯ menu, which also plans them for today. The mark
  lapses after the day.
- **Logbook** lists finished one-off tasks by the day they were finished, newest first, fourteen days at a time.
  Untick one to reopen it. Repeating tasks aren't in it, since ticking one moves it on.
- **List or board.** Board columns can be status, context, priority, project or one of your own fields. Drag a
  card to change it. Each view remembers its layout.
- **Matrix** is a board option too: *Do now*, *Plan it*, *Quick or hand off* and *Later*. A task is important when
  its priority is high, and urgent when it is planned for today or an earlier day, or due within two days. A
  card can't be dragged between squares; change its priority or dates.
- **Week as a board** has a column for each of the next seven days, sharing the pane's width (four to a row, then two,
  as it narrows). Each says how much of the day is booked, such as *4h of 9h*, from its timed events, training and
  the tasks that have a time block or an estimate, against your planning window (Settings, Planning the day: 09:00
  to 18:00 until you change it). Tasks with neither are counted apart (*+2 without an estimate*). Drop a task on a
  day that ends up over, and the notice says so, with Undo; the move is never refused.
- **Calendar** shows the calendar inside the dashboard, beside the menu, with the same toolbar, hour grid and
  dragging as the calendar tab. It keeps its view and day while you look at other things. **Go to → Calendar in its own
  tab** still opens the tab.
- **✎ Edit menu** reorders or hides anything in the menu.
- **Save this view…** keeps the view, project, context and search under a name.
- **Completed today** folds away at the foot of Today. Untick a one-off task to reopen it.

</details>

### The calendar

Tasks, events, project steps, training and birthdays together. Drag anything to move it. It is a tab of its own, and
also the **Calendar** view in the dashboard's menu.

<details><summary>More</summary>

- Drag the bottom edge to change when something ends. With a mouse, drag down an empty column to make something
  that long.
- Moving something that repeats asks: just this one, or this and all later ones.
- Press and hold an empty slot or day: a new task or event, or **Existing task or step…** to put something already
  on a list there.
- Project steps drag and resize like tasks, and their line is rewritten. Undated steps wait in **To plan** under
  their project.
- Events are notes too. A command archives past ones.

</details>

### Planning the day

**Plan my day** sorts what's left over, shows your free time, brings in tasks and stars a **top three**. **Shut
down** closes the day.

<details><summary>More</summary>

- **Plan my day:** deal with leftovers, see the events and free time, choose tasks and estimate them, then star
  three.
- **Shut down:** see what got done, give everything still open somewhere to go, and open the day note.
- **Top three:** starred tasks lead Today. A fourth is refused.
- **Time blocking:** the **To plan** panel beside the calendar lists what needs a time. Drag a task on, and its
  estimate sets the length.
- **Fill free time:** a button in Plan my day that fits today's unscheduled tasks into the free time in your working hours.

</details>

### Capturing tasks

Type it the way you'd say it: `Call the bank tomorrow 2pm @phone !high ~30m`.

<details><summary>More</summary>

| Type | For |
| --- | --- |
| `@phone` | a context |
| `!high`, `!low` | a priority |
| `~30m` | an estimate |
| `every monday`, `every 3 days after done` | a repeat |
| `+shed`, `+"Garden path"` | an active project |

- **＋** makes a task, an event or a project.
- **The task window** opens on a title, the words it understood (`→ tomorrow · @home · high priority`), the date
  chips and your six most-used contexts (the rest are one tap away under **+**). Time, priority, repeat, estimate,
  project, parent, subtasks and notes sit under **More options**, which opens by itself when the task uses one. A reminder,
  *depends on*, the *Add a checklist* button and the *Ends* date stay out of it until you switch them on in Settings
  (Tasks); a task that already has one always shows it.
- **From a note:** *Make this line a Planner task* turns a line into a task, with a link to it. *New task linked
  to this note* makes one that links back.
- **From outside Obsidian:** open a [link](#links) from an iPhone Shortcut, an Android launcher or a bookmark.

</details>

### Scheduling

**📅** on any task or step (or **⋯ → Schedule…**) puts it on the calendar, all day or at a time.

<details><summary>More</summary>

- Pick the day, or **Until…** for one that runs over several days.
- **At a time:** start and end, length buttons, the day's free gaps, and a warning when it overlaps something.
- **Or type it:** `fri 2-4pm`, `mon all day`, `12-14 jan`.
- **Take off** removes it from the calendar. One **Undo** puts it back.
- A step keeps its line and gains fields: `[time:: 14:00-16:00]`, and `[end:: 2027-01-11]` over several days.
- A task over several days is all day. A step with a time and several days keeps that time on each.
- **Schedule a task or step…** (command) searches all open work.

</details>

### Tasks in your other notes

Checkboxes in your day notes count as tasks for that day. So do dated checkboxes anywhere else.

<details><summary>More</summary>

- **Day notes:** every open checkbox in a `YYYY-MM-DD` note.
- **Other notes:** an open checkbox tagged `#task`, or with a date: `[due:: 2026-11-02]`, `📅` or `⏳`.
- Tick, re-date, reword or delete one in the Planner and that line changes in its note. Undo works.
- Templates and folders you exclude are skipped. Checkboxes in task notes are checklists, and in project notes
  they're steps.

</details>

### Repeating tasks

Repeat on a schedule, or a set time after you last did it. It's still one note.

<details><summary>More</summary>

- **After done:** "every 3 days after done" (or `every! 3 days`) counts from the day you ticked it. Nothing in
  between counts as missed.
- **Skip this time** moves on to the next date, neither done nor missed.
- **Postpone** moves only this one. A deadline stays put, and you're told if you go past it.

</details>

### Checklists

Checkboxes in a task's own note are its checklist. The task shows **☑ 2/5**. Tap it to tick items in place.

### The focus timer

▶ on a task, event or project starts a clock. The time is saved in that note, beside what you planned.

<details><summary>More</summary>

- **Planned** is a task's estimate, an event's booked time or a project's time budget. A project's time includes
  its tasks.
- The timer opens inside the Planner tab you started it from. In other tabs, a small floating timer stays with
  you.
- One clock runs at a time. It keeps running if you close Obsidian, and shows on your other devices after a
  sync.
- **▶ Continue** sits in the menu's progress box while no clock is running: the last thing you timed in the past
  week, one tap to start it again. It leaves out finished tasks.
- Every session can be edited, and time added by hand. Sessions show on the calendar as a dashed ⏱ layer.
- **✓ Done** stops the clock and ticks the task.
- **Pomodoro:** 25 minutes on and 5 off, with a 15-minute break every 4 rounds. All adjustable.

</details>

### Reminders

A notice before things start, and a morning summary of what's due, late and coming up.

<details><summary>More</summary>

- Choose how far ahead, the sound, vibration and system notifications.
- The morning summary also covers birthdays, and what Brewin Habits and Brewin Fitness say is behind.
- An evening notice offers **Shut down**.
- Habit reminders come through here too, with **✓ Done** (Brewin Habits 1.10 or later).
- Which reminders have already gone off is remembered on each device, so a phone and a computer each raise their own.

</details>

### Undo

Ticking, dragging, bulk changes, deleting and a whole Fill free time can be taken back.

<details><summary>More</summary>

- Use the notice, *Undo the last Planner change*, or `Ctrl/⌘ Z` on the dashboard and calendar.
- Only what the action changed is put back. Later edits to the note stay. If they can't be separated, the note
  is left alone and you're told.
- Saving a task's window isn't undone this way.

</details>

### Organising tasks

Sort by context (`@home`), priority, status, and fields of your own such as *energy* or *cost*.

<details><summary>More</summary>

- **Statuses:** To do, On hold, Someday and Done. Add your own, such as *Waiting*, each acting like one of the
  four.
- **Your own fields:** text, number, date, a list to choose from, yes/no or a link. If your notes already use
  that property, its values show at once.
- **Waiting on another task:** it stays out of the way until that one is done.
- **Trips** can be planned from a template, into a folder of their own.

</details>

### Projects

A project is a note with a goal, a deadline and steps. The Planner shows its **next action**, and stops you
taking on too many at once.

<details><summary>More</summary>

**Keeping one moving**
- The next action is the step tagged `#next`. **✓ Done** ticks it and asks what's next. An active project
  without one is flagged 🚩.
- Three active projects at a time by default, or no limit. Past that, you're asked to **⏸ Park** one.
- Dated steps show on the calendar and on Today. Hold a step to reorder it.
- Set `project: "[[Name]]"` on a task to add it, or drag the task onto the project.
- **🗓 Time-block** opens today's calendar with the project's tasks ready to place.

**Seeing how they're going**
- View them as a list, a board, **📊 Overview** or **▬ Timeline**. The timeline is one Gantt chart of every active
  and waiting project; open a project's line to see its work.
- A project's page has its progress against the deadline, a forecast, time spent and a log.
- The outlook (*On track*, *At risk*…) comes from the last four weeks' pace. Tap it for the reasons.

**Also**
- **Gantt:** a project's page switches between **List** and **Gantt**: a row for each task and step, grouped under
  its milestones, by days, weeks or months. Drag a bar to move it, or the grip after it to make it longer (on a
  phone, press and hold first). Tap a bar to schedule it. Undated work waits underneath.
- **Depends on:** **Link**, then tap the one that must finish first and the one that waits (with a mouse, or drag
  the dot on a bar). The line turns red when the waiting one starts too early; tap a line to remove it. Dates are
  never moved for you. A step is turned into a task note first, after asking.
- **Milestones:** dated checkpoints, kept under `## Milestones` (`- 2027-01-15 Beta out`).
- **Templates:** any project can be saved as one. A template is a note in the templates folder with
  `planner_template: project`. Its steps are dated from the deadline: `- [ ] Book the van [offset:: -14d]`.
- **Statuses:** active, waiting on something, parked, someday, done. Finished projects fold away under **✓ Done**.
- **Your own fields** work on projects too.

</details>

### Goals

**🎯 Goals** shows each goal with the days left and how far its projects have got.

<details><summary>More</summary>

- A goal is a note tagged `#goal` with `status`, `area`, `period` and `target_date`.
- A project joins one with `goal: "[[Goal]]"`.
- Habits that serve a goal or a part of your life are listed too (Brewin Habits 1.10 or later).

</details>

### Search

Mix words with what a task is: `@home due:week bins`. Type `?` for the full list.

<details><summary>More</summary>

| Search | Finds |
| --- | --- |
| `@home`, `-@work` | with / without a context |
| `!high`, `!normal`, `!low` | by priority |
| `due:today`, `due:week`, `due:overdue`, `due:none`, `due:<2026-12-31` | by deadline (`sched:` for the planned day) |
| `is:recurring`, `is:someday`, `is:blocked`, `is:top`… | by what it is |
| `has:estimate`, `has:time`, `has:checklist`, `has:project`… | by what it has |
| `project:shed`, `flag:waiting`, `energy:high` | by project, your own status, your own fields |
| `-word`, `"a phrase"` | leave out a word, match a phrase |

</details>

### Insights

The **Time report** covers a week, a month or a year: planned against actual, what got done and where your focus
went.

<details><summary>More</summary>

- **Planned vs actual:** tasks, events and projects, and which ran furthest over.
- **Completion:** by week and weekday, on time or late, by context and project.
- **Focus:** by day, with your streak, split by project or context.

</details>

### Birthdays

Put `DOB:: 1990-03-18` in a person's note, and their birthday shows every year with their age.

<details><summary>More</summary>

- Without the year: `DOB:: 5 November`.
- The morning summary warns you 7 days ahead (a setting).
- The **Birthdays** page lists the year ahead, and who's missing a date.
- `Birthday:: hidden` leaves someone out. So does a `DOD::`.

</details>

### Deliveries

*＋ → Delivery* records something you've ordered: what it is, who from, the day it's expected and how to track it.
It shows on that day like any task, with its stage beside it.

<details><summary>More</summary>

- **Stages:** ordered, dispatched, out for delivery, delivered, missed, going back. Tap the 📦 stage on a row to
  change it or to **Track it**.
- **Tracking:** Royal Mail, Parcelforce, Evri, DPD, DHL, UPS, FedEx, InPost, Yodel and Amazon. Most open straight on
  the parcel. Royal Mail and Parcelforce open their tracking page with the number copied, ready to paste. Pasting a
  number fills in the carrier when its shape is certain (UPS, Amazon, Royal Mail).
- **A window:** give *From the day* too, for "between Tuesday and Thursday". It's on Today from the first day.
- **Late** is said in words on the row once the expected day has passed.
- **Delivered:** tick it or choose the stage. The **📦 Deliveries** page lists late, today, coming, going back and
  the last fortnight's arrivals.
- **With [Brewin Inventory](https://github.com/lepusgriseo/brewin-inventory) 1.4 or later**, *Something I'll keep*
  adds the item too, with its price and category, as *on its way*. When it's delivered you say where it went, and
  Inventory sets its place and the last day to send it back (14 days by default, from Inventory's settings), with a
  reminder. Undo takes all of that back in one step.
- **Restocking:** *Order more* on a consumable in Brewin Inventory 1.5 opens this window for it, asking how many
  are coming. When it's delivered, that many are added to what's left.
- A delivery is a task note with a few more properties (see [What's in a task note](#whats-in-a-task-note)), so
  older versions read it as an ordinary task.

</details>

### Other calendars

Paste a calendar's private address and its events show beside yours, read-only.

<details><summary>More</summary>

*Settings → Other calendars → ＋ Add a calendar*, then paste:

| From | Address |
| --- | --- |
| Google | *Secret address in iCal format* |
| Outlook | *Publish a calendar* → ICS |
| iCloud | *Public calendar* (`webcal://` works) |

- *Counts as busy* takes its events out of your free time.
- The address stays on this device, so add it on each one.
- They refresh when Obsidian starts and every half hour.

</details>

### Your own views with Bases

*Create a Base of your tasks* makes `Tasks.base`, with views you can change or copy.

<details><summary>More</summary>

- Edits in a Base follow the Planner's rules. Set a task to done and it gets its completion date. Tick a
  repeating one and it moves to its next date.
- Right-click a task note anywhere to open its window or timer.
- The properties are under [What's in a task note](#whats-in-a-task-note).

</details>

### Brewin Habits and Brewin Fitness

It works on its own, and does more alongside [Brewin Habits](https://github.com/lepusgriseo/brewin-habits) and
[Brewin Fitness](https://github.com/lepusgriseo/brewin-fitness).

<details><summary>More</summary>

- Habit routines sit at the top of Today, with the next habit as one big tick (Habits 1.9 or later).
- Your training plan shows on the calendar.
- *Needs attention* and the morning summary cover late tasks, habits behind and missed workouts. The plugins
  share these through notes in one folder. Set the same one in each, under *Settings → Habits and Fitness* here.

</details>

---

## Settings

- **General:** folders, tasks (contexts, which rarely used fields the task window offers, statuses, fields), calendar,
  dashboard and menu, Habits and Fitness.
- **Features**, each with a switch: projects, goals, birthdays, focus timer, reminders, training, planning the day,
  tasks in your notes, deliveries, other calendars. Switching one off hides it and changes no notes.
- **Syncing between devices:** the settings are one file, shared by Obsidian Sync. A device saves only the settings it
  changed, laid over the file as it is then, and reads the file again when another device's copy arrives, so changing the
  menu order on a computer is not undone by the phone.

---

## Reference

### What's in a task note

A note tagged `task`, with these properties.

<details><summary>More</summary>

| Property | Holds |
| --- | --- |
| `status` | `todo`, `hold`, `someday` or `done` |
| `flag` | one of your own statuses |
| `scheduled`, `due`, `endDate` | the planned day, the deadline, the last day of a longer task |
| `startTime`, `endTime` | `HH:mm` |
| `priority` | `low`, `normal` or `high` |
| `contexts` | a list: `@home`, `@shopping`… |
| `estimate`, `time_spent` | minutes |
| `created`, `modified`, `completed` | dates |
| `project`, `parent` | a link to the project / the parent task |
| `depends_on` | links to the tasks it waits on |
| `recurrence` | an RRULE, with `recurrence_anchor`, `recurrence_from`, `complete_instances`, `recurrence_exdates` |
| `remind`, `remind_start` | how far ahead to remind, remind at the start |
| `top` | the day it was in the top three |
| `evening` | the day it was marked for the evening |
| `time_log`, `timer_started` | focus sessions, a running clock (also on events and projects) |
| `delivery` | a delivery's stage: `ordered`, `dispatched`, `out for delivery`, `delivered`, `missed`, `returning` |
| `carrier`, `tracking`, `retailer` | who brings it, its tracking number, who it's from |
| `ordered`, `delivered`, `item` | dates, and a link to its Brewin Inventory note |
| `restock`, `paid` | restocking a consumable: how many are coming, and what was paid in all |

A project can also have `time_budget` (minutes). Finished tasks move to a
done folder. Names a file can't hold, such as `Call: dentist`, are made safe, and the heading keeps the whole
title.

</details>

### Commands

<details><summary>More</summary>

- **Open:** dashboard · calendar · time report · task window for this note · Search tasks
- **Add:** Quick capture · Add a delivery… · New event · New project… · New project from template… · New from template… · Make this
  line a Planner task · New task linked to this note
- **Plan:** Plan my day · Shut down the day · Move late tasks to today ·
  Schedule active task · Schedule a task or step…
- **Time:** Focus timer… · Pause the focus timer
- **Tidy:** Archive done tasks · Archive past events · Undo the last Planner change
- **Notes and Bases:** Create a Base of your tasks · Set task property types for Bases · Add the task-notes list to this project note
- **Other:** Refresh other calendars · Toggle the dashboard menu

</details>

### Keyboard

<details><summary>More</summary>

| Where | Keys |
| --- | --- |
| Dashboard | `j`/`k` or `↓`/`↑` move · `x` tick · `e` open · `s` schedule · `d` deadline · `p` postpone · `t` top three · `f` focus timer · `Delete` delete · `n` new task · `/` search · `1`–`9` views · `?` this list |
| A project's page | as the dashboard; with no task chosen, `e` edits the project, `f` times its first task, `n` adds one |
| Calendar | `t` today · `←`/`→` back and on · `m` `w` `d` month, week (3 days on a phone), day · `n` new event · `?` this list |

`Ctrl/⌘ Z` undoes in both. Everything can also be reached with Tab and pressed with Enter or Space.

</details>

### Links

`obsidian://brewin-planner?vault=MyVault&…`

<details><summary>More</summary>

| Add | Does |
| --- | --- |
| `add=<text>` | makes a task from the text (`add` alone opens an empty task window) |
| `add=<text>&window` | opens the task window filled in |
| `view=` `today`, `week`, `inbox`, `attention`, `projects`, `all`, `birthdays`, `calendar`, `time`, `plan`, `shutdown` | opens that view |
| `edit=<task note>` | opens a task's window |
| `focus=<note>` | opens the focus timer for a task, event or project |

- **iPhone:** a Shortcut with *Ask for Input → URL Encode → Open URL*.
- **Android:** a home-screen shortcut to `obsidian://brewin-planner?vault=MyVault&add`.

</details>

### For other plugins and your notes

<details><summary>More</summary>

`app.plugins.plugins["brewin-tasks"].api`:

| Call | Gives |
| --- | --- |
| `day("YYYY-MM-DD")` | events, training, birthdays, project steps, and what's done, missed and open |
| `range(from, to)` | done, missed and open over those days, with events and birthdays |
| `goals()` | goals with their projects and progress |
| `projects()` | each project's path, name, status, area and goal |
| `addTask({ title, scheduled, due, body, contexts })` | **writes** a task note and returns its path; contexts such as `["shopping"]` |
| `addDelivery({ title, retailer, restock })` | opens *Add a delivery*, filled in; `restock: { path, name }` restocks a Brewin Inventory consumable |

</details>

### Network use

It goes online only for the calendars you add under *Other calendars*. *Track it* on a delivery opens the
carrier's page in your browser; the Planner itself fetches nothing from it. Each address is downloaded when Obsidian
starts, every half hour and when you refresh. The address and the last copy stay on this device, never in the
synced settings. No accounts, no telemetry.

### Vault access

It reads its own folders, and your people folder for birthdays. Three features look wider:

- **Tasks in your other notes** looks for checkboxes in every note outside the folders you exclude. You can limit
  it to day notes, or switch it off.
- **Linking a note** to a task offers every note in the vault.
- **Adding a field** looks at the properties your notes already use.

It writes to its own notes, to a note whose checkbox you change from the Planner, and to the note you run an
*Insert*, *Add* or *Make this line* command in.

### Building

```bash
npm install
npm run dev      # rebuild on every change
npm run build    # type-check, then bundle
npm test
```

MIT licensed.
