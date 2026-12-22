import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { PanelLeft, PanelRight, Plus } from 'lucide-react'
import { format, formatDistanceToNowStrict } from 'date-fns'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { GROUPS, nextMorning, plainTitle, type QueueItem } from '@/lib/queue'
import { getDraft } from '@/lib/drafts'
import { pendingActions, usePendingActions } from '@/lib/pendingActions'
import { useQueue } from '@/hooks/useQueue'
import { useQueueActions } from '@/hooks/useQueueActions'
import { useTabs } from '@/hooks/useTabs'
import { useTerminalTabs } from '@/hooks/useTerminalTabs'
import { SessionStatusIcon } from '@/components/terminals/SessionStatusIcon'
import { QueueDetail, demandDraft, type ItemAction } from '@/components/queue/QueueDetail'
import { CodePanel } from '@/components/queue/CodePanel'
import { ClientPanel } from '@/components/queue/ClientPanel'
import { SessionScreen, openSession } from '@/components/queue/SessionScreen'
import { NewRequestDialog } from '@/components/queue/NewRequestDialog'
import { Dashboard } from '@/pages/Dashboard'

/**
 * The landing page: one list with everything that waits for the owner, from
 * every project, and what it takes to settle each item without leaving it.
 * Every action waits a few seconds and can be undone (lib/pendingActions).
 */

type SideTab = 'code' | 'client' | 'terminal'
const SIDE_LABEL: Record<SideTab, string> = { code: 'Code', client: 'Client', terminal: 'Terminal' }
const DEFAULT_SIDE: Record<QueueItem['kind'], SideTab> = { agent: 'client', client: 'client', demand: 'client', review: 'code' }

const read = <T,>(key: string, fallback: T): T => { try { return JSON.parse(localStorage.getItem(`shipyard:queue-${key}`) || '') } catch { return fallback } }
const write = (key: string, value: unknown) => localStorage.setItem(`shipyard:queue-${key}`, JSON.stringify(value))

function useStored<T>(key: string, fallback: T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => read(key, fallback))
  return [value, useCallback((v: T) => { setValue(v); write(key, v) }, [key])]
}

const typing = (t: EventTarget | null) => {
  const el = t as HTMLElement | null
  return !!el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable || !!el.closest?.('.xterm, .cm-editor, [role="dialog"], [role="menu"]'))
}

const short = (iso: string) => (iso ? formatDistanceToNowStrict(new Date(iso)).replace(/ (second|minute|hour|day|month|year)s?/, (_, u) => (u === 'month' ? 'mo' : u[0])) : '')

export function QueuePage() {
  const data = useQueue()
  const actions = useQueueActions()
  const queryClient = useQueryClient()
  const { tabs: projectTabs, switchTab } = useTabs()
  const sessions = useTerminalTabs()
  const pending = usePendingActions()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [marked, setMarked] = useState<Set<string>>(new Set())
  const [project, setProject] = useState('')
  const [creating, setCreating] = useState<string | null>(null)
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [listOpen, setListOpen] = useStored('list-open', true)
  const [sideOpen, setSideOpen] = useStored('side-open', true)
  const [listW, setListW] = useStored('list-w', 300)
  const [sideW, setSideW] = useStored('side-w', 380)
  const [sideTabs, setSideTabs] = useStored<Partial<Record<QueueItem['kind'], SideTab>>>('side-tabs', {})
  const actionsRef = useRef<ItemAction[]>([])
  const lastIndex = useRef(0)
  const listRef = useRef<HTMLDivElement>(null)

  const taken = useMemo(() => new Set(pending.flatMap(p => p.itemIds)), [pending])
  const items = useMemo(() => data.queue.items.filter(i => !taken.has(i.id) && (!project || i.projectId === project)), [data.queue.items, taken, project])
  const parked = useMemo(() => [...data.queue.waiting, ...data.queue.later], [data.queue])
  const inProject = <T extends { projectId: string | null }>(list: T[]) => list.filter(i => !project || i.projectId === project)

  // Settling an item leaves the next one in its place already open.
  const current = items.find(i => i.id === selectedId) ?? (selectedId ? parked.find(i => i.id === selectedId && !taken.has(i.id)) : undefined) ?? items[Math.min(lastIndex.current, items.length - 1)]
  const index = current ? items.indexOf(current) : -1
  // Pinned as soon as it is on the screen: new items above must not swap what is being read.
  useEffect(() => { if (index >= 0) lastIndex.current = index }, [index])
  useEffect(() => { if (current && current.id !== selectedId) setSelectedId(current.id) }, [current, selectedId])
  useEffect(() => { listRef.current?.querySelector('[data-current="true"]')?.scrollIntoView({ block: 'nearest' }) }, [current?.id])

  const batch = items.filter(i => marked.has(i.id))
  const select = (item: QueueItem, e?: React.MouseEvent) => {
    if (e && (e.ctrlKey || e.metaKey)) {
      const next = new Set(marked.size || !current ? marked : [current.id])
      if (next.has(item.id)) next.delete(item.id)
      else next.add(item.id)
      setMarked(next)
      return
    }
    if (e?.shiftKey && index >= 0) {
      const at = items.indexOf(item)
      setMarked(new Set(items.slice(Math.min(index, at), Math.max(index, at) + 1).map(i => i.id)))
      return
    }
    setMarked(new Set())
    setSelectedId(item.id)
  }
  const move = (step: number, extend: boolean) => {
    const next = items[Math.max(0, Math.min(items.length - 1, index + step))]
    if (!next) return
    if (extend && current) setMarked(new Set([...marked, current.id, next.id]))
    else if (marked.size) setMarked(new Set())
    setSelectedId(next.id)
  }
  const undo = () => {
    const ids = pendingActions.undo()
    if (ids) { setMarked(new Set()); setSelectedId(ids[0]) }
  }
  const later = (list: QueueItem[]) => {
    if (!list.length) return
    const until = nextMorning(new Date())
    const ids = list.map(i => i.id)
    actions.act(ids, `${list.length === 1 ? 'Back' : `${list.length} items back`} on ${format(until, 'EEEE, HH:mm')}`, () => actions.later(ids, until))
    setMarked(new Set())
  }

  // Never a message to a client in a batch: each one is read before it goes.
  const demands = batch.filter(i => i.kind === 'demand')
  const reviews = batch.filter(i => i.kind === 'review')
  const batchActions: ItemAction[] = []
  const approveBatch = (run: boolean) => {
    // What was corrected in each one goes along, as it does one by one.
    const edited = demands.map(i => {
      const title = getDraft<string>(demandDraft(i, 'title')) ?? i.demand.title
      const description = getDraft<string>(demandDraft(i, 'description')) ?? i.demand.description
      return { d: i.demand, edit: title !== i.demand.title || description !== i.demand.description ? { title, description } : undefined }
    })
    actions.act(demands.map(i => i.id), `${demands.length} requests created${run ? ', agents starting' : ''}`, () => actions.approve(edited, run))
    setMarked(new Set())
  }
  if (demands.length && demands.length === batch.length) {
    const noProject = demands.some(i => !i.demand.project_id)
    const title = noProject ? 'One of them has no project' : undefined
    batchActions.push({ label: `Create and run ${demands.length}`, run: () => approveBatch(true), disabled: noProject || demands.some(i => i.demand.kind === 'admin'), title }, { label: `Create ${demands.length}`, run: () => approveBatch(false), disabled: noProject, title })
  }
  if (reviews.length && reviews.length === batch.length) {
    batchActions.push({ label: `Mark ${reviews.length} as checked`, run: () => { actions.act(reviews.map(i => i.id), `${reviews.length} deliveries checked`, () => actions.markSeen(reviews.map(i => i.task))); setMarked(new Set()) } })
  }
  useEffect(() => {
    if (batch.length < 2) return
    actionsRef.current = batchActions
    return () => { actionsRef.current = [] }
  })

  // One listener, always reading the latest closure.
  const onKey = useRef<(e: KeyboardEvent) => void>(() => {})
  onKey.current = e => {
    if (creating !== null || document.querySelector('[role="dialog"]')) return
    if (e.key === 'Escape') {
      if (typing(e.target)) (e.target as HTMLElement).blur()
      else setMarked(new Set())
      return
    }
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'j') {
      e.preventDefault()
      window.dispatchEvent(new CustomEvent('shipyard:toggle-terminal'))
      return
    }
    if (e.altKey && !e.ctrlKey && /^Digit[1-9]$/.test(e.code)) {
      const tab = projectTabs[Number(e.code.slice(5)) - 1]
      if (tab) { e.preventDefault(); switchTab(tab.id) }
      return
    }
    if (typing(e.target) || e.ctrlKey || e.metaKey || e.altKey) return
    const key = e.key.toLowerCase()
    const run = (fn: () => void) => { e.preventDefault(); fn() }
    if (/^[123]$/.test(key)) {
      const action = actionsRef.current[Number(key) - 1]
      // Holding the key must not settle item after item.
      if (action && !action.disabled && !e.repeat) run(action.run)
    } else if (key === 'j' || key === 'arrowdown') run(() => move(1, e.shiftKey))
    else if (key === 'k' || key === 'arrowup') run(() => move(-1, e.shiftKey))
    else if (key === 'h' && !e.repeat) run(() => later(batch.length > 1 ? batch : current ? [current] : []))
    else if (key === 'x' && current) run(() => { const next = new Set(marked); if (next.has(current.id)) next.delete(current.id); else next.add(current.id); setMarked(next) })
    else if (key === 'z') run(undo)
    else if (key === 'n') run(() => setCreating(''))
    else if (key === '[') run(() => setListOpen(!listOpen))
    else if (key === ']') run(() => setSideOpen(!sideOpen))
  }
  const onPaste = useRef<(e: ClipboardEvent) => void>(() => {})
  onPaste.current = e => {
    const text = e.clipboardData?.getData('text/plain').trim()
    if (text && creating === null && !typing(e.target)) { e.preventDefault(); setCreating(text) }
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => onKey.current(e)
    const paste = (e: ClipboardEvent) => onPaste.current(e)
    window.addEventListener('keydown', key)
    window.addEventListener('paste', paste)
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('paste', paste) }
  }, [])

  // A machine with no project yet gets the first-run screens.
  if (data.projects && data.projects.length === 0) return <Dashboard />

  const name = (id: string | null) => data.projects?.find(p => p.id === id)?.name || (id ? id : 'No project')
  const live = sessions.filter(s => s.status === 'question' || s.status === 'busy' || s.status === 'finished')
  const ofProject = current?.projectId ? sessions.filter(s => s.projectId === current.projectId && s.status !== 'exited') : []
  const reviewTask = current?.kind === 'review' ? current.task : undefined
  const available: SideTab[] = [...(reviewTask ? ['code' as const] : []), 'client', 'terminal']
  const wanted = current ? sideTabs[current.kind] ?? DEFAULT_SIDE[current.kind] : 'client'
  const side = available.includes(wanted) ? wanted : 'client'
  const projectOptions = [...new Set(data.queue.items.map(i => i.projectId).filter((p): p is string => !!p))]
  const waiting = inProject(data.queue.waiting)
  const postponed = inProject(data.queue.later)
  const otherDone = inProject(data.queue.otherDone)
  const lastPending = pending.filter(p => p.until !== null).pop()

  const row = (item: QueueItem, note?: string) => (
    <button key={item.id} type="button" data-current={item === current} aria-current={item === current} onClick={e => select(item, e)}
      className={cn('block w-full select-none px-4 py-2 text-left hover:bg-accent/60', item === current && 'bg-accent', marked.has(item.id) && 'bg-accent shadow-[inset_2px_0_0_hsl(var(--foreground))]')}>
      <span className="line-clamp-2 text-[13px] font-medium leading-snug">{plainTitle(item.title)}</span>
      <span className="mt-0.5 flex gap-2 text-[11.5px] text-subtle-foreground">
        <span className="truncate">{name(item.projectId)}{item.kind === 'demand' && item.demand.contact_name !== name(item.projectId) ? ` · ${item.demand.contact_name}` : ''}</span>
        {item.kind === 'demand' && item.prep?.result?.alreadyDone && <span className="shrink-0 text-warning">may be done</span>}
        <span className="ml-auto shrink-0 tabular-nums">{note ?? short(item.since)}</span>
      </span>
    </button>
  )
  const fold = (key: string, label: string, count: number, body: () => React.ReactNode) => count > 0 && (
    <div className="border-t">
      <button type="button" aria-expanded={!!open[key]} onClick={() => setOpen({ ...open, [key]: !open[key] })} className="flex w-full justify-between px-4 py-2 text-xs text-muted-foreground hover:text-foreground">
        {label}<span className="tabular-nums text-subtle-foreground">{count}</span>
      </button>
      {open[key] && body()}
    </div>
  )

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="relative flex min-h-0 flex-1">
        {listOpen && (
          <>
            <aside ref={listRef} style={{ width: listW }} className="flex shrink-0 flex-col overflow-y-auto border-r" aria-label="Queue">
              <div className="border-b px-4 pb-3 pt-4">
                <div className="flex items-center justify-between">
                  <h1 className="text-base font-semibold tracking-tight">Queue</h1>
                  <button type="button" onClick={() => setCreating('')} title="New request (N), or paste a message anywhere" aria-label="New request" className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"><Plus className="h-4 w-4" /></button>
                </div>
                <div className="mt-0.5 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>{data.loading ? 'Reading…' : items.length === 0 ? 'Nothing waits for you' : `${items.length} wait for you`}</span>
                  {(projectOptions.length > 1 || project) && (
                    <select value={project} onChange={e => { setProject(e.target.value); setMarked(new Set()) }} aria-label="Project" className="max-w-[130px] bg-transparent text-xs outline-none hover:text-foreground">
                      <option value="">All projects</option>
                      {projectOptions.map(p => <option key={p} value={p} className="bg-popover">{name(p)}</option>)}
                    </select>
                  )}
                </div>
                {data.error && <p className="mt-2 text-xs text-destructive">WhatsApp inbox: {data.error.message}</p>}
              </div>
              <div className="flex-1 pb-3">
                {GROUPS.map(g => {
                  const list = items.filter(i => i.kind === g.kind)
                  return list.length > 0 && (
                    <section key={g.kind}>
                      <h2 className="flex justify-between px-4 pb-1 pt-4 text-xs font-medium text-muted-foreground">{g.label}<span className="font-normal tabular-nums text-subtle-foreground">{list.length}</span></h2>
                      {list.map(i => row(i))}
                    </section>
                  )
                })}
              </div>
              {fold('waiting', 'Waiting for the client', waiting.length, () => waiting.map(i => row(i)))}
              {fold('later', 'Later', postponed.length, () => postponed.map(i => row(i)))}
              {fold('done', 'Other finished work', otherDone.length, () => (
                <div className="px-4 pb-3 text-xs leading-relaxed text-muted-foreground">
                  <p>Finished over 14 days ago, or not asked by a client. Never opened since.</p>
                  <button type="button" className="mt-1.5 text-foreground hover:underline"
                    onClick={() => actions.act(['other-done'], `${otherDone.length} tasks marked as seen`, () => actions.markSeen(otherDone))}>
                    Mark {otherDone.length} as seen
                  </button>
                </div>
              ))}
            </aside>
            <Splitter side="left" value={listW} min={230} max={460} onChange={setListW} />
          </>
        )}

        <main className="min-w-0 flex-1">
          {batch.length > 1 ? (
            <div className="px-7 pt-6">
              <h2 className="text-[20px] font-semibold tracking-tight">{batch.length} selected</h2>
              <ul className="mt-3 max-w-[720px] text-[13px]">{batch.map(i => <li key={i.id} className="border-t py-1.5 leading-snug last:border-b">{plainTitle(i.title)}<span className="ml-2 text-subtle-foreground">{name(i.projectId)}</span></li>)}</ul>
              <div className="mt-4 flex flex-wrap gap-1.5">
                {batchActions.map((a, i) => <button key={a.label} type="button" disabled={a.disabled} title={a.title} onClick={a.run} className={cn('h-8 rounded-md border px-3 text-[13px] disabled:opacity-45', i === 0 ? 'border-primary bg-primary font-medium text-primary-foreground' : 'border-input hover:bg-accent')}>{a.label}</button>)}
                <button type="button" onClick={() => later(batch)} className="h-8 rounded-md border border-input px-3 text-[13px] hover:bg-accent">Later</button>
              </div>
              {batchActions.length === 0 && <p className="mt-3 text-xs text-muted-foreground">Different kinds can only be put off together. Messages to clients always go one by one.</p>}
            </div>
          ) : current ? (
            index < 0 ? (
              <div className="px-7 pt-6">
                <h2 className="text-[20px] font-semibold leading-snug tracking-tight">{plainTitle(current.title)}</h2>
                <p className="mt-1 text-[13px] text-muted-foreground">{name(current.projectId)} · {data.queue.waiting.includes(current) ? 'The client was asked; it returns when something new arrives.' : 'Put off until later.'}</p>
                <button type="button" onClick={() => void actions.backToQueue([current.id])} className="mt-4 h-8 rounded-md border border-primary bg-primary px-3 text-[13px] font-medium text-primary-foreground">Bring back to the queue</button>
              </div>
            ) : <QueueDetail key={current.id} item={current} data={data} actions={actions} onLater={() => later([current])} actionsRef={actionsRef} />
          ) : !data.loading && (
            <div className="max-w-[46ch] px-7 pt-6 text-[13px] leading-relaxed text-muted-foreground">
              <h2 className="text-[20px] font-semibold tracking-tight text-foreground">Nothing waits for you</h2>
              <p className="mt-2">New requests, questions from agents and finished work show up here. Paste a client's message anywhere to turn it into a task.</p>
            </div>
          )}
        </main>

        {sideOpen && current && batch.length < 2 && (
          <>
            <Splitter side="right" value={sideW} min={280} max={760} onChange={setSideW} />
            <aside style={{ width: sideW }} className="flex shrink-0 flex-col border-l max-[1100px]:hidden" aria-label="Details">
              <div role="tablist" className="flex shrink-0 border-b">
                {available.map(t => (
                  <button key={t} type="button" role="tab" aria-selected={side === t} onClick={() => setSideTabs({ ...sideTabs, [current.kind]: t })}
                    className={cn('flex-1 border-b-2 px-3 py-2 text-xs', side === t ? 'border-foreground font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground')}>
                    {SIDE_LABEL[t]}{t === 'terminal' && ofProject.length > 0 && <span className="ml-1.5 tabular-nums text-subtle-foreground">{ofProject.length}</span>}
                  </button>
                ))}
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto">
                {side === 'code' && reviewTask && <CodePanel key={reviewTask.id} task={reviewTask} itemId={current.id} />}
                {side === 'client' && (current.projectId ? <ClientPanel projectId={current.projectId} projectName={name(current.projectId)} tasks={data.tasks} inbox={data.inbox} /> : <p className="p-4 text-xs text-muted-foreground">Pick a project to see its client.</p>)}
                {side === 'terminal' && (
                  <div className="space-y-3 p-3">
                    {ofProject.length === 0 && <p className="p-1 text-xs text-muted-foreground">No terminal open in this project.</p>}
                    {ofProject.map(s => <SessionScreen key={s.sessionId} tab={s} actions={actions} />)}
                  </div>
                )}
              </div>
            </aside>
          </>
        )}

        {lastPending && (
          <div role="status" className="anim-rise absolute bottom-4 left-1/2 z-20 flex max-w-[90%] -translate-x-1/2 items-center gap-4 rounded-md bg-primary px-4 py-2 text-[13px] text-primary-foreground shadow-pop">
            <span className="truncate">{lastPending.label}</span>
            <button type="button" onClick={undo} className="shrink-0 font-semibold underline underline-offset-2">Undo (Z)</button>
          </div>
        )}
      </div>

      <div className="flex h-7 shrink-0 items-stretch gap-1 border-t bg-card px-1.5 text-[11.5px] text-muted-foreground">
        <button type="button" onClick={() => setListOpen(!listOpen)} aria-pressed={listOpen} title="Show or hide the list ([)" aria-label="List" className="px-1.5 hover:text-foreground"><PanelLeft className="h-3.5 w-3.5" /></button>
        <div className="flex min-w-0 flex-1 items-stretch overflow-hidden">
          {live.length === 0 && <span className="self-center px-1.5 text-subtle-foreground">No agent working</span>}
          {live.map(s => (
            <button key={s.sessionId} type="button" onClick={() => openSession(s.sessionId)} title={s.label} className="flex min-w-0 max-w-[260px] items-center gap-1.5 px-2 hover:bg-accent hover:text-foreground">
              <SessionStatusIcon status={s.status} /><span className="truncate">{name(s.projectId)} {s.label}</span>
            </button>
          ))}
        </div>
        {data.prep && (
          <button type="button" title="Claude reads the code of each new request before you, with no permission to change anything. It uses your Claude plan."
            onClick={() => api.configureQueuePrep({ auto: !data.prep!.auto }).then(() => queryClient.invalidateQueries({ queryKey: ['queue-prep'] })).catch(err => toast.error(err.message))}
            className="shrink-0 px-1.5 hover:text-foreground">
            Read ahead: {data.prep.auto ? `${data.prep.usedToday} of ${data.prep.dailyCap} today` : 'off'}
          </button>
        )}
        <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('shipyard:toggle-terminal'))} className="shrink-0 px-1.5 hover:text-foreground">Terminals <span className="text-subtle-foreground">Ctrl J</span></button>
        <button type="button" onClick={() => setSideOpen(!sideOpen)} aria-pressed={sideOpen} title="Show or hide the side panel (])" aria-label="Side panel" className="px-1.5 hover:text-foreground"><PanelRight className="h-3.5 w-3.5" /></button>
      </div>

      {creating !== null && <NewRequestDialog initial={creating} projects={data.projects || []} defaultProject={project || current?.projectId || ''} actions={actions} onClose={() => setCreating(null)} />}
    </div>
  )
}

function Splitter({ side, value, min, max, onChange }: { side: 'left' | 'right'; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <div role="separator" aria-orientation="vertical" aria-label="Resize" tabIndex={0}
      onKeyDown={e => {
        const step = e.key === 'ArrowLeft' ? -20 : e.key === 'ArrowRight' ? 20 : 0
        if (step) { e.preventDefault(); e.stopPropagation(); onChange(Math.max(min, Math.min(max, value + (side === 'left' ? step : -step)))) }
      }}
      onPointerDown={e => {
        const start = e.clientX
        const el = e.currentTarget
        el.setPointerCapture(e.pointerId)
        const drag = (ev: PointerEvent) => onChange(Math.max(min, Math.min(max, value + (side === 'left' ? ev.clientX - start : start - ev.clientX))))
        const end = () => { el.removeEventListener('pointermove', drag); el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', end) }
        el.addEventListener('pointermove', drag)
        el.addEventListener('pointerup', end)
        el.addEventListener('pointercancel', end)
      }}
      className={cn('relative z-10 w-0 shrink-0 cursor-col-resize touch-none after:absolute after:inset-y-0 after:-left-1 after:w-2 hover:after:bg-foreground/10', side === 'right' && 'max-[1100px]:hidden')} />
  )
}
