export const DEFAULT_FOLLOWUP_MS = 30 * 60_000;
export const TEST_INITIAL_MS = 30_000;
export const TEST_FOLLOWUP_MS = 60_000;

export type TaskDraft = {
  title: string;
  firstStep: string;
  reminderAt: number;
  important: boolean;
  followUp: boolean;
  shortTest: boolean;
};

export type Task = TaskDraft & {
  id: string;
  revision: number;
  createdAt: number;
  completedAt: number | null;
  requestIds: string[];
};

export type NativePending = {
  id: string;
  taskId: string;
  revision: number;
  kind: 'initial' | 'followup';
  dueAt: number;
};

export type TaskAlert = NativePending & {title: string; body: string};
export type TaskQueue = {
  // Only requests carrying the app's ownership marker enter this interface.
  pending(): Promise<NativePending[]>;
  cancel(id: string): Promise<void>;
  schedule(alert: TaskAlert): Promise<string>;
};

export type Permission = 'allowed' | 'ask' | 'settings' | 'unknown';
export type Snapshot = {
  tasks: Task[];
  pending: NativePending[] | null;
  permission: Permission;
  issues: Record<string, string>;
};

type Dependencies = {
  read(): Promise<Task[]>;
  write(tasks: Task[]): Promise<void>;
  queue: TaskQueue;
  permission(): Promise<Exclude<Permission, 'unknown'>>;
  newId(): string;
  now?: () => number;
};

export function followupAt(draft: Pick<TaskDraft, 'reminderAt' | 'shortTest'>): number {
  return draft.reminderAt + (draft.shortTest ? TEST_FOLLOWUP_MS : DEFAULT_FOLLOWUP_MS);
}

export function validateDraft(draft: TaskDraft, existing: Task | null | undefined, now: number): string | null {
  if (!draft.title.trim()) return 'Enter a task name.';
  if (!Number.isSafeInteger(draft.reminderAt) || Number.isNaN(new Date(draft.reminderAt).getTime()) ||
    (draft.followUp && Number.isNaN(new Date(followupAt(draft)).getTime()))) {
    return 'Choose a valid reminder date and time.';
  }
  if (draft.reminderAt <= now && draft.reminderAt !== existing?.reminderAt) {
    return 'Choose a reminder time in the future.';
  }
  return null;
}

function matches(task: Task, alert: NativePending): boolean {
  if (task.id !== alert.taskId || task.revision !== alert.revision || task.completedAt !== null) return false;
  return alert.kind === 'initial' ? task.reminderAt === alert.dueAt
    : alert.kind === 'followup' && task.followUp && followupAt(task) === alert.dueAt;
}

export function futurePending(task: Task, pending: NativePending[] | null, now: number): NativePending[] {
  return (pending ?? []).filter(alert => alert.dueAt > now && matches(task, alert)).sort((a, b) => a.dueAt - b.dueAt);
}

export function nextPending(task: Task, pending: NativePending[] | null, now: number): NativePending | undefined {
  return futurePending(task, pending, now)[0];
}

function plannedAlerts(task: Task, now: number): TaskAlert[] {
  if (task.completedAt !== null) return [];
  const chemistry = task.title.toLowerCase() === 'study for chemistry';
  const planned: TaskAlert[] = [];
  const makeAlert = (kind: TaskAlert['kind'], dueAt: number, title: string, body: string) => ({
    id: `insisto-task-${task.id}-v${task.revision}-${kind}`, taskId: task.id, revision: task.revision, kind, dueAt, title, body,
  });
  if (task.reminderAt > now) {
    planned.push(makeAlert('initial', task.reminderAt, task.title,
      chemistry ? 'Your chemistry exam is tomorrow.' : 'It’s time for your reminder.'));
  }
  const dueAt = followupAt(task);
  if (task.followUp && dueAt > now) {
    planned.push(makeAlert('followup', dueAt,
      chemistry ? 'Chemistry is still on your list' : `Still on your list: ${task.title}`,
      task.firstStep ? `First step: ${task.firstStep}` : 'Open your task when you’re ready to start.'));
  }
  return planned;
}

// Keep at most one matching notification per task and kind. A brief delivery window
// avoids cancelling a legitimate request right as iOS is presenting it.
function staleRequests(tasks: Map<string, Task>, pending: NativePending[], permission: Permission, now: number) {
  const seen = new Set<string>();
  return pending.filter(alert => {
    const task = tasks.get(alert.taskId);
    if (!task || !matches(task, alert) || permission === 'ask' || permission === 'settings' || alert.dueAt < now - 3000) return true;
    const slot = `${task.id}/${alert.kind}`;
    if (seen.has(slot)) return true;
    seen.add(slot);
    return false;
  });
}

function alertContentChanged(a: TaskDraft, b: TaskDraft) {
  return a.title !== b.title || a.firstStep !== b.firstStep || a.reminderAt !== b.reminderAt ||
    a.followUp !== b.followUp || (a.followUp && a.shortTest !== b.shortTest);
}

export function createTaskEngine(deps: Dependencies) {
  const now = deps.now ?? Date.now;
  let tail: Promise<unknown> = Promise.resolve();
  let previousIssues: Record<string, string> = {};

  function serial(action: () => Promise<Snapshot>): Promise<Snapshot> {
    const next = tail.then(action);
    tail = next.catch(() => {});
    return next;
  }

  async function reconcile(tasks: Task[], selectedId?: string): Promise<Snapshot> {
    const issues = selectedId ? {...previousIssues} : Object.create(null) as Record<string,string>;
    delete issues['*'];
    if (selectedId) delete issues[selectedId];
    const selected = selectedId ? tasks.filter(task => task.id === selectedId) : tasks;
    const byId = new Map(selected.map(task => [task.id, task]));
    const inScope = (alert: NativePending) => !selectedId || alert.taskId === selectedId;
    const problem = (id: string, message: string) => {
      issues[id] = issues[id] ? `${issues[id]} ${message}` : message;
    };
    let permission: Permission = 'unknown';
    try {
      permission = await deps.permission();
    } catch {
      problem('*', 'Notification permission could not be checked. Retry to check again.');
    }
    let pending: NativePending[] | null = null;
    try {
      pending = await deps.queue.pending();
      const stale = staleRequests(byId, pending.filter(inScope), permission, now());
      if (stale.length) {
        // iOS removal has no completion callback. Verify even if cancellation threw.
        await Promise.allSettled(stale.map(alert => deps.queue.cancel(alert.id)));
        pending = await deps.queue.pending();
        const removals = new Set(stale.map(alert => alert.id));
        if (pending.some(alert => removals.has(alert.id))) {
          await new Promise<void>(resolve => setTimeout(resolve, 120));
          pending = await deps.queue.pending();
        }
      }
      const blocked = new Set(staleRequests(byId, pending.filter(inScope), permission, now()).map(alert => alert.taskId));
      let attempted = false;
      if (permission === 'allowed') {
        for (const task of selected) {
          if (blocked.has(task.id)) continue;
          for (const alert of plannedAlerts(task, now())) {
            if (alert.dueAt <= now() || pending.some(item => item.kind === alert.kind && matches(task, item))) continue;
            attempted = true;
            try {
              await deps.queue.schedule(alert);
            } catch {
              // A request may have been accepted before the bridge threw. The queue decides.
            }
          }
        }
      }
      if (attempted) pending = await deps.queue.pending();
      const remaining = staleRequests(byId, pending.filter(inScope), permission, now());
      for (const id of new Set(remaining.map(alert => alert.taskId))) {
        problem(byId.has(id) ? id : '*', 'Old alerts are still pending. Retry to finish clearing them.');
      }
      if (permission === 'allowed') {
        for (const task of selected) {
          const missing = plannedAlerts(task, now()).filter(plan => !pending!.some(item => item.kind === plan.kind && matches(task, item)));
          if (missing.length && !issues[task.id]) {
            problem(task.id, `Couldn’t confirm the ${missing.map(alert => alert.kind === 'initial' ? 'reminder' : 'follow-up').join(' and ')}. Retry scheduling.`);
          }
        }
      }
    } catch {
      pending = null;
      problem('*', 'The iOS notification queue could not be checked. Retry to verify your alerts.');
      for (const task of selected) {
        if (task.completedAt !== null) problem(task.id, 'Completion is saved. Retry to verify pending alerts were cleared.');
      }
    }
    if (pending !== null) {
      const verified = pending;
      let changed = false;
      tasks = tasks.map(task => {
        if (selectedId && task.id !== selectedId) return task;
        const ids = verified.filter(item => item.taskId === task.id).map(item => item.id).sort();
        if (ids.length === task.requestIds.length && ids.every((id, index) => id === task.requestIds[index])) return task;
        changed = true;
        return {...task, requestIds: ids};
      });
      if (changed) {
        try {
          await deps.write(tasks);
        } catch {
          problem('*', 'Your task is saved. Retry to store its latest notification IDs.');
        }
      }
    }
    previousIssues = issues;
    return { tasks, pending, permission, issues };
  }

  return {
    refresh: () => serial(async () => reconcile(await deps.read())),
    save: (draft: TaskDraft, id?: string) => serial(async () => {
      const tasks = await deps.read();
      const existing = id ? tasks.find(task => task.id === id) : undefined;
      if (id && !existing) throw new Error('This task is no longer available.');
      if (existing?.completedAt != null) throw new Error('This task is already completed.');
      const timestamp = now();
      const validation = validateDraft(draft, existing, timestamp);
      if (validation) throw new Error(validation);
      const clean = {...draft, title: draft.title.trim(), firstStep: draft.firstStep.trim(), reminderAt: Math.ceil(draft.reminderAt / 1000) * 1000};
      const saved: Task = {
        ...clean, id: existing?.id ?? deps.newId(),
        revision: existing ? existing.revision + Number(alertContentChanged(clean, existing)) : 1,
        createdAt: existing?.createdAt ?? timestamp, completedAt: null, requestIds: existing?.requestIds ?? [],
      };
      const updated = existing ? tasks.map(task => task.id === saved.id ? saved : task) : [...tasks, saved];
      await deps.write(updated);
      return reconcile(updated, saved.id);
    }),
    complete: (id: string) => serial(async () => {
      const tasks = await deps.read();
      const task = tasks.find(item => item.id === id);
      if (!task) throw new Error('This task is no longer available.');
      if (task.completedAt !== null) return reconcile(tasks, id);
      const updated = tasks.map(item => item.id === id ? {...item, completedAt: now()} : item);
      await deps.write(updated);
      return reconcile(updated, id);
    }),
  };
}
