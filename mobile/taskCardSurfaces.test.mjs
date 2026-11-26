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
