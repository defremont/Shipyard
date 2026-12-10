import { writeFile, rename } from 'fs/promises';

/**
 * Windows refuses a rename for a moment while another process (antivirus,
 * indexer, a reader) holds the target open. Trying again a little later works.
 */
export async function renameRetry(from: string, to: string): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await rename(from, to);
    } catch (err: any) {
      if (attempt >= 8 || !['EPERM', 'EACCES', 'EBUSY'].includes(err?.code)) throw err;
      await new Promise(resolve => setTimeout(resolve, attempt * 40));
    }
  }
}

/**
 * Write JSON so a reader never sees half a file.
 *
 * Writing straight over the target truncates it first: if the process dies in
 * that window — app closed mid-save, machine asleep — what stays on disk is a
 * cut-off file, and the next read fails to parse it. Writing to a sibling and
 * renaming makes the swap atomic, so a reader gets either the old content or
 * the new one. The bigger the file, the wider the window: one 1.3 MB tasks file
 * here produced 855 corruption snapshots on its own.
 */
export async function writeJsonAtomic(path: string, data: unknown): Promise<void> {
  const tmp = `${path}.tmp`;
  await writeFile(tmp, JSON.stringify(data, null, 2), 'utf-8');
  await renameRetry(tmp, path);
}
