import { useEffect, useMemo, useState } from 'react'
import { useQueries } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, Play } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { AgentSelect } from '@/components/tasks/AgentSelect'
import { api } from '@/lib/api'
import { useProjects } from '@/hooks/useProjects'
import { useAllTasks, type Task } from '@/hooks/useTasks'
import { useAgents, DEFAULT_AGENT_ID } from '@/hooks/useAgents'
import { useWorktrees } from '@/hooks/useWorktrees'
import { useTerminalTabs } from '@/hooks/useTerminalTabs'
import {
  DEFAULT_PARALLEL, GLOBAL_AGENT_CAP, MAX_PARALLEL, MAX_TRIAGE, NO_CONFIRM_FLAGS,
  countActiveAgents, hasActiveRun, selectForRun, startRun,
} from '@/hooks/useWorkQueue'
import { cn } from '@/lib/utils'

/**
 * Confirmation for "Work on tasks": which projects, how many agents at once,
 * whether the triage also orders the backlog. Lives in the Layout (like AiResolveHost)
 * because the palette that can open it unmounts on close. Open it with
 * `shipyard:work-on-tasks` and `detail: { projectId? }`.
 */

/** Flags that make an agent act without asking. */

const milestoneOf = (projectId: string) => {
  try { return localStorage.getItem(`shipyard:milestone:${projectId}`) || 'default' } catch { return 'default' }
}

function Checkbox({ checked, onChange, label, className }: { checked: boolean; onChange: (v: boolean) => void; label: string; className?: string }) {
  return (
    <label className={cn('flex cursor-pointer items-center gap-2 text-xs', className)}>
      <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} className="h-3.5 w-3.5 accent-[hsl(var(--primary))]" />
      {label}
    </label>
  )
}

export function WorkOnTasksDialog({ open, initialProjectId, onOpenChange }: { open: boolean; initialProjectId?: string; onOpenChange: (open: boolean) => void }) {
  const navigate = useNavigate()
  const { data: projects } = useProjects()
  const { data: allTasks } = useAllTasks({ enabled: open })
  const { data: agentData } = useAgents()
  const { data: worktrees } = useWorktrees()
  const tabs = useTerminalTabs()

  const [selected, setSelected] = useState<string[]>([])
  const [parallel, setParallel] = useState(DEFAULT_PARALLEL)
  const [reorder, setReorder] = useState(true)
  const [agent, setAgent] = useState<string | undefined>()
  const [anyway, setAnyway] = useState(false)

  useEffect(() => {
    if (!open) return
    setSelected(initialProjectId ? [initialProjectId] : [])
    setParallel(DEFAULT_PARALLEL)
    setReorder(true)
    setAgent(undefined)
    setAnyway(false)
  }, [open, initialProjectId])

  const candidates = useMemo(() => {
    const counts = new Map<string, number>()
    for (const t of allTasks || []) if (t.status === 'todo') counts.set(t.projectId, (counts.get(t.projectId) || 0) + 1)
    return (projects || [])
      .filter(p => counts.has(p.id) || p.id === initialProjectId)
      .map(p => ({ project: p, todo: counts.get(p.id) || 0 }))
      .sort((a, b) => b.todo - a.todo)
  }, [allTasks, projects, initialProjectId])

  const chosen = useMemo(() => (projects || []).filter(p => selected.includes(p.id)), [projects, selected])

  const taskQueries = useQueries({
    queries: chosen.map(p => ({
      queryKey: ['work-dialog-tasks', p.id, milestoneOf(p.id)],
      queryFn: async () => (await api.getTasks(p.id, milestoneOf(p.id) !== 'default' ? milestoneOf(p.id) : undefined)).tasks as Task[],
      enabled: open,
      staleTime: 0,
    })),
  })
  const gitQueries = useQueries({
    queries: chosen.map(p => ({
      queryKey: ['git-pending', p.id],
      queryFn: () => api.getGitPending(p.id),
      enabled: open && (p.isGitRepo || (p.subRepos?.length || 0) > 0),
      staleTime: 0,
    })),
  })

  const rows = chosen.map((project, i) => {
    const tasks = taskQueries[i]?.data
    const { candidates: fresh, blocked } = tasks ? selectForRun(tasks, tabs) : { candidates: [], blocked: [] }
    const uncommitted = (gitQueries[i]?.data?.repos || []).reduce((n, r) => n + r.uncommitted, 0)
    return { project, tasks, fresh, blocked, uncommitted, busy: hasActiveRun(project.id) }
  })

  const noGit = chosen.filter(p => !p.isGitRepo && !(p.subRepos?.length))
  const multiRepo = chosen.filter(p => (p.subRepos?.length || 0) > 0)
  const worktreeOff = worktrees ? !worktrees.enabled : false
  const lockReason = worktreeOff
    ? 'worktree'
    : noGit.length ? 'git'
    : multiRepo.length ? 'repos'
    : null
  const effectiveParallel = lockReason ? 1 : parallel

  const running = countActiveAgents(tabs)
  const slots = Math.max(0, GLOBAL_AGENT_CAP - running)
  const wanted = effectiveParallel * Math.max(1, chosen.length)
  const uncommittedTotal = rows.reduce((n, r) => n + r.uncommitted, 0)

  const agentId = agent || agentData?.defaultAgent || DEFAULT_AGENT_ID
  const agentDef = agentData?.agents.find(a => a.id === agentId)
  const noConfirm = agentDef ? NO_CONFIRM_FLAGS.find(f => (agentDef.args || '').includes(f)) : undefined

  const loading = taskQueries.some(q => q.isLoading)
  const withWork = rows.filter(r => (r.fresh.length > 0 || r.blocked.length > 0) && !r.busy)
  const canStart = chosen.length > 0 && !loading && withWork.length > 0 && slots > 0
    && (uncommittedTotal === 0 || anyway)

  const toggle = (id: string) => setSelected(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id])

  const start = () => {
    if (!canStart) return
    for (const r of withWork) {
      startRun({
        projectId: r.project.id,
        projectName: r.project.name,
        milestoneId: milestoneOf(r.project.id),
        agent,
        parallel: Math.min(effectiveParallel, Math.max(1, slots)),
        reorder,
        candidates: r.fresh.map(t => ({ id: t.id, number: t.number, title: t.title })),
        blocked: r.blocked.map(t => ({ id: t.id, number: t.number, title: t.title })),
      })
    }
    onOpenChange(false)
  }

  const milestoneName = (projectId: string) => {
    const id = milestoneOf(projectId)
    return id === 'default' ? 'General' : id
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        // minmax(0,1fr): sem isso um título longo (truncate) alarga a coluna do grid
        className="max-h-[88vh] grid-cols-[minmax(0,1fr)] gap-3 overflow-y-auto sm:max-w-[520px]"
        onKeyDown={e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); start() } }}
      >
        <DialogHeader>
          <DialogTitle className="text-sm">Work on tasks</DialogTitle>
        </DialogHeader>

        {/* Scope */}
        {initialProjectId && candidates.length <= 1 ? (
          <p className="text-xs text-muted-foreground">
            {chosen[0]?.name} <span className="text-subtle-foreground">· {chosen[0] ? milestoneName(chosen[0].id) : ''}</span>
          </p>
        ) : (
          <ul className="max-h-40 divide-y overflow-y-auto rounded-md border">
            {candidates.length === 0 && <li className="px-3 py-2 text-xs text-subtle-foreground">No project has a task in To Do.</li>}
            {candidates.map(({ project, todo }) => (
              <li key={project.id} className="flex items-center gap-2 px-3 py-1.5">
                <Checkbox checked={selected.includes(project.id)} onChange={() => toggle(project.id)} label={project.name} className="min-w-0 flex-1 [&>span]:truncate" />
                <span className="text-[11px] tabular-nums text-subtle-foreground">{todo} to do</span>
              </li>
            ))}
          </ul>
        )}

        {/* Parallel agents */}
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-medium">Agents in parallel</span>
          <div className="flex h-7 items-center rounded-md border bg-muted/30 p-0.5" role="radiogroup" aria-label="Agents in parallel">
            {Array.from({ length: MAX_PARALLEL }, (_, i) => i + 1).map(n => {
              const blocked = (lockReason !== null && n > 1) || n > slots
              return (
                <button
                  key={n}
                  role="radio"
                  aria-checked={effectiveParallel === n}
                  disabled={blocked}
                  onClick={() => setParallel(n)}
                  className={cn(
                    'h-6 w-8 rounded text-[11px] font-medium tabular-nums transition-colors disabled:cursor-not-allowed disabled:opacity-40',
                    effectiveParallel === n ? 'bg-background text-foreground' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {n}
                </button>
              )
            })}
          </div>
        </div>
        <p className="-mt-1.5 text-[11px] text-subtle-foreground">
          {running} already running, {slots} slot{slots === 1 ? '' : 's'} left (limit {GLOBAL_AGENT_CAP} agents at once)
        </p>

        {/* Triage */}
        <div>
          <p className="mb-1.5 text-[11px] text-subtle-foreground">
            A triage runs first. Tasks an agent can finish alone start right away; the others go to one
            "Questions" agent, and each one starts once you answer.
          </p>
          <Checkbox checked={reorder} onChange={setReorder} label="Also reorder the list" />
          <p className="ml-[22px] mt-0.5 text-[11px] text-subtle-foreground">
            Groups related tasks and estimates effort.
          </p>
        </div>

        {/* Preview */}
        {rows.map(r => (
          <div key={r.project.id} className="rounded-md border px-3 py-2">
            <p className="mb-1 text-[11px] text-subtle-foreground">
              {rows.length > 1 && <span className="text-muted-foreground">{r.project.name} · </span>}
              {r.busy ? 'A run is already open for this project' : r.fresh.length ? `To triage: ${r.fresh.length}` : 'Nothing new to triage'}
            </p>
            {!r.busy && r.fresh.slice(0, 4).map(t => (
              <p key={t.id} className="truncate text-xs"><span className="tabular-nums text-muted-foreground">#{t.number} </span>{t.title}</p>
            ))}
            {!r.busy && !r.tasks && <p className="text-xs text-subtle-foreground">Loading…</p>}
            {!r.busy && r.tasks && !r.fresh.length && !r.blocked.length && <p className="text-xs text-subtle-foreground">No task in To Do without a session.</p>}
            {!r.busy && r.fresh.length > 4 && (
              <p className="mt-0.5 text-[11px] text-subtle-foreground">And {r.fresh.length - 4} more{r.fresh.length === MAX_TRIAGE ? ` (limit ${MAX_TRIAGE} per triage)` : ''}</p>
            )}
            {!r.busy && r.blocked.length > 0 && (
              <p className="mt-0.5 truncate text-[11px] text-warning">
                Waiting for answers: {r.blocked.map(t => `#${t.number}`).join(', ')}
              </p>
            )}
          </div>
        ))}

        {/* Warnings */}
        {lockReason === 'worktree' && (
          <Notice>
            Parallel agents need a worktree per task. Turn it on in{' '}
            <button className="underline underline-offset-2 hover:text-foreground" onClick={() => { onOpenChange(false); navigate('/settings') }}>Settings</button>.
          </Notice>
        )}
        {lockReason === 'git' && <Notice>No git: changes cannot be isolated or reviewed. Running one agent at a time.</Notice>}
        {lockReason === 'repos' && <Notice>This project has several repositories. Running one agent at a time.</Notice>}
        {running + wanted > 4 && <Notice>More than 4 agents at once can run the machine out of memory.</Notice>}
        {noConfirm && (
          <Notice>
            {agentDef?.name} runs without asking for permission ({noConfirm}). Choose another agent, or a custom one, to change that.
          </Notice>
        )}
        {uncommittedTotal > 0 && (
          <Notice>
            {uncommittedTotal} uncommitted file{uncommittedTotal === 1 ? '' : 's'} in the project. Agents will work next to them.
            <Checkbox checked={anyway} onChange={setAnyway} label="Start anyway" className="mt-1.5" />
          </Notice>
        )}

        <DialogFooter className="items-center gap-2 sm:justify-between">
          <AgentSelect value={agent} onChange={setAgent} />
          <div className="flex items-center gap-2">
            <Button size="sm" variant="ghost" className="text-xs" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button size="sm" className="gap-1.5 text-xs" disabled={!canStart} onClick={start} title="Ctrl+Enter">
              <Play className="h-3.5 w-3.5" />
              Start
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex gap-2 rounded-md border border-warning/40 px-3 py-2 text-xs text-muted-foreground">
      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
      <div className="min-w-0">{children}</div>
    </div>
  )
}

/** Mounted in the Layout: opens the dialog on `shipyard:work-on-tasks`. */
export function WorkOnTasksHost() {
  const [state, setState] = useState<{ open: boolean; projectId?: string }>({ open: false })
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ projectId?: string } | undefined>).detail
      setState({ open: true, projectId: detail?.projectId })
    }
    window.addEventListener('shipyard:work-on-tasks', handler)
    return () => window.removeEventListener('shipyard:work-on-tasks', handler)
  }, [])
  return <WorkOnTasksDialog open={state.open} initialProjectId={state.projectId} onOpenChange={open => setState(s => ({ ...s, open }))} />
}
