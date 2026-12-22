import { ExternalLink, Eye, EyeOff } from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'
import { useUpdateTask, type Task } from '@/hooks/useTasks'
import type { InboxQueue } from '@/lib/api'

const DAY = 86_400_000

/** What the client sees of this project, and what we are waiting from them. */
export function ClientPanel({ projectId, projectName, tasks, inbox }: { projectId: string; projectName: string; tasks: Task[]; inbox: InboxQueue }) {
  const update = useUpdateTask()
  const mine = tasks.filter(t => t.projectId === projectId)
  const contacts = inbox.contacts.filter(c => c.projectIds.includes(projectId))
  const asks = inbox.asks.filter(a => a.projectId === projectId && a.status === 'open')
  const deliveries = inbox.deliveries.filter(d => d.projectId === projectId && d.status === 'waiting')
  const recent = mine.filter(t => t.status === 'done' && Date.now() - Date.parse(t.doneAt || t.updatedAt) < 7 * DAY)
    .sort((a, b) => (b.doneAt || '').localeCompare(a.doneAt || ''))
  const sections: [string, Task[]][] = [
    ['In progress', mine.filter(t => t.status === 'in_progress')],
    ['Next', mine.filter(t => t.status === 'todo')],
    ['Done in the last 7 days', recent],
  ]
  return (
    <div className="space-y-5 p-4">
      <div>
        <h3 className="text-[15px] font-semibold tracking-tight">{projectName}</h3>
        {contacts.length === 0 && <p className="text-xs text-muted-foreground">No WhatsApp contact linked to this project.</p>}
        {contacts.map(c => (
          <p key={c.jid} className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
            <span className="truncate">{c.name}</span>
            {c.portalUrl && <a href={c.portalUrl} target="_blank" rel="noreferrer" className="inline-flex shrink-0 items-center gap-1 text-foreground hover:underline">Portal<ExternalLink className="h-3 w-3" /></a>}
          </p>
        ))}
      </div>
      {(asks.length > 0 || deliveries.length > 0) && (
        <div>
          <h4 className="mb-1 text-xs font-medium text-warning">Waiting for the client</h4>
          {asks.map(a => <Row key={a.id} title={a.title} note={`${a.questions.length} question${a.questions.length === 1 ? '' : 's'} in the portal, ${ago(a.createdAt)}`} />)}
          {deliveries.map(d => <Row key={d.id} title={d.title} note={`To confirm in the portal, ${ago(d.createdAt)}`} />)}
        </div>
      )}
      {sections.map(([label, list]) => list.length > 0 && (
        <div key={label}>
          <h4 className="mb-1 flex justify-between text-xs font-medium text-muted-foreground">{label}<span className="font-normal tabular-nums text-subtle-foreground">{list.length}</span></h4>
          {list.slice(0, 12).map(t => (
            <div key={t.id} className="flex items-start gap-2 border-t py-1.5">
              <button type="button" className="min-w-0 flex-1 text-left text-[13px] leading-snug hover:underline" onClick={() => window.dispatchEvent(new CustomEvent('shipyard:open-task', { detail: t }))}>
                {t.title}{t.internal && <span className="block text-[11px] text-subtle-foreground">Hidden from the client</span>}
              </button>
              {inbox.features.length > 0 && <button type="button" onClick={() => update.mutate({ projectId: t.projectId, taskId: t.id, internal: !t.internal })}
                title={t.internal ? 'Show in the portal' : 'Hide from the portal'} aria-label={t.internal ? 'Show in the portal' : 'Hide from the portal'} className="mt-0.5 text-subtle-foreground hover:text-foreground">
                {t.internal ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>}
            </div>
          ))}
          {list.length > 12 && <p className="border-t py-1.5 text-xs text-subtle-foreground">and {list.length - 12} more</p>}
        </div>
      ))}
    </div>
  )
}

const ago = (iso: string) => formatDistanceToNow(new Date(iso), { addSuffix: true })
const Row = ({ title, note }: { title: string; note: string }) => (
  <div className="border-t py-1.5 text-[13px] leading-snug">{title}<span className="block text-[11px] text-subtle-foreground">{note}</span></div>
)
