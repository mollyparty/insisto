import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { compileFunction } from 'node:vm';
import ts from 'typescript';

// Load the production Expo adapter without initializing native modules in Node.
const source = readFileSync(new URL('./taskNative.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;
const loadAdapter = compileFunction(compiled, ['require', 'exports']);
function adapterWithScheduledRequests(getAllScheduledNotificationsAsync) {
  const dependencies = {
    'expo-notifications': { DEFAULT_ACTION_IDENTIFIER: 'tap', getAllScheduledNotificationsAsync },
    './taskEngine': { createTaskEngine: () => ({}) },
    'expo-crypto': {}, 'react-native': {}, './notifications': {}, './taskStorageCodec': {},
    '@react-native-async-storage/async-storage': {},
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
