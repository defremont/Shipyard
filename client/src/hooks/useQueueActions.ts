import { useMemo, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api, type InboxReviewDemand } from '@/lib/api'
import { pendingActions } from '@/lib/pendingActions'
import { useAiResolve } from '@/hooks/useAiResolve'
import { useRefreshQueue } from '@/hooks/useQueue'
import { terminalTabsStore } from '@/hooks/useTerminalTabs'
import { GLOBAL_AGENT_CAP, countActiveAgents } from '@/hooks/useWorkQueue'
import type { Task } from '@/hooks/useTasks'

const wait = (ms: number) => new Promise(resolve => window.setTimeout(resolve, ms))

/** The same text to the same person about the same item is the same message, even after a retry or a reload. */
async function messageKey(itemId: string, jid: string, text: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${itemId}|${jid}|${text}`))
  return [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 40)
}

export function useQueueActions() {
  const refresh = useRefreshQueue()
  const queryClient = useQueryClient()
  const run = useAiResolve()
  const runRef = useRef(run)
  runRef.current = run

  return useMemo(() => {
    const act = (itemIds: string[], label: string, commit: () => Promise<unknown>) =>
      pendingActions.add(itemIds, label, async () => { try { await commit() } finally { await refresh() } },
        err => toast.error(`${label}: not done`, { description: err.message, duration: 12_000 }))

    /** False when it had to stay in To Do, with the reason already shown. */
    const startAgent = async (task: Task, feedback?: string): Promise<boolean> => {
      const tabs = terminalTabsStore.get()
      const name = `#${task.number ?? '?'}`
      if (tabs.some(t => t.taskId === task.id && t.status !== 'exited')) {
        toast(`${name} already has an agent open`)
        return false
      }
      if (countActiveAgents(tabs) >= GLOBAL_AGENT_CAP) {
        toast.warning(`${name} is in To Do: ${GLOBAL_AGENT_CAP} agents are already working`)
        return false
      }
      const error = await new Promise<string | undefined>(resolve => {
        const timer = window.setTimeout(() => resolve('the terminal did not answer'), 20_000)
        void runRef.current(task, { quiet: true, background: true, feedback, onResult: (id, err) => { window.clearTimeout(timer); resolve(id ? undefined : err || 'could not open the session') } })
      })
      if (error) toast.error(`${name} is in To Do: ${error}`)
      return !error
    }

    /** The approved demand becomes a task at the next sync; force it and find which one. */
    const taskOfDemand = async (d: InboxReviewDemand): Promise<Task | null> => {
      for (let i = 0; i < 5; i++) {
        await api.syncInbox().catch(() => {})
        const { deliveries } = await api.getInboxDeliveries()
        const hit = deliveries.find(x => x.demandId === d.id)
        if (hit) return ((await api.getTasks(hit.projectId)).tasks as Task[]).find(t => t.id === hit.taskId) || null
        await wait(1500)
      }
      return null
    }

    return {
      act,
      refresh,
      startAgent,
      async approve(demands: { d: InboxReviewDemand; edit?: { title: string; description: string } }[], withAgent: boolean) {
        const failed: string[] = []
        for (const { d, edit } of demands) {
          try {
            if (edit) await api.updateInboxDemand(d.id, edit)
            await api.approveInboxDemand(d.id)
          } catch (err: any) {
            failed.push(`#${d.seq}: ${err.message}`)
            continue
          }
          if (!withAgent) continue
          const task = await taskOfDemand(d)
          if (!task) toast.warning(`#${d.seq} was approved but has not reached Shipyard yet; start it from To Do`)
          else await startAgent(task)
        }
        if (!withAgent) void api.syncInbox().catch(() => {})
        if (failed.length) throw new Error(failed.join('\n'))
      },
      async send(o: { itemId: string; jid: string; text: string; noticeId?: string; demandIds?: string[] }) {
        const sent = await api.sendToClient({ key: await messageKey(o.itemId, o.jid, o.text), jid: o.jid, text: o.text, noticeId: o.noticeId, demandIds: o.demandIds })
        if (sent.duplicate) toast.warning('This same message had already been sent', { description: `${new Date(sent.sentAt).toLocaleString()}. Nothing went out now.`, duration: 12_000 })
      },
      /** After the message went out: a failure here must not read as "not sent". */
      async portal(ask: () => Promise<unknown>) {
        try { await ask() } catch (err: any) { toast.warning('The message was sent, but the question is not in the portal', { description: err.message, duration: 12_000 }) }
      },
      markAsked: (ids: string[]) => api.setQueueMarks(ids.map(key => ({ key, askedAt: new Date().toISOString(), snoozedUntil: null }))),
      later: (ids: string[], until: Date) => api.setQueueMarks(ids.map(key => ({ key, snoozedUntil: until.toISOString() }))),
      backToQueue: async (ids: string[]) => { await api.setQueueMarks(ids.map(key => ({ key, snoozedUntil: null, askedAt: null }))); await queryClient.invalidateQueries({ queryKey: ['queue-marks'] }) },
      async markSeen(tasks: Task[]) {
        const byProject = new Map<string, string[]>()
        for (const t of tasks) byProject.set(t.projectId, [...(byProject.get(t.projectId) || []), t.id])
        for (const [projectId, ids] of byProject) await api.bulkUpdateTasks(projectId, ids, { needsReview: false })
      },
      choose: (sessionId: string, key: string) => api.writeToTerminalSession(sessionId, key),
      reply: async (sessionId: string, text: string) => {
        await api.writeToTerminalSession(sessionId, text)
        await wait(150)
        await api.writeToTerminalSession(sessionId, '\r')
      },
    }
  }, [refresh, queryClient])
}
export type QueueActions = ReturnType<typeof useQueueActions>
