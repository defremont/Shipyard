import type { Task, Project } from '../types/index.js';

/** Drops every `— Client comment (...)` section (appended by the portal) from a task context. */
export function stripClientComments(context?: string): string | undefined {
  if (!context) return context;
  const kept = context.split(/\n{2,}(?=— )/).filter(part => !/^— Client comment \(/.test(part.trimStart()));
  const text = kept.join('\n\n').trim();
  return text || undefined;
}

export function buildAiResolvePrompt(
  task: Task,
  project: Project,
  serverPort: number = 5420,
  feedback?: string,
  /** Where the agent actually runs — a task worktree, when it has one. */
  workdir?: string,
  /** Run asked for by a client through the portal: client-written text never reaches the agent. */
  omitClientComments?: boolean,
  /** Only for a client-requested run: true = publish after verifying; false = commit and stop. Undefined = normal Run. */
  publish?: boolean,
): string {
  const lines: string[] = [];
  const cwd = workdir || project.path;
  const inWorktree = cwd !== project.path;

  lines.push(`# Task: ${task.title}`);
  lines.push('');
  lines.push('## Context');
  lines.push(`Project: ${project.name}`);
  lines.push(`Path: ${cwd}`);
  if (project.techStack.length > 0) {
    lines.push(`Stack: ${project.techStack.join(', ')}`);
  }
  if (inWorktree) {
    lines.push(`Branch: ${task.worktreeBranch || 'task branch'}`);
    lines.push(`Main checkout: ${project.path}`);
    lines.push('');
    lines.push('This is a git worktree of the project, created for this task alone so other agents can work on the same repo at the same time. Work and commit here — do not touch the main checkout.');
  } else if (project.gitBranch) {
    lines.push(`Branch: ${project.gitBranch}`);
  }
  lines.push('');

  if (task.description) {
    lines.push('## What to do');
    lines.push(task.description);
    lines.push('');
  }

  if (task.prompt) {
    lines.push('## Technical details');
    lines.push(task.prompt);
    lines.push('');
  }

  const context = omitClientComments ? stripClientComments(task.context) : task.context;
  if (context) {
    lines.push('## Private context');
    lines.push('Kept out of the client-facing board. Do not copy it into the task description or prompt.');
    lines.push('');
    lines.push(context);
    lines.push('');
  }

  if (task.attachments?.length) {
    lines.push('## Attachments');
    lines.push('Files that came with this task. Open any of them with the MCP tool get_task_attachment: images come back inline, and every file is saved on this machine with its path in the response.');
    lines.push('');
    for (const a of task.attachments) {
      lines.push(`- ${a.name.replace(/\s+/g, ' ')} (${a.mimeType || 'unknown type'}), attachmentId: ${a.id}`);
    }
    lines.push('');
  }

  if (feedback) {
    lines.push('## User decision feedback');
    lines.push(feedback);
    lines.push('');
    lines.push('This is the user\'s direct instruction for this run — it overrides any conflicting guidance in the description or technical details above.');
    lines.push('');
  }

  const priorityLabel: Record<string, string> = { urgent: 'URGENT', high: 'HIGH', medium: 'MEDIUM', low: 'LOW' };
  lines.push(`Priority: ${priorityLabel[task.priority] || task.priority}`);
  lines.push(`Effort: ${task.effort ? task.effort + ' points' : 'not classified'}`);
  lines.push(`Task ID: ${task.id}`);
  lines.push(`Project ID: ${project.id}`);
  lines.push('');

  lines.push('## Instructions');
  lines.push('1. Read the task description and technical details above carefully');
  lines.push(`2. Explore the codebase at ${cwd} to understand the current state`);
  lines.push('3. Implement the required changes');
  lines.push('4. Test your implementation');
  lines.push('5. Create a git commit with your changes using a clear, concise commit message that describes what was done (do NOT use --no-verify or skip hooks)');
  lines.push('');

  if (publish === true) {
    lines.push('## Publishing (authorized by the owner)');
    lines.push('This run was requested by a trusted client and the owner allowed publishing. After you implement and verify the change, publish it: push and deploy as the project instructions (CLAUDE.md) describe, or apply the change directly to the live site/system when that is how this project works. Verify the result after publishing and list exactly what was published in "resolution". If anything is unclear or risky, stop and ask in this session instead of guessing.');
    lines.push('');
  } else if (publish === false) {
    lines.push('## Publishing (not authorized)');
    lines.push('Commit locally, but do NOT push, deploy or change any live site/system. Finish by describing what changed and how you verified it, then wait: the owner reviews and tells you to publish.');
    lines.push('');
  }

  lines.push('## IMPORTANT: When starting work on this task');
  lines.push('First, improve the task title and description if they are vague or unclear, and ALWAYS set or correct effort using Fibonacci points (1 trivial, 2 small, 3 medium, 5 large/cross-layer, 8 very large or uncertain). Effort is implementation size, not priority.');
  lines.push(`Call this API to update the task:`);
  lines.push('');
  lines.push('```');
  lines.push(`curl -X PUT http://localhost:${serverPort}/api/projects/${project.id}/tasks/${task.id} \\`);
  lines.push(`  -H "Content-Type: application/json" \\`);
  lines.push(`  -d '{"title": "<improved title>", "description": "<improved description>", "effort": <1|2|3|5|8>}'`);
  lines.push('```');
  lines.push('');

  lines.push('## CRITICAL — YOU MUST DO THIS WHEN FINISHED:');
  lines.push('After committing your changes, you MUST update the task status to "done" via the Shipyard API.');
  lines.push('This is NOT optional — if you skip this step, the task will be stuck as in-progress.');
  lines.push('');
  lines.push('Run this curl command:');
  lines.push('```');
  lines.push(`curl -X PUT http://localhost:${serverPort}/api/projects/${project.id}/tasks/${task.id} \\`);
  lines.push(`  -H "Content-Type: application/json" \\`);
  lines.push(`  -d '{"status": "done", "rootCause": "<bugs/problems only: why it happened>", "resolution": "<what was done and how it was verified>"}'`);
  lines.push('```');
  lines.push('');
  lines.push('Rules:');
  lines.push('- "resolution" is REQUIRED: what was done to solve it — the change, where it lives and how it was verified, in two to five plain sentences. The user reads it later to understand the task without opening the code');
  lines.push('- "rootCause" is REQUIRED for a bug or problem: why it happened — the underlying cause, not the symptom. Leave it out for features and chores');
  lines.push('- Leave "description" and "prompt" as they are; the outcome lives in these two fields');
  lines.push('- Set status to "done" only when the task is fully complete');
  lines.push('- The server handles timestamps automatically, no need to set them');
  lines.push('- DO NOT skip this step — it is required for task tracking');

  return lines.join('\n');
}
