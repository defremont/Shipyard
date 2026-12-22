import { readFile, mkdir } from 'fs/promises';
import { join } from 'path';
import { DATA_DIR } from './dataDir.js';
import { writeJsonAtomic } from './atomicJson.js';

/**
 * What the queue remembers about an item that its own source does not: that it
 * was put off until a date, or that the client was asked and we are waiting.
 * The items themselves are never stored — they are derived from the sessions,
 * the tasks and the inbox every time.
 */
export interface QueueMark {
  snoozedUntil?: string;
  askedAt?: string;
  /** The client answered this task in the portal and the owner has not read it. */
  answeredAt?: string;
  updatedAt: string;
}

const FILE = join(DATA_DIR, 'queue-state.json');
const KEEP_MS = 60 * 86_400_000;
const KEY = /^[\w:.-]{1,200}$/;

let cached: Record<string, QueueMark> | null = null;
let chain: Promise<unknown> = Promise.resolve();

export async function getMarks(): Promise<Record<string, QueueMark>> {
  if (cached) return cached;
  try {
    cached = JSON.parse(await readFile(FILE, 'utf-8')).marks || {};
  } catch {
    cached = {};
  }
  return cached!;
}

/** `null` clears a field; an item with no field left is forgotten. */
export function setMarks(changes: { key: string; snoozedUntil?: string | null; askedAt?: string | null; answeredAt?: string | null }[]): Promise<Record<string, QueueMark>> {
  const run = chain.then(async () => {
    const now = new Date();
    const next = { ...(await getMarks()) };
    for (const c of changes) {
      if (!KEY.test(c.key)) continue;
      const mark: QueueMark = { ...next[c.key], updatedAt: now.toISOString() };
      for (const field of ['snoozedUntil', 'askedAt', 'answeredAt'] as const) {
        const value = c[field];
        if (value === null) delete mark[field];
        else if (typeof value === 'string' && !isNaN(Date.parse(value))) mark[field] = value;
      }
      if (mark.snoozedUntil || mark.askedAt || mark.answeredAt) next[c.key] = mark;
      else delete next[c.key];
    }
    for (const [key, mark] of Object.entries(next)) {
      if (now.getTime() - Date.parse(mark.updatedAt) > KEEP_MS) delete next[key];
    }
    await mkdir(DATA_DIR, { recursive: true });
    await writeJsonAtomic(FILE, { marks: next });
    cached = next;
    return next;
  });
  chain = run.catch(() => {});
  return run;
}
