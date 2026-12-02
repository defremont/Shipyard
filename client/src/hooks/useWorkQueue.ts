import { useEffect, useRef, useSyncExternalStore } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { useAiResolve } from '@/hooks/useAiResolve'
import { terminalTabsStore, useTerminalTabs, type TerminalTabInfo } from '@/hooks/useTerminalTabs'
import type { Task } from '@/hooks/useTasks'
import { buildQuestionsPrompt, buildTriagePrompt } from '@/lib/workPrompts'

/**
 * "Work on tasks": every run starts with a triage session that tells apart the
 * tasks an agent can finish alone from those that need an answer. The first
 * ones form a queue of agent sessions, a few at a time; the others go to one
 * "Questions" session and join the queue as they are answered. It lives in the client (the server has no queue): state in a small
 * store, saved to localStorage so a refresh keeps it. Closing Shipyard pauses
 * it for good — the sessions already open keep running on the server.
 *
 * The queue never answers an agent, never kills a session and never commits.
 * A session waiting for an answer keeps its slot.
 */

// ── Limits ──────────────────────────────────────────────────────────────

/** Agent args that make the CLI run without asking: a visible warning wherever an agent starts on its own. */
export const NO_CONFIRM_FLAGS = ['--dangerously-skip-permissions', '--full-auto', '--yes-always', '--yolo', '--force']

export const MAX_PARALLEL = 4
export const DEFAULT_PARALLEL = 2
/** Agent sessions working at once, in all projects, counting the ones already open. */
export const GLOBAL_AGENT_CAP = 6
/** Tasks one run takes from the list. */
export const MAX_TASKS_PER_RUN = 10
/** Tasks one triage looks at: more than a run takes, since some will be blocked. */
export const MAX_TRIAGE = 20
/** Gap between two launches, the same wait useAiResolve gives the server. */
const LAUNCH_GAP_MS = 1500
/** A session started a moment ago may not be in the tab list yet. */
const TAB_GRACE_MS = 6000
/** After a reload the tab list is empty until the panel has checked the server. */
const BOOT_GRACE_MS = 8000
const TICK_MS = 2500
/** An organize session that never says it is done must not hold the queue for ever. */
const ORGANIZE_TIMEOUT_MS = 20 * 60_000
const STORAGE_KEY = 'shipyard:work-queue'

// ── Model ───────────────────────────────────────────────────────────────

export interface QueuedTask { id: string; number?: number; title: string }

export interface WorkRun {
  projectId: string
  projectName?: string
  milestoneId: string
  agent?: string
  parallel: number
  /** What the user (or an error) set. `organizing` and `running` are the live ones. */
  phase: 'organizing' | 'running' | 'stopped' | 'error'
  paused: boolean
  organizeSessionId?: string
  organizeStartedAt?: number
  queue: QueuedTask[]
  /** Handed to the triage session; the queue is built from them when it ends. */
  candidates?: QueuedTask[]
  /** Waiting for an answer. Each one joins the queue when its blocker is cleared. */
  blocked?: QueuedTask[]
  /** Set when a run starts with only blocked tasks: the questions session opens on the first tick. */
  needsQuestions?: boolean
  questionsSessionId?: string
  started: { taskId: string; number?: number; title: string; sessionId: string; at: number }[]
  /** Tasks the run holds in all: started + still queued. */
  total: number
  skipped: { number?: number; title: string; reason: string }[]
  error?: { taskId: string; number?: number }
  startedAt: number
  /** status/needsReview of the started tasks, from the last look. */
  snap?: Record<string, { status: string; needsReview: boolean }>
  /** When the run last had nothing left to do, for the auto-dismiss. */
  idleSince?: number
}

export type WorkState = 'organizing' | 'starting' | 'running' | 'waiting' | 'blocked' | 'review' | 'paused' | 'stopped' | 'error'

export interface WorkRunView extends WorkRun {
  state: WorkState
  working: number
  asking: number
  queued: number
  toReview: number
}

// ── Store ───────────────────────────────────────────────────────────────

function load(): Record<string, WorkRun> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) return JSON.parse(raw) as Record<string, WorkRun>
  } catch { /* storage unavailable or corrupt */ }
  return {}
}

let runs: Record<string, WorkRun> = load()
/** Projects with a launch in flight. Not saved: a reload ends the launch. */
const launching = new Set<string>()
const listeners = new Set<() => void>()
let version = 0

function emit() {
  version++
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(runs)) } catch { /* storage unavailable */ }
  listeners.forEach(l => l())
}

function patch(projectId: string, change: Partial<WorkRun> | ((run: WorkRun) => Partial<WorkRun>)) {
  const run = runs[projectId]
  if (!run) return
  runs = { ...runs, [projectId]: { ...run, ...(typeof change === 'function' ? change(run) : change) } }
  emit()
}

function remove(projectId: string) {
  if (!runs[projectId]) return
  const { [projectId]: _gone, ...rest } = runs
  runs = rest
  launching.delete(projectId)
  emit()
}

// ── Reading tasks ───────────────────────────────────────────────────────

const hasLiveSession = (tabs: TerminalTabInfo[], taskId: string) =>
  tabs.some(t => t.taskId === taskId && t.status !== 'exited')

/**
 * The To Do tasks of a run, in board order, without the ones that already have
 * a session. `blocked` already carry open questions; `candidates` go to the
 * triage, which also asks about the ones with no description.
 */
export function selectForRun(tasks: Task[], tabs: TerminalTabInfo[]): { candidates: Task[]; blocked: Task[] } {
  const todo = tasks
    .filter(t => t.status === 'todo' && !hasLiveSession(tabs, t.id))
    .sort((a, b) => a.order - b.order)
  return {
    candidates: todo.filter(t => !t.blocker).slice(0, MAX_TRIAGE),
    blocked: todo.filter(t => t.blocker),
  }
}

const toQueued = (t: Task): QueuedTask => ({ id: t.id, number: t.number, title: t.title })

/** After the triage: what starts, what waits for an answer, what cannot be run. */
function splitTriaged(tasks: Task[], wanted: QueuedTask[], tabs: TerminalTabInfo[]) {
  const ids = new Set(wanted.map(t => t.id))
  const mine = tasks
    .filter(t => ids.has(t.id) && t.status === 'todo' && !hasLiveSession(tabs, t.id))
    .sort((a, b) => a.order - b.order)
  const skipped: WorkRun['skipped'] = mine
    .filter(t => !t.blocker && !t.description?.trim())
    .map(t => ({ number: t.number, title: t.title, reason: 'no description' }))
  return {
    ready: mine.filter(t => !t.blocker && t.description?.trim()).slice(0, MAX_TASKS_PER_RUN).map(toQueued),
    blocked: mine.filter(t => t.blocker),
    skipped,
  }
}

/** Agent sessions that count against the global cap: working or asking, plus a task's session of an agent that reports nothing. */
export function countActiveAgents(tabs: TerminalTabInfo[]): number {
  return tabs.filter(t => t.status === 'busy' || t.status === 'question' || (t.status === 'none' && !!t.taskId)).length
}

// ── State of a run ──────────────────────────────────────────────────────

function viewOf(run: WorkRun, tabs: TerminalTabInfo[], now: number): WorkRunView {
  const byId = new Map(tabs.map(t => [t.sessionId, t]))
  let working = 0
  let asking = 0
  for (const e of run.started) {
    const tab = byId.get(e.sessionId)
    if (!tab) {
      if (now - e.at < TAB_GRACE_MS) working++
      continue
    }
    const done = run.snap?.[e.taskId]?.status === 'done'
    if (tab.status === 'question') asking++
    else if (tab.status === 'busy' || (tab.status === 'none' && !done)) working++
  }
  const queued = run.queue.length
  const toReview = run.started.filter(e => run.snap?.[e.taskId]?.needsReview).length
  const organizeTab = run.organizeSessionId ? byId.get(run.organizeSessionId) : undefined

  let state: WorkState
  if (run.phase === 'error') state = 'error'
  else if (run.phase === 'stopped') state = 'stopped'
  else if (run.phase === 'organizing') state = organizeTab?.status === 'question' ? 'waiting' : 'organizing'
  else if (run.paused) state = 'paused'
  else if (launching.has(run.projectId) && run.started.length < run.parallel) state = 'starting'
  else if (!queued && !working && !asking) {
    const questions = run.questionsSessionId ? byId.get(run.questionsSessionId) : undefined
    state = !run.blocked?.length ? 'review' : questions?.status === 'question' ? 'waiting' : 'blocked'
  }
  else if (asking && !working) state = 'waiting'
  else state = 'running'
  return { ...run, state, working, asking, queued, toReview }
}

// ── Public hook ─────────────────────────────────────────────────────────

let cachedViews: { key: string; views: WorkRunView[] } = { key: '', views: [] }

function snapshotViews(): WorkRunView[] {
  const tabs = terminalTabsStore.get()
  const key = `${version}:${tabs.map(t => `${t.sessionId}${t.status}`).join(',')}:${[...launching].join(',')}`
  if (cachedViews.key !== key) {
    const now = Date.now()
    cachedViews = { key, views: Object.values(runs).map(r => viewOf(r, tabs, now)).sort((a, b) => a.startedAt - b.startedAt) }
  }
  return cachedViews.views
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function useWorkRuns(): WorkRunView[] {
  // The views also depend on the terminal tabs: reading them re-renders on a change.
  useTerminalTabs()
  return useSyncExternalStore(subscribeAll, snapshotViews)
}

function subscribeAll(listener: () => void) {
  const off = subscribe(listener)
  // The grace periods are time, not events.
  const interval = window.setInterval(listener, 1000)
  return () => { off(); window.clearInterval(interval) }
}

/** "#123 · 2 of 7" for a card in the agents grid, or null when no run owns the session. */
export function sessionLineOf(views: WorkRunView[], sessionId: string): string | null {
  for (const run of views) {
    if (run.organizeSessionId === sessionId) return 'Triaging the tasks'
    if (run.questionsSessionId === sessionId) return 'Collecting answers'
    const i = run.started.findIndex(e => e.sessionId === sessionId)
    if (i >= 0) {
      const e = run.started[i]
      return `${e.number != null ? `#${e.number} · ` : ''}${i + 1} of ${run.total}`
    }
  }
  return null
}

// ── Actions ─────────────────────────────────────────────────────────────

export function hasActiveRun(projectId: string): boolean {
  const run = runs[projectId]
  if (!run || run.phase === 'stopped') return false
  // Nothing left to launch: finished, or only unanswered tasks (a new run picks
  // those up again from their blockers).
  return !(run.phase === 'running' && !run.queue.length && (!run.started.length || !!run.blocked?.length))
}

export interface StartOptions {
  projectId: string
  projectName: string
  milestoneId: string
  agent?: string
  parallel: number
  /** The triage also reorders the To Do list. */
  reorder: boolean
  candidates: QueuedTask[]
  /** Already carrying open questions from an earlier run. */
  blocked: QueuedTask[]
}

/** The port the agents reach the API on. */
function apiPort(): number {
  const port = Number(window.location.port)
  return port === 5421 ? 5420 : (port || 5420)
}

/** A session of the run itself (triage, questions): it opens without taking the screen. */
function openRunSession(run: { projectId: string; agent?: string }, label: string, prompt: string, onResult: (sessionId: string | null) => void) {
  window.dispatchEvent(new CustomEvent('shipyard:open-terminal', {
    detail: {
      projectId: run.projectId,
      type: 'ai-manage',
      label,
      background: true,
      prompt,
      ...(run.agent ? { agent: run.agent } : {}),
      onResult,
    },
  }))
}

/** One session asks for everything the blocked tasks need. */
function askQuestions(projectId: string, blocked: Task[]) {
  const run = runs[projectId]
  if (!run || !blocked.length) return
  const prompt = buildQuestionsPrompt(run.projectName || projectId, projectId, blocked, apiPort())
  openRunSession(run, 'Questions', prompt, sessionId => {
    if (sessionId) patch(projectId, { questionsSessionId: sessionId })
  })
}

export function startRun(o: StartOptions) {
  const now = Date.now()
  const triage = o.candidates.length > 0
  const run: WorkRun = {
    projectId: o.projectId,
    projectName: o.projectName,
    milestoneId: o.milestoneId,
    ...(o.agent ? { agent: o.agent } : {}),
    parallel: Math.min(MAX_PARALLEL, Math.max(1, o.parallel)),
    phase: triage ? 'organizing' : 'running',
    paused: false,
    queue: [],
    candidates: o.candidates,
    blocked: o.blocked,
    started: [],
    total: o.candidates.length,
    skipped: [],
    startedAt: now,
    ...(triage ? { organizeStartedAt: now } : { needsQuestions: true }),
  }
  runs = { ...runs, [o.projectId]: run }
  emit()
  if (!triage) return
  const prompt = buildTriagePrompt(o.projectName, o.projectId, o.milestoneId, o.candidates, o.reorder, apiPort())
  openRunSession(run, 'Triage', prompt, sessionId => {
    // No session: skip the triage and work on the list as it stands.
    if (sessionId) patch(o.projectId, { organizeSessionId: sessionId })
    else patch(o.projectId, { organizeStartedAt: 0 })
  })
}

export const pauseRun = (projectId: string) => patch(projectId, { paused: true })
export const resumeRun = (projectId: string) => patch(projectId, { paused: false, ...(runs[projectId]?.phase === 'stopped' && runs[projectId].queue.length ? { phase: 'running' as const } : {}) })
/** Stops launching. Never touches a session: closing one is the tab's X. */
export const stopRun = (projectId: string) => patch(projectId, { phase: 'stopped', paused: false })
export const dismissRun = (projectId: string) => remove(projectId)
export const retryRun = (projectId: string) => patch(projectId, { phase: 'running', error: undefined })

// ── Engine ──────────────────────────────────────────────────────────────

/** Mounted once, in the Layout: watches the sessions and starts the next task. */
export function useWorkQueueEngine() {
  const queryClient = useQueryClient()
  const runAiResolve = useAiResolve()
  const runRef = useRef(runAiResolve)
  runRef.current = runAiResolve

  useEffect(() => {
    const bootedAt = Date.now()
    let busy = false

    const fetchTasks = (projectId: string, milestoneId: string) =>
      queryClient.fetchQuery({
        queryKey: ['work-queue-tasks', projectId, milestoneId],
        queryFn: async () => (await api.getTasks(projectId, milestoneId && milestoneId !== 'default' ? milestoneId : undefined)).tasks as Task[],
        staleTime: 2000,
      })

    /** Hands the task to the terminal panel and waits for its answer. */
    const launch = (run: WorkRun, task: Task) => new Promise<string | null>(resolve => {
      const timeout = window.setTimeout(() => resolve(null), 25_000)
      void runRef.current(task, {
        agent: run.agent,
        quiet: true,
        background: true,
        onResult: (sessionId) => { window.clearTimeout(timeout); resolve(sessionId) },
      })
    })

    const step = async (projectId: string) => {
      const run = runs[projectId]
      if (!run) return
      const tabs = terminalTabsStore.get()
      const now = Date.now()

      // A look at the started tasks: which are done, which are unseen.
      if (run.started.length) {
        try {
          const tasks = await fetchTasks(projectId, run.milestoneId)
          const snap: NonNullable<WorkRun['snap']> = {}
          for (const e of run.started) {
            const t = tasks.find(x => x.id === e.taskId)
            if (t) snap[e.taskId] = { status: t.status, needsReview: !!t.needsReview }
          }
          const same = JSON.stringify(snap) === JSON.stringify(runs[projectId]?.snap || {})
          if (!same) patch(projectId, { snap })
        } catch { /* the next tick looks again */ }
      }

      const current = runs[projectId]
      if (!current) return

      if (current.phase === 'organizing') {
        const tab = current.organizeSessionId ? tabs.find(t => t.sessionId === current.organizeSessionId) : undefined
        const failedToStart = !current.organizeSessionId && (current.organizeStartedAt === 0 || now - (current.organizeStartedAt || now) > 30_000)
        const over = tab ? (tab.status === 'finished' || tab.status === 'idle' || tab.status === 'exited') : !!current.organizeSessionId
        const timedOut = now - (current.organizeStartedAt || now) > ORGANIZE_TIMEOUT_MS
        if (!failedToStart && !over && !timedOut) return
        // Triage is over: split what it looked at. The session stays open for the user to read.
        try {
          const tasks = await fetchTasksFresh(projectId, current.milestoneId)
          const { ready, blocked, skipped } = splitTriaged(tasks, current.candidates || [], terminalTabsStore.get())
          const earlier = new Set((current.blocked || []).map(t => t.id))
          const allBlocked = [...tasks.filter(t => earlier.has(t.id) && t.status === 'todo' && t.blocker), ...blocked]
          patch(projectId, { phase: 'running', queue: ready, blocked: allBlocked.map(toQueued), total: ready.length, skipped })
          askQuestions(projectId, allBlocked)
          if (!ready.length) patch(projectId, { idleSince: now })
        } catch { /* try again next tick */ }
        return
      }

      // A run that began with nothing but blocked tasks skips the triage.
      if (current.needsQuestions) {
        if (now - bootedAt < BOOT_GRACE_MS && current.startedAt < bootedAt) return
        try {
          const tasks = await fetchTasksFresh(projectId, current.milestoneId)
          const ids = new Set((current.blocked || []).map(t => t.id))
          patch(projectId, { needsQuestions: false })
          askQuestions(projectId, tasks.filter(t => ids.has(t.id) && t.blocker))
        } catch { /* try again next tick */ }
        return
      }

      // Answered tasks join the queue by themselves.
      if (current.phase === 'running' && current.blocked?.length) {
        try {
          const tasks = await fetchTasks(projectId, current.milestoneId)
          const byId = new Map(tasks.map(t => [t.id, t]))
          const still: QueuedTask[] = []
          const freed: QueuedTask[] = []
          const dropped: WorkRun['skipped'] = []
          for (const entry of current.blocked) {
            const t = byId.get(entry.id)
            if (!t || t.status !== 'todo') continue
            if (t.blocker) still.push(entry)
            else if (!t.description?.trim()) dropped.push({ number: t.number, title: t.title, reason: 'no description' })
            else freed.push(toQueued(t))
          }
          if (still.length !== current.blocked.length) {
            patch(projectId, r => ({
              blocked: still,
              queue: [...r.queue, ...freed],
              total: r.total + freed.length,
              skipped: [...r.skipped, ...dropped],
            }))
            return
          }
        } catch { /* the next tick looks again */ }
      }

      if (current.phase !== 'running' || current.paused || !current.queue.length || launching.has(projectId)) return
      if (now - bootedAt < BOOT_GRACE_MS) return

      const view = viewOf(current, tabs, now)
      if (view.working + view.asking >= current.parallel) return
      if (countActiveAgents(tabs) >= GLOBAL_AGENT_CAP) return

      launching.add(projectId)
      emit()
      try {
        const head = current.queue[0]
        // Fresh look: the task may have moved, or got a session by hand, since the run began.
        const tasks = await fetchTasksFresh(projectId, current.milestoneId)
        const task = tasks.find(t => t.id === head.id)
        if (!task || task.status !== 'todo' || hasLiveSession(terminalTabsStore.get(), task.id)) {
          patch(projectId, r => ({
            queue: r.queue.slice(1),
            total: r.total - 1,
            skipped: [...r.skipped, { number: head.number, title: head.title, reason: task ? 'no longer To Do' : 'deleted' }],
          }))
          return
        }
        const sessionId = await launch(current, task)
        if (!sessionId) {
          patch(projectId, { phase: 'error', error: { taskId: head.id, number: head.number } })
          return
        }
        patch(projectId, r => ({
          queue: r.queue.filter(q => q.id !== head.id),
          started: [...r.started, { taskId: head.id, number: head.number, title: head.title, sessionId, at: Date.now() }],
        }))
        queryClient.invalidateQueries({ queryKey: ['tasks', projectId] })
        queryClient.invalidateQueries({ queryKey: ['tasks', 'all'] })
        await new Promise(r => setTimeout(r, LAUNCH_GAP_MS))
      } catch {
        patch(projectId, r => ({ phase: 'error', error: { taskId: r.queue[0]?.id || '', number: r.queue[0]?.number } }))
      } finally {
        launching.delete(projectId)
        emit()
      }
    }

    const fetchTasksFresh = async (projectId: string, milestoneId: string) => {
      await queryClient.invalidateQueries({ queryKey: ['work-queue-tasks', projectId, milestoneId], refetchType: 'none' })
      return fetchTasks(projectId, milestoneId)
    }

    const tick = async () => {
      if (busy) return
      busy = true
      try {
        for (const projectId of Object.keys(runs)) await step(projectId)

        // A run with nothing left and everything seen goes away by itself.
        const tabs = terminalTabsStore.get()
        const now = Date.now()
        for (const run of Object.values(runs)) {
          const view = viewOf(run, tabs, now)
          if (view.state !== 'review') {
            if (run.idleSince) patch(run.projectId, { idleSince: undefined })
            continue
          }
          if (!run.idleSince) { patch(run.projectId, { idleSince: now }); continue }
          const allSeen = run.started.every(e => run.snap?.[e.taskId]?.status === 'done') && view.toReview === 0
          if (allSeen && run.started.length && !run.blocked?.length && now - run.idleSince > 15_000) remove(run.projectId)
        }
      } finally {
        busy = false
      }
    }

    const interval = window.setInterval(() => { void tick() }, TICK_MS)
    void tick()
    return () => window.clearInterval(interval)
  }, [queryClient])
}
