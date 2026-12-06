export type Status = 'to do' | 'doing' | 'waiting on you' | 'done'
export type Row = { id: string; text: string; status: Status; note?: string; by?: string; source?: string; proposed?: boolean; evidence?: string }
export type Track = { id: string; title: string; note?: string; rows: Row[]; next?: number }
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
/** What plunger knows of a session: its app ID, title and link. */
export type SeenSession = { local: string; title: string; link: string }
/** What the pane shows: the switch that turned plunger on here, the place's name, and its goals. */
export type View = { by: '' | 'session' | 'section' | 'folder' | 'all'; name: string; goals: Goal[] }

declare module 'claude-code' {
  interface PluginState {
    plunger: {
      goal: Shaped<Goal | null>
      view: Shaped<View>
      on: boolean
      folded: string[]
      newer: string
    }
  }
}
