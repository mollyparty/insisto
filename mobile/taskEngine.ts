import { hasMathStepIds, mergeChecklistEdit, type ChecklistEditPatch } from './mathChecklist.ts';
export { createChecklistEditPatch, createMathEditPatch, freshMathChecklist, type ChecklistEditPatch, type MathEditPatch } from './mathChecklist.ts';

export const DEFAULT_FOLLOWUP_MS = 30 * 60_000;
export const TEST_INITIAL_MS = 30_000;
export const TEST_FOLLOWUP_MS = 60_000;
// A native add and its queue readback are separate operations.
export const FOLLOWUP_GUARD_MS = 2_000;
export type ChecklistStep = { id: string; text: string; checked: boolean };

export function freshChemistryChecklist(): ChecklistStep[] {
  return [
    { id: 'notes', text: 'Review chapter 4 notes', checked: false },
    { id: 'problems', text: 'Do five practice problems', checked: false },
    { id: 'mistakes', text: 'Review your mistakes', checked: false },
  ];
}

type ChecklistFollowup = { id: string; dueAt: number; state: 'armed' | 'suppressed' | 'closed' };

export type TaskDraft = {
  title: string;
  firstStep: string;
  reminderAt: number;
  important: boolean;
  followUp: boolean;
  shortTest: boolean;
  checklist?: ChecklistStep[];
  checklistTemplate?: 'math' | 'composed';
};

export type Task = TaskDraft & {
  id: string;
  revision: number;
  createdAt: number;
  completedAt: number | null;
  archivedAt?: number;
  requestIds: string[];
  checklistFollowup?: ChecklistFollowup;
};

export type NativePending = {
  id: string;
  taskId: string;
  revision: number;
  kind: 'initial' | 'followup';
  dueAt: number;
  body?: string;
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

export function validateDraft(draft: TaskDraft, existing: Pick<TaskDraft, 'reminderAt'> | null | undefined, now: number): string | null {
  if (!draft.title.trim()) return 'Enter a task name.';
  if (!Number.isSafeInteger(draft.reminderAt) || Number.isNaN(new Date(draft.reminderAt).getTime()) ||
    (draft.followUp && Number.isNaN(new Date(followupAt(draft)).getTime()))) {
    return 'Choose a valid reminder date and time.';
  }
  if (draft.reminderAt <= now && draft.reminderAt !== existing?.reminderAt) {
    return 'Choose a reminder time in the future.';
  }
  if (draft.checklistTemplate) {
    const steps = draft.checklist;
    if (draft.checklistTemplate === 'math' && !hasMathStepIds(steps)) return 'The Math checklist needs its three original steps.';
    if (!steps?.length) return 'Add a step to the checklist.';
    if (steps.some(step => !step.id.trim()) || new Set(steps.map(step => step.id)).size !== steps.length) {
      return 'Each checklist step needs its own ID.';
    }
    const blank = steps.findIndex(step => !step.text.trim());
    if (blank !== -1) return `Enter text for step ${blank + 1}.`;
  }
  return null;
}

function matchesSlot(task: Task, alert: NativePending): boolean {
  if (task.id !== alert.taskId || task.revision !== alert.revision || task.completedAt !== null) return false;
  return alert.kind === 'initial' ? task.reminderAt === alert.dueAt
    : alert.kind === 'followup' && task.followUp && followupAt(task) === alert.dueAt;
}

function followupBody(task: Task): string | undefined {
  if (task.checklist) {
    const next = task.checklist.find(step => !step.checked);
    return next ? `Next: ${next.text}` : undefined;
  }
  return task.firstStep ? `First step: ${task.firstStep}` : 'Open your task when you’re ready to start.';
}

function requestId(task: Task, kind: NativePending['kind']): string {
  return `insisto-task-${task.id}-v${task.revision}-${kind}`;
}

export function belongsToTask(task: Task, alert: NativePending) {
  if (alert.taskId) return alert.taskId === task.id;
  // A malformed owned payload may have lost its routing ID while cancellation is pending.
  return task.completedAt !== null && (task.requestIds.includes(alert.id) ||
    alert.id === requestId(task, 'initial') || alert.id === requestId(task, 'followup'));
}

function matches(task: Task, alert: NativePending): boolean {
  if (!matchesSlot(task, alert)) return false;
  if (!task.checklist || alert.kind !== 'followup') return true;
  const body = followupBody(task);
  return body !== undefined && alert.id === requestId(task, 'followup') && alert.body === body;
}

export function futurePending(task: Task, pending: NativePending[] | null, now: number): NativePending[] {
  return (pending ?? []).filter(alert => alert.dueAt > now && matches(task, alert)).sort((a, b) => a.dueAt - b.dueAt);
}

export function nextPending(task: Task, pending: NativePending[] | null, now: number): NativePending | undefined {
  return futurePending(task, pending, now)[0];
}

function plannedAlerts(task: Task, now: number): TaskAlert[] {
  if (task.completedAt !== null) return [];
  const chemistry = task.checklistTemplate !== 'math' && task.title.toLowerCase() === 'study for chemistry';
  const planned: TaskAlert[] = [];
  const makeAlert = (kind: TaskAlert['kind'], dueAt: number, title: string, body: string) => ({
    id: requestId(task, kind), taskId: task.id, revision: task.revision, kind, dueAt, title, body,
  });
  if (task.reminderAt > now) {
    planned.push(makeAlert('initial', task.reminderAt, task.title,
      chemistry ? 'Your chemistry exam is tomorrow.' : 'It’s time for your reminder.'));
  }
  const dueAt = followupAt(task);
  const body = followupBody(task);
  if (task.followUp && dueAt > now && body !== undefined) {
    planned.push(makeAlert('followup', dueAt,
      chemistry ? 'Chemistry is still on your list' : `Still on your list: ${task.title}`,
      body));
  }
  return planned;
}

// Keep at most one matching notification per task and kind. A brief delivery window
// avoids cancelling a legitimate request right as iOS is presenting it.
function staleRequests(tasks: Map<string, Task>, pending: NativePending[], permission: Permission, now: number) {
  const seen = new Set<string>();
  return pending.filter(alert => {
    const task = tasks.get(alert.taskId);
    // The checklist protocol handles the current follow-up, including permission and
    // progress changes. Never cancel a current alert simply because its copy is old.
    if (task?.checklist && task.completedAt === null && task.followUp && alert.kind === 'followup'
      && alert.id === requestId(task, 'followup') && matchesSlot(task, alert)) return false;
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

// The ledger is write-ahead. A missing, previously armed request could already
// have been delivered. Only a confirmed intentional suppression permits rearming.
async function syncChecklistFollowup(
  task: Task, queue: TaskQueue, permission: Permission, now: () => number,
  progressOnly: boolean, setLedger: (ledger: ChecklistFollowup) => Promise<void>,
): Promise<string | undefined> {
  const id = requestId(task, 'followup');
  const dueAt = followupAt(task);
  const ledger = task.checklistFollowup;
  let state = ledger?.id === id && ledger.dueAt === dueAt ? ledger.state
    : task.requestIds.includes(id) ? 'armed' as const : undefined;
  async function remember(next: ChecklistFollowup['state']) {
    if (state !== next) {
      await setLedger({id, dueAt, state: next});
      state = next;
    }
  }
  const read = async () => (await queue.pending()).find(row => row.id === id && row.kind === 'followup' && matchesSlot(task, row));
  const hasTime = () => dueAt - now() > FOLLOWUP_GUARD_MS;
  const ambiguous = 'Progress saved. The follow-up may already have fired; its delivery is unverified.';
  const body = followupBody(task);
  let current = await read();
  if (!hasTime()) {
    if (dueAt <= now()) {
      if (state !== 'closed') await remember('closed');
      return progressOnly ? ambiguous : undefined;
    }
    // Let iOS finish any in-flight delivery; suppressing and unchecking must
    // respect the same deadline guard as a wording change.
    return progressOnly || (current && current.body !== body) ? ambiguous : undefined;
  }
  if (!body || permission === 'settings' || permission === 'ask') {
    if (!current) {
      if (state === 'armed') {
        await remember('closed');
      }
      if (state === 'closed' && progressOnly) return ambiguous;
      return;
    }
    // A crash after removal but before its verification must not grant rearming.
    await remember('closed');
    if (!(await read()) || !hasTime()) return ambiguous;
    try { await queue.cancel(id); } catch { /* Inspect actual OS state below. */ }
    if (await read()) {
      await new Promise<void>(resolve => setTimeout(resolve, 120));
      if (await read()) return 'The follow-up is still pending. Retry to finish clearing it.';
    }
    if (hasTime()) await remember('suppressed');
    else return ambiguous;
    return;
  }
  if (permission === 'unknown') return;
  if (current && current.body === body) {
    await remember('armed');
    return;
  }
  if (!current && (state === 'armed' || state === 'closed')) {
    await remember('closed');
    return ambiguous;
  }
  if (!hasTime()) return ambiguous;

  // Use add-with-the-same-identifier for a copy-only replacement. Mark the call
  // as potentially submitted before crossing the storage/native boundary.
  const replacing = !!current;
  await remember('armed');
  current = await read();
  if (replacing && !current) {
    await remember('closed');
    return ambiguous;
  }
  if (current?.body === body) return;
  if (!hasTime()) return ambiguous;
  const alert = plannedAlerts(task, now()).find(plan => plan.kind === 'followup');
  if (!alert) return ambiguous;
  try { await queue.schedule(alert); } catch { /* A bridge error can follow a successful add. */ }
  const observed = await read();
  if (!hasTime()) return ambiguous;
  if (!observed) {
    await remember('closed');
    return 'Follow-up absent after scheduling. Its delivery is uncertain; no second request was queued.';
  }
  if (observed.body !== body) return 'The queued follow-up still has different text. Retry while its original time is ahead.';
}

export function createTaskEngine(deps: Dependencies) {
  const now = deps.now ?? Date.now;
  let tail: Promise<unknown> = Promise.resolve();
  let previousIssues: Record<string, string> = {};

  function serial<T extends Snapshot>(action: () => Promise<T>): Promise<T> {
    const next = tail.then(action);
    tail = next.catch(() => {});
    return next;
  }

  type Scope = 'task' | 'followup' | 'read';

  async function reconcile(tasks: Task[], selectedId?: string, scope: Scope = 'task'): Promise<Snapshot> {
    const issues = selectedId ? {...previousIssues} : Object.create(null) as Record<string,string>;
    delete issues['*'];
    if (selectedId) delete issues[selectedId];
    const progressOnly = scope === 'followup';
    const selected = selectedId ? tasks.filter(task => task.id === selectedId) : tasks;
    const byId = new Map(selected.map(task => [task.id, task]));
    const selectedTask = selectedId ? byId.get(selectedId) : undefined;
    const inSelectedTask = (alert: NativePending) => !selectedId || (selectedTask ? belongsToTask(selectedTask, alert) : alert.taskId === selectedId);
    const inScope = (alert: NativePending) => inSelectedTask(alert) && (!progressOnly || alert.kind === 'followup');
    const problem = (id: string, message: string) => {
      issues[id] = issues[id] ? `${issues[id]} ${message}` : message;
    };
    let permission: Permission = 'unknown';
    const followupProblems = new Set<string>();
    function reportQueue(observed: NativePending[]) {
      const timestamp = now();
      // Scope limits native writes. Every future slot for the selected task still
      // needs a fresh comparison, even when an edit only touched the follow-up.
      const rows = selectedId ? observed.filter(inSelectedTask) : observed;
      const stale = staleRequests(byId, rows, permission, timestamp);
      for (const id of new Set(stale.map(alert => alert.taskId))) {
        problem(byId.has(id) ? id : '*', 'Old alerts are still pending. Retry to finish clearing them.');
      }
      for (const task of selected) {
        const expected = plannedAlerts(task, timestamp);
        for (const alert of expected) {
          if (permission !== 'allowed' || rows.some(row => row.kind === alert.kind && matches(task, row))) continue;
          if (alert.kind === 'followup' && followupProblems.has(task.id)) continue;
          if (task.checklist && alert.kind === 'followup') {
            const current = rows.find(row => row.id === alert.id && matchesSlot(task, row));
            const ledger = task.checklistFollowup;
            const previouslyArmed = ledger && ledger.id === alert.id && ledger.dueAt === alert.dueAt
              ? ledger.state !== 'suppressed' : task.requestIds.includes(alert.id);
            if (alert.dueAt - timestamp <= FOLLOWUP_GUARD_MS || (!current && previouslyArmed)) {
              problem(task.id, 'The follow-up may already have fired. Its delivery is unverified.');
            } else if (current) {
              problem(task.id, 'The queued follow-up still has different text. Retry while its original time is ahead.');
            } else {
              problem(task.id, "Couldn't confirm the follow-up. Retry scheduling.");
            }
          } else {
            const name = alert.kind === 'initial' ? 'reminder' : 'follow-up';
            problem(task.id, `Couldn't confirm the ${name}. Retry scheduling.`);
          }
        }
        if (task.checklist && task.followUp && !followupProblems.has(task.id)
          && (!followupBody(task) || permission === 'ask' || permission === 'settings')
          && rows.some(row => row.dueAt > timestamp && row.id === requestId(task, 'followup') && matchesSlot(task, row))) {
          problem(task.id, 'The follow-up is still pending. Retry to finish clearing it.');
        }
      }
    }
    try {
      permission = await deps.permission();
    } catch {
      problem('*', 'Notification permission could not be checked. Retry to check again.');
    }
    let pending: NativePending[] | null = null;
    try {
      pending = await deps.queue.pending();
      if (scope === 'read') {
        reportQueue(pending);
        previousIssues = issues;
        return { tasks, pending, permission, issues };
      }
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
            if (progressOnly || (task.checklist && alert.kind === 'followup')) continue;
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
      for (const task of selected) {
        if (!task.checklist || task.completedAt !== null || !task.followUp || blocked.has(task.id)) continue;
        attempted = true;
        try {
          const issue = await syncChecklistFollowup(task, deps.queue, permission, now, progressOnly, async checklistFollowup => {
            const updated = tasks.map(row => row.id === task.id ? {...row, checklistFollowup} : row);
            await deps.write(updated);
            tasks = updated;
          });
          if (issue) {
            problem(task.id, issue);
            followupProblems.add(task.id);
          }
        } catch {
          problem(task.id, 'Progress is saved. Follow-up changes could not be verified. Retry to check the queue.');
          followupProblems.add(task.id);
        }
      }
      if (attempted) pending = await deps.queue.pending();
      reportQueue(pending);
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
        const ids = verified.filter(item => belongsToTask(task, item)).map(item => item.id).sort();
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

  async function persistDraft(tasks: Task[], draft: TaskDraft, existing?: Task, scope: Scope = 'task') {
    const timestamp = now();
    const validation = validateDraft(draft, existing, timestamp);
    if (validation) throw new Error(validation);
    const checklist = draft.checklist?.map(step => ({
      ...step, text: draft.checklistTemplate ? step.text.trim() : step.text,
    }));
    const saved: Task = {
      title: draft.title.trim(), firstStep: draft.firstStep.trim(),
      reminderAt: Math.ceil(draft.reminderAt / 1000) * 1000, shortTest: draft.shortTest,
      followUp: draft.followUp, important: draft.important, id: existing?.id ?? deps.newId(),
      revision: existing?.revision ?? 1, createdAt: existing?.createdAt ?? timestamp,
      completedAt: null, requestIds: existing?.requestIds ?? [],
      ...(checklist && {checklist}),
      ...(draft.checklistTemplate && {checklistTemplate: draft.checklistTemplate}),
    };
    if (existing && alertContentChanged(saved, existing)) saved.revision++;
    if (existing?.checklistFollowup && existing.revision === saved.revision) {
      saved.checklistFollowup = existing.checklistFollowup;
    } else if (existing?.checklistFollowup && checklist && followupAt(existing) === followupAt(saved)) {
      // A title-only edit never authorizes replaying a disappeared request.
      const old = existing.checklistFollowup;
      let state = old.state;
      if (state === 'armed') {
        state = 'closed';
        try {
          const pending = await deps.queue.pending();
          if (pending.some(row => row.id === old.id && row.kind === 'followup' && matchesSlot(existing, row))) state = 'suppressed';
        } catch { /* Save the edit; an unverifiable old request cannot authorize replay. */ }
      }
      saved.checklistFollowup = {id: requestId(saved, 'followup'), dueAt: followupAt(saved), state};
    }
    const updated = existing ? tasks.map(task => task.id === saved.id ? saved : task) : [...tasks, saved];
    await deps.write(updated);
    return reconcile(updated, saved.id, scope);
  }

  const editChecklist = (id: string, patch: ChecklistEditPatch) => serial(async () => {
    const tasks = await deps.read();
    const existing = tasks.find(task => task.id === id);
    if (!existing) throw new Error('This task is no longer available.');
    if (existing.completedAt !== null) throw new Error('This task is already completed.');
    const merged = mergeChecklistEdit(existing, patch);
    if (merged === existing) return reconcile(tasks, id, 'read');
    let scope: Scope = 'read';
    if (alertContentChanged(merged, existing)) scope = 'task';
    else if (followupBody(merged) !== followupBody(existing)) scope = 'followup';
    return persistDraft(tasks, merged, existing, scope);
  });

  async function writeAndConfirm(tasks: Task[], applied: (rows: Task[]) => boolean, failure: string) {
    try {
      await deps.write(tasks);
      return tasks;
    } catch {
      // A rejected storage acknowledgement can follow a successful durable write.
      const observed = await deps.read().catch(() => null);
      if (observed && applied(observed)) return observed;
      throw new Error(failure);
    }
  }

  return {
    refresh: () => serial(async () => reconcile(await deps.read())),
    inspectTask: (id: string) => serial(async () => reconcile(await deps.read(), id, 'read')),
    save: (draft: TaskDraft, id?: string) => serial(async () => {
      const tasks = await deps.read();
      const existing = id ? tasks.find(task => task.id === id) : undefined;
      if (id && !existing) throw new Error('This task is no longer available.');
      if (existing?.completedAt != null) throw new Error('This task is already completed.');
      if (existing?.checklistTemplate) throw new Error('Reopen the task to edit its checklist.');
      // A legacy editor cannot replace progress or convert an existing task into another template.
      const intended = existing ? { ...draft, checklist: existing.checklist, checklistTemplate: existing.checklistTemplate } : draft;
      return persistDraft(tasks, intended, existing);
    }),
    editChecklist,
    editMath: editChecklist,
    renameNextStep: (id: string, stepId: string, expectedText: string, newText: string) => serial(async () => {
      const tasks = await deps.read();
      const task = tasks.find(row => row.id === id);
      if (!task) throw new Error('This task is no longer available.');
      if (task.completedAt !== null) throw new Error('This task is complete. Its checklist can no longer be changed.');
      const steps = task.checklist ?? [];
      const current = steps.find(step => !step.checked);
      if (!current || current.id !== stepId || current.text !== expectedText) {
        throw new Error('Your next step changed. Copy any wording you want to keep, then reopen the current step.');
      }
      const text = newText.trim();
      if (!text) throw new Error('Enter a smaller step.');
      if (text === current.text) return reconcile(tasks, id, 'read');

      const checklist = steps.map(step => step.id === stepId ? { ...step, text } : step);
      const updated = tasks.map(row => row.id === id ? { ...row, checklist } : row);
      const saved = await writeAndConfirm(updated, rows => {
        const observed = rows.find(row => row.id === id && row.completedAt === null)?.checklist?.find(step => !step.checked);
        return observed?.id === stepId && observed.text === text;
      }, 'Couldn’t confirm the step change. Try again.');
      return reconcile(saved, id, 'followup');
    }),
    setStepChecked: (id: string, stepId: string, checked: boolean) => serial(async () => {
      const tasks = await deps.read();
      const task = tasks.find(item => item.id === id);
      if (!task) throw new Error('This task is no longer available.');
      if (task.completedAt !== null) throw new Error('This task is already completed.');
      const step = task.checklist?.find(item => item.id === stepId);
      if (!step || !task.checklist) throw new Error('This step is no longer available.');
      if (step.checked === checked) return reconcile(tasks, id, 'followup');
      const checklist = task.checklist.map(item => item.id === stepId ? {...item, checked} : item);
      const updated = tasks.map(item => item.id === id ? {...item, checklist} : item);
      await deps.write(updated);
      return reconcile(updated, id, 'followup');
    }),
    complete: (id: string) => serial(async () => {
      let tasks = await deps.read();
      const task = tasks.find(item => item.id === id);
      if (!task) throw new Error('This task is no longer available.');
      const didComplete = task.completedAt === null;
      if (didComplete) {
        tasks = tasks.map(item => item.id === id ? {...item, completedAt: now()} : item);
        await deps.write(tasks);
      }
      return { ...await reconcile(tasks, id), didComplete };
    }),
    archive: (id: string) => serial(async () => {
      const tasks = await deps.read();
      const task = tasks.find(row => row.id === id);
      if (!task || task.completedAt === null) throw new Error('Only completed tasks can be archived.');
      if (task.archivedAt !== undefined) return reconcile(tasks, id);
      const archivedAt = now();
      const updated = tasks.map(row => row.id === id ? { ...row, archivedAt } : row);
      const saved = await writeAndConfirm(updated, rows => rows.some(row => row.id === id && row.archivedAt === archivedAt),
        'Archiving could not be confirmed. Try Archive again.');
      return reconcile(saved, id);
    }),
    deleteArchived: (id: string) => serial(async () => {
      const tasks = await deps.read();
      const task = tasks.find(row => row.id === id);
      if (!task) return reconcile(tasks, id, 'read'); // An already deleted record is a safe retry.
      if (task.completedAt === null || task.archivedAt === undefined) {
        throw new Error('Only an archived, completed task can be permanently deleted.');
      }
      // Keep the record and its identifiers until the native queue confirms cleanup.
      const cleaned = await reconcile(tasks, id);
      if (!cleaned.pending || cleaned.pending.some(row => belongsToTask(task, row))) {
        throw new Error('Reminder cleanup could not be confirmed. This task is still archived. Try deleting it again.');
      }
      const remaining = cleaned.tasks.filter(row => row.id !== id);
      const saved = await writeAndConfirm(remaining, rows => !rows.some(row => row.id === id),
        'Deletion could not be confirmed. Try deleting this archived task again.');
      return { ...cleaned, tasks: saved };
    }),
  };
}
