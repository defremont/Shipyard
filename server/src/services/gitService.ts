import { simpleGit, SimpleGit, StatusResult, LogResult } from 'simple-git';
import path from 'path';
import { promises as fsp } from 'fs';

// Cache SimpleGit instances per resolved path so that all operations on the
// same repo go through one instance's internal task queue. This serializes git
// commands and prevents concurrent index access that can cause incomplete
// status results on Windows (index.lock conflicts).
const gitInstances = new Map<string, SimpleGit>();

function getGit(projectPath: string): SimpleGit {
  const key = path.resolve(projectPath);
  let instance = gitInstances.get(key);
  if (!instance) {
    instance = simpleGit(projectPath, {
      config: ['core.quotepath=false'],
    });
    gitInstances.set(key, instance);
  }
  return instance;
}

// `fetch` talks to the network: a slow remote or a credential prompt can hold
// it for a minute or more. It gets its own SimpleGit instance so it never sits
// in the shared queue in front of a status/log read, and it never asks for
// credentials — an unanswerable prompt is what made it hang in the first place.
const fetchInstances = new Map<string, SimpleGit>();
const fetchInFlight = new Map<string, Promise<void>>();
const FETCH_BLOCK_TIMEOUT_MS = 120_000;

function getFetchGit(projectPath: string): SimpleGit {
  const key = path.resolve(projectPath);
  let instance = fetchInstances.get(key);
  if (!instance) {
    instance = simpleGit(projectPath, {
      config: ['core.quotepath=false'],
      timeout: { block: FETCH_BLOCK_TIMEOUT_MS },
    });
    fetchInstances.set(key, instance);
  }
  return instance;
}

/** Refresh remote refs. Callers should not await it on a request path. */
export function fetch(projectPath: string): Promise<void> {
  const key = path.resolve(projectPath);
  const running = fetchInFlight.get(key);
  if (running) return running;

  const promise = (async () => {
    try {
      const git = getFetchGit(projectPath).env({
        ...process.env,
        GIT_TERMINAL_PROMPT: '0',
        GCM_INTERACTIVE: 'never',
      });
      await git.fetch();
      // ahead/behind just moved — don't serve the pre-fetch counts.
      invalidateStatus(projectPath);
    } catch {
      // ignore fetch errors (no remote, no network, no credentials)
    } finally {
      fetchInFlight.delete(key);
    }
  })();

  fetchInFlight.set(key, promise);
  return promise;
}

// A repo's status is polled by the git panel (5s), the project list refresh
// (15s) and the task review at once. Without this, each of those spawns its own
// `git status` and they queue up behind each other on the same repo.
const STATUS_TTL_MS = 2_500;
const statusCache = new Map<string, { at: number; result: StatusResult }>();
const statusInFlight = new Map<string, Promise<StatusResult>>();

// When a repo was last used through the app. The project list refresh backs
// off on repos that sit unchanged and reads this to go back to its fast poll.
const touchedAt = new Map<string, number>();

/** Mark a repo as in use: a mutation ran on it or someone is looking at it. */
export function touch(projectPath: string): void {
  touchedAt.set(path.resolve(projectPath), Date.now());
}

export function getTouchedAt(projectPath: string): number {
  return touchedAt.get(path.resolve(projectPath)) ?? 0;
}

/** Drop the cached status of a repo — every write path below calls this. */
function invalidateStatus(projectPath: string): void {
  statusCache.delete(path.resolve(projectPath));
  touch(projectPath);
}

export async function getStatus(projectPath: string): Promise<StatusResult> {
  const key = path.resolve(projectPath);

  const cached = statusCache.get(key);
  if (cached && Date.now() - cached.at < STATUS_TTL_MS) return cached.result;

  const inFlight = statusInFlight.get(key);
  if (inFlight) return inFlight;

  const promise = getGit(projectPath)
    .status()
    .then(result => {
      statusCache.set(key, { at: Date.now(), result });
      return result;
    })
    .finally(() => {
      statusInFlight.delete(key);
    });

  statusInFlight.set(key, promise);
  return promise;
}

export async function getRemotes(projectPath: string) {
  const git = getGit(projectPath);
  return git.getRemotes(true);
}

export async function getDiff(projectPath: string, file?: string, staged = false): Promise<string> {
  const git = getGit(projectPath);
  const args = staged ? ['--cached'] : [];
  if (file) args.push(file);
  return git.diff(args);
}

export async function getFileAtRef(projectPath: string, file: string, ref = 'HEAD'): Promise<string> {
  const git = getGit(projectPath);
  return git.show([`${ref}:${file}`]);
}

export async function stageFile(projectPath: string, file: string): Promise<void> {
  const git = getGit(projectPath);
  await git.add(file);
  invalidateStatus(projectPath);
}

export async function stageAll(projectPath: string): Promise<void> {
  const git = getGit(projectPath);
  await git.add('-A');
  invalidateStatus(projectPath);
}

export async function unstageFile(projectPath: string, file: string): Promise<void> {
  const git = getGit(projectPath);
  await git.reset(['HEAD', '--', file]);
  invalidateStatus(projectPath);
}

export async function unstageAll(projectPath: string): Promise<void> {
  const git = getGit(projectPath);
  await git.reset(['HEAD']);
  invalidateStatus(projectPath);
}

export async function commit(projectPath: string, message: string): Promise<string> {
  const git = getGit(projectPath);
  const result = await git.commit(message);
  invalidateStatus(projectPath);
  return result.commit;
}

export async function push(projectPath: string): Promise<void> {
  const git = getGit(projectPath);
  await git.push();
  invalidateStatus(projectPath);
}

export async function pull(projectPath: string): Promise<void> {
  const git = getGit(projectPath);
  await git.pull();
  invalidateStatus(projectPath);
}

export async function getLog(projectPath: string, maxCount = 20): Promise<LogResult> {
  const git = getGit(projectPath);
  return git.log({ maxCount });
}

export async function getBranches(projectPath: string) {
  const git = getGit(projectPath);
  return git.branch();
}

export async function checkoutBranch(projectPath: string, branch: string): Promise<void> {
  const git = getGit(projectPath);
  await git.checkout(branch);
  invalidateStatus(projectPath);
}

export async function discardFile(projectPath: string, file: string, type: 'staged' | 'unstaged' | 'untracked'): Promise<void> {
  const git = getGit(projectPath);
  if (type === 'staged') {
    try {
      await git.checkout(['HEAD', '--', file]);
    } catch {
      // New file not in HEAD — just unstage (leaves as untracked)
      await git.reset(['HEAD', '--', file]);
    }
  } else if (type === 'unstaged') {
    await git.checkout(['--', file]);
  } else {
    // untracked — delete the file or directory
    const fullPath = path.resolve(projectPath, file);
    if (!fullPath.startsWith(path.resolve(projectPath))) {
      throw new Error('Invalid path');
    }
    const stat = await fsp.stat(fullPath);
    if (stat.isDirectory()) {
      await fsp.rm(fullPath, { recursive: true });
    } else {
      await fsp.unlink(fullPath);
    }
  }
  invalidateStatus(projectPath);
}

export async function discardAll(projectPath: string, section: 'staged' | 'unstaged'): Promise<void> {
  const git = getGit(projectPath);
  const status = await git.status();
  if (section === 'staged') {
    // Mirror discardFile logic for each staged file (handles new files not in HEAD)
    for (const file of status.staged) {
      try {
        await git.checkout(['HEAD', '--', file]);
      } catch {
        // New file not in HEAD — just unstage (leaves as untracked)
        try { await git.reset(['HEAD', '--', file]); } catch { /* ignore */ }
      }
    }
  } else {
    // Restore all tracked modified/deleted files
    try { await git.checkout(['--', '.']); } catch { /* nothing to restore */ }
    // Delete untracked files (mirrors discardFile for type='untracked')
    for (const file of status.not_added) {
      const fullPath = path.resolve(projectPath, file);
      if (!fullPath.startsWith(path.resolve(projectPath))) continue;
      try {
        const stat = await fsp.stat(fullPath);
        if (stat.isDirectory()) {
          await fsp.rm(fullPath, { recursive: true });
        } else {
          await fsp.unlink(fullPath);
        }
      } catch { /* ignore */ }
    }
  }
  invalidateStatus(projectPath);
}

export async function undoLastCommit(projectPath: string): Promise<void> {
  const git = getGit(projectPath);
  // Check there's at least one commit
  try {
    await git.raw(['rev-parse', 'HEAD']);
  } catch {
    throw new Error('No commits to undo');
  }
  await git.reset(['--soft', 'HEAD~1']);
  invalidateStatus(projectPath);
}

export async function getCommitDiff(projectPath: string, hash: string): Promise<{ files: { file: string; status: string; additions: number; deletions: number }[]; diff: string }> {
  const git = getGit(projectPath);
  // Get list of changed files with stats
  const nameStatus = await git.raw(['diff-tree', '--no-commit-id', '-r', '--name-status', hash]);
  const numstat = await git.raw(['diff-tree', '--no-commit-id', '-r', '--numstat', hash]);
  const diff = await git.raw(['diff-tree', '-p', '--no-commit-id', '-r', hash]);

  const statusLines = nameStatus.trim().split('\n').filter(Boolean);
  const statLines = numstat.trim().split('\n').filter(Boolean);

  const files = statusLines.map((line, i) => {
    const [status, ...fileParts] = line.split('\t');
    const file = fileParts.join('\t'); // handle renames with tab
    const statParts = statLines[i]?.split('\t') || [];
    const additions = parseInt(statParts[0]) || 0;
    const deletions = parseInt(statParts[1]) || 0;
    const statusMap: Record<string, string> = { M: 'M', A: 'A', D: 'D', R: 'R', C: 'C' };
    return { file, status: statusMap[status.charAt(0)] || status.charAt(0), additions, deletions };
  });

  return { files, diff };
}

export async function getMainBranchLastCommit(projectPath: string): Promise<{ hash: string; message: string; date: string; author_name: string; isMerged: boolean } | null> {
  const git = getGit(projectPath);
  try {
    const branches = await git.branch();
    const mainRef = branches.all.find(b => b === 'main')
      || branches.all.find(b => b === 'master')
      || branches.all.find(b => b === 'remotes/origin/main')
      || branches.all.find(b => b === 'remotes/origin/master');
    if (!mainRef) return null;
    const raw = await git.raw(['log', mainRef, '-1', '--format=%H%n%s%n%aI%n%an']);
    if (!raw.trim()) return null;
    const [hash, message, date, author_name] = raw.trim().split('\n');

    // Check if main's last commit is already in the current branch
    let isMerged = false;
    try {
      await git.raw(['merge-base', '--is-ancestor', hash, 'HEAD']);
      isMerged = true;
    } catch {
      // exit code 1 = not ancestor, meaning main commit is NOT in current branch
    }

    return { hash, message, date, author_name, isMerged };
  } catch {
    return null;
  }
}


export interface TaskCommitFile {
  file: string;
  additions: number;
  deletions: number;
  binary?: boolean;
}

export interface TaskCommit {
  hash: string;
  message: string;
  date: string;
  author_name: string;
  files: TaskCommitFile[];
  additions: number;
  deletions: number;
}

const REC = '\x1e'; // record separator — one per commit
const UNIT = '\x1f'; // unit separator — between header fields

/**
 * Commits whose date falls inside a window, each with the files it touched.
 * One `git log --numstat` call covers the whole range; the per-commit diff is
 * fetched on demand by getCommitDiff when the user expands a commit.
 */
export async function getCommitsSince(projectPath: string, since: string, until?: string, allBranches = false): Promise<TaskCommit[]> {
  const git = getGit(projectPath);
  const args = [
    'log',
    ...(allBranches ? ['--branches', '--remotes'] : []),
    `--since=${since}`,
    '--numstat',
    `--format=${REC}%H${UNIT}%s${UNIT}%aI${UNIT}%an`,
  ];
  if (until) args.push(`--until=${until}`);

  let raw: string;
  try {
    raw = await git.raw(args);
  } catch {
    // No commits yet, or not a repo — nothing to review
    return [];
  }

  const commits: TaskCommit[] = [];
  for (const record of raw.split(REC)) {
    if (!record.trim()) continue;
    const [header, ...rest] = record.split('\n');
    const [hash, message, date, author_name] = header.split(UNIT);
    if (!hash) continue;

    const files: TaskCommitFile[] = [];
    let additions = 0;
    let deletions = 0;
    for (const line of rest) {
      if (!line.trim()) continue;
      const parts = line.split('\t');
      if (parts.length < 3) continue;
      const [addRaw, delRaw, ...fileParts] = parts;
      const file = fileParts.join('\t');
      // Binary files report "-" instead of a line count
      const binary = addRaw === '-' || delRaw === '-';
      const a = binary ? 0 : parseInt(addRaw, 10) || 0;
      const d = binary ? 0 : parseInt(delRaw, 10) || 0;
      additions += a;
      deletions += d;
      files.push({ file, additions: a, deletions: d, ...(binary ? { binary: true } : {}) });
    }

    commits.push({ hash, message: message || '', date: date || '', author_name: author_name || '', files, additions, deletions });
  }

  return commits;
}

/** Is this commit on a remote branch? Null when the repo has no remote to compare with. */
export async function isPushed(projectPath: string, hash: string): Promise<boolean | null> {
  try {
    const git = getGit(projectPath);
    if ((await git.raw(['branch', '-r', '--contains', hash])).trim()) return true;
    return (await git.raw(['remote'])).trim() ? false : null;
  } catch {
    return null;
  }
}

// ── Worktrees ────────────────────────────────────────────

export interface WorktreeEntry {
  path: string;
  head?: string;
  branch?: string;
  bare?: boolean;
  detached?: boolean;
}

/** Every worktree of a repo, main one included, from `git worktree list`. */
export async function listWorktrees(projectPath: string): Promise<WorktreeEntry[]> {
  const git = getGit(projectPath);
  let raw: string;
  try {
    raw = await git.raw(['worktree', 'list', '--porcelain']);
  } catch {
    return [];
  }

  const entries: WorktreeEntry[] = [];
  let current: WorktreeEntry | null = null;
  for (const line of raw.split('\n')) {
    const text = line.trim();
    if (text.startsWith('worktree ')) {
      if (current) entries.push(current);
      current = { path: text.slice('worktree '.length) };
    } else if (!current) {
      continue;
    } else if (text.startsWith('HEAD ')) {
      current.head = text.slice('HEAD '.length);
    } else if (text.startsWith('branch ')) {
      current.branch = text.slice('branch '.length).replace(/^refs\/heads\//, '');
    } else if (text === 'bare') {
      current.bare = true;
    } else if (text === 'detached') {
      current.detached = true;
    }
  }
  if (current) entries.push(current);
  return entries;
}

/** Drop worktree records whose directory no longer exists. */
export async function pruneWorktrees(projectPath: string): Promise<void> {
  const git = getGit(projectPath);
  try {
    await git.raw(['worktree', 'prune']);
  } catch {
    // Not a repo, or nothing to prune — either way there is nothing to do.
  }
}

/**
 * Check out `branch` into `dest` as a new worktree. The branch is created off
 * the repo's current HEAD when it doesn't exist yet; an existing branch is
 * reused, which makes the call safe to repeat for the same task.
 */
export async function createWorktree(projectPath: string, branch: string, dest: string): Promise<void> {
  const git = getGit(projectPath);
  // A stale record (directory deleted by hand) would make `add` refuse.
  await pruneWorktrees(projectPath);

  const branches = await git.branch();
  const exists = branches.all.includes(branch);
  const args = exists
    ? ['worktree', 'add', dest, branch]
    : ['worktree', 'add', '-b', branch, dest];
  await git.raw(args);
}

/**
 * Remove a worktree directory and its git record. Falls back to deleting the
 * directory when git refuses (uncommitted changes) only if `force` is set —
 * otherwise the caller gets the error and can keep the work.
 */
export async function removeWorktree(projectPath: string, dest: string, force = true): Promise<void> {
  const git = getGit(projectPath);
  try {
    await git.raw(force ? ['worktree', 'remove', '--force', dest] : ['worktree', 'remove', dest]);
  } catch (err) {
    if (!force) throw err;
    // The record can outlive the directory (or the other way round) — clean
    // both sides by hand so a retry doesn't hit the same wall.
    await fsp.rm(dest, { recursive: true, force: true });
    await pruneWorktrees(projectPath);
  }
}

/** Delete a local branch. Used after its worktree is gone. */
export async function deleteBranch(projectPath: string, branch: string, force = true): Promise<void> {
  const git = getGit(projectPath);
  try {
    await git.raw(['branch', force ? '-D' : '-d', branch]);
  } catch {
    // Already gone, or still checked out somewhere — not worth failing over.
  }
}
