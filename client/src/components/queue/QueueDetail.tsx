import { useEffect, useMemo, useRef, type MutableRefObject, type ReactNode } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { AlertTriangle, Check, CircleDashed, Clock, ExternalLink } from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'
import { toast } from 'sonner'
import { api, type InboxReviewDemand } from '@/lib/api'
import { cn } from '@/lib/utils'
import { clip, contactsFor, namedContact, nextMorning, openDoubts, plainTitle, questionsMessage, type AgentItem, type AnswerItem, type BlockerItem, type DemandItem, type NoticeItem, type QueueItem, type ReviewItem } from '@/lib/queue'
import { setDraft, useDraft } from '@/lib/drafts'
import { getTaskOutcome } from '@/lib/taskOutcome'
import { useAllDeployStatus } from '@/hooks/useDeploy'
import type { QueueData } from '@/hooks/useQueue'
import type { QueueActions } from '@/hooks/useQueueActions'
import type { Task } from '@/hooks/useTasks'
import { TaskOutcomeCard } from '@/components/tasks/TaskOutcomeCard'
import { MessageComposer, useOutgoing } from './MessageComposer'
import { SessionScreen } from './SessionScreen'
import { useTaskDelivery, type CodeComment } from './CodePanel'

/** One thing the open item can do. The first three answer to 1, 2 and 3. */
export interface ItemAction { label: string; run: () => void; disabled?: boolean; title?: string }
export type ActionsRef = MutableRefObject<ItemAction[]>

interface Props<T extends QueueItem = QueueItem> {
  item: T
  data: QueueData
  actions: QueueActions
  /** Puts the item off until tomorrow morning. */
  onLater: () => void
  actionsRef: ActionsRef
}

const field = 'h-7 rounded border bg-background px-1.5 text-xs outline-none focus:ring-1 focus:ring-ring disabled:opacity-50'
const area = 'block w-full resize-y rounded-md border bg-background px-2.5 py-2 text-[13px] leading-relaxed outline-none focus-visible:ring-1 focus-visible:ring-ring'
const openTask = (task: Task) => window.dispatchEvent(new CustomEvent('shipyard:open-task', { detail: task }))

export function QueueDetail(props: Props) {
  const { item } = props
  if (item.kind === 'agent') return <AgentDetail {...props} item={item} />
  if (item.kind === 'demand') return <DemandDetail {...props} item={item} />
  if (item.kind === 'review') return <ReviewDetail {...props} item={item} />
  if (item.what === 'answer') return <AnswerDetail {...props} item={item} />
  return item.what === 'notice' ? <NoticeDetail {...props} item={item} /> : <BlockerDetail {...props} item={item} />
}

/** An item that has just come up by itself must not take the key meant for the one that left. */
const SETTLE_MS = 250

function Shell({ item, data, meta, title, children, footer, buttons: given, actionsRef, onLater }: Props & {
  meta: ReactNode
  title?: ReactNode
  children: ReactNode
  /** Above the buttons, always in sight: the message or the answer. */
  footer?: ReactNode
  buttons: ItemAction[]
}) {
  const shownAt = useRef(Date.now())
  const buttons = given.map(b => ({ ...b, run: () => { if (Date.now() - shownAt.current > SETTLE_MS) b.run() } }))
  // Cleared on the way out: with nothing open, a key must not repeat the last item's action.
  useEffect(() => { actionsRef.current = buttons; return () => { actionsRef.current = [] } })
  const project = data.projects?.find(p => p.id === item.projectId)?.name
  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="max-w-[800px] px-7 pb-8 pt-6">
          <div className="mb-1.5 flex flex-wrap gap-x-3.5 gap-y-0.5 text-xs text-muted-foreground">
            <span>{project || 'No project'}</span>{meta}
            {item.since && <span title={new Date(item.since).toLocaleString()}>{formatDistanceToNow(new Date(item.since), { addSuffix: true })}</span>}
          </div>
          {title ?? <h2 className="text-balance text-[20px] font-semibold leading-snug tracking-tight">{plainTitle(item.title)}</h2>}
          {children}
        </div>
      </div>
      <div className="shrink-0 border-t bg-card px-7 pb-3.5 pt-3">
        <div className="max-w-[744px]">
          {footer}
          <div className={cn('flex flex-wrap items-center gap-1.5', footer && 'mt-2.5')}>
            {buttons.map((b, i) => (
              <button key={b.label} type="button" disabled={b.disabled} title={b.title} onClick={b.run}
                className={cn('inline-flex h-8 items-center gap-2 whitespace-nowrap rounded-md border px-3 text-[13px] transition-colors disabled:opacity-45',
                  i === 0 ? 'border-primary bg-primary font-medium text-primary-foreground hover:bg-primary/90' : 'border-input hover:bg-accent')}>
                {b.label}
                {i < 3 && <kbd className={cn('rounded border px-1 font-sans text-[10.5px] leading-4', i === 0 ? 'border-primary-foreground/40 opacity-70' : 'text-subtle-foreground')}>{i + 1}</kbd>}
              </button>
            ))}
            <button type="button" onClick={onLater} title={`Comes back ${nextMorning(new Date()).toLocaleString([], { weekday: 'long', hour: '2-digit', minute: '2-digit' })}`}
              className="ml-auto inline-flex h-8 items-center gap-2 rounded-md px-2 text-[13px] text-muted-foreground hover:bg-accent hover:text-foreground">
              <Clock className="h-3.5 w-3.5" />Later<kbd className="rounded border px-1 font-sans text-[10.5px] leading-4 text-subtle-foreground">H</kbd>
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

const Section = ({ title, children, tone }: { title: string; children: ReactNode; tone?: 'attention' }) => (
  <section className="mt-6">
    <h3 className={cn('mb-1.5 text-[13px] font-medium', tone ? 'text-warning' : 'text-muted-foreground')}>{title}</h3>
    {children}
  </section>
)
const TaskLink = ({ task }: { task: Task }) => <button type="button" onClick={() => openTask(task)} className="hover:text-foreground hover:underline">#{task.number ?? '?'}</button>

// ── Agent waiting for an answer ───────────────────────────

function AgentDetail(props: Props<AgentItem>) {
  const { item, actions } = props
  return (
    <Shell {...props} meta={<>{item.task && <TaskLink task={item.task} />}<span className="text-warning">stopped, waiting for you</span></>}
      buttons={[
        { label: 'Answer', run: () => document.getElementById('queue-agent-answer')?.focus() },
        { label: 'Open the terminal', run: () => window.dispatchEvent(new CustomEvent('shipyard:focus-terminal', { detail: { sessionId: item.tab.sessionId } })) },
      ]}>
      <Section title="What it says"><SessionScreen tab={item.tab} actions={actions} tall inputId="queue-agent-answer" /></Section>
    </Shell>
  )
}

// ── New request ───────────────────────────────────────────

const PRIORITIES = [['urgent', 'Urgent'], ['high', 'High'], ['medium', 'Medium'], ['low', 'Low']] as const
const STATUS: Record<string, string> = { backlog: 'backlog', todo: 'to do', in_progress: 'in progress', done: 'done' }

/** What was typed belongs to this version of the request: a new message starts from the new text. */
export const demandDraft = (item: DemandItem, field: 'title' | 'description') => `${item.id}:${item.since}:${field}`

function DemandDetail(props: Props<DemandItem>) {
  const { item, data, actions } = props
  const d = item.demand
  const [title, setTitle] = useDraft(demandDraft(item, 'title'), d.title)
  const [description, setDescription] = useDraft(demandDraft(item, 'description'), d.description)
  const prep = item.prep?.result
  const doubts = openDoubts(d)
  const contacts = useMemo(() => contactsFor(item, data.inbox.contacts), [item, data.inbox.contacts])

  // Every other question open for the same person goes in one message.
  const siblings = useMemo(() => data.queue.items.filter((i): i is DemandItem => i.kind === 'demand' && i.id !== item.id && i.demand.contact_name === d.contact_name && openDoubts(i.demand).length > 0), [data.queue.items, item.id, d.contact_name])
  const [together, setTogether] = useDraft(`${item.id}:together`, false)
  const [mode, setMode] = useDraft<'none' | 'ask' | 'reply'>(`${item.id}:mode`, 'none')
  const asked = together ? [d, ...siblings.map(s => s.demand)] : [d]
  const suggested = mode === 'reply' ? prep?.reply || '' : questionsMessage(d.contact_name, asked.flatMap(openDoubts))
  const out = useOutgoing(`${item.id}:${mode}:${together}`, suggested, contacts, data.inbox, namedContact(item, contacts))

  const { data: projectTasks } = useQuery({
    queryKey: ['tasks', d.project_id ?? '', 'all'],
    queryFn: () => api.getTasks(d.project_id!).then(r => r.tasks as Task[]),
    enabled: !!d.project_id,
    staleTime: 30_000,
  })
  const options = useMemo(() => {
    const list = projectTasks || []
    return [...list.filter(t => t.status !== 'done'), ...list.filter(t => t.status === 'done').slice(0, 30)]
  }, [projectTasks])
  const byNumber = (n: number | null | undefined) => projectTasks?.find(t => t.number === n)

  const update = useMutation({
    mutationFn: (body: Parameters<typeof api.updateInboxDemand>[1]) => api.updateInboxDemand(d.id, body),
    onSuccess: actions.refresh,
    onError: (err: Error) => toast.error(err.message),
  })
  const answerDoubt = (q: string, patch: { answer?: string; dismissed?: boolean }) =>
    update.mutate({ doubts: d.doubts.map(x => (x.q === q ? { q: x.q, ...patch } : x)) })

  const edit = title !== d.title || description !== d.description ? { title, description } : undefined
  const approve = (withAgent: boolean) => actions.act([item.id], withAgent ? `#${d.seq} created, agent starting` : `#${d.seq} created`, async () => {
    await actions.approve([{ d, edit }], withAgent)
    setDraft(demandDraft(item, 'title'), undefined)
    setDraft(demandDraft(item, 'description'), undefined)
  })
  const discard = () => actions.act([item.id], `#${d.seq} discarded`, () => api.discardInboxDemand(d.id))

  const ids = asked.map(x => `demand:${x.id}`)
  const send = () => {
    const { text, contact } = out
    if (mode === 'reply') {
      actions.act([item.id], `Answer sent to ${contact!.name}, #${d.seq} closed`, async () => {
        await actions.send({ itemId: `${item.id}:${item.since}`, jid: contact!.jid, text, demandIds: [d.id] })
        await api.discardInboxDemand(d.id)
      })
    } else {
      actions.act(ids, `Question sent to ${contact!.name}`, async () => {
        await actions.send({ itemId: `${item.id}:${item.since}`, jid: contact!.jid, text, demandIds: asked.map(x => x.id) })
        await actions.markAsked(ids)
        if (data.inbox.features.includes('ask')) await actions.portal(() => askPortal(asked, contact!.jid, text))
      })
    }
  }
  const copied = () => {
    void navigator.clipboard.writeText(out.text)
    if (mode === 'reply') actions.act([item.id], `Copied, #${d.seq} closed`, () => api.discardInboxDemand(d.id))
    else actions.act(ids, 'Copied, waiting for the client', () => actions.markAsked(ids))
  }

  const noProject = !d.project_id ? 'Pick a project first' : undefined
  const buttons: ItemAction[] = mode !== 'none'
    ? [
        out.canSend ? { label: `Send to ${out.contact!.name.split(' ')[0]}`, run: send } : { label: mode === 'reply' ? 'Copy and close' : 'Copy and mark as asked', run: copied, disabled: !out.text.trim() },
        { label: 'Back', run: () => setMode('none') },
      ]
    : [
        ...(prep?.alreadyDone && prep.reply ? [{ label: 'Tell the client', run: () => setMode('reply') }] : []),
        ...(d.kind === 'admin' ? [] : [{ label: 'Create and run', run: () => approve(true), disabled: !!noProject, title: noProject }]),
        { label: 'Create', run: () => approve(false), disabled: !!noProject, title: noProject },
        ...(doubts.length ? [{ label: 'Ask the client', run: () => setMode('ask') }] : []),
        { label: 'Discard', run: discard },
      ]

  return (
    <Shell {...props} buttons={buttons}
      meta={<><span>{d.contact_name}</span><span className="font-mono">#{d.seq}</span>{d.kind === 'admin' && <span>not code</span>}</>}
      title={<textarea value={title} onChange={e => setTitle(e.target.value.replace(/\n/g, ' '))} rows={1} aria-label="Title"
        className="block w-full resize-none [field-sizing:content] bg-transparent text-[20px] font-semibold leading-snug tracking-tight outline-none" />}
      footer={mode !== 'none' && (
        <>
          <MessageComposer out={out} contacts={contacts} inbox={data.inbox} label={mode === 'reply' ? 'Answer' : 'Question'} />
          {mode === 'ask' && siblings.length > 0 && (
            <label className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
              <input type="checkbox" checked={together} onChange={e => setTogether(e.target.checked)} className="accent-foreground" />
              Put the questions of {siblings.length} other request{siblings.length === 1 ? '' : 's'} from {d.contact_name} in the same message
            </label>
          )}
        </>
      )}>
      <PrepCard item={item} data={data} byNumber={byNumber} onUseTarget={n => update.mutate({ targetTaskId: n === null ? null : byNumber(n)?.id ?? null })} />
      {d.duplicate_of && <p className="mt-4 flex items-center gap-1.5 text-xs text-warning"><AlertTriangle className="h-3.5 w-3.5" />Repeats #{d.duplicate_of.seq}, sent to the same task in the last 24 h.</p>}

      <Section title={`${d.contact_name} said`}>
        {d.messages.length === 0 && <p className="text-xs text-subtle-foreground">No message linked.</p>}
        {d.messages.map(m => (
          <div key={m.id} className={cn('mb-1.5 w-fit max-w-[68ch] rounded-md border bg-card px-3 py-2 text-[13px] leading-relaxed', m.from_me && 'text-muted-foreground')}>
            <span className="block text-[11px] text-subtle-foreground">{m.from_me ? 'You' : m.kind === 'text' ? d.contact_name : `${d.contact_name}, ${m.kind}`} · {new Date(m.sent_at).toLocaleString([], { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
            <span className="whitespace-pre-wrap">{m.body || 'Not read yet'}</span>
          </div>
        ))}
      </Section>

      {doubts.length > 0 && (
        <Section title="Open questions" tone="attention">
          {doubts.map(q => <Doubt key={q} q={q} itemId={item.id} suggestion={prep?.doubts.find(x => x.q === q)} busy={update.isPending} onAnswer={patch => answerDoubt(q, patch)} />)}
        </Section>
      )}

      <Section title="What to do">
        <textarea value={description} onChange={e => setDescription(e.target.value)} rows={Math.min(12, Math.max(3, Math.ceil(description.length / 90)))} aria-label="What to do" className={area} />
      </Section>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <select className={field} value={d.project_id ?? ''} disabled={update.isPending} onChange={e => update.mutate({ projectId: e.target.value || null, targetTaskId: null })} aria-label="Project">
          <option value="">No project</option>
          {[...(data.projects || [])].sort((a, b) => a.name.localeCompare(b.name)).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select className={field} value={d.priority} disabled={update.isPending} onChange={e => update.mutate({ priority: e.target.value })} aria-label="Priority">
          {PRIORITIES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        {d.project_id && (
          <select className={cn(field, 'min-w-0 max-w-full flex-1')} value={d.target?.taskId ?? ''} disabled={update.isPending} onChange={e => update.mutate({ targetTaskId: e.target.value || null })} aria-label="Destination">
            <option value="">Becomes a new task</option>
            {d.target?.taskId && !options.some(t => t.id === d.target!.taskId) && <option value={d.target.taskId}>Note on #{d.target.number ?? '?'} {d.target.title ?? ''}</option>}
            {options.map(t => <option key={t.id} value={t.id}>Note on #{t.number ?? '?'} {t.title.slice(0, 70)} ({STATUS[t.status]})</option>)}
          </select>
        )}
        {data.webUrl && <a href={`${data.webUrl}/#/demanda/${d.id}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">Web<ExternalLink className="h-3 w-3" /></a>}
      </div>
    </Shell>
  )
}

/** A new key every time: the inbox updates what is still open for the same request, and an answered round is not reopened. */
const askPortal = async (demands: InboxReviewDemand[], jid: string, text: string) => {
  for (const d of demands) {
    // Only what stayed in the message: a question the owner took out was not for the client.
    const questions = openDoubts(d).filter(q => text.includes(q.trim()))
    if (d.project_id && questions.length) await api.askInPortal({ key: crypto.randomUUID(), projectId: d.project_id, jid, demandId: d.id, title: clip(d.title, 200), questions: questions.map(q => clip(q, 2000)) })
  }
}

function Doubt({ q, itemId, suggestion, busy, onAnswer }: { q: string; itemId: string; suggestion?: { answer: string; evidence: string[] }; busy: boolean; onAnswer: (patch: { answer?: string; dismissed?: boolean }) => void }) {
  const [text, setText] = useDraft(`${itemId}:doubt:${q}`, suggestion?.answer || '')
  return (
    <form className="border-t py-2.5 last:border-b" onSubmit={e => { e.preventDefault(); if (text.trim()) onAnswer({ answer: text.trim() }) }}>
      <p className="text-[13px] leading-relaxed">{q}</p>
      {suggestion && suggestion.evidence.length > 0 && <p className="mt-0.5 text-[11px] text-subtle-foreground">Found in <span className="font-mono">{suggestion.evidence.join(', ')}</span></p>}
      <div className="mt-1.5 flex items-center gap-2">
        <input value={text} onChange={e => setText(e.target.value)} placeholder="Answer, if you know it" aria-label={`Answer: ${q}`} className={cn(field, 'min-w-0 flex-1')} />
        <button type="submit" disabled={busy || !text.trim()} className="text-xs text-muted-foreground hover:text-foreground disabled:opacity-50">Save</button>
        <button type="button" disabled={busy} onClick={() => onAnswer({ dismissed: true })} className="text-xs text-muted-foreground hover:text-foreground">Not needed</button>
      </div>
    </form>
  )
}

/** What Claude found in the code before the owner opened the request. */
function PrepCard({ item, data, byNumber, onUseTarget }: { item: DemandItem; data: QueueData; byNumber: (n: number | null | undefined) => Task | undefined; onUseTarget: (n: number | null) => void }) {
  const { prep, demand } = item
  const start = useMutation({ mutationFn: () => api.prepareDemand(demand), onError: (err: Error) => toast.error(err.message) })
  if (!demand.project_id) return null
  if (!prep || prep.status === 'failed') {
    const queued = data.prep?.waiting.includes(demand.id)
    return (
      <p className="mt-4 text-xs text-muted-foreground">
        {prep?.status === 'failed' ? `The code was not read: ${prep.error}` : queued ? 'In line for Claude to read the code.' : 'Claude has not read the code for this request.'}{' '}
        <button type="button" disabled={start.isPending || start.isSuccess} onClick={() => start.mutate()} className="text-foreground hover:underline disabled:opacity-50">{start.isSuccess ? 'Asked' : 'Read it now'}</button>
      </p>
    )
  }
  if (prep.status === 'running') return <p className="mt-4 text-xs text-muted-foreground"><span className="anim-breathe mr-2 inline-block h-1.5 w-1.5 rounded-full bg-muted-foreground align-middle" />Claude is reading the code…</p>
  const r = prep.result
  if (!r || (!r.alreadyDone && !r.target && !r.note)) return null
  const done = byNumber(r.alreadyDone?.task)
  return (
    <div className="mt-4 space-y-2 rounded-md border border-input bg-popover px-3.5 py-3 text-[13px] leading-relaxed">
      <h3 className={cn('text-xs font-medium', r.alreadyDone ? 'text-warning' : 'text-muted-foreground')}>{r.alreadyDone ? 'This may be done already' : 'From the code'}</h3>
      {r.alreadyDone && <p>{r.alreadyDone.why} {done ? <TaskLink task={done} /> : `#${r.alreadyDone.task}`}</p>}
      {r.target && (
        <p>{r.target.why}{' '}
          <button type="button" className="font-medium hover:underline" onClick={() => onUseTarget(r.target!.task)}>{r.target.task === null ? 'Make it a new task' : `Move to #${r.target.task}`}</button>
        </p>
      )}
      {r.note && <p>{r.note}</p>}
      <p className="text-[11px] text-subtle-foreground">Read by Claude, not checked by anyone.</p>
    </div>
  )
}

// ── Task waiting for answers ──────────────────────────────

function BlockerDetail(props: Props<BlockerItem>) {
  const { item, data, actions } = props
  const { task } = item
  const blocker = task.blocker!
  const contacts = useMemo(() => contactsFor(item, data.inbox.contacts), [item, data.inbox.contacts])
  // With no name in it the question is for the owner, not for a client.
  const forClient = !!(blocker.waitingOn || blocker.message)
  const siblings = useMemo(() => data.queue.items.filter((i): i is BlockerItem => i.kind === 'client' && i.what === 'blocker' && i.id !== item.id && i.projectId === item.projectId && !!i.task.blocker?.message && i.task.blocker.waitingOn === blocker.waitingOn), [data.queue.items, item.id, item.projectId, blocker.waitingOn])
  const [together, setTogether] = useDraft(`${item.id}:together`, false)
  const included = together ? [item, ...siblings] : [item]
  const out = useOutgoing(`${item.id}:${together}`, included.map(i => i.task.blocker?.message || i.task.blocker?.questions || '').join('\n\n'), contacts, data.inbox, namedContact(item, contacts))
  const [answer, setAnswer] = useDraft(`${item.id}:answer`, '')
  const ids = included.map(i => i.id)

  const portal = async (jid?: string) => {
    if (!data.inbox.features.includes('ask')) return
    for (const { task: t } of included) {
      await api.askInPortal({ key: crypto.randomUUID(), projectId: t.projectId, taskId: t.id, jid, title: clip(t.title, 200), questions: [clip(t.blocker!.questions, 2000)] })
    }
  }
  const send = () => {
    const { text, contact } = out
    actions.act(ids, `Message sent to ${contact!.name}`, async () => {
      await actions.send({ itemId: `${item.id}:${blocker.askedAt}`, jid: contact!.jid, text })
      await actions.markAsked(ids)
      await actions.portal(() => portal(contact!.jid))
    })
  }
  const copied = () => {
    void navigator.clipboard.writeText(out.text)
    actions.act(ids, 'Copied, waiting for the answer', () => actions.markAsked(ids))
  }
  const unblock = (run: boolean) => actions.act([item.id], `#${task.number ?? '?'} unblocked`, async () => {
    const next = await api.resolveTaskBlocker(task.projectId, task.id, answer.trim() || undefined) as Task
    setDraft(`${item.id}:answer`, undefined)
    for (const ask of data.inbox.asks.filter(a => a.taskId === task.id && a.status === 'open')) await api.cancelPortalAsk(ask.id).catch(() => {})
    if (run) await actions.startAgent(next)
  })

  const haveAnswer = !!answer.trim()
  const buttons: ItemAction[] = haveAnswer || !forClient
    ? [{ label: 'Save and run', run: () => unblock(true), disabled: !haveAnswer }, { label: 'Save the answer', run: () => unblock(false), disabled: !haveAnswer }]
    : [out.canSend ? { label: `Send to ${out.contact!.name.split(' ')[0]}`, run: send } : { label: 'Copy and mark as asked', run: copied, disabled: !out.text.trim() }]

  return (
    <Shell {...props} buttons={buttons}
      meta={<><TaskLink task={task} /><span className="text-warning">{blocker.waitingOn ? `waiting on ${blocker.waitingOn}` : 'needs your answer'}</span></>}
      footer={forClient && !haveAnswer && (
        <>
          <MessageComposer out={out} contacts={contacts} inbox={data.inbox} />
          {siblings.length > 0 && (
            <label className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
              <input type="checkbox" checked={together} onChange={e => setTogether(e.target.checked)} className="accent-foreground" />
              Join the {siblings.length} other question{siblings.length === 1 ? '' : 's'} for the same person
            </label>
          )}
        </>
      )}>
      <Section title="What is missing"><p className="max-w-[68ch] whitespace-pre-wrap text-[13px] leading-relaxed">{blocker.questions}</p></Section>
      <Section title="Got the answer?"><textarea value={answer} onChange={e => setAnswer(e.target.value)} rows={3} placeholder="Write it here and the task is free to run" aria-label="Answer" className={area} /></Section>
      {task.description && <Section title="The task"><p className="max-w-[68ch] whitespace-pre-wrap text-[13px] leading-relaxed text-muted-foreground">{task.description}</p></Section>}
    </Shell>
  )
}

// ── The client answered in the portal ─────────────────────

function AnswerDetail(props: Props<AnswerItem>) {
  const { item, actions } = props
  const { task } = item
  // The newest section of the private notes, or of the prompt when it is a change request.
  const last = (text: string | undefined, mark: RegExp) => (text || '').split(/\n(?=— )/).filter(s => mark.test(s)).pop()
  const said = task.status === 'todo' && last(task.prompt, /Client follow-up \(portal\)/) || last(task.context, /^— (Client answer|Answer)/) || ''
  const seen = () => api.updateTask(task.projectId, task.id, { needsReview: false })
  return (
    <Shell {...props} meta={<><TaskLink task={task} /><span className="text-warning">the client answered</span></>}
      buttons={[
        { label: 'Run with it', run: () => actions.act([item.id], `#${task.number ?? '?'} running with the answer`, async () => { await seen(); await actions.startAgent(task) }) },
        { label: 'Seen', run: () => actions.act([item.id], `#${task.number ?? '?'} seen`, seen) },
      ]}>
      <Section title="What the client wrote"><p className="max-w-[68ch] whitespace-pre-wrap rounded-md border bg-card px-3 py-2 text-[13px] leading-relaxed">{said || 'Open the task to read it.'}</p></Section>
      {task.description && <Section title="The task"><p className="max-w-[68ch] whitespace-pre-wrap text-[13px] leading-relaxed text-muted-foreground">{task.description}</p></Section>}
    </Shell>
  )
}

// ── "Your request is done" ────────────────────────────────

function NoticeDetail(props: Props<NoticeItem>) {
  const { item, data, actions } = props
  const { notice } = item
  const contacts = useMemo(() => contactsFor(item, data.inbox.contacts), [item, data.inbox.contacts])
  const out = useOutgoing(item.id, notice.text, contacts, data.inbox, namedContact(item, contacts))
  const done = notice.tasks.map(t => data.tasks.find(x => x.id === t.taskId)).filter((t): t is Task => !!t)
  const unseen = done.filter(t => t.needsReview)
  return (
    <Shell {...props} meta={<span>{notice.client}</span>}
      buttons={[
        out.canSend
          ? { label: `Send to ${out.contact!.name.split(' ')[0]}`, run: () => { const { text, contact } = out; actions.act([item.id], `Message sent to ${contact!.name}`, () => actions.send({ itemId: item.id, jid: contact!.jid, text, noticeId: notice.id })) } }
          : { label: 'Copy and mark as sent', disabled: !out.text.trim(), run: () => { void navigator.clipboard.writeText(out.text); actions.act([item.id], 'Copied, marked as sent', () => api.updateInboxNotice(notice.id, { state: 'sent' })) } },
        { label: 'Not needed', run: () => actions.act([item.id], 'Notice dismissed', () => api.updateInboxNotice(notice.id, { state: 'dismissed' })) },
      ]}
      footer={<MessageComposer out={out} contacts={contacts} inbox={data.inbox} rows={7} />}>
      {unseen.length > 0 && <p className="mt-4 flex items-center gap-1.5 text-xs text-warning"><AlertTriangle className="h-3.5 w-3.5" />You have not checked {unseen.map(t => `#${t.number ?? '?'}`).join(', ')} yet.</p>}
      <Section title="What it is about">
        {notice.tasks.map(t => {
          const task = data.tasks.find(x => x.id === t.taskId)
          return <button key={t.demandId} type="button" disabled={!task} onClick={() => task && openTask(task)} className="block w-full border-t py-2 text-left text-[13px] leading-snug last:border-b enabled:hover:underline"><span className="mr-2 text-subtle-foreground">#{t.taskNumber ?? t.seq}</span>{t.title}</button>
        })}
      </Section>
    </Shell>
  )
}

// ── Finished work ─────────────────────────────────────────

function ReviewDetail(props: Props<ReviewItem>) {
  const { item, data, actions } = props
  const { task } = item
  const { data: delivery } = useTaskDelivery(task)
  const { data: deploys } = useAllDeployStatus()
  const [comments] = useDraft<CodeComment[]>(`${item.id}:comments`, [])
  const [note, setNote] = useDraft(`${item.id}:note`, '')
  const [hand, setHand] = useDraft(`${item.id}:hand`, false)
  const canHand = data.inbox.features.includes('deliver') && !task.internal
  const outcome = getTaskOutcome(task)

  const statuses = deploys?.statuses?.[task.projectId] || []
  const notice = data.inbox.notices.find(n => n.tasks.some(t => t.taskId === task.id))
  const unpushed = delivery?.commits.filter(c => c.pushed === false).length || 0
  const checks: { ok: boolean | null; text: string }[] = []
  if (delivery) {
    checks.push(delivery.commits.length ? { ok: true, text: `${delivery.commits.length} commit${delivery.commits.length === 1 ? '' : 's'}${delivery.commits[0].cited ? '' : ' made while it was in progress'}` } : { ok: null, text: 'No commit found' })
    if (delivery.commits.length) checks.push(unpushed ? { ok: false, text: `${unpushed} commit${unpushed === 1 ? '' : 's'} not pushed` } : delivery.commits.some(c => c.pushed) ? { ok: true, text: 'Pushed' } : { ok: null, text: 'No remote to push to' })
  }
  if (statuses.length) {
    const bad = statuses.find(s => s.state === 'failed')
    const unknown = statuses.find(s => s.error)
    checks.push(bad ? { ok: false, text: `Deploy failed${bad.serviceName ? `: ${bad.serviceName}` : ''}` } : unknown ? { ok: null, text: `Deploy unknown: ${unknown.error}` } : statuses.some(s => s.state === 'building') ? { ok: null, text: 'Deploying now' } : statuses.every(s => s.state === 'success') ? { ok: true, text: 'Last deploy is live' } : { ok: null, text: 'Deploy state unknown' })
  }
  if (notice) checks.push({ ok: false, text: `${notice.client} was not told yet; the message is in the queue` })

  const feedback = [...comments.map(c => `${c.file}:${c.line} — ${c.text}`), note.trim()].filter(Boolean).join('\n')
  const accept = () => actions.act([item.id], `#${task.number ?? '?'} checked`, async () => {
    if (hand && canHand) await api.deliverInPortal({ key: crypto.randomUUID(), projectId: task.projectId, taskId: task.id, taskNumber: task.number, title: clip(task.title, 200), summary: clip(outcome.resolution || task.description || task.title, 2000) })
    await api.updateTask(task.projectId, task.id, { needsReview: false })
  })
  const giveBack = () => actions.act([item.id], `#${task.number ?? '?'} sent back to the agent`, async () => {
    const next = await api.addTaskNote(task.projectId, task.id, `Needs changes:\n${feedback}`, 'todo') as Task
    setDraft(`${item.id}:comments`, undefined)
    setDraft(`${item.id}:note`, undefined)
    await actions.startAgent(next, feedback)
  })

  const ok: ItemAction = { label: 'Looks right', run: accept }
  const back: ItemAction = { label: comments.length ? `Send back with ${comments.length} comment${comments.length === 1 ? '' : 's'}` : 'Send back', run: giveBack, disabled: !feedback, title: feedback ? undefined : 'Write what is wrong, or click a line of the code' }
  return (
    <Shell {...props} buttons={feedback ? [back, ok] : [ok, back]}
      meta={<><TaskLink task={task} /><span>finished</span></>}
      footer={
        <>
          <textarea value={note} onChange={e => setNote(e.target.value)} rows={2} placeholder="Something to fix? Write it here, or click a line of the code" aria-label="What to fix" className={area} />
          {canHand && (
            <label className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
              <input type="checkbox" checked={hand} onChange={e => setHand(e.target.checked)} className="accent-foreground" />
              Ask the client to confirm it in the portal, with the summary above
            </label>
          )}
        </>
      }>
      <div className="mt-5"><TaskOutcomeCard task={task} onEdit={() => openTask(task)} /></div>
      {checks.length > 0 && (
        <Section title="Left to deliver">
          {checks.map(c => (
            <div key={c.text} className="flex items-start gap-2.5 border-t py-1.5 text-[13px] last:border-b">
              {c.ok ? <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" /> : <CircleDashed className={cn('mt-0.5 h-3.5 w-3.5 shrink-0', c.ok === false ? 'text-warning' : 'text-subtle-foreground')} />}
              <span className="min-w-0 [overflow-wrap:anywhere]">{c.text}</span>
            </div>
          ))}
        </Section>
      )}
      {task.description && <Section title="What was asked"><p className="max-w-[68ch] whitespace-pre-wrap text-[13px] leading-relaxed text-muted-foreground">{task.description}</p></Section>}
    </Shell>
  )
}
