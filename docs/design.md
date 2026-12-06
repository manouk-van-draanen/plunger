# Plunger: design

This text matches v1.2.0 (2026-12-06). Every part was built test-first. "You" below is the person
using Plunger; "the agent" is the coding agent working for you.

## Problem

You run many agent sessions at once and cannot see where each goal stands: what is done, what
runs, and what waits on you.

## What Plunger does

Plunger puts a goal tracker beside the chat, in the style of a milestone tracker, and the agent
keeps it current. It works for anyone and any project. Plunger leaves the agent's replies alone
(decided 2026-12-05).

## The tracker

Each **goal** has one tracker, and every session working on that goal shares it.

### Views

`/plunger on` picks what every pane shows (decided 2026-12-06):

- **session**: the session's own goal, titled with the session's name.
- **folder**: every open goal of the session's folder and the folders under it, titled with the
  folder's name. Plunger counts a session or goal in `<repo>/.claude/worktrees/<name>` as
  `<repo>`'s.
- **section**: every open goal of the session's sidebar section, titled with the section's name. A
  session outside any section shows its folder's goals. A goal belongs to the section its session
  sat in when the agent created it.
- **everywhere** (no word): every open goal, titled Everywhere.

The folder and section views also list the place's closed goals last, folded and titled
"(closed)". Their rows stay out of the shared lists and the count. Every session there, child
sessions included, sees the same goals whatever its own goal is (2026-12-06).

### Layout with several goals

The pane reads top to bottom:

1. Your steps of every goal, in one list.
2. Done when of every goal, in one list, each goal's rows under its title.
3. Each goal with its tracks. The session's own goal comes first and open; the others fold to their
   title, with no count or label beside it.

A thin wavy line in the app's orange sits above the first goal and between goals. The progress at
the top counts the rows of every open goal in view. With one goal in view, Plunger draws it as a
session's own goal under the view's name, with one wave between Done when and the tracks.

Rows do not name the session that set them; Plunger tried that and removed it (2026-12-06). The
agent keeps goal titles to two to four words, like a milestone name.

### Parts of the pane

- **Tab.** "Plunger (v<version>)", with the version from the plugin's `plugin.json`.
  `node core/build.mjs` copies it in, and a test fails while the two differ. The app draws the tab,
  so it holds text alone.
- **Top.** The view's name: the session's title, the folder, the sidebar section, or Everywhere.
  Under it, a count over a thin progress bar in the app's orange. Beside it, two icons with tooltip
  cards Plunger draws: an eye that shows or hides completed rows ("Show / hide completed", hidden at
  first) and one that folds or opens every list ("Collapse / expand all"). The top also carries two
  notes. "No tracker update for a day" marks a stale goal: open rows and no update for a day, or 3
  turns of work without one. "Plunger <version> is installed: run /reload-plugins" sits above
  everything while another session runs a newer Plunger.
- **Your steps.** Actions only you can take. You tick one with the ✓ under the pointer. A step that
  names a slash command ticks itself when you run that exact command.
- **Done when.** End criteria. Each row keeps your words it came from. Plunger checks the quote
  against your messages in the session's whole transcript, leaving out reminders and tool output.
  A row whose quote Plunger cannot find stays a proposal; that never blocks the goal. The agent
  marks a row done only with evidence. Sources and evidence stay with the agent and never show.
- **Tracks.** Groups of the agent's steps. A track's title carries the mark its rows add up to: a
  disc with a tick once all are done, a turning arc once work started (a row doing, or some done),
  a dotted ring before that. When the work follows a plan (a milestone, epic, issue list, task list
  or numbered steps), the tracks mirror its levels and names: its groups (phases, epics, sections)
  become tracks and its items (tasks, issues, stories) become rows. An item gets a track of its own
  when the plan lists steps inside it. The plan's goals become Done when. Without a plan, the agent
  picks the groups, for example Plan, Build, Close-out.
- **Track order.** Tracks follow the order of the work, close-out last. The agent places a new track
  (`add_track` with `before`), moves one (`move_track`) or removes one (`remove_track`), and a sync
  fixes the order (2026-12-06). Inside a track, rows list done first, then doing, then to do (with
  waiting on you). Once the agent places a row (`move_row`), that track keeps the agent's order.
- **Rows.** Plunger draws rows as the app draws its own task list: one mark, the text, and a
  highlight under the pointer. It uses the app's three marks in its grey: a dotted ring for not
  started (waiting on you included), a turning arc for doing, a filled disc with the tick cut out
  for done. The terminal keeps a coloured dot or ✓. Every line (goal title, list title, row) keeps
  the same column free at its right edge for a count or the ✓, so long text ends in "…" at one
  place.
- **Row buttons.** Under the pointer a row offers a ✓ that toggles it: an open row to done ("Mark
  complete"), a done row back to to do ("Mark as to do", which drops its evidence). It also offers
  ▶ ("Work on this with the agent"), which asks this session's agent to take the row up with you.
  For a row another session set, the agent hands it to that session with SendMessage, since that
  session holds the context. The prompt waits until the agent is idle (2026-12-06).
- **Folding.** Your steps and Done when come first and start open. A track starts open while work
  on it runs (a row doing, or some rows done and others not) and folded when every row is done or
  none has started. It follows its state: it opens when work starts and folds when the work
  completes or returns to not started. A fold you set by hand holds until the track's state changes
  (2026-12-06). An open list with no open rows shows its done rows.

The agent closes or reopens a goal on your word. The pane has no button for it; Plunger
removed it on 2026-12-05 together with the per-session entries.

Statuses: `to do`, `doing`, `waiting on you`, `done`. The agent keeps a Now line and notes for
itself; the pane does not draw them.

Plunger has no overview of all goals: Plunger removed the All goals pane and `/plunger-goals` on
2026-12-06.

## Keeping the tracker current

1. **Always in view.** The tracker rules sit in the agent's system prompt. A compact copy of the
   tracker travels with each of your messages, outside the system prompt so the prompt cache holds:
   the goal line with its count, the Now line, and each section with its done count and open rows
   ("T1 Build: 3 of 3 done"). It stays small as the goal grows, and a closed goal takes one line.
   The tool's `show` op returns the whole tracker (2026-12-06; the copy used to list every row).
2. **Little to do.** One tool, `tracker`, takes small operations on row IDs (set Now, add or move a
   row, add a note). Plunger fills in the rest: it mirrors the agent's task list as a track and
   stamps "last updated". A task-list step that starts with a row ID ("T2.3 Write the parser")
   starts and finishes that row, so the agent needs no tracker call for it; the end of a turn
   leaves a linked row as it stands (2026-12-06). A rule tells the agent to put the goal ID in the
   brief of each session it starts. Plunger leaves that call as the agent wrote it, so auto mode
   reviews what the agent sent.
3. **Checked at turn end.** A Stop check asks the agent once, and never twice in a row, to fix the
   tracker when the turn did work (edits, commands, pull requests) without touching it, when the
   reply asks you something and no row waits on you, or when the session has no goal after its first
   real task. It skips goals you closed: the agent should not edit them, and each block costs a
   model call (2026-12-06). A session with no goal hears the open goals of its sidebar section (or,
   outside any section, its folder) by ID, and joins the one its work belongs to before creating a
   new one. A session started without the goal ID in its brief therefore joins the existing goal
   instead of splitting it (2026-12-06).
4. **Visible when stale.** The pane's top shows "No tracker update for a day" in the app's orange
   when a goal with open rows went a day without an update, or after 3 turns of work without one.
   The next open or `/plunger` then asks for a sync.
5. **Tested.** The logic lives in plain functions with Node tests on sample turns; the mod has
   engine tests (`claude plugin test`).

## Technical shape

- **Plugin.** One Claude Code plugin with a hooks module (a "mod") in `adapters/claude-code/`. The
  repository root holds its marketplace (`.claude-plugin/marketplace.json`): you add it with
  `/plugin marketplace add manouk-van-draanen/plunger` and install `plunger@plunger`. A marketplace
  added from a local folder loads the plugin as the folder stands at each session start, which
  suits development.
- **Core.** `core/` holds the shared logic with no dependencies: tracker operations, the turn-end
  check, the prompt summary. `core/build.mjs` copies it into the plugin, and `node --test` tests it.
- **Data.** The plugin's store holds every goal, and all sessions share it. Panes refresh on a
  timer.
- **Switches.** Plunger starts off. `/plunger on [folder|session|section]` switches it on in every
  session, and the word picks the view (see Views). Running it again with another word changes the
  view everywhere (2026-12-06; the word used to limit where Plunger was on, and `all` still works).
  `/plunger off` switches it off everywhere; `/plunger off folder|session|section` switches it off
  there alone, until the next `/plunger on`. Switching off closes the pane at once in the session
  that ran the command, and within the five-second check in every other session (2026-12-06).
  Switches an earlier version saved, with no view chosen, show what their switch covered.
- **Sync when behind.** When Plunger opens in a session, and on `/plunger on` and `/plunger`, it
  checks the session's tool calls since its last tracker call. After untracked work (edits,
  commands, sessions started) or on a stale goal, it sends one prompt: bring the tracker up to date,
  and rebuild its layout where it breaks the tracker rules, keeping every row status. A reload or a
  toggle asks nothing (2026-12-06; every `/plunger` and first open used to ask, and a cost comparison
  showed those turns made up most of Plunger's token cost). The session's own agent answers in one
  turn; Plunger calls no model. A session with no goal hears the open goals nearby, as at turn end.
- **Hidden prompts.** You never see what Plunger asks the agent, on any surface or in any view
  (2026-12-06). The prompt is a short label ("Plunger: sync the tracker",
  "Plunger: work on T2.3"). Its instructions travel as UserPromptSubmit context, which the app does
  not draw. Plunger draws its own rows as nothing everywhere, ctrl+o included, and recognises a
  stored row with no origin by its label. If the context fails to arrive, the tracker rules explain
  the labels. You do see the agent's one-line reply.
- **Short tool results.** A tracker call answers with the IDs it created, any errors, the lines it
  changed (title, Now line, new tracks, rows touched or removed), and one line with the goal's count
  and the rows waiting on you, plus the close and stale hints. `create_goal`, `join_goal` and `show`
  answer with the whole tracker. Each prompt already carries the tracker, so echoing it on every call
  cost tokens for nothing (2026-12-06).
- **Updates.** Each session records the newest Plunger any session ran (`version:latest` in the
  store). A session running older code shows "Plunger <version> is installed: run /reload-plugins"
  at the top of its pane. Each session also records the version it last ran (`ran:<session>`).
  After an update past `RESYNC_FROM` in `core/tracker.mjs`, which a release raises when its rules or
  layout change enough, a session with an open goal syncs once, even without new work. Plunger
  counts sessions from before it kept versions as 1.1.0. Claude Code updates a marketplace's plugins
  only where you turned on auto-update; the README says how (2026-12-06).
- **Releases.** Claude Code sees a new version only when `version` in `plugin.json` changes, so each
  release raises it. Each version gets an entry at the top of `CHANGELOG.md` (a core test fails
  without one) and a GitHub release with that entry as its notes (decided 2026-12-06). The README
  speaks to people deciding whether to install Plunger; this design speaks to people changing it.
- **Rules in the mod.** The mod injects the tracker rules itself, without an output style, so you
  change no settings file and the agent's reply style stays yours.

## Out of scope for this version

- Rules about reply style or progress narration.
- Other tools (Codex, Cursor, Copilot, Gemini CLI).
- A web or phone view of the tracker to share.

The pane scrolls as a whole. We tried pinned rows on 2026-12-05 and dropped them: the app sends a
pane no scroll events while its content fits, and scrolls taller content itself.
