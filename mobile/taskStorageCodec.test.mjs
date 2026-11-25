import assert from 'node:assert/strict';
import test from 'node:test';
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
