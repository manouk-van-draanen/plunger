// The tool schema and the tracker logic must agree. Run: node --test core/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TOOL_SCHEMA, TOOL_DESCRIPTION, TRACKER_RULES } from './rules.mjs';
import { STATUSES, applyOps } from './tracker.mjs';

const opSchema = TOOL_SCHEMA.properties.ops.items.properties;

test('every operation in the schema is known to the tracker or the mod', () => {
  for (const op of opSchema.op.enum) {
    if (op === 'join_goal' || op === 'show') { assert.match(TOOL_DESCRIPTION, new RegExp(op)); continue; } // handled by the mod
    const { errors } = applyOps(null, [{ op, title: 'x' }], { now: 1, session: 's' });
    assert.ok(!errors.some((e) => /unknown op/.test(e)), op);
    assert.match(TOOL_DESCRIPTION, new RegExp(op));
  }
});

test('the schema statuses match the tracker statuses', () => {
  assert.deepEqual(opSchema.status.enum, STATUSES);
});

test('the rules tell the agent to link task-list steps to track rows by ID', () => {
  assert.match(TRACKER_RULES, /start the step with that row's ID/);
});

test('the rules tell the agent to keep tracks in the plan order, close-out last', () => {
  assert.match(TRACKER_RULES, /in the order the work happens/);
  assert.match(TRACKER_RULES, /close-out last/);
  assert.match(TOOL_DESCRIPTION, /move_track/);
});

test('the rules tell the agent to mirror an existing plan: its groups as tracks, its items as rows', () => {
  assert.match(TRACKER_RULES, /follows an existing plan/);
  assert.match(TRACKER_RULES, /groups \(phases, epics,\s+sections\) become tracks and its items/);
  assert.match(TRACKER_RULES, /never make a track that\s+holds one row restating its title/);
  assert.match(TRACKER_RULES, /With no\s+such plan, group the steps as you see fit/);
});
