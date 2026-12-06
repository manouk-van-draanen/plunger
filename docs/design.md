# plunger: design

Status: agreed with the owner on 2026-12-05. Built test-first.

## Problem

The owner runs many agent sessions at once and cannot see at a glance where each goal stands:
what is done, what is running, and what waits on the owner.

## What plunger does

A goal tracker beside the chat, kept current by the agent, in the style of the owner's milestone
trackers but generic for any user and project. That is all: plunger does not change how replies
are written (decided 2026-12-05).

## The tracker

One tracker per **goal**, shared by every session that works on it.

The pane shows the goals under the switch that turned plunger on in the session (decided
2026-12-06): a session switch shows that session's goal alone, under its section or folder name;
a folder, section or all switch shows every open goal of that folder (and folders under it), that
section, or everywhere, titled with the place's name, laid out top to bottom: Your steps of every
goal in one list; then Done when of every goal in one list, each goal's rows under its title; then each goal with its tracks (this
session's goal first and open, the others folded to their title alone, with no count or label
beside a title). A thin wavy line in the app's orange sits above the first goal and between goals. The top's progress counts the steps of
all of them. Rows do not name the session that set them (tried and removed on the owner's word,
2026-12-06). The agent keeps goal titles short, like a milestone name (two to four words). With a single goal in view there is no goal title or grouping: it is drawn as a session's own goal, under the place's name, with one wave between Done when and the tracks, as in a session's own view (2026-12-06). A goal belongs to a section through the section its session was
in when the goal was made.

| Part | Content |
| --- | --- |
| Tab | The pane's tab reads "Plunger (v<version>)", the version in the plugin's `plugin.json` (copied in by `node core/build.mjs`; a test fails while the two differ); the app draws the tab, so it holds text only |
| Top | The name of what plunger was switched on for: the session's title (`/plunger on session`), the folder (`on folder`) or the sidebar section (`on section`); otherwise the goal's sidebar section, or its folder when it is in none; with a count over a thin progress bar that fills in the app's orange, and a little space under it; beside it two small icons, each with a tooltip card drawn by plunger: an eye that shows or hides completed rows (hidden at first; "Show / hide completed") and one that expands or collapses every list ("Collapse / expand all"); and a note when the tracker has not been updated for a day |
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
   current tracker is added to each of the owner's messages (so the prompt cache is not broken).
2. **Little to do.** One tool, `tracker`, with small patch operations (set Now, add or move a row
   by ID, add a note). Filled in automatically: the agent's task list mirrored as a track, "last
   updated". A task-list step that starts with a track row's ID ("T2.3 Write the parser") starts
   and finishes that row with it, so the agent needs no tracker call for it; the end of a turn
   leaves a linked row as it was (2026-12-06). A rule tells the agent to put the goal ID in the brief of every session it starts
   (plunger does not rewrite that call, so auto mode can review it as sent).
3. **Checked at turn end.** A Stop check blocks once (never twice in a row) when the turn did work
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
- Off by default. `/plunger on` switches it on for a folder (the default), a session, a sidebar
  section or all. `/plunger off` switches it off everywhere; `/plunger off folder|session|section`
  switches it off only there, even under all. The most specific switch decides (session, section,
  folder, all); where none covers a session, plunger does nothing. Switched off, the pane closes,
  as it opened when switched on: at once in the session that ran the command, and within the
  five-second check in every other session it was open in (2026-12-06).
  What a session's pane shows follows the last `/plunger on` run in that session, while that switch
  still covers it; otherwise the same order decides (2026-12-06).
- Sync on open: `/plunger on` (or `/plunger` where it is on) sends the session one prompt
  asking its agent to bring the tracker up to date from what the session already did, and to
  rebuild its layout where it does not follow the tracker rules (for example an existing plan not
  yet mirrored as tracks), keeping every row status. The session's
  own agent answers it, one turn; plunger itself still never calls a model. A session with no goal
  also syncs once, the first time plunger opens in it (each session is asked at most once this way);
  its sync prompt names the open goals nearby, as the turn-end check does. The sync prompt's row
  is not drawn in the chat (the agent still reads it; the full transcript view, ctrl+o, shows it);
  the agent's one-line reply is (2026-12-06).
- The tracker rules are injected by the mod, not through an output style, so no settings file has
  to change and reply style is left alone.

## Out of scope for this version

- Rules about reply style or progress narration.
- Other tools (Codex, Cursor, Copilot, Gemini CLI).
- A shareable web or phone view of the tracker.

The pane scrolls as a whole. Pinned rows were tried (2026-12-05) and dropped: the app sends a pane no scroll events while its content fits, and scrolls taller content itself.
