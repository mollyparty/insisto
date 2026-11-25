import assert from 'node:assert/strict';
import test from 'node:test';
import { freshMathChecklist } from './mathChecklist.ts';
import { decodeTasks, encodeTasks } from './taskStorageCodec.ts';

const task = {
  id: 'test-chemistry',
  revision: 1,
  createdAt: 1795464000000,
  reminderAt: 1795467600000,
  completedAt: null,
  title: 'Study for chemistry',
  firstStep: 'Review chapter 4 notes',
  important: false,
  followUp: true,
  shortTest: false,
  requestIds: ['native-initial', 'native-followup'],
};

test('saved task preferences, native request IDs and completion survive a storage round trip', () => {
  const completed = { ...task, id: 'finished-task', completedAt: task.reminderAt, requestIds: [] };
  assert.deepEqual(decodeTasks(encodeTasks([task, completed])), [task, completed]);
  assert.deepEqual(decodeTasks(null), []);
});

test('malformed, incompatible and duplicate storage never become an empty task list', () => {
  for (const raw of [
    '{', 'null', JSON.stringify({ version: 2, tasks: [] }),
    encodeTasks([task, task]), encodeTasks([{ ...task, reminderAt: '18:30' }]),
    encodeTasks([{ ...task, requestIds: [42] }]), encodeTasks([{ ...task, id: '*' }]),
  ]) {
    assert.throws(() => decodeTasks(raw));
  }
});

test('v1 tasks without checklist fields retain their first step and original request IDs', () => {
  const legacy = JSON.stringify({ version: 1, tasks: [task] });
  const [loaded] = decodeTasks(legacy);
  assert.deepEqual(loaded, task);
  assert.equal('checklist' in loaded, false);
  assert.equal('checklistFollowup' in loaded, false);
});

test('ordered checklist progress and each follow-up ledger state survive relaunch', () => {
  const checklist = [
    { id: 'step-diagram', text: 'Label the diagram', checked: true },
    { id: 'step-notes', text: 'Review chapter 4 notes', checked: false },
  ];
  for (const state of ['armed', 'suppressed', 'closed']) {
    const record = {
      ...task, checklist,
      checklistFollowup: { id: 'native-followup', dueAt: task.reminderAt + 1800000, state },
    };
    assert.deepEqual(decodeTasks(encodeTasks([record])), [record]);
  }
  const noSteps = { ...task, checklist: [] };
  assert.deepEqual(decodeTasks(encodeTasks([noSteps])), [noSteps]);
});

test('invalid checklist steps and ledgers never erase or silently coerce saved progress', () => {
  const valid = { id: 'first', text: 'Read', checked: false };
  for (const checklist of [
    null, {}, [null], [{ ...valid, id: ' ' }], [valid, { ...valid, text: 'Write' }],
    [{ ...valid, text: '' }], [{ ...valid, checked: 1 }], [{ id: 'old', text: 'Missing check state' }],
  ]) {
    assert.throws(() => decodeTasks(encodeTasks([{ ...task, checklist }])));
  }
  const dueAt = task.reminderAt + 1800000;
  for (const checklistFollowup of [
    null, {}, { id: '', dueAt, state: 'armed' }, { id: 'second', dueAt: '18:30', state: 'armed' },
    { id: 'second', dueAt, state: 'delivered' },
  ]) {
    assert.throws(() => decodeTasks(encodeTasks([{ ...task, checklistFollowup }])));
  }
});

test('an edited Math task reopens alongside another Math instance and unmarked version-1 tasks', () => {
  const chemistry = {
    ...task, firstStep: '', checklist: [
      { id: 'notes', text: 'Review chapter 4 notes', checked: true },
      { id: 'problems', text: 'Do five practice problems', checked: false },
      { id: 'mistakes', text: 'Review your mistakes', checked: false },
    ],
    checklistFollowup: { id: 'native-followup', dueAt: task.reminderAt + 1800000, state: 'armed' },
  };
  const makeMath = id => ({
    ...task, id, title: 'Study for math', firstStep: '', checklistTemplate: 'math',
    checklist: freshMathChecklist(), requestIds: [id + '-initial', id + '-followup'],
    checklistFollowup: { id: id + '-followup', dueAt: task.reminderAt + 1800000, state: 'armed' },
  });
  const edited = makeMath('math-a');
  const untouched = makeMath('math-b');
  edited.checklist[0].text = 'Solve two slope problems';
  edited.checklist[0].checked = true;
  edited.checklist[1].text = edited.checklist[0].text;
  const ordinary = { ...task, id: 'ordinary', title: 'Study for math' };
  const saved = [ordinary, chemistry, edited, untouched];
  const raw = encodeTasks(saved);
  assert.equal(JSON.parse(raw).version, 1);
  const reopened = decodeTasks(raw);
  assert.deepEqual(reopened, saved);
  assert.ok(!Object.hasOwn(reopened[0], 'checklistTemplate'));
  assert.ok(!Object.hasOwn(reopened[1], 'checklistTemplate'));
  assert.notEqual(reopened[2].checklist[0].id, reopened[2].checklist[1].id);
  assert.equal(reopened[3].checklist[0].text, 'Review class notes');
  assert.equal(reopened[3].checklist[0].checked, false);
});

test('unknown markers and invalid fixed Math rows are rejected before task loading', () => {
  const steps = freshMathChecklist();
  const math = { ...task, id: 'math', checklistTemplate: 'math', checklist: steps };
  for (const invalid of [
    { ...math, checklistTemplate: null }, { ...math, checklistTemplate: 'unknown' },
    { ...math, checklist: undefined }, { ...math, checklist: steps.slice(0, 2) },
    { ...math, checklist: [steps[1], steps[0], steps[2]] },
    { ...math, checklist: [steps[0], { ...steps[1], id: 'missing' }, steps[2]] },
    { ...math, checklist: [steps[0], { ...steps[1], text: '  ' }, steps[2]] },
    { ...math, checklist: [steps[0], { ...steps[1], checked: 'yes' }, steps[2]] },
  ]) {
    assert.throws(() => decodeTasks(encodeTasks([task, invalid])), /saved task record/i);
  }
});
