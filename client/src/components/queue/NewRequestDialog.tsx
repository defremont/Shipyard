import { useState } from 'react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import type { Project } from '@/hooks/useProjects'
import type { QueueActions } from '@/hooks/useQueueActions'
import type { Task } from '@/hooks/useTasks'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'

/** A request that did not come through the inbox: typed, or pasted from anywhere. */
export function NewRequestDialog({ initial, projects, defaultProject, actions, onClose }: { initial: string; projects: Project[]; defaultProject: string; actions: QueueActions; onClose: () => void }) {
  const [text, setText] = useState(initial)
  const [projectId, setProjectId] = useState(defaultProject)
  const [saving, setSaving] = useState(false)

  const create = async (run: boolean) => {
    if (saving || !text.trim() || !projectId) return
    setSaving(true)
    const [first, ...rest] = text.trim().split('\n')
    const title = first.length > 110 ? `${first.slice(0, 107)}...` : first
    try {
      const task = await api.createTask(projectId, { title, description: rest.length || title !== first ? text.trim() : '', status: 'todo' }) as Task
      onClose()
      toast.success(`#${task.number ?? '?'} created`)
      if (run) await actions.startAgent(task)
      await actions.refresh()
    } catch (err: any) {
      toast.error(err.message)
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={o => { if (!o) onClose() }}>
      <DialogContent className="max-w-[580px]" aria-describedby={undefined}>
        <DialogTitle className="text-base">New request</DialogTitle>
        <textarea autoFocus value={text} onChange={e => setText(e.target.value)} rows={8} aria-label="Request" placeholder="What has to be done. The first line is the title."
          onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void create(false) } }}
          className="w-full resize-y rounded-md border bg-background px-3 py-2 text-[13px] leading-relaxed outline-none focus-visible:ring-1 focus-visible:ring-ring" />
        <div className="flex flex-wrap items-center gap-2">
          <select value={projectId} onChange={e => setProjectId(e.target.value)} aria-label="Project" className="h-8 rounded-md border bg-background px-2 text-[13px] outline-none focus:ring-1 focus:ring-ring">
            <option value="">Which project?</option>
            {[...projects].sort((a, b) => a.name.localeCompare(b.name)).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <span className="flex-1" />
          <button type="button" disabled={saving || !text.trim() || !projectId} onClick={() => void create(true)} className="h-8 rounded-md border border-input px-3 text-[13px] hover:bg-accent disabled:opacity-45">Create and run</button>
          <button type="button" disabled={saving || !text.trim() || !projectId} onClick={() => void create(false)} className="h-8 rounded-md bg-primary px-3 text-[13px] font-medium text-primary-foreground disabled:opacity-45">Create</button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
