import { useSyncExternalStore } from 'react'

/**
 * Every action of the queue waits a few seconds before it happens, so undo is
 * always the same thing: it never ran. That matters most for a message to a
 * client, which nothing can take back. Closing the window in between drops the
 * action and the item is simply back in the list.
 */
export const UNDO_MS = 6000

export interface Pending {
  id: number
  itemIds: string[]
  label: string
  /** null once it is running: too late to undo. */
  until: number | null
}

let list: Pending[] = []
let seq = 0
const timers = new Map<number, number>()
const listeners = new Set<() => void>()
const set = (next: Pending[]) => { list = next; listeners.forEach(l => l()) }

export const pendingActions = {
  add(itemIds: string[], label: string, commit: () => Promise<unknown>, onError: (err: Error) => void, delay = UNDO_MS) {
    const id = ++seq
    set([...list, { id, itemIds, label, until: Date.now() + delay }])
    timers.set(id, window.setTimeout(async () => {
      timers.delete(id)
      set(list.map(p => (p.id === id ? { ...p, until: null } : p)))
      try {
        await commit()
      } catch (err) {
        onError(err as Error)
      } finally {
        set(list.filter(p => p.id !== id))
      }
    }, delay))
  },
  /** Undo the newest action still waiting; returns the items it had taken. */
  undo(): string[] | null {
    const last = list.filter(p => p.until !== null).pop()
    if (!last) return null
    window.clearTimeout(timers.get(last.id))
    timers.delete(last.id)
    set(list.filter(p => p.id !== last.id))
    return last.itemIds
  },
}

export function usePendingActions(): Pending[] {
  return useSyncExternalStore(l => { listeners.add(l); return () => { listeners.delete(l) } }, () => list)
}
