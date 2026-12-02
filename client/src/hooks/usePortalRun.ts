import { useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { useAiResolve } from '@/hooks/useAiResolve'
import { terminalTabsStore } from '@/hooks/useTerminalTabs'
import { DEFAULT_AGENT_ID, agentLabel } from '@/hooks/useAgents'
import { GLOBAL_AGENT_CAP, NO_CONFIRM_FLAGS, countActiveAgents } from '@/hooks/useWorkQueue'
import type { Task } from '@/hooks/useTasks'

/**
 * A client asked, in the portal, to run a task (the owner approved it in the
 * inbox). The server announces it as `portal-run`; this window starts the
 * session the way the Run button does and tells the server how it went.
 * Nothing here adds to the prompt, picks YOLO or answers the agent: it is the
 * default agent, like "Work on tasks", and the same limits apply.
 *
 * One at a time. A request this window cannot take now is answered `deferred`
 * and the inbox sends it again at its next sync.
 */

interface PortalRunEvent { actionId: string; projectId: string; taskId: string; author: string; publish?: boolean }

/** The server waits 15 s for an answer; the window gives up a little before. */
const OPEN_TIMEOUT_MS = 13_000

const inFlight = new Set<string>()

export function usePortalRunEngine() {
  const queryClient = useQueryClient()
  const runAiResolve = useAiResolve()
  const runRef = useRef(runAiResolve)
  runRef.current = runAiResolve

  useEffect(() => {
    let chain: Promise<void> = Promise.resolve()

    const report = (actionId: string, body: { state?: 'started' | 'deferred'; error?: string }) =>
      api.reportPortalRun(actionId, body).catch(() => { /* the server gave up on this one: the resend handles it */ })

    const handle = async (e: PortalRunEvent) => {
      try {
        const { tasks } = await api.getTasks(e.projectId)
        const task = (tasks as Task[]).find(t => t.id === e.taskId)
        if (!task) return void await report(e.actionId, { error: 'task not found in this project' })
        if (task.status !== 'todo' && task.status !== 'backlog') return void await report(e.actionId, { error: 'task is not in To Do or Backlog' })
        const tabs = terminalTabsStore.get()
        if (tabs.some(t => t.taskId === task.id && t.status !== 'exited')) return void await report(e.actionId, { error: 'task already has a session' })
        if (countActiveAgents(tabs) >= GLOBAL_AGENT_CAP) return void await report(e.actionId, { state: 'deferred' })

        const agents = await queryClient.fetchQuery({ queryKey: ['agents'], queryFn: api.getAgents, staleTime: 60_000 }).catch(() => undefined)
        const agentId = task.agent || agents?.defaultAgent || DEFAULT_AGENT_ID
        const noConfirm = agents?.agents.find(a => a.id === agentId)?.args
        const unguarded = noConfirm ? NO_CONFIRM_FLAGS.find(f => noConfirm.includes(f)) : undefined

        const outcome = await new Promise<{ id: string | null; error?: string; timedOut?: boolean }>(resolve => {
          const timer = window.setTimeout(() => resolve({ id: null, timedOut: true }), OPEN_TIMEOUT_MS)
          void runRef.current(task, {
            quiet: true,
            background: true,
            portalActionId: e.actionId,
            portalPublish: e.publish === true,
            onResult: (id, error) => { window.clearTimeout(timer); resolve({ id, error }) },
          })
        })

        if (outcome.id) {
          await report(e.actionId, { state: 'started' })
          const what = `#${task.number ?? '?'}${e.author ? ` for ${e.author}` : ''}`
          if (unguarded) {
            toast.warning(`Client-requested run started on ${what}`, {
              description: `${agentLabel(agents?.agents, agentId)} runs without asking for permission (${unguarded}).`,
              duration: 12_000,
            })
          } else {
            toast.message(`Client-requested run started on ${what}`, { duration: 6_000 })
          }
          queryClient.invalidateQueries({ queryKey: ['tasks', e.projectId] })
          queryClient.invalidateQueries({ queryKey: ['tasks', 'all'] })
        } else if (outcome.timedOut || /limit reached/.test(outcome.error || '')) {
          await report(e.actionId, { state: 'deferred' })
        } else {
          await report(e.actionId, { error: (outcome.error || 'could not open the session').slice(0, 200) })
        }
      } catch (err: any) {
        await report(e.actionId, { error: String(err?.message || 'could not start the run').slice(0, 200) })
      }
    }

    const onEvent = (event: Event) => {
      const detail = (event as CustomEvent<PortalRunEvent>).detail
      if (!detail?.actionId || inFlight.has(detail.actionId)) return
      inFlight.add(detail.actionId)
      chain = chain.then(() => handle(detail)).catch(() => {}).finally(() => { inFlight.delete(detail.actionId) })
    }
    window.addEventListener('shipyard:portal-run', onEvent)
    return () => window.removeEventListener('shipyard:portal-run', onEvent)
  }, [queryClient])
}
