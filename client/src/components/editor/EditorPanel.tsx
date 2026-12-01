import { useCallback, useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { FileCode, FilePen, Loader2, Eye, Code, GitCompareArrows } from 'lucide-react'
import { toast } from 'sonner'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeRaw from 'rehype-raw'
import { EditorTabBar } from './EditorTabBar'
import { CodeMirrorEditor } from './CodeMirrorEditor'
import { DiffEditor } from './DiffEditor'
import { useSaveFile } from '@/hooks/useFiles'
import { api } from '@/lib/api'
import { useGitFileAtRef } from '@/hooks/useGit'
import type { EditorTab } from '@/hooks/useEditorTabs'
import { toRepoPath } from '@/lib/repoPath'

/** Formats that have something to show besides their source. */
type PreviewKind = 'markdown' | 'html' | 'svg'

const PREVIEW_KINDS: Record<string, PreviewKind> = {
  '.md': 'markdown', '.mdx': 'markdown', '.markdown': 'markdown',
  '.html': 'html', '.htm': 'html',
  '.svg': 'svg',
}

function previewKindOf(extension: string): PreviewKind | undefined {
  return PREVIEW_KINDS[extension.toLowerCase()]
}

/** What the file looks like rendered — always from the editor's text, so an
 *  unsaved change shows up too. */
function FilePreview({ kind, content, name }: { kind: PreviewKind; content: string; name: string }) {
  if (kind === 'html') {
    // Sandboxed without same-origin: the page may run its scripts, but it is
    // a stranger to this app — no cookies, no storage, no API.
    return <iframe title={name} srcDoc={content} sandbox="allow-scripts" className="h-full w-full border-0 bg-white" />
  }
  if (kind === 'svg') {
    return (
      <div className="flex h-full items-center justify-center overflow-auto scrollbar-dark p-6">
        {/* As an image an SVG cannot run script or reach the page. */}
        <img alt={name} src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(content)}`} className="max-h-full max-w-full" />
      </div>
    )
  }
  return (
    <div className="h-full overflow-auto scrollbar-dark p-6">
      <div className="prose prose-invert prose-sm max-w-none">
        <Markdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeRaw]} components={{ a: ({ children, ...props }) => <a {...props} target="_blank" rel="noopener noreferrer">{children}</a> }}>{content}</Markdown>
      </div>
    </div>
  )
}

interface EditorPanelProps {
  projectId: string
  tabs: EditorTab[]
  activeTabPath: string | null
  onSelectTab: (path: string) => void
  onCloseTab: (path: string) => void
  onContentChange: (path: string, content: string) => void
  onMarkSaved: (path: string, content: string) => void
  onInitContent: (path: string, content: string) => void
  /** Leave the diff and open the file itself in the same tab. */
  onEditFile?: (tab: EditorTab) => void
}

function TabContentLoader({ projectId, tab, onInit }: { projectId: string; tab: EditorTab; onInit: (path: string, content: string) => void }) {
  const queryClient = useQueryClient()
  const [isLoading, setIsLoading] = useState(tab.needsFetch)
  const [error, setError] = useState<Error | null>(null)

  // Always fetch fresh from disk, bypassing the react-query cache. Relying on
  // the cached query meant files edited externally (e.g. by Claude Code) kept
  // showing stale content even after closing and reopening the tab.
  useEffect(() => {
    if (!tab.needsFetch) return
    let cancelled = false
    setIsLoading(true)
    setError(null)
    api.getFileContent(projectId, tab.path)
      .then((data) => {
        if (cancelled) return
        queryClient.setQueryData(['files', 'content', projectId, tab.path], data)
        onInit(tab.path, data.content)
      })
      .catch((err) => {
        if (cancelled) return
        // For diff-mode tabs (staged/unstaged), a missing file just means "no
        // working tree content" — typically a deleted file. Treat the fetch as
        // empty so the diff view can still render the original side from git.
        if (tab.diffMode) {
          onInit(tab.path, '')
        } else {
          setError(err as Error)
        }
      })
      .finally(() => { if (!cancelled) setIsLoading(false) })
    return () => { cancelled = true }
  }, [projectId, tab.path, tab.needsFetch, tab.diffMode, onInit, queryClient])

  if (isLoading) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    )
  }

  if (error && !tab.diffMode) {
    return (
      <div className="flex-1 flex items-center justify-center text-sm text-destructive">
        Failed to load file: {(error as Error).message}
      </div>
    )
  }

  return null
}

function DiffTabContent({ projectId, tab }: { projectId: string; tab: EditorTab }) {
  const isStaged = tab.diffMode === 'staged'
  // Staged diff: HEAD (original) ↔ index "‌:0" (modified — what would be committed).
  // Unstaged diff: index "‌:0" (original — what's already staged, falls back to HEAD
  // when the file isn't staged) ↔ working tree content (modified — `tab.content`).
  const originalRef = isStaged ? 'HEAD' : ':0'
  // The tab holds the path from the project root; git wants it from its own.
  const repoPath = toRepoPath(tab.path, tab.subrepo)
  const { data: originalData, isLoading: originalLoading } = useGitFileAtRef(
    projectId,
    repoPath,
    originalRef,
    tab.subrepo,
  )
  // For the staged view we also need to read what's in the index; for unstaged
  // we just compare against the working tree the editor already loaded.
  const { data: stagedData, isLoading: stagedLoading } = useGitFileAtRef(
    projectId,
    isStaged ? repoPath : undefined,
    ':0',
    tab.subrepo,
  )

  if ((isStaged ? stagedLoading : false) || originalLoading || tab.needsFetch) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    )
  }

  const original = originalData?.content ?? ''
  const modified = isStaged ? (stagedData?.content ?? '') : tab.content

  return (
    <DiffEditor
      original={original}
      modified={modified}
      extension={tab.extension}
    />
  )
}

export function EditorPanel({
  projectId,
  tabs,
  activeTabPath,
  onSelectTab,
  onCloseTab,
  onContentChange,
  onMarkSaved,
  onInitContent,
  onEditFile,
}: EditorPanelProps) {
  const saveFile = useSaveFile()
  // A queue, not one path: "Close All" hands over several dirty files and each
  // one has to be asked about in turn.
  const [confirmQueue, setConfirmQueue] = useState<string[]>([])
  const confirmClose = confirmQueue[0] ?? null
  const [previewPaths, setPreviewPaths] = useState<Set<string>>(new Set())
  const activeTab = tabs.find(t => t.path === activeTabPath)
  const canPreview = !!activeTab && !activeTab.diffMode && !!previewKindOf(activeTab.extension)
  const isPreview = activeTab ? previewPaths.has(activeTab.path) : false

  const togglePreview = useCallback(() => {
    if (!activeTab) return
    setPreviewPaths(prev => {
      const next = new Set(prev)
      if (next.has(activeTab.path)) {
        next.delete(activeTab.path)
      } else {
        next.add(activeTab.path)
      }
      return next
    })
  }, [activeTab])

  const handleSave = useCallback(() => {
    if (!activeTab || !activeTab.isDirty) return
    saveFile.mutate(
      { projectId, relPath: activeTab.path, content: activeTab.content },
      {
        onSuccess: () => {
          onMarkSaved(activeTab.path, activeTab.content)
          toast.success(`Saved ${activeTab.name}`)
        },
        onError: (err) => {
          toast.error(`Save failed: ${(err as Error).message}`)
        },
      }
    )
  }, [activeTab, projectId, saveFile, onMarkSaved])

  // Global Ctrl+S handler
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault()
        handleSave()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [handleSave])

  const handleCloseTab = useCallback((path: string) => {
    const tab = tabs.find(t => t.path === path)
    if (tab?.isDirty) {
      setConfirmQueue(prev => (prev.includes(path) ? prev : [...prev, path]))
    } else {
      onCloseTab(path)
    }
  }, [tabs, onCloseTab])

  // Ctrl+W closes the file being edited before it closes the project tab. The
  // global handler cancels its event when we take it, so nothing else acts.
  useEffect(() => {
    const handler = (event: Event) => {
      if (!activeTabPath) return
      event.preventDefault()
      handleCloseTab(activeTabPath)
    }
    window.addEventListener('shipyard:close-editor-tab', handler)
    return () => window.removeEventListener('shipyard:close-editor-tab', handler)
  }, [activeTabPath, handleCloseTab])

  if (tabs.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center text-muted-foreground gap-3">
        <FileCode className="h-12 w-12 opacity-20" />
        <div className="text-sm">Open a file from the Files explorer to start editing</div>
        <div className="text-xs text-subtle-foreground">Click any file in the tree to open it here</div>
      </div>
    )
  }

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      <EditorTabBar
        tabs={tabs}
        activeTabPath={activeTabPath}
        onSelectTab={onSelectTab}
        onCloseTab={handleCloseTab}
      />

      {/* Toolbar: preview toggle + diff mode indicator */}
      {activeTab && !activeTab.needsFetch && (canPreview || activeTab.diffMode) && (
        <div className="flex items-center gap-1 px-2 py-1 border-b bg-card/50 shrink-0">
          {canPreview && (
            <button
              onClick={togglePreview}
              className="flex items-center gap-1.5 px-2 py-1 text-xs rounded hover:bg-accent/50 transition-colors text-muted-foreground hover:text-foreground"
              title={isPreview ? 'Show code' : 'Show preview'}
            >
              {isPreview ? (
                <>
                  <Code className="h-3.5 w-3.5" />
                  <span>Code</span>
                </>
              ) : (
                <>
                  <Eye className="h-3.5 w-3.5" />
                  <span>Preview</span>
                </>
              )}
            </button>
          )}
          {activeTab.diffMode && (
            <div className="flex items-center gap-1.5 px-2 py-1 text-xs text-muted-foreground">
              <GitCompareArrows className="h-3.5 w-3.5 text-foreground" />
              <span>Diff: HEAD vs {activeTab.diffMode === 'staged' ? 'staged' : 'working tree'}</span>
            </div>
          )}
          {activeTab.diffMode && onEditFile && (
            <button
              onClick={() => onEditFile(activeTab)}
              className="ml-auto flex items-center gap-1.5 px-2 py-1 text-xs rounded hover:bg-accent/50 transition-colors text-muted-foreground hover:text-foreground"
              title="Open the file itself, to read or edit it"
            >
              <FilePen className="h-3.5 w-3.5" />
              <span>Edit file</span>
            </button>
          )}
        </div>
      )}

      <div className="flex-1 min-h-0 relative">
        {tabs.map(tab => {
          const previewKind = previewPaths.has(tab.path) ? previewKindOf(tab.extension) : undefined
          return (
            <div
              key={tab.path}
              className={tab.path === activeTabPath ? 'h-full' : 'hidden'}
            >
              {tab.needsFetch ? (
                <TabContentLoader projectId={projectId} tab={tab} onInit={onInitContent} />
              ) : tab.diffMode ? (
                <DiffTabContent projectId={projectId} tab={tab} />
              ) : previewKind ? (
                <FilePreview kind={previewKind} content={tab.content} name={tab.name} />
              ) : (
                <CodeMirrorEditor
                  value={tab.content}
                  extension={tab.extension}
                  onChange={(val) => onContentChange(tab.path, val)}
                  onSave={handleSave}
                  reveal={tab.path === activeTabPath ? tab.reveal : undefined}
                  readOnly={tab.extension ? ['application/octet-stream'].includes(tab.extension) : false}
                />
              )}
            </div>
          )
        })}
      </div>

      {/* Unsaved changes confirmation */}
      {confirmClose && (
        <div className="absolute inset-0 bg-background/80 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="bg-card border rounded-lg p-4 max-w-sm space-y-3 shadow-modal">
            <p className="text-sm font-medium">Unsaved changes</p>
            <p className="text-xs text-muted-foreground">
              <span className="font-mono">{tabs.find(t => t.path === confirmClose)?.name}</span> has unsaved changes. Discard them?
              {confirmQueue.length > 1 && (
                <span className="block mt-1">{confirmQueue.length - 1} more unsaved {confirmQueue.length === 2 ? 'file' : 'files'} after this one.</span>
              )}
            </p>
            <div className="flex gap-2 justify-end">
              <button
                className="px-3 py-1.5 text-xs rounded bg-accent hover:bg-accent/80 transition-colors"
                onClick={() => setConfirmQueue([])}
              >
                Cancel
              </button>
              <button
                className="px-3 py-1.5 text-xs rounded bg-destructive hover:bg-destructive/90 text-destructive-foreground transition-colors"
                onClick={() => {
                  onCloseTab(confirmClose)
                  setConfirmQueue(prev => prev.slice(1))
                }}
              >
                Discard
              </button>
              {confirmQueue.length > 1 && (
                <button
                  className="px-3 py-1.5 text-xs rounded bg-destructive hover:bg-destructive/90 text-destructive-foreground transition-colors"
                  onClick={() => {
                    for (const path of confirmQueue) onCloseTab(path)
                    setConfirmQueue([])
                  }}
                >
                  Discard all
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
