import { useState, useEffect } from 'react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { Button } from '@/components/ui/button'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Pencil, Copy, Inbox, Loader, CheckCircle2, Trash2, Check, Wand2, Loader2, GitCommit, GitBranch, History } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useUpdateTask, useDeleteTask, type Task } from '@/hooks/useTasks'
import { buildTaskPrompt } from '@/lib/promptBuilder'
import { useClaudeStatus, useAnalyzeTask } from '@/hooks/useClaude'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { TaskAttachments } from '@/components/tasks/TaskAttachments'
import { TaskComments } from '@/components/tasks/TaskComments'
import { AgentSelect } from '@/components/tasks/AgentSelect'
import { TaskReviewPanel } from '@/components/tasks/TaskReviewPanel'
import { TaskOutcomeCard } from '@/components/tasks/TaskOutcomeCard'
import { TaskBlockerCard } from '@/components/tasks/TaskBlockerCard'
import { TaskHistory } from '@/components/tasks/TaskHistory'
import { formatDistanceToNow } from 'date-fns'
import { toast } from 'sonner'
import { playAiCompleteSound } from '@/lib/sounds'
import { priorityVisual, statusVisual } from '@/lib/taskVisuals'

interface TaskViewerProps {
  task: Task | null
  projectName?: string
  projectPath?: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onEdit: (task: Task) => void
}

function formatDate(date?: string) {
  if (!date) return null
  try { return formatDistanceToNow(new Date(date), { addSuffix: true }) }
  catch { return null }
}

export function TaskViewer({ task: taskProp, projectName, projectPath, open, onOpenChange, onEdit }: TaskViewerProps) {
  const { data: settings } = useQuery({ queryKey: ['settings'], queryFn: api.getSettings, staleTime: Infinity })
  const updateTask = useUpdateTask()
  const deleteTask = useDeleteTask()
  const { data: claudeStatus } = useClaudeStatus()
  const analyzeTask = useAnalyzeTask()
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [tab, setTab] = useState<'details' | 'history' | 'review'>('details')
  // Set when the task was opened with a client follow-up not seen yet.
  const [unseenSince, setUnseenSince] = useState<number | undefined>()
  const canAiImprove = !!(claudeStatus?.configured || claudeStatus?.cliAvailable)

  // The caller passes a snapshot captured when the dialog opened, so a comment
  // or screenshot the client adds on Trello meanwhile would never appear. Task
  // queries are keyed per milestone, so scan the project's cached lists and
  // keep whichever copy is newest — an inactive cache entry can be older than
  // the prop we were handed.
  const queryClient = useQueryClient()
  let task = taskProp
  if (taskProp) {
    for (const [key, tasks] of queryClient.getQueriesData<Task[]>({ queryKey: ['tasks', taskProp.projectId] })) {
      // Guard against a project literally named "all" colliding with the
      // cross-project list, which carries counts instead of the bodies.
      if (key.length !== 3) continue
      const found = tasks?.find(t => t.id === taskProp.id)
      if (found && new Date(found.updatedAt).getTime() > new Date(task!.updatedAt).getTime()) {
        task = found
      }
    }
  }

  // Opened from the global Tasks page, the task comes from the cross-project
  // list, which ships counts instead of comment bodies. Fetch the project's
  // tasks so the dialog can actually show what the badges promise.
  const needsBodies = !!taskProp && !!open
    && ((taskProp.commentCount ?? 0) > 0 || (taskProp.attachmentCount ?? 0) > 0)
    && !task?.comments && !task?.attachments
  const { data: projectTasks } = useQuery({
    queryKey: ['tasks', taskProp?.projectId ?? '', 'all'],
    queryFn: () => api.getTasks(taskProp!.projectId).then(r => r.tasks as Task[]),
    enabled: needsBodies,
  })
  if (needsBodies && projectTasks) {
    task = projectTasks.find(t => t.id === taskProp!.id) ?? task
  }

  // A task opened because a client follow-up arrived starts on its history:
  // the question is "what changed?", not "what is this task?". Read before
  // the effect below clears the mark.
  useEffect(() => {
    if (!open) return
    const unseen = !!task?.needsReview && !!task?.followUpAt
    setTab(unseen ? 'history' : 'details')
    setUnseenSince(unseen ? Date.parse(task!.followUpAt!) - 60_000 : undefined)
  }, [open, taskProp?.id])

  // Clear "needs review" indicator when the user opens/views the task
  useEffect(() => {
    if (open && task?.needsReview) {
      updateTask.mutate({ projectId: task.projectId, taskId: task.id, needsReview: false })
    }
  }, [open, task?.id, task?.needsReview])

  if (!task) return null

  // A task that never reached In Progress has no window of commits to show.
  const showReview = !!task.inProgressAt

  const pri = priorityVisual(task.priority)
  const sts = statusVisual(task.status)
  const PriIcon = pri.icon

  const handleCopy = () => {
    const prompt = buildTaskPrompt(task, projectName, projectPath, settings?.tasksDir)
    navigator.clipboard.writeText(prompt)
    toast.success('Copied to clipboard')
  }

  const handleEdit = () => {
    onOpenChange(false)
    onEdit(task)
  }

  const handleAiImprove = async () => {
    try {
      const result = await analyzeTask.mutateAsync({
        projectId: task.projectId,
        title: task.title,
        taskId: task.id,
      })
      updateTask.mutate({
        projectId: task.projectId,
        taskId: task.id,
        description: result.description,
        prompt: result.prompt,
      })
      playAiCompleteSound()
      toast.success('Task improved with AI')
    } catch (err: any) {
      toast.error(err.message || 'AI analysis failed')
    }
  }

  const handleAgentChange = (agentId: string) => {
    updateTask.mutate({ projectId: task.projectId, taskId: task.id, agent: agentId })
  }

  const handleStatusChange = (status: Task['status']) => {
    updateTask.mutate({ projectId: task.projectId, taskId: task.id, status })
    onOpenChange(false)
  }

  const handleDelete = () => {
    deleteTask.mutate({ projectId: task.projectId, taskId: task.id })
    setDeleteOpen(false)
    onOpenChange(false)
  }

  const statusActions = [
    { status: 'todo' as const, label: 'Inbox', icon: Inbox, color: 'text-primary' },
    { status: 'in_progress' as const, label: 'In Progress', icon: Loader, color: 'text-warning' },
    { status: 'done' as const, label: 'Done', icon: CheckCircle2, color: 'text-success' },
  ]

  const detailsBody = (
    <>
      <TaskOutcomeCard task={task} onEdit={handleEdit} />

      {task.blocker && task.status !== 'done' && <TaskBlockerCard key={task.id} task={task} />}

      {task.description && (
        <div>
          <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Description</label>
          <p className="mt-1.5 text-sm whitespace-pre-wrap leading-relaxed">{task.description}</p>
        </div>
      )}

      {task.prompt && (
        <div>
          <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Details</label>
          <pre className="mt-1.5 text-xs font-mono bg-muted/50 rounded-md p-3 whitespace-pre-wrap max-h-64 overflow-y-auto">{task.prompt}</pre>
        </div>
      )}

      {task.context && (
        <div>
          <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Private context</label>
          <p className="mt-0.5 text-xs text-muted-foreground">Stays in Shipyard. Never sent to Trello, ClickUp or Sheets.</p>
          <pre className="mt-1.5 text-xs font-mono bg-muted/50 rounded-md p-3 whitespace-pre-wrap max-h-64 overflow-y-auto">{task.context}</pre>
        </div>
      )}

      {task.attachments && task.attachments.length > 0 && (
        <div>
          <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Attachments</label>
          <div className="mt-1.5">
            <TaskAttachments
              projectId={task.projectId}
              taskId={task.id}
              milestoneId={task.milestoneId}
              attachments={task.attachments}
            />
          </div>
        </div>
      )}

      {task.subtasks && task.subtasks.length > 0 && (
        <div>
          <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
            Subtasks ({task.subtasks.filter(s => s.done).length}/{task.subtasks.length})
          </label>
          <div className="mt-1.5 space-y-1">
            {task.subtasks.map((st) => (
              <div key={st.id} className="flex items-center gap-2">
                {st.done ? (
                  <Check className="h-3.5 w-3.5 text-success shrink-0" />
                ) : (
                  <div className="h-3.5 w-3.5 rounded-sm border border-muted-foreground/40 shrink-0" />
                )}
                <span className={cn('text-sm', st.done && 'text-muted-foreground')}>{st.title}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {task.comments && task.comments.length > 0 && (
        <div>
          <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
            Comments ({task.comments.length})
          </label>
          <div className="mt-1.5">
            <TaskComments comments={task.comments} />
          </div>
        </div>
      )}

      <div className="flex items-center gap-3 pt-2 border-t">
        <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Agent</label>
        <AgentSelect value={task.agent} onChange={handleAgentChange} />
        <span className="text-[11px] text-subtle-foreground">Runs this task when you pick Run with AI.</span>
      </div>

      {task.worktreeBranch && (
        <div className="flex items-center gap-2 text-[11px] text-muted-foreground pt-2 border-t">
          <GitBranch className="h-3.5 w-3.5 shrink-0" />
          <span className="font-mono truncate" title={task.worktreePath}>{task.worktreeBranch}</span>
          <span className="text-subtle-foreground shrink-0">worktree</span>
        </div>
      )}

      <div className="flex flex-wrap gap-x-6 gap-y-1 text-[11px] text-muted-foreground pt-2 border-t">
        {task.createdAt && <span>Created {formatDate(task.createdAt)}</span>}
        {task.inProgressAt && <span>Started {formatDate(task.inProgressAt)}</span>}
        {task.doneAt && <span>Done {formatDate(task.doneAt)}</span>}
        {task.followUpAt && <span className="text-foreground/80">Client follow-up {formatDate(task.followUpAt)}</span>}
      </div>
    </>
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          'max-h-[88vh] flex flex-col',
          showReview && tab === 'review' ? 'sm:max-w-[920px]' : 'sm:max-w-[680px]'
        )}
      >
        <DialogHeader className="shrink-0">
          <div className="flex items-start gap-3">
            <PriIcon className={cn('h-5 w-5 mt-0.5 shrink-0', pri.color)} />
            <div className="flex-1 min-w-0">
              <DialogTitle className="text-base leading-snug">{task.title}</DialogTitle>
              <div className="flex items-center gap-2 mt-2">
                <Badge variant={sts.badgeVariant} className="text-[10px]">{sts.label}</Badge>
                <Badge variant="outline" className="text-[10px] gap-1">
                  <PriIcon className={cn('h-2.5 w-2.5', pri.color)} />
                  {pri.label}
                </Badge>
                {task.effort && (
                  <Badge variant="outline" className="text-[10px]">{task.effort} pts effort</Badge>
                )}
                <span className="text-[10px] text-subtle-foreground font-mono select-all ml-auto">#{task.number || '?'}</span>
              </div>
            </div>
          </div>
        </DialogHeader>

        <Tabs value={tab} onValueChange={v => setTab(v as 'details' | 'history' | 'review')} className="flex flex-col min-h-0 flex-1">
          <TabsList className="h-8 p-0.5 self-start shrink-0">
            <TabsTrigger value="details" className="h-7 text-xs px-2.5">Details</TabsTrigger>
            <TabsTrigger value="history" className="h-7 text-xs px-2.5 gap-1.5">
              <History className="h-3 w-3" />
              History
            </TabsTrigger>
            {showReview && (
              <TabsTrigger value="review" className="h-7 text-xs px-2.5 gap-1.5">
                <GitCommit className="h-3 w-3" />
                Review
              </TabsTrigger>
            )}
          </TabsList>
          <TabsContent value="details" className="space-y-4 py-2 overflow-y-auto min-h-0 flex-1">
            {detailsBody}
          </TabsContent>
          <TabsContent value="history" className="py-3 overflow-y-auto min-h-0 flex-1">
            <TaskHistory task={task} seenBefore={unseenSince} />
          </TabsContent>
          {showReview && (
            <TabsContent value="review" className="py-2 overflow-y-auto min-h-0 flex-1">
              <TaskReviewPanel task={task} onDone={() => onOpenChange(false)} />
            </TabsContent>
          )}
        </Tabs>

        {/* Status actions */}
        <div className="flex items-center gap-2 pt-2 border-t shrink-0">
          <span className="text-xs text-muted-foreground mr-1">Move to:</span>
          {statusActions.map(({ status, label, icon: Icon, color }) => {
            const isCurrent = task.status === status || (status === 'todo' && task.status === 'backlog')
            return (
              <Button
                key={status}
                variant={isCurrent ? 'secondary' : 'outline'}
                size="sm"
                className={cn('gap-1.5 text-xs', isCurrent && 'pointer-events-none opacity-60')}
                onClick={() => handleStatusChange(status)}
                disabled={isCurrent}
              >
                <Icon className={cn('h-3.5 w-3.5', color)} />
                {label}
              </Button>
            )
          })}
        </div>

        <div className="flex items-center justify-between pt-2 shrink-0">
          <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
            <Button variant="ghost" size="sm" className="gap-1.5 text-xs text-destructive hover:text-destructive" onClick={() => setDeleteOpen(true)}>
              <Trash2 className="h-3.5 w-3.5" />
              Delete
            </Button>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete task?</AlertDialogTitle>
                <AlertDialogDescription>
                  "{task.title}" will be permanently deleted. This action cannot be undone.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                  Delete
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>

          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" className="gap-1.5 text-xs" onClick={handleCopy}>
              <Copy className="h-3.5 w-3.5" />
              Copy as Prompt
            </Button>
            {canAiImprove && task.status !== 'done' && (
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 text-xs text-primary hover:text-primary/80"
                onClick={handleAiImprove}
                disabled={analyzeTask.isPending}
              >
                {analyzeTask.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wand2 className="h-3.5 w-3.5" />}
                AI Improve
              </Button>
            )}
            <Button variant="default" size="sm" className="gap-1.5 text-xs" onClick={handleEdit}>
              <Pencil className="h-3.5 w-3.5" />
              Edit
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
