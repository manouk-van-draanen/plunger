# plunger

A goal tracker beside the chat, kept current by the agent.

**What's new:** see the [releases](https://github.com/manouk-van-draanen/plunger/releases) for each
version's notes, or [CHANGELOG.md](CHANGELOG.md) for the whole history.

When you run many coding-agent sessions, it is hard to see where each goal stands. plunger gives
every goal a tracker in a pane next to the chat:

- **Your steps**: the actions only you can take.
- **Done when**: the end criteria.
- **Tracks**: the agent's steps, grouped, each row with a status: to do, doing, waiting on you, done.
- A progress bar with a count over all rows. The agent also keeps a short **Now** line (what is
  happening, what waits on you); it rides along with your messages and is not drawn.

The agent fills all of this in from the conversation and keeps it current with a small tool.
plunger never calls a model of its own, and it does not change how the agent writes its replies.

Supports **Claude Code** in the Claude desktop app (the panes are a desktop feature).

## The pane

- **Title**: the name of what the pane shows: the session's title, the folder, the sidebar
  section, or Everywhere. The tab shows the version, for example "Plunger (v1.2.0)".
- **Marks**: each row carries the same marks the app's own task list uses: a dotted ring (to do or
  waiting on you), a turning arc (doing), a filled disc with a tick (done).
- **Tracks** read in the order the work happens, close-out last. When the work follows a plan (a
  milestone, epic, issue list or numbered steps), the tracks mirror its levels as the plan names
  them. Inside a track, rows list done first, then doing, then to do, unless the agent placed them
  in an order of its own.
- **Folding**: Your steps and Done when start open. A track opens by itself while it is in progress
  (a row doing, or some rows done) and folds when it is done or not started. You can still fold or
  open any track by hand; that holds until the track's state changes.
- **Completed rows** are hidden at first; the eye icon at the top shows or hides them. The icon
  beside it collapses or expands every list.
- **Under the pointer**, a row offers:
  - **✓**: marks an open row done, or a done row back to to do. This is your own administration:
    the agent is not told.
  - **▶ Work on this**: sends the agent a prompt to take this row up with you. When another
    session set the row, the agent hands it to that session, since it holds the context.
- A note shows when the tracker has not been updated for a day, or for 3 turns of work.

### Several goals

A goal can be shared by several sessions: a session the agent starts for part of the work joins the
same goal, and a session with no goal is told the open goals of its section (or folder), so it joins
the right one even when its brief left out the goal ID.

With the folder or section view, every session there shows the same goals: every open goal of that
folder (and folders under it) or section, then its closed goals, folded and titled "(closed)". A
session in a worktree counts as its repository's. Everywhere shows every open goal. With one goal,
it looks the same as a session's own goal.
With several: Your steps of every goal come first, then Done when grouped under each goal's title,
then each goal with its tracks (this session's goal open, the others folded to their title),
separated by a wavy orange line.

## How it stays current

1. The tracker rules sit in the agent's system prompt, and a compact copy of the tracker rides
   along with each of your messages: open rows and a done count per section, so it stays small as
   the goal fills up. A closed goal is one line.
2. Updates are small operations on row IDs, and each answers with only what it changed plus one
   summary line (the whole tracker on `create_goal`, `join_goal` or `show`). The agent's own task
   list is mirrored as a track, and a task-list step that starts with a row ID ("T2.3 Write the
   parser") starts and finishes that row.
3. A rule tells the agent to pass the goal ID to sessions it starts.
4. At the end of a turn, plunger asks the agent once to update the tracker when the turn did work
   (edits, commands, new sessions) without an update, or asked you something with no row
   "waiting on you". It never asks twice in a row, and never for a goal you have closed.
5. The agent's own task list never stays "doing" past the end of a turn.
6. A step you finish with a slash command (say `/plugin uninstall x`) ticks itself when you run
   that exact command.
7. Each Done-when row keeps the words of yours it came from, and is only marked done with evidence
   (a test that passed, a PR link, your yes). Both are kept for the agent and not drawn.

## Install

In a Claude Code session in the desktop app, add this repository as a plugin marketplace and
install plunger from it:

```
/plugin marketplace add manouk-van-draanen/plunger
/plugin install plunger@plunger
/reload-plugins
```

Then switch it on with `/plunger on`. To install from a local copy instead, give the folder's
path to `/plugin marketplace add` (a local copy loads as it stands at every session start).

### Updates

Turn on auto-update once, so new versions arrive by themselves (Claude Code leaves it off for
marketplaces other than its own, and a marketplace cannot turn it on for you):

1. Run `/plugin`.
2. Open the **Marketplaces** tab and select **plunger**.
3. Turn **auto-update** on.

Claude Code then checks within ten minutes of your first message in a session. New sessions run
the new version; an open one shows "Plugin updated: plunger · Run /reload-plugins to apply", and
plunger's pane says so too ("plunger 1.3.0 is installed: run /reload-plugins") in any session still
running older code. Without auto-update, run `/plugin marketplace update plunger`, then
`/reload-plugins`. When a release changes how trackers are kept, each session with a goal brings
its tracker up to date once after the update, by itself.

The [releases](https://github.com/manouk-van-draanen/plunger/releases) and
[CHANGELOG.md](CHANGELOG.md) list what changed in each version.

## Use

- `/plunger on`: switch plunger on everywhere; every pane shows every open goal.
- `/plunger on folder|session|section`: also switch plunger on everywhere, but every pane shows only
  its own session's goals of that kind: the goals of its folder (and folders under it; a worktree
  counts as its repository), its own session's goal, or the goals of its sidebar section (a session
  in no section shows its folder's). Child sessions see the same goals as the session that started
  them, closed goals included.
  Running it again with another word switches every pane to that view.
  Either way the pane opens. When the session did work since its last tracker update, the agent is
  asked once to sync the tracker (one agent turn). When the
  tracker is already up to date, nothing is asked, so no tokens are spent.
- `/plunger off`: switch plunger off everywhere (every switch cleared; goals are kept). The pane
  closes at once here, and within a few seconds in every other session it was open in.
- `/plunger off folder|session|section`: switch it off only there, while it stays on elsewhere. The
  next `/plunger on` switches it on everywhere again.
- What plunger asks the agent (the sync, ▶ Work on this) never shows in your chat, on any surface
  or in any view: the prompt is a short label such as "plunger: sync the tracker", its row is drawn
  as nothing, and the instructions ride along as context the app never draws.
- `/plunger`: say whether plunger is on here, what the pane shows, and the current goal, and sync
  the tracker if it is behind.

When everything is done, tell the agent to close the goal.

## Develop

```
node --test core/
node core/build.mjs
claude plugin validate adapters/claude-code
claude plugin test adapters/claude-code
```

All logic is in `core/` (plain, dependency-free JavaScript with Node tests). `node core/build.mjs`
copies it into the plugin, together with the version from `adapters/claude-code/.claude-plugin/plugin.json`
that the pane's tab shows; a test fails when a copy is out of date. To release a new version:

1. Raise the version in `plugin.json` (users get nothing new while it stays the same).
2. Add its entry at the top of `CHANGELOG.md` (a test fails without one).
3. If the release changes the tracker rules or layout enough that existing trackers should follow,
   set `RESYNC_FROM` in `core/tracker.mjs` to the new version: every session with a goal then
   syncs once after updating.
4. Run `node core/build.mjs`, the checks above, commit, tag `v<version>` and push, then publish
   a GitHub release with the changelog entry as its notes. The plugin itself is
`adapters/claude-code/hooks/register.tsx`, a Claude Code hooks module ("mod").

See `docs/design.md` for the design and the decisions behind it.

## Licence

MIT
