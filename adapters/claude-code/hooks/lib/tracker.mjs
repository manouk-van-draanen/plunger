// plunger tracker logic. Dependency-free and side-effect free; the Claude Code mod calls these.

export const STATUSES = ['to do', 'doing', 'waiting on you', 'done'];
export const STALE_TURNS = 3;
const MAX_TEXT = 80; // row text: the panel is narrow
const MAX_NOTE = 80;
const MAX_NOW = 160;
const SUMMARY_DONE_LIMIT = 6;
const MAX_EVIDENCE = 120;
const MAX_SOURCE = 160;
export const STALE_MS = 24 * 60 * 60 * 1000; // a goal with open rows and no update for a day is stale

const clean = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const statusOf = (s) => (s === undefined ? 'to do' : STATUSES.includes(s) ? s : null);
const randomId = () => 'g-' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);

function row(id, text, status = 'to do', note, extra = {}) {
  const r = { id, text: clean(text, MAX_TEXT), status };
  if (note) r.note = clean(note, MAX_NOTE);
  if (extra.by) r.by = extra.by;
  if (extra.source) r.source = clean(extra.source, MAX_SOURCE);
  if (extra.proposed) r.proposed = true;
  if (extra.evidence) r.evidence = clean(extra.evidence, MAX_EVIDENCE);
  if (extra.command) r.command = commandLine(extra.command);
  return r;
}

/** A slash command as plunger compares it: one leading slash, single spaces, name in lower case. */
export function commandLine(line) {
  const parts = String(line ?? '').trim().replace(/^\/+/, '').split(/\s+/).filter(Boolean);
  if (!parts.length) return '';
  return '/' + [parts[0].toLowerCase(), ...parts.slice(1)].join(' ');
}

/**
 * The owner ran a slash command: every open row in an open goal that names exactly that command
 * as what finishes it is done. Returns the goal unchanged (same object) when nothing matched.
 */
export function commandDone(goal, line, ctx) {
  const want = commandLine(line);
  if (!goal || goal.closedAt || !want) return goal;
  const g = structuredClone(goal);
  let hit = false;
  for (const list of [g.yourSteps, g.doneWhen, ...g.tracks.map((t) => t.rows)]) {
    for (const r of list) {
      if (r.status !== 'done' && r.command && r.command === want) {
        r.status = 'done';
        r.evidence = clean(`you ran ${want}`, MAX_EVIDENCE);
        hit = true;
      }
    }
  }
  if (!hit) return goal;
  g.updatedAt = ctx.now;
  return g;
}

/** A Done-when row may only be done with evidence: a test, a command, a link, or the owner's yes. */
function needsEvidence(id, status, evidence) {
  if (status === 'done' && /^D\d+$/i.test(id) && !evidence) {
    throw new Error(`${id} is a Done-when row: marking it done needs evidence (a test or command that passed, a PR link, or the owner's yes)`);
  }
}

/**
 * The owner's words behind a Done-when row. With ctx.isOwnerWords, a source must really be
 * something the owner wrote; a row without one is the agent's proposal until the owner accepts it.
 */
function sourceExtra(source, ctx) {
  if (!source) return { proposed: true };
  if (ctx && ctx.isOwnerWords && !ctx.isOwnerWords(source)) {
    throw new Error(`the owner never wrote "${clean(source, 60)}": quote their words exactly, or leave source out to propose the row`);
  }
  return { source };
}

/** An empty goal. `counters` keep IDs unique even after removals. */
export function newGoal({ title, folder, section, now, session, id = randomId() }) {
  return {
    id,
    title: clean(title, 200) || 'Untitled goal',
    folder: folder || '',
    section: section || '',
    startedAt: now,
    now: '',
    doneWhen: [],
    tracks: [],
    yourSteps: [],
    sessions: session ? [session] : [],
    updatedAt: now,
    updatedBy: session || '',
    turnsWithoutUpdate: 0,
    closedAt: 0,
    counters: { D: 0, Y: 0, T: 0 },
  };
}

function sectionList(goal, section) {
  if (section === 'doneWhen') return { list: goal.doneWhen, prefix: 'D' };
  if (section === 'yourSteps') return { list: goal.yourSteps, prefix: 'Y' };
  const track = goal.tracks.find((t) => t.id.toLowerCase() === String(section).toLowerCase());
  return track ? { list: track.rows, track } : null;
}

function findRow(goal, id) {
  const want = String(id).toLowerCase();
  const lists = [goal.doneWhen, goal.yourSteps, ...goal.tracks.map((t) => t.rows)];
  for (const list of lists) {
    const i = list.findIndex((r) => r.id.toLowerCase() === want);
    if (i >= 0) return { list, i };
  }
  return null;
}

const RANK = { done: 0, doing: 1, 'to do': 2, 'waiting on you': 2 };

/**
 * A track's rows as the pane lists them: done first, then doing, then to do (waiting on you with
 * it), each group in the order added; or, once the agent has placed a row (move_row), as it set them.
 */
export function rowsInOrder(track) {
  const rows = track.rows || [];
  if (track.ordered) return rows;
  return rows.map((r, i) => [r, i]).sort((a, b) => (RANK[a[0].status] ?? 0) - (RANK[b[0].status] ?? 0) || a[1] - b[1]).map((x) => x[0]);
}

function addRow(goal, section, text, status, note, extra = {}) {
  const where = sectionList(goal, section);
  if (!where) throw new Error(`no section "${section}": use doneWhen, yourSteps or a track ID (${goal.tracks.map((t) => t.id).join(', ') || 'none yet'})`);
  let id;
  if (where.track) {
    where.track.next = (where.track.next || where.track.rows.length) + 1;
    id = `${where.track.id}.${where.track.next}`;
  } else {
    goal.counters[where.prefix] += 1;
    id = `${where.prefix}${goal.counters[where.prefix]}`;
  }
  const more = { ...extra };
  if (where.prefix === 'D' && !more.source) more.proposed = true;
  if (where.prefix !== 'D') delete more.proposed;
  where.list.push(row(id, text, status, note, more));
  return id;
}

function trackIndex(goal, id) {
  const i = goal.tracks.findIndex((t) => t.id === id);
  if (i < 0) throw new Error(`no track "${id}"`);
  return i;
}

function addTrack(goal, title, note, before) {
  // Checked first, so a wrong position adds nothing.
  const at = before ? trackIndex(goal, before) : goal.tracks.length;
  goal.counters.T += 1;
  const track = { id: `T${goal.counters.T}`, title: clean(title, 120) || `Track ${goal.counters.T}`, rows: [], next: 0 };
  if (note) track.note = clean(note, MAX_NOTE);
  goal.tracks.splice(at, 0, track);
  return track;
}

const OPS = {
  create_goal(goal, op, ctx, out) {
    const g = newGoal({ title: op.title, folder: ctx.folder, section: ctx.section, now: ctx.now, session: ctx.session });
    if (op.now) g.now = clean(op.now, MAX_NOW);
    for (const t of op.doneWhen || []) {
      const item = typeof t === 'string' ? { text: t } : t || {};
      // A quote the check cannot find keeps its row as a proposal: one bad source never loses the goal.
      let extra;
      try {
        extra = sourceExtra(item.source, ctx);
      } catch (e) {
        extra = { proposed: true };
        out.errors.push(`${e.message}; "${clean(item.text, 40)}" is kept as a proposal`);
      }
      addRow(g, 'doneWhen', item.text, 'to do', undefined, { by: ctx.session, ...extra });
    }
    for (const tr of op.tracks || []) {
      const track = addTrack(g, tr.title, tr.note);
      for (const t of tr.rows || []) addRow(g, track.id, t, 'to do', undefined, { by: ctx.session });
    }
    for (const t of op.yourSteps || []) {
      const item = typeof t === 'string' ? { text: t } : t || {};
      addRow(g, 'yourSteps', item.text, 'to do', undefined, { by: ctx.session, command: item.command });
    }
    out.created.push(g.id);
    return g;
  },
  set(goal, op) {
    if (op.title !== undefined) goal.title = clean(op.title, 200) || goal.title;
    if (op.now !== undefined) goal.now = clean(op.now, MAX_NOW);
    return goal;
  },
  add_track(goal, op, ctx, out) {
    out.created.push(addTrack(goal, op.title, op.note, op.before).id);
    return goal;
  },
  // Tracks read in the order the work happens: before = the track it goes in front of; none = last.
  move_track(goal, op) {
    const track = goal.tracks[trackIndex(goal, op.id)];
    if (op.before === op.id) return goal;
    if (op.before) trackIndex(goal, op.before);
    goal.tracks.splice(goal.tracks.indexOf(track), 1);
    goal.tracks.splice(op.before ? trackIndex(goal, op.before) : goal.tracks.length, 0, track);
    return goal;
  },
  // The agent sets a track's row order: the track then keeps it instead of sorting by status.
  move_row(goal, op) {
    const track = goal.tracks.find((t) => t.rows.some((r) => r.id.toLowerCase() === String(op.id).toLowerCase()));
    if (!track) throw new Error(`no track row "${op.id}"`);
    const want = (id) => track.rows.findIndex((r) => r.id.toLowerCase() === String(id).toLowerCase());
    if (op.before && want(op.before) < 0) throw new Error(`no row "${op.before}" in track ${track.id}`);
    const [row] = track.rows.splice(want(op.id), 1);
    track.rows.splice(op.before ? want(op.before) : track.rows.length, 0, row);
    track.ordered = true;
    return goal;
  },
  remove_track(goal, op) {
    goal.tracks.splice(trackIndex(goal, op.id), 1);
    return goal;
  },
  add_row(goal, op, ctx, out) {
    const status = statusOf(op.status);
    if (!status) throw new Error(`status must be one of: ${STATUSES.join(', ')}`);
    const isDone = sectionList(goal, op.section)?.prefix === 'D';
    const extra = { by: ctx.session, evidence: op.evidence, command: op.command, ...(isDone ? sourceExtra(op.source, ctx) : {}) };
    if (isDone) needsEvidence('D0', status, op.evidence);
    out.created.push(addRow(goal, op.section, op.text, status, op.note, extra));
    return goal;
  },
  update_row(goal, op, ctx = {}) {
    const hit = findRow(goal, op.id);
    if (!hit) throw new Error(`no row "${op.id}"`);
    const was = hit.list[hit.i];
    const status = op.status === undefined ? was.status : statusOf(op.status);
    if (!status) throw new Error(`status must be one of: ${STATUSES.join(', ')}`);
    // A row that leaves done loses its evidence, so marking it done again needs fresh evidence.
    const reopened = was.status === 'done' && status !== 'done';
    const evidence = op.evidence ? clean(op.evidence, MAX_EVIDENCE) : reopened ? undefined : was.evidence;
    if (status !== was.status) needsEvidence(was.id, status, evidence);
    const r = { ...was, status };
    if (evidence) r.evidence = evidence;
    else delete r.evidence;
    if (status !== was.status && ctx.session) r.by = ctx.session;
    if (op.source !== undefined && /^D\d+$/i.test(was.id)) {
      const extra = sourceExtra(op.source, ctx);
      delete r.proposed;
      delete r.source;
      Object.assign(r, extra);
    }
    if (op.accepted === true) delete r.proposed;
    if (op.command !== undefined) {
      if (op.command) r.command = commandLine(op.command);
      else delete r.command;
    }
    if (op.text !== undefined) r.text = clean(op.text, MAX_TEXT);
    if (op.note !== undefined) {
      if (op.note) r.note = clean(op.note, MAX_NOTE);
      else delete r.note;
    }
    hit.list[hit.i] = r;
    return goal;
  },
  close_goal(goal) {
    goal.closedAt = goal.updatedAt || 1;
    return goal;
  },
  reopen_goal(goal) {
    goal.closedAt = 0;
    return goal;
  },
  remove_row(goal, op) {
    const hit = findRow(goal, op.id);
    if (!hit) throw new Error(`no row "${op.id}"`);
    hit.list.splice(hit.i, 1);
    return goal;
  },
};

/**
 * Apply tracker operations to a goal (or null). ctx: { now, session, folder }.
 * Returns { goal, created: string[], errors: string[] }. A failing operation is skipped and reported.
 */
export function applyOps(goal, ops, ctx) {
  let g = goal ? structuredClone(goal) : null;
  const out = { created: [], errors: [] };
  let changed = false;
  (Array.isArray(ops) ? ops : [ops]).forEach((op, k) => {
    const fn = op && OPS[op.op];
    try {
      if (!fn) throw new Error(`unknown op "${op && op.op}": use ${Object.keys(OPS).join(', ')}`);
      if (!g && op.op !== 'create_goal') throw new Error('there is no goal yet: start with create_goal, or join an existing goal by its ID');
      g = fn(g, op, ctx, out);
      changed = true;
    } catch (e) {
      out.errors.push(`operation ${k + 1} (${op && op.op}): ${e.message}`);
    }
  });
  if (g && changed) {
    if (g.closedAt) g.closedAt = ctx.now;
    g.updatedAt = ctx.now;
    g.updatedBy = ctx.session || g.updatedBy;
    g.turnsWithoutUpdate = 0;
    if (ctx.session && !g.sessions.includes(ctx.session)) g.sessions.push(ctx.session);
    if (ctx.section && !g.section) g.section = ctx.section;
  }
  return { goal: g, ...out };
}

const TASK_STATUS = { pending: 'to do', in_progress: 'doing', completed: 'done' };

/** Mirror the agent's task list (TodoWrite or similar: [{ content, status }]) as the "Agent tasks" track. */
// A task-list step names the track row it works on by starting with its ID ("T2.3 Write the parser").
const LINK = /^\s*(T\d+\.\d+)(?![\d.])/i;

/** The track rows named by the agent's task-list steps, with each step's status: {"T2.3": "doing"}. */
function linkedSteps(goal) {
  const out = {};
  for (const r of goal?.tracks.find((t) => t.id === 'tasks')?.rows || []) {
    const m = LINK.exec(r.text);
    if (m) out[m[1].toUpperCase()] = r.status;
  }
  return out;
}

/**
 * When a linked step starts or finishes, its track row follows. Only a change of the step moves the
 * row, so a row set by hand since is left as it is. Your steps and Done when are never moved.
 */
function followSteps(before, g, ctx) {
  const was = linkedSteps(before);
  for (const [id, status] of Object.entries(linkedSteps(g))) {
    if (was[id] === status) continue;
    for (const t of g.tracks) {
      if (t.id === 'tasks') continue;
      const r = t.rows.find((x) => x.id.toUpperCase() === id);
      if (r && r.status !== status) {
        r.status = status;
        r.by = ctx.session ?? r.by;
      }
    }
  }
  return g;
}

export function mirrorTasks(goal, items, ctx) {
  if (!goal) return goal;
  const g = structuredClone(goal);
  const rows = (items || [])
    .filter((i) => i && (i.content || i.title))
    .map((i, k) => row(`tasks.${k + 1}`, i.content || i.title, TASK_STATUS[i.status] || 'to do'));
  const at = g.tracks.findIndex((t) => t.id === 'tasks');
  if (!rows.length) {
    if (at >= 0) g.tracks.splice(at, 1);
  } else if (at >= 0) {
    g.tracks[at] = { ...g.tracks[at], rows };
  } else {
    g.tracks.push({ id: 'tasks', title: 'Agent tasks', rows });
  }
  g.updatedAt = ctx.now;
  return followSteps(goal, g, ctx);
}

/**
 * Move the "Agent tasks" track on without a full list: {advance} finishes the step under way
 * and starts the next; {done: [n]} and {start: n} name steps by their 1-based place;
 * {finish} finishes the step under way and starts none (the end of a turn).
 */
export function stepTasks(goal, step, ctx) {
  if (!goal) return goal;
  const at = goal.tracks.findIndex((t) => t.id === 'tasks');
  if (at < 0) return goal;
  const g = structuredClone(goal);
  const rows = g.tracks[at].rows;
  const doing = rows.find((r) => r.status === 'doing');
  if ((step.advance || step.finish) && doing) doing.status = 'done';
  if (step.advance) {
    const next = rows.find((r) => r.status === 'to do');
    if (next) next.status = 'doing';
  }
  for (const n of step.done || []) if (rows[n - 1]) rows[n - 1].status = 'done';
  if (step.start && rows[step.start - 1]) {
    for (const r of rows) if (r.status === 'doing') r.status = 'done';
    rows[step.start - 1].status = 'doing';
  }
  g.updatedAt = ctx.now;
  // The end of a turn closes the agent's own step only: the linked row's work may go on.
  return step.finish ? g : followSteps(goal, g, ctx);
}

/**
 * For a session with no goal: the open goals of its section (or folder), so its agent joins the
 * goal its work is part of instead of making a second one. A session started without the goal ID
 * in its brief otherwise cannot know they exist. goals: [{id, title}]. Returns '' for none.
 */
export function joinHint(goals) {
  if (!goals || !goals.length) return '';
  const list = goals.slice(0, 8).map((g) => `${g.id} "${g.title}"`).join(', ');
  return `Open goals here: ${list}. If this work is part of one of them (for example one of its tracks or tasks), ` +
    'call the tracker tool with join_goal and that ID and keep its rows current; create a goal only when the work belongs to none. ';
}

/**
 * Decide whether to ask the agent, once, to update the tracker at the end of a turn.
 * turn: { didWork, touchedTracker, asksOwner }. Returns a reason string, or null.
 */
export function turnCheck(goal, turn, nearby = []) {
  // A closed goal is the owner's finished business: never block a turn to edit it.
  if (goal && goal.closedAt) return null;
  if (!goal) {
    return turn.didWork
      ? 'plunger: this session has no goal in its tracker. ' + joinHint(nearby) +
        'Call the tracker tool with create_goal (title, doneWhen, tracks, yourSteps), or join the goal this work belongs to. Then end your turn; do not repeat your reply.'
      : null;
  }
  if (turn.didWork && !turn.touchedTracker) {
    return 'plunger: this turn did work but the tracker was not updated. Update it now with the tracker tool (row statuses, the Now line, new rows). Then end your turn; do not repeat your reply.';
  }
  const waiting = [...goal.doneWhen, ...goal.yourSteps, ...goal.tracks.flatMap((t) => t.rows)].some((r) => r.status === 'waiting on you');
  if (turn.asksOwner && !waiting) {
    return 'plunger: your reply asks the owner for something, but no tracker row is "waiting on you". Add or update that row with the tracker tool. Then end your turn; do not repeat your reply.';
  }
  return null;
}

/** Count turns with work but no tracker update. */
export function noteTurn(goal, turn) {
  if (!goal) return goal;
  const n = turn.touchedTracker ? 0 : turn.didWork ? (goal.turnsWithoutUpdate || 0) + 1 : goal.turnsWithoutUpdate || 0;
  return { ...goal, turnsWithoutUpdate: n };
}

const openRows = (goal) => [...goal.doneWhen, ...goal.yourSteps, ...goal.tracks.flatMap((t) => t.rows)].some((r) => r.status !== 'done');

/** Stale: turns of work without an update, or a day without one while rows are still open. Closed goals never are. */
export function isStale(goal, now = Date.now()) {
  if (!goal || goal.closedAt) return false;
  if ((goal.turnsWithoutUpdate || 0) >= STALE_TURNS) return true;
  return openRows(goal) && now - (goal.updatedAt || now) > STALE_MS;
}

/** Every Done-when row is done, and the goal is still open: time to ask the owner to close it. */
export const readyToClose = (goal) => !!goal && !goal.closedAt && goal.doneWhen.length > 0 && goal.doneWhen.every((r) => r.status === 'done');

function rowLines(rows, indent) {
  const open = rows.filter((r) => r.status !== 'done');
  const done = rows.filter((r) => r.status === 'done');
  const shown = done.length > SUMMARY_DONE_LIMIT ? open : rows;
  const lines = shown.map((r) => `${indent}${r.id} [${r.status}]${r.proposed ? ' (proposed)' : ''} ${r.text}${r.note ? ` (${r.note.slice(0, 80)})` : ''}${r.command ? ` [done when the owner runs ${r.command}]` : ''}`);
  if (done.length > SUMMARY_DONE_LIMIT) lines.unshift(`${indent}(${done.length} done rows not listed)`);
  return lines;
}

/** Compact text of the tracker for the agent's system prompt. */
export function summary(goal) {
  if (!goal) {
    return 'plunger tracker: no goal yet. When the owner gives you a task with an end goal, call the tracker tool with create_goal, or join an existing goal by its ID if you were given one.';
  }
  const lines = [
    `plunger tracker: goal ${goal.id} "${goal.title}"`,
    `Now: ${goal.now || '(not set)'}`,
    'Done when:', ...rowLines(goal.doneWhen, '  '),
    ...goal.tracks.flatMap((t) => [`${t.id} ${t.title}:`, ...rowLines(t.rows, '  ')]),
    'Your steps (owner):', ...rowLines(goal.yourSteps, '  '),
  ];
  if (goal.closedAt) lines.push('(Closed by the owner. Reopen it with reopen_goal only if the owner asks.)');
  else if (readyToClose(goal)) lines.push('(Every Done-when row is done: ask the owner whether to close the goal.)');
  if (isStale(goal)) lines.push('(Stale: no tracker update for a while.)');
  return lines.join('\n');
}


const WORK_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Bash', 'PowerShell']);
const WORK_PATTERNS = [/start_session$/, /publish_(version|files)$/, /edit_version$/];
const isWork = (tool) => WORK_TOOLS.has(tool) || WORK_PATTERNS.some((p) => p.test(tool));
const isTracker = (tool) => /^mcp__plunger__tracker$/.test(tool);

/**
 * The tool calls of a session after its last tracker call ([{ tool, input }]), from its messages
 * ([{ role, toolUses? }]); every call when the tracker was never called.
 */
export function callsSinceUpdate(messages) {
  const calls = (messages || []).flatMap((m) => (Array.isArray(m && m.toolUses) ? m.toolUses : []));
  const last = calls.map((c) => isTracker(c.tool)).lastIndexOf(true);
  return calls.slice(last + 1);
}

/**
 * Why a session's tracker is behind, or null when it is not: work happened since the last tracker
 * call (edits, commands, sessions started), or the goal is stale. A sync is asked only then, never
 * for a reload or a toggle alone.
 */
export function syncReason(goal, callsSince, now = Date.now()) {
  if (callsSince.some((c) => isWork(c.tool))) return 'work happened since the last tracker update';
  if (goal && isStale(goal, now)) return 'the tracker is stale';
  return null;
}

const allRows = (goal) => [...goal.doneWhen, ...goal.tracks.flatMap((t) => t.rows), ...goal.yourSteps];
const rowLine = (r) => `${r.id} [${r.status}]${r.proposed ? ' (proposed)' : ''} ${r.text}${r.note ? ` (${r.note.slice(0, 80)})` : ''}`;

/** What a call changed, one line each: the title and Now line, new tracks, rows touched or removed. */
export function changes(before, after) {
  if (!after) return [];
  if (!before) return summary(after).split('\n');
  const lines = [];
  if (after.title !== before.title) lines.push(`Title: ${after.title}`);
  if (after.now !== before.now) lines.push(`Now: ${after.now || '(not set)'}`);
  const tracksBefore = new Set(before.tracks.map((t) => t.id));
  for (const t of after.tracks) if (!tracksBefore.has(t.id)) lines.push(`${t.id} ${t.title} (new track)`);
  const was = new Map(allRows(before).map((r) => [r.id, r]));
  const now = new Map(allRows(after).map((r) => [r.id, r]));
  for (const [id, r] of now) if (!was.has(id) || rowLine(was.get(id)) !== rowLine(r)) lines.push(rowLine(r));
  for (const id of was.keys()) if (!now.has(id)) lines.push(`${id} removed`);
  for (const t of before.tracks) if (!after.tracks.some((x) => x.id === t.id)) lines.push(`${t.id} removed`);
  if (!before.closedAt && after.closedAt) lines.push('Goal closed');
  if (before.closedAt && !after.closedAt) lines.push('Goal reopened');
  return lines;
}

/**
 * The tracker that rides along with each prompt, kept small as a goal matures: the goal line, the
 * Now line, each section with its done count and its open rows only. A closed goal is one line.
 * The whole tracker is the tracker tool's show op.
 */
export function compact(goal) {
  if (!goal) return summary(goal);
  if (goal.closedAt) return `plunger tracker: goal ${goal.id} "${goal.title}" is closed. Reopen it with reopen_goal only if the owner asks.`;
  const all = allRows(goal);
  const section = (name, rows) => {
    const done = rows.filter((r) => r.status === 'done').length;
    const head = rows.length ? `${name}: ${done} of ${rows.length} done` : `${name}: none`;
    return [head, ...rows.filter((r) => r.status !== 'done').map((r) => `  ${rowLine(r)}${r.command ? ` [done when the owner runs ${r.command}]` : ''}`)];
  };
  const lines = [
    `plunger tracker: goal ${goal.id} "${goal.title}" (${all.filter((r) => r.status === 'done').length} of ${all.length} done)`,
    `Now: ${goal.now || '(not set)'}`,
    ...section('Done when', goal.doneWhen),
    ...goal.tracks.flatMap((t) => section(`${t.id} ${t.title}`, t.rows)),
    ...section('Your steps (owner)', goal.yourSteps),
  ];
  if (readyToClose(goal)) lines.push('(Every Done-when row is done: ask the owner whether to close the goal.)');
  if (isStale(goal)) lines.push('(Stale: no tracker update for a while.)');
  lines.push("(The whole tracker: the tracker tool's show op.)");
  return lines.join('\n');
}

/** One line: the goal, how many rows are done, how many wait on the owner; plus the hints summary gives. */
export function brief(goal) {
  if (!goal) return summary(goal);
  const rows = allRows(goal);
  const done = rows.filter((r) => r.status === 'done').length;
  const waiting = rows.filter((r) => r.status === 'waiting on you').length;
  const lines = [`Goal ${goal.id} "${goal.title}": ${done} of ${rows.length} done, ${waiting} waiting on you.`];
  if (goal.closedAt) lines.push('(Closed by the owner. Reopen it with reopen_goal only if the owner asks.)');
  else if (readyToClose(goal)) lines.push('(Every Done-when row is done: ask the owner whether to close the goal.)');
  if (isStale(goal)) lines.push('(Stale: no tracker update for a while.)');
  return lines.join('\n');
}

/**
 * Facts about a finished turn, from its tool calls ([{ tool, input? }]) and the final reply text.
 * Returns { didWork, touchedTracker, asksOwner }.
 */
export function turnFacts(calls, answer) {
  const names = calls.map((c) => c.tool);
  const didWork = names.some((n) => WORK_TOOLS.has(n) || WORK_PATTERNS.some((p) => p.test(n)));
  const touchedTracker = names.some((n) => /^mcp__plunger__tracker$/.test(n));
  const boxAsk = calls.some((c) => /wrap_up$/.test(c.tool) && c.input && typeof c.input.ask === 'string' && c.input.ask.trim());
  const askTool = names.includes('AskUserQuestion');
  const paragraphs = String(answer || '').trim().split(/\n\s*\n/);
  const last = paragraphs[paragraphs.length - 1] || '';
  const replyAsk = /\?\s*$/.test(last.trim());
  return { didWork, touchedTracker, asksOwner: boxAsk || askTool || replyAsk };
}

// ---------- updates ----------

/**
 * The release from which a session must sync its tracker once more: raise it to the new version
 * in a release whose rules or tracker layout changed enough that existing trackers should be
 * brought in line. A session that last ran an older version syncs once when it runs this one.
 */
export const RESYNC_FROM = '1.1.0';
/** What a session plunger knew before it kept versions (before 1.2.0) counts as having run. */
export const RESYNC_UNKNOWN = '1.1.0';

/** -1, 0 or 1 as version a is older than, the same as, or newer than version b. */
export function compareVersions(a, b) {
  const pa = String(a).split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

/** The pane's note when another session already ran a newer plunger than this one runs. */
export function updateNotice(latest, running) {
  if (!latest || compareVersions(latest, running) <= 0) return null;
  return `plunger ${latest} is installed: run /reload-plugins`;
}

/**
 * Whether a session syncs once after an update: it last ran a version before RESYNC_FROM (or
 * plunger knew it before versions were kept), and the running version has reached the mark.
 */
export function needsResync(lastRan, resyncFrom, running, seenBefore) {
  if (compareVersions(running, resyncFrom) < 0) return false;
  const ran = lastRan || (seenBefore ? RESYNC_UNKNOWN : '');
  return !!ran && compareVersions(ran, resyncFrom) < 0;
}
