# Brewin Planner

Plan your day in Obsidian, on your phone or your computer. Brewin Planner keeps your tasks, routines
and events as ordinary notes, and puts them all on one calendar you can drag things around on.

Everything it knows is written in your notes, as plain properties. Switch the plugin off and your
tasks are still there, readable and searchable like any other note.

*Its plugin id is `brewin-tasks`: it started as a task list and grew into a planner.*

---

## At a glance

**Plan**
- [**Today, Week, Inbox and more**](#the-dashboard): one dashboard with a menu of views, as a list or a board.
- [**A calendar**](#the-calendar): day, 3-day, week and month. Drag to reschedule.
- [**Plan my day and Shut down**](#planning-the-day): a guided start and end to the day, with a top three.
- [**Auto-schedule**](#planning-the-day): fits today's tasks into the free time around your events.

**Capture**
- [**Quick capture**](#capturing-tasks) that understands "call the bank thursday 2pm".
- [**From anywhere**](#capturing-tasks): a link from an iPhone Shortcut, an Android launcher or a bookmark.
- [**Tasks in your other notes**](#tasks-in-your-other-notes): checkboxes in day notes and dated checkboxes elsewhere.

**Do**
- [**Repeating tasks**](#repeating-tasks): every Sunday, every 3 days after it's done, skip once, postpone.
- [**Checklists**](#checklists) inside a task.
- [**A focus timer**](#the-focus-timer) on tasks, events and projects, with what you planned set against what it really took.
- [**Reminders**](#reminders) and a morning summary.
- [**Undo**](#undo) for nearly everything.

**Organise**
- [**Contexts, priorities, statuses and fields of your own**](#organising-tasks).
- [**Projects**](#projects): next actions, a limit on how many are active, progress and a timeline.
- [**Goals**](#goals) that projects (and habits) work towards.
- [**Search**](#search) by what a task says or what it is: `@home due:week`.

**See**
- [**Insights**](#insights): where your time went, estimates against reality, what got done.
- [**Birthdays**](#birthdays) from your people notes.
- [**Other calendars**](#other-calendars): Google, Outlook or iCloud, shown beside your own.

**Works with**
- [**Obsidian Bases**](#your-own-views-with-bases): build your own tables and boards of tasks.
- [**Brewin Habits and Brewin Fitness**](#brewin-habits-and-brewin-fitness): routines, training and what's behind, in one place.

---

## Getting started

1. Install and enable it (see [Installing](#installing)).
2. Open the dashboard from the ✓ icon in the ribbon. While the Planner is empty, a *Start here* card
   on Today says where things live.
3. Type a task into the capture box, such as `Pay the gas bill friday`, and press Enter.
4. Open **Today** each morning, or run **Plan my day**.
5. Look through **Settings → Brewin Planner** when you're ready. Every feature can be switched off.

By default everything is kept under a `Planner/` folder. Each kind of note has its own folder, and
you can change them all.

---

## Features in more detail

Each section says what the feature is for. Open **More** for the details.

### The dashboard

The main view. A menu down the left holds **Today, Week, Inbox, Projects, Needs attention, Review**
and **All**, each with what's left in it. On a phone the menu tucks away behind ☰.

<details><summary>More</summary>

- The menu also shows today's progress, your active projects, your contexts, saved filters, and
  links to the calendar and the time report. Reorder or hide anything in it with **✎ Edit menu**.
  « folds it to a strip of icons.
- **Drag a task** onto Today, Tomorrow, Next week, Someday, Inbox, a project or a context to send it there.
- **List or board.** Today, Week, Inbox, Needs attention and All each switch between **≡ List** and
  **▦ Board**. A board's columns can be status, context, priority, project or one of your own fields;
  Week can also be laid out by day. Dragging a card to another column changes that field (dropping
  on Done completes it). Each view remembers its own layout.
- **Completed today.** At the foot of Today, a folding list of what you finished. Untick a one-off
  task to reopen it.
- **Save this view…** keeps the current view, project, context and search under a name in the menu.

</details>

### The calendar

Your tasks, events, project steps, training and birthdays on one calendar: **day, 3-day, week or
month**. Drag anything to move it.

<details><summary>More</summary>

- Drag the bottom edge of a task or event to change when it ends. With a mouse, drag down an empty
  column to mark out a span and make a task or event for it.
- For a repeating task or event, the calendar asks whether to change just this one or this and all
  later ones.
- Events are notes of their own. A command archives those past a date.
- The slot size and what the calendar shows are settings.

</details>

### Planning the day

Two guided routines bookend the day, and a **top three** keeps it focused.

<details><summary>More</summary>

- **Plan my day** (a command, ☀️ on Today, or the morning summary) takes four steps:
  1. decide what to do with anything left over: today, tomorrow, next week, Someday, or done;
  2. see the shape of the day: events, training and the free time they leave, against the work planned;
  3. bring in tasks from the inbox and the next seven days, with a time estimate for each;
  4. star the day's **top three**, then auto-schedule the rest or place them yourself.
- **Shut down** (a command, 🌙 on Today, or an evening notice) shows what got done and how the top
  three went, gives everything still open somewhere to go, and opens the day note.
- **Top three.** Starred tasks head Today with a ⭐. A fourth is refused. They're stored as
  `top: <date>`, so the day note and the weekly and monthly reviews can count them.
- **Time blocking.** Beside the day, 3-day and week calendars, a **To plan** panel lists the top three,
  tasks without a time, anything overdue, this week's tasks and the inbox. Drag one onto the calendar
  and its estimate becomes the length of the block.
- **Auto-schedule.** Given estimates and your working hours, it fits today's unscheduled tasks into
  the free slots.

</details>

### Capturing tasks

Type a task the way you'd say it. Dates, times, repeats, contexts and priorities are picked out of
the words: `Call the bank tomorrow 2pm @phone !high ~30m`.

<details><summary>More</summary>

- `@context`, `!high` / `!low`, `~30m` (an estimate) and repeats like `every monday` or `every 3 days
  after done` all work in the capture box.
- **`+Project`** files the task under an active project: `+shed`, `+garden-path` or `+"Garden path"`.
  The whole name, the start of it or one of its words will do; a word that names no project, or
  several, stays in the title.
- **One ＋ for everything.** The new-task window starts with *Task · Event · Project*. Picking Event
  or Project carries what you typed into that window instead.
- **From outside Obsidian.** A link adds a task, read the same way as the capture box:
  `obsidian://brewin-planner?vault=MyVault&add=Call%20the%20bank%20tomorrow%202pm`
  - Add `&window` to open the task window with the words filled in instead of saving straight away.
  - *iPhone:* a Shortcut with Ask for Input → URL Encode → Open URL, pointing at the link above.
  - *Android:* any launcher or automation app that opens a URL. A home-screen shortcut to
    `obsidian://brewin-planner?vault=MyVault&add` is a one-tap new-task button.
  - More link options are under [Links](#links).
- **From a note you're writing:**
  - *Make this line a Planner task* turns the line into a task note, and the line into a link to it.
  - *New task linked to this note* opens the task window with a link back to the note. Any selected
    text becomes the title.

</details>

### Tasks in your other notes

Checkboxes you've written in other notes count as tasks too, so nothing written down gets lost.

<details><summary>More</summary>

- **Day notes:** every open checkbox in a day note (`YYYY-MM-DD`) is a task for that day.
- **Anywhere else:** an open checkbox with a date, either a Dataview field (`[due:: 2026-11-02]`) or a
  Tasks-plugin emoji (`📅`, `⏳`), or one tagged `#task`.
- They appear in Today, Week, Needs attention, All, the Review, the calendar and the day note, each
  saying which note it's in.
- Tick, re-date, reword or delete one from the Planner and the change is made on that line, in the
  line's own style. It can be undone.
- Never read this way: task notes (their checkboxes are checklists), project notes (their checkboxes
  are steps), templates, and any folders you exclude in the settings.

</details>

### Repeating tasks

A task can repeat on a schedule (every Sunday, the first of the month) or a set time after you last
did it (water the plants 3 days after watering them). It's still one note.

<details><summary>More</summary>

- Build a repeat in the task window from presets, or type it in the capture box.
- **Counted from when it's done:** "every 3 days after done" (or `every! 3 days`). The next date is
  counted from the day you ticked it, however late. Dates in between are never counted as missed.
- **Skip this time:** lets the date go, neither done nor missed, and moves on to the next one.
- **Postpone:** tomorrow, this weekend, next week or a day you pick. For a repeating task only this
  occurrence moves. A deadline stays where it is, and you're told if the new day is past it.
- Repeats are stored as a standard RRULE (`FREQ=WEEKLY;BYDAY=SU`).

</details>

### Checklists

Checkbox lines in a task's own note are its checklist. The task shows **☑ 2/5**, and you can tick
items without opening anything.

<details><summary>More</summary>

- Tap ☑ on the task's row to tick items in place, with Undo.
- In the task window the checklist sits above the notes. Add an item with Enter.

</details>

### The focus timer

▶ on a task, an event or a project starts a clock. The time is saved on that note, and set against
what was planned: a task's **estimate**, an event's **booked time**, a project's **time budget**. So you
can see how long things really take.

<details><summary>More</summary>

- **Where to start it:** ▶ Focus on a task, ▶ on any of your own events in Today's ⏰ Timed, ▶ Focus
  on a project's page (for work that isn't one of its task notes), *Focus timer* on an event's
  right-click menu, or on a note's file menu.
- The focus window opens **inside the Planner tab you started it from** (the dashboard, the calendar,
  a project page or the Time report; from a note or a command, the dashboard), not over the whole
  app, so you can open other tabs and work in them while it's up. *Open note* opens the note in a
  tab beside it.
- It has the clock (start, pause, finish), today's, this week's and total time, a bar
  of what's logged against what was planned, and every session, each editable. Time already worked
  can be added by hand.
- **Planned against actual:** a task is compared on everything logged on it, a one-off event the
  same, and a repeating event on each day's occurrence. A project's plan is its **time budget**
  (`time_budget:`, set in the project window as `20h` or `1h30`), with its tasks' estimates added up
  beside it. Its actual time is what's logged on the project itself plus on its task notes.
- The task and event windows show it in one line (*Estimated 45m · actual 1h 10m — 25m over*), with
  ⏱ to the focus window. Today's rows show ⌛ *10m of 1h*.
- A project's page has a **⏱ Time** section: budget, estimates and actual, the running total by week
  against both, and the tasks furthest over their estimate.
- **✓ Done** in a task's window stops the clock and ticks the task.
- Switch to another tab and the window stays where it is; close it and the clock keeps running
  (closing it while timing asks first, unless that's switched off). Whenever the window isn't on
  screen, a small floating timer is: tap it to go back to the window's tab, or pause from it. One
  clock runs at a time.
- The running clock is saved in the task's note, so it survives closing Obsidian and shows on your
  other devices after a sync.
- Sessions show on the calendar as a dashed **⏱ layer** read from the time logs, so you can see when
  you worked. No notes are made for them (before 1.78 each session became an event note in the
  Focus folder; those stay, and the layer doesn't draw them twice).
- **Pomodoro** (Settings → Focus timer): work in rounds of 25 minutes with 5-minute breaks and a
  15-minute break every 4 rounds (all adjustable). Only the work time is logged.

</details>

### Reminders

Notices before things start, and a summary each morning of what the day holds.

<details><summary>More</summary>

- Set how far ahead to remind you, whether to remind at the start, a grace period, sound, vibration
  and system notifications.
- **The morning summary** comes at a time you choose. It lists what's due and overdue, today's
  birthdays and coming ones, and what Brewin Habits and Brewin Fitness say is behind.
- With Brewin Habits 1.10 or later, a habit's reminder time comes through the Planner too, with a
  **✓ Done** button on the notice.
- An evening notice offers **Shut down**.

</details>

### Undo

Ticked the wrong task, or dragged one to the wrong day? The notice that appears has **Undo**.

<details><summary>More</summary>

- Ticking, dragging, bulk changes, the ⋯ menu, project changes and deleting can all be undone. So can
  a whole auto-schedule, as one step. A deleted note comes back with its text.
- *Undo the last Planner change* is a command, and `Ctrl/⌘ Z` works on the dashboard and calendar.
- Only what the action changed is put back. Anything written to the note since (by a sync, a Base or
  the focus timer) stays. If the note has been changed in a way that can't be untangled, it's left
  as it is and the notice says so.
- Saving a task's window isn't offered back: that's a deliberate act.

</details>

### Organising tasks

Sort tasks by **context** (`@home`, `@shopping`), **priority**, **status**, and fields you make
yourself, like *energy* or *cost*.

<details><summary>More</summary>

- **Statuses.** The four built in are To do, On hold, Someday and Done. Add your own (*In progress*,
  *Waiting on someone*, *Blocked*, *Cancelled*…) in Settings → Statuses. Each behaves like one of the
  four, with its own icon and name.
- **Fields of your own** ("attributes"). *＋ Add attribute…* in a task's window makes a field: text,
  a number (with a unit such as £ or km), a date, a choice from a list, yes/no, or a link to a note.
  - If your notes already have a property of that name, it's adopted, so existing values show at once.
  - A field can show as a chip on task rows, has its own section in the menu (tap a value to filter,
    drop a task on a value to set it), can be a board's columns, and can be searched.
- **Waiting on another task.** A task can depend on another. It stays out of the "do now" lists until
  that one is done.
- **Estimates** feed auto-scheduling, time blocking and the insights.
- **Trips** can be planned from a template into a folder of their own.

</details>

### Projects

A project is a note with a goal, a deadline and a list of steps. The Planner keeps each one moving
by showing its **next action**, and stops you taking on too many at once.

<details><summary>More</summary>

- **Next actions.** A project's next action is a step in its note tagged `#next`. Each project shows
  it under its name. **✓ Done** ticks it, writes it in the project's log and asks what's next. On
  a project's page, **⚡ Next** on any step makes it the next action.
- **Stalled projects.** An active project with no next action is flagged 🚩.
- **＋ New project** opens a window for the name, status, area, goal, start date, deadline, what
  *done* looks like, a first step, and a template to start from. **✎ Edit** changes any of them,
  including renaming the project (links follow).
- **A limit on active projects** (3 by default, 0 for none). Making another active asks you to
  **⏸ Park** one first, or leave things as they are.
- **Statuses:** active, waiting on something, parked, someday, done.
- **Task notes join a project** with `project: "[[Project name]]"`: set it from the task's ⋯ menu or
  window, or drag the task onto the project in the menu. A project's page shows its task notes and
  its steps together.
- **Steps on your calendar.** A project note's checkbox lines are its steps. Dated ones show on the
  calendar and in All. Steps planned or due today show on Today under *⚡ From your projects*, and
  any whose date has passed under *Overdue in projects*. Tap one to edit, date or tick it.
- **Ways to see your projects:**
  - **List:** the open work of each active project.
  - **Board:** a card per project, in columns by status, area or one of your project fields. Drag a
    card to change it.
  - **📊 Overview:** how many are active, done this week against last week, how many are on track,
    at risk or stalled, focus time, and a card per project with a progress bar and a 12-week sparkline.
  - **▬ Timeline:** each project as a bar from start to deadline, with its dated steps and tasks on it.
- **On a project's page:**
  - **📈 Progress:** a progress bar, the pace, and a chart of work done each week against the
    deadline, with a forecast and the milestones.
  - **Reorder the steps:** hold a step and drag it up or down. Its line moves in the note, with any
    lines indented under it. Undo puts it back.
  - **🗓 Time-block** opens today's calendar with the project's undated tasks in the *To plan* panel,
    to drag onto the clock. Each active project's undated tasks are there too.
  - **🗒 Activity:** the project's log, newest first. Status changes, deadline changes, finished steps
    and notes of your own are written into it.
- **The outlook** comes from the last four weeks' pace: *On track*, *At risk*, *Past its deadline*,
  *Nothing done in 4 weeks* or *Too early to tell*. Tap it for the reasoning: what was done lately,
  what's left, the finish that pace gives, and how far that is from the deadline.
- **Milestones:** dated checkpoints, added in the project window. They're kept in the note as a list
  under `## Milestones` (`- 2027-01-15 Beta out`), drawn as ◆ on the timeline and the burn-up, and
  don't count as steps.
- **A time budget:** *Time budget* in the project window (`time_budget:`, minutes), set against the
  time logged on it and its tasks in its **⏱ Time** section and the Time report.
- **A review rhythm of its own:** *Review every* N weeks in the project window (`review_every:`).
  When one is due, the weekly Review lists it under *🔁 Project reviews due*; **✓ Reviewed** writes
  `reviewed:` and a line in its log.
- **Fields of your own** for projects (a budget, a client) work like a task's.
- **Finished projects** fold away under **✓ Done**, with how long each ran. *Reopen* brings one back.
- **Templates.** A note in the templates folder with `planner_template: project` and steps like
  `- [ ] Book the van [offset:: -14d]`. *New project from template…* asks for a name and a deadline
  and dates every step from it. Any project can be saved as a template from its ⋯ menu.

</details>

### Goals

Goals are the bigger things your projects work towards. **🎯 Goals** shows each one with the days
left and how far its projects have got.

<details><summary>More</summary>

- A goal is a note tagged `#goal`, with `status`, `area`, `period` and `target_date`, in the goals folder.
- A project works towards one with `goal: "[[Goal]]"`. Its page shows the goal as a chip.
- The Goals view lists each goal being worked on, with a progress bar over its projects and each
  project's status, progress, deadline and next action. Then come active projects that serve no
  goal, then goals parked or finished.
- With Brewin Habits 1.10 or later, habits that serve a goal are listed with it too, and a
  **🧭 Pillars** section lists the habits that serve each of your pillars (the parts of life a habit
  can be set to serve in Brewin Habits).

</details>

### Search

The search box finds tasks by their words and by what they are. Mix the two: `@home due:week bins`.

<details><summary>More</summary>

Type `?` in the search box for the full list. The main ones:

| Search | Finds |
| --- | --- |
| `@home`, `-@work` | with / without a context |
| `!high`, `!normal`, `!low` | by priority |
| `due:today`, `due:week`, `due:overdue`, `due:none`, `due:<2026-12-31` | by deadline (`sched:` works the same for the planned day) |
| `is:recurring`, `is:someday`, `is:blocked`, `is:top`… | by what a task is |
| `has:estimate`, `has:time`, `has:checklist`, `has:project`… | by what a task has |
| `project:ccnp`, `flag:waiting`, `energy:high` | by project, your own status, your own fields |
| `-word`, `"a phrase"` | leave out a word, match a phrase |

A search you can't run is said back to you rather than quietly ignored. Saved filters keep their searches.

</details>

### Insights

The **Time report** shows where your time actually went, and how your plans compared with what
happened. It's in the dashboard's menu as **⏱ Time**, and in a pane of its own.

<details><summary>More</summary>

For a week, a month or a year:

- **Planned vs actual:** tasks, events and projects worked on in the period, planned against
  actual as paired bars; each project against its budget (or its tasks' estimates); events by
  category, booked against logged; the furthest over; and the time logged with nothing planned.
- **Time:** tracked hours against the time blocks you planned. Focus time on tasks and projects
  counts under the focus category.
- **Completion:** what got done by week and weekday, on time or late, by context and by project.
- **Focus:** focus time by day, your streak of days in a row, and what had the most. Split it
  **by project** or **by context** to get a donut chart, ranked bars and stacked columns in matching
  colours. Tap a part to pick it out in all three.

</details>

### Birthdays

Put a date of birth in a person's note and their birthday shows on the calendar every year, with
their age.

<details><summary>More</summary>

- Write `DOB:: 1990-03-18` in the person's note, or `DOB:: 5 November` if you don't know the year.
- The morning summary names today's birthdays, and warns you a set number of days ahead (7 by default).
- A **Birthdays** page lists the year ahead month by month, and everyone still missing a date.
- `Birthday:: hidden` leaves someone out, and so does a `DOD::`.

</details>

### Other calendars

See your work or family calendar beside your own plans. Paste a calendar's private address and its
events show up, read-only.

<details><summary>More</summary>

- Settings → *Other calendars* → ＋ *Add a calendar*, then paste the secret `.ics` address:
  - Google: *Secret address in iCal format*;
  - Outlook: *Publish a calendar* → ICS;
  - iCloud: *Public calendar*. `webcal://` links work too.
- Events appear in the calendar (in the calendar's colour, with a dashed edge), on Today and in the
  day note, in your device's time zone.
- *Counts as busy* (on by default): its events take up time when the Planner works out your free time.
- Tap an event to see it, or copy it into the Planner as your own.
- **Private to each device.** The address is never in the Planner's synced settings, so add it on
  each device you want the calendar on. See [Network use](#network-use).
- Calendars refresh when Obsidian starts, every half hour, and with *Refresh other calendars*.

</details>

### Your own views with Bases

Obsidian's **Bases** can show your tasks as tables and cards you design. The Planner writes its
notes so Bases reads them properly, and follows its own rules when you edit a task in a Base.

<details><summary>More</summary>

- **Create a Base of your tasks** (a command) writes `Tasks.base` with ready-made views: Open, Today,
  By status, Cards, Done this week and Time focused. Change it or copy it.
- Dates are real dates, so a Base can filter on `due < today()`, and an empty date reads as "no date".
- **Edits in a Base follow the Planner's rules.** Set a task to done and it gets today's completion
  date. Tick a repeating task and that occurrence is done and the task moves to its next date. Pick
  one of your own statuses and the matching built-in status comes with it.
- From any task note (in a Base, the file list or a link) the right-click menu opens its task window
  or focus timer.
- The properties are listed under [What's in a task note](#whats-in-a-task-note).

</details>

### Brewin Habits and Brewin Fitness

Brewin Planner works on its own, and does more alongside its sibling plugins.

<details><summary>More</summary>

- **Habit routines on Today.** With Brewin Habits 1.9 or later, your routines (a few habits done in
  order, like a morning routine) appear at the top of Today, the next habit as one big tick.
- **Habit reminders** and **habits on Goals** come with Brewin Habits 1.10 or later.
- **Training on the calendar.** Brewin Fitness's plan shows on the calendar.
- **What's behind.** Overdue tasks, habits behind and missed workouts are shared between the three
  plugins through notes in a shared folder. The Planner's *Needs attention* view and morning summary
  report all three.
- The routines on Today and what's shared are under Settings → *Habits and Fitness*; training on
  the calendar is its own feature switch, *Training*.

</details>

---

## Settings

Settings come as pages.

- **General:** Folders, Tasks (contexts, statuses, fields), Calendar, Dashboard and menu, Habits and Fitness.
- **Features**, each with a switch: Projects, Goals, Birthdays, Focus timer, Reminders, Training,
  Planning the day, Tasks in your notes, Other calendars.

Switching a feature off removes it everywhere (its view, buttons, calendar layer and commands).
Nothing in your notes changes, and switching it back on brings it all back.

---

## Reference

### What's in a task note

A task is a note tagged `task`, with plain frontmatter properties:

| Property | Holds |
| --- | --- |
| `status` | `todo`, `hold`, `someday` or `done` |
| `flag` | one of your own statuses (`status` then holds the built-in one it acts as) |
| `scheduled`, `due`, `endDate` | the day it's planned for, the deadline, the last day of a multi-day task |
| `startTime`, `endTime` | `HH:mm` |
| `priority` | `low`, `normal` or `high` |
| `contexts` | a list: `@home`, `@shopping`… |
| `estimate`, `time_spent` | minutes |
| `created`, `modified`, `completed` | dates |
| `project`, `parent` | a link to the project note / the parent task |
| `depends_on` | links to the tasks it waits on |
| `recurrence` | an RRULE, with `recurrence_anchor`, `recurrence_from`, `complete_instances`, `recurrence_exdates` |
| `remind`, `remind_start` | reminder lead time, remind at the start |
| `top` | the day it was starred as a top three |
| `time_log`, `timer_started` | focus sessions, a running clock (also on events and projects) |
| your own fields | a number, date, yes/no or text |

Finished tasks move to a done folder. A repeating task is one note: a Base shows its next date, and
the Planner's calendar shows the rest.

### Keyboard

| Where | Keys |
| --- | --- |
| Dashboard | `j`/`k` or `↓`/`↑` move · `x` tick · `e` open · `s` schedule · `d` deadline · `p` postpone · `t` top three · `f` focus timer · `Delete` delete · `n` new task · `/` search · `1`–`9` views · `Ctrl/⌘ Z` undo · `?` this list |
| A project's page or tab | as the dashboard, and with no task chosen: `e` edit the project · `f` time its first task · `n` a new task in it |
| Calendar | `t` today · `←`/`→` back and on · `m` `w` `d` month, week (3 days on a phone), day · `n` new event · `Ctrl/⌘ Z` undo · `?` this list |

They work while that view is active, never while you're typing, and Obsidian's own hotkeys keep working.

### Links

`obsidian://brewin-planner?vault=MyVault&…`

| Add | Does |
| --- | --- |
| `add=<text>` | makes a task from the text (`add` alone opens an empty task window) |
| `add=<text>&window` | opens the task window filled in |
| `view=` `today`, `week`, `inbox`, `attention`, `projects`, `review`, `all`, `birthdays`, `calendar`, `time`, `plan`, `shutdown` | opens that view |
| `edit=<task note>` | opens a task's window |
| `focus=<note>` | opens a task's, event's or project's focus timer |

### For other plugins and your notes

`app.plugins.plugins["brewin-tasks"].api` (read-only unless noted):

| Call | Gives |
| --- | --- |
| `day("YYYY-MM-DD")` | what the day holds: events, training, birthdays, project steps, done / missed / open; on today, what's overdue and which projects have stalled |
| `range(from, to)` | done / missed / open over a stretch of days, with its events and birthdays (for review notes) |
| `goals()` | goals with their projects and progress |
| `projects()` | project notes: path, name, status, area, goal |
| `addTask({ title, scheduled, due, body })` | **writes** a plain task note and returns its path (Brewin Inventory uses it for warranty reminders) |

### Accessibility and phones

- Everything clickable can be reached with Tab and pressed with Enter or Space, and buttons that are
  only icons have names for screen readers.
- After every change the keyboard focus comes back to where it was, or to the control that took its place.
- The date picker works from the keyboard: arrows for a day or a week, Page Up/Down for a month.
- Typing in Japanese, Chinese or Korean: Enter picks the word, it doesn't save half a title.
- On touch screens the row buttons are always shown and sized for a finger, and a long press drags.
- Titles that file systems or YAML can't hold as they are, such as `Call: dentist`, are made safe in
  the note's name and properties, and the note's heading keeps the whole title.

### Network use

The Planner goes online for one thing only: the calendars you add under *Other calendars*. Each
address is downloaded when Obsidian starts, every half hour while it's open, and when you refresh.
The address and the last copy stay in this device's local storage, never in the synced settings. With
no calendars added, nothing is fetched. No accounts, no telemetry.

### Vault access

The Planner reads its own folders: tasks, routines, events, projects, goals, trips, templates, and
the people folder for birthdays. Three features look wider, because that's what they're for:

- **Tasks in your other notes** reads every note's metadata to find checkboxes, skipping the folders
  you exclude. With only the day-notes option on it reads just the day-notes folder; with both off,
  nothing.
- **Linking a note** to a task offers every note in the vault to pick from.
- **Adding a field** looks at the properties your notes already use, so it can adopt one.

It writes only to its own notes, and to a note whose checkbox you tick from the Planner. Nothing
leaves your device.

---

## Installing

In Obsidian, open *Settings → Community plugins → Browse* and search for **Brewin Planner**. Until it
is listed there, install it with [BRAT](https://github.com/TfTHacker/obsidian42-brat), or copy
`main.js`, `manifest.json` and `styles.css` from the latest release into
`<vault>/.obsidian/plugins/brewin-tasks/` and enable it.

## Building

```bash
npm install
npm run dev      # rebuild on every change
npm run build    # type-check, then bundle
npm test
```

Dates, repeats, the task model, scheduling, dependencies, estimates, calendar layout and the
natural-language reading of dates are plain modules with unit tests. The views and windows are not
unit-tested.

## Caveats

This is the oldest and largest of the Brewin plugins, and it has a lot of settings: every folder is
one. The defaults keep everything under `Planner/`. No support is promised.

MIT licensed.
