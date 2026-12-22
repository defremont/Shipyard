import type { InboxNotice, InboxReviewDemand, PrepItem, PortalAsk, QueueContact, QueueMark } from '@/lib/api'
import type { Task } from '@/hooks/useTasks'
import type { TerminalTabInfo } from '@/hooks/useTerminalTabs'

/**
 * Everything that waits for the owner, from every project, in one list. No
 * state of its own: it is derived from the sessions, the tasks and the inbox,
 * plus the marks ("later", "client was asked") the server keeps.
 */
export type QueueKind = 'agent' | 'client' | 'demand' | 'review'

interface Base {
  /** Stable across refreshes; also the key of the mark on the server. */
  id: string
  projectId: string | null
  title: string
  /** When it started waiting. */
  since: string
}
export type AgentItem = Base & { kind: 'agent'; tab: TerminalTabInfo; task?: Task }
export type BlockerItem = Base & { kind: 'client'; what: 'blocker'; task: Task }
/** The client answered, or asked for a change, in the portal. */
export type AnswerItem = Base & { kind: 'client'; what: 'answer'; task: Task }
export type NoticeItem = Base & { kind: 'client'; what: 'notice'; notice: InboxNotice }
export type DemandItem = Base & { kind: 'demand'; demand: InboxReviewDemand; prep?: PrepItem }
export type ReviewItem = Base & { kind: 'review'; task: Task }
export type QueueItem = AgentItem | BlockerItem | AnswerItem | NoticeItem | DemandItem | ReviewItem

export const GROUPS: { kind: QueueKind; label: string }[] = [
  { kind: 'agent', label: 'Agents asking' },
  { kind: 'client', label: 'Talk to the client' },
  { kind: 'demand', label: 'New requests' },
  { kind: 'review', label: 'Check the delivery' },
]

/** Finished work older than this no longer interrupts; it stays one click away. */
export const REVIEW_DAYS = 14

export interface QueueInput {
  projectIds: Set<string>
  tabs: TerminalTabInfo[]
  tasks: Task[]
  demands: InboxReviewDemand[]
  notices: InboxNotice[]
  prep: Record<string, PrepItem>
  marks: Record<string, QueueMark>
  now: number
}

export interface Queue {
  items: QueueItem[]
  /** Put off until a date. */
  later: QueueItem[]
  /** The client was asked and has not answered. */
  waiting: QueueItem[]
  /** Finished and unseen, but old or not asked by a client. */
  otherDone: Task[]
}

/** Did a client ask for this? The inbox leaves one of these traces on the task. */
export function cameFromClient(task: Task): boolean {
  return !!task.followUpAt || /whatsapp|portal/i.test(task.context || '')
}

export function buildQueue(q: QueueInput): Queue {
  const tasks = q.tasks.filter(t => q.projectIds.has(t.projectId))
  const byId = new Map(tasks.map(t => [t.id, t]))
  const items: QueueItem[] = []

  for (const tab of q.tabs) {
    if (tab.status !== 'question') continue
    const task = tab.taskId ? byId.get(tab.taskId) : undefined
    items.push({
      kind: 'agent', id: `agent:${tab.sessionId}`, projectId: tab.projectId, tab, task,
      title: task?.title || tab.label || 'Agent', since: task?.inProgressAt || '',
    })
  }

  for (const task of tasks) {
    if (task.blocker && task.status !== 'done') {
      items.push({ kind: 'client', what: 'blocker', id: `blocker:${task.id}`, projectId: task.projectId, task, title: task.title, since: task.blocker.askedAt })
    } else if (task.needsReview && task.status !== 'done' && q.marks[`answer:${task.id}`]?.answeredAt) {
      items.push({ kind: 'client', what: 'answer', id: `answer:${task.id}`, projectId: task.projectId, task, title: task.title, since: q.marks[`answer:${task.id}`].answeredAt! })
    }
  }
  for (const notice of q.notices) {
    items.push({
      kind: 'client', what: 'notice', id: `notice:${notice.id}`, projectId: notice.projectId, notice,
      title: `Tell ${notice.client}: ${notice.tasks.length === 1 ? notice.tasks[0].title : `${notice.tasks.length} tasks done`}`, since: notice.createdAt,
    })
  }

  for (const demand of q.demands) {
    items.push({
      kind: 'demand', id: `demand:${demand.id}`, projectId: demand.project_id, demand, prep: q.prep[demand.id],
      title: demand.title, since: demand.merged_at || demand.created_at,
    })
  }

  const otherDone: Task[] = []
  for (const task of tasks) {
    if (task.status !== 'done' || !task.needsReview) continue
    const at = Date.parse(task.doneAt || task.updatedAt)
    if (cameFromClient(task) && q.now - at < REVIEW_DAYS * 86_400_000) {
      items.push({ kind: 'review', id: `review:${task.id}`, projectId: task.projectId, task, title: task.title, since: task.doneAt || task.updatedAt })
    } else otherDone.push(task)
  }

  const order = new Map(GROUPS.map((g, i) => [g.kind, i]))
  const rank = { urgent: 0, high: 1, medium: 2, low: 3 }
  const urgency = (i: QueueItem) => (i.kind === 'demand' ? rank[i.demand.priority] : i.kind === 'review' || (i.kind === 'client' && i.what !== 'notice') ? rank[i.task.priority] : 0)
  items.sort((a, b) => order.get(a.kind)! - order.get(b.kind)! || urgency(a) - urgency(b) || a.since.localeCompare(b.since))

  const out: Queue = { items: [], later: [], waiting: [], otherDone }
  for (const item of items) {
    const mark = q.marks[item.id]
    // Something new after the mark brings the item back: a message, another block, every question answered.
    const answered = item.kind === 'demand' && openDoubts(item.demand).length === 0
    if (mark?.askedAt && item.since <= mark.askedAt && !answered) out.waiting.push(item)
    else if (mark?.snoozedUntil && Date.parse(mark.snoozedUntil) > q.now) out.later.push(item)
    else out.items.push(item)
  }
  return out
}

/** What is still open in a demand and only a person can answer. */
export function openDoubts(demand: InboxReviewDemand): string[] {
  return demand.doubts.filter(x => !x.answer && !x.dismissed).map(x => x.q)
}

/** Who the message goes to: the one the item names, else the project's contacts. */
export function contactsFor(item: QueueItem, contacts: QueueContact[]): QueueContact[] {
  if (item.kind === 'client' && item.what === 'notice') return contacts.filter(c => c.jid === item.notice.jid)
  const ofProject = contacts.filter(c => item.projectId && c.projectIds.includes(item.projectId))
  if (item.kind !== 'demand') return ofProject
  const asker = contacts.filter(c => (item.demand.jid ? c.jid === item.demand.jid : c.name === item.demand.contact_name))
  return [...asker, ...ofProject.filter(c => !asker.includes(c))]
}

const words = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)

/** The contact the item names, when it names exactly one. Otherwise the owner picks. */
export function namedContact(item: QueueItem, contacts: QueueContact[]): string {
  const hits = contacts.filter(c => {
    if (item.kind === 'demand') return item.demand.jid ? c.jid === item.demand.jid : c.name === item.demand.contact_name
    if (item.kind !== 'client') return false
    if (item.what === 'notice') return c.jid === item.notice.jid
    const first = words(c.name)[0]
    return !!first && words(item.task.blocker?.waitingOn || '').includes(first)
  })
  return hits.length === 1 ? hits[0].jid : ''
}

/** Fields of the portal have a ceiling; past it the inbox refuses the whole call. */
export const clip = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`)

/**
 * The options of a dialog on an agent's screen ("❯ 1. Yes"). While one is open,
 * typed text followed by Enter would accept whatever is highlighted.
 */
export function menuOptions(lines: string[]): { key: string; label: string }[] {
  const out: { key: string; label: string }[] = []
  let highlighted = false
  for (const line of lines) {
    const m = line.match(/^[\s│|]*(❯)?\s*(\d)[.)]\s+(.+?)[\s│|]*$/)
    if (!m) continue
    if (m[2] === '1') { out.length = 0; highlighted = false }
    if (m[1]) highlighted = true
    out.push({ key: m[2], label: m[3] })
  }
  return highlighted ? out : []
}

/**
 * Tomorrow 9h, or Monday when tomorrow is a weekend — "later" should land on a
 * working morning.
 */
export function nextMorning(from: Date): Date {
  const d = new Date(from)
  do d.setDate(d.getDate() + 1)
  while (d.getDay() === 0 || d.getDay() === 6)
  d.setHours(9, 0, 0, 0)
  return d
}

/** Commit hashes the agent wrote in the outcome — the best evidence of what a task delivered. */
export function citedHashes(text: string): string[] {
  const found = text.match(/\b[0-9a-f]{7,40}\b/g) || []
  // "1234567" and "deadbee" are both hex; a real short hash almost always mixes digits and letters.
  return [...new Set(found.filter(h => /\d/.test(h) && /[a-f]/.test(h)))].slice(0, 12)
}

/** Board cards come with status emojis in front ("⬜ 🔧 [FIN] …"); the list already says the status. */
export function plainTitle(title: string): string {
  return title.replace(/^(?:[\p{Extended_Pictographic}\uFE0F\u200D]|\s)+/u, '') || title
}

/** One message out of several questions, in the client's language. */
export function questionsMessage(name: string, questions: string[]): string {
  const first = name.trim().split(/\s+/)[0]
  if (questions.length === 1) return `Olá, ${first}. Para seguir, preciso de uma informação:\n\n${questions[0]}`
  return `Olá, ${first}. Para seguir, preciso de ${questions.length} informações:\n\n${questions.map((q, i) => `${i + 1}. ${q}`).join('\n')}`
}

export type { PortalAsk }
