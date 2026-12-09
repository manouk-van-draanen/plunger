import { expect, test } from 'claude-code/testing'
import { VERSION } from './lib/version.mjs'

const PANE = {
  plugin: 'plunger',
  component: 'Pane',
  requestId: 'plunger-goal',
  props: { title: 'Goal', isFocused: false, bodyColumns: 70, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const

function engine(on: any, folders: string[] = [], section = '') {
  const store = new Map<string, { value: unknown; version: number }>()
  store.set('switches', { value: { all: false, on: { folders, sessions: [], sections: [] }, off: { folders: [], sessions: [], sections: [] } }, version: 1 })
  on('command.register', () => ({ value: { command: 'x' } }))
  on('tool.register', () => ({ value: { tool: 'mcp__plunger__tracker' } }))
  const titles: string[] = []
  ;(store as any).titles = titles
  on('ui.open', (_: unknown, e: any) => {
    titles.push(e.title)
    ;(store as any).panes?.set(e.id, e.title)
    return { value: { isPlaced: true } }
  })
  const closed: string[] = []
  ;(store as any).closed = closed
  // The engine's list of open panes: what ui.open opened and ui.close has not closed.
  const panes = new Map<string, string>()
  ;(store as any).panes = panes
  on('ui.close', (_: unknown, e: any) => {
    closed.push(e.id)
    panes.delete(e.id)
    return { value: undefined }
  })
  on('ui.panes', () => ({ value: [...panes].map(([id, title]) => ({ id, title })) }))
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 'sess-1' }))
  on('session.cwd', () => ({ value: (store as any).cwd ?? 'C:/Git/demo' }))
  // The session's messages: a test sets (store as any).messages.
  on('session.messages', () => ({ value: (store as any).messages ?? [] }))
  on('clock.every', () => ({ value: undefined }))
  on('store.keys', () => ({ value: [...store.keys()] }))
  on('store.get', (_: unknown, e: any) => {
    const held = store.get(e.key)
    return { value: held?.value, version: held?.version ?? 0 }
  })
  on('store.set', (_: unknown, e: any) => {
    const held = store.get(e.key)
    const version = held?.version ?? 0
    const ifVersion = e.options?.ifVersion ?? e.ifVersion
    if (ifVersion !== undefined && ifVersion !== version) return { value: { isSet: false, version } }
    store.set(e.key, { value: e.value, version: version + 1 })
    return { value: { isSet: true, version: version + 1 } }
  })
  const opened: string[] = []
  ;(store as any).opened = opened
  on('tool.call', (_: unknown, e: any) => {
    if (String(e.tool).endsWith('open_session_in')) opened.push(e.session_id)
    if (section && String(e.tool).endsWith('get_session')) return { result: { sessionId: 'local_x', title: 'T', group: { id: 'g1', name: section } } }
    return { result: { ok: true, tool: e.tool } }
  })
  on('turn.complete', () => ({ text: '' }))
  on('command.run', () => ({ text: '' }))
  on('classic.Stop', () => ({}))
  on('classic.UserPromptSubmit', () => ({}))
  return store
}

const start = ($: any) => $.session.start({ cwd: 'C:/Git/demo', surface: 'desktop', isInteractive: true })

/** Switch Plunger on for one kind of place only (the test session is sess-1 in C:/Git/demo). */
function switchOn(store: Map<string, any>, kind: 'sessions' | 'folders' | 'sections' | 'all', values: string[] = []) {
  const none = { folders: [], sessions: [], sections: [] }
  const on = kind === 'all' ? none : { ...none, [kind]: values }
  store.set('switches', { value: { all: kind === 'all', on, off: none }, version: 9 })
}

const CREATE = {
  op: 'create_goal',
  title: 'Ship the demo',
  now: 'Writing tests.',
  doneWhen: ['Tests pass', 'User tried it'],
  tracks: [{ title: 'Build', rows: ['Write tests', 'Write code'] }],
  yourSteps: ['Try the demo'],
}

test('switches: on is everywhere, its word picks the view; plain off is off everywhere; off for one place wins', async ($, on) => {
  const store = engine(on)
  const sent: string[] = []
  on('prompt.submit', async (_: unknown, e: any) => {
    // As in a session: the prompt shows only Plunger's label; the instructions ride along as context.
    const r: any = await $.classic.UserPromptSubmit({ hook_event_name: 'UserPromptSubmit', prompt: e.text } as any)
    expect(e.text).toMatch(/^Plunger: (sync the tracker|work on [A-Za-z0-9.]+)$/)
    sent.push([e.text, ...(r?.additionalContext ?? [])].join(' | '))
    return { text: e.text }
  })
  ;(store as any).messages = [{ role: 'assistant', text: '', toolUses: [{ tool: 'Edit', input: {} }] }]
  await start($)
  const sw = () => store.get('switches')?.value as any
  const view = () => store.get('view')?.value
  const status = async () => (await $.command.run({ command: 'plunger', args: '' } as any)).text
  const everywhere = { all: true, on: { folders: [], sessions: [], sections: [] }, off: { folders: [], sessions: [], sections: [] } }
  expect(await status()).toContain('off here')
  // Plain on: on everywhere, every goal shown.
  await $.command.run({ command: 'plunger', args: 'on' } as any)
  expect([sw(), view()]).toEqual([everywhere, 'all'])
  expect(await status()).toContain('switched on everywhere, showing every open goal')
  // On with a place: still on everywhere; the place picks what every pane shows.
  expect((await $.command.run({ command: 'plunger', args: 'on folder' } as any)).text).toContain("on everywhere, showing each session's folder goals")
  expect([sw(), view()]).toEqual([everywhere, 'folder'])
  await $.command.run({ command: 'plunger', args: 'on session' } as any)
  expect(await status()).toContain("showing each session's own goal")
  // The section view, in a session with no section: its folder's goals.
  await $.command.run({ command: 'plunger', args: 'on section' } as any)
  expect(view()).toBe('section')
  expect(await status()).toContain("showing each session's folder goals")
  // Plain off: off everywhere, every switch cleared.
  expect((await $.command.run({ command: 'plunger', args: 'off' } as any)).text).toContain('off everywhere')
  expect(sw()).toEqual({ ...everywhere, all: false })
  expect(await status()).toContain('off here')
  // On everywhere, then off for this folder only: off here, still on everywhere.
  await $.command.run({ command: 'plunger', args: 'on' } as any)
  await $.command.run({ command: 'plunger', args: 'off folder' } as any)
  expect(sw().all).toBe(true)
  expect(sw().off.folders).toEqual(['C:/Git/demo'])
  expect(await status()).toContain('switched off for this folder')
  // On again clears that off.
  await $.command.run({ command: 'plunger', args: 'on session' } as any)
  expect(await status()).toContain('switched on everywhere')
  expect((await $.command.run({ command: 'plunger', args: 'off section' } as any)).text).toContain('no sidebar section')
  await new Promise((done) => setTimeout(done, 20))
  expect(sent.some((x) => x.includes('Plunger: sync'))).toBe(true)
  // The sync also checks the layout against the rules, and rebuilds it when it does not follow them.
  expect(sent.some((x) => x.includes('check its layout against the tracker rules'))).toBe(true)
  expect(sent.some((x) => x.includes("tracks out of the plan's order"))).toBe(true)
})

test('the tracker tool creates a goal and the pane shows it', async ($, on) => {
  switchOn(engine(on), 'sessions', ['sess-1'])
  await start($)
  const ran = await $.tool.call({ tool: 'mcp__plunger__tracker', ops: [CREATE] } as any)
  expect(JSON.stringify(ran)).toContain('Ship the demo')

  const bare = await $.tool.call({ tool: 'mcp__plunger__tracker', ops: [{ op: 'update_row', id: 'D1', status: 'done' }] } as any)
  expect(JSON.stringify(bare)).toContain('needs evidence')
  const upd = await $.tool.call({ tool: 'mcp__plunger__tracker', ops: [{ op: 'update_row', id: 'D1', status: 'done', evidence: 'demo test passes' }, { op: 'update_row', id: 'Y1', status: 'waiting on you' }] } as any)
  expect(JSON.stringify(upd)).toContain('D1 [done]')

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  // The title is the folder (the default grouping); every list shows its count.
  expect((await ui.find({ type: 'Text', text: /^demo$/ }))?.text).toBe('demo')
  expect(await ui.find({ type: 'Text', text: /^Ship the demo$/ })).toBeUndefined()
  expect((await ui.find({ type: 'Text', text: /^1\/2$/ }))?.text).toBe('1/2')
  expect((await ui.find({ type: 'Text', text: /^0\/1$/ }))?.text).toBe('0/1')
  // Total progress: 1 of 5 rows (2 done when, 1 your step, 2 track rows) is done.
  expect((await ui.find({ type: 'Text', text: /of 5 done/ }))?.text).toBe('1 of 5 done')
  // No legend: rows carry a colour, and no status word shows anywhere.
  expect(await ui.find({ text: /Legend/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /^(waiting on you|to do|doing|done)$/ })).toBeUndefined()
  expect((await ui.find({ type: 'Text', text: /^Try the demo$/ }))?.text).toBe('Try the demo')
  // Completed rows are hidden until asked for.
  expect(await ui.find({ type: 'Text', text: /^Tests pass$/ })).toBeUndefined()
  await ui.press({ key: 'show-done' })
  expect((await ui.find({ type: 'Text', text: /^Tests pass$/ }))?.text).toBe('Tests pass')
  await ui.unmount()
})

test('a section folds and unfolds', async ($, on) => {
  switchOn(engine(on), 'sessions', ['sess-1'])
  await start($)
  const ran = await $.tool.call({ tool: 'mcp__plunger__tracker', ops: [CREATE] } as any)
  const id = /goal (g-[a-z0-9]+)/.exec(JSON.stringify(ran))![1]
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /^Try the demo$/ })).toBeDefined()
  await ui.press({ key: `fold-${id}/your-steps` })
  expect(await ui.find({ type: 'Text', text: /^Try the demo$/ })).toBeUndefined()
  await ui.press({ key: `fold-${id}/your-steps` })
  expect(await ui.find({ type: 'Text', text: /^Try the demo$/ })).toBeDefined()
  await ui.unmount()
})

test('Your steps and Done when start open, Done when under Your steps; tracks start folded; expand all opens them', async ($, on) => {
  switchOn(engine(on), 'sessions', ['sess-1'])
  await start($)
  const ran = await $.tool.call({ tool: 'mcp__plunger__tracker', ops: [CREATE] } as any)
  const id = /goal (g-[a-z0-9]+)/.exec(JSON.stringify(ran))![1]
  await $.tool.call({ tool: 'mcp__plunger__tracker', ops: [{ op: 'update_row', id: 'Y1', status: 'done' }] } as any)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  // Your steps is open even when all done: its done steps show, so it is never empty.
  expect((await ui.find({ type: 'Text', text: /^Try the demo$/ }))?.text).toBe('Try the demo')
  expect((await ui.find({ type: 'Text', text: /^Tests pass$/ }))?.text).toBe('Tests pass')
  expect(await ui.find({ type: 'Text', text: /^Write tests$/ })).toBeUndefined()
  const texts = (await ui.findAll({ type: 'Text' })).map((t: any) => t.text)
  expect(texts.indexOf('Done when')).toBeGreaterThan(texts.indexOf('Your steps'))
  expect(texts.indexOf('Done when')).toBeLessThan(texts.indexOf('Build'))
  await ui.press({ key: 'fold-all' })
  expect((await ui.find({ type: 'Text', text: /^Write tests$/ }))?.text).toBe('Write tests')
  await ui.press({ key: 'fold-all' })
  expect(await ui.find({ type: 'Text', text: /^Tests pass$/ })).toBeUndefined()
  await ui.press({ key: `fold-${id}/your-steps` })
  expect((await ui.find({ type: 'Text', text: /^Try the demo$/ }))?.text).toBe('Try the demo')
  await ui.unmount()
})

test('a step update moves the Agent tasks track on', async ($, on) => {
  const store = engine(on, ['C:/Git/demo'])
  await start($)
  const ran = await $.tool.call({ tool: 'mcp__plunger__tracker', ops: [CREATE] } as any)
  const id = /goal (g-[a-z0-9]+)/.exec(JSON.stringify(ran))![1]
  const plan = 'mcp__ccd_turn__update_plan'
  await $.tool.call({ tool: plan, items: [{ content: 'a', status: 'in_progress' }, { content: 'b', status: 'pending' }] } as any)
  await $.tool.call({ tool: plan, advance: true } as any)
  const rows = () => (store.get('goal:' + id)!.value as any).tracks.find((t: any) => t.id === 'tasks').rows.map((r: any) => r.status)
  expect(rows()).toEqual(['done', 'doing'])
  await $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'x' } as any)
  expect(rows()).toEqual(['done', 'done'])
})

test('an open row offers a ✓ that marks it done; the dot itself does nothing', async ($, on) => {
  const store = engine(on)
  switchOn(store, 'sessions', ['sess-1'])
  await start($)
  const ran = await $.tool.call({ tool: 'mcp__plunger__tracker', ops: [CREATE] } as any)
  const id = /goal (g-[a-z0-9]+)/.exec(JSON.stringify(ran))![1]
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  // Marks are drawn as the app's task list draws them: a dashed ring, a turning arc, a ticked disc.
  const marks = (await ui.findAll({ type: 'Svg' })).filter((m: any) => /stroke-dasharray|animateTransform|M5 8.2/.test(m.props?.source ?? ''))
  expect(marks.length).toBeGreaterThan(0)
  await ui.press({ key: 'tick-D1' })
  const d1 = (store.get('goal:' + id)!.value as any).doneWhen[0]
  expect([d1.status, d1.evidence]).toEqual(['done', 'ticked by you'])
  await ui.unmount()
})

test('the same ✓ on a done row sets it back to to do, without its evidence', async ($, on) => {
  const store = engine(on)
  switchOn(store, 'sessions', ['sess-1'])
  await start($)
  const ran = await $.tool.call({ tool: 'mcp__plunger__tracker', ops: [CREATE] } as any)
  const id = /goal (g-[a-z0-9]+)/.exec(JSON.stringify(ran))![1]
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'tick-D1' })
  // Done rows are hidden at first; show them to reach the done row's ✓.
  await ui.press({ key: 'show-done' })
  const tick = await ui.find({ key: 'tick-D1' })
  expect(tick?.props?.label).toBe('Mark as to do')
  expect(await ui.find({ key: 'work-D1' })).toBeUndefined()
  await ui.press({ key: 'tick-D1' })
  const d1 = (store.get('goal:' + id)!.value as any).doneWhen[0]
  expect([d1.status, d1.evidence]).toEqual(['to do', undefined])
  await ui.unmount()
})

test('the Goal pane shows no session entries and no Close goal button', async ($, on) => {
  engine(on, ['C:/Git/demo'])
  await start($)
  await $.tool.call({ tool: 'mcp__plunger__tracker', ops: [CREATE, { op: 'update_row', id: 'D1', status: 'done', evidence: 'x' }, { op: 'update_row', id: 'D2', status: 'done', evidence: 'y' }] } as any)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ key: 'close' })).toBeUndefined()
  expect(await ui.find({ key: 'reopen' })).toBeUndefined()
  expect(await ui.find({ key: 'open-sess-1' })).toBeUndefined()
  await ui.unmount()
})

test('the turn-end check asks once for a missed update, and never twice', async ($, on) => {
  engine(on, ['C:/Git/demo'])
  await start($)
  await $.tool.call({ tool: 'mcp__plunger__tracker', ops: [CREATE] } as any)
  await $.turn.complete({ answer: 'ok', durationMs: 1, isAborted: false, turnId: 't1', reason: 'completed' } as any)

  await $.tool.call({ tool: 'Edit', file_path: 'C:/Git/demo/a.txt', old_string: 'a', new_string: 'b' } as any)
  const first = await $.classic.Stop({ hook_event_name: 'Stop', stop_hook_active: false, last_assistant_message: 'Edited a.txt.' } as any)
  expect(first.block).toContain('tracker was not updated')

  const second = await $.classic.Stop({ hook_event_name: 'Stop', stop_hook_active: true, last_assistant_message: 'Edited a.txt.' } as any)
  expect(second.block).toBeUndefined()
})

test('a session with no goal is told the open goals of its section, to join one', async ($, on) => {
  const store = engine(on, ['C:/Git/demo'], 'Demo')
  const goal = (id: string, title: string, section: string, closedAt?: number) =>
    store.set('goal:' + id, { value: { id, title, section, folder: 'C:/Elsewhere', closedAt, updatedAt: 1, tracks: [], doneWhen: [], yourSteps: [] }, version: 1 })
  goal('g-search', 'Search milestone', 'demo')
  goal('g-other', 'Other work', 'OTHER')
  goal('g-old', 'Closed work', 'Demo', 5)
  // The session already did work, so opening Plunger asks for a sync.
  ;(store as any).messages = [{ role: 'assistant', text: '', toolUses: [{ tool: 'Edit', input: {} }] }]
  const sent: string[] = []
  on('prompt.submit', async (_: unknown, e: any) => {
    const r: any = await $.classic.UserPromptSubmit({ hook_event_name: 'UserPromptSubmit', prompt: e.text } as any)
    sent.push([e.text, ...(r?.additionalContext ?? [])].join(' | '))
    return { text: e.text }
  })
  await start($)
  await new Promise((done) => setTimeout(done, 20))
  expect(sent[0]).toContain('g-search "Search milestone"')

  await $.tool.call({ tool: 'Edit', file_path: 'C:/Git/demo/a.txt', old_string: 'a', new_string: 'b' } as any)
  const r = await $.classic.Stop({ hook_event_name: 'Stop', stop_hook_active: false, last_assistant_message: 'Edited a.txt.' } as any)
  expect(r.block).toContain('join_goal')
  expect(r.block).toContain('g-search "Search milestone"')
  expect(r.block).not.toContain('g-other')
  expect(r.block).not.toContain('g-old')
})

test('nothing happens in a folder that is off', async ($, on) => {
  const store = engine(on, [])
  await start($)
  await $.tool.call({ tool: 'Edit', file_path: 'x', old_string: 'a', new_string: 'b' } as any)
  const r = await $.classic.Stop({ hook_event_name: 'Stop', stop_hook_active: false, last_assistant_message: 'done' } as any)
  expect(r.block).toBeUndefined()
  expect([...store.keys()].some((k) => k.startsWith('goal:'))).toBe(false)
})

test('the end of a turn leaves no agent task doing', async ($, on) => {
  const store = engine(on, ['C:/Git/demo'])
  await start($)
  const ran = await $.tool.call({ tool: 'mcp__plunger__tracker', ops: [CREATE] } as any)
  const id = /goal (g-[a-z0-9]+)/.exec(JSON.stringify(ran))![1]
  await $.tool.call({ tool: 'TodoWrite', todos: [{ content: 'a', status: 'in_progress' }] } as any)
  await $.turn.complete({ answer: 'ok', durationMs: 1, isAborted: false, turnId: 't2', reason: 'completed' } as any)
  const tasks = (store.get('goal:' + id)!.value as any).tracks.find((t: any) => t.id === 'tasks').rows
  expect(tasks.map((r: any) => r.status)).toEqual(['done'])
})

test('the Goal pane draws in the terminal too', async ($, on) => {
  engine(on, ['C:/Git/demo'])
  await start($)
  await $.tool.call({ tool: 'mcp__plunger__tracker', ops: [CREATE] } as any)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' } as any)
  expect((await ui.find({ type: 'Text', text: /^Try the demo$/ }))?.text).toBe('Try the demo')
  await ui.unmount()
})

test('running the slash command a step names ticks it', async ($, on) => {
  const store = engine(on, ['C:/Git/demo'])
  await start($)
  const ran = await $.tool.call({
    tool: 'mcp__plunger__tracker',
    ops: [{ op: 'create_goal', title: 'Tidy up', yourSteps: [{ text: 'Uninstall the trial', command: '/plugin uninstall trial@market' }] }],
  } as any)
  const id = /goal (g-[a-z0-9]+)/.exec(JSON.stringify(ran))![1]
  await $.command.run({ command: 'plugin', args: 'list' } as any)
  expect((store.get('goal:' + id)!.value as any).yourSteps[0].status).toBe('to do')
  await $.command.run({ command: 'plugin', args: 'uninstall trial@market' } as any)
  const y1 = (store.get('goal:' + id)!.value as any).yourSteps[0]
  expect([y1.status, y1.evidence]).toEqual(['done', 'you ran /plugin uninstall trial@market'])
})

test('the title, progress and Show completed sit at the top, and nothing hijacks scrolling', async ($, on) => {
  engine(on, ['C:/Git/demo'])
  const moved: number[] = []
  on('ui.scroll', (_: unknown, e: any) => {
    moved.push(e.offset)
    return {}
  })
  await start($)
  await $.tool.call({ tool: 'mcp__plunger__tracker', ops: [CREATE] } as any)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const texts = (await ui.findAll({ type: 'Text' })).map((t: any) => t.text)
  expect(texts.indexOf('demo')).toBeLessThan(texts.findIndex((t: string) => /Your steps/.test(t)))
  expect(await ui.find({ key: 'show-done' })).toBeDefined()
  await ($ as any).ui.scroll({ component: 'Pane', requestId: 'plunger-goal', offset: 5, by: 5, bodyRows: 8, contentRows: 40, origin: { kind: 'person' } })
  expect(moved).toEqual([5])
  await ui.unmount()
})

test('a sync is asked only when the tracker is behind: never for a reload or a toggle alone', async ($, on) => {
  const store = engine(on, ['C:/Git/demo'])
  const sent: string[] = []
  on('prompt.submit', async (_: unknown, e: any) => {
    // As in a session: the prompt shows only Plunger's label; the instructions ride along as context.
    const r: any = await $.classic.UserPromptSubmit({ hook_event_name: 'UserPromptSubmit', prompt: e.text } as any)
    expect(e.text).toMatch(/^Plunger: (sync the tracker|work on [A-Za-z0-9.]+)$/)
    sent.push([e.text, ...(r?.additionalContext ?? [])].join(' | '))
    return { text: e.text }
  })
  const settle = () => new Promise((done) => setTimeout(done, 20))
  const msgs = (store as any)
  const call = (...tools: string[]) => ({ role: 'assistant', text: '', toolUses: tools.map((tool) => ({ tool, input: {} })) })
  // Opened in a session that only read files: nothing to sync.
  msgs.messages = [call('Read', 'Grep')]
  await start($)
  await settle()
  expect(sent).toEqual([])
  // The session did work with no tracker update since: /plunger asks for a sync, and says so.
  msgs.messages = [call('Read'), call('Edit')]
  expect((await $.command.run({ command: 'plunger', args: '' } as any)).text).toContain('syncs')
  await settle()
  expect(sent.length).toBe(1)
  // The agent updated the tracker: a reload, /plunger and /plunger on ask nothing.
  msgs.messages = [call('Edit'), call('mcp__plunger__tracker')]
  await start($)
  const status = (await $.command.run({ command: 'plunger', args: '' } as any)).text
  expect(status).toContain('up to date')
  await $.command.run({ command: 'plunger', args: 'on' } as any)
  await settle()
  expect(sent.length).toBe(1)
  // Work after that update: behind again.
  msgs.messages = [call('mcp__plunger__tracker'), call('Bash')]
  await $.command.run({ command: 'plunger', args: 'on' } as any)
  await settle()
  expect(sent.length).toBe(2)
})

test('a session that already has a goal is not synced when Plunger opens', async ($, on) => {
  engine(on, ['C:/Git/demo'])
  const sent: string[] = []
  on('prompt.submit', async (_: unknown, e: any) => {
    // As in a session: the prompt shows only Plunger's label; the instructions ride along as context.
    const r: any = await $.classic.UserPromptSubmit({ hook_event_name: 'UserPromptSubmit', prompt: e.text } as any)
    expect(e.text).toMatch(/^Plunger: (sync the tracker|work on [A-Za-z0-9.]+)$/)
    sent.push([e.text, ...(r?.additionalContext ?? [])].join(' | '))
    return { text: e.text }
  })
  await start($)
  await new Promise((done) => setTimeout(done, 20))
  await $.tool.call({ tool: 'mcp__plunger__tracker', ops: [CREATE] } as any)
  sent.length = 0
  await start($)
  await new Promise((done) => setTimeout(done, 20))
  expect(sent.length).toBe(0)
})

test('a session in a sidebar section that is switched on opens Plunger', async ($, on) => {
  // The app answers that this session is in the 🪠 PLUNGER section.
  const store = engine(on, [], '🪠 PLUNGER')
  store.set('switches', { value: { all: false, on: { folders: [], sessions: [], sections: ['🪠 PLUNGER'] }, off: { folders: [], sessions: [], sections: [] } }, version: 1 })
  await start($)
  expect((await $.command.run({ command: 'plunger', args: '' } as any)).text).toContain('switched on for this section')
})

test('every row looks the same: no Accept, no evidence or source text', async ($, on) => {
  engine(on, ['C:/Git/demo'])
  await start($)
  await $.tool.call({ tool: 'mcp__plunger__tracker', ops: [CREATE, { op: 'add_row', section: 'doneWhen', text: 'A proposed end' }, { op: 'update_row', id: 'D1', status: 'done', evidence: 'the demo test passes' }] } as any)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'show-done' })
  expect((await ui.find({ type: 'Text', text: /^A proposed end$/ }))?.props.italic).toBeUndefined()
  expect(await ui.find({ key: 'accept-D3' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /the demo test passes/ })).toBeUndefined()
  await ui.unmount()
})

test('the eye and expand icons have tooltips; there is no info icon', async ($, on) => {
  engine(on, ['C:/Git/demo'])
  await start($)
  await $.tool.call({ tool: 'mcp__plunger__tracker', ops: [CREATE] } as any)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const texts = (await ui.findAll({ type: 'Text' })).map((t: any) => t.text)
  expect(texts).not.toContain('Plunger commands')
  for (const t of ['Show / hide completed', 'Collapse / expand all'])
    expect(texts).toContain(t)
  await ui.unmount()
})

/** Two goals in C:/Git/demo: an older one, then this session's own. */
async function twoGoals($: any) {
  await start($)
  await $.tool.call({ tool: 'mcp__plunger__tracker', ops: [CREATE] } as any)
  await $.tool.call({ tool: 'mcp__plunger__tracker', ops: [{ op: 'create_goal', title: 'Second goal', yourSteps: ['Approve the plan'] }] } as any)
}

test('switched on for a session: the pane shows that session goal alone', async ($, on) => {
  switchOn(engine(on), 'sessions', ['sess-1'])
  await twoGoals($)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /^Approve the plan$/ }))?.text).toBe('Approve the plan')
  expect(await ui.find({ type: 'Text', text: /^Ship the demo$/ })).toBeUndefined()
  await ui.unmount()
})

test('switched on for a folder: the pane shows every goal of that folder, this session first and open', async ($, on) => {
  const store = engine(on)
  switchOn(store, 'folders', ['C:/Git/demo'])
  await twoGoals($)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const texts = (await ui.findAll({ type: 'Text' })).map((t: any) => t.text)
  expect(texts[0]).toBe('demo')
  expect(texts.lastIndexOf('Second goal')).toBeLessThan(texts.lastIndexOf('Ship the demo'))
  // (Done when heads each goal's rows with its title too: the goal headers are the last match.)
  // Goal titles stand alone: no count, no label beside them; a wavy line parts the goals.
  expect(texts).not.toContain('this session')
  // Your steps of both goals come first, then Done when of both, then the goals.
  expect(texts.indexOf('Approve the plan')).toBeLessThan(texts.lastIndexOf('Second goal'))
  expect(texts.indexOf('Try the demo')).toBeLessThan(texts.lastIndexOf('Second goal'))
  expect(texts.indexOf('Done when')).toBeLessThan(texts.lastIndexOf('Second goal'))
  // The other goal starts folded: its tracks stay hidden until its title opens it.
  expect(texts).not.toContain('Build')
  await ui.press({ key: (await ui.findAll({ type: 'Button' })).map((b: any) => b.key).find((k: string) => /^fold-g-.*\/goal$/.test(k) && !k.includes(store.get('session:sess-1')!.value as string)) })
  expect((await ui.find({ type: 'Text', text: /^Build$/ }))?.text).toBe('Build')
  // A tick on a row of the other goal lands on that goal.
  const otherId = [...store.keys()].find((k) => k.startsWith('goal:') && k !== 'goal:' + (store.get('session:sess-1')!.value as string))!
  await ui.press({ key: `tick-${otherId.slice(5)}~Y1` })
  expect((store.get(otherId)!.value as any).yourSteps[0].status).toBe('done')
  // A wavy line above the goals and between them: two for two goals.
  expect((await ui.findAll({ type: 'Svg' })).filter((s: any) => /q2 -2.5/.test(s.props?.source ?? '')).length).toBe(2)
  // The top counts the steps of every goal shown: 5 + 1, one ticked above.
  expect((await ui.find({ type: 'Text', text: /of 6 done/ }))?.text).toBe('1 of 6 done')
  const other = texts.lastIndexOf('Ship the demo') >= 0
  expect(other).toBe(true)
  await ui.unmount()
})

test('switched on for a section: the pane shows the goals of that section only', async ($, on) => {
  const store = engine(on, [], 'Demo')
  switchOn(store, 'sections', ['Demo'])
  await twoGoals($)
  // A goal from another section, in the same folder, stays out.
  store.set('goal:g-other', { value: { ...(store.get('goal:' + (store.get('session:sess-1')!.value as string))!.value as any), id: 'g-other', title: 'Elsewhere', section: 'OTHER' }, version: 1 })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const texts = (await ui.findAll({ type: 'Text' })).map((t: any) => t.text)
  expect(texts[0]).toBe('Demo')
  expect(texts).toContain('Second goal')
  expect(texts).toContain('Ship the demo')
  expect(texts).not.toContain('Elsewhere')
  await ui.unmount()
})

test('switched on for all: the pane shows every open goal', async ($, on) => {
  const store = engine(on)
  switchOn(store, 'all')
  await twoGoals($)
  store.set('goal:g-far', { value: { ...(store.get('goal:' + (store.get('session:sess-1')!.value as string))!.value as any), id: 'g-far', title: 'Far away', folder: 'D:/elsewhere', updatedAt: 1 }, version: 1 })
  store.set('goal:g-shut', { value: { ...(store.get('goal:' + (store.get('session:sess-1')!.value as string))!.value as any), id: 'g-shut', title: 'Closed one', closedAt: 5 }, version: 1 })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const texts = (await ui.findAll({ type: 'Text' })).map((t: any) => t.text)
  expect(texts[0]).toBe('Everywhere')
  expect(texts).toContain('Far away')
  expect(texts).not.toContain('Closed one')
  await ui.unmount()
})

test("a session's closed goal is hidden from its pane", async ($, on) => {
  switchOn(engine(on), 'sessions', ['sess-1'])
  await start($)
  await $.tool.call({ tool: 'mcp__plunger__tracker', ops: [CREATE] } as any)
  await $.tool.call({ tool: 'mcp__plunger__tracker', ops: [{ op: 'close_goal' }] } as any)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const texts = (await ui.findAll({ type: 'Text' })).map((t: any) => t.text)
  expect(texts).toContain('No goal yet. It appears here once the agent starts work on one.')
  expect(texts).not.toContain(CREATE.title)
  await ui.unmount()
})

test('each status has its own mark: dashed ring, turning arc, ticked disc', async ($, on) => {
  switchOn(engine(on), 'sessions', ['sess-1'])
  await start($)
  await $.tool.call({ tool: 'mcp__plunger__tracker', ops: [CREATE, { op: 'update_row', id: 'T1.1', status: 'doing' }, { op: 'update_row', id: 'D1', status: 'done', evidence: 'x' }] } as any)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'show-done' })
  // The Build track holds a doing row, so it starts open: its rows show without expanding.
  const sources = (await ui.findAll({ type: 'Svg' })).map((m: any) => String(m.props?.source ?? ''))
  expect(sources.some((x: string) => x.includes('stroke-dasharray'))).toBe(true)
  expect(sources.some((x: string) => x.includes('animateTransform'))).toBe(true)
  expect(sources.some((x: string) => x.includes('M5 8.2'))).toBe(true)
  await ui.unmount()
})

test('in a folder view, a row does not name the session that set it', async ($, on) => {
  const store = engine(on)
  switchOn(store, 'folders', ['C:/Git/demo'])
  await twoGoals($)
  const mine = store.get('session:sess-1')!.value as string
  const base = store.get('goal:' + mine)!.value as any
  store.set('goal:g-two', { value: { ...base, id: 'g-two', title: 'Other work', updatedBy: 'sess-2', yourSteps: [{ id: 'Y1', text: 'Check the other thing', status: 'to do', by: 'sess-2' }] }, version: 1 })
  store.set('info:sess-2', { value: { local: 'local_other', title: 'Other session', link: '' }, version: 1 })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const texts = (await ui.findAll({ type: 'Text' })).map((t: any) => t.text)
  expect(texts).toContain('Check the other thing')
  expect(texts).not.toContain('Other session')
  // No press opens a session.
  expect(await ui.find({ key: 'open-g-two~Y1' })).toBeUndefined()
  await ui.unmount()
})

test('a track with a row in progress starts open and shows the turning mark; one without starts folded', async ($, on) => {
  switchOn(engine(on), 'sessions', ['sess-1'])
  await start($)
  await $.tool.call({ tool: 'mcp__plunger__tracker', ops: [CREATE, { op: 'update_row', id: 'T1.1', status: 'doing' }] } as any)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  // Build holds a doing row: open at first, with the turning mark on the track and on the row.
  expect((await ui.find({ type: 'Text', text: /^Write tests$/ }))?.text).toBe('Write tests')
  const sources = (await ui.findAll({ type: 'Svg' })).map((m: any) => String(m.props?.source ?? ''))
  expect(sources.filter((x: string) => x.includes('animateTransform')).length).toBe(2)
  await ui.unmount()
  // Once every row is done, the track starts folded again.
  await $.tool.call({ tool: 'mcp__plunger__tracker', ops: [{ op: 'update_row', id: 'T1.1', status: 'done' }, { op: 'update_row', id: 'T1.2', status: 'done' }] } as any)
  const ui2 = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui2.find({ type: 'Text', text: /^Write code$/ })).toBeUndefined()
  await ui2.unmount()
})

test('track rows show doing before to do, until the agent places a row', async ($, on) => {
  switchOn(engine(on), 'sessions', ['sess-1'])
  await start($)
  await $.tool.call({ tool: 'mcp__plunger__tracker', ops: [CREATE, { op: 'update_row', id: 'T1.1', status: 'doing' }] } as any)
  const order = async () => {
    const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
    const texts = (await ui.findAll({ type: 'Text' })).map((t: any) => t.text).filter((x: string) => /^Write (tests|code)$/.test(x))
    await ui.unmount()
    return texts
  }
  expect(await order()).toEqual(['Write tests', 'Write code'])
  await $.tool.call({ tool: 'mcp__plunger__tracker', ops: [{ op: 'move_row', id: 'T1.2', before: 'T1.1' }] } as any)
  expect(await order()).toEqual(['Write code', 'Write tests'])
})

test('a fold set by hand holds until the track changes state; then the track follows its state again', async ($, on) => {
  switchOn(engine(on), 'sessions', ['sess-1'])
  await start($)
  const ran = await $.tool.call({ tool: 'mcp__plunger__tracker', ops: [CREATE] } as any)
  const id = /goal (g-[a-z0-9]+)/.exec(JSON.stringify(ran))![1]
  const shows = async (text: RegExp) => {
    const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
    const found = (await ui.find({ type: 'Text', text })) !== undefined
    await ui.unmount()
    return found
  }
  const press = async () => {
    const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
    const keys = (await ui.findAll({ type: 'Button' })).map((b: any) => String(b.key ?? b.props?.key ?? ''))
    await ui.press({ key: keys.find((k: string) => k.startsWith(`fold-${id}/track-T1`))! })
    await ui.unmount()
  }
  const set = (ops: any[]) => $.tool.call({ tool: 'mcp__plunger__tracker', ops } as any)
  // Idle: folded. Opened by hand, it stays open while idle.
  expect(await shows(/^Write code$/)).toBe(false)
  await press()
  expect(await shows(/^Write code$/)).toBe(true)
  await set([{ op: 'update_row', id: 'T1.1', text: 'Write the tests' }])
  expect(await shows(/^Write code$/)).toBe(true)
  // Once complete, it folds by itself.
  await set([{ op: 'update_row', id: 'T1.1', status: 'done', evidence: 'x' }, { op: 'update_row', id: 'T1.2', status: 'done', evidence: 'x' }])
  expect(await shows(/^Write code$/)).toBe(false)
  // Work starts: it opens by itself. Folded by hand, it stays folded while the work goes on.
  await set([{ op: 'add_row', section: 'T1', text: 'Fix review', status: 'doing' }])
  expect(await shows(/^Fix review$/)).toBe(true)
  await press()
  expect(await shows(/^Fix review$/)).toBe(false)
  await set([{ op: 'add_row', section: 'T1', text: 'Second fix', status: 'doing' }])
  expect(await shows(/^Fix review$/)).toBe(false)
  // Back to not started (no row doing or done), then started again: it opens by itself.
  await set(['T1.1', 'T1.2', 'T1.3', 'T1.4'].map((id) => ({ op: 'update_row', id, status: 'to do' })))
  await set([{ op: 'update_row', id: 'T1.3', status: 'doing' }])
  expect(await shows(/^Fix review$/)).toBe(true)
})

test('a task-list step that starts with a row ID starts and finishes that row', async ($, on) => {
  const store = engine(on)
  switchOn(store, 'sessions', ['sess-1'])
  await start($)
  await $.tool.call({ tool: 'mcp__plunger__tracker', ops: [CREATE] } as any)
  const status = (id: string) => {
    const goal = store.get('goal:' + (store.get('session:sess-1')!.value as string))!.value as any
    return goal.tracks.flatMap((t: any) => t.rows).find((r: any) => r.id === id)?.status
  }
  await $.tool.call({ tool: 'mcp__ccd_turn__update_plan', items: [{ content: 'T1.1 Write tests', status: 'in_progress' }, { content: 'T1.2 Write code', status: 'pending' }] } as any)
  expect(status('T1.1')).toBe('doing')
  await $.tool.call({ tool: 'mcp__ccd_turn__update_plan', advance: true } as any)
  expect(status('T1.1')).toBe('done')
  expect(status('T1.2')).toBe('doing')
})

test('the pane tab shows the version from plugin.json', async ($, on) => {
  const store = engine(on)
  await start($)
  await $.command.run({ command: 'plunger', args: 'on session' } as any)
  expect((store as any).titles).toContain(`Plunger (v${VERSION})`)
})

test('▶ on an open row asks the agent to work on it here, or hands a row of another session there', async ($, on) => {
  const store = engine(on)
  switchOn(store, 'folders', ['C:/Git/demo'])
  const sent: string[] = []
  on('prompt.submit', async (_: unknown, e: any) => {
    // As in a session: the prompt shows only Plunger's label; the instructions ride along as context.
    const r: any = await $.classic.UserPromptSubmit({ hook_event_name: 'UserPromptSubmit', prompt: e.text } as any)
    expect(e.text).toMatch(/^Plunger: (sync the tracker|work on [A-Za-z0-9.]+)$/)
    sent.push([e.text, ...(r?.additionalContext ?? [])].join(' | '))
    return { text: e.text }
  })
  await twoGoals($)
  const mine = store.get('session:sess-1')!.value as string
  const base = store.get('goal:' + mine)!.value as any
  store.set('goal:g-two', { value: { ...base, id: 'g-two', title: 'Other work', updatedBy: 'sess-2', sessions: ['sess-2'], yourSteps: [{ id: 'Y1', text: 'Check the other thing', status: 'to do', by: 'sess-2' }] }, version: 1 })
  store.set('info:sess-2', { value: { local: 'local_other', title: 'Other session', link: '' }, version: 1 })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const keys = (await ui.findAll({ type: 'Button' })).map((b: any) => String(b.key ?? b.props?.key ?? ''))
  // Own row: handled here.
  await ui.press({ key: keys.find((k: string) => k.startsWith(`work-${mine}~`))! })
  expect(sent.at(-1)).toContain('Guide them through it here')
  // Another session's row: handed to that session.
  await ui.press({ key: 'work-g-two~Y1' })
  expect(sent.at(-1)).toContain('Y1 "Check the other thing"')
  expect(sent.at(-1)).toContain('SendMessage (to "local_other")')
  expect(sent.at(-1)).toContain('Do not do the work here')
  await ui.unmount()
})

test('the last /plunger on in a session sets its view, while that switch still covers it', async ($, on) => {
  const store = engine(on, [], 'Demo')
  await twoGoals($)
  const title = async () => {
    const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
    const first = (await ui.findAll({ type: 'Text' }))[0]?.text
    await ui.unmount()
    return first
  }
  await $.command.run({ command: 'plunger', args: 'on section' } as any)
  expect(await title()).toBe('Demo')
  // A folder switch ranks below the section's, but asked for last here, it sets this session's view.
  await $.command.run({ command: 'plunger', args: 'on folder' } as any)
  expect(await title()).toBe('demo')
  await $.command.run({ command: 'plunger', args: 'on section' } as any)
  expect(await title()).toBe('Demo')
  // Once the chosen switch no longer covers the session, the usual order decides again.
  await $.command.run({ command: 'plunger', args: 'on folder' } as any)
  await $.command.run({ command: 'plunger', args: 'off folder' } as any)
  expect(await title()).toBe('Demo')
  void store
})

test('the ✓ and ▶ on a row each have a tooltip', async ($, on) => {
  switchOn(engine(on), 'sessions', ['sess-1'])
  await start($)
  await $.tool.call({ tool: 'mcp__plunger__tracker', ops: [CREATE] } as any)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const texts = (await ui.findAll({ type: 'Text' })).map((t: any) => t.text)
  expect(texts).toContain('Mark complete')
  expect(texts).toContain('Work on this with the agent')
  await ui.unmount()
})

test('a quote from the user earlier in the session counts, even from before Plunger loaded', async ($, on) => {
  const store = engine(on)
  switchOn(store, 'sessions', ['sess-1'])
  ;(store as any).messages = [
    { role: 'user', text: '<system-reminder>a hook said this</system-reminder>I want to install claude intent panel. help me.', toolUses: [] },
    { role: 'assistant', text: 'Sure, the plan is X.', toolUses: [] },
    { role: 'user', text: '', toolUses: [], toolResults: [{ text: 'tool output the user never wrote' }] },
  ]
  await start($)
  const out = JSON.stringify(await $.tool.call({ tool: 'mcp__plunger__tracker', ops: [{ op: 'create_goal', title: 'Trial', doneWhen: [
    { text: 'Installed', source: 'I want to install claude intent panel. help me.' },
    { text: 'Planned', source: 'the plan is X' },
    { text: 'Tooling', source: 'tool output the user never wrote' },
    { text: 'Hook', source: 'a hook said this' },
  ] }] } as any))
  const goal = store.get('goal:' + (store.get('session:sess-1')!.value as string))!.value as any
  expect(goal.doneWhen[0].source).toBe('I want to install claude intent panel. help me.')
  // The agent's own words and tool output are not the user's.
  expect(goal.doneWhen[1].proposed).toBe(true)
  expect(goal.doneWhen[2].proposed).toBe(true)
  expect(goal.doneWhen[3].proposed).toBe(true)
  expect(out).toContain('kept as a proposal')
})

test('with one goal in a scope view, no goal title and one wave above the tracks; with several, Done when is grouped by goal', async ($, on) => {
  const store = engine(on)
  switchOn(store, 'folders', ['C:/Git/demo'])
  await start($)
  await $.tool.call({ tool: 'mcp__plunger__tracker', ops: [CREATE] } as any)
  const texts = async () => {
    const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
    const all = (await ui.findAll({ type: 'Text' })).map((t: any) => t.text)
    const waves = (await ui.findAll({ type: 'Svg' })).filter((m: any) => String(m.props?.source ?? '').includes('#d97757')).length
    await ui.unmount()
    return { all, waves }
  }
  let v = await texts()
  expect(v.all).not.toContain('Ship the demo')
  // Only the wave that parts Your steps and Done when from the tracks.
  expect(v.waves).toBe(1)
  expect(v.all).toContain('Tests pass')
  // A second goal: goal titles, waves, and Done when grouped under each goal's title.
  const mine = store.get('session:sess-1')!.value as string
  const base = store.get('goal:' + mine)!.value as any
  store.set('goal:g-two', { value: { ...base, id: 'g-two', title: 'Other work', updatedAt: 1, doneWhen: [{ id: 'D1', text: 'Other end', status: 'to do' }] }, version: 1 })
  v = await texts()
  expect(v.waves).toBeGreaterThan(0)
  const at = (t: string) => v.all.indexOf(t)
  expect(at('Ship the demo')).toBeGreaterThan(-1)
  expect(at('Other work')).toBeGreaterThan(-1)
  // Inside Done when: a goal's title, then its rows.
  expect(at('Tests pass')).toBeGreaterThan(at('Done when'))
  expect(at('Ship the demo')).toBeLessThan(at('Tests pass'))
  expect(at('Other work')).toBeLessThan(at('Other end'))
  expect(at('Tests pass')).toBeLessThan(at('Other work'))
})

test('a track with some rows done and the rest to do counts as in progress: open, with the turning mark', async ($, on) => {
  switchOn(engine(on), 'sessions', ['sess-1'])
  await start($)
  await $.tool.call({ tool: 'mcp__plunger__tracker', ops: [CREATE, { op: 'update_row', id: 'T1.1', status: 'done' }] } as any)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /^Write code$/ }))?.text).toBe('Write code')
  const sources = (await ui.findAll({ type: 'Svg' })).map((m: any) => String(m.props?.source ?? ''))
  expect(sources.filter((x: string) => x.includes('animateTransform')).length).toBe(1)
  await ui.unmount()
})

test('switched on for a session, the pane is titled with the session name', async ($, on) => {
  const store = engine(on, [], 'Work')
  switchOn(store, 'sessions', ['sess-1'])
  await start($)
  await $.tool.call({ tool: 'mcp__plunger__tracker', ops: [CREATE] } as any)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const heads = (await ui.findAll({ type: 'Text' })).filter((t: any) => t.props?.weight === 'semibold')
  expect(String(heads[0]?.props?.children ?? heads[0]?.text)).toBe('T')
  await ui.unmount()
})

test("no prompt Plunger sends is ever drawn in the chat, on any surface or view; other messages are", async ($, on) => {
  engine(on)
  await start($)
  const plugin = { kind: 'plugin', name: 'plunger', asUser: false }
  for (const surface of ['terminal', 'desktop'] as const) {
    const row = async (text: string, origin: any, isExpanded = false) => {
      const ui = await $.ui.mount({ plugin: 'plunger', component: 'UserMessage', surface, props: { text, origin, isExpanded } } as any)
      const top = (await ui.findAll({}))[0]
      await ui.unmount()
      return top
    }
    const hidden = async (text: string, origin: any, isExpanded = false) => {
      const top = await row(text, origin, isExpanded)
      expect([surface, text, top.type, top.children.length]).toEqual([surface, text, 'Box', 0])
    }
    // Every prompt from Plunger, collapsed or in full (the ctrl+o view; the desktop reports every row expanded).
    for (const expanded of [false, true]) {
      await hidden('Plunger: sync the tracker', plugin, expanded)
      await hidden('Plunger: work on T1.2', plugin, expanded)
      await hidden('The Plunger plugin sent a message:\nplunger: sync the tracker', plugin, expanded)
      await hidden('Plunger sync: bring the Plunger tracker up to date', plugin, expanded)
      await hidden('anything else Plunger sends', plugin, expanded)
    }
    // A stored row with no origin is known by its label, or an older version's opening words.
    await hidden('Plunger: work on Y2', { kind: 'unclassified' })
    await hidden('Plunger sync: bring the Plunger tracker up to date', { kind: 'unclassified' })
    await hidden('Plunger: the user wants to work on T1 "x"', { kind: 'unclassified' })
    // The user's own words, and other plugins' prompts, are drawn as usual.
    expect((await row('Plunger: sync the tracker', { kind: 'composer' })).type).toBe('engine')
    expect((await row('Plunger sync: typed by the user', { kind: 'composer' })).type).toBe('engine')
    expect((await row('Plunger: sync the tracker', { kind: 'plugin', name: 'other' })).type).toBe('engine')
    expect((await row('Plunger is great', { kind: 'unclassified' })).type).toBe('engine')
  }
})

test('/plunger off closes the pane, here and in a session that sees the switch go off', async ($, on) => {
  const store = engine(on)
  await start($)
  const panes = (store as any).panes as Map<string, string>
  const isOpen = () => panes.has('plunger-goal')
  await $.command.run({ command: 'plunger', args: 'on session' } as any)
  expect(isOpen()).toBe(true)
  await $.command.run({ command: 'plunger', args: 'off' } as any)
  expect(isOpen()).toBe(false)
  // Another session: on when it started, then switched off elsewhere; its next check closes the pane.
  const off = () => store.set('switches', { value: { all: false, on: { folders: [], sessions: [], sections: [] }, off: { folders: [], sessions: [], sections: [] } }, version: 20 })
  switchOn(store, 'all')
  await start($)
  expect(isOpen()).toBe(true)
  off()
  await start($)
  expect(isOpen()).toBe(false)
  // A pane left open while this session's remembered state already says off (a reload) still closes.
  panes.set('plunger-goal', 'x')
  await start($)
  expect(isOpen()).toBe(false)
})

test('a pane left open under an older version is retitled with the current version', async ($, on) => {
  const store = engine(on)
  switchOn(store, 'all')
  const panes = (store as any).panes as Map<string, string>
  panes.set('plunger-goal', 'Plunger (v0.1.0)')
  await start($)
  expect(panes.get('plunger-goal')).toBe(`Plunger (v${VERSION})`)
})

test('the tracker tool answers with what changed and one summary line; create, join and show give the whole tracker', async ($, on) => {
  const store = engine(on)
  switchOn(store, 'sessions', ['sess-1'])
  await start($)
  const run = async (ops: any[]) => JSON.stringify(await $.tool.call({ tool: 'mcp__plunger__tracker', ops } as any))
  // create_goal: the whole tracker, so the agent sees every ID it made.
  const made = await run([CREATE])
  expect(made).toContain('Done when:')
  const id = /goal (g-[a-z0-9]+)/.exec(made)![1]
  // An update: the rows it touched and one line, not the whole tracker.
  const out = await run([{ op: 'update_row', id: 'D1', status: 'waiting on you' }, { op: 'set', now: 'Waiting on review.' }])
  expect(out).toContain('Now: Waiting on review.')
  expect(out).toContain('D1 [waiting on you]')
  expect(out).toContain(`Goal ${id}`)
  expect(out).toContain('1 waiting on you')
  expect(out).not.toContain('Done when:')
  expect(out).not.toContain('D2 [')
  // Errors still come back.
  expect(await run([{ op: 'update_row', id: 'X9', status: 'done' }])).toContain('X9')
  // show: the whole tracker on request.
  expect(await run([{ op: 'show' }])).toContain('Done when:')
  // join_goal: the whole tracker of the goal joined.
  expect(await run([{ op: 'join_goal', goal: id }])).toContain('Done when:')
})

test('the tracker with each prompt lists open rows and done counts only; a closed goal is one line', async ($, on) => {
  const store = engine(on)
  switchOn(store, 'sessions', ['sess-1'])
  await start($)
  await $.tool.call({ tool: 'mcp__plunger__tracker', ops: [CREATE, { op: 'update_row', id: 'T1.1', status: 'done' }] } as any)
  const context = async () => {
    const r = await $.classic.UserPromptSubmit({ hook_event_name: 'UserPromptSubmit', prompt: 'next' } as any)
    return ((r as any).additionalContext ?? []).join('\n') as string
  }
  const open = await context()
  expect(open).toContain('T1 Build: 1 of 2 done')
  expect(open).toContain('T1.2 [to do] Write code')
  expect(open).not.toContain('T1.1')
  await $.tool.call({ tool: 'mcp__plunger__tracker', ops: [{ op: 'close_goal' }] } as any)
  const closed = await context()
  expect(closed).toContain('is closed')
  expect(closed.split('\n').length).toBe(1)
})

test('the turn-end check lets a turn pass when the goal is closed', async ($, on) => {
  const store = engine(on)
  switchOn(store, 'sessions', ['sess-1'])
  await start($)
  await $.tool.call({ tool: 'mcp__plunger__tracker', ops: [CREATE, { op: 'close_goal' }] } as any)
  await $.classic.UserPromptSubmit({ hook_event_name: 'UserPromptSubmit', prompt: 'tidy up' } as any)
  await $.tool.call({ tool: 'Edit', file_path: 'C:/Git/demo/a.txt', old_string: 'a', new_string: 'b' } as any)
  const r = await $.classic.Stop({ hook_event_name: 'Stop', stop_hook_active: false, last_assistant_message: 'Edited a.txt. Shall I go on?' } as any)
  expect((r as any).block).toBeUndefined()
})

test('every session in a section sees the same open goals, closed ones hidden; its own goal does not decide', async ($, on) => {
  const store = engine(on, [], 'Demo')
  switchOn(store, 'all')
  store.set('view', { value: 'section', version: 1 })
  const goal = (id: string, title: string, section: string, extra: any = {}) =>
    store.set('goal:' + id, { value: { id, title, section, folder: 'C:/Git/demo', updatedAt: 2, tracks: [], doneWhen: [], yourSteps: [], ...extra }, version: 1 })
  goal('g-open', 'Open work', 'Demo')
  goal('g-more', 'More work', 'Demo')
  goal('g-shut', 'Finished work', 'Demo', { closedAt: 5 })
  goal('g-else', 'Other section', 'OTHER')
  // A child session with no goal of its own.
  await start($)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const texts = (await ui.findAll({ type: 'Text' })).map((t: any) => t.text)
  expect(texts).toContain('Open work')
  expect(texts).toContain('More work')
  expect(texts.some((t: string) => t.includes('Finished work'))).toBe(false)
  expect(texts).not.toContain('Other section')
  await ui.unmount()
})

test('the folder view of a session in a worktree shows the goals of the repository it belongs to', async ($, on) => {
  const store = engine(on)
  switchOn(store, 'all')
  store.set('view', { value: 'folder', version: 1 })
  ;(store as any).cwd = 'C:/Git/demo/.claude/worktrees/wt-1'
  const goal = (id: string, title: string, folder: string) =>
    store.set('goal:' + id, { value: { id, title, section: '', folder, updatedAt: 2, tracks: [], doneWhen: [], yourSteps: [] }, version: 1 })
  goal('g-repo', 'Repo goal', 'C:/Git/demo')
  goal('g-wt', 'Other worktree goal', 'C:/Git/demo/.claude/worktrees/wt-2')
  goal('g-far', 'Far goal', 'D:/elsewhere')
  await start($)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const texts = (await ui.findAll({ type: 'Text' })).map((t: any) => t.text)
  expect(texts[0]).toBe('demo')
  expect(texts).toContain('Repo goal')
  expect(texts).toContain('Other worktree goal')
  expect(texts).not.toContain('Far goal')
  await ui.unmount()
})

test('a pane running older code than another session ran says to reload; the newest version run is kept', async ($, on) => {
  const store = engine(on)
  switchOn(store, 'all')
  await start($)
  // This session is the newest so far: it records its version, and shows no note.
  expect(store.get('version:latest')?.value).toBe(VERSION)
  await $.tool.call({ tool: 'mcp__plunger__tracker', ops: [CREATE] } as any)
  const texts = async () => {
    const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
    const all = (await ui.findAll({ type: 'Text' })).map((t: any) => String(t.props?.children ?? t.text ?? ''))
    await ui.unmount()
    return all
  }
  expect((await texts()).some((t) => t.includes('/reload-plugins'))).toBe(false)
  // Another session ran a newer Plunger: this one says so, and does not lower the record.
  store.set('version:latest', { value: '99.0.0', version: 9 })
  await start($)
  expect(store.get('version:latest')?.value).toBe('99.0.0')
  expect(await texts()).toContain('Plunger 99.0.0 is installed: run /reload-plugins')
})

test('after an update past the marked release, a session with a goal syncs once, even with no new work', async ($, on) => {
  const store = engine(on)
  switchOn(store, 'all')
  const sent: string[] = []
  on('prompt.submit', async (_: unknown, e: any) => {
    sent.push(e.text)
    return { text: e.text }
  })
  await start($)
  await $.tool.call({ tool: 'mcp__plunger__tracker', ops: [CREATE] } as any)
  expect(store.get('ran:sess-1')?.value).toBe(VERSION)
  // Up to date: a reload asks nothing.
  await start($)
  await new Promise((done) => setTimeout(done, 20))
  expect(sent).toEqual([])
  // Last run on a version before the mark: the next start syncs once, and records the version.
  store.set('ran:sess-1', { value: '0.9.0', version: 9 })
  await start($)
  await new Promise((done) => setTimeout(done, 20))
  expect(sent).toEqual(['Plunger: sync the tracker'])
  expect(store.get('ran:sess-1')?.value).toBe(VERSION)
  await start($)
  await new Promise((done) => setTimeout(done, 20))
  expect(sent.length).toBe(1)
})
