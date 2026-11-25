import type { Task } from './taskEngine';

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

function isTask(row: unknown): row is Task {
  return isObject(row)
    && hasText(row.id) && row.id !== '*' && !(row.id in Object.prototype)
    && hasText(row.title) && typeof row.firstStep === 'string'
    && typeof row.important === 'boolean' && typeof row.followUp === 'boolean'
    && typeof row.shortTest === 'boolean'
    && isTimestamp(row.reminderAt) && isTimestamp(row.createdAt)
    && (row.completedAt === null || isTimestamp(row.completedAt))
    && typeof row.revision === 'number' && Number.isSafeInteger(row.revision) && row.revision >= 0
    && Array.isArray(row.requestIds) && row.requestIds.every(hasText);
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
