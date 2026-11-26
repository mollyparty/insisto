import type { Task } from './taskEngine';
import { hasMathStepIds } from './mathChecklist.ts';

const VERSION = 1;

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
    && Number.isFinite(new Date(value).getTime());
}

function hasText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isChecklist(value: unknown, template: unknown): boolean {
  if (template !== undefined && template !== 'math' && template !== 'composed') return false;
  if (value === undefined) return template === undefined;
  if (!Array.isArray(value) || (template === 'composed' && value.length === 0)) return false;
  const ids = new Set<string>();
  for (const step of value) {
    if (!isObject(step) || !hasText(step.id) || ids.has(step.id)
      || !hasText(step.text) || typeof step.checked !== 'boolean') return false;
    ids.add(step.id);
  }
  return template !== 'math' || hasMathStepIds(value);
}

function isFollowupRecord(value: unknown): boolean {
  return isObject(value) && hasText(value.id) && isTimestamp(value.dueAt)
    && (value.state === 'armed' || value.state === 'suppressed' || value.state === 'closed');
}

function isTask(row: unknown): row is Task {
  return isObject(row)
    && hasText(row.id) && row.id !== '*' && !(row.id in Object.prototype)
    && hasText(row.title) && typeof row.firstStep === 'string'
    && typeof row.important === 'boolean' && typeof row.followUp === 'boolean'
    && typeof row.shortTest === 'boolean'
    && isTimestamp(row.reminderAt) && isTimestamp(row.createdAt)
    && (row.completedAt === null || isTimestamp(row.completedAt))
    && (row.archivedAt === undefined || (isTimestamp(row.archivedAt) && row.completedAt !== null))
    && typeof row.revision === 'number' && Number.isSafeInteger(row.revision) && row.revision >= 0
    && Array.isArray(row.requestIds) && row.requestIds.every(hasText)
    && isChecklist(row.checklist, row.checklistTemplate)
    && (row.checklistFollowup === undefined || isFollowupRecord(row.checklistFollowup));
}

/** A read failure must never look like a new, empty store to the reconciler. */
export function decodeTasks(raw: string | null): Task[] {
  if (raw === null) return [];
  let saved: unknown;
  try {
    saved = JSON.parse(raw);
  } catch {
    throw new Error('Saved task data could not be read. The original data is still on this phone.');
  }
  if (!isObject(saved) || saved.version !== VERSION) {
    throw new Error('This version of Insisto cannot read the saved task format.');
  }
  if (!Array.isArray(saved.tasks) || !saved.tasks.every(isTask)
    || new Set(saved.tasks.map(task => task.id)).size !== saved.tasks.length) {
    throw new Error('A saved task record is incomplete or duplicated. The original data is still on this phone.');
  }
  return saved.tasks;
}

export function encodeTasks(tasks: Task[]): string {
  return JSON.stringify({ version: VERSION, tasks });
}
