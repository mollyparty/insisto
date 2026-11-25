import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createTaskEngine, DEFAULT_FOLLOWUP_MS, followupAt, futurePending, nextPending,
  TEST_FOLLOWUP_MS, validateDraft,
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
  await Promise.all([engine.complete(id), engine.complete(id), engine.refresh()]);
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
