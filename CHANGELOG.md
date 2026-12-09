# Changelog

What changed in each version of Plunger. With auto-update on (see the README), new versions
arrive by themselves; otherwise run `/plugin marketplace update plunger`, then `/reload-plugins`.
The pane's tab shows the version you have, for example "Plunger (v1.3.0)".

## 1.3.0 (2026-12-09)

### Changed

- Closed goals are hidden in the pane, in every view. A session whose own goal is closed shows
  "No goal yet".

## 1.2.1 (2026-12-06)

### Changed

- Plunger writes its name with a capital P in its messages, and calls you "the user" in what it tells
  the agent.
- The README and the design describe Plunger for new users.

## 1.2.0 (2026-12-06)

### Added

- A session still running an older Plunger than another session shows a note at the top of its
  pane: "Plunger <version> is installed: run /reload-plugins".
- When a release changes how trackers are kept, each session with a goal brings its tracker up to
  date once after updating, by itself.
- The README says how to turn on auto-update, so new versions arrive by themselves.

## 1.1.0 (2026-12-06)

### Changed

- `/plunger on` switches Plunger on everywhere. The word after it (`folder`, `session` or
  `section`) no longer limits where Plunger is on: it picks what every pane shows. With no word,
  every pane shows every open goal. `on all` still works.
- `/plunger off` switches Plunger off everywhere and closes the pane in every session.
- The section and folder views show the same goals in every session there, child sessions
  included: open goals first, then closed goals, folded and marked "(closed)".
- A session in a worktree counts as its repository's in the folder view.
- The pane's title names what it shows: the session, the folder, the section, or Everywhere.

### Fewer tokens

- Plunger asks the agent to sync the tracker only when work happened since its last update, or
  the tracker is stale. A reload or `/plunger` alone costs nothing.
- Tracker updates answer with only what changed, plus one summary line.
- The copy of the tracker sent with each of your messages lists open rows and a done count per
  section, so it stays small as a goal grows.
- No turn-end check for a goal you have closed.

### Fixed

- What Plunger asks the agent never shows in your chat, on any surface or in any view.

## 1.0.0 (2026-12-06)

First release.

- A goal tracker in a pane beside the chat: Your steps, Done when, and the agent's tracks, with
  a progress bar.
- The agent fills it in from the conversation and keeps it current with the `tracker` tool.
  Plunger never calls a model of its own.
- Several sessions can share a goal; a session the agent starts joins its goal.
- `/plunger on`, `/plunger off` and `/plunger`.
