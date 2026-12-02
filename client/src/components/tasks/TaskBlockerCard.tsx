import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Copy } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import type { Task } from '@/hooks/useTasks'

/**
 * What a task is waiting for, with the message to send when it depends on
 * someone else, and the two ways out: answer it, or unblock it as it is.
 */
export function TaskBlockerCard({ task }: { task: Task }) {
  const blocker = task.blocker!
  const queryClient = useQueryClient()
  const [answer, setAnswer] = useState('')
  const [saving, setSaving] = useState(false)

  const resolve = async () => {
    setSaving(true)
    try {
      await api.resolveTaskBlocker(task.projectId, task.id, answer.trim() || undefined)
      queryClient.invalidateQueries({ queryKey: ['tasks', task.projectId] })
      queryClient.invalidateQueries({ queryKey: ['tasks', 'all'] })
      toast.success(`#${task.number ?? '?'} unblocked`)
    } catch (err: any) {
      toast.error(err.message || 'Could not unblock the task')
    } finally {
      setSaving(false)
    }
  }

  const copy = () => {
    void navigator.clipboard.writeText(blocker.message || '')
    toast.success('Message copied')
  }

  return (
    <div className="space-y-2 rounded-md border border-warning/40 p-3">
      <p className="text-xs font-medium text-warning">{blocker.waitingOn ? `Waiting on ${blocker.waitingOn}` : 'Needs your answer'}</p>
      <p className="whitespace-pre-wrap text-sm leading-relaxed">{blocker.questions}</p>
      {blocker.message && (
        <div className="rounded-md bg-muted/50 p-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-subtle-foreground">Message to send</span>
            <Button variant="ghost" size="sm" className="h-6 gap-1 text-[11px]" onClick={copy}><Copy className="h-3 w-3" />Copy</Button>
          </div>
          <p className="whitespace-pre-wrap text-xs leading-relaxed">{blocker.message}</p>
        </div>
      )}
      <textarea
        value={answer}
        onChange={e => setAnswer(e.target.value)}
        placeholder="Answer (saved in the private context)"
        rows={3}
        className="w-full resize-y rounded-md border bg-background px-2 py-1.5 text-xs outline-none focus-visible:ring-1 focus-visible:ring-ring"
      />
      <Button size="sm" className="h-7 text-xs" disabled={saving} onClick={resolve}>
        {answer.trim() ? 'Save answer and unblock' : 'Unblock without answer'}
      </Button>
    </div>
  )
}
