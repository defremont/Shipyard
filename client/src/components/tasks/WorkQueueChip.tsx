import { useNavigate } from 'react-router-dom'
import { Check, ChevronDown, CirclePause, LayoutGrid, Square, X } from 'lucide-react'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { dismissRun, pauseRun, resumeRun, retryRun, stopRun, type WorkRunView } from '@/hooks/useWorkQueue'
import { useTabs } from '@/hooks/useTabs'
import { cn } from '@/lib/utils'

function label(run: WorkRunView): { text: string; tone: string } {
  const q = run.queued
  switch (run.state) {
    case 'organizing': return { text: 'Triaging tasks…', tone: 'text-muted-foreground' }
    case 'starting': return { text: `Starting ${Math.min(run.started.length + 1, run.parallel)} of ${Math.min(run.parallel, run.total)}…`, tone: 'text-muted-foreground' }
    case 'running': return { text: `${run.working} working · ${q} queued`, tone: 'text-muted-foreground' }
    case 'waiting': return { text: `Waiting for you${q ? ` · ${q} queued` : ''}`, tone: 'text-warning' }
    case 'blocked': return { text: `${run.blocked?.length || 0} waiting for answers`, tone: 'text-warning' }
    case 'review': return { text: run.toReview ? `Done · ${run.toReview} to review` : 'Done', tone: 'text-success' }
    case 'paused': return { text: `Paused · ${q} queued`, tone: 'text-muted-foreground' }
    case 'stopped': return { text: q ? `Stopped · ${q} left` : 'Stopped', tone: 'text-muted-foreground' }
    case 'error': return { text: `Could not start ${run.error?.number != null ? `#${run.error.number}` : 'a task'}`, tone: 'text-destructive' }
  }
}

/** The state of one "Work on tasks" run, with the controls that never touch a session. */
export function WorkQueueChip({ run, showProject, projectName }: { run: WorkRunView; showProject?: boolean; projectName?: string }) {
  const navigate = useNavigate()
  const { openTab } = useTabs()
  const { text, tone } = label(run)
  const ended = run.state === 'review' || run.state === 'blocked' || run.state === 'stopped' || run.state === 'error'
  const waiting = run.blocked?.length || 0
  const live = run.state === 'organizing' || run.state === 'starting' || run.state === 'running' || run.state === 'waiting' || run.state === 'paused'

  const openDone = () => {
    openTab(run.projectId)
    navigate(`/project/${run.projectId}`)
    window.dispatchEvent(new CustomEvent('shipyard:focus-workspace'))
    window.dispatchEvent(new CustomEvent('shipyard:workspace-mode', { detail: { mode: 'tasks' } }))
  }

  return (
    <div className="flex shrink-0 items-center gap-1">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button className={cn('flex h-7 items-center gap-1.5 rounded-md border px-2 text-[11px] transition-colors hover:bg-accent', tone)} title="Work on tasks">
            {run.state === 'review'
              ? <Check className="h-3 w-3" />
              : <span className={cn('h-1.5 w-1.5 rounded-full bg-current', (run.state === 'organizing' || run.state === 'running') && 'anim-breathe')} />}
            {showProject && projectName && <span className="max-w-[110px] truncate text-muted-foreground">{projectName} ·</span>}
            <span className="tabular-nums">{text}</span>
            <ChevronDown className="h-3 w-3 text-subtle-foreground" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          <DropdownMenuItem onClick={() => navigate('/agents')}><LayoutGrid />Open grid</DropdownMenuItem>
          {(run.state === 'review' || run.state === 'blocked') && <DropdownMenuItem onClick={openDone}>Open the board</DropdownMenuItem>}
          {waiting > 0 && run.questionsSessionId && (
            <DropdownMenuItem onClick={() => window.dispatchEvent(new CustomEvent('shipyard:focus-terminal', { detail: { sessionId: run.questionsSessionId } }))}>
              Answer questions ({waiting})
            </DropdownMenuItem>
          )}
          {live && run.state !== 'organizing' && (
            run.paused
              ? <DropdownMenuItem onClick={() => resumeRun(run.projectId)}>Resume queue</DropdownMenuItem>
              : <DropdownMenuItem onClick={() => pauseRun(run.projectId)}><CirclePause />Pause queue</DropdownMenuItem>
          )}
          {live && <DropdownMenuItem onClick={() => stopRun(run.projectId)}><Square />Stop queue</DropdownMenuItem>}
          {run.state === 'stopped' && run.queued > 0 && <DropdownMenuItem onClick={() => resumeRun(run.projectId)}>Resume queue</DropdownMenuItem>}
          {run.skipped.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <div className="px-2 py-1 text-[11px] text-subtle-foreground">
                Skipped: {run.skipped.map(s => `${s.number != null ? `#${s.number} ` : ''}${s.reason}`).join(', ')}
              </div>
            </>
          )}
          {ended && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => dismissRun(run.projectId)}><X />Dismiss</DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {run.state === 'error' && (
        <button onClick={() => retryRun(run.projectId)} className="h-7 rounded-md border px-2 text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">
          Retry
        </button>
      )}
    </div>
  )
}

/** The button that opens the dialog. */
export function openWorkOnTasks(projectId?: string) {
  window.dispatchEvent(new CustomEvent('shipyard:work-on-tasks', { detail: { projectId } }))
}
