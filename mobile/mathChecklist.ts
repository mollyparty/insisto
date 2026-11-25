import type { ChecklistStep, Task, TaskDraft } from './taskEngine';

const mathSteps = [
  { id: 'notes', text: 'Review class notes' },
  { id: 'practice', text: 'Solve five practice problems' },
  { id: 'corrections', text: 'Check and correct your answers' },
];

export function freshMathChecklist(): ChecklistStep[] {
  return mathSteps.map(step => ({ ...step, checked: false }));
}

export function hasMathStepIds<T extends { id: string }>(steps: readonly T[] | undefined): steps is readonly T[] {
  return steps?.length === mathSteps.length && steps.every((step, i) => step?.id === mathSteps[i].id);
}

type Change<T> = { before: T; after: T };
type Timing = Pick<TaskDraft, 'reminderAt' | 'shortTest'>;

export type MathEditPatch = {
  title?: Change<string>;
  important?: Change<boolean>;
  followUp?: Change<boolean>;
  timing?: Change<Timing>;
  labels: (Change<string> & { id: string })[];
};

function sameTiming(a: Timing, b: Timing) {
  return a.reminderAt === b.reminderAt && a.shortTest === b.shortTest;
}

export function createMathEditPatch(opening: TaskDraft, intended: TaskDraft): MathEditPatch {
  const patch: MathEditPatch = { labels: [] };
  if (opening.checklistTemplate !== 'math' || intended.checklistTemplate !== 'math' ||
      !hasMathStepIds(opening.checklist) || !hasMathStepIds(intended.checklist)) {
    throw new Error('The checklist changed. Copy your edits and reopen the task.');
  }
  const title = intended.title.trim();
  if (opening.title.trim() !== title) patch.title = { before: opening.title.trim(), after: title };
  if (opening.important !== intended.important) patch.important = { before: opening.important, after: intended.important };
  if (opening.followUp !== intended.followUp) patch.followUp = { before: opening.followUp, after: intended.followUp };
  const before = { reminderAt: opening.reminderAt, shortTest: opening.shortTest };
  const after = { reminderAt: Math.ceil(intended.reminderAt / 1000) * 1000, shortTest: intended.shortTest };
  if (!sameTiming(before, after)) patch.timing = { before, after };

  for (const [i, step] of intended.checklist.entries()) {
    const original = opening.checklist[i].text.trim();
    const text = step.text.trim();
    if (original !== text) patch.labels.push({ id: step.id, before: original, after: text });
  }
  return patch;
}

function mergedValue<T>(saved: T, change: Change<T> | undefined, field: string): T {
  if (!change || saved === change.after) return saved;
  if (saved !== change.before) {
    throw new Error(`${field} changed since you opened this task. Copy your edits and reopen the task to review them.`);
  }
  return change.after;
}

// Called inside the engine's serial operation. Keep all checks in memory until the whole edit succeeds.
export function mergeMathEdit(saved: Task, patch: MathEditPatch): Task {
  if (saved.checklistTemplate !== 'math' || !saved.checklist) {
    throw new Error('The Math checklist is no longer available. Copy your edits and reopen the task.');
  }
  const title = mergedValue(saved.title, patch.title, 'The task name');
  const important = mergedValue(saved.important, patch.important, 'Importance');
  const followUp = mergedValue(saved.followUp, patch.followUp, 'The follow-up setting');
  let timing: Timing = saved;
  if (patch.timing && !sameTiming(saved, patch.timing.after)) {
    if (!sameTiming(saved, patch.timing.before)) {
      throw new Error('The reminder timing changed. Copy your edits and reopen the task to review its times.');
    }
    timing = patch.timing.after;
  }

  let checklist = saved.checklist;
  if (!hasMathStepIds(checklist)) throw new Error('The checklist changed. Copy your edits and reopen the task.');
  const seen = new Set<string>();
  for (const change of patch.labels) {
    const index = checklist.findIndex(step => step.id === change.id);
    if (index < 0 || seen.has(change.id)) {
      throw new Error('A step changed or is no longer available. Copy your edits and reopen the task.');
    }
    seen.add(change.id);
    const step = checklist[index];
    const text = mergedValue(step.text, change, `Step ${index + 1}`).trim();
    if (!text) throw new Error(`Enter text for step ${index + 1}.`);
    if (text !== step.text) {
      if (checklist === saved.checklist) checklist = [...checklist];
      checklist[index] = { ...step, text };
    }
  }
  if (title === saved.title && important === saved.important && followUp === saved.followUp &&
      timing === saved && checklist === saved.checklist) return saved;
  return { ...saved, title, important, followUp, reminderAt: timing.reminderAt, shortTest: timing.shortTest, checklist };
}
