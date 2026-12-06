<p align="center">
  <img src="docs/logo.png" alt="plunger" width="200">
</p>

See where every goal stands across your Claude Code sessions, without reading a single transcript.

You run five sessions at once. One waits on your review, one finished an hour ago, one went off
in a direction you never asked for. Plunger puts a goal tracker in a pane beside each chat, and
the agent keeps it current while it works. You glance at the pane and know what to do next.

**What's new:** each [release](https://github.com/manouk-van-draanen/plunger/releases) has its
notes, and [CHANGELOG.md](CHANGELOG.md) has the whole history.

## What you get

- **Your steps.** The actions only you can take: approve a plan, merge a PR, try the app on your
  phone. A step that ends in a slash command ticks itself when you run that command.
- **Done when.** The goal's end criteria, kept in your own words. The agent marks one done with
  evidence: a passing test, a PR link, or your yes.
- **Tracks.** The agent's steps, grouped the way your plan groups them (phases, epics, numbered
  steps), each row marked to do, doing, waiting on you or done.
- **A progress bar** over the whole goal.

Hover a row for two buttons. ✓ ticks it off yourself. ▶ asks the agent to take the row up with
you, or hands it to the session that owns it.

## One goal, many sessions

A session the agent starts for part of the work joins the same goal and updates the same
tracker. A session started without the goal ID hears which goals are open
nearby, so it joins one instead of starting a duplicate.

Switch the pane to a sidebar section or a folder, and every session there shows the same goals:
open ones first, finished ones folded below. A session in a worktree counts as its repository's.

## Light on tokens

Plunger calls no model of its own. The agent updates the tracker through one small tool that
answers with what changed and one summary line. A compact copy of the tracker (open rows and a
done count per section) travels with each of your messages, and stays small as the goal grows.
Plunger asks the agent to catch up once work has gone untracked, and keeps those prompts out of
your chat.

## Install

You need Claude Code in the Claude desktop app, which draws the pane. In a session, run:

```
/plugin marketplace add manouk-van-draanen/plunger
/plugin install plunger@plunger
/reload-plugins
/plunger on
```

### Stay up to date

Claude Code leaves auto-update off for marketplaces other than its own. Turn it on once:

1. Run `/plugin`.
2. Open the **Marketplaces** tab and select **Plunger**.
3. Turn **auto-update** on.

Claude Code then checks for a new version within ten minutes of your first message in a session.
New sessions start on the new version. A session still running older code says so at the top of
its pane ("Plunger 1.3.0 is installed: run /reload-plugins"). When a release changes how trackers
work, each session with a goal brings its tracker up to date once, by itself.

Without auto-update, run `/plugin marketplace update plunger`, then `/reload-plugins`.

## Commands

| Command | What it does |
| --- | --- |
| `/plunger on` | Switches Plunger on in every session; each pane shows every open goal. |
| `/plunger on session` | On everywhere; each pane shows its own session's goal. |
| `/plunger on folder` | On everywhere; each pane shows the goals of its folder and the folders under it. |
| `/plunger on section` | On everywhere; each pane shows the goals of its sidebar section (or its folder, outside any section). |
| `/plunger off` | Switches Plunger off everywhere and closes every pane. Your goals stay. |
| `/plunger off folder` (or `session`, `section`) | Switches it off there alone, until the next `/plunger on`. |
| `/plunger` | Tells you what the pane shows and the current goal, and syncs the tracker if it fell behind. |

Tell the agent to close the goal once the work is done.

## The pane

- **Title.** The session, folder or section the pane shows, or Everywhere. The tab shows the
  version, for example "Plunger (v1.2.1)".
- **Marks.** Rows use the marks of the app's own task list: a dotted ring for to do and waiting on
  you, a turning arc for doing, a filled disc with a tick for done.
- **Order.** Tracks follow the order of the work, with close-out last. Inside a track, done rows
  come first, then doing, then to do, until the agent places a row itself.
- **Folding.** Your steps and Done when start open. A track opens while work on it runs and folds
  once it finishes. Fold any track by hand; your choice holds until the track's state changes.
- **Icons.** The eye shows or hides completed rows. The icon beside it folds or opens every list.
- **Several goals.** Your steps of every goal come first, then Done when under each goal's title,
  then each goal with its tracks. Your session's goal starts open, the others folded.
- **Stale note.** The pane flags a tracker that went a day, or three turns of work, without an
  update.

## How the tracker stays current

1. The tracker rules sit in the agent's system prompt.
2. The agent's own task list appears as a track. A task-list step that starts with a row ID
   ("T2.3 Write the parser") starts and finishes that row too.
3. The agent passes the goal ID to every session it starts.
4. At the end of a turn that did work without a tracker update, or asked you something with no row
   waiting on you, Plunger asks the agent once to fix that. It skips goals you closed.
5. The agent's task list cannot stay "doing" past the end of a turn.

## Develop

```
node --test core/
node core/build.mjs
claude plugin validate adapters/claude-code
claude plugin test adapters/claude-code
```

`core/` holds the logic: plain JavaScript with no dependencies, and Node tests. `node core/build.mjs`
copies it into the plugin together with the version from `adapters/claude-code/.claude-plugin/plugin.json`;
a test fails when a copy falls out of date. The plugin itself is
`adapters/claude-code/hooks/register.tsx`, a Claude Code hooks module ("mod").

To release a version:

1. Raise the version in `plugin.json`. Users get nothing new while it stays the same.
2. Add its entry at the top of `CHANGELOG.md`; a test fails without one.
3. If the release changes the tracker rules or layout enough that existing trackers should follow,
   set `RESYNC_FROM` in `core/tracker.mjs` to the new version.
4. Run `node core/build.mjs` and the checks, commit, tag `v<version>` and push. Then publish a
   GitHub release with the changelog entry as its notes.

`docs/design.md` records the design and the decisions behind it.

## Licence

MIT
