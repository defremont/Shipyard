import type { Task } from '@/hooks/useTasks'

/** Prompts of the two sessions "Work on tasks" opens for itself: triage and questions. */

interface Ref { id: string; number?: number; title: string }

const line = (t: Ref) => `- ${t.number != null ? `#${t.number} ` : ''}${t.title} (id: ${t.id})`

const apiHelp = (projectId: string, port: number) => [
  `Shipyard API: http://localhost:${port}/api/projects/${projectId}`,
  '- GET  /tasks — all tasks with their fields',
  '- PUT  /tasks/<id>/blocker {"questions": "...", "waitingOn": "...", "message": "..."}',
  '- POST /tasks/<id>/blocker/resolve {"answer": "..."}',
  'Send JSON with accented text from a UTF-8 file (curl -H "Content-Type: application/json" --data-binary @file.json): typed on the command line it gets corrupted on Windows. Put that file in the temp folder, not in the repository.',
]

export function buildTriagePrompt(projectName: string, projectId: string, milestoneId: string, tasks: Ref[], reorder: boolean, port = 5420): string {
  const milestone = milestoneId && milestoneId !== 'default' ? ` (milestoneId: ${milestoneId})` : ''
  return [
    `# Triage the To Do list: ${projectName}`,
    '',
    `Project ID: ${projectId}${milestone}`,
    '',
    'Agents will work on these tasks with nobody watching. Tell apart the ones an agent can finish end to end from the ones that need something first.',
    '',
    ...tasks.map(line),
    '',
    ...apiHelp(projectId, port),
    '',
    'For each task above, read it (title, description, prompt, context) and look at the code as far as needed.',
    '',
    'Mark it as blocked (PUT blocker) only when it cannot be finished without one of these:',
    "- a decision that is the owner's to make, or a requirement so unclear that a wrong guess means redoing the work;",
    '- information, a file, an approval or an access from another person;',
    '- an action only a person can do (pay, sign, click in an external account, test on a physical device).',
    'Do not block on anything you can settle by reading the code or by following the usual convention.',
    '',
    'In the blocker:',
    '- "questions": short numbered questions, each answerable on its own, in the language the task is written in. Say what you would do by default when there is a sensible choice.',
    '- "waitingOn": the person or party, only when it depends on someone other than the owner.',
    '- "message": required with "waitingOn" — a message the owner can copy and send to them as is, in their language, without internal notes, code details or anything private from "context".',
    '',
    'A task that needs nothing gets no call.',
    '',
    reorder
      ? 'Then order the To Do list (POST /tasks/reorder {"taskIds": [...]}, listing every To Do task id): what others depend on first, urgent and high priority early, related tasks next to each other. Give an effort (1, 2, 3, 5 or 8) to tasks that have none.'
      : 'Do not reorder the list.',
    '',
    'Do not ask anything now (another session does that), do not change status, title, description or priority, do not edit code and do not start any task. Finish with one line: which tasks are ready and which are blocked.',
  ].join('\n')
}

export function buildQuestionsPrompt(projectName: string, projectId: string, tasks: Task[], port = 5420): string {
  return [
    `# Unblock tasks: ${projectName}`,
    '',
    `Project ID: ${projectId}`,
    '',
    'These tasks are waiting for answers. Your only job is to get them and record them. Other agents start each task by themselves once its blocker is resolved.',
    '',
    ...tasks.flatMap(t => [
      line(t),
      `  Waiting on: ${t.blocker?.waitingOn || 'the owner (the person at this terminal)'}`,
      `  Questions: ${(t.blocker?.questions || '').replace(/\n/g, '\n    ')}`,
      ...(t.blocker?.message ? [`  Message drafted: ${t.blocker.message.replace(/\n/g, '\n    ')}`] : []),
    ]),
    '',
    ...apiHelp(projectId, port),
    '',
    '1. Ask the owner everything at once, grouped by task, merging repeated questions and offering your recommended answer for each. Use the AskUserQuestion tool when you have it. Write in the language of the tasks.',
    '2. As soon as a task has all it needs, POST blocker/resolve with an "answer" that is clear on its own to an agent that did not see this conversation. If the task has no description, first write one (PUT /tasks/<id> {"description": "..."}).',
    '3. For what depends on another person, show the owner the message ready to copy. Keep the blocker, updating it (PUT blocker) if the answers changed what is still missing. Never send anything yourself.',
    '4. When the owner comes back with a reply from that person, record it the same way.',
    '',
    'Never resolve a blocker on a guess. Do not edit code, change status or start tasks.',
  ].join('\n')
}
