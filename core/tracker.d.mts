export type Status = 'to do' | 'doing' | 'waiting on you' | 'done'
export type Row = { id: string; text: string; status: Status; note?: string; by?: string; source?: string; proposed?: boolean; evidence?: string; command?: string }
export type Track = { id: string; title: string; note?: string; rows: Row[]; next?: number; ordered?: boolean }
export type Goal = {
  id: string
  title: string
  folder: string
  section: string
  startedAt: number
  now: string
  doneWhen: Row[]
  tracks: Track[]
  yourSteps: Row[]
  sessions: string[]
  updatedAt: number
  updatedBy: string
  turnsWithoutUpdate: number
  closedAt?: number
  counters: { D: number; Y: number; T: number }
}
export type Op = { op: string; [key: string]: unknown }
export type Ctx = { now: number; session?: string; folder?: string; section?: string; isOwnerWords?: (s: string) => boolean }
export type TurnFacts = { didWork: boolean; touchedTracker: boolean; asksOwner: boolean }

export declare const STATUSES: Status[]
export declare const STALE_TURNS: number
export declare function newGoal(args: { title: string; folder?: string; section?: string; now: number; session?: string; id?: string }): Goal
export declare function applyOps(goal: Goal | null, ops: Op[] | Op, ctx: Ctx): { goal: Goal | null; created: string[]; errors: string[] }
export declare function stepTasks(goal: Goal | null, step: { advance?: boolean; finish?: boolean; done?: number[]; start?: number }, ctx: Ctx): Goal | null
export declare function mirrorTasks(goal: Goal | null, items: { content?: string; title?: string; status?: string }[], ctx: Ctx): Goal | null
export declare function turnCheck(goal: Goal | null, turn: TurnFacts, nearby?: { id: string; title: string }[]): string | null
export declare function rowsInOrder(track: Track): Row[]
export declare function joinHint(goals: { id: string; title: string }[]): string
export declare function noteTurn(goal: Goal | null, turn: TurnFacts): Goal | null
export declare function isStale(goal: Goal | null, now?: number): boolean
export declare function readyToClose(goal: Goal | null): boolean
export declare function commandLine(line: string): string
export declare function commandDone(goal: Goal | null, line: string, ctx: Ctx): Goal | null
export declare const STALE_MS: number
export declare function summary(goal: Goal | null): string
export declare function callsSinceUpdate(messages: { role?: string; toolUses?: { tool: string; input?: unknown }[] }[]): { tool: string; input?: unknown }[]
export declare function syncReason(goal: Goal | null, callsSince: { tool: string }[], now?: number): string | null
export declare function changes(before: Goal | null, after: Goal | null): string[]
export declare function brief(goal: Goal | null): string
export declare function compact(goal: Goal | null): string
export declare function turnFacts(calls: { tool: string; input?: unknown }[], answer: string): TurnFacts
export declare const RESYNC_FROM: string
export declare const RESYNC_UNKNOWN: string
export declare function compareVersions(a: string, b: string): -1 | 0 | 1
export declare function updateNotice(latest: string | undefined, running: string): string | null
export declare function needsResync(lastRan: string | undefined, resyncFrom: string, running: string, seenBefore: boolean): boolean
