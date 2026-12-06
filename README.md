# plunger

A goal tracker beside the chat, kept current by the agent.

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

- **Title**: the name of what plunger was switched on for: the session's title, the folder, or the
  sidebar section. The tab shows the version, for example "Plunger (v1.0.0)".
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

Switched on for a folder, a section or everywhere, the pane shows every open goal there (a folder's
goals include those of folders under it). With one goal, it looks the same as a session's own goal.
With several: Your steps of every goal come first, then Done when grouped under each goal's title,
then each goal with its tracks (this session's goal open, the others folded to their title),
separated by a wavy orange line.

## How it stays current

1. The tracker rules sit in the agent's system prompt, and the tracker as it stands rides along
   with each of your messages.
2. Updates are small operations on row IDs. The agent's own task list is mirrored as a track, and a
   task-list step that starts with a row ID ("T2.3 Write the parser") starts and finishes that row.
3. A rule tells the agent to pass the goal ID to sessions it starts.
4. At the end of a turn, plunger asks the agent once to update the tracker when the turn did work
   (edits, commands, new sessions) without an update, or asked you something with no row
   "waiting on you". It never asks twice in a row.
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
path to `/plugin marketplace add`. To update later, run `/plugin marketplace update plunger`.

## Use

- `/plunger on [folder|session|section|all]`: switch plunger on for the current folder (the
  default), this session, its sidebar section, or everywhere. plunger is off until you do. The pane
  opens and the agent is asked once to sync the tracker with what the session already did (one
  agent turn; that prompt is not shown in your chat). A session with no goal yet syncs once by
  itself the first time plunger opens in it.
  The last `/plunger on …` you ran in a session sets what its pane shows, as long as that switch
  still covers the session: for a session, that session's goal; for a folder, a section or all,
  every open goal there.
- `/plunger off`: switch plunger off everywhere (every switch cleared; goals are kept). The pane
  closes at once here, and within a few seconds in every other session it was open in.
- `/plunger off folder|session|section`: switch it off only there, even while it is on for all. The
  most specific switch wins: session, then section, then folder, then all.
- `/plunger`: say whether plunger is on here, through which switch, and the current goal, and sync
  the tracker.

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
that the pane's tab shows; a test fails when a copy is out of date. To release a new version, change
it in `plugin.json` and run `node core/build.mjs`. The plugin itself is
`adapters/claude-code/hooks/register.tsx`, a Claude Code hooks module ("mod").

See `docs/design.md` for the design and the decisions behind it.

## Licence

MIT
