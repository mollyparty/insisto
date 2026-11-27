import assert from 'node:assert/strict';
import test from 'node:test';
import { identifyReusedChecklist, newDraft } from './taskDraft.ts';

const now = Date.UTC(2026, 10, 27, 15, 30, 45);

test('reusing a checklist takes only its saved title and ordered labels into a normal fresh draft', () => {
  const steps = Object.freeze(['Read the first page of your chapter 4 notes', 'Review your mistakes']);
  const blank = newDraft(undefined, now);
  assert.equal(blank.reminderAt, Date.UTC(2026, 10, 27, 16, 30));
  assert.equal(blank.checklist, undefined);
  const seed = Object.freeze({ title: 'Study for chemistry', steps });
  const draft = newDraft(seed, now);
  const { title, checklist, checklistTemplate, ...settings } = draft;
  assert.equal(checklistTemplate, 'composed');
  assert.equal(title, seed.title);
  assert.deepEqual({ ...settings, title: '' }, blank);
  assert.deepEqual(checklist.map(step => step.text), steps);
  assert.ok(checklist.every(step => step.checked === false));
  assert.equal(new Set(checklist.map(step => step.id)).size, steps.length);
  checklist[0].text = 'Start with the chapter summary';
  assert.equal(seed.steps[0], 'Read the first page of your chapter 4 notes');
});

test('explicit reuse Save gives every remaining row an independent ID, including newly selected suggestions', () => {
  const draft = newDraft({ title: 'Chemistry', steps: ['Rewritten first step', 'Review your mistakes'] }, now);
  const edited = { ...draft, title: 'Chemistry again', checklist: [draft.checklist[1],
    { id: 'chemistry-notes', text: 'Review chapter 4 notes', checked: false }] };
  let serial = 0;
  const nextId = () => `new-${++serial}`;
  const result = identifyReusedChecklist(edited, nextId);
  assert.deepEqual(result.checklist, [
    { id: 'new-1', text: 'Review your mistakes', checked: false },
    { id: 'new-2', text: 'Review chapter 4 notes', checked: false },
  ]);
  assert.equal(result.title, edited.title);
  assert.equal(result.reminderAt, draft.reminderAt);
  assert.equal(edited.checklist[1].id, 'chemistry-notes');
  const noSteps = { ...edited, checklist: undefined, checklistTemplate: undefined };
  assert.equal(identifyReusedChecklist(noSteps, nextId), noSteps);
  assert.equal(serial, 2);
});
