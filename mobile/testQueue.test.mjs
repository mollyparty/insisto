import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cancelFollowup, FOLLOWUP_SECONDS, INITIAL_SECONDS, ownedAlert,
  OWNER, resetTest, scheduleRun,
} from './testQueue.ts';

function fixture() {
  const raw = new Map();
  const cancelled = [];
  const queue = {
    async pending() {
      return [...raw].map(([id, data]) => ownedAlert(id, data)).filter(Boolean);
    },
    async schedule(alert) {
      // Some runtimes scope native identifiers to the project.
      const id = 'native/' + alert.id;
      raw.set(id, {
        owner: OWNER, runId: alert.runId, dueAt: alert.dueAt, kind: alert.kind,
      });
      return alert.id;
    },
    async cancel(id) {
      cancelled.push(id);
      raw.delete(id);
    },
  };
  return { raw, cancelled, queue };
}

test('the native queue confirms both distinct requests at their intended times', async t => {
  const start = Date.UTC(2026, 10, 24, 12);
  t.mock.timers.enable({ apis: ['Date'], now: start });
  const { queue } = fixture();
  const [first, second] = await scheduleRun(queue);
  assert.equal(first.kind, 'initial');
  assert.equal(second.kind, 'followup');
  assert.equal(first.dueAt, start + INITIAL_SECONDS * 1000);
  assert.equal(second.dueAt, start + FOLLOWUP_SECONDS * 1000);
  assert.equal(first.runId, second.runId);
  assert.notEqual(first.id, second.id);
  assert.ok(first.id.startsWith('native/'));
  await assert.rejects(scheduleRun(queue), /already pending/);
  assert.deepEqual(await queue.pending(), [first, second]);
});

test('a fractional starting second rounds both due times up to whole seconds', async t => {
  const second = Date.UTC(2026, 10, 24, 12);
  t.mock.timers.enable({ apis: ['Date'], now: second + 321 });
  const { queue } = fixture();
  const [initial, followup] = await scheduleRun(queue);
  assert.equal(initial.dueAt, second + (INITIAL_SECONDS + 1) * 1000);
  assert.equal(followup.dueAt, second + (FOLLOWUP_SECONDS + 1) * 1000);
});

test('a confirmed cancellation targets only the pending follow-up', async () => {
  const { raw, queue, cancelled } = fixture();
  const [first, second] = await scheduleRun(queue);
  await assert.rejects(cancelFollowup(queue, first), /Choose the follow-up/);
  raw.delete(first.id);
  raw.set('other-initial', { owner: OWNER, runId: 'other', kind: 'initial', dueAt: second.dueAt });
  const checkedAt = await cancelFollowup(queue, second);
  assert.ok(checkedAt < second.dueAt);
  assert.deepEqual(cancelled, [second.id]);
  assert.deepEqual((await queue.pending()).map(alert => alert.id), ['other-initial']);
  await assert.rejects(cancelFollowup(queue, second), /already absent/);
  assert.deepEqual(cancelled, [second.id]);
});

test('early cancellation leaves both requests pending for the lock-screen run', async () => {
  const { queue, cancelled } = fixture();
  const alerts = await scheduleRun(queue);
  await assert.rejects(cancelFollowup(queue, alerts[1]), /initial alert on the locked phone/);
  assert.deepEqual(cancelled, []);
  assert.deepEqual(await queue.pending(), alerts);
});

test('reset removes only Insisto test requests and can be retried', async () => {
  const { raw, queue, cancelled } = fixture();
  const testAlerts = await scheduleRun(queue);
  const foreign = [
    { owner: 'another-app', runId: 'other', kind: 'initial', dueAt: Date.now() },
    { owner: OWNER, runId: 'broken', kind: 'initial', dueAt: 'never' },
  ];
  foreign.forEach((payload, index) => raw.set('foreign-' + index, payload));
  await resetTest(queue);
  await resetTest(queue);
  assert.deepEqual([...raw.values()], foreign);
  assert.deepEqual(cancelled, testAlerts.map(alert => alert.id));
});

test('a partial schedule is rolled back even if the second request was queued before its error', async () => {
  const { raw, queue } = fixture();
  const schedule = queue.schedule;
  queue.schedule = async alert => {
    const id = await schedule(alert);
    if (alert.kind === 'followup') throw new Error('Native scheduling error');
    return id;
  };
  raw.set('foreign', { owner: 'other' });
  await assert.rejects(scheduleRun(queue), /Native scheduling error/);
  assert.deepEqual([...raw.keys()], ['foreign']);
});

test('a missing native confirmation rolls back the other request', async () => {
  const { queue } = fixture();
  const schedule = queue.schedule;
  queue.schedule = alert => alert.kind === 'followup' ? Promise.resolve(alert.id) : schedule(alert);
  await assert.rejects(scheduleRun(queue), /verify both requests/);
  assert.deepEqual(await queue.pending(), []);
});

test('unconfirmed cancellation and reset surface any remaining request', async () => {
  const { raw, queue } = fixture();
  const [first, second] = await scheduleRun(queue);
  raw.delete(first.id);
  queue.cancel = async () => {};
  await assert.rejects(cancelFollowup(queue, second), /still pending/);
  await assert.rejects(resetTest(queue), /Still pending/);
});

test('a stale first queue read is checked again without cancelling a second time', async () => {
  const { raw, queue, cancelled } = fixture();
  const [first, followup] = await scheduleRun(queue);
  raw.delete(first.id);
  const snapshot = await queue.pending();
  const pending = queue.pending;
  let staleReads = 0;
  queue.pending = async () => {
    if (cancelled.length > 0 && staleReads === 0) {
      staleReads++;
      return snapshot;
    }
    return pending();
  };
  assert.ok(await cancelFollowup(queue, followup) < followup.dueAt);
  assert.equal(staleReads, 1);
  assert.deepEqual(cancelled, [followup.id]);
});

test('a successful native removal observed at the due time is ambiguous', async t => {
  const start = Date.UTC(2026, 10, 24, 12);
  t.mock.timers.enable({ apis: ['Date'], now: start });
  const { raw, queue } = fixture();
  const [first, second] = await scheduleRun(queue);
  raw.delete(first.id);
  const cancel = queue.cancel;
  queue.cancel = async id => {
    await cancel(id);
    t.mock.timers.setTime(second.dueAt);
  };
  await assert.rejects(cancelFollowup(queue, second), /after the deadline/);
});
