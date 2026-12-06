// Tests for the tracker logic. Run: node --test core/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  newGoal, applyOps, mirrorTasks, turnCheck, joinHint, rowsInOrder, noteTurn, isStale, summary,
  STATUSES, STALE_TURNS, STALE_MS, turnFacts, stepTasks, readyToClose, commandDone, commandLine,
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

const T0 = Date.UTC(2026, 11, 5, 12, 0);
const ctx = (extra = {}) => ({ now: T0, session: 's1', ...extra });

function sample() {
  const { goal } = applyOps(null, [{
    op: 'create_goal',
    title: 'M3 Identity and Change',
    now: 'Design merged; T1 running.',
    doneWhen: ['Renumbered AFs show as renumbered', 'Two runs give identical bytes'],
    tracks: [{ title: 'Plan', rows: ['Read the plan', 'Write the LLD'] }, { title: 'Tasks', rows: ['T1 Canonicaliser'] }],
    yourSteps: ['Merge the docs PR'],
  }], ctx({ folder: 'C:/Git/demo/repos/app' }));
  return goal;
}

// ---------- creating and patching ----------
test('create_goal builds a goal with IDs for every row', () => {
  const g = sample();
  assert.match(g.id, /^g-[a-z0-9]+$/);
  assert.equal(g.title, 'M3 Identity and Change');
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
    { content: 'T1.2 Write the LLD', status: 'in_progress' },
    { content: 't2.1: canonicaliser', status: 'pending' },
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
  g = mirrorTasks(g, [{ content: 'T1.2 Write the LLD', status: 'completed' }, { content: 'Y1 Merge', status: 'completed' }, { content: 'D1 thing', status: 'completed' }], ctx());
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
  const { goal } = applyOps(sample(), [{ op: 'set', now: 'T2 running.', title: 'M3' }], ctx());
  assert.equal(goal.now, 'T2 running.');
  assert.equal(goal.title, 'M3');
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
  const nearby = [{ id: 'g-m3', title: 'M3 Identity and change' }];
  const reason = turnCheck(null, turn(), nearby);
  assert.match(reason, /join_goal/);
  assert.match(reason, /g-m3 "M3 Identity and change"/);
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
  assert.match(s, /M3 Identity and Change/);
  assert.match(s, /D1 \[to do\] \(proposed\) Renumbered AFs/);
  assert.match(s, /T1 Plan/);
  assert.match(s, /T1\.2 \[to do\] Write the LLD/);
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
  r = applyOps(g, [{ op: 'update_row', id: 'D1', status: 'done', evidence: 'renumber test passes' }], ctx());
  assert.deepEqual(r.errors, []);
  assert.equal(r.goal.doneWhen[0].evidence, 'renumber test passes');
  // Track rows and your steps need none.
  r = applyOps(g, [{ op: 'update_row', id: 'T1.1', status: 'done' }, { op: 'update_row', id: 'Y1', status: 'done' }], ctx());
  assert.deepEqual(r.errors, []);
});

test('Done-when rows carry the owner\'s words; the rest are proposals until accepted', () => {
  const owner = (s) => 'make renumbered AFs show as renumbered please'.includes(s);
  const { goal, errors } = applyOps(null, [{
    op: 'create_goal', title: 'x',
    doneWhen: [{ text: 'Renumbered AFs show', source: 'renumbered AFs show as renumbered' }, 'Identical bytes'],
  }], ctx({ isOwnerWords: owner }));
  assert.deepEqual(errors, []);
  assert.equal(goal.doneWhen[0].source, 'renumbered AFs show as renumbered');
  assert.equal(goal.doneWhen[0].proposed, undefined);
  assert.equal(goal.doneWhen[1].proposed, true);
  const bad = applyOps(goal, [{ op: 'add_row', section: 'doneWhen', text: 'y', source: 'words never written' }], ctx({ isOwnerWords: owner }));
  assert.match(bad.errors[0], /never wrote/);
  const ok = applyOps(goal, [{ op: 'update_row', id: 'D2', accepted: true }], ctx());
  assert.equal(ok.goal.doneWhen[1].proposed, undefined);
  assert.match(summary(goal), /D2 \[to do\] \(proposed\) Identical bytes/);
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
