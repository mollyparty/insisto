import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createTaskEngine, DEFAULT_FOLLOWUP_MS, followupAt, futurePending, nextPending,
  TEST_FOLLOWUP_MS, validateDraft, freshChemistryChecklist, FOLLOWUP_GUARD_MS,
  freshMathChecklist, createMathEditPatch,
} from './taskEngine.ts';

const start = Date.UTC(2026, 10, 24, 12);
function fixture() {
  let sequence = 0;
  const state = { now: start, permission: 'allowed', saved: [], requests: [], scheduled: [], cancelled: [] };
  const deps = {
    now: () => state.now,
    newId: () => `test-${++sequence}`,
    read: async () => structuredClone(state.saved),
    write: async tasks => { state.saved = structuredClone(tasks); },
    permission: async () => state.permission,
    queue: {
      pending: async () => structuredClone(state.requests),
      async schedule(plan) {
        state.scheduled.push(plan);
        const id = `native/${plan.id}`;
        state.requests = [...state.requests.filter(alert => alert.id !== id), {...plan, id}];
        return id;
      },
      async cancel(id) {
        state.cancelled.push(id);
        state.requests = state.requests.filter(alert => alert.id !== id);
      },
    },
  };
  const draft = {
    title: ' Study for chemistry ', firstStep: 'Review chapter 4 notes ', reminderAt: start + 60_000,
    important: false, followUp: true, shortTest: false,
  };
  return {deps, state, draft, engine: createTaskEngine(deps)};
}

test('priority and follow-up are independent, with real task-specific copy and durable native IDs', async () => {
  const {engine, state, draft} = fixture();
  const first = await engine.save({...draft, important: true, followUp: false});
  assert.equal(first.tasks[0].title, 'Study for chemistry');
  assert.equal(first.tasks[0].firstStep, 'Review chapter 4 notes');
  assert.equal(first.tasks[0].important, true);
  assert.deepEqual(first.pending.map(alert => alert.kind), ['initial']);
  assert.match(state.scheduled[0].body, /chemistry exam is tomorrow/i);
  const second = await engine.save(draft);
  const ordinary = second.tasks[1];
  const pending = futurePending(ordinary, second.pending, state.now);
  assert.deepEqual(pending.map(alert => alert.dueAt), [draft.reminderAt, draft.reminderAt + DEFAULT_FOLLOWUP_MS]);
  assert.match(state.scheduled.at(-1).title, /still on your list/i);
  assert.match(state.scheduled.at(-1).body, /Review chapter 4 notes/);
  assert.deepEqual([...state.saved[1].requestIds].sort(), pending.map(alert => alert.id).sort());
  assert.deepEqual(second.issues, {});
});

test('the manual test offset is explicit; ordinary titles receive ordinary reminder copy', async () => {
  const {engine, state, draft} = fixture();
  const result = await engine.save({...draft, shortTest: true, title: 'Pack backpack', firstStep: ''});
  assert.equal(followupAt(result.tasks[0]), draft.reminderAt + TEST_FOLLOWUP_MS);
  assert.doesNotMatch(state.scheduled[0].body, /chemistry|exam/i);
  assert.match(state.scheduled[1].title, /Pack backpack/);
});

test('permission off preserves task, recovery after initial time schedules only future follow-up', async () => {
  const {engine, state, draft} = fixture();
  state.permission = 'ask';
  const skipped = await engine.save(draft);
  assert.equal(skipped.tasks.length, 1);
  assert.deepEqual(skipped.pending, []);
  state.permission = 'settings';
  assert.equal((await engine.refresh()).permission, 'settings');
  state.now = draft.reminderAt + 1000;
  state.permission = 'allowed';
  const recovered = await engine.refresh();
  assert.deepEqual(recovered.pending.map(alert => alert.kind), ['followup']);
  assert.equal(nextPending(recovered.tasks[0], recovered.pending, state.now).kind, 'followup');
  state.now = followupAt(draft) + 1;
  state.requests = [];
  const elapsed = await engine.refresh();
  assert.equal(nextPending(elapsed.tasks[0], elapsed.pending, state.now), undefined);
  assert.equal(state.scheduled.length, 1);
});

test('text edits after the first reminder preserve identity and replace only future eligible alerts', async () => {
  const {engine, state, draft} = fixture();
  const first = await engine.save(draft);
  const id = first.tasks[0].id;
  state.now = draft.reminderAt + 5000;
  state.requests = state.requests.filter(alert => alert.kind === 'followup');
  const updated = await engine.save({...draft, firstStep: 'Start the practice quiz'}, id);
  assert.equal(updated.tasks.length, 1);
  assert.equal(updated.tasks[0].id, id);
  assert.equal(updated.pending.length, 1);
  assert.equal(updated.pending[0].kind, 'followup');
  assert.equal(updated.pending[0].revision, 2);
  assert.match(state.scheduled.at(-1).body, /practice quiz/);
  assert.ok(state.cancelled.includes(first.pending.find(alert => alert.kind === 'followup').id));
  assert.equal(nextPending(updated.tasks[0], first.pending, state.now), undefined);
  await assert.rejects(engine.save({...draft, reminderAt: draft.reminderAt - 1000}, id), /future/);
});

test('priority-only edits and repeated reconciliation leave native requests untouched', async () => {
  const {engine, state, draft} = fixture();
  const first = await engine.save(draft);
  const edited = await engine.save({...draft, important: true}, first.tasks[0].id);
  await engine.refresh();
  assert.deepEqual(first.pending, edited.pending);
  assert.equal(edited.tasks[0].revision, 1);
  assert.equal(edited.tasks[0].important, true);
  assert.equal(state.scheduled.length, 2);
  assert.equal(state.cancelled.length, 0);
});

test('completion and concurrent repeat taps cancel the selected task only and survive relaunch', async () => {
  const {engine, deps, state, draft} = fixture();
  const first = await engine.save(draft);
  const second = await engine.save({...draft, title: 'Read history'});
  const other = second.pending.filter(alert => alert.taskId === second.tasks[1].id);
  const id = first.tasks[0].id;
  const [firstDone, repeatedDone] = await Promise.all([engine.complete(id), engine.complete(id), engine.refresh()]);
  assert.equal(firstDone.didComplete, true);
  assert.equal(repeatedDone.didComplete, false);
  const relaunched = await createTaskEngine(deps).refresh();
  assert.equal(relaunched.tasks[0].completedAt, start);
  assert.deepEqual(relaunched.pending, other);
  assert.deepEqual(relaunched.tasks[0].requestIds, []);
  assert.equal(nextPending(relaunched.tasks[0], first.pending, start), undefined);
  assert.equal(state.cancelled.length, 2);
});

test('partial scheduling and silent native failure show only verified requests and retry without duplication', async () => {
  const {engine, deps, state, draft} = fixture();
  const schedule = deps.queue.schedule;
  deps.queue.schedule = async alert => alert.kind === 'followup' ? 'reported-but-missing' : schedule(alert);
  const partial = await engine.save(draft);
  assert.match(partial.issues[partial.tasks[0].id], /follow-up/);
  assert.deepEqual(partial.pending.map(alert => alert.kind), ['initial']);
  deps.queue.schedule = schedule;
  const recovered = await createTaskEngine(deps).refresh();
  assert.equal(recovered.pending.length, 2);
  assert.equal(Object.keys(recovered.issues).length, 0);
  assert.equal(state.scheduled.filter(alert => alert.kind === 'initial').length, 1);
});

test('interrupted edit after saved intent replaces obsolete alerts on next launch, including duplicate and orphan cleanup', async () => {
  const {engine, deps, state, draft} = fixture();
  const first = await engine.save(draft);
  const taskId = first.tasks[0].id;
  const pending = deps.queue.pending;
  deps.queue.pending = async () => { throw new Error('bridge unavailable'); };
  const interrupted = await engine.save({...draft, reminderAt: draft.reminderAt + 30_000}, taskId);
  assert.equal(interrupted.pending, null);
  assert.equal(state.saved[0].revision, 2);
  state.requests.push({...state.requests[0], taskId: 'orphan', id: 'orphan-alert'});
  deps.queue.pending = pending;
  const relaunched = await createTaskEngine(deps).refresh();
  assert.deepEqual(relaunched.pending.map(alert => alert.revision), [2, 2]);
  assert.ok(state.cancelled.includes('orphan-alert'));
  state.requests.push({...state.requests[0], id: 'duplicate'});
  const cleaned = await engine.refresh();
  assert.equal(cleaned.pending.length, 2);
  assert.equal(state.scheduled.length, 4);
});

test('unconfirmed cancellation preserves completion and exposes cleanup retry even with permission off', async () => {
  const {engine, deps, state, draft} = fixture();
  const first = await engine.save(draft);
  const id = first.tasks[0].id;
  const cancel = deps.queue.cancel;
  deps.queue.cancel = async () => {};
  state.permission = 'settings';
  const failed = await engine.complete(id);
  assert.match(failed.issues[id], /still pending/);
  assert.equal(failed.pending.length, 2);
  assert.equal(state.saved[0].completedAt, start);
  assert.deepEqual(futurePending(failed.tasks[0], failed.pending, start), []);
  deps.queue.cancel = cancel;
  const retried = await engine.complete(id);
  assert.deepEqual(retried.pending, []);
  assert.equal(retried.issues[id], undefined);
});

test('permission read failure keeps matching requests; a storage read failure never clears queue', async () => {
  const {engine, deps, state, draft} = fixture();
  await engine.save(draft);
  deps.permission = async () => { throw new Error('permission read failed'); };
  const unknown = await engine.refresh();
  assert.equal(unknown.permission, 'unknown');
  assert.match(unknown.issues['*'], /permission/);
  assert.equal(state.cancelled.length, 0);
  deps.read = async () => { throw new Error('storage inaccessible'); };
  await assert.rejects(engine.refresh(), /inaccessible/);
  assert.equal(state.cancelled.length, 0);
});

test('durable intent precedes native scheduling and native cleanup', async () => {
  const {engine, deps, state, draft} = fixture();
  const write = deps.write;
  deps.write = async () => { throw new Error('storage full'); };
  await assert.rejects(engine.save(draft), /storage full/);
  assert.equal(state.scheduled.length, 0);
  deps.write = write;
  const first = await engine.save(draft);
  deps.write = async () => { throw new Error('storage full'); };
  await assert.rejects(engine.complete(first.tasks[0].id), /storage full/);
  assert.equal(state.cancelled.length, 0);
  assert.equal(state.saved[0].completedAt, null);
});

test('storage failure after native success recovers actual identifiers from queue on restart', async () => {
  const {engine, deps, state, draft} = fixture();
  const write = deps.write;
  deps.write = async tasks => {
    if (tasks[0].requestIds.length) throw new Error('metadata write failed');
    return write(tasks);
  };
  const partial = await engine.save(draft);
  assert.equal(partial.pending.length, 2);
  assert.match(partial.issues['*'], /IDs/);
  assert.deepEqual(state.saved[0].requestIds, []);
  deps.write = write;
  await createTaskEngine(deps).refresh();
  assert.equal(state.scheduled.length, 2);
  assert.equal(state.saved[0].requestIds.length, 2);
});

test('invalid or elapsed new dates and whitespace-only titles produce actionable errors', () => {
  const {draft} = fixture();
  assert.match(validateDraft({...draft, title: '  '}, null, start), /name/);
  assert.match(validateDraft({...draft, reminderAt: NaN}, null, start), /valid/);
  assert.match(validateDraft({...draft, reminderAt: start}, null, start), /future/);
  assert.equal(validateDraft(draft, null, start), null);
});

test('an edit waits for obsolete removals to be verified before arming replacement alerts', async () => {
  const {engine, deps, state, draft} = fixture();
  const first = await engine.save(draft);
  const id = first.tasks[0].id;
  const cancel = deps.queue.cancel;
  deps.queue.cancel = async () => { throw new Error('temporary cancellation failure'); };
  const edited = await engine.save({...draft, reminderAt: draft.reminderAt + 120_000}, id);
  assert.deepEqual(futurePending(edited.tasks[0], edited.pending, start), []);
  assert.match(edited.issues[id], /still pending/);
  assert.equal(state.scheduled.length, 2);
  deps.queue.cancel = cancel;
  const retried = await engine.refresh();
  assert.equal(retried.pending.length, 2);
  assert.ok(retried.pending.every(alert => alert.revision === 2));
  assert.equal(Object.keys(retried.issues).length, 0);
});

test('when the bridge throws after accepting a request the verified native record wins', async () => {
  const {engine, deps, state, draft} = fixture();
  const schedule = deps.queue.schedule;
  deps.queue.schedule = async alert => { await schedule(alert); throw new Error('late bridge failure'); };
  const saved = await engine.save(draft);
  assert.equal(saved.pending.length, 2);
  assert.equal(Object.keys(saved.issues).length, 0);
  await engine.refresh();
  assert.equal(state.scheduled.length, 2);
});

test('system denial clears previous allowed requests and restores only the eligible subset', async () => {
  const {engine, state, draft} = fixture();
  await engine.save(draft);
  state.permission = 'settings';
  const denied = await engine.refresh();
  assert.deepEqual(denied.pending, []);
  assert.equal(denied.tasks[0].completedAt, null);
  state.now = draft.reminderAt + 100;
  state.permission = 'allowed';
  const restored = await engine.refresh();
  assert.deepEqual(restored.pending.map(alert => alert.kind), ['followup']);
});

// The SDK 58 iOS adapter returns the identifier supplied to the native request.
function chemistryFixture() {
  const f = fixture();
  f.draft.checklist = freshChemistryChecklist();
  f.deps.queue.schedule = async plan => {
    f.state.scheduled.push(structuredClone(plan));
    f.state.requests = [...f.state.requests.filter(row => row.id !== plan.id), structuredClone(plan)];
    return plan.id;
  };
  return f;
}

test('fresh checklist has stable ordered independent steps; manual chemistry retains its legacy copy', async () => {
  const a = freshChemistryChecklist();
  const b = freshChemistryChecklist();
  a[0].checked = true;
  assert.deepEqual(b.map(s => s.text), ['Review chapter 4 notes', 'Do five practice problems', 'Review your mistakes']);
  assert.ok(b.every(s => s.checked === false));
  assert.equal(new Set(a.map(s => s.id)).size, 3);
  const {engine, draft} = fixture();
  const legacy = await engine.save(draft);
  assert.equal(legacy.tasks[0].checklist, undefined);
  assert.match(legacy.pending[1].body, /^First step:/);
});

test('updating the earliest incomplete step replaces the OS body in place and preserves all other slots', async () => {
  const {engine, state, draft} = chemistryFixture();
  const first = await engine.save(draft);
  const task = first.tasks[0];
  const initial = first.pending[0], follow = first.pending[1];
  assert.equal(follow.body, 'Next: Review chapter 4 notes');
  await engine.save({...draft, title: 'Other', checklist: undefined});
  const other = structuredClone(state.requests.filter(row => row.taskId !== task.id));
  const changed = await engine.setStepChecked(task.id, task.checklist[0].id, true);
  assert.equal(changed.tasks[0].revision, task.revision);
  assert.deepEqual(changed.pending.find(row => row.id === initial.id), initial);
  assert.deepEqual(changed.pending.filter(row => row.taskId !== task.id), other);
  assert.deepEqual(changed.pending.find(row => row.id === follow.id), {...follow, body: 'Next: Do five practice problems'});
  assert.equal(changed.tasks[0].completedAt, null);
  assert.deepEqual(state.cancelled, []);
  assert.equal(state.scheduled.length, 5);
  const repeated = await engine.setStepChecked(task.id, task.checklist[0].id, true);
  assert.equal(state.scheduled.length, 5);
  assert.deepEqual(repeated.tasks[0].checklist, changed.tasks[0].checklist);
});

test('checking a later step retains existing follow-up; stale editor cannot overwrite checked steps', async () => {
  const {engine, state, draft} = chemistryFixture();
  const first = await engine.save(draft);
  const task = first.tasks[0];
  await engine.setStepChecked(task.id, task.checklist[1].id, true);
  assert.equal(state.scheduled.length, 2);
  const edited = await engine.save({...draft, important: true}, task.id);
  assert.equal(edited.tasks[0].checklist[1].checked, true);
  assert.equal(edited.tasks[0].revision, task.revision);
  assert.equal(state.scheduled.length, 2);
  await engine.setStepChecked(task.id, task.checklist[0].id, true);
  assert.equal(state.requests.find(row => row.kind === 'followup').body, 'Next: Review your mistakes');
});

test('all checked suppresses only the follow-up; unchecking before original due restores exactly one', async () => {
  const {engine, deps, state, draft} = chemistryFixture();
  const initial = await engine.save(draft);
  const task = initial.tasks[0];
  for (const step of task.checklist) await engine.setStepChecked(task.id, step.id, true);
  assert.deepEqual(state.requests, [initial.pending[0]]);
  assert.equal(state.saved[0].completedAt, null);
  assert.equal(state.saved[0].checklistFollowup.state, 'suppressed');
  const restored = await createTaskEngine(deps).setStepChecked(task.id, task.checklist[1].id, false);
  assert.deepEqual(restored.pending, [initial.pending[0], {...initial.pending[1], body: 'Next: Do five practice problems'}]);
  const recovered = await engine.refresh();
  assert.equal(recovered.pending.length, 2);
  assert.equal(Object.keys(recovered.issues).length, 0);
});

test('lost prior follow-up stays absent across progress, all-checked, permission changes, ordinary edit and restart', async () => {
  const {engine, deps, state, draft} = chemistryFixture();
  const original = await engine.save(draft);
  const task = original.tasks[0];
  state.requests = state.requests.filter(row => row.kind !== 'followup');
  const progress = await engine.setStepChecked(task.id, task.checklist[0].id, true);
  assert.match(progress.issues[task.id], /unverified/);
  assert.equal(state.saved[0].checklistFollowup.state, 'closed');
  for (const step of task.checklist) await engine.setStepChecked(task.id, step.id, true);
  state.permission = 'settings';
  await engine.refresh();
  await engine.setStepChecked(task.id, task.checklist[0].id, false);
  state.permission = 'allowed';
  await createTaskEngine(deps).refresh();
  await engine.save({...draft, title: 'Chemistry practice'}, task.id);
  assert.equal(state.scheduled.filter(row => row.kind === 'followup').length, 1);
});

test('near-deadline progress is saved without replacing or replaying; later retry cannot recreate elapsed follow-up', async () => {
  const {engine, deps, state, draft} = chemistryFixture();
  const original = await engine.save(draft);
  const task = original.tasks[0], follow = original.pending[1];
  state.now = follow.dueAt - FOLLOWUP_GUARD_MS;
  state.requests = [follow];
  const changed = await engine.setStepChecked(task.id, task.checklist[0].id, true);
  assert.match(changed.issues[task.id], /unverified/);
  assert.equal(changed.tasks[0].checklist[0].checked, true);
  assert.deepEqual(state.requests, [follow]);
  state.requests = [];
  state.now = follow.dueAt + 1;
  await createTaskEngine(deps).refresh();
  assert.equal(state.scheduled.length, 2);
});

test('disappearance between immediate fresh reads blocks a same-id update before the original deadline', async () => {
  const {engine, state, deps, draft} = chemistryFixture();
  const task = (await engine.save(draft)).tasks[0];
  const read = deps.queue.pending;
  let checks = 0;
  deps.queue.pending = async () => {
    if (++checks === 3) state.requests = state.requests.filter(row => row.kind !== 'followup');
    return read();
  };
  const changed = await engine.setStepChecked(task.id, task.checklist[0].id, true);
  assert.match(changed.issues[task.id], /unverified/);
  assert.equal(state.scheduled.length, 2);
  await createTaskEngine(deps).refresh();
  assert.equal(state.scheduled.length, 2);
});

test('stale body retained by native scheduler shows uncertainty and can retry only against the existing request', async () => {
  const {engine, deps, state, draft} = chemistryFixture();
  const original = await engine.save(draft);
  const task = original.tasks[0], follow = original.pending[1];
  const schedule = deps.queue.schedule;
  deps.queue.schedule = async plan => plan.id;
  const failed = await engine.setStepChecked(task.id, task.checklist[0].id, true);
  assert.match(failed.issues[task.id], /different text/);
  assert.equal(failed.pending.find(row => row.id === follow.id).body, follow.body);
  assert.equal(futurePending(failed.tasks[0], failed.pending, state.now).some(row => row.kind === 'followup'), false);
  deps.queue.schedule = schedule;
  const retried = await createTaskEngine(deps).refresh();
  assert.equal(retried.pending.find(row => row.id === follow.id).body, 'Next: Do five practice problems');
  assert.equal(retried.issues[task.id], undefined);
});

test('interruption after same-ID replacement and before final queue read recovers latest native body without adds', async () => {
  const {engine, deps, state, draft} = chemistryFixture();
  const task = (await engine.save(draft)).tasks[0];
  const schedule = deps.queue.schedule, read = deps.queue.pending;
  deps.queue.schedule = async plan => {
    const id = await schedule(plan);
    deps.queue.pending = async () => { throw new Error('bridge disconnected'); };
    return id;
  };
  const interrupted = await engine.setStepChecked(task.id, task.checklist[0].id, true);
  assert.equal(interrupted.pending, null);
  assert.equal(state.saved[0].checklist[0].checked, true);
  deps.queue.pending = read;
  const relaunched = await createTaskEngine(deps).refresh();
  assert.equal(relaunched.pending.find(row => row.kind === 'followup').body, 'Next: Do five practice problems');
  assert.equal(state.scheduled.length, 3);
});

test('interrupted suppression cannot grant permission to replay an absent follow-up', async () => {
  const {engine, deps, state, draft} = chemistryFixture();
  const task = (await engine.save(draft)).tasks[0];
  for (const step of task.checklist.slice(0, 2)) await engine.setStepChecked(task.id, step.id, true);
  const write = deps.write;
  deps.write = async tasks => {
    if (tasks[0].checklistFollowup?.state === 'suppressed') throw new Error('lost confirmation');
    await write(tasks);
  };
  await engine.setStepChecked(task.id, task.checklist[2].id, true);
  assert.equal(state.saved[0].checklistFollowup.state, 'closed');
  deps.write = write;
  const restored = await createTaskEngine(deps).setStepChecked(task.id, task.checklist[2].id, false);
  assert.equal(restored.pending.some(row => row.kind === 'followup'), false);
  assert.match(restored.issues[task.id], /unverified/);
});

test('completion racing progress is durable; later changes cannot reopen the task', async () => {
  const {engine, state, draft} = chemistryFixture();
  const task = (await engine.save(draft)).tasks[0];
  await Promise.all([engine.setStepChecked(task.id, task.checklist[0].id, true), engine.complete(task.id)]);
  await assert.rejects(engine.setStepChecked(task.id, task.checklist[0].id, false), /completed/);
  assert.equal(state.saved[0].completedAt, start);
  assert.deepEqual(state.requests, []);
  assert.deepEqual((await engine.refresh()).pending, []);
});

test('permission-denied progress and follow-up disabled leave no follow-up; known permission restoration arms only a future eligible alert', async () => {
  const {engine, state, draft} = chemistryFixture();
  state.permission = 'ask';
  const task = (await engine.save(draft)).tasks[0];
  await engine.setStepChecked(task.id, task.checklist[0].id, true);
  assert.deepEqual(state.requests, []);
  state.now = task.reminderAt + 1;
  state.permission = 'allowed';
  const recovered = await engine.refresh();
  assert.deepEqual(recovered.pending.map(row => row.body), ['Next: Do five practice problems']);
  await engine.save({...draft, followUp: false}, task.id);
  await engine.setStepChecked(task.id, task.checklist[1].id, true);
  assert.deepEqual(state.requests, []);
});

test('a final check near or after the due time saves progress and leaves a lingering native request alone', async () => {
  for (const delta of [-1, 0, 1]) {
    const {engine, state, draft} = chemistryFixture();
    const task = (await engine.save(draft)).tasks[0];
    for (const step of task.checklist.slice(0, 2)) await engine.setStepChecked(task.id, step.id, true);
    const follow = state.requests.find(row => row.kind === 'followup');
    state.requests = [follow];
    state.now = follow.dueAt + delta;
    const changed = await engine.setStepChecked(task.id, task.checklist[2].id, true);
    assert.match(changed.issues[task.id], /unverified/);
    assert.ok(state.saved[0].checklist.every(step => step.checked));
    assert.equal(state.saved[0].completedAt, null);
    assert.deepEqual(state.requests, [follow]);
    assert.deepEqual(state.cancelled, []);
  }
});

test('a failed final-step suppression reports the remaining native alert; retry verifies removal', async () => {
  const {engine, deps, state, draft} = chemistryFixture();
  const task = (await engine.save(draft)).tasks[0];
  for (const step of task.checklist.slice(0, 2)) await engine.setStepChecked(task.id, step.id, true);
  const cancel = deps.queue.cancel;
  deps.queue.cancel = async () => {};
  const failed = await engine.setStepChecked(task.id, task.checklist[2].id, true);
  assert.match(failed.issues[task.id], /still pending/);
  assert.equal(failed.pending.filter(row => row.kind === 'followup').length, 1);
  deps.queue.cancel = cancel;
  const retry = await engine.refresh();
  assert.equal(retry.issues[task.id], undefined);
  assert.equal(state.saved[0].checklistFollowup.state, 'suppressed');
  assert.deepEqual(state.requests.map(row => row.kind), ['initial']);
});

test('unchecking after a suppressed original deadline cannot arm another alert', async () => {
  const {engine, deps, state, draft} = chemistryFixture();
  const task = (await engine.save(draft)).tasks[0];
  for (const step of task.checklist) await engine.setStepChecked(task.id, step.id, true);
  const calls = state.scheduled.length;
  state.now = followupAt(task) + 1;
  state.requests = [];
  const changed = await createTaskEngine(deps).setStepChecked(task.id, task.checklist[1].id, false);
  assert.match(changed.issues[task.id], /unverified/);
  assert.equal(state.saved[0].checklist[1].checked, false);
  assert.equal(state.scheduled.length, calls);
  assert.deepEqual(state.requests, []);
});

test('a duplicate with a different native identifier cannot verify the expected follow-up', async () => {
  const {engine, state, draft} = chemistryFixture();
  const task = (await engine.save(draft)).tasks[0];
  const follow = state.requests.find(row => row.kind === 'followup');
  state.requests.push({...follow, id: 'duplicate', body: 'Next: Do five practice problems'});
  const changed = await engine.setStepChecked(task.id, task.checklist[0].id, true);
  const ownedFollowups = changed.pending.filter(row => row.kind === 'followup');
  assert.deepEqual(ownedFollowups, [{...follow, body: 'Next: Do five practice problems'}]);
  assert.deepEqual(state.cancelled, ['duplicate']);
});

test('concurrent changes read fresh step state; a stale repeated tap does not toggle twice', async () => {
  const {engine, state, draft} = chemistryFixture();
  const task = (await engine.save(draft)).tasks[0];
  await Promise.all([
    engine.setStepChecked(task.id, task.checklist[0].id, true),
    engine.setStepChecked(task.id, task.checklist[1].id, true),
    engine.setStepChecked(task.id, task.checklist[1].id, true),
    engine.refresh(),
  ]);
  assert.deepEqual(state.saved[0].checklist.map(step => step.checked), [true, true, false]);
  assert.deepEqual(state.requests.filter(row => row.kind === 'followup').map(row => row.body), ['Next: Review your mistakes']);
  assert.equal(state.scheduled.length, 4);
});

function mathDraft(draft) {
  return { ...draft, title: 'Study for math', firstStep: '', checklistTemplate: 'math',
    checklist: freshMathChecklist() };
}

async function mathAndChemistry() {
  const f = chemistryFixture();
  const chemistry = (await f.engine.save(f.draft)).tasks[0];
  const math = (await f.engine.save(mathDraft(f.draft))).tasks[1];
  return { ...f, chemistry, math };
}

function editLabel(opening, stepId, text, fields = {}) {
  const checklist = opening.checklist.map(step => step.id === stepId ? { ...step, text } : step);
  return createMathEditPatch(opening, { ...opening, ...fields, checklist });
}

// Track actual storage and bridge mutations, including a redundant write of identical values.
function countMutations(deps, state) {
  const write = deps.write;
  let writes = 0;
  deps.write = async tasks => { writes++; await write(tasks); };
  return () => ({ writes, adds: state.scheduled.length, removes: state.cancelled.length });
}

test('Math instances with identical titles own independent progress and labels, including duplicate step copy', async () => {
  const { draft, engine, state } = chemistryFixture();
  const seed = mathDraft(draft);
  assert.deepEqual(seed.checklist.map(step => step.text),
    ['Review class notes', 'Solve five practice problems', 'Check and correct your answers']);
  seed.title = 'Study for chemistry';
  seed.checklist[0].text = '  Review equations  ';
  seed.checklist[1].text = 'Review equations';
  const first = (await engine.save(seed)).tasks[0];
  const second = (await engine.save({ ...mathDraft(draft), title: seed.title })).tasks[1];
  assert.notEqual(first.id, second.id);
  assert.equal(first.checklist[0].text, 'Review equations');
  assert.equal(second.checklist[0].text, 'Review class notes');
  assert.ok(state.requests.filter(row => row.kind === 'initial').every(row => !row.body.includes('chemistry')));
  const before = structuredClone(state.requests);
  const additions = state.scheduled.length;
  const check = await engine.setStepChecked(first.id, first.checklist[0].id, true);
  assert.deepEqual(check.tasks[0].checklist.map(step => step.checked), [true, false, false]);
  assert.deepEqual(check.tasks[1], second);
  // The next step ID changed, but its notification wording is identical.
  assert.deepEqual(check.pending, before);
  assert.equal(state.scheduled.length, additions);
  assert.deepEqual(state.cancelled, []);
});

test('stale Math editors merge only their own labels across a checkoff, preserving native identity and Chemistry', async () => {
  const { engine, deps, state, math, chemistry } = await mathAndChemistry();
  const a = structuredClone(math);
  const b = structuredClone(math);
  const initial = state.requests.find(row => row.taskId === math.id && row.kind === 'initial');
  const follow = state.requests.find(row => row.taskId === math.id && row.kind === 'followup');
  const chemistryRows = structuredClone(state.requests.filter(row => row.taskId === chemistry.id));
  const adds = state.scheduled.length;
  await engine.editMath(math.id, editLabel(a, a.checklist[0].id, 'Review algebra notes'));
  await engine.setStepChecked(math.id, math.checklist[0].id, true);
  await engine.editMath(math.id, editLabel(b, b.checklist[1].id, 'Solve two slope problems'));

  const after = await createTaskEngine(deps).refresh();
  assert.equal(after.tasks.find(task => task.id === math.id).revision, math.revision);
  assert.deepEqual(after.tasks.find(task => task.id === math.id).checklist, [
    { ...a.checklist[0], text: 'Review algebra notes', checked: true },
    { ...b.checklist[1], text: 'Solve two slope problems' }, math.checklist[2],
  ]);
  assert.deepEqual(after.pending.filter(row => row.taskId === math.id && row.kind === 'initial'), [initial]);
  assert.deepEqual(after.pending.filter(row => row.taskId === math.id && row.kind === 'followup'),
    [{ ...follow, body: 'Next: Solve two slope problems' }]);
  assert.deepEqual(after.pending.filter(row => row.taskId === chemistry.id), chemistryRows);
  assert.deepEqual(state.scheduled.slice(adds), [
    { ...follow, body: 'Next: Review algebra notes' }, { ...follow, body: 'Next: Solve five practice problems' },
    { ...follow, body: 'Next: Solve two slope problems' },
  ]);
  assert.deepEqual(state.cancelled, []);
});

test('editing an inactive Math label does not repair a missing initial request while its time is still ahead', async () => {
  const { engine, state, math } = await mathAndChemistry();
  state.requests = state.requests.filter(row => row.taskId !== math.id || row.kind !== 'initial');
  const before = structuredClone(state.requests);
  const adds = state.scheduled.length;
  const edited = await engine.editMath(math.id, editLabel(math, math.checklist[1].id, '  Solve two equations  '));
  assert.equal(edited.tasks.find(task => task.id === math.id).checklist[1].text, 'Solve two equations');
  assert.deepEqual(edited.pending, before);
  assert.equal(state.scheduled.length, adds);
  assert.deepEqual(state.cancelled, []);
});

test('active and inactive Math text edits keep an unresolved future initial reminder actionable without repairing it', async () => {
  const { engine, deps, state, math, chemistry } = await mathAndChemistry();
  const initial = state.requests.find(row => row.taskId === math.id && row.kind === 'initial');
  const follow = state.requests.find(row => row.taskId === math.id && row.kind === 'followup');
  const other = structuredClone(state.requests.filter(row => row.taskId === chemistry.id));
  state.requests = state.requests.filter(row => row.id !== initial.id);
  const schedule = deps.queue.schedule;
  deps.queue.schedule = async plan => plan.id === initial.id ? plan.id : schedule(plan);
  const failed = await engine.refresh();
  assert.match(failed.issues[math.id], /reminder/i);
  deps.queue.schedule = schedule;
  const adds = state.scheduled.length;

  const active = await engine.editMath(math.id, editLabel(math, math.checklist[0].id, 'Review formulas'));
  const inactive = await engine.editMath(math.id, editLabel(math, math.checklist[2].id, 'Compare your answers'));
  for (const result of [active, inactive]) {
    assert.match(result.issues[math.id], /reminder|initial/i);
    assert.match(result.issues[math.id], /confirm|retry/i);
    assert.deepEqual(result.pending.filter(row => row.taskId === math.id), [{ ...follow, body: 'Next: Review formulas' }]);
    assert.deepEqual(result.pending.filter(row => row.taskId === chemistry.id), other);
  }
  assert.deepEqual(state.scheduled.slice(adds), [{ ...follow, body: 'Next: Review formulas' }]);
  assert.deepEqual(state.cancelled, []);
});

test('a conflicting step rejects every field atomically; an already-applied Math edit is write-free', async () => {
  const { engine, deps, state, math } = await mathAndChemistry();
  const mutations = countMutations(deps, state);
  const [step] = math.checklist;
  const accepted = editLabel(math, step.id, 'Study variables');
  await engine.editMath(math.id, accepted);
  const before = mutations();
  const stored = structuredClone(state.saved);
  const rows = structuredClone(state.requests);
  await assert.rejects(engine.editMath(math.id, editLabel(math, step.id, 'Study graphs', { title: 'My exam' })),
    /changed|conflict/i);
  await engine.editMath(math.id, accepted);
  assert.deepEqual(mutations(), before);
  assert.deepEqual(state.saved, stored);
  assert.deepEqual(state.requests, rows);
});

test('blank Math labels, a missing changed step, missing task and a Chemistry target cannot mutate storage or alerts', async () => {
  const { engine, deps, state, draft, math, chemistry } = await mathAndChemistry();
  const mutations = countMutations(deps, state);
  const before = mutations();
  const blank = mathDraft(draft);
  blank.checklist[1].text = '   ';
  await assert.rejects(engine.save(blank), /step|blank|text/i);
  await assert.rejects(async () => engine.editMath(math.id, editLabel(math, math.checklist[1].id, '  ')),
    /step|blank|text/i);
  const patch = editLabel(math, math.checklist[0].id, 'A new label');
  const missingStep = structuredClone(patch);
  missingStep.labels[0].id = 'no-such-step';
  await assert.rejects(engine.editMath(math.id, missingStep), /step|changed|available/i);
  await assert.rejects(engine.editMath('absent', patch), /task|available/i);
  await assert.rejects(engine.editMath(chemistry.id, patch), /math|checklist|changed/i);
  assert.deepEqual(mutations(), before);
});

test('a stale label save preserves newer title, priority, absolute schedule and disabled follow-up', async () => {
  const { engine, state, math, chemistry } = await mathAndChemistry();
  const other = structuredClone(state.requests.filter(row => row.taskId === chemistry.id));
  const current = { ...math, title: 'Algebra exam', important: true, reminderAt: math.reminderAt + 240_000,
    shortTest: true, followUp: false };
  const changed = await engine.editMath(math.id, createMathEditPatch(math, current));
  const stored = changed.tasks.find(task => task.id === math.id);
  const onlyMath = state.requests.filter(row => row.taskId === math.id);
  assert.deepEqual(onlyMath.map(row => [row.kind, row.dueAt]), [['initial', current.reminderAt]]);
  assert.deepEqual(state.requests.filter(row => row.taskId === chemistry.id), other);
  const adds = state.scheduled.length, removes = state.cancelled.length;

  const edited = await engine.editMath(math.id, editLabel(math, math.checklist[0].id, 'Factor a polynomial'));
  assert.deepEqual(edited.tasks.find(task => task.id === math.id), {
    ...stored, checklist: [{ ...math.checklist[0], text: 'Factor a polynomial' }, ...math.checklist.slice(1)],
  });
  assert.deepEqual(edited.pending.filter(row => row.taskId === math.id), onlyMath);
  assert.equal(state.scheduled.length, adds);
  assert.equal(state.cancelled.length, removes);
});

test('divergent title and timing changes reject the whole stale save before native or storage writes', async () => {
  const { engine, deps, state, math } = await mathAndChemistry();
  const mutations = countMutations(deps, state);
  await engine.editMath(math.id, createMathEditPatch(math, { ...math, title: 'Math review', shortTest: true }));
  const before = mutations();
  for (const fields of [{ title: 'Written exam' }, { reminderAt: math.reminderAt + 240_000 }]) {
    const patch = editLabel(math, math.checklist[0].id, 'Unexpected label', fields);
    await assert.rejects(engine.editMath(math.id, patch), /changed|conflict/i);
  }
  assert.equal(state.saved.find(task => task.id === math.id).checklist[0].text, 'Review class notes');
  assert.deepEqual(mutations(), before);
});

test('Math text edited while permission is off becomes the sole still-future request after recovery', async () => {
  const { engine, deps, state, draft } = chemistryFixture();
  state.permission = 'settings';
  const task = (await engine.save(mathDraft(draft))).tasks[0];
  state.now = task.reminderAt + 10_000;
  const denied = await engine.editMath(task.id, editLabel(task, task.checklist[0].id, 'Review the graph'));
  assert.deepEqual(denied.pending, []);
  assert.equal(state.scheduled.length, 0);
  state.permission = 'allowed';
  const recovered = await createTaskEngine(deps).refresh();
  assert.deepEqual(recovered.pending.map(row => [row.taskId, row.kind, row.body, row.dueAt]),
    [[task.id, 'followup', 'Next: Review the graph', followupAt(task)]]);
});

test('failure to persist a Math edit keeps the last saved label and existing native requests', async () => {
  const { engine, deps, state, math } = await mathAndChemistry();
  const rows = structuredClone(state.requests);
  const adds = state.scheduled.length;
  deps.write = async () => { throw new Error('Storage unavailable'); };
  await assert.rejects(engine.editMath(math.id, editLabel(math, math.checklist[0].id, 'Draw a graph')),
    /storage unavailable/i);
  assert.equal(state.saved.find(task => task.id === math.id).checklist[0].text, 'Review class notes');
  assert.deepEqual(state.requests, rows);
  assert.equal(state.scheduled.length, adds);
  assert.deepEqual(state.cancelled, []);
});

test('retry of Math text persisted just before a storage error either verifies native copy or reports the stale request', async () => {
  const { engine, deps, state, math, chemistry } = await mathAndChemistry();
  const follow = state.requests.find(row => row.taskId === math.id && row.kind === 'followup');
  const initial = state.requests.find(row => row.taskId === math.id && row.kind === 'initial');
  const other = structuredClone(state.requests.filter(row => row.taskId === chemistry.id));
  const adds = state.scheduled.length;
  const patch = editLabel(math, math.checklist[0].id, 'Review graphs');
  const write = deps.write;
  deps.write = async tasks => {
    await write(tasks);
    throw new Error('Storage acknowledgement lost');
  };
  await assert.rejects(engine.editMath(math.id, patch), /acknowledgement/);
  assert.equal(state.saved.find(task => task.id === math.id).checklist[0].text, 'Review graphs');
  assert.equal(state.scheduled.length, adds);
  assert.deepEqual(state.requests.find(row => row.id === follow.id), follow);
  deps.write = write;

  const retry = await engine.editMath(math.id, patch);
  const expected = { ...follow, body: 'Next: Review graphs' };
  const pending = retry.pending.filter(row => row.taskId === math.id && row.kind === 'followup');
  if (pending.length === 1 && pending[0].body === expected.body) {
    assert.deepEqual(pending, [expected]);
  } else {
    assert.deepEqual(pending, [follow]);
    assert.match(retry.issues[math.id], /follow-up/i);
    assert.match(retry.issues[math.id], /retry/i);
  }
  const recovered = await engine.refresh();
  assert.deepEqual(recovered.pending.filter(row => row.taskId === math.id), [initial, expected]);
  assert.equal(recovered.issues[math.id], undefined);
  assert.deepEqual(state.scheduled.slice(adds), [expected]);
  assert.deepEqual(state.cancelled, []);
  assert.deepEqual(recovered.pending.filter(row => row.taskId === chemistry.id), other);
});

test('Done queued behind a pending Math edit survives refresh; a later stale edit cannot reopen it', async () => {
  const { engine, deps, state, math, chemistry } = await mathAndChemistry();
  const other = structuredClone(state.requests.filter(row => row.taskId === chemistry.id));
  const schedule = deps.queue.schedule;
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  deps.queue.schedule = async plan => {
    started.resolve();
    await release.promise;
    return schedule(plan);
  };
  const patch = editLabel(math, math.checklist[0].id, 'Review polynomials');
  const editing = engine.editMath(math.id, patch);
  await Promise.race([started.promise, editing.then(() => { throw new Error('Expected active-label replacement'); })]);
  const refreshing = engine.refresh();
  const completing = engine.complete(math.id);
  release.resolve();
  await Promise.all([editing, refreshing, completing]);
  const mutations = countMutations(deps, state);
  const before = mutations();
  await assert.rejects(engine.editMath(math.id, patch), /complet/i);
  assert.deepEqual(mutations(), before);
  const restored = await createTaskEngine(deps).refresh();
  assert.deepEqual(restored.pending, other);
  const completed = restored.tasks.find(task => task.id === math.id);
  assert.equal(completed.completedAt, start);
  assert.equal(completed.checklist[0].text, 'Review polynomials');
  assert.deepEqual(completed.requestIds, []);
});

test('Math edits retain intent after a native readback failure and respect the original deadline guard', async () => {
  const { engine, deps, state, math } = await mathAndChemistry();
  const pending = deps.queue.pending;
  const schedule = deps.queue.schedule;
  const alert = state.requests.find(row => row.taskId === math.id && row.kind === 'followup');
  deps.queue.schedule = async plan => {
    await schedule(plan);
    deps.queue.pending = async () => { throw new Error('readback unavailable'); };
    throw new Error('bridge disconnected after native replacement');
  };
  const result = await engine.editMath(math.id, editLabel(math, math.checklist[0].id, 'Review fractions'));
  assert.equal(result.pending, null);
  assert.equal(state.saved.find(task => task.id === math.id).checklist[0].text, 'Review fractions');
  deps.queue.pending = pending;
  deps.queue.schedule = schedule;
  const adds = state.scheduled.length;
  const resumed = await createTaskEngine(deps).refresh();
  assert.deepEqual(resumed.pending.filter(row => row.id === alert.id), [{ ...alert, body: 'Next: Review fractions' }]);
  assert.equal(state.scheduled.length, adds);
  state.now = alert.dueAt - FOLLOWUP_GUARD_MS;
  const current = resumed.tasks.find(task => task.id === math.id);
  const boundary = await engine.editMath(math.id, editLabel(current, current.checklist[0].id, 'Review diagrams'));
  assert.match(boundary.issues[math.id], /unverified/i);
  assert.equal(boundary.tasks.find(task => task.id === math.id).checklist[0].text, 'Review diagrams');
  assert.deepEqual(boundary.pending.filter(row => row.id === alert.id), [{ ...alert, body: 'Next: Review fractions' }]);
  state.requests = [];
  state.now = alert.dueAt + 1;
  await createTaskEngine(deps).refresh();
  assert.equal(state.scheduled.length, adds);
});

test('a smaller Chemistry step preserves the full task and replaces only its exact pending follow-up', async () => {
  const { engine, state, chemistry, math } = await mathAndChemistry();
  const before = structuredClone(state.requests);
  const adds = state.scheduled.length;
  const step = chemistry.checklist[0];
  const text = 'Read the first page of your chapter 4 notes';
  const result = await engine.renameNextStep(chemistry.id, step.id, step.text, `  ${text}  `);
  const expected = { ...chemistry, checklist: [{ ...step, text }, ...chemistry.checklist.slice(1)] };
  assert.deepEqual(result.tasks, [expected, math]);
  assert.deepEqual(state.saved, [expected, math]);
  const followup = before.find(row => row.taskId === chemistry.id && row.kind === 'followup');
  const replacement = { ...followup, body: `Next: ${text}` };
  assert.deepEqual(result.pending.filter(row => row.id === followup.id), [replacement]);
  assert.deepEqual(result.pending.filter(row => row.id !== followup.id), before.filter(row => row.id !== followup.id));
  assert.deepEqual(state.scheduled.slice(adds), [replacement]);
  assert.deepEqual(state.cancelled, []);
});

test('undoing a scoped rename preserves other checklist edits and declines newer wording', async () => {
  const { engine, state, deps, math } = await mathAndChemistry();
  const [, target, later] = math.checklist;
  await engine.setStepChecked(math.id, math.checklist[0].id, true);
  const smaller = 'Solve one practice problem';
  await engine.renameNextStep(math.id, target.id, target.text, smaller);
  const edited = (await engine.editMath(math.id, editLabel(math, later.id, 'Check the first answer', { important: true })))
    .tasks.find(task => task.id === math.id);
  const undo = await engine.renameNextStep(math.id, target.id, smaller, target.text);
  const restored = undo.tasks.find(task => task.id === math.id);
  assert.deepEqual(restored, { ...edited, checklist: [edited.checklist[0], target, edited.checklist[2]] });
  assert.equal(restored.checklist[0].checked, true);
  assert.equal(restored.important, true);
  assert.equal(restored.checklist[2].text, 'Check the first answer');
  assert.equal(undo.pending.find(row => row.taskId === math.id && row.kind === 'followup').body, `Next: ${target.text}`);

  const renamed = await engine.renameNextStep(math.id, target.id, target.text, smaller);
  const current = renamed.tasks.find(task => task.id === math.id);
  await engine.editMath(math.id, editLabel(current, target.id, 'Solve the last example'));
  const count = countMutations(deps, state);
  const before = count();
  await assert.rejects(engine.renameNextStep(math.id, target.id, smaller, target.text), /next step changed/i);
  assert.deepEqual(count(), before);
});

test('a stale or blank rename never writes, including rapid saves, a newer checkoff or completion', async () => {
  const { engine, state, deps, chemistry } = await mathAndChemistry();
  const [first, second] = chemistry.checklist;
  const count = countMutations(deps, state);
  const before = count();
  await assert.rejects(engine.renameNextStep(chemistry.id, first.id, first.text, '   '), /enter a smaller step/i);
  await assert.rejects(engine.renameNextStep(chemistry.id, second.id, second.text, 'Read one page'), /next step changed/i);
  await assert.rejects(engine.renameNextStep('missing', first.id, first.text, 'Read one page'), /no longer available/i);
  assert.deepEqual(count(), before);

  const rename = () => engine.renameNextStep(chemistry.id, first.id, first.text, 'Read one page');
  const rapid = await Promise.allSettled([rename(), rename()]);
  assert.equal(rapid[0].status, 'fulfilled');
  assert.match(rapid[1].reason.message, /next step changed/i);
  assert.deepEqual(count(), { writes: 1, adds: before.adds + 1, removes: before.removes });
  await engine.setStepChecked(chemistry.id, first.id, true);
  const checked = count();
  await assert.rejects(engine.renameNextStep(chemistry.id, first.id, 'Read one page', first.text), /next step changed/i);
  assert.deepEqual(count(), checked);
  await engine.complete(chemistry.id);
  const completed = count();
  await assert.rejects(engine.renameNextStep(chemistry.id, second.id, second.text, 'One problem'), /task is complete/i);
  assert.deepEqual(count(), completed);
});

test('a failed rename can be retried, and a lost acknowledgement is confirmed before native replacement', async () => {
  const { engine, deps, state, chemistry } = await mathAndChemistry();
  const first = chemistry.checklist[0];
  const smaller = 'Circle one key term';
  const original = structuredClone(state.requests);
  const write = deps.write;
  const rename = () => engine.renameNextStep(chemistry.id, first.id, first.text, smaller);
  deps.write = async () => { throw Error('Storage unavailable'); };
  await assert.rejects(rename(), /try again/i);
  assert.deepEqual(state.saved[0], chemistry);
  assert.deepEqual(state.requests, original);
  deps.write = async rows => { await write(rows); throw Error('Lost acknowledgement'); };
  const accepted = await rename();
  assert.equal(accepted.tasks[0].checklist[0].text, smaller);
  assert.equal(accepted.pending.find(row => row.taskId === chemistry.id && row.kind === 'followup').body, `Next: ${smaller}`);
});

test('a saved rename respects the deadline, absent request, disabled permission and unverified readback', async t => {
  for (const scenario of ['deadline', 'absent', 'permission off', 'readback']) {
    await t.test(scenario, async () => {
      const { engine, deps, state, chemistry, math } = await mathAndChemistry();
      const first = chemistry.checklist[0];
      const smaller = 'Read one paragraph';
      const original = structuredClone(state.requests);
      const follow = original.find(row => row.taskId === chemistry.id && row.kind === 'followup');
      const adds = state.scheduled.length;
      if (scenario === 'deadline') state.now = follow.dueAt - FOLLOWUP_GUARD_MS;
      if (scenario === 'absent') state.requests = state.requests.filter(row => row.id !== follow.id);
      if (scenario === 'permission off') state.permission = 'settings';
      if (scenario === 'readback') {
        const schedule = deps.queue.schedule;
        deps.queue.schedule = async plan => {
          await schedule(plan);
          deps.queue.pending = async () => { throw Error('Queue readback unavailable'); };
          return plan.id;
        };
      }
      const result = await engine.renameNextStep(chemistry.id, first.id, first.text, smaller);
      assert.equal(result.tasks[0].checklist[0].text, smaller);
      assert.deepEqual(state.saved[1], math);
      assert.deepEqual(state.requests.filter(row => row.id !== follow.id), original.filter(row => row.id !== follow.id));
      if (scenario === 'readback') {
        assert.equal(result.pending, null);
        assert.ok(result.issues['*']);
        assert.deepEqual(state.scheduled.slice(adds), [{ ...follow, body: `Next: ${smaller}` }]);
      } else {
        assert.equal(state.scheduled.length, adds);
        if (scenario === 'permission off') {
          assert.equal(result.permission, 'settings');
          assert.deepEqual(state.cancelled, [follow.id]);
        } else {
          assert.match(result.issues[chemistry.id], /unverified/i);
          assert.deepEqual(state.cancelled, []);
        }
      }
    });
  }
});
