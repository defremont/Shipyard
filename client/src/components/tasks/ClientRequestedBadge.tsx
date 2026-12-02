import { UserRound } from 'lucide-react'
import { cn } from '@/lib/utils'

/** Marks a session a client asked for through the portal. Quiet on purpose: a label, not an alert. */
export function ClientRequestedBadge({ author, className }: { author?: string; className?: string }) {
  return (
    <span
      title={author ? `Requested by ${author} through the client portal` : 'Requested by the client through the portal'}
      className={cn('inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[10px] leading-none text-subtle-foreground', className)}
    >
      <UserRound className="h-2.5 w-2.5" />
      Requested by client
    </span>
  )
}
