import { useCallback, useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type InboxQueue } from '@/lib/api'
import { buildQueue, type Queue } from '@/lib/queue'
import { useAllTasks } from '@/hooks/useTasks'
import { useInboxStatus } from '@/hooks/useInbox'
import { useProjects } from '@/hooks/useProjects'
import { useTerminalTabs } from '@/hooks/useTerminalTabs'

const NO_INBOX: InboxQueue = { features: [], sendReady: false, contacts: [], notices: [], asks: [], deliveries: [] }

/** The queue and what its panels need. The title bar uses it for the count, so the polls are shared. */
export function useQueue() {
  const tabs = useTerminalTabs()
  const { data: projects } = useProjects()
  const { data: tasks } = useAllTasks()
  const { data: status } = useInboxStatus()
  const on = !!status?.configured
  const review = useQuery({ queryKey: ['inbox-review'], queryFn: api.getInboxReview, enabled: on, refetchInterval: 30_000, retry: false })
  const inbox = useQuery({ queryKey: ['inbox-queue'], queryFn: api.getInboxQueue, enabled: on, refetchInterval: 30_000, retry: false })
  const marks = useQuery({ queryKey: ['queue-marks'], queryFn: api.getQueueMarks, refetchInterval: 30_000 })
  const prep = useQuery({ queryKey: ['queue-prep'], queryFn: api.getQueuePrep, enabled: on, refetchInterval: 15_000, retry: false })

  // Moves a snoozed item back on its own.
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  const queue: Queue = useMemo(() => buildQueue({
    projectIds: new Set((projects || []).map(p => p.id)),
    tabs,
    tasks: tasks || [],
    demands: review.data?.demands || [],
    notices: inbox.data?.notices || [],
    prep: prep.data?.items || {},
    marks: marks.data?.marks || {},
    now,
  }), [projects, tabs, tasks, review.data, inbox.data, prep.data, marks.data, now])

  return {
    queue,
    projects,
    tasks: tasks || [],
    inbox: inbox.data || NO_INBOX,
    webUrl: review.data?.url || status?.url || '',
    prep: prep.data,
    inboxOn: on,
    loading: !tasks || !projects || !marks.data || (on && review.isLoading),
    error: on ? ((review.error || inbox.error) as Error | null) : null,
  }
}
export type QueueData = ReturnType<typeof useQueue>

/** Resolves when every source of the queue was read again: an item leaves the list once, without flickering back. */
export function useRefreshQueue() {
  const queryClient = useQueryClient()
  return useCallback(
    () => Promise.all([['tasks'], ['inbox-review'], ['inbox-review-count'], ['inbox-queue'], ['queue-marks'], ['queue-prep']].map(queryKey => queryClient.invalidateQueries({ queryKey }))),
    [queryClient],
  )
}
