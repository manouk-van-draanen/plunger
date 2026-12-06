# plunger: design

Status: agreed with the owner on 2026-12-05. Built test-first.

## Problem

The owner runs many agent sessions at once and cannot see at a glance where each goal stands:
what is done, what is running, and what waits on the owner.

## What plunger does

A goal tracker beside the chat, kept current by the agent, in the style of a milestone
tracker, generic for any user and project. That is all: plunger does not change how replies
are written (decided 2026-12-05).

## The tracker

One tracker per **goal**, shared by every session that works on it.

The pane shows the goals under the switch that turned plunger on in the session (decided
2026-12-06): a session switch shows that session's goal alone, under its section or folder name;
a folder, section or all switch shows every open goal of that folder (and folders under it), that
section, or everywhere (the folder and section views also list that place's closed goals last,
folded and titled "(closed)", kept out of the shared lists and the count, so every session there,
child sessions included, sees the same goals whatever its own goal is; a session or goal in
`<repo>/.claude/worktrees/<name>` counts as `<repo>`'s; 2026-12-06), titled with the place's name, laid out top to bottom: Your steps of every
goal in one list; then Done when of every goal in one list, each goal's rows under its title; then each goal with its tracks (this
session's goal first and open, the others folded to their title alone, with no count or label
beside a title). A thin wavy line in the app's orange sits above the first goal and between goals. The top's progress counts the steps of
all of them. Rows do not name the session that set them (tried and removed on the owner's word,
2026-12-06). The agent keeps goal titles short, like a milestone name (two to four words). With a single goal in view there is no goal title or grouping: it is drawn as a session's own goal, under the place's name, with one wave between Done when and the tracks, as in a session's own view (2026-12-06). A goal belongs to a section through the section its session was
in when the goal was made.

| Part | Content |
| --- | --- |
| Tab | The pane's tab reads "Plunger (v<version>)", the version in the plugin's `plugin.json` (copied in by `node core/build.mjs`; a test fails while the two differ); the app draws the tab, so it holds text only |
| Top | The name of what the pane shows: the session's title (`/plunger on session`), the folder (`on folder`), the sidebar section (`on section`) or Everywhere (`on`); otherwise the goal's sidebar section, or its folder when it is in none; with a count over a thin progress bar that fills in the app's orange, and a little space under it; beside it two small icons, each with a tooltip card drawn by plunger: an eye that shows or hides completed rows (hidden at first; "Show / hide completed") and one that expands or collapses every list ("Collapse / expand all"); and a note when the tracker has not been updated for a day |
| Your steps | Actions only the owner can take; the owner marks one done with the ✓ that shows under the pointer, or a step naming a slash command ticks itself when the owner runs exactly that command |
| Done when | End criteria. Each carries the owner's words it came from (checked against their messages in the session's whole transcript, reminders and tool output left out; a quote not found keeps its row as a proposal, and never stops the goal being made), or is kept as the agent's proposal (recorded for the agent, not drawn). Done needs evidence |
| Tracks | Groups of the agent's steps; each title carries the mark its rows add up to (filled with a tick once all are done, turning once the track has started, that is while any row is doing or some are done, dotted while none is). When the work follows an existing plan (a milestone, epic, issue list, task list or numbered steps), its levels as the plan names them: its groups (phases, epics, sections) as tracks and its items (tasks, issues, stories) as rows, an item getting a track of its own only when the plan lists steps inside it; the plan's goals become Done when; otherwise the agent groups them (for example Plan, Build, Close-out). Tracks read in the order the work happens, close-out last: the agent places a new track (`add_track` with `before`), moves one (`move_track`) or removes one (`remove_track`), and a sync fixes the order (2026-12-06). Inside a track, rows list done first, then doing, then to do (waiting on you with it), until the agent places a row (`move_row`); from then on that track keeps the agent's order |
| Rows | Every line (goal title, list title, row) keeps the same column free at its right edge for a count or the ✓, so long text ends in "…" at one place. Plain list rows as the app draws its own: one mark drawn as the app's own task list draws them (only the app's three kinds, all in its grey: a dotted ring not started, waiting on you included; a turning arc doing; a filled disc with the tick cut out done; the terminal keeps a coloured dot or ✓), all at the same inset, the text, lit under the pointer; every row looks the same (evidence and sources are kept for the agent, not drawn); under the pointer a row offers a ✓ that toggles it by hand: an open row to done ("Mark complete"), a done row back to to do ("Mark as to do", which drops its evidence), and a ▶ ("Work on this with the agent") that sends this session's agent a prompt to take the row up with the owner; a row set by another session is handed to that session with SendMessage, since it holds the context. The prompt waits until the agent is idle; plunger calls no model (2026-12-06). Your steps comes first and Done when right under it, both open at first; a track below them starts open while it is in progress (a row doing, or some rows done and others not), and folded when every row is done or none has started. It follows its state by itself: it opens when work starts and folds when it completes or goes back to not started. A fold the owner sets by hand holds while the track stays in that state, and gives way at the next change (2026-12-06). An open list with no open rows shows its done rows |

A goal is closed or reopened by the agent on the owner's word (no button in the pane; removed 2026-12-05 with the per-session entries).

Statuses: `to do`, `doing`, `waiting on you`, `done`. The Now line and notes are kept for the agent
but not drawn.

There is no overview of all goals: the All goals pane and `/plunger-goals` were removed on the
owner's word (2026-12-06).

## Keeping it current (all five layers)

1. **Always in view.** Short tracker rules sit in the agent's system prompt; a compact copy of the
   current tracker is added to each of the owner's messages (so the prompt cache is not broken):
   the goal line with its count, the Now line, and each section with its done count and its open
   rows only ("T1 Build: 3 of 3 done"), so it does not grow as the goal matures. A closed goal is
   one line. The whole tracker is the tool's `show` op (2026-12-06: it used to list every row).
2. **Little to do.** One tool, `tracker`, with small patch operations (set Now, add or move a row
   by ID, add a note). Filled in automatically: the agent's task list mirrored as a track, "last
   updated". A task-list step that starts with a track row's ID ("T2.3 Write the parser") starts
   and finishes that row with it, so the agent needs no tracker call for it; the end of a turn
   leaves a linked row as it was (2026-12-06). A rule tells the agent to put the goal ID in the brief of every session it starts
   (plunger does not rewrite that call, so auto mode can review it as sent).
3. **Checked at turn end.** A Stop check (skipped once the owner has closed the goal, both its
   parts: a closed goal is not to be edited, and each block costs a model call; 2026-12-06) blocks once (never twice in a row) when the turn did work
   (edits, commands, pull requests) but did not touch the tracker; when the reply asks the owner
   something but no row is `waiting on you`; or when there is no goal after the first real task. A
   session with no goal is told the open goals of its sidebar section (or, outside any section, its
   folder) by ID, and asked to join the one its work is part of before making a new one, so a
   session started without the goal ID in its brief does not split the goal in two (2026-12-06).
4. **Visible when stale.** The footer shows "updated N turns ago"; amber after 3 turns with work
   and no update.
5. **Tested.** The logic is plain functions with Node tests on sample turns; the mod has engine
   tests (`claude plugin test`).

## Technical shape

- One Claude Code plugin with a hooks module (a "mod"), in `adapters/claude-code/`, installed
  from a local marketplace at the repository root.
- Shared, dependency-free logic in `core/` (tracker operations, the turn-end check, the prompt
  summary), copied into the plugin by `core/build.mjs`, tested with `node --test`.
- Data in the plugin's store, which all sessions share; panes refresh on a timer.
- Off by default. `/plunger on [folder|session|section]` switches it on everywhere; the word picks
  what every pane shows: its own session's goal, its folder's goals, or its sidebar section's goals
  (a session in no section shows its folder's); with no word, every open goal. Running it again with
  another word changes the view everywhere (2026-12-06: before, the word limited where plunger was
  on; `all` is still accepted). `/plunger off` switches it off everywhere;
  `/plunger off folder|session|section` switches it off only there, until the next `/plunger on`.
  Switched off, the pane closes, as it opened when switched on: at once in the session that ran the
  command, and within the five-second check in every other session it was open in (2026-12-06).
  Switches saved by an earlier version, with no view chosen, show what their switch covered.
- Sync only when behind: when plunger opens in a session, or on `/plunger on` and `/plunger`, it
  checks the session's tool calls since its last tracker call. Only when work happened since then
  (edits, commands, sessions started) or the goal is stale does it send the session one prompt
  asking its agent to bring the tracker up to date, and to rebuild its layout where it does not
  follow the tracker rules, keeping every row status. A reload or a toggle alone asks nothing, so
  no turn is spent re-reading the conversation to find nothing to do (2026-12-06: before, every
  `/plunger` and every first open asked; a cost comparison found these turns were most of
  plunger's token cost). The session's own agent answers it, one turn; plunger itself never calls
  a model. A session with no goal hears the open goals nearby, as the turn-end check does. What plunger
  asks the agent (the sync and ▶) never shows in the chat (2026-12-06, the owner: never, in any
  situation): the prompt is a short label ("plunger: sync the tracker", "plunger: work on T2.3"),
  its instructions ride along as UserPromptSubmit context, which the app never draws, and every row
  from plunger is drawn as nothing on every surface and in every view, ctrl+o included (a stored
  row with no origin is known by its label). Where the context does not arrive, the tracker rules
  say what the labels mean. The agent's one-line reply is shown.
- Short tool results: a tracker call answers with the IDs it created, any errors, the lines it
  changed (title, Now line, new tracks, rows touched or removed) and one line with the goal's count
  and how many rows wait on the owner, plus the close and stale hints. `create_goal`, `join_goal`
  and `show` answer with the whole tracker. The whole tracker already rides along with each prompt,
  so echoing it on every call only cost tokens (2026-12-06).
- Updates (2026-12-06): every session records the newest plunger any session ran
  (`version:latest` in the store); a session running older code shows a note at the top of its
  pane, "plunger <version> is installed: run /reload-plugins". Each session also records the
  version it last ran (`ran:<session>`); after an update past `RESYNC_FROM` (core/tracker.mjs,
  raised in a release whose rules or layout change enough), a session with an open goal syncs
  once, even with no new work. Sessions from before versions were kept count as 1.1.0. Claude Code
  itself updates a marketplace's plugins only where its user turned auto-update on; the README
  says how.
- The tracker rules are injected by the mod, not through an output style, so no settings file has
  to change and reply style is left alone.

## Out of scope for this version

- Rules about reply style or progress narration.
- Other tools (Codex, Cursor, Copilot, Gemini CLI).
- A shareable web or phone view of the tracker.

The pane scrolls as a whole. Pinned rows were tried (2026-12-05) and dropped: the app sends a pane no scroll events while its content fits, and scrolls taller content itself.
