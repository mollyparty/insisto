import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { compileFunction } from 'node:vm';
import ts from 'typescript';

// Load the production Expo adapter without initializing native modules in Node.
function compileAdapter(file) {
  const source = readFileSync(new URL(file, import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  return compileFunction(compiled, ['require', 'exports']);
}
const loadAdapter = compileAdapter('./taskNative.ts');
function adapterWithScheduledRequests(getAllScheduledNotificationsAsync, overrides = {}) {
  const dependencies = {
    'expo-notifications': { DEFAULT_ACTION_IDENTIFIER: 'tap', getAllScheduledNotificationsAsync },
    './taskEngine': { createTaskEngine: () => ({}) },
    'expo-crypto': {}, 'react-native': {}, './notifications': {}, './taskStorageCodec': {},
    '@react-native-async-storage/async-storage': {},
    ...overrides,
  };
  const adapter = {};
  // Scheduling, cancellation, storage access, and the engine are unavailable to these reads.
  loadAdapter(name => {
    assert.ok(Object.hasOwn(dependencies, name), 'Unexpected native dependency: ' + name);
    return dependencies[name];
  }, adapter);
  return adapter;
}

const data = { owner: 'insisto.tasks.v1', taskId: 'task-a', kind: 'followup', revision: 1, dueAt: 2_000_000_000_000 };
const request = (identifier, body, metadata = data) => ({ identifier, content: { data: metadata, body } });

test('completion requests one standard iOS success haptic and tolerates unavailable feedback', async () => {
  const calls = [];
  const haptics = {
    NotificationFeedbackType: { Success: 'success' },
    notificationAsync: async type => { calls.push(type); },
  };
  const platform = {OS: 'ios'};
  const { playCompletionHaptic } = adapterWithScheduledRequests(undefined, {
    'expo-haptics': haptics, 'react-native': { Platform: platform },
  });
  await playCompletionHaptic();
  assert.deepEqual(calls, ['success']);
  platform.OS = 'android';
  await playCompletionHaptic();
  assert.deepEqual(calls, ['success']);
  platform.OS = 'ios';
  haptics.notificationAsync = async () => { throw new Error('Haptic engine unavailable'); };
  await assert.doesNotReject(playCompletionHaptic());
});

test('inspector reads the current native body, ID and due time again without changing requests', async () => {
  let calls = 0;
  let body = 'Next: Review chapter 4 notes';
  const { inspectTaskQueue } = adapterWithScheduledRequests(async () => {
    calls++;
    return [
      request('request-a', body),
      request('test-harness', 'Diagnostic alert', { ...data, owner: 'insisto.milestone1.local-alerts.v1' }),
    ];
  });
  const before = await inspectTaskQueue();
  assert.deepEqual(before, [{ id: 'request-a', taskId: 'task-a', kind: 'followup',
    revision: 1, dueAt: data.dueAt, body }]);
  body = 'Next: Do five practice problems';
  assert.deepEqual(await inspectTaskQueue(), [{ ...before[0], body }]);
  assert.equal(calls, 2);
});

test('inspector propagates an unavailable native queue instead of reporting an empty one', async () => {
  const { inspectTaskQueue } = adapterWithScheduledRequests(async () => { throw new Error('queue unavailable'); });
  await assert.rejects(inspectTaskQueue(), /queue unavailable/);
});

test('a normal tap on a revised follow-up routes to its owner and repeated responses have one key', () => {
  const { readTaskTap } = adapterWithScheduledRequests();
  const req = request('request-a', 'Next: Do five practice problems');
  const tap = { actionIdentifier: 'tap', notification: { request: req, date: data.dueAt } };
  const target = readTaskTap(tap);
  assert.equal(target.taskId, 'task-a');
  assert.deepEqual(readTaskTap(structuredClone(tap)), target);
  assert.equal(readTaskTap({ ...tap, actionIdentifier: 'dismiss' }), null);
  const diagnostic = request('diagnostic-a', 'Local alert', { ...data, owner: 'insisto.milestone1.local-alerts.v1' });
  assert.equal(readTaskTap({ ...tap, notification: { ...tap.notification, request: diagnostic } }), null);
});

test('identically titled reminders with identical edited wording still open their own task', () => {
  const { readTaskTap } = adapterWithScheduledRequests();
  const tapFor = taskId => {
    const notification = request('insisto-task-' + taskId + '-v1-followup', 'Next: Solve two slope problems', { ...data, taskId });
    notification.content.title = 'Still on your list: Exam review';
    return { actionIdentifier: 'tap', notification: { request: notification, date: data.dueAt } };
  };
  const math = readTaskTap(tapFor('math-a'));
  const chemistry = readTaskTap(tapFor('chemistry-b'));
  assert.equal(math.taskId, 'math-a');
  assert.equal(chemistry.taskId, 'chemistry-b');
  assert.notEqual(math.key, chemistry.key);
});

test('a copy-only replacement passes Expo the original identifier and one-shot absolute date', async () => {
  const submitted = [];
  const expo = {
    SchedulableTriggerInputTypes: { DATE: 'date' },
    scheduleNotificationAsync: async options => {
      submitted.push(options);
      return options.identifier;
    },
  };
  const alerts = {};
  const loadAlerts = compileAdapter('./notifications.ts');
  loadAlerts(name => {
    if (name === './testQueue') return {};
    assert.equal(name, 'expo-notifications');
    return expo;
  }, alerts);
  const id = 'insisto-task-math-a-v1-followup';
  const metadata = { ...data, taskId: 'math-a' };
  const originalBody = 'Next: Solve five practice problems';
  const editedBody = 'Next: Solve two slope problems';
  for (const body of [originalBody, editedBody]) {
    assert.equal(await alerts.scheduleLocalAlert(id, metadata.dueAt, 'Study for math', body, metadata), id);
  }
  const [original, edited] = submitted;
  assert.equal(original.identifier, id);
  assert.equal(original.content.body, originalBody);
  assert.deepEqual(original.content.data, metadata);
  assert.deepEqual(original.trigger, { type: 'date', date: new Date(metadata.dueAt) });
  assert.deepEqual(edited, { ...original, content: { ...original.content, body: editedBody } });
});
