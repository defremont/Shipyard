/** Set when Ctrl+N fires while the task board is not mounted; the board reads
 *  and clears it as soon as it appears. */
export const PENDING_NEW_TASK_KEY = 'shipyard:pending-new-task'

export interface ShortcutDef {
  keys: string
  label: string
  /** Reserved by the browser — only works in the desktop app. */
  desktopOnly?: boolean
}

export interface ShortcutGroup {
  scope: string
  items: ShortcutDef[]
}

/** Single source of truth for the shortcut overlay and the Help page. */
export const SHORTCUTS: ShortcutGroup[] = [
  {
    scope: 'Global',
    items: [
      { keys: 'Ctrl+K', label: 'Search projects, tasks and files' },
      { keys: 'Ctrl+Shift+F', label: 'Search in file contents' },
      { keys: 'Ctrl+`', label: 'Toggle the terminal panel' },
      { keys: 'Alt+A', label: 'Next agent waiting for an answer (then the finished ones)' },
      { keys: '?', label: 'Show this shortcut list' },
    ],
  },
  {
    scope: 'Queue',
    items: [
      { keys: '1 / 2 / 3', label: 'The actions of the open item' },
      { keys: 'J / K', label: 'Next and previous item (with Shift, select them)' },
      { keys: 'Z', label: 'Undo the last action, while its message is on the screen' },
      { keys: 'H', label: 'Later: back the next working day at 9:00' },
      { keys: 'X', label: 'Select the item; also Ctrl+click and Shift+click' },
      { keys: 'N', label: 'New request; Ctrl+V outside a field does it with the copied text' },
      { keys: '[ / ]', label: 'Show or hide the list and the side panel' },
      { keys: 'Ctrl+J', label: 'Show or hide the terminals' },
      { keys: 'Alt+1 … 9', label: 'Open a project tab' },
    ],
  },
  {
    scope: 'Tabs',
    items: [
      { keys: 'Ctrl+W', label: 'Close the active editor or project tab', desktopOnly: true },
      { keys: 'Middle click', label: 'Close a project, editor or terminal tab' },
      { keys: 'Right click', label: 'Tab and project actions' },
      { keys: 'Drag', label: 'Reorder project tabs' },
    ],
  },
  {
    scope: 'Tasks',
    items: [
      { keys: 'Ctrl+N', label: 'New task in the active project', desktopOnly: true },
      { keys: 'Ctrl+Enter', label: 'Save the task dialog from any field' },
      { keys: 'Shift+click', label: 'Run with AI with context or another agent' },
    ],
  },
  {
    scope: 'Search in files (Ctrl+Shift+F)',
    items: [
      { keys: 'Alt+C', label: 'Match case' },
      { keys: 'Alt+W', label: 'Match whole word' },
      { keys: 'Alt+R', label: 'Use regular expression' },
      { keys: 'Alt+I', label: 'Include node_modules, build output and ignored files' },
      { keys: 'Alt+P', label: 'Only the open project' },
      { keys: 'Enter', label: 'Open the file at the match' },
    ],
  },
  {
    scope: 'Editor',
    items: [
      { keys: 'Ctrl+S', label: 'Save the open file' },
      { keys: 'Alt+Z', label: 'Toggle word wrap' },
    ],
  },
  {
    scope: 'Terminal',
    items: [
      { keys: 'Ctrl+C', label: 'Copy when there is a selection, otherwise interrupt' },
      { keys: 'Ctrl+V', label: 'Paste' },
      { keys: 'Right click', label: 'Copy when there is a selection, otherwise paste' },
      { keys: 'Shift+drag', label: 'Select text while an app is tracking the mouse' },
    ],
  },
]
