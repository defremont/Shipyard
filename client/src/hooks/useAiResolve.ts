import { useCallback } from 'react'
import { toast } from 'sonner'
import { useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import type { Task } from '@/hooks/useTasks'

/**
 * Start an AI session for a task: fetch the prompt, then ask the terminal
 * panel to open a tab running the chosen agent.
 *
 * Shared by the kanban and the command palette so both send the same event —
 * the panel is the only thing that knows how to create a session.
 */
export function useAiResolve() {
  const queryClient = useQueryClient()
  return useCallback(async (task: Task, options?: {
    feedback?: string
    agent?: string
    /** The work queue starts many: no toast per task. */
    quiet?: boolean
    /** Not asked for by a click: open the tab without switching to it. */
    background?: boolean
    /** Called with the new session's id, or null when the session could not be made. */
    onResult?: (sessionId: string | null, error?: string) => void
    /** The run a client asked for through the portal: the server checks it before opening the session. */
    portalActionId?: string
    /** Client-requested run: true = the owner allowed publishing, false = commit only. */
    portalPublish?: boolean
  }) => {
    try {
      const { prompt } = await api.getAiResolvePrompt(task.projectId, task.id, options?.feedback, !!options?.portalActionId, options?.portalPublish)
      const agent = options?.agent || task.agent
      window.dispatchEvent(new CustomEvent('shipyard:open-terminal', {
        detail: {
          projectId: task.projectId,
          type: 'ai-resolve',
          taskId: task.id,
          taskNumber: task.number,
          prompt,
          ...(agent ? { agent } : {}),
          ...(options?.onResult ? { onResult: options.onResult } : {}),
          ...(options?.portalActionId ? { portalActionId: options.portalActionId } : {}),
          ...(options?.background ? { background: true } : {}),
        },
      }))
      if (!options?.quiet) toast.success('AI resolution started')
      // The server moves the task to In Progress when the session opens;
      // give it a moment, then show it without waiting for the next poll.
      window.setTimeout(() => {
        queryClient.invalidateQueries({ queryKey: ['tasks', task.projectId] })
        queryClient.invalidateQueries({ queryKey: ['tasks', 'all'] })
      }, 1500)
    } catch (err: any) {
      toast.error(err.message || 'Failed to start AI resolution')
      options?.onResult?.(null, err.message)
    }
  }, [queryClient])
}
