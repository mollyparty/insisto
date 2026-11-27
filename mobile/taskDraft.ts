import type { TaskDraft } from './taskEngine';

export type ChecklistSeed = { title: string; steps: readonly string[] };

export function newDraft(seed?: ChecklistSeed, now = Date.now()): TaskDraft {
  const initial = new Date(now + 60 * 60 * 1000);
  initial.setSeconds(0, 0);
  const draft: TaskDraft = {
    title: seed?.title ?? '', reminderAt: initial.getTime(), important: false,
    followUp: true, firstStep: '', shortTest: false,
  };
  if (!seed?.steps.length) return draft;
  return {
    ...draft, checklistTemplate: 'composed',
    // Local editing keys last until Save, including when earlier rows are removed.
    checklist: seed.steps.map((text, index) => ({ id: `draft-${index}`, text, checked: false })),
  };
}

export function identifyReusedChecklist(draft: TaskDraft, newId: () => string): TaskDraft {
  if (!draft.checklist?.length) return draft;
  return { ...draft, checklist: draft.checklist.map(({ text }) => ({ id: newId(), text, checked: false })) };
}
