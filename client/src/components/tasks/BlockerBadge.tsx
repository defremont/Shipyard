import { CircleHelp } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { Task } from '@/hooks/useTasks'

/** A task not started yet that is waiting for an answer, from you or from someone else. */
export function BlockerBadge({ task, className }: { task: Task; className?: string }) {
  const { blocker, status } = task
  if (!blocker || (status !== 'todo' && status !== 'backlog')) return null
  return (
    <span
      title={blocker.questions}
      className={cn('inline-flex min-w-0 items-center gap-1 whitespace-nowrap text-[10px] leading-none text-warning', className)}
    >
      <CircleHelp className="h-2.5 w-2.5 shrink-0" />
      <span className="truncate">{blocker.waitingOn ? `Waiting on ${blocker.waitingOn}` : 'Needs your answer'}</span>
    </span>
  )
}
