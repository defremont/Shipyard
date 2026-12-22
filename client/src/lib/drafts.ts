import { useCallback, useSyncExternalStore } from 'react'

/**
 * What was typed on an item of the queue and not sent. Kept outside the
 * component because J/K walks away from an item and comes back, and because
 * the center and the side panel write on the same item.
 */
const drafts = new Map<string, unknown>()
const listeners = new Set<() => void>()
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

export function setDraft(key: string, value: unknown) {
  if (value === undefined) drafts.delete(key)
  else drafts.set(key, value)
  listeners.forEach(l => l())
}

export const getDraft = <T,>(key: string) => drafts.get(key) as T | undefined

export function useDraft<T>(key: string, initial: T): [T, (value: T | undefined) => void] {
  const stored = useSyncExternalStore(subscribe, () => drafts.get(key)) as T | undefined
  return [stored === undefined ? initial : stored, useCallback((value: T | undefined) => setDraft(key, value), [key])]
}
