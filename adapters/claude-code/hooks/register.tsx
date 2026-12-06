// plunger: a goal tracker beside the chat, kept current by the agent.
// The logic lives in core/ (copied to ./lib by core/build.mjs) and is tested there.
import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Goal, SeenSession, View } from '../types'
import { TOOL_DESCRIPTION, TOOL_SCHEMA, TRACKER_RULES } from './lib/rules.mjs'
import {
  applyOps, commandDone, isStale, mirrorTasks, noteTurn, stepTasks, summary, turnCheck, joinHint, rowsInOrder, turnFacts,
  callsSinceUpdate, syncReason, changes, brief, compact, compareVersions, updateNotice, needsResync, RESYNC_FROM,
} from './lib/tracker.mjs'
import type { Op } from './lib/tracker.mjs'
import { VERSION } from './lib/version.mjs'
import type { Row, Status } from '../types'

const GOAL_PANE = 'plunger-goal'
// The Goal pane's tab: the plugin's name and version (from .claude-plugin/plugin.json, via core/build.mjs).
const GOAL_TITLE = `Plunger (v${VERSION})`
const REFRESH_MS = 5000

const current = atom({ plugin: 'plunger', key: 'goal' } as const, null as Goal | null, { shape: 'goal-1' })
// What the pane shows: the goals under the switch that turned plunger on here (this session's goal
// alone for a session switch; every goal of the section, the folder or everywhere for the others).
const view = atom({ plugin: 'plunger', key: 'view' } as const, { by: '', name: '', goals: [] } as View, { shape: 'view-5' })
const isOn = atom({ plugin: 'plunger', key: 'on' } as const, false)
// Sections the owner folded, as "<goal id>/<section key>". Everything else is expanded.
const folded = atom({ plugin: 'plunger', key: 'folded' } as const, [] as string[])
// The pane's note when another session already runs a newer plunger: this one should reload.
const newer = atom({ plugin: 'plunger', key: 'newer' } as const, '')

const PROMPTS_KEPT = 300

// Each status as the app's own theme colour and a small mark, as the app's task list draws them,
// so the pane follows the person's theme, light or dark.
const CHIP: Record<Status, string> = { 'to do': 'inactive', doing: 'permission', 'waiting on you': 'warning', done: 'success' }
// A faint grey under a row the pointer is on, readable on light and dark themes alike.
const HOVER = '#8080801f'
const MARK: Record<Status, string> = { 'to do': '●', doing: '●', 'waiting on you': '●', done: '✓' }

// The tool calls of the turn under way, for the turn-end check. Lost on a reload, which is fine.
let calls: { tool: string; input?: unknown }[] = []

const norm = (p: string) => String(p || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()

// Sent to the session when the owner opens plunger, so the tracker catches up with what the
// session already did. The session's own agent answers it: plunger itself never calls a model.
const SYNC_PROMPT =
  'plunger sync: bring the plunger tracker up to date with this session now, using the tracker tool. ' +
  'If this session has no goal yet and has worked on a task, create the goal from what was done and what is left ' +
  '(done rows need evidence; Done-when rows keep the words of the owner as source). If it has a goal, update its rows ' +
  'and the Now line to the current state, and check its layout against the tracker rules: if it does not follow them ' +
  "(for example an existing plan whose levels are not mirrored, tracks out of the plan's order such as close-out above the work, " +
  'or a track holding one row that restates it), rebuild it so it ' +
  'does, keeping every row status. If there is nothing to track yet, change nothing. ' +
  'Then reply in one short line, and do no other work.'

// What plunger asks the agent never shows in the chat. The prompt itself is a short label, and the
// instructions ride along as context, which the app never draws; the label's row is hidden too
// (see the UserMessage hook), so even where that hook does not run, only the label shows.
const briefs = new Map<string, string>()
const SYNC_LABEL = 'plunger: sync the tracker'
const workLabel = (rowId: string) => `plunger: work on ${rowId}`
const LABEL = /^plunger: (?:sync the tracker|work on [A-Za-z0-9.]+)$/
/** The label a prompt carries, the app's frame line ("The plunger plugin sent a message:") left out. */
function labelOf(text: string): string {
  const lines = String(text ?? '').split('\n').map((l) => l.trim()).filter(Boolean)
  const body = (/plugin sent a message:?$/.test(lines[0] ?? '') ? lines.slice(1) : lines).join(' ')
  return LABEL.test(body) ? body : ''
}
function askQuietly($: any, label: string, brief: string): Promise<unknown> {
  briefs.set(label, brief)
  return $.prompt.submit({ text: label })
}

/** Follow the switches: when plunger turns on for this session, open it here (and sync a session with no goal once). */
async function checkSwitch($: any): Promise<void> {
  await noteVersion($)
  const enabled = await folderIsOn($)
  // Switched off from anywhere: the pane closes here too, as it opened. Checked on every tick
  // against the engine's own list of open panes, so it holds even when this session's
  // remembered state is out of step (a reload, an older copy that opened it).
  if (!enabled) await closePane($)
  else await retitlePane($)
  const was = await read($, isOn)
  if (enabled === was) return
  await update($, isOn, () => enabled)
  if (!enabled) return
  await registerTool($)
  void $.ui.open({ id: GOAL_PANE, title: GOAL_TITLE })
  // Opened here: a sync only if this session's tracker is behind.
  await maybeSync($)
}

/**
 * Ask the agent to sync only when the tracker is behind (work since its last tracker call, or a
 * stale goal); a reload or a toggle alone asks nothing, so no turn is spent re-reading the
 * conversation for nothing. Returns whether a sync was asked.
 */
async function maybeSync($: any): Promise<boolean> {
  try {
    if (await upgradeSync($)) return (syncNow($), true)
    const messages = (await $.session.messages()) as { role?: string; toolUses?: { tool: string; input?: unknown }[] }[]
    const reason = syncReason(await loadGoal($), callsSinceUpdate(Array.isArray(messages) ? messages : []), Date.now())
    if (!reason) return false
    syncNow($)
    return true
  } catch {
    return false
  }
}

/**
 * Every session records the newest plunger any session has run ('version:latest'); one running
 * older code than that shows a note to reload, so nobody stays on an old version unawares.
 */
async function noteVersion($: any): Promise<void> {
  try {
    const latest = (await $.store.get('version:latest')) as string | undefined
    if (!latest || compareVersions(VERSION, latest) > 0) await $.store.set('version:latest', VERSION)
    const notice = updateNotice(latest, VERSION) ?? ''
    if ((await read($, newer)) !== notice) await update($, newer, () => notice)
  } catch {
    // plunger must never disturb the session
  }
}

/**
 * After an update past RESYNC_FROM, a session that has a goal and last ran an older version syncs
 * once, even with no new work, so its tracker follows the new rules. Records the version it runs.
 * Only while plunger is on here, so a session switched off syncs when it is switched on again.
 */
async function upgradeSync($: any): Promise<boolean> {
  if (!(await read($, isOn))) return false
  const key = 'ran:' + (await $.session.id())
  const ran = (await $.store.get(key)) as string | undefined
  if (ran === VERSION) return false
  const goal = await loadGoal($)
  await $.store.set(key, VERSION)
  return !!goal && !goal.closedAt && needsResync(ran, RESYNC_FROM, VERSION, true)
}

async function closePane($: any): Promise<void> {
  try {
    const open = ((await $.ui.panes()) as { id: string }[]).some((p) => p.id === GOAL_PANE)
    if (open) await $.ui.close({ id: GOAL_PANE })
  } catch {
    // plunger must never disturb the session
  }
}

/** A pane left open by an older version keeps its old tab title: open it again under the current one. */
async function retitlePane($: any): Promise<void> {
  try {
    const pane = ((await $.ui.panes()) as { id: string; title: string }[]).find((p) => p.id === GOAL_PANE)
    if (pane && pane.title !== GOAL_TITLE) await $.ui.open({ id: GOAL_PANE, title: GOAL_TITLE })
  } catch {
    // plunger must never disturb the session
  }
}

function syncNow($: any) {
  // A prompt can't be submitted from inside the slash command (that turn is still held), so it
  // goes out just after the command has answered.
  setTimeout(() => {
    void Promise.resolve()
      .then(async () => {
        // A session with no goal hears which goals are open here, so it joins rather than adds one.
        const hint = (await loadGoal($)) ? '' : joinHint(await nearbyGoals($).catch(() => []))
        return askQuietly($, SYNC_LABEL, hint ? SYNC_PROMPT + ' ' + hint.trim() : SYNC_PROMPT)
      })
      .catch(() => {})
  }, 0)
}

/**
 * The owner's switches: plunger everywhere (all), and per folder, session or sidebar section switched
 * on or off. The most specific switch that covers a session decides (session, then section, then
 * folder, then all); with none, plunger is off.
 */
type Places = { folders: string[]; sessions: string[]; sections: string[] }
type Switches = { all: boolean; on: Places; off: Places }
type Scope = 'folder' | 'session' | 'section' | 'all'
const NONE = (): Places => ({ folders: [], sessions: [], sections: [] })
/** What every pane shows under each view. */
const SHOWS: Record<Scope, string> = {
  all: 'every open goal',
  folder: "each session's folder goals",
  session: "each session's own goal",
  section: "each session's sidebar section goals",
}

async function switchesOf($: any): Promise<Switches> {
  const saved = (await $.store.get('switches')) as Switches | undefined
  if (saved) return { all: !!saved.all, on: { ...NONE(), ...saved.on }, off: { ...NONE(), ...saved.off } }
  // Switches saved before: the on-list, and before that a list of folders.
  const old = ((await $.store.get('on')) as Partial<Places & { all: boolean }> | undefined) ?? {}
  const legacy = ((await $.store.get('folders')) as string[] | undefined) ?? []
  return { all: !!old.all, on: { folders: old.folders ?? legacy, sessions: old.sessions ?? [], sections: old.sections ?? [] }, off: NONE() }
}

const covers = (folder: string, cwd: string) => cwd === norm(folder) || cwd.startsWith(norm(folder) + '/')
/** The repository a worktree folder belongs to ('<repo>/.claude/worktrees/<name>/...' -> '<repo>'); other folders as they are. */
const repoOf = (folder: string) => norm(folder).replace(/\/\.claude\/worktrees\/.*$/, '')

/** Whether plunger is on here, and which switch decided it ('' when no switch covers this session). */
async function stateHere($: any): Promise<{ on: boolean; by: Scope | '' }> {
  const sw = await switchesOf($)
  const sid = await $.session.id()
  if (sw.off.sessions.includes(sid)) return { on: false, by: 'session' }
  if (sw.on.sessions.includes(sid)) return { on: true, by: 'session' }
  if (sw.on.sections.length + sw.off.sections.length > 0) {
    const section = await sectionOf($).catch(() => '')
    if (section && sw.off.sections.includes(section)) return { on: false, by: 'section' }
    if (section && sw.on.sections.includes(section)) return { on: true, by: 'section' }
  }
  const cwd = norm(await $.session.cwd())
  if (sw.off.folders.some((f) => covers(f, cwd))) return { on: false, by: 'folder' }
  if (sw.on.folders.some((f) => covers(f, cwd))) return { on: true, by: 'folder' }
  if (sw.all) return { on: true, by: 'all' }
  return { on: false, by: '' }
}

/**
 * What this session's pane shows, once plunger is on here: the view the last `/plunger on` chose,
 * for every session (each sees its own session's, folder's or section's goals; everywhere: all).
 * A session in no sidebar section shows its folder's goals for the section view.
 */
async function viewHere($: any): Promise<{ on: boolean; by: Scope | '' }> {
  const here = await stateHere($)
  if (!here.on) return here
  // No view chosen yet (switches set by an earlier version): the switch that turned it on here.
  const chosen = ((await $.store.get('view')) as Scope | undefined) ?? (here.by || 'all')
  if (chosen === 'section' && !(await sectionOf($).catch(() => ''))) return { on: true, by: 'folder' }
  return { on: true, by: chosen }
}

async function folderIsOn($: any): Promise<boolean> {
  return (await stateHere($)).on
}

async function goalIdOf($: any): Promise<string | undefined> {
  return (await $.store.get('session:' + (await $.session.id()))) as string | undefined
}

async function loadGoal($: any): Promise<Goal | null> {
  const id = await goalIdOf($)
  return id ? (((await $.store.get('goal:' + id)) as Goal | undefined) ?? null) : null
}

// This session's sidebar section as last read, and when: read again after a minute (sessions move
// between sections), or after ten seconds when the answer was empty.
let knownSection: { name: string; at: number } | undefined
const SECTION_FRESH_MS = 60_000

/** A field of the desktop app's get_session answer, read from its text ('' when absent). */
async function askSession($: any, sessionId: string): Promise<string> {
  try {
    const answer = await $.tool.call({ tool: 'mcp__ccd_session_mgmt__get_session', session_id: sessionId })
    return JSON.stringify(answer ?? '').replace(/\\"/g, '"')
  } catch {
    return ''
  }
}
const field = (text: string, name: string) => new RegExp(`"${name}"\\s*:\\s*"([^"]*)"`).exec(text)?.[1] ?? ''

/**
 * The desktop app's sidebar section of this session ('' when none or unknown), kept for a while;
 * the same answer gives this session's app ID, title and link, kept for the panes' session links.
 */
async function sectionOf($: any): Promise<string> {
  if (knownSection && Date.now() - knownSection.at < SECTION_FRESH_MS) return knownSection.name
  const text = await askSession($, 'self')
  const m = /"group"\s*:\s*\{[^}]*?"name"\s*:\s*"([^"]+)"/.exec(text)
  const name = m ? m[1] : ''
  // An empty answer is kept only briefly (the app may not have been ready), a found one for a minute.
  knownSection = { name, at: name ? Date.now() : Date.now() - SECTION_FRESH_MS + 10_000 }
  const local = field(text, 'sessionId')
  if (local) {
    const sid = await $.session.id()
    const info: SeenSession = { local, title: field(text, 'title'), link: field(text, 'link') }
    await $.store.set('info:' + sid, info)
  }
  return name
}

/** This session's title in the desktop app ('' when unknown), from the same answer sectionOf reads. */
async function sessionTitle($: any): Promise<string> {
  await sectionOf($).catch(() => '')
  const info = (await $.store.get('info:' + (await $.session.id()))) as SeenSession | undefined
  return info?.title ?? ''
}

/** Keep the owner's messages, so a Done-when row's quoted source can be checked against them. */
const flat = (s: string) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
async function keepPrompt($: any, prompt: string): Promise<void> {
  const text = flat(prompt)
  if (!text) return
  const held = ((await $.store.get('prompts')) as string[] | undefined) ?? []
  await $.store.set('prompts', [...held, text].slice(-PROMPTS_KEPT))
}
/**
 * What the owner wrote in this session, from its whole transcript: user messages that hold no tool
 * results, without the reminders and relayed text the app wraps in tags. The kept prompts only
 * cover what came while plunger was loaded; this covers what came before it (and a reload).
 */
async function ownerMessages($: any): Promise<string[]> {
  try {
    const all = (await $.session.messages()) as { role: string; text?: string; toolResults?: unknown[] }[]
    if (!Array.isArray(all)) return []
    return all
      .filter((m) => m.role === 'user' && !(m.toolResults && m.toolResults.length))
      .map((m) =>
        flat(String(m.text ?? '').replace(/<(system-reminder|cross-session-message|local-command-[a-z]+|command-[a-z]+)[^>]*>[\s\S]*?<\/\1>/g, ' ')),
      )
      .filter(Boolean)
  } catch {
    return []
  }
}

async function ownerWordsCheck($: any): Promise<(s: string) => boolean> {
  const held = [...(((await $.store.get('prompts')) as string[] | undefined) ?? []), ...(await ownerMessages($))]
  return (s: string) => {
    const want = flat(s)
    return want.length > 0 && held.some((p) => p.includes(want))
  }
}

/** Change a stored goal with a version check, retrying when another session wrote first. */
async function changeGoal($: any, id: string, fn: (g: Goal) => Goal | null): Promise<Goal | null> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const held = await $.store.get('goal:' + id, { isVersioned: true })
    if (!held.value) return null
    const next = fn(held.value as Goal)
    if (!next) return held.value as Goal
    const { isSet } = await $.store.set('goal:' + id, next, { ifVersion: held.version })
    if (isSet) {
      if ((await goalIdOf($)) === id) await update($, current, () => next)
      return next
    }
  }
  throw new Error('the tracker is busy; try again')
}

async function refresh($: any): Promise<void> {
  const mine = await loadGoal($)
  await forgetStaleFolds($)
  await update($, current, () => mine)
  const here = await viewHere($)
  const own = mine ? [mine] : []
  if (!here.on || here.by === 'session' || !here.by) {
    // Switched on for this session: the pane is titled with the session's name.
    const name = here.on && here.by === 'session' ? await sessionTitle($) : ''
    await update($, view, () => ({ by: 'session', name, goals: own }))
    return
  }
  let name = ''
  let pick: (g: Goal) => boolean = () => true
  if (here.by === 'section') {
    name = await sectionOf($).catch(() => '')
    pick = (g) => !!name && (g.section || '').toLowerCase() === name.toLowerCase()
  } else if (here.by === 'folder') {
    // The switched-on folder that covers this session: its goals, and those of folders under it.
    // A session in a worktree counts as its repository's, as do goals made in worktrees.
    const cwd = repoOf(await $.session.cwd())
    const sw = await switchesOf($)
    const root = norm(sw.on.folders.filter((f) => covers(f, cwd)).sort((a, b) => b.length - a.length)[0] ?? cwd)
    name = root.split('/').filter(Boolean).pop() ?? root
    pick = (g) => covers(root, repoOf(g.folder))
  } else {
    name = 'Everywhere'
  }
  // Every session of a section or folder sees the same goals: open ones, then closed ones (folded).
  // Everywhere shows open goals only, as closed ones would pile up.
  const recent = (a: Goal, b: Goal) => (b.closedAt || b.updatedAt || 0) - (a.closedAt || a.updatedAt || 0)
  const goals = (await allGoals($)).filter((g) => g.id !== mine?.id && pick(g))
  const open = [...own.filter((g) => !g.closedAt), ...goals.filter((g) => !g.closedAt).sort(recent)]
  const closed = here.by === 'all' ? own.filter((g) => g.closedAt) : [...own.filter((g) => g.closedAt), ...goals.filter((g) => g.closedAt)].sort(recent)
  await update($, view, () => ({ by: here.by, name, goals: [...open, ...closed] }))
}

/**
 * The open goals near this session, for one with no goal of its own: those of its sidebar section,
 * or, outside any section, those of its folder (or a folder above or under it). Latest first.
 */
async function nearbyGoals($: any): Promise<{ id: string; title: string }[]> {
  const section = (await sectionOf($).catch(() => '')).toLowerCase()
  const cwd = norm(await $.session.cwd())
  const near = (g: Goal) =>
    section ? (g.section || '').toLowerCase() === section : !!g.folder && (covers(norm(g.folder), cwd) || covers(cwd, norm(g.folder)))
  return (await allGoals($))
    .filter((g) => !g.closedAt && near(g))
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    .map((g) => ({ id: g.id, title: g.title }))
}

/** Every goal in the store. */
async function allGoals($: any): Promise<Goal[]> {
  const list: Goal[] = []
  for (const k of ((await $.store.keys()) as string[]).filter((k) => k.startsWith('goal:'))) {
    const g = await $.store.get(k)
    if (g && typeof g === 'object') list.push(g as Goal)
  }
  return list
}

async function registerTool($: any): Promise<void> {
  await $.tool.register({ name: 'tracker', description: TOOL_DESCRIPTION, inputSchema: TOOL_SCHEMA })
}

async function runTracker($: any, ops: Op[]) {
  const session = await $.session.id()
  const ctx = {
    now: Date.now(), session, folder: await $.session.cwd(), section: await sectionOf($), isOwnerWords: await ownerWordsCheck($),
  }
  const errors: string[] = []
  const created: string[] = []
  // show: the whole tracker on request, changing nothing.
  const show = ops.some((o) => o.op === 'show')
  let rest = ops.filter((o) => o.op !== 'show')
  const before = await loadGoal($)
  const join = rest.find((o) => o.op === 'join_goal')
  if (join) {
    rest = rest.filter((o) => o !== join)
    const id = String(join.goal ?? '')
    if (await $.store.get('goal:' + id)) await $.store.set('session:' + session, id)
    else errors.push(`join_goal: no goal "${id}"`)
  }
  const create = rest.find((o) => o.op === 'create_goal')
  let goal: Goal | null = null
  if (create) {
    const made = applyOps(null, [create], ctx)
    errors.push(...made.errors)
    created.push(...made.created)
    rest = rest.filter((o) => o !== create)
    // Never store or join a goal that was not made.
    if (made.goal?.id) {
      goal = made.goal as Goal
      await $.store.set('goal:' + goal.id, goal)
      await $.store.set('session:' + session, goal.id)
    }
  }
  const id = await goalIdOf($)
  if (rest.length) {
    if (!id) errors.push('there is no goal yet: start with create_goal, or join_goal with an ID')
    else {
      goal = await changeGoal($, id, (g) => {
        const r = applyOps(g, rest, ctx)
        errors.push(...r.errors)
        created.push(...r.created)
        return r.goal as Goal
      })
    }
  } else if (id && !goal && !(show && !join && !create)) {
    goal = await changeGoal($, id, (g) => ({ ...g, updatedAt: ctx.now, updatedBy: session, turnsWithoutUpdate: 0 }))
  }
  await refresh($)
  const after = goal ?? (await loadGoal($))
  // The whole tracker for create_goal, join_goal and show; otherwise only what changed and one line.
  // The tracker as it stands already rides along with each prompt, so it is not echoed every call.
  const whole = show || !!create || !!join
  const changed = whole ? [] : changes(before && before.id === after?.id ? before : null, after)
  const parts = [
    created.length ? `Created: ${created.join(', ')}` : '',
    errors.length ? ['Errors:', ...errors.map((x) => `- ${x}`)].join(NL) : '',
    whole ? summary(after) : [...changed, brief(after)].join(NL),
  ]
  return parts.filter(Boolean).join(NL + NL)
}

const NL = String.fromCharCode(10)

/** Show a session beside this one in split view (the desktop app may ask the owner first). */
/**
 * ▶ on a row: ask this session's agent to take the row up with the owner. A row set by another
 * session belongs with that session, which holds its context, so the agent hands it there. The
 * prompt waits until the agent is idle; plunger itself calls no model.
 */
async function workOn($: any, goal: Goal, rowId: string): Promise<void> {
  const rows = [...goal.yourSteps, ...goal.doneWhen, ...goal.tracks.flatMap((t) => t.rows)]
  const r = rows.find((x) => x.id === rowId)
  if (!r) return
  const here = await $.session.id()
  const by = r.by || goal.sessions?.[0] || goal.updatedBy || ''
  const info = by && by !== here ? ((await $.store.get('info:' + by)) as SeenSession | undefined) : undefined
  await askQuietly($, workLabel(r.id), workPrompt(goal, r, by === here || !by ? null : info ?? { local: '', title: '', link: '' }))
}

/** The prompt ▶ sends: the row, its goal, and where the work belongs. */
function workPrompt(goal: Goal, r: Row, other: SeenSession | null): string {
  const what = `plunger: the owner wants to work on ${r.id} "${r.text}" (goal "${goal.title}", ${goal.id}).`
  if (!other) return `${what} Guide them through it here: say where it stands and what the next step is, and keep its row current.`
  if (!other.local) {
    return `${what} It was set by another session that plunger cannot name. Say so in one line, then guide the owner through it here: where it stands and what the next step is.`
  }
  return `${what} It was set by the session "${other.title}" (${other.local}), which holds its context, so it is handled there: send that session the request with SendMessage (to "${other.local}"), asking it to guide the owner through ${r.id}, and tell the owner in one line where it went. Do not do the work here.`
}

/** A change the owner makes from a pane (tick a step, accept a row, close a goal), on any goal. */
async function ownerChange($: any, goalId: string, ops: Op[]): Promise<void> {
  // No session: the owner's own change neither joins this session to the goal nor marks a row as the agent's.
  const apply = (g: Goal) => applyOps(g, ops, { now: Date.now() }).goal as Goal
  // Draw the change at once, then store it; the wider refresh runs in the background.
  const shown = (g: Goal) => (g.id === goalId ? apply(g) ?? g : g)
  await update($, current, (g) => (g ? shown(g) : g))
  await update($, view, (v) => ({ ...v, goals: v.goals.map(shown) }))
  await changeGoal($, goalId, apply)
  void refresh($).catch(() => {})
}

export const register: Register = (on) => {

  on('session.start', async ($, e, next) => {
    // Clear the diagnostic entries an earlier build kept.
    void Promise.resolve($.store.keys())
      .then((keys: string[]) => Promise.all(keys.filter((k) => k.startsWith('debug:')).map((k) => $.store.delete(k))))
      .catch(() => {})
    await $.command.register({ name: 'plunger', description: 'plunger goal tracker: on (every goal) or on folder|session|section (that view, everywhere), off (everywhere) or off folder|session|section, or status' })
    try {
      // Every tick also checks the switches, so a session switched on from elsewhere (its folder,
      // its sidebar section, all) opens plunger without a reload.
      $.clock.every(REFRESH_MS, () =>
        void checkSwitch($)
          .then(() => refresh($))
          .catch(() => {}),
      )
      await checkSwitch($)
      // A reload after an update keeps plunger on, so the open above asked nothing: check here.
      if (await upgradeSync($)) syncNow($)
      await refresh($)
    } catch {
      // plunger must never disturb the session
    }
    return next(e)
  })

  // /plunger on [folder|session|section] switches it on everywhere; the word chooses what every pane
  // shows: each session's own goal, its folder's goals, or its section's goals (all of them without
  // one). /plunger off switches it off everywhere, /plunger off folder|session|section only there;
  // /plunger alone gives the status. ("all" is still accepted, as earlier versions named it.)
  on('command.run', { command: 'plunger' }, async ($, e) => {
    const [verb = '', rawScope = ''] = String(e.args ?? '').trim().toLowerCase().split(/\s+/)
    const named = rawScope === 'folder' || rawScope === 'session' || rawScope === 'section' || rawScope === 'all'
    const scope: Scope = named ? (rawScope as Scope) : 'all'
    const cwd = await $.session.cwd()
    const sid = await $.session.id()
    const sw = await switchesOf($)
    const section = scope === 'section' ? await sectionOf($).catch(() => '') : ''
    if (scope === 'section' && !section && verb === 'off') {
      return { text: 'This session is in no sidebar section. Use folder or session instead, or no place for everywhere.' }
    }
    const where = { all: 'everywhere', folder: cwd, session: 'this session', section: `the sidebar section "${section}"` }[scope]
    // One place (this folder, session or section) moved to the off list.
    const placeOff = (): Switches => {
      const add = (xs: string[], x: string) => (xs.some((y) => norm(y) === norm(x)) ? xs : [...xs, x])
      const drop = (xs: string[], x: string) => xs.filter((y) => norm(y) !== norm(x))
      const key = scope === 'folder' ? 'folders' : scope === 'session' ? 'sessions' : 'sections'
      const value = scope === 'folder' ? cwd : scope === 'session' ? sid : section
      return { ...sw, off: { ...sw.off, [key]: add(sw.off[key], value) }, on: { ...sw.on, [key]: drop(sw.on[key], value) } } as Switches
    }
    if (verb === 'on') {
      // On everywhere, every earlier on or off for one place cleared; the word sets every pane's view.
      await $.store.set('switches', { all: true, on: NONE(), off: NONE() })
      await $.store.set('view', scope)
      await update($, isOn, () => true)
      await registerTool($)
      await $.ui.open({ id: GOAL_PANE, title: GOAL_TITLE })
      await refresh($)
      const synced = await maybeSync($)
      return { text: `plunger is on everywhere, showing ${SHOWS[scope]}. The goal tracker opens beside the chat${synced ? ' and syncs with this session' : '; it is up to date with this session'}.` }
    }
    if (verb === 'off') {
      // Off everywhere clears every switch; off for one place switches it off there, even under all.
      await $.store.set('switches', scope === 'all' ? { all: false, on: NONE(), off: NONE() } : placeOff())
      const now = await stateHere($)
      await update($, isOn, () => now.on)
      if (!now.on) await closePane($)
      const tail = now.on ? ` It is still on here, switched on ${now.by === 'all' ? 'everywhere' : `for this ${now.by}`}.` : ''
      return { text: `plunger is off ${scope === 'all' ? 'everywhere' : `for ${where}`}. Existing goals are kept.${tail}` }
    }
    const goal = await loadGoal($)
    const now = await stateHere($)
    let synced = false
    if (now.on) {
      await $.ui.open({ id: GOAL_PANE, title: GOAL_TITLE })
      synced = await maybeSync($)
    }
    const by = now.by === 'all' ? 'everywhere' : `for this ${now.by}`
    const shows = now.on ? `, showing ${SHOWS[(await viewHere($)).by || 'all']}` : ''
    const state = now.on ? `on here (switched on ${by}${shows})` : now.by ? `off here (switched off ${by})` : 'off here'
    return {
      text: `plunger is ${state}. ${goal ? `Goal ${goal.id}: ${goal.title}.` : 'No goal in this session.'}${now.on ? (synced ? ' The tracker syncs with this session.' : ' The tracker is up to date with this session.') : ''} Use /plunger on to show every goal, /plunger on folder|session|section to show each session's own folder's, session's or section's goals, and /plunger off (everywhere) or /plunger off folder|session|section.`,
    }
  })




  // Every slash command the owner runs, built-in ones included: a step that names it as what
  // finishes it is ticked, in any open goal. Plain text matching; no model.
  on('command.run', async ($, e, next) => {
    const result = await next(e)
    try {
      const line = `/${e.command} ${e.args ?? ''}`
      const keys = ((await $.store.keys()) as string[]).filter((k) => k.startsWith('goal:'))
      let changed = false
      for (const k of keys) {
        const held = (await $.store.get(k)) as Goal | undefined
        if (!held || commandDone(held, line, { now: Date.now() }) === held) continue
        await changeGoal($, held.id, (g) => {
          const ticked = commandDone(g, line, { now: Date.now() }) as Goal
          return ticked === g ? null : ticked
        })
        changed = true
      }
      if (changed) await refresh($)
    } catch {
      // never disturb the command
    }
    return result
  }).catch(($, e, next) => next(e))

  // The rules sit in the system prompt (steady, so the prompt cache holds).
  on('prompt.compose', async ($, e, next) => {
    const composed = await next(e)
    if (!(await read($, isOn))) return composed
    return { ...composed, sections: [...composed.sections, { id: 'plunger-rules', text: TRACKER_RULES, scope: 'session' }] }
  })

  // The tracker as it stands rides along with each message from the owner.
  on('classic.UserPromptSubmit', async ($, e, next) => {
    const result = await next(e)
    try {
      // plunger's own prompt is a short label; its instructions ride along here, as context the
      // app never draws.
      const prompt = String((e as any).prompt ?? '')
      const label = labelOf(prompt)
      const brief = label ? briefs.get(label) : undefined
      if (label) briefs.delete(label)
      const extra = brief ? [brief] : []
      if (!(await read($, isOn))) return extra.length ? { ...result, additionalContext: [...(result.additionalContext ?? []), ...extra] } : result
      calls = []
      if (!label) await keepPrompt($, prompt)
      // Compact: open rows and done counts only, so it does not grow as the goal matures.
      const text = compact(await loadGoal($))
      return { ...result, additionalContext: [...(result.additionalContext ?? []), ...extra, text] }
    } catch {
      return result
    }
  }).catch(($, e, next) => next(e))

  on('tool.run', { tool: 'mcp__plunger__tracker' }, async ($, e) => {
    const ops = ((e as any).ops ?? []) as Op[]
    try {
      return { result: await runTracker($, ops) }
    } catch (err) {
      return { result: `Error: ${String((err as Error).message)}` }
    }
  }).catch(($, e, next) => next(e))

  // Every tool call of the turn is noted; the agent's task list is mirrored as a track.
  on('tool.call', async ($, e, next) => {
    const result = await next(e)
    try {
      if (!(await read($, isOn))) return result
      calls.push({ tool: e.tool, input: e })
      const items = (e as any).todos ?? (e.tool.endsWith('update_plan') ? (e as any).items : undefined)
      const x = e as any
      // A step update without the list (update_plan's advance, done, start), or the end of a turn.
      const step = Array.isArray(items)
        ? null
        : e.tool.endsWith('update_plan') && (x.advance || x.done || x.start)
          ? { advance: !!x.advance, done: Array.isArray(x.done) ? x.done : [], start: Number(x.start) || 0 }
          : e.tool.endsWith('wrap_up')
            ? { finish: true }
            : null
      if (Array.isArray(items) || step) {
        const id = await goalIdOf($)
        const ctx = { now: Date.now() }
        if (id) await changeGoal($, id, (g) => (step ? stepTasks(g, step, ctx) : mirrorTasks(g, items, ctx)) as Goal)
      }
    } catch {
      // never disturb the tool call
    }
    return result
  }).catch(($, e, next) => next(e))

  // At the end of a turn: ask once for a tracker update when it was missed.
  on('classic.Stop', async ($, e, next) => {
    const result = await next(e)
    try {
      const input = e as any
      if (input.stop_hook_active || !(await read($, isOn))) return result
      const goal = await loadGoal($)
      const nearby = goal ? [] : await nearbyGoals($).catch(() => [])
      const reason = turnCheck(goal, turnFacts(calls, String(input.last_assistant_message ?? '')), nearby)
      return reason ? { ...result, block: reason } : result
    } catch {
      return result
    }
  }).catch(($, e, next) => next(e))

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    if (e.agentId !== undefined) return result
    try {
      if (!(await read($, isOn))) return result
      const facts = turnFacts(calls, e.answer)
      calls = []
      const id = await goalIdOf($)
      // The turn is over: no agent task stays "doing" past it.
      if (id) await changeGoal($, id, (g) => noteTurn(stepTasks(g, { finish: true }, { now: g.updatedAt }), facts) as Goal)
    } catch {
      // the tracker must never disturb the session
    }
    return result
  })

  // Every prompt plunger sends is for the agent, not the owner: its row is drawn as nothing on every
  // surface and in every view, the full transcript view included. A row stored with no origin is
  // known by its label (or, from older versions, its opening words).
  on('ui.render', { component: 'UserMessage' }, ($, e, next) => {
    const p = e.props as { text?: string; origin?: { kind?: string; name?: string } }
    const lines = String(p.text ?? '').split('\n').map((l) => l.trim()).filter(Boolean)
    // The app may put its frame ("The plunger plugin sent a message:") on the first line.
    const body = (/plugin sent a message:?$/.test(lines[0] ?? '') ? lines.slice(1) : lines).join(' ')
    const fromPlunger = p.origin?.kind === 'plugin' && p.origin?.name === 'plunger'
    const unstamped = !p.origin || p.origin.kind === 'unclassified'
    const looksMine = LABEL.test(body) || /^plunger(?: sync:|: the owner wants to work on )/.test(body)
    if (!fromPlunger && !(unstamped && looksMine)) return next(e)
    const { Box } = $.ui.resolve(e)
    return <Box />
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'Pane', requestId: GOAL_PANE }, async ($, e) => {
    const ui = $.ui.resolve(e)
    const goal = await read($, current)
    const v = await read($, view)
    const acts = (g: Goal): Acts => ({ change: (ops: Op[]) => ownerChange($, g.id, ops), work: (rowId: string) => workOn($, g, rowId) })
    const notice = await read($, newer)
    const body = await paneBody()
    if (!notice) return body
    return (
      <ui.Box flexDirection="column" gap="xs">
        <ui.Text size="footnote" color={CHIP.doing}>{notice}</ui.Text>
        {body}
      </ui.Box>
    )
    async function paneBody() {
    if (v.by && v.by !== 'session') return scopeView(ui, v, goal?.id ?? '', await foldsOf($), acts)
    if (!goal) {
      return (
        <ui.Box flexDirection="column">
          <ui.Text dimColor>No goal yet. It appears here once the agent starts work on one.</ui.Text>
        </ui.Box>
      )
    }
    return goalView(
      ui,
      goal,
      await foldsOf($),
      { change: (ops: Op[]) => ownerChange($, goal.id, ops), work: (rowId: string) => workOn($, goal, rowId) },
      v.name || titleOf(goal),
    )
    }
  })
}


/**
 * Drop fold choices made for a track in a state it has since left, so a choice lasts only while that
 * state does: a track folded by hand while doing opens again when, after a pause, work restarts.
 */
async function forgetStaleFolds($: any): Promise<void> {
  const list = await read($, folded)
  if (!list.some((x) => x.includes('/track-'))) return
  const now = new Set<string>()
  for (const g of await allGoals($)) for (const t of g.tracks ?? []) now.add(trackKey(g.id, t))
  const bases = new Set([...now].map((k) => k.replace(/@[a-z]+$/, '')))
  const stale = (x: string) => {
    const k = x.replace(/#open$/, '')
    return k.includes('/track-') && (!/@[a-z]+$/.test(k) || (bases.has(k.replace(/@[a-z]+$/, '')) && !now.has(k)))
  }
  if (list.some(stale)) await update($, folded, (l) => l.filter((x) => !stale(x)))
}

/** Whether a stored fold choice is for this list, in this state or an earlier one of its track. */
const sameList = (x: string, k: string) => {
  const base = (s: string) => s.replace(/#open$/, '').replace(/@[a-z]+$/, '')
  return base(x) === base(k)
}

async function foldsOf($: any) {
  const list = await read($, folded)
  return {
    has: (k: string) => list.includes(k),
    toggle: (k: string) => update($, folded, (l) => (l.includes(k) ? l.filter((x) => x !== k) : [...l, k])),
    /** Whether a list is open: the owner's last choice for it ("<key>" closed, "<key>#open" open), else its default. */
    isOpen: (k: string, byDefault: boolean) => (list.includes(k + '#open') ? true : list.includes(k) ? false : byDefault),
    setOpen: (k: string, open: boolean) =>
      update($, folded, (l) => [...l.filter((x) => !sameList(x, k)), open ? k + '#open' : k]),
    /** Open or close many lists at once (expand all, collapse all). */
    setAll: (ks: string[], open: boolean) =>
      update($, folded, (l) => [...l.filter((x) => !ks.some((k) => sameList(x, k))), ...ks.map((k) => (open ? k + '#open' : k))]),
  }
}

type Folds = Awaited<ReturnType<typeof foldsOf>>

/** One list row, as the app draws its own: a mark, the text, an action at the end; lit under the pointer. */
function line(ui: any, key: string, children: any[]) {
  return (
    // Rows sit one step in from their list's title (under the title's text, past its mark), so the
    // lists read as a tree; the right edge stays where every other line's is.
    <ui.Box key={key} flexDirection="column" paddingLeft={3} paddingRight={1} hover={{ backgroundColor: HOVER }}>
      <ui.Box flexDirection="row" alignItems="center" gap={1}>
        {children}
      </ui.Box>
    </ui.Box>
  )
}


// Completed rows are hidden until the owner asks for them; this key in the fold list shows them.
const SHOW_DONE = 'show-done'

const doneIn = (rows: Row[]) => rows.filter((r) => r.status === 'done').length

/** A list's count of done rows, in grey like every count in the pane. */
function countView(ui: any, rows: Row[]) {
  return <ui.Text size="footnote" tabular dimColor>{`${doneIn(rows)}/${rows.length}`}</ui.Text>
}

/**
 * A section title as the app's sidebar draws one: small, grey, medium weight; the arrow shows only
 * under the pointer, or while the section is folded so it can be found again.
 */
// Every line of the pane keeps the same column free at its right edge, for a count or the ✓, so
// long text ends in "…" at one place on every line, whether that line has a count or not.
const RIGHT = 5

/** The fold arrow after a title: ▾ under the pointer while open, ▸ while folded. */
function foldArrow(ui: any, open: boolean) {
  return open ? (
    <ui.Box display="none" hover={{ display: 'flex' }} flexShrink={0}>
      <ui.Text size="footnote" dimColor>
        ▾
      </ui.Text>
    </ui.Box>
  ) : (
    <ui.Box flexShrink={0}>
      <ui.Text size="footnote" dimColor>
        ▸
      </ui.Text>
    </ui.Box>
  )
}

/**
 * A title that folds its list when pressed: one Button holding the title's Text, kept to the room
 * left of the counts, so a long title ends in "…" there (or is cut there, where a surface's own
 * button does not shorten its text). One Button only: a clear one laid over the text drew a
 * second copy of the title.
 */
function sectionTitle(ui: any, key: string, title: string, open: boolean, toggle: () => unknown, strong = false) {
  return (
    <ui.Box key={`${key}-box`} flexDirection="row" alignItems="center" flexShrink={1} minWidth={0} gap="xs">
      <ui.Box flexShrink={1} minWidth={0} overflow="hidden">
        <ui.Button key={key} plain dimColor={!strong} onPress={toggle}>
          {strong ? (
            <ui.Text weight="semibold" wrap="truncate-end">
              {title}
            </ui.Text>
          ) : (
            <ui.Text size="footnote" weight="medium" wrap="truncate-end">
              {title}
            </ui.Text>
          )}
        </ui.Button>
      </ui.Box>
      {foldArrow(ui, open)}
    </ui.Box>
  )
}

/** A fold header: the arrow and title open and close the list; the right side holds its count. */
function header(ui: any, folds: Folds, foldKey: string, title: string, right: any, byDefault = true, mark: any = null) {
  const open = folds.isOpen(foldKey, byDefault)
  return (
    <ui.Box key={`head-${foldKey}`} flexDirection="row" alignItems="center" gap={1} paddingRight={1}>
      {/* No gap after the mark: the title is a Button, whose own padding gives the same room a row has. */}
      <ui.Box flexDirection="row" alignItems="center" flexGrow={1} flexShrink={1} minWidth={0}>
        {mark}
        {sectionTitle(ui, `fold-${foldKey}`, title, open, () => folds.setOpen(foldKey, !open))}
      </ui.Box>
      <ui.Box width={RIGHT} flexShrink={0} flexDirection="row" justifyContent="flex-end">
        {right}
      </ui.Box>
    </ui.Box>
  )
}

/** A track's status from its rows: done once all are, doing while any is, else not started. */
function trackStatus(rows: Row[]): Status {
  if (rows.length > 0 && rows.every((r) => r.status === 'done')) return 'done'
  // In progress while any row is doing, or once some are done and the rest are not: a started track.
  if (rows.some((r) => r.status === 'doing' || r.status === 'done')) return 'doing'
  return 'to do'
}


/** What the owner can do from the pane, and who works on the goal. */
type Acts = { change: (ops: Op[]) => Promise<void>; work: (rowId: string) => Promise<void> }

/** A row's mark: one dot in the status colour, a tick once done; the same width for every status. */
// Row marks drawn as the app's own task list draws them, all in its grey and of its three kinds: a
// dotted ring while not started (waiting on you included), a turning arc while doing, a filled disc
// with the tick cut out of it once done.
const MARK_COLOR: Record<Status, string> = { 'to do': '#8a8a8a', doing: '#8a8a8a', 'waiting on you': '#8a8a8a', done: '#8a8a8a' }
const svgMark = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16" fill="none">${body}</svg>`
const MARK_SVG: Record<Status, string> = {
  'to do': svgMark(`<circle cx="8" cy="8" r="6" stroke="${MARK_COLOR['to do']}" stroke-width="1.4" stroke-dasharray="2 2.2"/>`),
  doing: svgMark(
    `<circle cx="8" cy="8" r="6" stroke="${MARK_COLOR.doing}" stroke-opacity="0.25" stroke-width="1.6"/>` +
      `<path d="M8 2a6 6 0 0 1 6 6" stroke="${MARK_COLOR.doing}" stroke-width="1.6" stroke-linecap="round">` +
      `<animateTransform attributeName="transform" type="rotate" from="0 8 8" to="360 8 8" dur="0.9s" repeatCount="indefinite"/></path>`,
  ),
  'waiting on you': svgMark(`<circle cx="8" cy="8" r="6" stroke="${MARK_COLOR['waiting on you']}" stroke-width="1.4" stroke-dasharray="2 2.2"/>`),
  done: svgMark(
    // The tick is cut out of the disc, so the pane's own background shows through in either theme.
    `<mask id="t"><rect width="16" height="16" fill="#fff"/>` +
      `<path d="M5 8.2l2 2 4-4.2" stroke="#000" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></mask>` +
      `<circle cx="8" cy="8" r="7" fill="${MARK_COLOR.done}" mask="url(#t)"/>`,
  ),
}

function markView(ui: any, r: Row) {
  return (
    <ui.Box key="mark" width={2} flexShrink={0} alignItems="center" justifyContent="center">
      {ui.Svg ? (
        <ui.Svg source={MARK_SVG[r.status]} alt={r.status} width={14} height={14} />
      ) : r.status === 'to do' ? (
        // A surface with no drawings (the terminal): the dot or tick in the status colour.
        <ui.Text dimColor>{MARK[r.status]}</ui.Text>
      ) : (
        <ui.Text color={CHIP[r.status]}>{MARK[r.status]}</ui.Text>
      )}
    </ui.Box>
  )
}

function rowView(ui: any, r: Row, acts: Acts) {
  // Every row looks the same: its mark and its text. A done row is grey; an open row offers a ✓
  // under the pointer. Evidence and sources are kept for the agent, not drawn.
  const done = r.status === 'done'
  return line(ui, `r-${r.id}`, [
    markView(ui, r),
    <ui.Box key="text" flexGrow={1} flexShrink={1} minWidth={0}>
      <ui.Text size="body" weight="regular" wrap="truncate-end" dimColor={done}>
        {r.text}
      </ui.Text>
    </ui.Box>,
    // Unkeyed, like the ✓ inside it: a key here would make the ✓ show only with the pointer on this column.
    // At least the right column's width, so the counts stay aligned; it widens under the pointer for ▶ ✓.
    <ui.Box minWidth={RIGHT} flexShrink={0} flexDirection="row" justifyContent="flex-end">
      {/* Unkeyed, so its hover belongs to the row (the nearest keyed Box), not to itself. ▶ asks the agent
          to take this row up with the owner; no gap, so only the ✓ button's own padding parts them. The ✓
          toggles: on an open row it marks it done, on a done row it sets it back to to do. */}
      <ui.Box display="none" hover={{ display: 'flex' }} flexDirection="row" alignItems="center">
        {done ? null : iconButton(ui, `work-${r.id}`, 'play', 'Work on this', 'Work on this with the agent', () => acts.work(r.id))}
        {/* Keyed, so its tooltip shows with the pointer on the ✓ alone, as the ▶'s does. */}
        <ui.Box key={`tick-${r.id}-box`}>
          <ui.Button
            key={`tick-${r.id}`}
            label={done ? 'Mark as to do' : 'Mark complete'}
            plain
            dimColor
            // Not returned: the press would wait for the store and show a spinner; the row redraws at once.
            onPress={() => {
              void acts.change([done ? { op: 'update_row', id: r.id, status: 'to do' } : { op: 'update_row', id: r.id, status: 'done', evidence: 'ticked by you' }]).catch(() => {})
            }}
          >
            ✓
          </ui.Button>
          {tip(ui, done ? 'Mark as to do' : 'Mark complete')}
        </ui.Box>
      </ui.Box>
    </ui.Box>,
  ])
}

// The progress bar: a grey fill on a fainter grey track, so both the done and the open part show
// on a light or a dark theme.
const BAR_FILL = 'claude' // the app's own orange
const BAR_TRACK = '#8a8a8a33'

function progress(ui: any, done: number, total: number) {
  const left = total - done
  return (
    <ui.Box key="progress" flexDirection="column" gap="xs" marginBottom="sm">
      <ui.Text size="footnote" dimColor>
        {done} of {total} done
      </ui.Text>
      <ui.Box flexDirection="row" height={0.3} backgroundColor={BAR_TRACK}>
        {done > 0 && <ui.Box flexGrow={done} height={0.3} backgroundColor={BAR_FILL} />}
        {left > 0 && <ui.Box flexGrow={left} height={0.3} />}
      </ui.Box>
    </ui.Box>
  )
}

/** One list: a header line, then its open rows as cards. Lists with no rows are left out. */
/** A goal's title over its rows in a list that holds the rows of several goals. */
function groupTitle(ui: any, key: string, title: string) {
  return (
    <ui.Box key={key} paddingLeft={3} paddingRight={1}>
      <ui.Text size="footnote" weight="medium" dimColor wrap="truncate-end">
        {title}
      </ui.Text>
    </ui.Box>
  )
}

function section(ui: any, folds: Folds, foldKey: string, title: string, rows: Row[], acts: Acts, byDefault: boolean, isTrack = false) {
  if (rows.length === 0) return null
  // An open list with no open steps shows its done ones, so it is never empty.
  const showAll = folds.has(SHOW_DONE)
  const openRows = rows.filter((r) => r.status !== 'done')
  const open = folds.isOpen(foldKey, byDefault)
  const shown = showAll || openRows.length === 0 ? rows : openRows
  // A track carries the mark its rows add up to, as a row does.
  const mark = isTrack ? markView(ui, { id: foldKey, text: title, status: trackStatus(rows) }) : null
  return (
    <ui.Box key={foldKey} flexDirection="column" gap="xs">
      {header(ui, folds, foldKey, title, countView(ui, rows), byDefault, mark)}
      {open && shown.flatMap((r, i) => {
        // Rows of several goals in one list carry their goal's title: it heads each goal's rows.
        const group = (r as Row & { group?: string }).group
        const head = group && group !== (shown[i - 1] as Row & { group?: string } | undefined)?.group
        return head ? [groupTitle(ui, `${foldKey}-group-${i}`, group), rowView(ui, r, acts)] : [rowView(ui, r, acts)]
      })}
    </ui.Box>
  )
}

// Small line icons in the app's own style (Lucide outlines, as the desktop app draws its icons), in
// the same grey as other quiet controls.
const ICON_GREY = '#8a8a8a'
const ICON: Record<string, string> = {
  eye: '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>',
  'eye-off':
    '<path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/>',
  expand: '<path d="m7 15 5 5 5-5"/><path d="m7 9 5-5 5 5"/>',
  collapse: '<path d="m7 20 5-5 5 5"/><path d="m7 4 5 5 5-5"/>',
  play: '<polygon points="6 3 20 12 6 21 6 3"/>',
}
const svgOf = (name: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="${ICON_GREY}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICON[name]}</svg>`

/**
 * An icon you press. A Button holds only text, so the icon is drawn and a label-less Button lies
 * over it, taking the press (and the app's own hover and focus).
 */
function iconButton(ui: any, key: string, name: string, alt: string, hint: string, onPress: () => unknown) {
  return (
    <ui.Box key={`${key}-icon`} width={2} height={1} alignItems="center" justifyContent="center">
      <ui.Svg source={svgOf(name)} alt={alt} width={14} height={14} />
      <ui.Box position="absolute" top={0} left={0} right={0} bottom={0}>
        <ui.Button key={key} label={alt} plain onPress={onPress}>
          {'\u2002\u2002'}
        </ui.Button>
      </ui.Box>
      {tip(ui, hint)}
    </ui.Box>
  )
}

function showDone(ui: any, folds: Folds) {
  const shown = folds.has(SHOW_DONE)
  return iconButton(ui, 'show-done', shown ? 'eye' : 'eye-off', shown ? 'Hide completed' : 'Show completed', 'Show / hide completed', () => folds.toggle(SHOW_DONE))
}

/**
 * A tooltip: a small card under an icon, shown while the pointer is on the icon's keyed Box.
 * Dark grey with light text in either theme, as the app's own tooltips are.
 */
const TIP_BG = '#2b2b29'
const TIP_TEXT = '#f0efeb'

function tip(ui: any, text: string, at: { left?: number; right?: number } = { right: 0 }) {
  return (
    <ui.Box position="absolute" top={1.3} {...at} width={Math.min(text.length + 2, 36)} paddingX={1} backgroundColor={TIP_BG} display="none" hover={{ display: 'flex' }}>
      <ui.Text size="footnote" color={TIP_TEXT} wrap="wrap">
        {text}
      </ui.Text>
    </ui.Box>
  )
}

/** Expand every list, or collapse them all once all are open. */
function foldAll(ui: any, folds: Folds, lists: [string, boolean][]) {
  const allOpen = lists.every(([k, byDefault]) => folds.isOpen(k, byDefault))
  const keys = lists.map(([k]) => k)
  return iconButton(ui, 'fold-all', allOpen ? 'collapse' : 'expand', allOpen ? 'Collapse all' : 'Expand all', 'Collapse / expand all', () => folds.setAll(keys, !allOpen))
}

/** The pane's title: the goal's sidebar section, or its folder when it is in none. */
function titleOf(goal: Goal): string {
  const folder = goal.folder.replace(/\\/g, '/').split('/').filter(Boolean).pop() ?? ''
  return goal.section || folder
}

type List = [string, string, Row[], boolean]

/**
 * A track's fold key carries its state (doing, done or idle), so a fold set by hand holds only
 * while that state lasts: when work starts, stops or completes, the track follows its default again
 * (open while doing, folded otherwise).
 */
const trackKey = (goalId: string, t: { id: string; rows: Row[] }) => {
  const state = trackStatus(t.rows)
  return `${goalId}/track-${t.id}@${state === 'to do' ? 'idle' : state}`
}
const rowsOf = (goal: Goal) => [...goal.yourSteps, ...goal.doneWhen, ...goal.tracks.flatMap((t) => t.rows)]

/** A goal's lists, keyed under its ID: Your steps, then Done when, both open at first; then the tracks, open at first only while one of their rows is doing. */
function listsOf(goal: Goal): List[] {
  const key = (k: string) => `${goal.id}/${k}`
  return [
    [key('your-steps'), 'Your steps', goal.yourSteps, true],
    [key('done-when'), 'Done when', goal.doneWhen, true],
    ...goal.tracks.map((t): List => [trackKey(goal.id, t), t.title, rowsInOrder(t), trackStatus(t.rows) === 'doing']),
  ]
}
const foldable = (lists: List[]) => lists.filter(([, , rows]) => rows.length > 0).map(([k, , , d]) => [k, d] as [string, boolean])

/** The pane's top: a title with the three icons, the progress, and the stale note. */
function topView(ui: any, title: string, rows: Row[], folds: Folds, folding: [string, boolean][], stale: boolean) {
  return (
    <ui.Box key="top" flexDirection="column" gap="xs">
      <ui.Box flexDirection="row" justifyContent="space-between" alignItems="center" gap={1}>
        <ui.Box flexShrink={1}>
          <ui.Text weight="semibold" wrap="truncate-end">
            {title}
          </ui.Text>
        </ui.Box>
        <ui.Box flexDirection="row" alignItems="center" gap="xs" flexShrink={0}>
          {showDone(ui, folds)}
          {foldAll(ui, folds, folding)}
        </ui.Box>
      </ui.Box>
      {progress(ui, doneIn(rows), rows.length)}
      {stale ? <ui.Text size="footnote" color={CHIP.doing}>No tracker update for a day</ui.Text> : null}
    </ui.Box>
  )
}

/** The session view: this session's goal alone. */
function goalView(ui: any, goal: Goal, folds: Folds, acts: Acts, title = titleOf(goal)) {
  const lists = listsOf(goal)
  return (
    <ui.Box flexDirection="column" gap={1}>
      {topView(ui, title, rowsOf(goal), folds, foldable(lists), isStale(goal))}
      {lists.flatMap(([k, title, rows, d], i) => {
        const drawn = section(ui, folds, k, title, rows, acts, d, k.includes('/track-'))
        // The orange wave parts Your steps and Done when from the tracks below them.
        const lastTop = !k.includes('/track-') && (lists[i + 1]?.[0] ?? '').includes('/track-')
        return lastTop ? [drawn, wave(ui, 'top')] : [drawn]
      })}
    </ui.Box>
  )
}

// A thin wavy line in the app's orange between goals, as the app marks what is new. Drawn wider
// than any pane and cut at the pane's edge, so the wave keeps its size at every width.
const WAVE_ORANGE = '#d97757'
const WAVE_W = 1600
const WAVE_SVG =
  `<svg xmlns="http://www.w3.org/2000/svg" width="${WAVE_W}" height="6" viewBox="0 0 ${WAVE_W} 6">` +
  `<path d="M0 3 q2 -2.5 4 0${' t4 0'.repeat(WAVE_W / 4 - 1)}" fill="none" stroke="${WAVE_ORANGE}" stroke-width="1.2" stroke-linecap="round"/></svg>`
function wave(ui: any, id: string) {
  return (
    <ui.Box key={`wave-${id}`} overflow="hidden" height={0.6}>
      <ui.Svg source={WAVE_SVG} alt="" width={WAVE_W} height={6} />
    </ui.Box>
  )
}

// Rows of several goals in one pane: each row's ID carries its goal's, so no two rows share a key,
// and a press on one goes back to its own goal under its own ID.
// Each row also carries the title of the session that set it, shown under the pointer.
const tag = (g: Goal, rows: Row[]) => rows.map((r) => ({ ...r, id: `${g.id}~${r.id}` }))
function routed(acts: (g: Goal) => Acts, goals: Goal[]): Acts {
  return {
    change: async (ops: Op[]) => {
      for (const op of ops) {
        const [gid, id] = String((op as any).id ?? '').split('~')
        const g = goals.find((x) => x.id === gid)
        if (g) await acts(g).change([{ ...op, id } as Op])
      }
    },
    work: async (tagged: string) => {
      const [gid, id] = tagged.split('~')
      const g = goals.find((x) => x.id === gid)
      if (g) await acts(g).work(id ?? "")
    },
  }
}

/**
 * The section, folder and all views: Your steps of every goal on top, then each open goal with its
 * tracks (this session's first and open, the others folded to their title), then Done when of
 * every goal. A thin wavy orange line parts each of these from the next. The top counts every step.
 */
function scopeView(ui: any, v: View, mine: string, folds: Folds, acts: (g: Goal) => Acts) {
  const scope = v.by === 'all' ? 'everywhere' : `this ${v.by}`
  if (v.goals.length === 0) {
    return (
      <ui.Box flexDirection="column" gap="xs">
        <ui.Text weight="semibold">{v.name}</ui.Text>
        <ui.Text dimColor>No goals {v.by === 'all' ? 'yet' : `in ${scope} yet`}. They appear here once an agent starts work on one.</ui.Text>
      </ui.Box>
    )
  }
  // One goal here: drawn as a session's own goal is, with no goal title and no waves.
  if (v.goals.length === 1) return goalView(ui, v.goals[0], folds, acts(v.goals[0]), v.name)
  const all = routed(acts, v.goals)
  // Closed goals are listed below, folded; their rows stay out of the shared lists and the count.
  const live = v.goals.filter((g) => !g.closedAt)
  const steps = live.flatMap((g) => tag(g, g.yourSteps))
  // Done when of several goals: one list, each goal's rows under its title.
  const ends = live.flatMap((g) => tag(g, g.doneWhen).map((r) => ({ ...r, group: g.title })))
  const tracksOf = (g: Goal): List[] => g.tracks.map((t): List => [trackKey(g.id, t), t.title, tag(g, rowsInOrder(t)), trackStatus(t.rows) === 'doing'])
  const folding: [string, boolean][] = [
    ...(steps.length ? [['scope/your-steps', true] as [string, boolean]] : []),
    ...(ends.length ? [['scope/done-when', true] as [string, boolean]] : []),
    ...v.goals.flatMap((g) => [[`${g.id}/goal`, g.id === mine && !g.closedAt] as [string, boolean], ...foldable(tracksOf(g))]),
  ]
  return (
    <ui.Box flexDirection="column" gap={1}>
      {topView(ui, v.name, live.flatMap(rowsOf), folds, folding, false)}
      {section(ui, folds, 'scope/your-steps', 'Your steps', steps, all, true)}
      {section(ui, folds, 'scope/done-when', 'Done when', ends, all, true)}
      {wave(ui, 'top')}
      {v.goals.map((g, i) => {
        const key = `${g.id}/goal`
        const open = folds.isOpen(key, g.id === mine && !g.closedAt)
        return (
          <ui.Box key={`goal-${g.id}`} flexDirection="column" gap={1}>
            <ui.Box key={`head-${key}`} flexDirection="row" alignItems="center" gap={1} paddingRight={1}>
              <ui.Box flexDirection="row" flexGrow={1} flexShrink={1} minWidth={0}>
                {sectionTitle(ui, `fold-${key}`, g.closedAt ? `${g.title} (closed)` : g.title, open, () => folds.setOpen(key, !open), true)}
              </ui.Box>
              <ui.Box width={RIGHT} flexShrink={0} />
            </ui.Box>
            {open && isStale(g) ? <ui.Text size="footnote" color={CHIP.doing}>No tracker update for a day</ui.Text> : null}
            {open && tracksOf(g).map(([k, title, rows, d]) => section(ui, folds, k, title, rows, all, d, true))}
            {i < v.goals.length - 1 ? wave(ui, g.id) : null}
          </ui.Box>
        )
      })}
    </ui.Box>
  )
}
