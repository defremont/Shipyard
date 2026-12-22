import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Maximize2 } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { menuOptions } from '@/lib/queue'
import { cn } from '@/lib/utils'
import { SessionStatusIcon } from '@/components/terminals/SessionStatusIcon'
import type { QueueActions } from '@/hooks/useQueueActions'
import type { TerminalTabInfo } from '@/hooks/useTerminalTabs'

export function useSessionPreviews(enabled = true) {
  return useQuery({ queryKey: ['terminal-previews'], queryFn: api.getTerminalPreviews, enabled, refetchInterval: 3000 })
}

export const openSession = (sessionId: string) =>
  window.dispatchEvent(new CustomEvent('shipyard:focus-terminal', { detail: { sessionId } }))

/** The last lines of a session and a field to answer it, without leaving the queue. */
export function SessionScreen({ tab, actions, tall, inputId }: { tab: TerminalTabInfo; actions: QueueActions; tall?: boolean; inputId?: string }) {
  const { data } = useSessionPreviews()
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const box = useRef<HTMLPreElement>(null)
  const lines = data?.previews[tab.sessionId]?.lines || []
  const screen = lines.join('\n')
  const options = tab.status === 'question' ? menuOptions(lines) : []
  useEffect(() => { box.current?.scrollTo(0, box.current.scrollHeight) }, [screen])

  const reply = async () => {
    if (sending || !text.trim()) return
    setSending(true)
    try {
      await actions.reply(tab.sessionId, text)
      setText('')
    } catch (err: any) {
      toast.error('The agent did not get the answer', { description: err.message })
    } finally {
      setSending(false)
    }
  }

  return (
    <div className={cn('overflow-hidden rounded-md border bg-terminal', tab.status === 'question' && 'border-warning/50')}>
      <div className="flex items-center gap-2 border-b bg-card px-3 py-1.5 text-xs">
        <SessionStatusIcon status={tab.status} />
        <span className="min-w-0 flex-1 truncate">{tab.label || 'Terminal'}</span>
        <button type="button" onClick={() => openSession(tab.sessionId)} className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">
          <Maximize2 className="h-3 w-3" />Terminal
        </button>
      </div>
      <pre ref={box} className={cn('overflow-auto whitespace-pre-wrap px-3 py-2 font-mono text-[11.5px] leading-relaxed text-muted-foreground [overflow-wrap:anywhere]', tall ? 'max-h-[46vh] min-h-[180px]' : 'max-h-[260px] min-h-[80px]')}>
        {screen || 'Nothing on the screen yet.'}
      </pre>
      {options.length > 0 && (
        <div className="space-y-1 border-t p-2">
          {options.map(o => (
            <button key={o.key} type="button" disabled={sending} className="block w-full rounded border px-2.5 py-1.5 text-left text-xs hover:bg-accent disabled:opacity-50"
              onClick={() => { setSending(true); actions.choose(tab.sessionId, o.key).catch((err: Error) => toast.error('The agent did not get the answer', { description: err.message })).finally(() => window.setTimeout(() => setSending(false), 3000)) }}>
              <span className="mr-2 text-subtle-foreground">{o.key}</span>{o.label}
            </button>
          ))}
          <p className="px-1 text-[11px] text-subtle-foreground">To write something else, open the terminal.</p>
        </div>
      )}
      {tab.status !== 'exited' && options.length === 0 && (
        <form className="flex items-center gap-2 border-t px-3 font-mono text-[12px]" onSubmit={e => { e.preventDefault(); void reply() }}>
          <span className="text-subtle-foreground">&gt;</span>
          <input id={inputId} value={text} onChange={e => setText(e.target.value)} disabled={sending} placeholder="Answer the agent and press Enter" aria-label="Answer the agent"
            className="h-9 min-w-0 flex-1 bg-transparent outline-none placeholder:text-subtle-foreground" />
        </form>
      )}
    </div>
  )
}
