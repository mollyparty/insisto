import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { compileFunction } from 'node:vm';
import { Children, isValidElement } from 'react';
import * as jsx from 'react/jsx-runtime';
import ts from 'typescript';
import * as engine from './taskEngine.ts';

// Evaluate the screens' initial JSX and style precedence without a native runtime.
// Gestures and navigation have separate rendered and device checks.
const native = {
  View: 'View', Text: 'Text', Pressable: 'Pressable', ScrollView: 'ScrollView',
  StyleSheet: { create: styles => styles, hairlineWidth: 1 },
  Animated: { View: 'AnimatedView', Value: class {} },
  PanResponder: { create: () => ({ panHandlers: {} }) },
  useWindowDimensions: () => ({ width: 393, fontScale: 1 }),
};
const modules = {
  'react/jsx-runtime': jsx,
  react: {
    useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}],
    useEffect() {}, useMemo: fn => fn(), useCallback: fn => fn, useRef: value => ({ current: value }),
  },
  'react-native': native, './taskEngine': engine,
  './BrandLockup': { BrandLockup: () => null }, './useReducedMotion': { useReducedMotion: () => true },
};

function loadScreenModule(file) {
  const source = readFileSync(new URL(file + '.tsx', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, {
    fileName: file + '.tsx',
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const exports = {};
  compileFunction(compiled, ['require', 'exports'])(name => {
    assert.ok(Object.hasOwn(modules, name), 'Unexpected dependency ' + name);
    return modules[name];
  }, exports);
  return exports;
}
modules['./ui'] = loadScreenModule('./ui');
modules['./CompletedTaskActions'] = loadScreenModule('./CompletedTaskActions');
const { TodayScreen, DetailScreen } = loadScreenModule('./TaskScreens');
const { colors } = modules['./ui'];

function surfaces(element) {
  const labels = new Map();
  function visit(node, background) {
    if (typeof node === 'string') {
      labels.set(node, background);
      return;
    }
    if (!isValidElement(node)) return;
    if (typeof node.type === 'function') {
      visit(node.type(node.props), background);
      return;
    }
    const { style, children } = node.props;
    const layers = typeof style === 'function' ? style({ pressed: false }) : style;
    const effective = Object.assign({}, ...[layers].flat(Infinity)).backgroundColor ?? background;
    Children.forEach(children, child => visit(child, effective));
  }
  visit(element);
  return labels;
}

test('open cards match Add task while ordinary rows and completion keep their own surfaces and order', () => {
  const now = Date.now();
  const make = (title, important, completedAt) => ({ id: title, title, important, completedAt, reminderAt: now });
  const highlighted = make('Exam', true, null);
  const ordinary = make('Bag', false, null);
  const recent = make('Receipt', true, now);
  const older = make('Reading', false, now - 1000);
  const snapshot = { tasks: [recent, ordinary, older, highlighted], permission: 'allowed', pending: [], issues: {} };
  const props = { snapshot, now, busy: false, notice: '', recentlyCompletedId: recent.id };
  const today = surfaces(TodayScreen(props));
  const primary = today.get('Add task');
  assert.equal(primary, colors.accent);
  assert.equal(today.get(highlighted.title), primary);
  assert.equal(today.get(ordinary.title), colors.paper);
  assert.equal(today.get(recent.title), colors.ink);
  assert.equal(today.get(older.title), colors.paper);
  assert.deepEqual([...today.keys()].filter(label => snapshot.tasks.some(task => task.title === label)),
    [highlighted.title, ordinary.title, recent.title, older.title]);
  for (const task of [highlighted, ordinary, recent]) {
    const detail = surfaces(DetailScreen({ ...props, task }));
    assert.equal(detail.get(task.title), task.completedAt === null ? primary : colors.ink);
  }
});

test('the saved next step advances even when its updated follow-up cannot be verified', () => {
  const now = Date.UTC(2026, 10, 27, 13);
  const checklist = engine.freshChemistryChecklist();
  const task = {
    id: 'chemistry', title: 'Study for chemistry', revision: 1, important: true, completedAt: null,
    checklist, followUp: true, shortTest: true, reminderAt: now - 1000,
  };
  const followup = {
    id: 'insisto-task-chemistry-v1-followup', kind: 'followup', taskId: task.id,
    revision: task.revision, dueAt: engine.followupAt(task), body: 'Next: Review chapter 4 notes',
  };
  const snapshot = { tasks: [task], permission: 'allowed', pending: [followup], issues: {} };
  const props = { now, task, snapshot, busy: false, notice: '' };
  assert.ok(surfaces(TodayScreen(props)).has('Review chapter 4 notes'));
  assert.ok(surfaces(DetailScreen(props)).has('Follow-up with this step'));

  const progressed = { ...task, checklist: checklist.map((step, i) => ({ ...step, checked: i === 0 })) };
  const stale = { ...snapshot, tasks: [progressed], issues: { chemistry: 'Retry reminders.' } };
  assert.ok(surfaces(TodayScreen({ ...props, snapshot: stale })).has('Do five practice problems'));
  const detail = state => surfaces(DetailScreen({ ...props, task: progressed, snapshot: state }));
  assert.equal(detail(stale).has('Follow-up with this step'), false);
  const updated = { ...stale, issues: {}, pending: [{ ...followup, body: 'Next: Do five practice problems' }] };
  assert.ok(detail(updated).has('Follow-up with this step'));
  for (const state of [{ ...updated, pending: null }, { ...updated, permission: 'settings' }]) {
    assert.equal(detail(state).has('Follow-up with this step'), false);
  }
});
