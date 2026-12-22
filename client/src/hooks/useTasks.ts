import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { scheduleAutoSync as scheduleAutoSyncPush } from '@/lib/sync/autoSync'

export type EffortPoints = 1 | 2 | 3 | 5 | 8

export interface ForecastScopeSummary {
  taskCount: number
  estimatedDevelopmentMs: number
  likelyLowMs: number
  likelyHighMs: number
}

export interface TaskAttachment {
  id: string
  name: string
  url: string
  mimeType?: string
  bytes?: number
  isImage?: boolean
  date?: string
  source: 'trello' | 'inbox'
}

export interface TaskComment {
  id: string
  author?: string
  text: string
  date: string
  source: 'trello'
}

export interface TaskBlocker {
  questions: string
  /** Who it depends on; unset = you. */
  waitingOn?: string
  /** Ready-to-send text for that person. */
  message?: string
  askedAt: string
}

export interface Task {
  id: string
  number?: number
  projectId: string
  milestoneId?: string
  title: string
  description: string
  priority: 'urgent' | 'high' | 'medium' | 'low'
  effort?: EffortPoints
  effortSource?: 'claude' | 'manual' | 'backfill'
  effortConfidence?: 'low' | 'medium' | 'high'
  status: 'backlog' | 'todo' | 'in_progress' | 'done'
  prompt?: string
  /** Private notes the agent reads but no sync provider ever receives. */
  context?: string
  /** Which CLI runs this task — see useAgents(). Unset means Claude Code. */
  agent?: string
  /** Done bug or problem: why it happened. */
  rootCause?: string
  /** Done task: what was done to solve it. */
  resolution?: string
  /** Open questions: Work on tasks does not start it while set. */
  blocker?: TaskBlocker
  createdAt: string
  updatedAt: string
  order: number
  inboxAt?: string
  inProgressAt?: string
  doneAt?: string
  needsReview?: boolean
  /** Last client follow-up from the WhatsApp inbox appended to this task. */
  followUpAt?: string
  /** Never shown in the client's portal. */
  internal?: boolean
  subtasks?: { id: string; title: string; done: boolean }[]
  /** Pulled from the remote board (Trello) — read-only in Shipyard. */
  attachments?: TaskAttachment[]
  comments?: TaskComment[]
  /** The cross-project list endpoint sends counts instead of the bodies. */
  attachmentCount?: number
  commentCount?: number
  /** Isolated checkout this task runs in, when worktree per task is on. */
  worktreePath?: string
  worktreeBranch?: string
}

export interface TaskForecast {
  generatedAt: string
  confidence: 'low' | 'medium' | 'high'
  history: {
    completedWithDevelopmentTime: number
    completedWithQueueTime: number
    medianDevelopmentMs: number | null
    medianQueueMs: number | null
    throughputLast30Days: number
    completedWithEffort: number
    unclassifiedTaskCount: number
  }
  scope: {
    taskCount: number
    inboxCount: number
    inProgressCount: number
    estimatedDevelopmentMs: number
    likelyLowMs: number
    likelyHighMs: number
    estimatedQueueMs: number | null
  }
  breakdown: {
    inbox: ForecastScopeSummary
    backlog: ForecastScopeSummary
    inboxAndBacklog: ForecastScopeSummary
    inProgress: ForecastScopeSummary
  }
  tasks: Array<{
    taskId: string
    estimatedDevelopmentMs: number
    remainingDevelopmentMs: number
    likelyLowMs: number
    likelyHighMs: number
    sampleSize: number
    source: 'project-effort' | 'global-effort' | 'project-priority' | 'project' | 'global-priority' | 'global' | 'none'
  }>
}

/**
 * Cross-project task list. This is the most expensive endpoint (it reads every
 * project's task file) and it has many consumers, including components that
 * stay mounted on every page — so it polls slowly. The board's own
 * `useTasks(projectId)` is what stays at 5s. Mutations invalidate this key, so
 * anything the user does still shows up immediately.
 *
 * Pass `enabled: false` from components that only need the data while open.
 */
export function useAllTasks(options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: ['tasks', 'all'],
    queryFn: async () => {
      const data = await api.getAllTasks()
      return data.tasks as Task[]
    },
    enabled: options?.enabled ?? true,
    refetchInterval: 30000,
  })
}

export function useTasks(projectId: string | undefined, milestoneId?: string) {
  return useQuery({
    queryKey: ['tasks', projectId, milestoneId || 'all'],
    queryFn: async () => {
      if (!projectId) return []
      const data = await api.getTasks(projectId, milestoneId)
      return data.tasks as Task[]
    },
    enabled: !!projectId,
    refetchInterval: 5000,
  })
}

export function useTaskForecast(projectId: string | undefined, milestoneId?: string) {
  return useQuery({
    queryKey: ['task-forecast', projectId, milestoneId || 'all'],
    queryFn: async () => {
      if (!projectId) return null
      return api.getTaskForecast(projectId, milestoneId) as Promise<TaskForecast>
    },
    enabled: !!projectId,
    refetchInterval: 30_000,
  })
}

export function useCreateTask() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ projectId, ...data }: { projectId: string; title: string; description?: string; priority?: string; effort?: EffortPoints; effortSource?: 'claude' | 'manual'; status?: string; prompt?: string; rootCause?: string; resolution?: string; milestoneId?: string; subtasks?: { id: string; title: string; done: boolean }[] }) =>
      api.createTask(projectId, data),
    onSuccess: (_, variables) => {
      // Invalidate all task queries for this project (including milestone-scoped)
      queryClient.invalidateQueries({ queryKey: ['tasks', variables.projectId] })
      queryClient.invalidateQueries({ queryKey: ['task-forecast', variables.projectId] })
      queryClient.invalidateQueries({ queryKey: ['tasks', 'all'] })
      scheduleAutoSyncPush(variables.projectId)
    },
  })
}

export function useUpdateTask() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ projectId, taskId, ...data }: { projectId: string; taskId: string; [key: string]: any }) =>
      api.updateTask(projectId, taskId, data),
    onMutate: async (variables) => {
      const { projectId, taskId, ...data } = variables

      // Cancel outgoing refetches so they don't overwrite our optimistic update
      await queryClient.cancelQueries({ queryKey: ['tasks', projectId] })
      await queryClient.cancelQueries({ queryKey: ['tasks', 'all'] })

      // Snapshot current data for rollback
      const previousTasks = queryClient.getQueryData<Task[]>(['tasks', projectId])
      const previousAllTasks = queryClient.getQueryData<Task[]>(['tasks', 'all'])

      // Optimistically update project tasks
      // Clearing the unseen mark is no edit: the server keeps updatedAt too.
      const onlySeen = Object.keys(data).every(k => k === 'needsReview') && data.needsReview === false
      const updater = (old: Task[] | undefined) => {
        if (!old) return old
        return old.map(t => t.id === taskId ? { ...t, ...data, ...(onlySeen ? {} : { updatedAt: new Date().toISOString() }) } : t)
      }
      queryClient.setQueryData<Task[]>(['tasks', projectId], updater)
      queryClient.setQueryData<Task[]>(['tasks', 'all'], updater)

      return { previousTasks, previousAllTasks, projectId }
    },
    onError: (_err, _variables, context) => {
      // Rollback on error
      if (context) {
        queryClient.setQueryData(['tasks', context.projectId], context.previousTasks)
        queryClient.setQueryData(['tasks', 'all'], context.previousAllTasks)
      }
    },
    onSettled: (_, __, variables) => {
      // Always refetch to sync with server state
      queryClient.invalidateQueries({ queryKey: ['tasks', variables.projectId] })
      queryClient.invalidateQueries({ queryKey: ['task-forecast', variables.projectId] })
      queryClient.invalidateQueries({ queryKey: ['tasks', 'all'] })
      scheduleAutoSyncPush(variables.projectId)
    },
  })
}

/**
 * Append a dated note to a task's prompt, optionally moving it at the same
 * time — the Review tab's "Needs changes" action.
 */
export function useAddTaskNote() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ projectId, taskId, note, status }: { projectId: string; taskId: string; note: string; status?: Task['status'] }) =>
      api.addTaskNote(projectId, taskId, note, status),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['tasks', variables.projectId] })
      queryClient.invalidateQueries({ queryKey: ['task-forecast', variables.projectId] })
      queryClient.invalidateQueries({ queryKey: ['tasks', 'all'] })
      scheduleAutoSyncPush(variables.projectId)
    },
  })
}

export function useDeleteTask() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ projectId, taskId }: { projectId: string; taskId: string }) =>
      api.deleteTask(projectId, taskId),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['tasks', variables.projectId] })
      queryClient.invalidateQueries({ queryKey: ['task-forecast', variables.projectId] })
      queryClient.invalidateQueries({ queryKey: ['tasks', 'all'] })
      scheduleAutoSyncPush(variables.projectId)
    },
  })
}

export function useBulkUpdateTasks() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ projectId, taskIds, data }: { projectId: string; taskIds: string[]; data: Record<string, any> }) =>
      api.bulkUpdateTasks(projectId, taskIds, data),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['tasks', variables.projectId] })
      queryClient.invalidateQueries({ queryKey: ['task-forecast', variables.projectId] })
      queryClient.invalidateQueries({ queryKey: ['tasks', 'all'] })
      scheduleAutoSyncPush(variables.projectId)
    },
  })
}

export function useBulkDeleteTasks() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ projectId, taskIds }: { projectId: string; taskIds: string[] }) =>
      api.bulkDeleteTasks(projectId, taskIds),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['tasks', variables.projectId] })
      queryClient.invalidateQueries({ queryKey: ['task-forecast', variables.projectId] })
      queryClient.invalidateQueries({ queryKey: ['tasks', 'all'] })
      scheduleAutoSyncPush(variables.projectId)
    },
  })
}

export function useImportTasks() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ projectId, tasks }: { projectId: string; tasks: any[] }) =>
      api.importTasks(projectId, tasks),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['tasks', variables.projectId] })
      queryClient.invalidateQueries({ queryKey: ['task-forecast', variables.projectId] })
      queryClient.invalidateQueries({ queryKey: ['tasks', 'all'] })
      scheduleAutoSyncPush(variables.projectId)
    },
  })
}

export function useImportAllTasks() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (tasks: any[]) => api.importAllTasks(tasks),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] })
      queryClient.invalidateQueries({ queryKey: ['task-forecast'] })
    },
  })
}

export function useApplyCsvChanges() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ projectId, changes }: { projectId: string; changes: { update: any[]; create: any[]; remove: string[] } }) =>
      api.applyCsvChanges(projectId, changes),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['tasks', variables.projectId] })
      queryClient.invalidateQueries({ queryKey: ['task-forecast', variables.projectId] })
      queryClient.invalidateQueries({ queryKey: ['tasks', 'all'] })
      scheduleAutoSyncPush(variables.projectId)
    },
  })
}

export function useReorderTasks() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ projectId, taskIds }: { projectId: string; taskIds: string[] }) =>
      api.reorderTasks(projectId, taskIds),
    onMutate: async (variables) => {
      const { projectId, taskIds } = variables

      await queryClient.cancelQueries({ queryKey: ['tasks', projectId] })

      const previousTasks = queryClient.getQueryData<Task[]>(['tasks', projectId])

      // Optimistically reorder
      queryClient.setQueryData<Task[]>(['tasks', projectId], (old) => {
        if (!old) return old
        return old.map(t => {
          const idx = taskIds.indexOf(t.id)
          return idx !== -1 ? { ...t, order: idx } : t
        })
      })

      return { previousTasks, projectId }
    },
    onError: (_err, _variables, context) => {
      if (context) {
        queryClient.setQueryData(['tasks', context.projectId], context.previousTasks)
      }
    },
    onSettled: (_, __, variables) => {
      queryClient.invalidateQueries({ queryKey: ['tasks', variables.projectId] })
      queryClient.invalidateQueries({ queryKey: ['task-forecast', variables.projectId] })
      queryClient.invalidateQueries({ queryKey: ['tasks', 'all'] })
      scheduleAutoSyncPush(variables.projectId)
    },
  })
}
