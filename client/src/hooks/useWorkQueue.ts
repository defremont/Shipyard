import { useEffect, useRef, useSyncExternalStore } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { useAiResolve } from '@/hooks/useAiResolve'
import { terminalTabsStore, useTerminalTabs, type TerminalTabInfo } from '@/hooks/useTerminalTabs'
import type { Task } from '@/hooks/useTasks'

/**
 * "Work on tasks": a queue of To Do tasks started as agent sessions, a few at
 * a time. It lives in the client (the server has no queue): state in a small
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
  milestoneId: string
  agent?: string
  parallel: number
  /** What the user (or an error) set. `organizing` and `running` are the live ones. */
  phase: 'organizing' | 'running' | 'stopped' | 'error'
  paused: boolean
  organizeSessionId?: string
  organizeStartedAt?: number
  queue: QueuedTask[]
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

export type WorkState = 'organizing' | 'starting' | 'running' | 'waiting' | 'review' | 'paused' | 'stopped' | 'error'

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
 * The To Do tasks a run would take, in board order: not the ones that already
 * have a session, and not the ones with no description (listed apart).
 */
export function selectRunnable(tasks: Task[], tabs: TerminalTabInfo[]): { ready: Task[]; skipped: WorkRun['skipped'] } {
  const todo = tasks.filter(t => t.status === 'todo').sort((a, b) => a.order - b.order)
  const ready: Task[] = []
  const skipped: WorkRun['skipped'] = []
  for (const task of todo) {
    if (hasLiveSession(tabs, task.id)) continue
    if (!task.description?.trim()) {
      skipped.push({ number: task.number, title: task.title, reason: 'no description' })
      continue
    }
    ready.push(task)
  }
  return { ready: ready.slice(0, MAX_TASKS_PER_RUN), skipped }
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
  else if (!queued && !working && !asking) state = 'review'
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
    if (run.organizeSessionId === sessionId) return 'Organizing the backlog'
    const i = run.started.findIndex(e => e.sessionId === sessionId)
    if (i >= 0) {
      const e = run.started[i]
      return `${e.number != null ? `#${e.number} · ` : ''}${i + 1} of ${run.total}`
    }
  }
  return null
}

// ── Actions ─────────────────────────────────────────────────────────────

export function buildOrganizePrompt(projectName: string, projectId: string, milestoneId: string, port = 5420): string {
  const milestone = milestoneId && milestoneId !== 'default' ? ` (milestoneId: ${milestoneId})` : ''
  return [
    `# Organize the To Do list: ${projectName}`,
    '',
    `Project ID: ${projectId}${milestone}`,
    '',
    'Use the Shipyard MCP tools: list_tasks (status todo), get_task, bulk_update_tasks, reorder_tasks. If they are not available, use the REST API at http://localhost:' + port + ' (GET /api/projects/' + projectId + '/tasks, PUT .../tasks/<id>, POST .../tasks/reorder with {"taskIds": [...]}).',
    '',
    '1. Read the To Do tasks (title, description, technical notes).',
    '2. Put them in the order they should be done: what others depend on first, urgent and high priority early, and tasks that touch the same part of the code next to each other.',
    '3. Give an effort (1, 2, 3, 5 or 8) only to tasks that have none.',
    '4. Save the order with reorder_tasks, listing every To Do task id of this project' + (milestone ? ' and milestone' : '') + '.',
    '',
    'Do not change status, title, description or priority. Do not edit code. Do not start any task: another process starts them after you. Finish with one line saying what you moved.',
  ].join('\n')
}

export function hasActiveRun(projectId: string): boolean {
  const run = runs[projectId]
  return !!run && run.phase !== 'stopped' && !(run.phase === 'running' && !run.queue.length && !run.started.length)
}

export interface StartOptions {
  projectId: string
  projectName: string
  milestoneId: string
  agent?: string
  parallel: number
  organize: boolean
  tasks: QueuedTask[]
  skipped: WorkRun['skipped']
}

export function startRun(o: StartOptions) {
  const now = Date.now()
  const run: WorkRun = {
    projectId: o.projectId,
    milestoneId: o.milestoneId,
    ...(o.agent ? { agent: o.agent } : {}),
    parallel: Math.min(MAX_PARALLEL, Math.max(1, o.parallel)),
    phase: o.organize ? 'organizing' : 'running',
    paused: false,
    queue: o.organize ? [] : o.tasks,
    started: [],
    total: o.tasks.length,
    skipped: o.skipped,
    startedAt: now,
    ...(o.organize ? { organizeStartedAt: now } : {}),
  }
  runs = { ...runs, [o.projectId]: run }
  emit()
  if (!o.organize) return
  window.dispatchEvent(new CustomEvent('shipyard:open-terminal', {
    detail: {
      projectId: o.projectId,
      type: 'ai-manage',
      label: 'Organize',
      background: true,
      prompt: buildOrganizePrompt(o.projectName, o.projectId, o.milestoneId, Number(window.location.port) === 5421 ? 5420 : (Number(window.location.port) || 5420)),
      ...(o.agent ? { agent: o.agent } : {}),
      onResult: (sessionId: string | null) => {
        // No session: skip the organizing and work on the list as it stands.
        if (sessionId) patch(o.projectId, { organizeSessionId: sessionId })
        else patch(o.projectId, { organizeStartedAt: 0 })
      },
    },
  }))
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
        // Organizing is over: take the list as it now is. The session stays open for the user to read.
        try {
          const tasks = await fetchTasksFresh(projectId, current.milestoneId)
          const { ready, skipped } = selectRunnable(tasks, terminalTabsStore.get())
          patch(projectId, {
            phase: 'running',
            queue: ready.map(t => ({ id: t.id, number: t.number, title: t.title })),
            total: ready.length,
            skipped,
          })
          if (!ready.length) patch(projectId, { idleSince: now })
        } catch { /* try again next tick */ }
        return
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
          if (allSeen && run.started.length && now - run.idleSince > 15_000) remove(run.projectId)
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
