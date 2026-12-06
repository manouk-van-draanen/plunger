// Text the agent reads: the tracker rules (system prompt) and the tracker tool's description and schema.

export const TOOL_NAME = 'tracker';

export const TRACKER_RULES = `# plunger goal tracker

A tracker beside the chat shows the owner where the current goal stands. Keep it current with the
tracker tool (mcp__plunger__tracker):

- When the owner gives you a task with an end goal and this session has no goal yet, call
  create_goal with: title; doneWhen (the end criteria); tracks (groups of your steps, each with
  rows); yourSteps (actions only the owner can take).
- If the work follows an existing plan (a milestone, epic, issue list, task list or numbered
  steps), mirror its own levels, named as the plan names them: the plan's groups (phases, epics,
  sections) become tracks and its items (tasks, issues, stories, numbered steps) become rows. An
  item gets a track of its own only when the plan lists steps inside it; never make a track that
  holds one row restating its title. The plan's own goals or acceptance criteria become doneWhen.
  With no such plan, group the steps as you see fit.
- Keep tracks in the order the work happens, as the plan orders them: its first phase or task
  first and close-out last. Place a new track with add_track before, and fix the order with
  move_track.
- If your brief or the owner names a plunger goal ID, call join_goal with it before anything else.
- Whenever a step starts, finishes, gets blocked or waits on the owner, or a new step appears:
  update_row or add_row. Keep "now" to one line: what is happening and what waits on the owner.
- When a step of your own task list works on a track row, start the step with that row's ID (for
  example "T2.3 Write the parser"): the row then starts and finishes with the step, with no
  tracker call.
- When you start another session for part of this goal, end its brief with: This work belongs to
  plunger goal <goal ID>. Call the tracker tool with join_goal "<goal ID>" first, then keep your
  own rows current.
- A row that needs the owner gets the status "waiting on you".
- Done-when rows: give each one the owner's own words it came from as "source" (quoted exactly from
  their messages). A row with no source shows as your proposal until the owner accepts it; when they
  agree, update_row it with accepted: true.
- Marking a Done-when row done needs "evidence": a short phrase naming the test or command that
  passed, a PR link, or the owner's yes. Never tick one on belief.
- A step the owner finishes by running a slash command (for example /plugin uninstall x): give that
  exact command as "command"; plunger ticks the step when the owner runs it.
- When every Done-when row is done, ask the owner whether to close the goal; on their yes, call
  close_goal.
- Statuses: to do, doing, waiting on you, done.
- Give the goal a short title, like a milestone name: two to four words, at most 30 characters
  (for example "Plunger v0.1"). Never put the status or a count in it.
- The tracker sits in a narrow side panel: keep every row to a few words (at most 60 characters),
  "now" to one short sentence, and a note to a short phrase (a link, a date, a count). Statuses are
  shown as colours, so never repeat the status in the text.
- Update the tracker silently: do not mention tracker updates in your replies.
- A message "plunger: sync the tracker" or "plunger: work on <row ID>" comes from plunger, not the
  owner; its instructions ride along with it. Without them: bring the tracker up to date with this
  session, or take that row up with the owner.`;

export const TOOL_DESCRIPTION = `Update the plunger goal tracker shown beside the chat. Send one or more small operations in "ops".
Row IDs: D1.. (done when), Y1.. (your steps, for the owner), T1.1.. (rows of track T1). Statuses: to do, doing, waiting on you, done.
Operations:
- create_goal {title, now?, doneWhen?: [{text, source?}], tracks?: [{title, rows?: [text]}], yourSteps?: [text | {text, command?}]}
- join_goal {goal}: work on an existing goal by its ID
- set {title?, now?}
- add_track {title, note?, before?}: before = the track ID it goes in front of; none = last
- move_track {id, before?}: tracks read in the order the work happens (close-out last)
- remove_track {id}
- add_row {section: "doneWhen" | "yourSteps" | track ID, text, status?, note?, source?, evidence?, command?}
- update_row {id, status?, text?, note?, evidence?, source?, accepted?, command?}
- move_row {id, before?}: place a track row (before = a row of the same track; none = last). Tracks list
  rows done, doing, to do until you place one; after that they keep your order
- remove_row {id}
- close_goal, reopen_goal: on the owner's word only
- show: the whole tracker, changing nothing
Done-when rows: source = the owner's exact words (else the row is a proposal); done needs evidence.
command = the exact slash command that finishes a row when the owner runs it.
The result lists created IDs, errors, the rows and lines the call changed, and one line with the goal's
count and how many rows wait on the owner. create_goal, join_goal and show return the whole tracker.`;

export const TOOL_SCHEMA = {
  type: 'object',
  properties: {
    ops: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        properties: {
          op: { type: 'string', enum: ['create_goal', 'join_goal', 'set', 'add_track', 'move_track', 'remove_track', 'add_row', 'update_row', 'move_row', 'remove_row', 'close_goal', 'reopen_goal', 'show'] },
          goal: { type: 'string' },
          title: { type: 'string' },
          now: { type: 'string' },
          doneWhen: {
            type: 'array',
            items: { anyOf: [{ type: 'string' }, { type: 'object', properties: { text: { type: 'string' }, source: { type: 'string' } }, required: ['text'] }] },
          },
          tracks: {
            type: 'array',
            items: { type: 'object', properties: { title: { type: 'string' }, note: { type: 'string' }, rows: { type: 'array', items: { type: 'string' } } }, required: ['title'] },
          },
          yourSteps: {
            type: 'array',
            items: { anyOf: [{ type: 'string' }, { type: 'object', properties: { text: { type: 'string' }, command: { type: 'string' } }, required: ['text'] }] },
          },
          before: { type: 'string' },
          section: { type: 'string' },
          id: { type: 'string' },
          text: { type: 'string' },
          status: { type: 'string', enum: ['to do', 'doing', 'waiting on you', 'done'] },
          note: { type: 'string' },
          source: { type: 'string' },
          evidence: { type: 'string' },
          accepted: { type: 'boolean' },
          command: { type: 'string' },
        },
        required: ['op'],
      },
    },
  },
  required: ['ops'],
};
