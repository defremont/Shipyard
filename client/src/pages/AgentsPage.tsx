import { memo, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowUp, Check, CornerDownLeft, GitCommit, Play, SquareTerminal } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { useProjects } from '@/hooks/useProjects'
import { useAllTasks } from '@/hooks/useTasks'
import { useTerminalTabs, type SessionStatus, type TerminalTabInfo } from '@/hooks/useTerminalTabs'
import { WorkQueueChip, openWorkOnTasks } from '@/components/tasks/WorkQueueChip'
import { sessionLineOf, useWorkRuns } from '@/hooks/useWorkQueue'
import { SessionStatusIcon } from '@/components/terminals/SessionStatusIcon'
import { ClientRequestedBadge } from '@/components/tasks/ClientRequestedBadge'
import { cn } from '@/lib/utils'

/**
 * Every agent and shell of every project on one screen, the ones waiting for
 * an answer first. Each card shows what the session settled on last and
 * whether its project still holds work that was not committed or pushed.
 * Click to open the terminal; a waiting agent can be answered from here.
 */

const GROUPS: { key: string; label: string; statuses: SessionStatus[] }[] = [
  { key: 'question', label: 'Waiting for you', statuses: ['question'] },
  { key: 'finished', label: 'Finished', statuses: ['finished'] },
  { key: 'busy', label: 'Working', statuses: ['busy'] },
  { key: 'rest', label: 'Idle and shells', statuses: ['idle', 'none', 'exited'] },
]

// 1 to 4 sessions fill the screen in one grid with no group headers; 5 or more
// go back to the grouped, fixed-height cards. The card grows up to the text the
// server sent (a few lines today), capped at 720px.
const FILL_GRID: Record<number, string> = {
  1: 'grid-cols-1 max-w-[960px] mx-auto w-full',
  2: 'grid-cols-1 min-[900px]:grid-cols-2',
  3: 'grid-cols-1 min-[900px]:grid-cols-2 min-[1280px]:grid-cols-3',
  4: 'grid-cols-1 min-[900px]:grid-cols-2 min-[1800px]:grid-cols-4',
}

function usePreviews(enabled: boolean) {
  return useQuery({
    queryKey: ['terminal-previews'],
    queryFn: api.getTerminalPreviews,
    enabled,
    // The server only keeps what the watcher already cleaned; this is a map read.
    refetchInterval: 3000,
  })
}

function ProjectGit({ projectId }: { projectId: string }) {
  // Same key as the task rail footer: one fetch serves both.
  const { data } = useQuery({
    queryKey: ['git-pending', projectId],
    queryFn: () => api.getGitPending(projectId),
    refetchInterval: 30000,
  })
  if (!data) return null
  const uncommitted = data.repos.reduce((n, r) => n + r.uncommitted, 0)
  const ahead = data.repos.reduce((n, r) => n + r.ahead, 0)
  if (!uncommitted && !ahead) {
    return <span className="inline-flex items-center gap-1 text-subtle-foreground"><Check className="h-3 w-3" />pushed</span>
  }
  return (
    <span className="inline-flex items-center gap-2 tabular-nums text-warning">
      {uncommitted > 0 && <span className="inline-flex items-center gap-0.5" title={`${uncommitted} uncommitted`}><GitCommit className="h-3 w-3" />{uncommitted}</span>}
      {ahead > 0 && <span className="inline-flex items-center gap-0.5" title={`${ahead} to push`}><ArrowUp className="h-3 w-3" />{ahead}</span>}
    </span>
  )
}

const AgentCard = memo(function AgentCard({ tab, projectName, lines, fill, index, runLine }: { tab: TerminalTabInfo; projectName: string; lines?: string[]; fill?: boolean; index: number; runLine?: string | null }) {
  const [answer, setAnswer] = useState('')
  const waiting = tab.status === 'question'

  const open = () => window.dispatchEvent(new CustomEvent('shipyard:focus-terminal', { detail: { sessionId: tab.sessionId } }))

  const send = async () => {
    const text = answer.trim()
    if (!text) return
    try {
      // Typed, then Enter a moment later: a burst ending in \r can read as a paste.
      await api.writeToTerminalSession(tab.sessionId, text)
      await new Promise(r => setTimeout(r, 150))
      await api.writeToTerminalSession(tab.sessionId, '\r')
      setAnswer('')
    } catch (err: any) {
      toast.error(err.message || 'Could not send')
    }
  }

  return (
    <div
      style={{ ['--i' as string]: Math.min(index, 8) }}
      className={cn(
        'anim-rise flex h-full min-h-[200px] min-w-0 flex-col rounded-lg border bg-card transition-colors duration-200 hover:border-muted-foreground/30',
        waiting && 'border-warning/50',
      )}
    >
      <button onClick={open} className="relative flex min-w-0 items-center gap-2 border-b px-3 py-2 text-left" title="Open this terminal">
        {tab.status === 'busy' && (
          <span className="absolute inset-x-0 bottom-0 h-px overflow-hidden">
            <span className="anim-sweep block h-px w-1/4 bg-muted-foreground/50" />
          </span>
        )}
        <SessionStatusIcon status={tab.status} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium">{tab.label || 'Terminal'}</span>
          <span className="block truncate text-[11px] text-muted-foreground">{projectName}</span>
          {tab.requestedBy && <ClientRequestedBadge author={tab.requestedBy} className="mt-1" />}
        </span>
        <SquareTerminal className="h-3.5 w-3.5 shrink-0 text-subtle-foreground" />
      </button>
      <button onClick={open} className={cn('flex min-h-0 flex-1 flex-col justify-end overflow-hidden px-3 py-2 text-left', fill && 'max-h-[640px]')}>
        {lines?.length ? (
          <pre className={cn('whitespace-pre-wrap break-words font-mono leading-[1.45] text-muted-foreground', fill ? 'text-xs' : 'text-[11px]')}>
            {lines.join('\n')}
          </pre>
        ) : (
          <span className="text-[11px] text-subtle-foreground">Nothing printed yet</span>
        )}
      </button>
      {waiting && (
        <form
          onSubmit={(e) => { e.preventDefault(); void send() }}
          className="flex items-center gap-1.5 border-t px-2 py-1.5"
        >
          <input
            value={answer}
            onChange={e => setAnswer(e.target.value)}
            placeholder="Answer (1, 2… picks an option)"
            className="h-7 min-w-0 flex-1 rounded border bg-background px-2 text-xs outline-none focus:ring-1 focus:ring-ring"
          />
          <button type="submit" title="Send" className="flex h-7 w-7 items-center justify-center rounded bg-primary text-primary-foreground">
            <CornerDownLeft className="h-3.5 w-3.5" />
          </button>
        </form>
      )}
      <div className="flex items-center justify-between border-t px-3 py-1.5 text-[11px]">
        <span className="min-w-0 truncate text-subtle-foreground">{runLine || 'git'}</span>
        <ProjectGit projectId={tab.projectId} />
      </div>
    </div>
  )
})

function EmptyAgents({ names }: { names: Map<string, string> }) {
  const { data: tasks } = useAllTasks()
  const rows = useMemo(() => {
    const counts = new Map<string, number>()
    for (const t of tasks || []) if (t.status === 'todo') counts.set(t.projectId, (counts.get(t.projectId) || 0) + 1)
    return [...counts.entries()].filter(([id]) => names.has(id)).sort((a, b) => b[1] - a[1]).slice(0, 6)
  }, [tasks, names])

  return (
    <div className="max-w-[640px]">
      <h2 className="text-sm font-semibold">No agents running</h2>
      <p className="mt-1 text-xs text-muted-foreground">Open Claude YOLO or a shell in any project and it shows up here.</p>
      {rows.length > 0 && (
        <ul className="anim-fade mt-4 divide-y rounded-lg border bg-card">
          {rows.map(([id, count]) => (
            <li key={id} className="flex items-center gap-3 px-3 py-2">
              <span className="min-w-0 flex-1 truncate text-xs">{names.get(id)}</span>
              <span className="text-[11px] tabular-nums text-subtle-foreground">{count} to do</span>
              <button onClick={() => openWorkOnTasks(id)} className="inline-flex h-6 items-center gap-1 rounded border px-2 text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"><Play className="h-3 w-3" />Work on tasks</button>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-4 text-[11px] text-subtle-foreground">Alt+A jumps to the next one waiting, from anywhere</p>
    </div>
  )
}

export function AgentsPage() {
  const tabs = useTerminalTabs()
  const { data: projects } = useProjects()
  const { data } = usePreviews(tabs.length > 0)
  const names = useMemo(() => new Map((projects || []).map(p => [p.id, p.name])), [projects])
  const runs = useWorkRuns()

  const groups = useMemo(() => GROUPS.map(g => ({
    ...g,
    tabs: tabs
      .filter(t => g.statuses.includes(t.status))
      .sort((a, b) => (names.get(a.projectId) || a.projectId).localeCompare(names.get(b.projectId) || b.projectId)),
  })).filter(g => g.tabs.length), [tabs, names])

  const fill = tabs.length > 0 && tabs.length <= 4
  const flat = useMemo(() => groups.flatMap(g => g.tabs), [groups])

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-[1800px] px-6 py-5">
        <div className="mb-4 flex items-baseline gap-3">
          <h1 className="text-lg font-semibold">Agents</h1>
          <span className="text-xs text-muted-foreground">
            {tabs.length ? `${tabs.length} session${tabs.length === 1 ? '' : 's'} in ${new Set(tabs.map(t => t.projectId)).size} project(s)` : 'No terminal open'}
          </span>
          <div className="ml-auto flex items-center gap-2">
            {runs.map(r => <WorkQueueChip key={r.projectId} run={r} showProject projectName={names.get(r.projectId)} />)}
            {tabs.length > 0 && <span className="hidden text-[11px] text-subtle-foreground min-[1100px]:inline">Alt+A jumps to the next one waiting</span>}
            <button onClick={() => openWorkOnTasks()} className="inline-flex h-7 items-center gap-1 rounded-md border px-2 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">
              <Play className="h-3.5 w-3.5" />Work on tasks
            </button>
          </div>
        </div>
        {tabs.length === 0 && <EmptyAgents names={names} />}
        {fill ? (
          <div className={cn('anim-stagger grid gap-3 [grid-auto-rows:minmax(200px,auto)]', FILL_GRID[tabs.length])}>
            {flat.map((tab, i) => (
              <AgentCard
                key={tab.sessionId}
                tab={tab}
                index={i}
                fill
                projectName={names.get(tab.projectId) || tab.projectId}
                lines={data?.previews[tab.sessionId]?.lines}
                runLine={sessionLineOf(runs, tab.sessionId)}
              />
            ))}
          </div>
        ) : groups.map(g => (
          <section key={g.key} className="mb-6">
            <h2 className="mb-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              {g.label} <span className="tabular-nums text-subtle-foreground">{g.tabs.length}</span>
            </h2>
            <div className="anim-stagger grid gap-3 [grid-auto-rows:240px] [grid-template-columns:repeat(auto-fit,minmax(320px,560px))]">
              {g.tabs.map((tab, i) => (
                <AgentCard
                  key={tab.sessionId + tab.status}
                  tab={tab}
                  index={i}
                  projectName={names.get(tab.projectId) || tab.projectId}
                  lines={data?.previews[tab.sessionId]?.lines}
                  runLine={sessionLineOf(runs, tab.sessionId)}
                />
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  )
}
