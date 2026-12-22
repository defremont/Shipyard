const BASE_URL = '/api';

interface RequestOptions extends RequestInit {
  timeout?: number;
}

/** One repo of a project and what it still holds (GET /git/pending). `repo` null = the project root. */
export interface GitPendingRepo {
  repo: string | null
  branch: string | null
  uncommitted: number
  ahead: number
  upstream: boolean
  error?: string
}

export interface Agent {
  id: string
  name: string
  /** Binary the terminal launches. */
  command: string
  /** Argument template — {cwd}, {task}, {taskFile}. */
  args: string
  builtin?: boolean
  /** Whether the binary answered a --version probe on this machine. */
  available?: boolean
}

export interface WorktreeInfo {
  path: string
  branch?: string
  projectId: string
  projectName?: string
  taskId: string
  taskNumber?: number
  taskTitle: string
  taskStatus: 'backlog' | 'todo' | 'in_progress' | 'done'
  doneAt?: string
  /** The recorded folder is no longer on disk. */
  missing: boolean
  /** The automatic sweep would remove it on its next pass. */
  stale: boolean
}

export interface WorktreeSettings {
  enabled: boolean
  basePath: string
  custom: boolean
  defaultBasePath: string
  ttlDays: number
  worktrees: WorktreeInfo[]
}

/** A live integrated-terminal session, as the server describes it. */
export interface TerminalSessionInfo {
  id: string
  projectId: string
  type: string
  /** Legacy one-string label: "[Project] Shell" */
  title: string
  createdAt: string
  taskId?: string
  agent?: string
  cwd?: string
  projectName?: string
  typeLabel?: string
  taskTitle?: string
  taskNumber?: number
  /** Name the user typed for the tab — wins over everything else. */
  customTitle?: string
  /** What the tab is about: the topic Claude Code gives its terminal, or an
   *  AI-written label for a shell. */
  summary?: string
  /** The client who asked for this run through the portal. */
  requestedBy?: string
  /** What a Claude session is doing right now. */
  state?: 'busy' | 'awaiting-input' | 'idle' | 'finished'
}

/** A Claude Code conversation that can be picked up with `claude --resume`. */
export interface ClaudeConversation {
  id: string
  projectId: string
  title?: string
  lastPrompt?: string
  updatedAt: string
  yolo: boolean
  taskId?: string
  /** It was on a tab when Shipyard last closed */
  open: boolean
}

export interface AppSettings {
  tasksDir: string
  terminalAiTitles?: boolean
  claudeRemoteControl?: boolean
  worktreePerTask?: boolean
  worktreeBasePath?: string
}

export type DeployState = 'success' | 'failed' | 'building' | 'idle' | 'unknown'

/** "Did the last build go up?" for one linked deploy. */
export interface DeployStatus {
  configured: boolean
  /** The link this status belongs to; absent when nothing is linked. */
  id?: string
  /** Sub-repository this status belongs to; absent means the project root. */
  subrepo?: string
  provider?: 'railway'
  state: DeployState
  rawStatus?: string
  deployedAt?: string
  url?: string
  projectName?: string
  environmentName?: string
  serviceName?: string
  /** Railway service this watches — what the picker marks as already linked. */
  serviceId?: string
  commitMessage?: string
  commitHash?: string
  branch?: string
  consoleUrl?: string
  error?: string
  checkedAt: string
}

export interface RailwayProjectSummary {
  id: string
  name: string
  environments: { id: string; name: string }[]
  /** `repo` is the GitHub repo the service builds from, when Railway says so. */
  services: { id: string; name: string; repo?: string }[]
}

export interface DeployCandidate {
  railwayProjectId: string
  railwayProjectName: string
  serviceId: string
  serviceName: string
  environmentId?: string
  environmentName?: string
}

export interface DeployMatch {
  projectId: string
  projectName: string
  repo: string
  /** Set when the repo came from a sub-repository rather than the project root. */
  subrepo?: string
  linked: boolean
  /** Candidates already being watched, so the picker can mark them. */
  linkedServiceIds: string[]
  candidates: DeployCandidate[]
}

export interface AutoLinkedEntry {
  projectId: string
  projectName: string
  subrepo?: string
  railwayProjectName: string
  serviceName: string
}

/** What Shipyard can link on its own, and what it needs a decision on. */
export interface MatchReport {
  sourceAvailable: boolean
  matched: DeployMatch[]
  ambiguous: DeployMatch[]
  unmatched: { projectId: string; projectName: string; repo: string | null; subrepo?: string }[]
}

export interface AutoLinkResult {
  linked: AutoLinkedEntry[]
  report: MatchReport
}

/** WhatsApp inbox connection. The token stays on the server. */
export interface InboxStatus {
  configured: boolean
  url: string | null
  lastSyncAt: string | null
  lastError: string | null
  lastCreated: number
  imported: number
  portalApplied?: number
  investigated?: number
  portalRuns?: number
}

/** A demand waiting for review in the WhatsApp inbox (GET /inbox/review). */
export interface InboxReviewDemand {
  id: string
  seq: number
  title: string
  description: string
  priority: 'urgent' | 'high' | 'medium' | 'low'
  effort: number | null
  kind: 'code' | 'admin'
  project_id: string | null
  contact_name: string
  /** WhatsApp contact that asked; absent on an older inbox. */
  jid?: string
  created_at: string
  merged_at: string | null
  doubts: { q: string; answer?: string; dismissed?: boolean }[]
  target: { taskId: string | null; number: number | null; title: string | null; status: string | null } | null
  duplicate_of: { id: string; seq: number; status: string } | null
  messages: { id: string; from_me: boolean; kind: string; body: string; sent_at: string }[]
}

export interface InboxReview {
  count: number
  url: string
  demands: InboxReviewDemand[]
}

// ── Queue ────────────────────────────────────────────────

export interface QueueMark { snoozedUntil?: string; askedAt?: string; answeredAt?: string; updatedAt: string }

/** Someone the inbox talks to on WhatsApp. */
export interface QueueContact {
  jid: string
  name: string
  phone: string | null
  projectIds: string[]
  canSend: boolean
  reason?: string
  portalUrl: string | null
}

/** "Your request is done", written by the inbox and not sent yet. */
export interface InboxNotice {
  id: string
  jid: string
  client: string
  projectId: string | null
  text: string
  edited: boolean
  createdAt: string
  tasks: { demandId: string; seq: number; title: string; taskId: string | null; taskNumber: number | null }[]
}

export interface PortalAsk {
  id: string
  projectId: string
  demandId: string | null
  taskId: string | null
  title: string
  questions: { q: string; a?: string }[]
  status: 'open' | 'answered' | 'cancelled'
  createdAt: string
  author: string | null
}

export interface PortalDelivery {
  id: string
  projectId: string
  taskId: string
  taskNumber: number | null
  title: string
  summary: string
  status: 'waiting' | 'accepted' | 'changes' | 'cancelled'
  createdAt: string
  author: string | null
  comment: string | null
}

export interface InboxQueue {
  /** Empty when the connected inbox does not have these routes yet. */
  features: ('send' | 'ask' | 'deliver')[]
  sendReady: boolean
  contacts: QueueContact[]
  notices: InboxNotice[]
  asks: PortalAsk[]
  deliveries: PortalDelivery[]
}

export interface PrepResult {
  alreadyDone?: { task: number; why: string }
  target?: { task: number | null; why: string }
  doubts: { q: string; answer: string; evidence: string[] }[]
  note?: string
  reply?: string
}
export interface PrepItem { version: string; status: 'running' | 'done' | 'failed'; at: string; result?: PrepResult; error?: string }
export interface PrepState { auto: boolean; dailyCap: number; usedToday: number; waiting: string[]; items: Record<string, PrepItem> }

export interface DeliveryCommit extends TaskCommit {
  /** Sub-repository, null for the project root. */
  repo: string | null
  /** The task's outcome names this commit; otherwise it only falls in the task's window. */
  cited: boolean
  /** null: the repo has no remote. */
  pushed: boolean | null
}

/** A demand the last syncs turned into a task or a note (GET /inbox/deliveries). */
export interface InboxDelivery {
  demandId: string
  at: string
  projectId: string
  taskId: string
  taskNumber?: number
  taskTitle: string
  title: string
  client?: string
  asNote: boolean
}

export interface DeployLinkInput {
  projectId: string
  projectName?: string
  environmentId?: string
  environmentName?: string
  serviceId?: string
  serviceName?: string
  /** Which checkout of the Shipyard project this link belongs to. */
  subrepo?: string
}

export interface SyncProviderStatus {
  providerId: 'trello' | 'clickup';
  connected: boolean;
  settingsSet: Record<string, boolean>;
  updatedAt: string | null;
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

export interface TaskGitReview {
  available: boolean;
  branch: string | null;
  commits: TaskCommit[];
  files: { file: string; additions: number; deletions: number; commits: number }[];
  additions: number;
  deletions: number;
  working: { staged: number; unstaged: number; untracked: number } | null;
}

export type UsageSeverity = 'normal' | 'warning' | 'critical';

export interface UsageWindow {
  percent: number;
  resetsAt: string | null;
}

export interface ScopedUsageWindow extends UsageWindow {
  label: string;
}

/** Subscription usage from the Claude CLI's OAuth session. */
export type ClaudeUsage =
  | {
      available: true;
      plan: string | null;
      session: UsageWindow | null;
      weekly: UsageWindow | null;
      scoped: ScopedUsageWindow[];
      severity: UsageSeverity;
      extraCredits: { enabled: boolean; percent: number | null } | null;
      fetchedAt: string;
      stale: boolean;
    }
  | { available: false; reason: 'no-oauth' | 'request-failed' };

export interface SyncIntegration {
  providerId: 'trello' | 'clickup';
  projectId: string;
  milestoneId: string;
  enabled: boolean;
  autoSync: boolean;
  settings: Record<string, any>;
  state: Record<string, any>;
  lastSyncAt: string | null;
  lastSyncStatus: 'ok' | 'error' | null;
  lastSyncError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SyncOperationResult {
  success: boolean;
  message: string;
  pushed?: number;
  pulled?: number;
  created?: number;
  updated?: number;
  errors?: string[];
  remoteUrl?: string;
  milestoneId?: string;
}

function searchParams(params: Record<string, string | undefined>): string {
  const qs = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) if (value) qs.set(key, value)
  return qs.toString()
}

export interface ContentSearchOptions {
  caseSensitive?: boolean
  wholeWord?: boolean
  regex?: boolean
  /** Also search node_modules, dist, build and git-ignored files. */
  includeIgnored?: boolean
}

export interface ContentSearchMatch { line: number; text: string; column: number; length: number }
export interface ContentSearchResult {
  file: string
  filePath: string
  projectId: string
  projectName: string
  extension?: string
  matches: ContentSearchMatch[]
}
export interface ContentSearchResponse {
  results: ContentSearchResult[]
  totalMatches: number
  truncated: boolean
  timedOut: boolean
  elapsedMs: number
}

async function request<T>(path: string, options?: RequestOptions): Promise<T> {
  const { timeout, ...fetchOptions } = options || {};
  const headers: Record<string, string> = {};
  if (fetchOptions.body) {
    headers['Content-Type'] = 'application/json';
  }

  let signal = fetchOptions.signal;
  let controller: AbortController | undefined;
  if (timeout && !signal) {
    controller = new AbortController();
    signal = controller.signal;
    setTimeout(() => controller!.abort(), timeout);
  }

  const res = await fetch(`${BASE_URL}${path}`, {
    headers,
    ...fetchOptions,
    signal,
  }).catch((err) => {
    if (err.name === 'AbortError') throw new Error('Request timed out');
    throw err;
  });

  if (!res.ok) {
    const error = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(error.error || 'Request failed');
  }

  return res.json();
}

export interface CloudStatus {
  connected: boolean
  defaultServerUrl: string
  serverUrl?: string
  email?: string
  deviceName?: string
  syncing?: boolean
  lastSyncAt?: string | null
  lastError?: string | null
  /** Local changes not on the server yet. */
  pending?: number
  synced?: number
  plan?: { plan: string; active: boolean; planExpiresAt: string | null; upgradeUrl: string | null } | null
  usage?: { records: number; bytes: number } | null
  devices?: { id: string; name: string; lastSeenAt: string; current: boolean }[]
  /** Projects other machines have that this one has no folder for. */
  missingProjects?: { id: string; name: string; folder: string; remote?: string }[]
}

export interface CloudCredentials {
  email: string
  password: string
  serverUrl?: string
  deviceName?: string
}

export type AiProvider = 'claude' | 'openai' | 'gemini'

export interface AiProviderStatus {
  provider: AiProvider
  label: string
  /** Command the provider's CLI is detected under (claude / codex / gemini). */
  cliCommand: string
  cliAvailable: boolean
  /** Claude only: a live OAuth token means calls run on the subscription. */
  oauthAvailable: boolean
  apiConfigured: boolean
  model: string | null
  maxTokens: number | null
  activeBackend: 'cli-oauth' | 'cli' | 'api' | null
}

export interface AiBackendStatus {
  preferredProvider: AiProvider
  activeProvider: AiProvider | null
  activeBackend: 'cli-oauth' | 'cli' | 'api' | null
  providers: AiProviderStatus[]
}

export const api = {
  // Shipyard Cloud
  getCloudStatus: () => request<CloudStatus>('/cloud/status'),
  cloudSignup: (body: CloudCredentials) => request<CloudStatus>('/cloud/signup', { method: 'POST', body: JSON.stringify(body), timeout: 120_000 }),
  cloudLogin: (body: CloudCredentials) => request<CloudStatus>('/cloud/login', { method: 'POST', body: JSON.stringify(body), timeout: 120_000 }),
  cloudLogout: () => request<CloudStatus>('/cloud/logout', { method: 'POST' }),
  cloudSyncNow: () => request<CloudStatus>('/cloud/sync', { method: 'POST', timeout: 300_000 }),

  // Projects
  getProjects: () => request<{ projects: any[] }>('/projects'),
  refreshProjects: () => request<{ projects: any[] }>('/projects/refresh', { method: 'POST' }),
  updateProject: (id: string, data: any) => request(`/projects/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),

  // Milestones
  getMilestones: (projectId: string) => request<{ milestones: any[] }>(`/projects/${projectId}/milestones`),
  createMilestone: (projectId: string, data: { name: string; description?: string }) =>
    request(`/projects/${projectId}/milestones`, { method: 'POST', body: JSON.stringify(data) }),
  updateMilestone: (projectId: string, milestoneId: string, data: { name?: string; description?: string; status?: string }) =>
    request(`/projects/${projectId}/milestones/${milestoneId}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteMilestone: (projectId: string, milestoneId: string) =>
    request(`/projects/${projectId}/milestones/${milestoneId}`, { method: 'DELETE' }),

  // Tasks
  getAllTasks: () => request<{ tasks: any[] }>('/tasks/all'),
  getTasks: (projectId: string, milestoneId?: string) =>
    request<{ tasks: any[] }>(`/projects/${projectId}/tasks${milestoneId ? `?milestone=${encodeURIComponent(milestoneId)}` : ''}`),
  getTaskForecast: (projectId: string, milestoneId?: string) =>
    request<any>(`/projects/${projectId}/tasks/forecast${milestoneId ? `?milestone=${encodeURIComponent(milestoneId)}` : ''}`),
  createTask: (projectId: string, data: any) => request(`/projects/${projectId}/tasks`, { method: 'POST', body: JSON.stringify(data) }),
  updateTask: (projectId: string, taskId: string, data: any) => request(`/projects/${projectId}/tasks/${taskId}`, { method: 'PUT', body: JSON.stringify(data) }),
  resolveTaskBlocker: (projectId: string, taskId: string, answer?: string) =>
    request(`/projects/${projectId}/tasks/${taskId}/blocker/resolve`, { method: 'POST', body: JSON.stringify({ answer }) }),
  addTaskNote: (projectId: string, taskId: string, note: string, status?: string) =>
    request(`/projects/${projectId}/tasks/${taskId}/note`, { method: 'POST', body: JSON.stringify({ note, status }) }),
  deleteTask: (projectId: string, taskId: string) => request(`/projects/${projectId}/tasks/${taskId}`, { method: 'DELETE' }),
  reorderTasks: (projectId: string, taskIds: string[]) => request(`/projects/${projectId}/tasks/reorder`, { method: 'POST', body: JSON.stringify({ taskIds }) }),
  importTasks: (projectId: string, tasks: any[]) => request<{ imported: number }>(`/projects/${projectId}/tasks/import`, { method: 'POST', body: JSON.stringify({ tasks }) }),
  importAllTasks: (tasks: any[]) => request<{ imported: number }>('/tasks/import', { method: 'POST', body: JSON.stringify({ tasks }) }),
  applyCsvChanges: (projectId: string, changes: { update: any[]; create: any[]; remove: string[] }) =>
    request<{ updated: number; created: number; removed: number }>(`/projects/${projectId}/tasks/csv-apply`, { method: 'POST', body: JSON.stringify(changes) }),
  replaceTasks: (projectId: string, tasks: any[], milestoneId?: string) =>
    request<{ tasks: any[] }>(`/projects/${projectId}/tasks/replace`, { method: 'POST', body: JSON.stringify({ tasks, milestoneId }) }),
  bulkUpdateTasks: (projectId: string, taskIds: string[], data: Record<string, any>) =>
    request<{ updated: number }>(`/projects/${projectId}/tasks/bulk-update`, { method: 'POST', body: JSON.stringify({ taskIds, data }) }),
  bulkDeleteTasks: (projectId: string, taskIds: string[]) =>
    request<{ deleted: number }>(`/projects/${projectId}/tasks/bulk-delete`, { method: 'POST', body: JSON.stringify({ taskIds }) }),

  // Sync (stateless proxy)
  syncProxy: (url: string, method: 'GET' | 'POST', payload?: unknown, action?: string) =>
    request<{ data: any; error?: string }>('/sync/proxy', { method: 'POST', body: JSON.stringify({ url, method, payload, action }) }),
  syncTest: (url: string) =>
    request<{ ok: boolean; error?: string; data?: any }>('/sync/test', { method: 'POST', body: JSON.stringify({ url }) }),

  // ── Stateful integrations (Trello, ClickUp) ─────────────────────────
  // Global provider credentials (shared across projects)
  listSyncProviders: () =>
    request<{ providers: SyncProviderStatus[] }>('/sync/providers'),
  saveSyncProvider: (providerId: 'trello' | 'clickup', settings: Record<string, any>) =>
    request<{ provider: SyncProviderStatus }>(
      `/sync/providers/${providerId}`,
      { method: 'POST', body: JSON.stringify({ settings }) },
    ),
  deleteSyncProvider: (providerId: 'trello' | 'clickup') =>
    request<{ deleted: boolean }>(`/sync/providers/${providerId}`, { method: 'DELETE' }),
  testSyncProvider: (providerId: 'trello' | 'clickup', overrides?: Record<string, any>) =>
    request<{ ok: boolean; message: string }>(
      `/sync/providers/${providerId}/test`,
      { method: 'POST', body: JSON.stringify({ overrides }) },
    ),
  clickupDiscover: (body: { token?: string; teamId?: string }) =>
    request<{ teams?: Array<{ id: string; name: string }>; spaces?: Array<{ id: string; name: string; private: boolean }> }>(
      '/sync/clickup/discover',
      { method: 'POST', body: JSON.stringify(body) },
    ),
  trelloAuthorizeUrl: (apiKey?: string) =>
    request<{ url: string }>(
      '/sync/trello/authorize-url',
      { method: 'POST', body: JSON.stringify({ apiKey }) },
    ),

  // Link-to-existing flow (for connecting a project on another computer
  // to a board/list that already exists)
  listTrelloBoards: () =>
    request<{ boards: Array<{ id: string; name: string; url: string; closed: boolean }> }>(
      '/sync/trello/boards',
    ),
  listClickupLists: (spaceId: string) =>
    request<{ lists: Array<{ id: string; name: string; url?: string }> }>(
      `/sync/clickup/lists?spaceId=${encodeURIComponent(spaceId)}`,
    ),
  linkTrelloBoard: (projectId: string, boardId: string, milestoneId?: string) =>
    request<SyncOperationResult & { matchedCount?: number; totalRemote?: number; milestoneId?: string }>(
      `/projects/${projectId}/sync/trello/link`,
      { method: 'POST', body: JSON.stringify({ boardId, milestoneId }) },
    ),
  linkClickupList: (projectId: string, spaceId: string, listId: string, milestoneId?: string) =>
    request<SyncOperationResult & { matchedCount?: number; totalRemote?: number; milestoneId?: string }>(
      `/projects/${projectId}/sync/clickup/link`,
      { method: 'POST', body: JSON.stringify({ spaceId, listId, milestoneId }) },
    ),

  // Per-(project, milestone) sync configs.
  // The list endpoints return one entry per (projectId, providerId, milestoneId);
  // mutating endpoints take milestoneId in the body/query and default to
  // 'default' (the General milestone) when omitted, which keeps callers that
  // don't yet know about milestones working.
  listIntegrations: (projectId?: string) =>
    request<{ integrations: SyncIntegration[] }>(
      projectId ? `/projects/${projectId}/sync` : '/sync/integrations',
    ),
  saveIntegration: (projectId: string, providerId: 'trello' | 'clickup', body: {
    milestoneId?: string;
    settings?: Record<string, any>;
    enabled?: boolean;
    autoSync?: boolean;
  }) =>
    request<{ integration: SyncIntegration }>(
      `/projects/${projectId}/sync/${providerId}`,
      { method: 'POST', body: JSON.stringify(body) },
    ),
  deleteIntegration: (projectId: string, providerId: 'trello' | 'clickup', milestoneId?: string) =>
    request<{ deleted: boolean }>(
      `/projects/${projectId}/sync/${providerId}${milestoneId ? `?milestoneId=${encodeURIComponent(milestoneId)}` : ''}`,
      { method: 'DELETE' },
    ),
  testIntegration: (projectId: string, providerId: 'trello' | 'clickup', milestoneId?: string, overrides?: Record<string, any>) =>
    request<{ ok: boolean; message: string }>(
      `/projects/${projectId}/sync/${providerId}/test`,
      { method: 'POST', body: JSON.stringify({ milestoneId, overrides }) },
    ),
  pushIntegration: (projectId: string, providerId: 'trello' | 'clickup', milestoneId?: string) =>
    request<SyncOperationResult>(
      `/projects/${projectId}/sync/${providerId}/push`,
      { method: 'POST', body: JSON.stringify({ milestoneId }) },
    ),
  pullIntegration: (projectId: string, providerId: 'trello' | 'clickup', milestoneId?: string) =>
    request<SyncOperationResult>(
      `/projects/${projectId}/sync/${providerId}/pull`,
      { method: 'POST', body: JSON.stringify({ milestoneId }) },
    ),
  mergeIntegration: (projectId: string, providerId: 'trello' | 'clickup', milestoneId?: string) =>
    request<SyncOperationResult>(
      `/projects/${projectId}/sync/${providerId}/merge`,
      // Runs in the background every 30s: it must give its connection back.
      { method: 'POST', body: JSON.stringify({ milestoneId }), timeout: 120_000 },
    ),

  // Git
  getGitPending: (projectId: string) => request<{ repos: GitPendingRepo[] }>(`/projects/${projectId}/git/pending`),
  getGitStatus: (projectId: string, subrepo?: string) => request<any>(`/projects/${projectId}/git/status${subrepo ? `?subrepo=${encodeURIComponent(subrepo)}` : ''}`),
  getGitDiff: (projectId: string, file?: string, staged = false, subrepo?: string) => request<{ diff: string }>(`/projects/${projectId}/git/diff?${file ? `file=${encodeURIComponent(file)}&` : ''}staged=${staged}${subrepo ? `&subrepo=${encodeURIComponent(subrepo)}` : ''}`),
  getGitFileAtRef: (projectId: string, file: string, ref = 'HEAD', subrepo?: string) => request<{ content: string }>(`/projects/${projectId}/git/show?file=${encodeURIComponent(file)}&ref=${encodeURIComponent(ref)}${subrepo ? `&subrepo=${encodeURIComponent(subrepo)}` : ''}`),
  stageFile: (projectId: string, file: string, subrepo?: string) => request(`/projects/${projectId}/git/stage`, { method: 'POST', body: JSON.stringify({ file, subrepo }) }),
  stageAll: (projectId: string, subrepo?: string) => request(`/projects/${projectId}/git/stage-all`, { method: 'POST', body: JSON.stringify({ subrepo }) }),
  unstageFile: (projectId: string, file: string, subrepo?: string) => request(`/projects/${projectId}/git/unstage`, { method: 'POST', body: JSON.stringify({ file, subrepo }) }),
  unstageAll: (projectId: string, subrepo?: string) => request(`/projects/${projectId}/git/unstage-all`, { method: 'POST', body: JSON.stringify({ subrepo }) }),
  gitCommit: (projectId: string, message: string, subrepo?: string) => request(`/projects/${projectId}/git/commit`, { method: 'POST', body: JSON.stringify({ message, subrepo }) }),
  gitPush: (projectId: string, subrepo?: string) => request(`/projects/${projectId}/git/push`, { method: 'POST', body: JSON.stringify({ subrepo }) }),
  gitPull: (projectId: string, subrepo?: string) => request(`/projects/${projectId}/git/pull`, { method: 'POST', body: JSON.stringify({ subrepo }) }),
  getGitLog: (projectId: string, subrepo?: string) => request<any>(`/projects/${projectId}/git/log${subrepo ? `?subrepo=${encodeURIComponent(subrepo)}` : ''}`),
  getGitBranches: (projectId: string, subrepo?: string) => request<any>(`/projects/${projectId}/git/branches${subrepo ? `?subrepo=${encodeURIComponent(subrepo)}` : ''}`),
  checkoutBranch: (projectId: string, branch: string, subrepo?: string) =>
    request<{ success: boolean; branch: string }>(`/projects/${projectId}/git/checkout`, { method: 'POST', body: JSON.stringify({ branch, subrepo }) }),
  getGitMainCommit: (projectId: string, subrepo?: string) => request<{ commit: { hash: string; message: string; date: string; author_name: string; isMerged: boolean } | null }>(`/projects/${projectId}/git/main-commit${subrepo ? `?subrepo=${encodeURIComponent(subrepo)}` : ''}`),
  getCommitDiff: (projectId: string, hash: string, subrepo?: string) =>
    request<{ files: { file: string; status: string; additions: number; deletions: number }[]; diff: string }>(
      `/projects/${projectId}/git/commit-diff?hash=${encodeURIComponent(hash)}${subrepo ? `&subrepo=${encodeURIComponent(subrepo)}` : ''}`
    ),
  getTaskGitReview: (projectId: string, since: string, until?: string, subrepo?: string) =>
    request<TaskGitReview>(
      `/projects/${projectId}/git/task-review?since=${encodeURIComponent(since)}${until ? `&until=${encodeURIComponent(until)}` : ''}${subrepo ? `&subrepo=${encodeURIComponent(subrepo)}` : ''}`
    ),
  discardFile: (projectId: string, file: string, type: 'staged' | 'unstaged' | 'untracked', subrepo?: string) =>
    request(`/projects/${projectId}/git/discard`, { method: 'POST', body: JSON.stringify({ file, type, subrepo }) }),
  discardAll: (projectId: string, section: 'staged' | 'unstaged', subrepo?: string) =>
    request(`/projects/${projectId}/git/discard-all`, { method: 'POST', body: JSON.stringify({ section, subrepo }) }),
  undoCommit: (projectId: string, subrepo?: string) =>
    request(`/projects/${projectId}/git/undo-commit`, { method: 'POST', body: JSON.stringify({ subrepo }) }),
  generateCommitMessage: (projectId: string, subrepo?: string) =>
    request<{ message: string; source: 'cli' | 'api' }>(`/projects/${projectId}/git/generate-commit-message`, { method: 'POST', body: JSON.stringify({ subrepo }), timeout: 70_000 }),

  // Terminals (native launchers)
  launchTerminal: (projectId: string, type: string) => request('/terminals/launch', { method: 'POST', body: JSON.stringify({ projectId, type }) }),
  openFolder: (projectId: string) => request('/terminals/folder', { method: 'POST', body: JSON.stringify({ projectId }) }),

  // Integrated terminal
  getTerminalStatus: () => request<{ available: boolean }>('/terminal/status'),
  getTerminalSessions: (projectId?: string) =>
    request<{ sessions: TerminalSessionInfo[] }>(
      `/terminal/sessions${projectId ? `?projectId=${projectId}` : ''}`
    ),
  reportPortalRun: (actionId: string, body: { state?: 'started' | 'deferred'; error?: string }) =>
    request<{ ok: boolean }>(`/inbox/portal-run/${encodeURIComponent(actionId)}/result`, { method: 'POST', body: JSON.stringify(body) }),
  createTerminalSession: (projectId: string, type = 'shell', cols = 80, rows = 24, taskId?: string, prompt?: string, agent?: string, resume?: { id: string; title?: string }, label?: string, portalActionId?: string) =>
    request<TerminalSessionInfo>(
      '/terminal/sessions',
      { method: 'POST', body: JSON.stringify({ projectId, type, cols, rows, ...(taskId ? { taskId } : {}), ...(prompt ? { prompt } : {}), ...(agent ? { agent } : {}), ...(resume ? { resume: resume.id, resumeTitle: resume.title } : {}), ...(label ? { label } : {}), ...(portalActionId ? { portalActionId } : {}) }) }
    ),
  getClaudeConversations: (projectId?: string, limit?: number) =>
    request<{ conversations: ClaudeConversation[] }>(
      '/terminal/conversations' + (projectId ? `?projectId=${encodeURIComponent(projectId)}${limit ? `&limit=${limit}` : ''}` : '')
    ),
  killTerminalSession: (sessionId: string) =>
    request('/terminal/sessions/' + sessionId, { method: 'DELETE' }),
  renameTerminalSession: (sessionId: string, title: string | null) =>
    request<{ success: boolean; customTitle: string | null }>('/terminal/sessions/' + sessionId, {
      method: 'PATCH',
      body: JSON.stringify({ title }),
    }),
  getAiTerminalSessions: () =>
    request<{ sessions: { id: string; projectId: string; type: string; taskId: string; createdAt: string }[] }>(
      '/terminal/ai-sessions'
    ),
  getTerminalPreviews: () =>
    request<{ previews: Record<string, { at: number; lines: string[] }> }>('/terminal/previews'),
  writeToTerminalSession: (sessionId: string, data: string) =>
    request<{ success: boolean }>(`/terminal/sessions/${sessionId}/write`, { method: 'POST', body: JSON.stringify({ data }) }),
  uploadTerminalClipboardImage: (sessionId: string, mimeType: string, data: string) =>
    request<{ path: string; expiresInMs: number }>(`/terminal/sessions/${sessionId}/clipboard-image`, {
      method: 'POST',
      body: JSON.stringify({ mimeType, data }),
      timeout: 20_000,
    }),
  /** A path the terminal printed: `editor` means open it here, `system` means the OS already did. */
  openTerminalPath: (sessionId: string, path: string, system = false) =>
    request<{ opened: 'editor' | 'system' | 'revealed'; projectId?: string; path: string }>(`/terminal/sessions/${sessionId}/open-path`, {
      method: 'POST',
      body: JSON.stringify({ path, system }),
    }),
  getAiResolvePrompt: (projectId: string, taskId: string, feedback?: string, omitClientComments?: boolean, publish?: boolean) =>
    request<{ prompt: string }>(`/projects/${projectId}/tasks/${taskId}/ai-resolve`, {
      method: 'POST',
      ...(feedback?.trim() || omitClientComments || publish !== undefined ? { body: JSON.stringify({ ...(feedback?.trim() ? { feedback } : {}), ...(omitClientComments ? { omitClientComments: true } : {}), ...(publish !== undefined ? { publish } : {}) }) } : {}),
    }),
  getAiManagePrompt: (projectId: string, rawText: string) =>
    request<{ prompt: string }>(`/projects/${projectId}/ai-manage-prompt`, { method: 'POST', body: JSON.stringify({ rawText }) }),

  // Project management
  scanDirectory: (directory: string) => request<{ projects: { path: string; name: string; techStack: string[]; isGitRepo: boolean }[] }>('/projects/scan', { method: 'POST', body: JSON.stringify({ directory }) }),
  addProjects: (paths: string[]) => request<{ projects: any[] }>('/projects/add', { method: 'POST', body: JSON.stringify({ paths }) }),
  removeProject: (path: string) => request<{ projects: any[] }>('/projects/remove', { method: 'POST', body: JSON.stringify({ path }) }),

  // Deploys (Railway)
  getDeployProviders: () =>
    request<{ providers: { railway: { connected: boolean } } }>('/deploy/providers'),
  connectRailway: (token: string) =>
    request<{
      connected: boolean
      account: { name?: string; email?: string }
      linked: AutoLinkResult['linked']
      report: MatchReport | null
    }>('/deploy/providers/railway', {
      method: 'POST',
      body: JSON.stringify({ token }),
      timeout: 40_000,
    }),
  getDeployMatches: () => request<MatchReport>('/deploy/railway/matches', { timeout: 30_000 }),
  autoLinkDeploys: (body?: { only?: string[]; relink?: boolean }) =>
    request<AutoLinkResult>('/deploy/railway/autolink', {
      method: 'POST',
      body: JSON.stringify(body || {}),
      timeout: 40_000,
    }),
  disconnectRailway: () => request<{ connected: boolean }>('/deploy/providers/railway', { method: 'DELETE' }),
  getRailwayProjects: () =>
    request<{ projects: RailwayProjectSummary[] }>('/deploy/railway/projects', { timeout: 20_000 }),
  getAllDeployStatus: () =>
    request<{ statuses: Record<string, DeployStatus[]> }>('/deploy/status', { timeout: 20_000 }),
  getDeployStatus: (projectId: string, subrepo?: string) =>
    request<{ statuses: DeployStatus[] }>(
      `/projects/${projectId}/deploy${subrepo !== undefined ? `?subrepo=${encodeURIComponent(subrepo)}` : ''}`,
      { timeout: 20_000 }
    ),
  linkDeploy: (projectId: string, body: DeployLinkInput) =>
    request<{ status: DeployStatus }>(`/projects/${projectId}/deploy`, {
      method: 'PUT',
      body: JSON.stringify(body),
      timeout: 20_000,
    }),
  /** `link` drops one deploy; `subrepo` every deploy of a checkout; neither, all. */
  unlinkDeploy: (projectId: string, target?: { link?: string; subrepo?: string }) => {
    const query = target?.link
      ? `?link=${encodeURIComponent(target.link)}`
      : target?.subrepo !== undefined
        ? `?subrepo=${encodeURIComponent(target.subrepo)}`
        : ''
    return request(`/projects/${projectId}/deploy${query}`, { method: 'DELETE' })
  },

  // Queue
  getQueueMarks: () => request<{ marks: Record<string, QueueMark> }>('/queue/marks'),
  setQueueMarks: (changes: { key: string; snoozedUntil?: string | null; askedAt?: string | null }[]) =>
    request<{ marks: Record<string, QueueMark> }>('/queue/marks', { method: 'POST', body: JSON.stringify({ changes }) }),
  getQueuePrep: () => request<PrepState>('/queue/prep'),
  configureQueuePrep: (body: { auto?: boolean; dailyCap?: number }) => request<PrepState>('/queue/prep', { method: 'PATCH', body: JSON.stringify(body) }),
  prepareDemand: (demand: InboxReviewDemand) => request<{ ok: boolean }>('/queue/prep', { method: 'POST', body: JSON.stringify({ demand }) }),
  getInboxQueue: () => request<InboxQueue>('/inbox/queue'),
  sendToClient: (body: { key: string; jid: string; text: string; noticeId?: string; demandIds?: string[] }) =>
    request<{ ok: boolean; sentAt: string; duplicate?: boolean }>('/inbox/send', { method: 'POST', body: JSON.stringify(body) }),
  updateInboxNotice: (id: string, body: { text?: string; state?: 'sent' | 'dismissed' | 'pending' }) =>
    request<{ ok: boolean }>(`/inbox/queue/notices/${encodeURIComponent(id)}`, { method: 'POST', body: JSON.stringify(body) }),
  askInPortal: (body: { key: string; projectId: string; jid?: string; demandId?: string; taskId?: string; title: string; questions: string[] }) =>
    request<{ ask: PortalAsk }>('/inbox/queue/asks', { method: 'POST', body: JSON.stringify(body) }),
  cancelPortalAsk: (id: string) => request<{ ok: boolean }>(`/inbox/queue/asks/${encodeURIComponent(id)}`, { method: 'POST', body: JSON.stringify({ state: 'cancelled' }) }),
  deliverInPortal: (body: { key: string; projectId: string; taskId: string; taskNumber?: number; title: string; summary: string }) =>
    request<{ delivery: PortalDelivery }>('/inbox/queue/deliveries', { method: 'POST', body: JSON.stringify(body) }),
  getGitDelivery: (projectId: string, o: { since?: string; until?: string; hashes: string[] }) =>
    request<{ repos: number; commits: DeliveryCommit[] }>(`/projects/${projectId}/git/delivery?${new URLSearchParams({ ...(o.since ? { since: o.since } : {}), ...(o.until ? { until: o.until } : {}), hashes: o.hashes.join(',') })}`),

  // WhatsApp inbox
  getInboxStatus: () => request<InboxStatus>('/inbox'),
  getInboxReview: () => request<InboxReview>('/inbox/review'),
  getInboxReviewCount: () => request<{ count: number }>('/inbox/review?summary=1'),
  updateInboxDemand: (id: string, body: Partial<{ title: string; description: string; priority: string; effort: number | null; projectId: string | null; kind: 'code' | 'admin'; targetTaskId: string | null; doubts: InboxReviewDemand['doubts'] }>) =>
    request<{ ok: boolean }>(`/inbox/review/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) }),
  approveInboxDemand: (id: string) => request<{ ok: boolean }>(`/inbox/review/${encodeURIComponent(id)}/approve`, { method: 'POST', body: '{}' }),
  discardInboxDemand: (id: string) => request<{ ok: boolean }>(`/inbox/review/${encodeURIComponent(id)}/discard`, { method: 'POST', body: '{}' }),
  getInboxDeliveries: (since?: string) => request<{ deliveries: InboxDelivery[] }>(`/inbox/deliveries${since ? `?since=${encodeURIComponent(since)}` : ''}`),
  configureInbox: (url: string, token: string) =>
    request<InboxStatus & { created: number }>('/inbox', {
      method: 'PUT',
      body: JSON.stringify({ url, token }),
      timeout: 40_000,
    }),
  disconnectInbox: () => request<InboxStatus>('/inbox', { method: 'DELETE' }),
  syncInbox: () => request<InboxStatus & { created: number }>('/inbox/sync', { method: 'POST', timeout: 40_000 }),

  // Settings
  getSettings: () => request<AppSettings>('/settings'),
  updateSettings: (body: { terminalAiTitles?: boolean; claudeRemoteControl?: boolean }) =>
    request<AppSettings>('/settings', { method: 'PATCH', body: JSON.stringify(body) }),

  // Coding agents (which CLI runs a task)
  getAgents: () => request<{ agents: Agent[]; defaultAgent: string }>('/agents'),
  saveAgents: (body: { agents?: Agent[]; defaultAgent?: string }) =>
    request<{ agents: Agent[]; defaultAgent: string }>('/agents', { method: 'PUT', body: JSON.stringify(body) }),

  // Worktree per task (isolated checkout so agents can run in parallel)
  getWorktrees: () => request<WorktreeSettings>('/worktrees'),
  saveWorktreeConfig: (body: { enabled?: boolean; basePath?: string | null }) =>
    request<Omit<WorktreeSettings, 'worktrees'>>('/worktrees', { method: 'PUT', body: JSON.stringify(body) }),
  cleanWorktrees: (all?: boolean) =>
    request<{ removed: number; orphans: number; errors: number; kept: number }>('/worktrees/clean', {
      method: 'POST',
      body: JSON.stringify({ all: !!all }),
    }),

  // Browse filesystem
  browse: (path: string) => request<{ directories: { name: string; path: string }[] }>('/browse', { method: 'POST', body: JSON.stringify({ path }) }),

  // Claude AI
  // AI providers — Claude, OpenAI (codex) and Gemini share one backend chain
  getAiStatus: () => request<AiBackendStatus>('/ai/status'),
  setPreferredAiProvider: (provider: AiProvider) =>
    request<{ ok: boolean }>('/ai/preferred', { method: 'POST', body: JSON.stringify({ provider }) }),
  saveAiConfig: (provider: AiProvider, data: { apiKey: string; model?: string; maxTokens?: number }) =>
    request<{ ok: boolean }>(`/ai/config/${provider}`, { method: 'POST', body: JSON.stringify(data) }),
  deleteAiConfig: (provider: AiProvider) =>
    request<{ ok: boolean }>(`/ai/config/${provider}`, { method: 'DELETE' }),
  testAiKey: (provider: AiProvider, apiKey: string) =>
    request<{ ok: boolean; error?: string }>(`/ai/config/${provider}/test`, {
      method: 'POST',
      body: JSON.stringify({ apiKey }),
      timeout: 30_000,
    }),

  getClaudeStatus: () => request<{ configured: boolean; cliAvailable: boolean; oauthAvailable: boolean; activeBackend: 'cli-oauth' | 'cli' | 'api' | null; activeProvider: AiProvider | null; preferredProvider: AiProvider; model: string | null; maxTokens: number | null }>('/claude/status'),
  getClaudeUsage: () => request<ClaudeUsage>('/claude/usage'),
  saveClaudeConfig: (data: { apiKey: string; model?: string; maxTokens?: number }) =>
    request<{ ok: boolean }>('/claude/config', { method: 'POST', body: JSON.stringify(data) }),
  deleteClaudeConfig: () => request<{ ok: boolean }>('/claude/config', { method: 'DELETE' }),
  testClaudeKey: (apiKey: string) =>
    request<{ ok: boolean; error?: string }>('/claude/config/test', { method: 'POST', body: JSON.stringify({ apiKey }) }),
  analyzeTask: (projectId: string, title: string, taskId?: string) =>
    request<{ title: string; description: string; prompt: string; effort?: 1 | 2 | 3 | 5 | 8; effortConfidence?: 'low' | 'medium' | 'high' }>('/claude/analyze-task', { method: 'POST', body: JSON.stringify({ projectId, title, taskId }), timeout: 60_000 }),
  classifyTaskEffort: (projectId: string, taskIds?: string[]) =>
    request<{ suggestions: Array<{ taskId: string; title: string; effort: 1 | 2 | 3 | 5 | 8; confidence: 'low' | 'medium' | 'high'; rationale: string }> }>(
      '/claude/classify-task-effort', { method: 'POST', body: JSON.stringify({ projectId, taskIds }), timeout: 180_000 }
    ),
  applyTaskEffort: (projectId: string, assignments: Array<{ taskId: string; effort: 1 | 2 | 3 | 5 | 8; confidence?: 'low' | 'medium' | 'high' }>) =>
    request<{ updated: number }>(`/projects/${projectId}/tasks/effort/apply`, { method: 'POST', body: JSON.stringify({ assignments }) }),  bulkOrganizeTasks: (projectId: string, rawText: string) =>
    request<{ tasks: Array<{ title: string; description: string; prompt: string; priority: string; effort?: 1 | 2 | 3 | 5 | 8; status: string }> }>(
      '/claude/bulk-organize', { method: 'POST', body: JSON.stringify({ projectId, rawText }) }
    ),
  manageTasks: (projectId: string, rawText: string, existingTasks: Array<{ id: string; title: string; description: string; status: string; priority: string }>) =>
    request<{ actions: Array<{ type: string; task?: any; taskId?: string; changes?: any; reason?: string; title?: string; existingTaskId?: string }>; summary: string }>(
      '/claude/manage-tasks', { method: 'POST', body: JSON.stringify({ projectId, rawText, existingTasks }) }
    ),
  // MCP Server
  getMcpStatus: () => request<{
    enabled: boolean;
    requireAuth: boolean;
    clients: Array<{ clientId: string; clientName: string; createdAt: string }>;
  }>('/mcp/status'),
  saveMcpConfig: (data: { enabled: boolean; requireAuth?: boolean }) =>
    request<{ ok: boolean; enabled: boolean; requireAuth: boolean }>('/mcp/config', { method: 'POST', body: JSON.stringify(data) }),
  revokeMcpClient: (clientId: string) =>
    request<{ ok: boolean }>(`/mcp/clients/${clientId}`, { method: 'DELETE' }),

  // Logs
  getLogs: (filters?: { level?: string; category?: string; projectId?: string; limit?: number }) => {
    const params = new URLSearchParams()
    if (filters?.level) params.set('level', filters.level)
    if (filters?.category) params.set('category', filters.category)
    if (filters?.projectId) params.set('projectId', filters.projectId)
    if (filters?.limit) params.set('limit', String(filters.limit))
    const qs = params.toString()
    return request<{ logs: any[] }>(`/logs${qs ? `?${qs}` : ''}`)
  },
  getLogStats: () => request<{ total: number; errors: number; warnings: number; byCategory: Record<string, number> }>('/logs/stats'),
  clearLogs: () => request<{ ok: boolean }>('/logs', { method: 'DELETE' }),

  // Search
  // `prefer` is the open project: it and the rest of its client rank first.
  // `projectId` restricts the search to that one project.
  searchFiles: (query: string, opts: { projectId?: string; prefer?: string; signal?: AbortSignal } = {}) =>
    request<{ results: Array<{ name: string; path: string; projectId: string; projectName: string; type: 'file' | 'dir'; extension?: string }> }>(
      `/search/files?${searchParams({ q: query, projectId: opts.projectId, prefer: opts.prefer })}`,
      { signal: opts.signal },
    ),
  searchContent: (query: string, opts: ContentSearchOptions & { projectId?: string; prefer?: string; signal?: AbortSignal } = {}) =>
    request<ContentSearchResponse>(
      `/search/content?${searchParams({
        q: query,
        projectId: opts.projectId,
        prefer: opts.prefer,
        caseSensitive: opts.caseSensitive ? 'true' : undefined,
        wholeWord: opts.wholeWord ? 'true' : undefined,
        regex: opts.regex ? 'true' : undefined,
        includeIgnored: opts.includeIgnored ? 'true' : undefined,
      })}`,
      { signal: opts.signal },
    ),

  // Files
  getFileTree: (projectId: string, relPath: string) =>
    request<{ entries: Array<{ name: string; path: string; type: 'file' | 'dir'; size?: number; extension?: string; mimeHint?: string }> }>(
      `/projects/${projectId}/files/tree?path=${encodeURIComponent(relPath)}`
    ),
  getFileContent: (projectId: string, relPath: string) =>
    request<{ content: string; encoding: string; mimeHint: string; size: number }>(
      `/projects/${projectId}/files/content?path=${encodeURIComponent(relPath)}`,
      { headers: { 'Accept': 'application/json' } }
    ),
  deleteFile: (projectId: string, relPath: string) =>
    request<{ success: boolean }>(
      `/projects/${projectId}/files?path=${encodeURIComponent(relPath)}`,
      { method: 'DELETE' }
    ),
  openFileFolder: (projectId: string, relPath: string) =>
    request<{ success: boolean }>(
      `/projects/${projectId}/files/open-folder`,
      { method: 'POST', body: JSON.stringify({ path: relPath }) }
    ),
  saveFileContent: (projectId: string, relPath: string, content: string) =>
    request<{ success: boolean; size: number }>(
      `/projects/${projectId}/files/content`,
      { method: 'PUT', body: JSON.stringify({ path: relPath, content }) }
    ),
  renameFile: (projectId: string, relPath: string, newName: string) =>
    request<{ success: boolean; newPath: string }>(
      `/projects/${projectId}/files/rename`,
      { method: 'POST', body: JSON.stringify({ path: relPath, newName }) }
    ),
  createFile: (projectId: string, parentPath: string, name: string, type: 'file' | 'dir') =>
    request<{ success: boolean; path: string }>(
      `/projects/${projectId}/files/create`,
      { method: 'POST', body: JSON.stringify({ parentPath, name, type }) }
    ),
  copyFile: (projectId: string, sourcePath: string, destParentPath?: string, newName?: string) =>
    request<{ success: boolean; path: string }>(
      `/projects/${projectId}/files/copy`,
      { method: 'POST', body: JSON.stringify({ sourcePath, destParentPath, newName }) }
    ),

  // Reports
  getReportData: (projectId: string, opts: { milestoneId?: string; from?: string; to?: string; includeCommits?: boolean; status?: string[] }) => {
    const params = new URLSearchParams();
    if (opts.milestoneId) params.set('milestone', opts.milestoneId);
    if (opts.from) params.set('from', opts.from);
    if (opts.to) params.set('to', opts.to);
    if (opts.includeCommits) params.set('includeCommits', '1');
    if (opts.status?.length) params.set('status', opts.status.join(','));
    const qs = params.toString();
    return request<any>(`/projects/${projectId}/reports/data${qs ? `?${qs}` : ''}`);
  },
};
