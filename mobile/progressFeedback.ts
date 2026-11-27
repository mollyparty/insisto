import { belongsToTask, futurePending, type NativePending, type Snapshot } from './taskEngine.ts';

export function verifiedFollowup(snapshot: Snapshot | null, taskId: string, now: number): NativePending | undefined {
  if (!snapshot?.pending || snapshot.permission !== 'allowed' || snapshot.issues[taskId] || snapshot.issues['*']) {
    return undefined;
  }
  const task = snapshot.tasks.find(item => item.id === taskId);
  if (!task) return undefined;
  const row = futurePending(task, snapshot.pending, now).find(item => item.kind === 'followup');
  if (!row?.body?.trim()) return undefined;

  // A good match can coexist with a stale copy or a conflicting routing payload.
  const candidates = snapshot.pending.filter(item => item.id === row.id ||
    (item.kind === 'followup' && item.taskId === taskId));
  return candidates.length === 1 ? row : undefined;
}

function sameSlot(a: NativePending, b: NativePending): boolean {
  return a.kind === 'followup' && b.kind === 'followup' && a.id === b.id &&
    a.taskId === b.taskId && a.revision === b.revision && a.dueAt === b.dueAt;
}

export function updatedFollowup(before: NativePending | undefined, after: NativePending | undefined) {
  if (!before?.body?.trim() || !after?.body?.trim() || before.body === after.body) return undefined;
  return sameSlot(before, after) ? after : undefined;
}

export function sameFollowup(a: NativePending | undefined, b: NativePending | undefined): boolean {
  return !!a && !!b && sameSlot(a, b) && a.body === b.body;
}

export function completionMessage(snapshot: Snapshot, taskId: string, clearedFollowup: boolean): string {
  const task = snapshot.tasks.find(item => item.id === taskId);
  if (!task || task.completedAt === null) return '';
  if (!snapshot.pending || snapshot.permission === 'unknown' || snapshot.issues[taskId] || snapshot.issues['*'] ||
      snapshot.pending.some(row => belongsToTask(task, row) || task.requestIds.includes(row.id) ||
        task.checklistFollowup?.id === row.id)) {
    return 'Completion saved. Reminder cleanup still needs verification.';
  }
  return clearedFollowup ? 'Task completed. No follow-up pending.' : 'Task completed.';
}
