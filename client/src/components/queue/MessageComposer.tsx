import { Copy, ExternalLink } from 'lucide-react'
import { toast } from 'sonner'
import type { InboxQueue, QueueContact } from '@/lib/api'
import { useDraft } from '@/lib/drafts'

export interface Outgoing { text: string; contact: QueueContact | undefined; canSend: boolean }

/** The text and who gets it. Shared by every item that talks to a client. */
export function useOutgoing(itemId: string, initial: string, contacts: QueueContact[], inbox: InboxQueue, named: string): Outgoing & { setText: (v: string) => void; setJid: (v: string) => void } {
  const [text, setText] = useDraft(`${itemId}:text:${initial}`, initial)
  // The original text is part of the key: a draft must not outlive what it was written from.
  // Nobody is guessed: only the contact the item names comes picked.
  const [jid, setJid] = useDraft(`${itemId}:jid`, named)
  const contact = contacts.find(c => c.jid === jid)
  return { text, setText, setJid, contact, canSend: inbox.features.includes('send') && inbox.sendReady && !!contact?.canSend && !!text.trim() }
}

export function MessageComposer({ out, contacts, inbox, label = 'Message', rows = 5 }: {
  out: ReturnType<typeof useOutgoing>
  contacts: QueueContact[]
  inbox: InboxQueue
  label?: string
  rows?: number
}) {
  const why = !inbox.features.includes('send') ? 'Copy it and send it on WhatsApp: the connected inbox does not send messages yet.'
    : !inbox.sendReady ? 'WhatsApp is disconnected in the inbox. Copy the message, or reconnect there.'
      : contacts.length === 0 ? 'No WhatsApp contact is linked to this project.'
        : !out.contact ? 'Pick who receives it.'
          : !out.contact.canSend ? out.contact.reason || 'This contact cannot receive messages from here.' : null
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-3 text-xs">
        <label htmlFor="queue-message" className="font-medium text-muted-foreground">{label}</label>
        <span className="flex min-w-0 items-center gap-2 text-subtle-foreground">
          {contacts.length === 1 && out.contact && <span className="truncate">to {contacts[0].name}{contacts[0].phone ? ` · ${contacts[0].phone}` : ''}</span>}
          {(contacts.length > 1 || (contacts.length === 1 && !out.contact)) && (
            <select value={out.contact?.jid ?? ''} onChange={e => out.setJid(e.target.value)} aria-label="Who receives it"
              className="h-7 max-w-[240px] rounded border bg-background px-1.5 text-xs text-foreground outline-none focus:ring-1 focus:ring-ring">
              <option value="">Who receives it?</option>
              {contacts.map(c => <option key={c.jid} value={c.jid}>{c.name}{c.phone ? ` · ${c.phone}` : ''}</option>)}
            </select>
          )}
          <button type="button" className="inline-flex items-center gap-1 hover:text-foreground"
            onClick={() => { void navigator.clipboard.writeText(out.text); toast.success('Message copied') }}>
            <Copy className="h-3 w-3" />Copy
          </button>
        </span>
      </div>
      <textarea id="queue-message" value={out.text} onChange={e => out.setText(e.target.value)} rows={rows}
        className="block w-full resize-y rounded-md border bg-background px-2.5 py-2 text-[13px] leading-relaxed outline-none focus-visible:ring-1 focus-visible:ring-ring" />
      {why && (
        <p className="mt-1.5 text-xs text-muted-foreground">
          {why}
          {out.contact?.phone && (
            <a href={`https://wa.me/${out.contact.phone.replace(/\D/g, '')}`} target="_blank" rel="noreferrer" className="ml-2 inline-flex items-center gap-1 text-foreground hover:underline">
              Open WhatsApp<ExternalLink className="h-3 w-3" />
            </a>
          )}
        </p>
      )}
    </div>
  )
}
