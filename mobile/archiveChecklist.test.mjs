import test from 'node:test';
import assert from 'node:assert/strict';
import { createChecklistEditPatch, createTaskEngine, freshChemistryChecklist } from './taskEngine.ts';
import { decodeTasks, encodeTasks } from './taskStorageCodec.ts';

function fixture() {
  const now = 1_800_000_000_000;
  const state = { raw: null, serial: 0, failWrite: '', failReadQueue: false, holdCancellation: false };
  const requests = new Map();
  const calls = [];
  const deps = {
    now: () => now, newId: () => 'task-' + ++state.serial,
    read: async () => decodeTasks(state.raw),
    write: async rows => {
      if (state.failWrite === 'before') throw Error('storage unavailable');
      state.raw = encodeTasks(rows);
      if (state.failWrite === 'after') throw Error('lost write acknowledgement');
    },
    permission: async () => 'allowed',
    queue: {
      async pending() {
        if (state.failReadQueue) throw Error('queue unavailable');
        return [...requests.values()];
      },
      async schedule(request) {
        calls.push(['schedule', request.id]);
        requests.set(request.id, request);
        return request.id;
      },
      async cancel(id) {
        calls.push(['cancel', id]);
        if (!state.holdCancellation) requests.delete(id);
      },
    },
  };
  const engine = createTaskEngine(deps);
  const draft = { title: 'Study for chemistry', firstStep: '', important: false, reminderAt: now + 300_000,
    followUp: true, shortTest: false };
  return { state, deps, engine, draft, calls, requests };
}

test('composed Chemistry uses the same next-step follow-up, deadline and ID, isolated from another task', async () => {
  const { engine, draft, calls, deps } = fixture();
  const legacy = (await engine.save({ ...draft, checklist: freshChemistryChecklist() })).tasks[0];
  const ownSteps = freshChemistryChecklist().map((step, i) => ({ ...step, id: 'chosen-' + i }));
  const saved = await engine.save({ ...draft, checklistTemplate: 'composed', checklist: ownSteps });
  const composed = saved.tasks[1];
  const followup = saved.pending.find(r => r.taskId === composed.id && r.kind === 'followup');
  assert.equal(followup.body, 'Next: Review chapter 4 notes');
  const unrelated = saved.pending.filter(r => r.taskId === legacy.id);
  calls.length = 0;
  const checked = await engine.setStepChecked(composed.id, ownSteps[0].id, true);
  assert.deepEqual(checked.pending.filter(r => r.taskId === composed.id && r.kind === 'followup'),
    [{ ...followup, body: 'Next: Do five practice problems' }]);
  assert.deepEqual(calls, [['schedule', followup.id]]);
  assert.deepEqual(checked.pending.filter(r => r.taskId === legacy.id), unrelated);
  const reopened = (await createTaskEngine(deps).refresh()).tasks[1];
  assert.deepEqual(reopened.checklist, ownSteps.map((step, i) => ({ ...step, checked: i === 0 })));
  assert.equal(reopened.checklistTemplate, 'composed');
  const done = await engine.complete(composed.id);
  assert.deepEqual(done.pending, unrelated);
});

test('concurrent composed edits preserve the selected order, latest checkmarks and independent appends', async () => {
  const { engine, draft, calls } = fixture();
  const step = (id, text) => ({ id, text, checked: false });
  const initial = step('one', 'Read notes');
  const opening = (await engine.save({ ...draft, checklistTemplate: 'composed', checklist: [initial] })).tasks[0];
  const append = row => createChecklistEditPatch(opening, { ...opening, checklist: [initial, row] });
  const a = append(step('second', 'Write formulas'));
  const b = append(step('third', '  Test formulas  '));
  await engine.editChecklist(opening.id, a);
  await engine.setStepChecked(opening.id, 'one', true);
  const after = await engine.editChecklist(opening.id, b);
  assert.deepEqual(after.tasks[0].checklist, [{ ...initial, checked: true }, step('second', 'Write formulas'),
    step('third', 'Test formulas')]);
  assert.equal(after.pending.find(r => r.kind === 'followup').body, 'Next: Write formulas');
  await engine.setStepChecked(opening.id, 'third', true);
  calls.length = 0;
  const retry = await engine.editChecklist(opening.id, b);
  assert.equal(retry.tasks[0].checklist[2].checked, true);
  await assert.rejects(engine.editChecklist(opening.id, append(step('third', 'Conflicting addition'))), /changed/i);
  assert.deepEqual(calls, []);
});

test('only completed records can be archived; only an archived record can be deleted; both persist by task ID', async () => {
  const { engine, draft, calls, deps } = fixture();
  const first = (await engine.save(draft)).tasks[0];
  const other = (await engine.save(draft)).tasks[1];
  await assert.rejects(engine.archive(first.id), /completed/i);
  await assert.rejects(engine.deleteArchived(other.id), /archived/i);
  const done = await engine.complete(first.id);
  await assert.rejects(engine.deleteArchived(first.id), /archived/i);
  calls.length = 0;
  const [archived, repeated] = await Promise.all([engine.archive(first.id), engine.archive(first.id)]);
  assert.deepEqual(archived.tasks[0], { ...done.tasks[0], archivedAt: deps.now() });
  assert.deepEqual(repeated.tasks, archived.tasks);
  const restarted = createTaskEngine(deps);
  assert.deepEqual((await restarted.refresh()).tasks, archived.tasks);
  const [deleted, alreadyDeleted] = await Promise.all([restarted.deleteArchived(first.id), restarted.deleteArchived(first.id)]);
  assert.deepEqual(deleted.tasks, [other]);
  assert.deepEqual(alreadyDeleted.pending, done.pending);
  assert.deepEqual((await createTaskEngine(deps).refresh()).tasks, [other]);
  assert.deepEqual(calls, []);
});

test('delete retains the archive and request identifiers while cleanup is unresolved and retries only its requests', async () => {
  const { engine, draft, calls, requests, state, deps } = fixture();
  const target = (await engine.save(draft)).tasks[0];
  const other = (await engine.save(draft)).tasks[1];
  const untouched = [...requests.values()].filter(r => r.taskId === other.id);
  state.holdCancellation = true;
  await engine.complete(target.id);
  const bad = requests.get(target.requestIds[0]);
  requests.set(bad.id, { ...bad, taskId: '', dueAt: 0 }); // Owned request, unreadable task metadata.
  const archived = await engine.archive(target.id);
  assert.deepEqual(archived.tasks[0].requestIds, target.requestIds);
  calls.length = 0;
  state.failReadQueue = true;
  await assert.rejects(engine.deleteArchived(target.id), /cleanup.*still archived/i);
  state.failReadQueue = false;
  await assert.rejects(engine.deleteArchived(target.id), /cleanup.*still archived/i);
  assert.ok((await deps.read())[0].archivedAt);
  state.holdCancellation = false;
  const deleted = await createTaskEngine(deps).deleteArchived(target.id);
  assert.deepEqual(deleted.tasks, [other]);
  assert.deepEqual(deleted.pending, untouched);
  assert.ok(calls.every(([op, id]) => op === 'cancel' && target.requestIds.includes(id)));
});

test('archive and delete keep the prior record on write failure and recognize a durable write with a lost acknowledgement', async () => {
  const { engine, draft, state, calls, deps } = fixture();
  const target = (await engine.save(draft)).tasks[0];
  await engine.complete(target.id);
  calls.length = 0;
  state.failWrite = 'before';
  await assert.rejects(engine.archive(target.id), /try archive again/i);
  assert.equal((await deps.read())[0].archivedAt, undefined);
  state.failWrite = 'after';
  assert.ok((await engine.archive(target.id)).tasks[0].archivedAt);
  state.failWrite = 'before';
  await assert.rejects(engine.deleteArchived(target.id), /try deleting/i);
  assert.ok((await deps.read())[0].archivedAt);
  state.failWrite = 'after';
  assert.deepEqual((await engine.deleteArchived(target.id)).tasks, []);
  assert.deepEqual(await deps.read(), []);
  assert.deepEqual(calls, []);
});

test('invalid composed steps and an archive marker on an open task cannot enter the saved model', async () => {
  const { engine, draft, state } = fixture();
  const valid = { id: 'mine', text: 'Read', checked: false };
  for (const checklist of [[], [valid, valid], [{ ...valid, id: '' }], [{ ...valid, text: ' ' }]]) {
    await assert.rejects(engine.save({ ...draft, checklistTemplate: 'composed', checklist }), /step/i);
  }
  assert.equal(state.raw, null);
  const task = (await engine.save({ ...draft, checklistTemplate: 'composed', checklist: [valid] })).tasks[0];
  assert.throws(() => decodeTasks(encodeTasks([{ ...task, archivedAt: task.createdAt }])), /saved task record/i);
  assert.throws(() => decodeTasks(encodeTasks([{ ...task, checklist: [] }])), /saved task record/i);
});
