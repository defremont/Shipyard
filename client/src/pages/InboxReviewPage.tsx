import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, ChevronDown, ChevronRight, ExternalLink, Link2, Send, X } from 'lucide-react'
import { toast } from 'sonner'
import { api, type InboxReviewDemand } from '@/lib/api'
import { useProjects } from '@/hooks/useProjects'
import { useInboxStatus } from '@/hooks/useInbox'
import type { Task } from '@/hooks/useTasks'
import { shortAgo } from '@/lib/activityFeed'
import { cn } from '@/lib/utils'

/**
 * The WhatsApp inbox's review, inside Shipyard: read what the client said,
 * pick the project and where it lands (new task or a note on one that exists),
 * then send or discard. The web area stays for the phone; the token never
 * leaves the server (it relays through /api/inbox/review).
 */

const PRIORITIES = [['urgent', 'Urgent'], ['high', 'High'], ['medium', 'Medium'], ['low', 'Low']] as const
const EFFORTS = [1, 2, 3, 5, 8]
const STATUS = { backlog: 'backlog', todo: 'inbox', in_progress: 'in progress', done: 'done' } as Record<string, string>

const select = 'h-7 rounded border bg-background px-1.5 text-xs outline-none focus:ring-1 focus:ring-ring'

function useProjectTasks(projectId: string | null) {
  // Same key the task viewer uses for a project's full list.
  return useQuery({
    queryKey: ['tasks', projectId ?? '', 'all'],
    queryFn: () => api.getTasks(projectId!).then(r => r.tasks as Task[]),
    enabled: !!projectId,
    staleTime: 30_000,
  })
}

/** Clients folded by hand stay folded the next time the page opens. */
const CLOSED_KEY = 'shipyard:inbox-review-closed'

function readClosed(): Set<string> {
  try {
    const saved = JSON.parse(localStorage.getItem(CLOSED_KEY) || '[]')
    if (Array.isArray(saved)) return new Set(saved)
  } catch { /* storage unavailable */ }
  return new Set()
}

function toggled(set: Set<string>, key: string): Set<string> {
  const next = new Set(set)
  if (!next.delete(key)) next.add(key)
  return next
}

const clientKey = (d: InboxReviewDemand) => d.jid || d.contact_name

/** Editable copy of a server value: follows it until the user types over it. */
function useDraft(server: string) {
  const [value, setValue] = useState(server)
  const last = useRef(server)
  useEffect(() => {
    const previous = last.current
    last.current = server
    setValue(current => current === previous ? server : current)
  }, [server])
  return [value, setValue] as const
}

const DemandCard = memo(function DemandCard({ d, open, onToggle, projects, webUrl }: {
  d: InboxReviewDemand
  open: boolean
  onToggle: (id: string) => void
  projects: { id: string; name: string }[]
  webUrl: string
}) {
  const queryClient = useQueryClient()
  const [title, setTitle] = useDraft(d.title)
  const [description, setDescription] = useDraft(d.description)
  const { data: tasks } = useProjectTasks(open ? d.project_id : null)
  const options = useMemo(() => {
    const list = tasks || []
    return [...list.filter(t => t.status !== 'done'), ...list.filter(t => t.status === 'done').slice(0, 30)]
  }, [tasks])
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['inbox-review'] })
    queryClient.invalidateQueries({ queryKey: ['inbox-review-count'] })
  }

  const update = useMutation({
    mutationFn: (body: Parameters<typeof api.updateInboxDemand>[1]) => api.updateInboxDemand(d.id, body),
    onSuccess: refresh,
    onError: (err: any) => toast.error(err.message),
  })
  const approve = useMutation({
    mutationFn: async () => {
      // Text edited and not yet saved goes along.
      if (title !== d.title || description !== d.description) await api.updateInboxDemand(d.id, { title, description })
      return api.approveInboxDemand(d.id)
    },
    onSuccess: () => { toast.success(`#${d.seq} sent to Shipyard`); refresh() },
    onError: (err: any) => toast.error(err.message),
  })
  const discard = useMutation({
    mutationFn: () => api.discardInboxDemand(d.id),
    onSuccess: () => { toast(`#${d.seq} discarded`); refresh() },
    onError: (err: any) => toast.error(err.message),
  })

  const openDoubts = d.doubts.filter(x => !x.answer && !x.dismissed)
  const busy = update.isPending || approve.isPending || discard.isPending
  const projectName = projects.find(p => p.id === d.project_id)?.name
  const Chevron = open ? ChevronDown : ChevronRight

  const sendButton = (
    <button disabled={busy || !d.project_id} onClick={() => approve.mutate()}
      // Keeps the focus in the field: its blur would start a save and disable
      // this button before the click lands. Sending saves the text anyway.
      onMouseDown={e => e.preventDefault()}
      title={d.project_id ? 'Send to Shipyard' : 'Pick a project first'}
      className="inline-flex h-6 shrink-0 items-center gap-1 rounded bg-primary px-2 text-[11px] font-medium text-primary-foreground disabled:opacity-50">
      <Send className="h-3 w-3" />Send
    </button>
  )

  if (!open) {
    return (
      <article className={cn('flex items-center gap-2 rounded-md border bg-card pr-2 transition-colors hover:border-muted-foreground/30', d.duplicate_of && 'border-warning/40')}>
        <button onClick={() => onToggle(d.id)} aria-expanded={false} title={title}
          className="flex min-w-0 flex-1 items-center gap-2 py-1.5 pl-2 text-left">
          <Chevron className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <span className="shrink-0 font-mono text-[10px] text-subtle-foreground">#{d.seq}</span>
          <span className="min-w-0 flex-1 truncate text-[13px]">{title}</span>
          <span className="flex shrink-0 items-center gap-2 text-[10px] text-subtle-foreground">
            {d.duplicate_of && <span className="text-warning">repeats #{d.duplicate_of.seq}</span>}
            {openDoubts.length > 0 && <span className="text-warning">{openDoubts.length} question{openDoubts.length > 1 ? 's' : ''}</span>}
            {d.kind === 'admin' && <span>admin</span>}
            <span className="max-w-[220px] truncate">
              {projectName ?? 'No project'}{d.target?.taskId ? ` · note on #${d.target.number ?? '?'}` : ''}
            </span>
            <span className="tabular-nums" title={new Date(d.created_at).toLocaleString()}>{shortAgo(Date.parse(d.created_at), Date.now())}</span>
          </span>
        </button>
        {sendButton}
      </article>
    )
  }

  return (
    <article className={cn('anim-rise rounded-lg border bg-card', d.duplicate_of && 'border-warning/40')}>
      <div className="flex items-center gap-2 border-b px-2 py-1.5">
        <button onClick={() => onToggle(d.id)} aria-expanded aria-label="Collapse" title="Collapse"
          className="shrink-0 text-muted-foreground hover:text-foreground">
          <Chevron className="h-3.5 w-3.5" />
        </button>
        <span className="font-mono text-[10px] text-subtle-foreground">#{d.seq}</span>
        <input
          value={title}
          onChange={e => setTitle(e.target.value)}
          onBlur={() => {
            if (!title.trim()) setTitle(d.title)
            else if (title !== d.title) update.mutate({ title })
          }}
          className="min-w-0 flex-1 bg-transparent text-[13px] font-medium outline-none"
          aria-label="Title"
        />
        <span className="shrink-0 text-[10px] text-subtle-foreground" title={new Date(d.created_at).toLocaleString()}>
          {shortAgo(Date.parse(d.created_at), Date.now())}
        </span>
      </div>

      <div className="grid items-start gap-3 p-3 md:grid-cols-[1fr_minmax(260px,38%)]">
        <div className="min-w-0 space-y-2">
          <textarea
            value={description}
            onChange={e => setDescription(e.target.value)}
            onBlur={() => { if (description !== d.description) update.mutate({ description }) }}
            rows={3}
            className="w-full resize-y rounded border bg-background px-2 py-1.5 text-xs leading-relaxed outline-none focus:ring-1 focus:ring-ring"
            aria-label="What to do"
          />
          {d.duplicate_of && (
            <p className="flex items-center gap-1.5 text-[11px] text-warning">
              <AlertTriangle className="h-3 w-3" />
              Repeats #{d.duplicate_of.seq}, sent to the same task in the last 24 h. Discard it if nothing is new.
            </p>
          )}
          {openDoubts.length > 0 && (
            <div className="rounded border border-warning/30 px-2 py-1.5 text-[11px]">
              <div className="mb-0.5 text-warning">{openDoubts.length} open question{openDoubts.length > 1 ? 's' : ''} — answer them in the web area</div>
              {openDoubts.map((x, i) => <div key={i} className="text-muted-foreground">• {x.q}</div>)}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-1.5">
            <select className={select} value={d.project_id ?? ''} disabled={busy}
              onChange={e => update.mutate({ projectId: e.target.value || null, targetTaskId: null })} aria-label="Project">
              <option value="">No project</option>
              {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <select className={select} value={d.priority} disabled={busy}
              onChange={e => update.mutate({ priority: e.target.value })} aria-label="Priority">
              {PRIORITIES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <select className={select} value={d.effort ?? ''} disabled={busy}
              onChange={e => update.mutate({ effort: e.target.value ? Number(e.target.value) : null })} aria-label="Effort">
              <option value="">Effort —</option>
              {EFFORTS.map(n => <option key={n} value={n}>{n} pt{n > 1 ? 's' : ''}</option>)}
            </select>
            <button
              disabled={busy}
              onClick={() => update.mutate({ kind: d.kind === 'admin' ? 'code' : 'admin' })}
              className="h-7 rounded border px-2 text-[11px] text-muted-foreground hover:text-foreground"
              title="Code changes the system; admin is a quote, a payment, a meeting, an access"
            >
              {d.kind === 'admin' ? 'admin' : 'code'}
            </button>
          </div>
          {d.project_id && (
            <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <Link2 className="h-3 w-3 shrink-0" />
              <span className="shrink-0">Lands as</span>
              <select className={cn(select, 'min-w-0 flex-1')} value={d.target?.taskId ?? ''} disabled={busy}
                onChange={e => update.mutate({ targetTaskId: e.target.value || null })} aria-label="Destination">
                <option value="">a new task</option>
                {/* The current target may be outside the list (an older done task). */}
                {d.target?.taskId && !options.some(t => t.id === d.target!.taskId) && (
                  <option value={d.target.taskId}>a note on #{d.target.number ?? '?'} {d.target.title ?? ''}</option>
                )}
                {options.map(t => (
                  <option key={t.id} value={t.id}>a note on #{t.number ?? '?'} {t.title.slice(0, 70)} ({STATUS[t.status] || t.status})</option>
                ))}
              </select>
            </label>
          )}
        </div>

        {/* A long audio scrolls in here instead of stretching the page. */}
        <div className="scrollbar-dark max-h-60 min-w-0 space-y-1.5 overflow-y-auto rounded border bg-background/50 p-2">
          <div className="text-[11px] font-medium text-muted-foreground">{d.contact_name} said</div>
          {d.messages.length === 0 && <div className="text-[11px] text-subtle-foreground">No message linked</div>}
          {d.messages.map(m => (
            <div key={m.id} className={cn('text-[11px] leading-relaxed', m.from_me ? 'text-subtle-foreground' : 'text-foreground/90', 'whitespace-pre-line break-words')}>
              <span className="mr-1 text-[10px] uppercase text-subtle-foreground">{m.from_me ? 'you' : m.kind}</span>
              {m.body || <span className="italic text-subtle-foreground">(not read yet)</span>}
            </div>
          ))}
        </div>
      </div>

      <div className="flex items-center gap-2 border-t px-3 py-1.5">
        <a href={`${webUrl}/#/demanda/${d.id}`} target="_blank" rel="noreferrer"
          className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground">
          <ExternalLink className="h-3 w-3" />Web area
        </a>
        <span className="flex-1" />
        <button disabled={busy} onClick={() => discard.mutate()}
          className="inline-flex h-6 items-center gap-1 rounded border px-2 text-[11px] text-muted-foreground hover:text-foreground">
          <X className="h-3 w-3" />Discard
        </button>
        {sendButton}
      </div>
    </article>
  )
})

export function InboxReviewPage() {
  const { data: status } = useInboxStatus()
  const { data: projects } = useProjects()
  const { data, error, isLoading } = useQuery({
    queryKey: ['inbox-review'],
    queryFn: api.getInboxReview,
    enabled: !!status?.configured,
    refetchInterval: 30_000,
  })
  const [kind, setKind] = useState<'all' | 'code' | 'admin'>('all')
  const projectList = useMemo(() => (projects || []).map(p => ({ id: p.id, name: p.name })).sort((a, b) => a.name.localeCompare(b.name)), [projects])

  const groups = useMemo(() => {
    const map = new Map<string, InboxReviewDemand[]>()
    for (const d of data?.demands || []) {
      if (kind !== 'all' && (d.kind === 'admin' ? 'admin' : 'code') !== kind) continue
      const key = clientKey(d)
      const list = map.get(key) || []
      list.push(d)
      map.set(key, list)
    }
    return [...map.entries()]
  }, [data, kind])
  const [closed, setClosed] = useState(readClosed)
  const [openIds, setOpenIds] = useState<Set<string>>(() => new Set())
  const saveClosed = (next: Set<string>) => {
    setClosed(next)
    try { localStorage.setItem(CLOSED_KEY, JSON.stringify([...next])) } catch { /* storage unavailable */ }
  }
  const toggleDemand = useCallback((id: string) => setOpenIds(prev => toggled(prev, id)), [])
  const expandAll = () => {
    saveClosed(new Set())
    setOpenIds(new Set((data?.demands || []).map(d => d.id)))
  }
  const collapseAll = () => {
    saveClosed(new Set((data?.demands || []).map(clientKey)))
    setOpenIds(new Set())
  }
  const adminCount = (data?.demands || []).filter(d => d.kind === 'admin').length

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[1100px] px-6 py-4">
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <h1 className="text-lg font-semibold">WhatsApp review</h1>
          <span className="text-xs text-muted-foreground">{data ? `${data.count} waiting` : ''}</span>
          <span className="flex-1" />
          {groups.length > 0 && (
            <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
              <button onClick={expandAll} className="hover:text-foreground">Expand all</button>
              <button onClick={collapseAll} className="hover:text-foreground">Collapse all</button>
            </div>
          )}
          {adminCount > 0 && (
            <div className="flex rounded border p-0.5 text-[11px]">
              {(['all', 'code', 'admin'] as const).map(k => (
                <button key={k} onClick={() => setKind(k)}
                  className={cn('rounded px-2 py-0.5', kind === k ? 'bg-accent text-foreground' : 'text-muted-foreground')}>
                  {k === 'all' ? 'All' : k === 'code' ? 'Code' : `Admin ${adminCount}`}
                </button>
              ))}
            </div>
          )}
        </div>
        {!status?.configured && <p className="text-sm text-muted-foreground">Connect the WhatsApp inbox in Settings → AI &amp; Integrations.</p>}
        {error && <p className="text-sm text-destructive">{(error as Error).message}</p>}
        {isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
        {data && data.demands.length === 0 && <p className="text-sm text-muted-foreground">Nothing to review.</p>}
        {groups.map(([client, list]) => {
          const isOpen = !closed.has(client)
          const Chevron = isOpen ? ChevronDown : ChevronRight
          return (
            <section key={client} className="mb-3">
              <h2>
                <button onClick={() => saveClosed(toggled(closed, client))} aria-expanded={isOpen}
                  className="flex w-full items-center gap-1.5 py-1 text-left text-xs font-medium text-muted-foreground transition-colors hover:text-foreground">
                  <Chevron className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{list[0].contact_name}</span>
                  <span className="tabular-nums text-subtle-foreground">{list.length}</span>
                </button>
              </h2>
              {/* Hidden, not unmounted: text still being saved is not lost when a client folds. */}
              <div className={cn('space-y-1.5 pt-1', !isOpen && 'hidden')}>
                {list.map(d => (
                  <DemandCard key={`${d.id}:${d.merged_at ?? ''}`} d={d} open={openIds.has(d.id)} onToggle={toggleDemand}
                    projects={projectList} webUrl={data!.url} />
                ))}
              </div>
            </section>
          )
        })}
      </div>
    </div>
  )
}
