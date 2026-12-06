// Tests for the tracker logic. Run: node --test core/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  newGoal, applyOps, mirrorTasks, turnCheck, joinHint, rowsInOrder, noteTurn, isStale, summary,
  STATUSES, STALE_TURNS, STALE_MS, turnFacts, stepTasks, readyToClose, commandDone, commandLine,
  callsSinceUpdate, syncReason, changes, brief, compact,
  compareVersions, updateNotice, needsResync, RESYNC_FROM,
} from './tracker.mjs';

test('stepTasks moves the Agent tasks track on from step updates', () => {
  let g = mirrorTasks(sample(), [
    { content: 'a', status: 'in_progress' }, { content: 'b', status: 'pending' }, { content: 'c', status: 'pending' },
  ], ctx());
  const statuses = () => g.tracks.find((t) => t.id === 'tasks').rows.map((r) => r.status);
  g = stepTasks(g, { advance: true }, ctx());
  assert.deepEqual(statuses(), ['done', 'doing', 'to do']);
  g = stepTasks(g, { done: [2], start: 3 }, ctx());
  assert.deepEqual(statuses(), ['done', 'done', 'doing']);
  g = stepTasks(g, { finish: true }, ctx());
  assert.deepEqual(statuses(), ['done', 'done', 'done']);
  assert.equal(stepTasks(sample(), { advance: true }, ctx()).tracks.some((t) => t.id === 'tasks'), false);
});

// The run's own clock (to the minute), so a sample goal is never a day old and stale.
const T0 = Math.floor(Date.now() / 60000) * 60000;
const ctx = (extra = {}) => ({ now: T0, session: 's1', ...extra });

function sample() {
  const { goal } = applyOps(null, [{
    op: 'create_goal',
    title: 'Search Feature',
    now: 'Design merged; T1 running.',
    doneWhen: ['Results show in under a second', 'Empty queries return nothing'],
    tracks: [{ title: 'Plan', rows: ['Read the plan', 'Write the design'] }, { title: 'Tasks', rows: ['T1 Indexer'] }],
    yourSteps: ['Merge the docs PR'],
  }], ctx({ folder: 'C:/Git/demo/repos/app' }));
  return goal;
}

// ---------- creating and patching ----------
test('create_goal builds a goal with IDs for every row', () => {
  const g = sample();
  assert.match(g.id, /^g-[a-z0-9]+$/);
  assert.equal(g.title, 'Search Feature');
  assert.equal(g.folder, 'C:/Git/demo/repos/app');
  assert.deepEqual(g.doneWhen.map((r) => [r.id, r.status]), [['D1', 'to do'], ['D2', 'to do']]);
  assert.deepEqual(g.tracks.map((t) => [t.id, t.title]), [['T1', 'Plan'], ['T2', 'Tasks']]);
  assert.deepEqual(g.tracks[0].rows.map((r) => r.id), ['T1.1', 'T1.2']);
  assert.deepEqual(g.yourSteps.map((r) => r.id), ['Y1']);
  assert.deepEqual(g.sessions, ['s1']);
  assert.equal(g.startedAt, T0);
});

test('update_row changes status, text and note, and stamps the update', () => {
  const g = sample();
  const later = T0 + 60000;
  const { goal, errors } = applyOps(g, [
    { op: 'update_row', id: 'T1.1', status: 'done', note: 'Read on 5 Dec' },
    { op: 'update_row', id: 'y1', status: 'waiting on you' },
  ], ctx({ now: later, session: 's2' }));
  assert.deepEqual(errors, []);
  assert.equal(goal.tracks[0].rows[0].status, 'done');
  assert.equal(goal.tracks[0].rows[0].note, 'Read on 5 Dec');
  assert.equal(goal.yourSteps[0].status, 'waiting on you');
  assert.equal(goal.updatedAt, later);
  assert.equal(goal.updatedBy, 's2');
  assert.deepEqual(goal.sessions, ['s1', 's2']);
});

test('tracks keep the plan order: add_track before a track, move_track, remove_track', () => {
  // sample() has T1 and T2; Close-out goes last, a new step goes before it.
  let r = applyOps(sample(), [{ op: 'add_track', title: 'Close-out' }, { op: 'add_track', title: 'Middle', before: 'T3' }], ctx());
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.goal.tracks.map((t) => t.title).slice(-2), ['Middle', 'Close-out']);
  r = applyOps(r.goal, [{ op: 'move_track', id: 'T3', before: 'T1' }], ctx());
  assert.equal(r.goal.tracks[0].id, 'T3');
  r = applyOps(r.goal, [{ op: 'move_track', id: 'T3' }], ctx());
  assert.equal(r.goal.tracks.at(-1).id, 'T3');
  r = applyOps(r.goal, [{ op: 'remove_track', id: 'T4' }, { op: 'move_track', id: 'T9' }, { op: 'add_track', title: 'X', before: 'T9' }], ctx());
  assert.ok(!r.goal.tracks.some((t) => t.id === 'T4'));
  assert.equal(r.errors.length, 2);
});

test('a track lists its rows done first, then doing, then to do, unless the agent set the order', () => {
  const row = (id, status) => ({ id, text: id, status });
  const track = { id: 'T1', title: 'Build', rows: [row('a', 'done'), row('b', 'doing'), row('c', 'to do'), row('d', 'waiting on you'), row('e', 'done')] };
  assert.deepEqual(rowsInOrder(track).map((r) => r.id), ['a', 'e', 'b', 'c', 'd']);
  assert.deepEqual(rowsInOrder({ ...track, ordered: true }).map((r) => r.id), ['a', 'b', 'c', 'd', 'e']);
});

test('move_row places a row in its track and keeps the order the agent set', () => {
  let r = applyOps(sample(), [{ op: 'add_row', section: 'T1', text: 'Second' }, { op: 'add_row', section: 'T1', text: 'Third' }], ctx());
  const ids = r.goal.tracks[0].rows.map((x) => x.id);
  r = applyOps(r.goal, [{ op: 'move_row', id: ids.at(-1), before: ids[0] }], ctx());
  assert.deepEqual(r.errors, []);
  assert.equal(r.goal.tracks[0].rows[0].id, ids.at(-1));
  assert.equal(r.goal.tracks[0].ordered, true);
  r = applyOps(r.goal, [{ op: 'move_row', id: ids[0] }, { op: 'move_row', id: ids[0], before: 'Y1' }, { op: 'move_row', id: 'T9.9' }], ctx());
  assert.equal(r.goal.tracks[0].rows.at(-1).id, ids[0]);
  assert.equal(r.errors.length, 2);
});

test('a task-list step that starts with a row ID moves that row as the step starts and finishes', () => {
  const at = (g, id) => g.tracks.flatMap((t) => t.rows).find((r) => r.id === id).status;
  let g = mirrorTasks(sample(), [
    { content: 'T1.2 Write the design', status: 'in_progress' },
    { content: 't2.1: indexer', status: 'pending' },
    { content: 'Run the checks', status: 'pending' },
  ], ctx());
  assert.equal(at(g, 'T1.2'), 'doing');
  assert.equal(at(g, 'T2.1'), 'to do');
  g = stepTasks(g, { advance: true }, ctx());
  assert.equal(at(g, 'T1.2'), 'done');
  assert.equal(at(g, 'T1.2'), 'done');
  assert.equal(at(g, 'T2.1'), 'doing');
  // The end of a turn closes the agent's step but leaves the linked row as it was: the work may go on.
  g = stepTasks(g, { finish: true }, ctx());
  assert.equal(at(g, 'T2.1'), 'doing');
  // A step that links nothing, or a row set by hand since, is left alone.
  g = applyOps(g, [{ op: 'update_row', id: 'T1.2', status: 'to do' }], ctx()).goal;
  g = mirrorTasks(g, [{ content: 'T1.2 Write the design', status: 'completed' }, { content: 'Y1 Merge', status: 'completed' }, { content: 'D1 thing', status: 'completed' }], ctx());
  assert.equal(at(g, 'T1.2'), 'to do');
  assert.equal(g.yourSteps[0].status, 'to do');
  assert.equal(g.doneWhen[0].status, 'to do');
});

test('create_goal with a quote the owner never wrote still makes the goal, keeping that row as a proposal', () => {
  const r = applyOps(null, [{
    op: 'create_goal', title: 'X',
    doneWhen: [{ text: 'A', source: 'not their words' }, { text: 'B', source: 'their words' }],
    tracks: [{ title: 'Build', rows: ['b1'] }],
  }], ctx({ isOwnerWords: (s) => s === 'their words' }));
  assert.match(r.goal.id, /^g-/);
  assert.deepEqual(r.created, [r.goal.id]);
  assert.equal(r.goal.doneWhen[0].proposed, true);
  assert.equal(r.goal.doneWhen[0].source, undefined);
  assert.equal(r.goal.doneWhen[1].source, 'their words');
  assert.equal(r.goal.tracks[0].rows[0].text, 'b1');
  assert.match(r.errors.join(' '), /never wrote "not their words".*kept as a proposal/);
});

test('add_row and add_track append with new IDs', () => {
  let { goal } = applyOps(sample(), [{ op: 'add_track', title: 'Close-out' }], ctx());
  const r = applyOps(goal, [
    { op: 'add_row', section: 'T3', text: 'Changelog' },
    { op: 'add_row', section: 'doneWhen', text: 'Release merged', status: 'doing' },
    { op: 'add_row', section: 'yourSteps', text: 'Run the release', note: 'after T10' },
  ], ctx());
  goal = r.goal;
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.created, ['T3.1', 'D3', 'Y2']);
  assert.equal(goal.tracks[2].rows[0].text, 'Changelog');
  assert.equal(goal.doneWhen[2].status, 'doing');
  assert.equal(goal.yourSteps[1].note, 'after T10');
});

test('IDs are not reused after a removal', () => {
  let { goal } = applyOps(sample(), [{ op: 'remove_row', id: 'D2' }], ctx());
  ({ goal } = applyOps(goal, [{ op: 'add_row', section: 'doneWhen', text: 'New' }], ctx()));
  assert.deepEqual(goal.doneWhen.map((r) => r.id), ['D1', 'D3']);
});

test('set changes the title and the Now line', () => {
  const { goal } = applyOps(sample(), [{ op: 'set', now: 'T2 running.', title: 'Search' }], ctx());
  assert.equal(goal.now, 'T2 running.');
  assert.equal(goal.title, 'Search');
});

test('bad operations are reported and change nothing else', () => {
  const g = sample();
  const { goal, errors } = applyOps(g, [
    { op: 'update_row', id: 'X9', status: 'done' },
    { op: 'update_row', id: 'D1', status: 'finished' },
    { op: 'add_row', section: 'T9', text: 'x' },
    { op: 'fly' },
    { op: 'update_row', id: 'D1', status: 'doing' },
  ], ctx());
  assert.equal(errors.length, 4);
  assert.match(errors[0], /X9/);
  assert.match(errors[1], new RegExp(STATUSES.join('|')));
  assert.equal(goal.doneWhen[0].status, 'doing');
});

test('operations other than create_goal need a goal', () => {
  const { goal, errors } = applyOps(null, [{ op: 'set', now: 'x' }], ctx());
  assert.equal(goal, null);
  assert.match(errors[0], /create_goal|join/);
});

test('texts are trimmed and limited in length', () => {
  const { goal } = applyOps(sample(), [{ op: 'set', now: '  ' + 'x'.repeat(1000) + '  ' }], ctx());
  assert.ok(goal.now.length <= 400);
  assert.ok(!goal.now.startsWith(' '));
});

// ---------- mirrored task list ----------
test('mirrorTasks keeps an "Agent tasks" track in step with the task list', () => {
  let g = mirrorTasks(sample(), [
    { content: 'Write tests', status: 'completed' },
    { content: 'Build the mod', status: 'in_progress' },
    { content: 'Install', status: 'pending' },
  ], ctx());
  const track = g.tracks.find((t) => t.id === 'tasks');
  assert.equal(track.title, 'Agent tasks');
  assert.deepEqual(track.rows.map((r) => [r.text, r.status]), [
    ['Write tests', 'done'], ['Build the mod', 'doing'], ['Install', 'to do'],
  ]);
  g = mirrorTasks(g, [{ content: 'Only one', status: 'pending' }], ctx());
  assert.deepEqual(g.tracks.find((t) => t.id === 'tasks').rows.map((r) => r.text), ['Only one']);
});

test('mirrorTasks with an empty list removes the track', () => {
  let g = mirrorTasks(sample(), [{ content: 'a', status: 'pending' }], ctx());
  g = mirrorTasks(g, [], ctx());
  assert.equal(g.tracks.find((t) => t.id === 'tasks'), undefined);
});

// ---------- turn-end check ----------
const turn = (o = {}) => ({ didWork: true, touchedTracker: false, asksOwner: false, ...o });

test('no block for a turn without work', () => {
  assert.equal(turnCheck(sample(), turn({ didWork: false })), null);
});

test('blocks when work happened but the tracker was not touched', () => {
  assert.match(turnCheck(sample(), turn()), /tracker/i);
});

test('passes when the tracker was touched', () => {
  assert.equal(turnCheck(sample(), turn({ touchedTracker: true })), null);
});

test('asks for a goal when work happened and there is none', () => {
  assert.match(turnCheck(null, turn()), /create_goal/);
});

test('without a goal, names the open goals nearby to join', () => {
  const nearby = [{ id: 'g-search', title: 'Search feature' }];
  const reason = turnCheck(null, turn(), nearby);
  assert.match(reason, /join_goal/);
  assert.match(reason, /g-search "Search feature"/);
  assert.equal(joinHint([]), '');
});

test('blocks when the owner is asked something but nothing waits on them', () => {
  assert.match(turnCheck(sample(), turn({ touchedTracker: true, asksOwner: true })), /waiting on you/);
  const { goal } = applyOps(sample(), [{ op: 'update_row', id: 'Y1', status: 'waiting on you' }], ctx());
  assert.equal(turnCheck(goal, turn({ touchedTracker: true, asksOwner: true })), null);
});

test('a question without a goal and without work passes', () => {
  assert.equal(turnCheck(null, turn({ didWork: false, asksOwner: true })), null);
});

// ---------- staleness ----------
test('a goal turns stale after several turns of work without an update', () => {
  let g = sample();
  for (let k = 0; k < STALE_TURNS - 1; k++) g = noteTurn(g, turn());
  assert.equal(isStale(g), false);
  g = noteTurn(g, turn());
  assert.equal(isStale(g), true);
  g = noteTurn(g, turn({ touchedTracker: true }));
  assert.equal(isStale(g), false);
});

// ---------- prompt summary ----------
test('summary lists the goal, its rows with IDs and statuses', () => {
  const s = summary(sample());
  assert.match(s, /Search Feature/);
  assert.match(s, /D1 \[to do\] \(proposed\) Results show/);
  assert.match(s, /T1 Plan/);
  assert.match(s, /T1\.2 \[to do\] Write the design/);
  assert.match(s, /Y1 \[to do\] Merge the docs PR/);
});

test('summary folds long done lists into a count', () => {
  let g = sample();
  for (let k = 0; k < 30; k++) ({ goal: g } = applyOps(g, [{ op: 'add_row', section: 'T2', text: `Task ${k}`, status: 'done' }], ctx()));
  const s = summary(g);
  assert.ok(s.length < 3000);
  assert.match(s, /done rows not listed/);
});

test('summary without a goal says how to start one', () => {
  assert.match(summary(null), /create_goal/);
});

test('a goal takes its section from the first session that knows one', () => {
  const { goal } = applyOps(null, [{ op: 'create_goal', title: 'x' }], ctx({ section: 'PLUNGER' }));
  assert.equal(goal.section, 'PLUNGER');
  const { goal: later } = applyOps(goal, [{ op: 'set', now: 'y' }], ctx({ section: 'OTHER' }));
  assert.equal(later.section, 'PLUNGER');
});

// ---------- turn facts ----------


test('edits, shell commands and new sessions count as work; reads do not', () => {
  assert.equal(turnFacts([{ tool: 'Read' }, { tool: 'Grep' }], 'ok').didWork, false);
  assert.equal(turnFacts([{ tool: 'Edit' }], 'ok').didWork, true);
  assert.equal(turnFacts([{ tool: 'Bash' }], 'ok').didWork, true);
  assert.equal(turnFacts([{ tool: 'PowerShell' }], 'ok').didWork, true);
  assert.equal(turnFacts([{ tool: 'mcp__ccd_session__start_session' }], 'ok').didWork, true);
});

test('a call to the tracker tool counts as touching it', () => {
  const f = turnFacts([{ tool: 'Edit' }, { tool: 'mcp__plunger__tracker' }], 'ok');
  assert.equal(f.touchedTracker, true);
});

test('a question to the owner is seen in the reply, the question box or AskUserQuestion', () => {
  assert.equal(turnFacts([], 'Done.\n\nShall I commit?').asksOwner, true);
  assert.equal(turnFacts([], 'Is it done? Yes, all tests pass.').asksOwner, false);
  assert.equal(turnFacts([{ tool: 'mcp__ccd_turn__wrap_up', input: { recap: 'x', ask: 'Commit now?' } }], 'ok').asksOwner, true);
  assert.equal(turnFacts([{ tool: 'mcp__ccd_turn__wrap_up', input: { recap: 'x' } }], 'ok').asksOwner, false);
  assert.equal(turnFacts([{ tool: 'AskUserQuestion' }], 'ok').asksOwner, true);
});

test('summary keeps rows in their tracker order', () => {
  let g = sample();
  ({ goal: g } = applyOps(g, [{ op: 'update_row', id: 'T1.2', status: 'done' }], ctx()));
  const s = summary(g);
  assert.ok(s.indexOf('T1.1') < s.indexOf('T1.2'));
});

test('rows, notes and the Now line are cut to fit a narrow panel', () => {
  const long = 'word '.repeat(100);
  const { goal } = applyOps(sample(), [
    { op: 'add_row', section: 'yourSteps', text: long, note: long },
    { op: 'set', now: long },
  ], ctx());
  const r = goal.yourSteps[1];
  assert.ok(r.text.length <= 80 && r.note.length <= 80);
  assert.ok(goal.now.length <= 160);
});

// ---------- evidence, the owner's words, closing ----------
test('a Done-when row is only marked done with evidence', () => {
  const g = sample();
  let r = applyOps(g, [{ op: 'update_row', id: 'D1', status: 'done' }], ctx());
  assert.match(r.errors[0], /evidence/);
  assert.equal(r.goal.doneWhen[0].status, 'to do');
  r = applyOps(g, [{ op: 'update_row', id: 'D1', status: 'done', evidence: 'speed test passes' }], ctx());
  assert.deepEqual(r.errors, []);
  assert.equal(r.goal.doneWhen[0].evidence, 'speed test passes');
  // Track rows and your steps need none.
  r = applyOps(g, [{ op: 'update_row', id: 'T1.1', status: 'done' }, { op: 'update_row', id: 'Y1', status: 'done' }], ctx());
  assert.deepEqual(r.errors, []);
});

test('Done-when rows carry the owner\'s words; the rest are proposals until accepted', () => {
  const owner = (s) => 'make results show in under a second please'.includes(s);
  const { goal, errors } = applyOps(null, [{
    op: 'create_goal', title: 'x',
    doneWhen: [{ text: 'Results show fast', source: 'results show in under a second' }, 'Empty queries'],
  }], ctx({ isOwnerWords: owner }));
  assert.deepEqual(errors, []);
  assert.equal(goal.doneWhen[0].source, 'results show in under a second');
  assert.equal(goal.doneWhen[0].proposed, undefined);
  assert.equal(goal.doneWhen[1].proposed, true);
  const bad = applyOps(goal, [{ op: 'add_row', section: 'doneWhen', text: 'y', source: 'words never written' }], ctx({ isOwnerWords: owner }));
  assert.match(bad.errors[0], /never wrote/);
  const ok = applyOps(goal, [{ op: 'update_row', id: 'D2', accepted: true }], ctx());
  assert.equal(ok.goal.doneWhen[1].proposed, undefined);
  assert.match(summary(goal), /D2 \[to do\] \(proposed\) Empty queries/);
});

test('a closed goal is never stale, and asks to be closed when all is done', () => {
  let g = sample();
  for (const id of ['D1', 'D2']) g = applyOps(g, [{ op: 'update_row', id, status: 'done', evidence: 'seen' }], ctx()).goal;
  assert.equal(readyToClose(g), true);
  assert.match(summary(g), /ask the owner whether to close/);
  g = applyOps(g, [{ op: 'close_goal' }], ctx()).goal;
  assert.ok(g.closedAt > 0);
  assert.equal(readyToClose(g), false);
  assert.equal(applyOps(g, [{ op: 'reopen_goal' }], ctx()).goal.closedAt, 0);
});

test('a goal with open rows goes stale after a day without an update', () => {
  const g = sample();
  assert.equal(isStale(g, T0 + 60 * 1000), false);
  assert.equal(isStale(g, T0 + STALE_MS + 1), true);
});

// ---------- steps the owner finishes with a slash command ----------
test('running the named slash command ticks the step, and nothing else does', () => {
  let { goal } = applyOps(null, [{
    op: 'create_goal', title: 'x',
    yourSteps: [{ text: 'Uninstall the trial plugin', command: '/plugin uninstall trial@market' }, 'Merge the PR'],
  }], ctx());
  assert.equal(goal.yourSteps[0].command, '/plugin uninstall trial@market');
  assert.match(summary(goal), /done when the owner runs \/plugin uninstall trial@market/);
  assert.equal(commandDone(goal, '/plugin uninstall other@market', ctx()), goal);
  assert.equal(commandDone(goal, '/plugin list', ctx()), goal);
  const after = commandDone(goal, '  /Plugin   uninstall trial@market ', ctx({ now: T0 + 1 }));
  assert.deepEqual([after.yourSteps[0].status, after.yourSteps[1].status], ['done', 'to do']);
  assert.equal(after.yourSteps[0].evidence, 'you ran /plugin uninstall trial@market');
  // update_row can set or clear the command.
  ({ goal } = applyOps(goal, [{ op: 'update_row', id: 'Y2', command: 'ship 42' }], ctx()));
  assert.equal(goal.yourSteps[1].command, '/ship 42');
  assert.equal(commandLine(''), '');
});

// ---------- syncing only when the tracker is behind ----------
const msg = (...tools) => ({ role: 'assistant', text: '', toolUses: tools.map((tool) => ({ tool, input: {} })) });

test('callsSinceUpdate lists the tool calls after the last tracker call', () => {
  const messages = [msg('Edit'), msg('mcp__plunger__tracker'), { role: 'user', text: 'go on' }, msg('Read', 'Bash')];
  assert.deepEqual(callsSinceUpdate(messages).map((c) => c.tool), ['Read', 'Bash']);
  // With no tracker call yet, every call counts.
  assert.deepEqual(callsSinceUpdate([msg('Edit'), msg('Read')]).map((c) => c.tool), ['Edit', 'Read']);
  assert.deepEqual(callsSinceUpdate([]), []);
});

test('syncReason: a sync only when work happened since the last update, or the goal is stale', () => {
  const g = sample();
  // Nothing since the last update: no sync (a reload or a toggle alone never asks).
  assert.equal(syncReason(g, [], T0), null);
  // Reading only is no work.
  assert.equal(syncReason(g, [{ tool: 'Read' }, { tool: 'Grep' }], T0), null);
  // Edits, commands or a started session since the last update: behind.
  assert.match(syncReason(g, [{ tool: 'Edit' }], T0), /work/);
  assert.match(syncReason(g, [{ tool: 'mcp__ccd_session__start_session' }], T0), /work/);
  // A session with no goal that did work: behind; one that did none: nothing to sync.
  assert.match(syncReason(null, [{ tool: 'Bash' }], T0), /work/);
  assert.equal(syncReason(null, [{ tool: 'Read' }], T0), null);
  // A stale goal: behind, even with no new work.
  assert.match(syncReason({ ...g, turnsWithoutUpdate: STALE_TURNS }, [], T0), /stale/);
  // A closed goal is never synced for staleness.
  assert.equal(syncReason({ ...g, closedAt: T0, turnsWithoutUpdate: STALE_TURNS }, [], T0), null);
});

// ---------- the tool result: only what changed ----------
test('changes lists the rows and lines a call touched, and nothing else', () => {
  const before = sample();
  const { goal: after } = applyOps(before, [
    { op: 'update_row', id: 'T1.1', status: 'done', evidence: 'read' },
    { op: 'add_row', section: 'T2', text: 'T2 Hasher' },
    { op: 'remove_row', id: 'Y1' },
    { op: 'set', now: 'T1 done.' },
  ], ctx());
  const lines = changes(before, after);
  assert.deepEqual(lines, [
    'Now: T1 done.',
    'T1.1 [done] Read the plan',
    'T2.2 [to do] T2 Hasher',
    'Y1 removed',
  ]);
  // No change, no lines.
  assert.deepEqual(changes(before, before), []);
  // A new track is named.
  const { goal: tracked } = applyOps(before, [{ op: 'add_track', title: 'Close-out' }], ctx());
  assert.deepEqual(changes(before, tracked), ['T3 Close-out (new track)']);
});

test('brief: one line with the goal, its count, and what waits on the owner', () => {
  let g = sample();
  assert.equal(brief(g), 'Goal g-' + g.id.slice(2) + ' "Search Feature": 0 of 6 done, 0 waiting on you.');
  ({ goal: g } = applyOps(g, [{ op: 'update_row', id: 'Y1', status: 'waiting on you' }], ctx()));
  assert.match(brief(g), /1 waiting on you\.$/);
  // The hints the full summary carries stay: ready to close, closed, stale.
  const all = applyOps(sample(), [
    { op: 'update_row', id: 'D1', status: 'done', evidence: 'x' }, { op: 'update_row', id: 'D2', status: 'done', evidence: 'y' },
  ], ctx()).goal;
  assert.match(brief(all), /ask the owner whether to close the goal/);
  assert.match(brief({ ...g, turnsWithoutUpdate: STALE_TURNS }), /Stale/);
  assert.match(brief(null), /no goal yet/);
});

// ---------- the compact tracker that rides along with each prompt ----------
test('compact: the goal line, the Now line, open rows only, and a done count per section', () => {
  const { goal: g } = applyOps(sample(), [
    { op: 'update_row', id: 'D1', status: 'done', evidence: 'x' },
    { op: 'update_row', id: 'T1.1', status: 'done' },
    { op: 'update_row', id: 'T1.2', status: 'done' },
    { op: 'update_row', id: 'T2.1', status: 'doing' },
    { op: 'update_row', id: 'Y1', status: 'waiting on you' },
  ], ctx());
  const text = compact(g);
  assert.equal(text, [
    `plunger tracker: goal ${g.id} "Search Feature" (3 of 6 done)`,
    'Now: Design merged; T1 running.',
    'Done when: 1 of 2 done',
    '  D2 [to do] (proposed) Empty queries return nothing',
    'T1 Plan: 2 of 2 done',
    'T2 Tasks: 0 of 1 done',
    '  T2.1 [doing] T1 Indexer',
    'Your steps (owner): 0 of 1 done',
    '  Y1 [waiting on you] Merge the docs PR',
    `(The whole tracker: the tracker tool's show op.)`,
  ].join('\n'));
  // Done rows are never listed.
  assert.doesNotMatch(text, /\[done\]/);
});

test('compact: a closed goal is one line', () => {
  const g = { ...sample(), closedAt: T0 };
  assert.equal(compact(g), `plunger tracker: goal ${g.id} "Search Feature" is closed. Reopen it with reopen_goal only if the owner asks.`);
  assert.match(compact(null), /no goal yet/);
});

test('compact keeps the hints: ready to close, stale', () => {
  const ready = applyOps(sample(), [
    { op: 'update_row', id: 'D1', status: 'done', evidence: 'x' }, { op: 'update_row', id: 'D2', status: 'done', evidence: 'y' },
  ], ctx()).goal;
  assert.match(compact(ready), /ask the owner whether to close the goal/);
  assert.match(compact({ ...sample(), turnsWithoutUpdate: STALE_TURNS }), /Stale/);
});

// ---------- no turn-end check for a closed goal ----------
test('turnCheck passes for a closed goal: no update asked, no waiting row asked', () => {
  const closed = { ...sample(), closedAt: T0 };
  assert.equal(turnCheck(closed, { didWork: true, touchedTracker: false, asksOwner: false }), null);
  assert.equal(turnCheck(closed, { didWork: false, touchedTracker: false, asksOwner: true }), null);
  // An open goal is still checked.
  assert.match(turnCheck(sample(), { didWork: true, touchedTracker: false, asksOwner: false }), /not updated/);
});

// ---------- updates: who runs an older version, and who must sync after one ----------
test('compareVersions orders versions by their numbers', () => {
  assert.equal(compareVersions('1.10.0', '1.9.0'), 1);
  assert.equal(compareVersions('1.1.0', '1.1.0'), 0);
  assert.equal(compareVersions('1.1.0', '1.2.0'), -1);
  assert.equal(compareVersions('2', '1.9.9'), 1);
});

test('updateNotice: a session running older code than another session ran is told to reload', () => {
  assert.equal(updateNotice(undefined, '1.2.0'), null);
  assert.equal(updateNotice('1.2.0', '1.2.0'), null);
  assert.equal(updateNotice('1.1.0', '1.2.0'), null);
  assert.equal(updateNotice('1.3.0', '1.2.0'), 'plunger 1.3.0 is installed: run /reload-plugins');
});

test('needsResync: a session last run on a version before the marked release syncs once', () => {
  // A session plunger has not seen before ran nothing older: no sync for that.
  assert.equal(needsResync(undefined, '1.2.0', '1.3.0', false), false);
  // A session from before versions were kept counts as RESYNC_UNKNOWN (1.1.0).
  assert.equal(needsResync(undefined, '1.2.0', '1.3.0', true), true);
  assert.equal(needsResync(undefined, '1.1.0', '1.3.0', true), false);
  assert.equal(needsResync('1.1.0', '1.2.0', '1.3.0', true), true);
  assert.equal(needsResync('1.2.0', '1.2.0', '1.3.0', true), false);
  // Not before the running version reaches the mark.
  assert.equal(needsResync('1.1.0', '1.3.0', '1.2.0', true), false);
  assert.match(RESYNC_FROM, /^\d+\.\d+\.\d+$/);
});
