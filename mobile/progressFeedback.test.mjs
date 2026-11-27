import assert from 'node:assert/strict';
import test from 'node:test';
import { followupAt, freshChemistryChecklist } from './taskEngine.ts';
import { completionMessage, sameFollowup, updatedFollowup, verifiedFollowup } from './progressFeedback.ts';

const now = Date.UTC(2026, 10, 27, 13);
const task = {
  id: 'chem', title: 'Study for chemistry', revision: 1, completedAt: null, requestIds: [],
  checklist: freshChemistryChecklist(), followUp: true, shortTest: true, reminderAt: now - 1_000,
};
const followup = {
  id: 'insisto-task-chem-v1-followup', taskId: task.id, revision: 1, kind: 'followup',
  dueAt: followupAt(task), body: 'Next: Review chapter 4 notes',
};
const snapshot = { tasks: [task], permission: 'allowed', pending: [followup], issues: {} };

test('progress feedback uses exactly one verified, still-future native follow-up', () => {
  const read = (changes = {}, time = now) => verifiedFollowup({ ...snapshot, ...changes }, task.id, time);
  const unrelated = { ...followup, id: 'other-id', taskId: 'other' };
  assert.equal(read({ pending: [unrelated, followup] }), followup);
  assert.equal(verifiedFollowup(null, task.id, now), undefined);
  assert.equal(read({}, followup.dueAt), undefined);
  for (const pending of [
    [], null, [followup, followup], [followup, { ...followup, id: 'stale-id' }],
    [followup, { ...followup, taskId: '', kind: 'initial' }], [followup, { ...followup, taskId: 'other' }],
    [{ ...followup, body: 'Next: stale' }], [{ ...followup, id: 'incorrect' }],
    [{ ...followup, revision: 2 }], [{ ...followup, dueAt: followup.dueAt + 1 }],
  ]) assert.equal(read({ pending }), undefined);
  for (const permission of ['ask', 'settings', 'unknown']) assert.equal(read({ permission }), undefined);
  assert.equal(read({ issues: { '*': 'Read failed.' } }), undefined);
  assert.equal(read({ issues: { chem: 'Retry.' } }), undefined);
  assert.equal(read({ issues: { other: 'Retry.' } }), followup);
});

test('an updated receipt requires changed wording in the same slot and is revalidated against live data', () => {
  const checked = { ...task, checklist: task.checklist.map((step, i) => ({ ...step, checked: i === 0 })) };
  const after = { ...followup, body: 'Next: Do five practice problems' };
  const readback = verifiedFollowup({ ...snapshot, tasks: [checked], pending: [after] }, task.id, now);
  assert.equal(updatedFollowup(followup, readback), after);
  assert.equal(updatedFollowup(after, followup), followup); // Uncheck restored the first step.
  assert.equal(sameFollowup(after, { ...after }), true);
  assert.equal(sameFollowup(after, followup), false);
  assert.equal(sameFollowup(undefined, undefined), false);
  for (const changes of [{ revision: 2 }, { dueAt: after.dueAt + 1 }, { id: 'other' }, { taskId: 'other' }, { kind: 'initial' }]) {
    assert.equal(updatedFollowup(followup, { ...after, ...changes }), undefined);
    assert.equal(sameFollowup(after, { ...after, ...changes }), false);
  }
  for (const other of [undefined, followup, { ...after, body: ' ' }]) {
    assert.equal(updatedFollowup(followup, other), undefined);
    assert.equal(updatedFollowup(other, followup), undefined);
  }
});

test('completion copy requires an accepted completion and a clean scoped queue observation', () => {
  const done = { ...task, completedAt: now, requestIds: ['prior-request'] };
  const read = (changes, prior = true) => completionMessage({
    ...snapshot, tasks: [done], pending: [], ...changes,
  }, task.id, prior);
  const uncertain = 'Completion saved. Reminder cleanup still needs verification.';
  assert.equal(read({ tasks: [task] }), '');
  assert.equal(read({ tasks: [] }), '');
  assert.equal(read({}, false), 'Task completed.');
  assert.equal(read({}), 'Task completed. No follow-up pending.');
  assert.equal(read({ pending: [{ ...followup, id: 'unrelated', taskId: 'other' }] }), 'Task completed. No follow-up pending.');
  for (const changes of [
    { pending: null }, { permission: 'unknown' }, { issues: { chem: 'Retry.' } }, { issues: { '*': 'Read failed.' } },
    { pending: [followup] }, { pending: [{ ...followup, taskId: '', revision: 0, kind: 'initial', dueAt: 0 }] },
    { pending: [{ ...followup, id: 'prior-request', taskId: '' }] },
  ]) assert.equal(read(changes), uncertain);
});
