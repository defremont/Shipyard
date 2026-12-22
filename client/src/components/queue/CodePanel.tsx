import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, ChevronRight, X } from 'lucide-react'
import { api, type DeliveryCommit } from '@/lib/api'
import { citedHashes } from '@/lib/queue'
import { cn } from '@/lib/utils'
import { parseDiffByFile } from '@/components/git/DiffView'
import { useCommitDiff } from '@/hooks/useGit'
import { useDraft } from '@/lib/drafts'
import { getTaskOutcome } from '@/lib/taskOutcome'
import type { Task } from '@/hooks/useTasks'

export interface CodeComment { file: string; line: number; text: string }

export function useTaskDelivery(task: Task | undefined) {
  const outcome = task ? getTaskOutcome(task) : undefined
  const hashes = citedHashes(`${outcome?.resolution || ''} ${outcome?.rootCause || ''}`)
  const since = task?.inProgressAt
  const until = task?.doneAt ? new Date(Date.parse(task.doneAt) + 15 * 60_000).toISOString() : undefined
  return useQuery({
    queryKey: ['git-delivery', task?.projectId, task?.id, since, until, hashes.join()],
    queryFn: () => api.getGitDelivery(task!.projectId, { since, until, hashes }),
    enabled: !!task,
    refetchInterval: 30_000,
  })
}

/** What the task changed, commit by commit. Clicking a line writes a comment that goes back to the agent. */
export function CodePanel({ task, itemId }: { task: Task; itemId: string }) {
  const { data, error } = useTaskDelivery(task)
  if (error) return <p className="p-4 text-xs text-destructive">{(error as Error).message}</p>
  if (!data) return <p className="p-4 text-xs text-muted-foreground">Reading git…</p>
  if (!data.commits.length) {
    return <p className="p-4 text-xs leading-relaxed text-muted-foreground">No commit found for this task{data.repos > 1 ? ` in the ${data.repos} repositories` : ''}. The work may be uncommitted, or outside git.</p>
  }
  return (
    <div className="space-y-5 p-4">
      {!data.commits[0].cited && <p className="text-xs text-muted-foreground">The outcome names no commit; these were made while the task was in progress and may belong to another one.</p>}
      {data.commits.map((c, i) => <Commit key={`${c.repo}:${c.hash}`} commit={c} projectId={task.projectId} itemId={itemId} open={i === 0} />)}
    </div>
  )
}

function Commit({ commit, projectId, itemId, open: startOpen }: { commit: DeliveryCommit; projectId: string; itemId: string; open: boolean }) {
  const [open, setOpen] = useState(startOpen)
  const { data } = useCommitDiff(projectId, open ? commit.hash : undefined, commit.repo || undefined)
  const files = useMemo(() => parseDiffByFile(data?.diff || ''), [data])
  return (
    <section>
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-start gap-1.5 text-left">
        {open ? <ChevronDown className="mt-0.5 h-3.5 w-3.5 shrink-0 text-subtle-foreground" /> : <ChevronRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-subtle-foreground" />}
        <span className="min-w-0">
          <span className="block text-[13px] leading-snug">{commit.message}</span>
          <span className="block text-[11px] text-subtle-foreground">
            {commit.repo ? `${commit.repo} · ` : ''}<span className="font-mono">{commit.hash.slice(0, 7)}</span> · {commit.files.length} file{commit.files.length === 1 ? '' : 's'} · +{commit.additions} −{commit.deletions}
            {commit.pushed === false && <span className="text-warning"> · not pushed</span>}
          </span>
        </span>
      </button>
      {open && (
        <div className="mt-2 space-y-2">
          {!data && <p className="text-xs text-muted-foreground">Reading the diff…</p>}
          {[...files].map(([file, diff], i) => <FileDiff key={file} file={commit.repo ? `${commit.repo}/${file}` : file} diff={diff} itemId={itemId} open={i < 3 && diff.length < 20_000} />)}
        </div>
      )}
    </section>
  )
}

const MAX_LINES = 1500

function FileDiff({ file, diff, itemId, open: startOpen }: { file: string; diff: string; itemId: string; open: boolean }) {
  const [open, setOpen] = useState(startOpen)
  const [writing, setWriting] = useState<number | null>(null)
  const [text, setText] = useState('')
  const [comments, setComments] = useDraft<CodeComment[]>(`${itemId}:comments`, [])
  const lines = useMemo(() => {
    const out: { text: string; n: number; type: '+' | '-' | ' ' | '@' }[] = []
    let n = 0
    let inHunk = false
    for (const raw of diff.split('\n')) {
      const hunk = raw.match(/^@@ -\S+ \+(\d+)/)
      if (hunk) { n = Number(hunk[1]); inHunk = true; out.push({ text: raw, n, type: '@' }); continue }
      if (!inHunk || raw.startsWith('\\')) continue
      const type = raw[0] === '+' ? '+' : raw[0] === '-' ? '-' : ' '
      out.push({ text: raw, n, type })
      if (type !== '-') n++
    }
    return out
  }, [diff])

  const save = (line: number) => {
    if (text.trim()) setComments([...comments, { file, line, text: text.trim() }])
    setWriting(null)
    setText('')
  }

  return (
    <div className="overflow-hidden rounded-md border">
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-center gap-1.5 bg-card px-2.5 py-1.5 text-left font-mono text-[11px] text-muted-foreground hover:text-foreground">
        {open ? <ChevronDown className="h-3 w-3 shrink-0" /> : <ChevronRight className="h-3 w-3 shrink-0" />}
        <span className="min-w-0 [overflow-wrap:anywhere]">{file}</span>
      </button>
      {open && (
        <div className="overflow-x-auto border-t bg-terminal py-1 font-mono text-[11.5px] leading-[1.6]">
          {lines.length === 0 && <p className="px-3 text-muted-foreground">Binary or renamed, nothing to show.</p>}
          {lines.slice(0, MAX_LINES).map((l, i) => (
            <div key={i}>
              {l.type === '@' ? <div className="whitespace-pre px-3 text-subtle-foreground">{l.text}</div> : (
                <button type="button" title="Comment on this line" onClick={() => { setWriting(i); setText('') }}
                  className={cn('block w-full min-w-max whitespace-pre px-3 text-left text-muted-foreground hover:bg-accent', l.type === '+' && 'bg-foreground/[0.07] text-foreground', l.type === '-' && 'bg-destructive/10 text-subtle-foreground')}>
                  {l.text || ' '}
                </button>
              )}
              {comments.filter(c => c.file === file && c.line === l.n && l.type !== '-' && l.type !== '@').map((c, k) => (
                <div key={k} className="mx-3 my-1 flex max-w-[520px] items-start justify-between gap-2 rounded border border-warning/50 px-2.5 py-1.5 font-sans text-xs">
                  <span>{c.text}</span>
                  <button type="button" aria-label="Remove the comment" onClick={() => setComments(comments.filter(x => x !== c))}><X className="h-3 w-3 text-subtle-foreground hover:text-foreground" /></button>
                </div>
              ))}
              {writing === i && (
                <form className="mx-3 my-1 max-w-[520px] font-sans" onSubmit={e => { e.preventDefault(); save(l.n) }}>
                  <input autoFocus value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setWriting(null) } }}
                    placeholder="What should change here? Enter saves" aria-label="Comment"
                    className="h-8 w-full rounded border bg-background px-2 text-xs outline-none focus:ring-1 focus:ring-ring" />
                </form>
              )}
            </div>
          ))}
          {lines.length > MAX_LINES && <p className="px-3 py-1 text-muted-foreground">{lines.length - MAX_LINES} more lines; open the file in the project.</p>}
        </div>
      )}
    </div>
  )
}
