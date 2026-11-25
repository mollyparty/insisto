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
