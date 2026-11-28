import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { compileFunction } from 'node:vm';
import { Children, isValidElement } from 'react';
import * as jsx from 'react/jsx-runtime';
import ts from 'typescript';
import * as engine from './taskEngine.ts';
import * as progressFeedback from './progressFeedback.ts';

// Evaluate the screens' initial JSX and style precedence without a native runtime.
// Gestures and navigation have separate rendered and device checks.
const native = {
  View: 'View', Text: 'Text', Pressable: 'Pressable', ScrollView: 'ScrollView',
  StyleSheet: { create: styles => styles, hairlineWidth: 1 },
  Animated: {
    View: 'AnimatedView',
    Value: class {
      constructor(value) { this.value = value; }
      setValue(value) { this.value = value; }
      interpolate(range) { return { source: this, ...range }; }
    },
    timing(value, config) {
      return { start() { value.lastTiming = config; value.setValue(config.toValue); } };
    },
  },
  PanResponder: { create: () => ({ panHandlers: {} }) },
  useWindowDimensions: () => ({ width: 393, fontScale: 1 }),
};
const modules = {
  'react/jsx-runtime': jsx,
  react: {
    useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}],
    useEffect() {}, useMemo: fn => fn(), useCallback: fn => fn, useRef: value => ({ current: value }),
  },
  'react-native': native, './taskEngine': engine, './progressFeedback': progressFeedback,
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
modules['./SmallerStep'] = loadScreenModule('./SmallerStep');
modules['./CompletedTaskActions'] = loadScreenModule('./CompletedTaskActions');
const { TodayScreen, DetailScreen } = loadScreenModule('./TaskScreens');
const { colors } = modules['./ui'];

function textStyles(element, onText, onElement) {
  const labels = new Map();
  function visit(node, backgroundColor, color, buttons = []) {
    if (typeof node === 'string') {
      labels.set(node.trim(), { backgroundColor, color });
      onText?.(node.trim(), buttons);
      return;
    }
    if (!isValidElement(node)) return;
    if (typeof node.type === 'function') {
      visit(node.type(node.props), backgroundColor, color, buttons);
      return;
    }
    onElement?.(node);
    const { style, children } = node.props;
    const layers = typeof style === 'function' ? style({ pressed: false }) : style;
    const resolved = Object.assign({}, ...[layers].flat(Infinity));
    const targets = node.type === native.Pressable ? [...buttons, node] : buttons;
    Children.forEach(children, child =>
      visit(child, resolved.backgroundColor ?? backgroundColor, resolved.color ?? color, targets));
  }
  visit(element);
  return labels;
}

test('Detail offers to make only an open checklist’s next step smaller', () => {
  const now = Date.now();
  const task = { id: 'chem', title: 'Study for chemistry', completedAt: null, reminderAt: now,
    checklist: engine.freshChemistryChecklist() };
  const props = { now, busy: false, notice: '', snapshot: { tasks: [task], issues: {}, pending: [], permission: 'allowed' } };
  const hasEntry = value => textStyles(DetailScreen({ ...props, task: value })).has('Make this step smaller');
  assert.ok(hasEntry(task));
  assert.equal(hasEntry({ ...task, completedAt: now }), false);
  assert.equal(hasEntry({ ...task, checklist: task.checklist.map(step => ({ ...step, checked: true })) }), false);
  assert.equal(hasEntry({ ...task, checklist: undefined, firstStep: 'Read a page' }), false);
});

test('Detail exposes one saved progress value, including during a write and after Mark done', () => {
  const now = Date.now();
  const base = engine.freshChemistryChecklist();
  function render(checklist, options = {}) {
    const task = { id: 'chem', title: 'Chemistry', reminderAt: now, completedAt: null, checklist,
      ...options.task };
    const bars = [];
    const labels = textStyles(DetailScreen({ task, now, busy: !!options.savingStepId,
      savingStepId: options.savingStepId, notice: '',
      snapshot: { tasks: [task], issues: {}, pending: [], permission: 'allowed' } }), undefined, node => {
      if (node.props.accessibilityRole === 'progressbar') bars.push(node);
    });
    return { bars, labels };
  }
  assert.deepEqual(render([]).bars, []);
  assert.deepEqual(render(undefined).bars, []);
  for (const checked of [0, 1, 3]) {
    const checklist = base.map((step, i) => ({ ...step, checked: i < checked }));
    const { bars, labels } = render(checklist, { savingStepId: base[0].id });
    const label = `${checked} of 3 steps done`;
    assert.equal(bars.length, 1);
    assert.equal(bars[0].props.accessibilityLabel, 'Checklist progress');
    assert.deepEqual(bars[0].props.accessibilityValue, { min: 0, max: 3, now: checked, text: label });
    assert.ok(labels.has(label));
    assert.ok(labels.has('Mark done'));
    const [caption, track] = Children.toArray(bars[0].props.children);
    assert.equal(caption.props.accessible, false);
    assert.equal(track.props.children.props.style.at(-1).transform[0].scaleX.value, checked / 3);
  }
  const completed = render(base.slice(0, 1), { task: { completedAt: now } });
  assert.ok(completed.labels.has('0 of 1 step done'));
  assert.equal(completed.bars[0].props.accessibilityValue.now, 0);
  assert.equal(completed.labels.has('Mark done'), false);
});

test('pressing and releasing a checklist row only affects its indicator until activation', () => {
  const now = Date.now();
  const task = { id: 'chem', title: 'Chemistry', completedAt: null, reminderAt: now, checklist: engine.freshChemistryChecklist() };
  const first = task.checklist[0];
  const motion = modules['./useReducedMotion'];
  const originalHook = motion.useReducedMotion;
  try {
    for (const reduced of [false, true]) {
      motion.useReducedMotion = () => reduced;
      const writes = [];
      let row;
      textStyles(DetailScreen({ task, now, busy: false, notice: '', onStepChecked: (...args) => writes.push(args),
        snapshot: { tasks: [task], issues: {}, pending: [], permission: 'allowed' } }), (label, buttons) => {
        if (label === first.text && buttons.at(-1)?.props.accessibilityRole === 'checkbox') row = buttons.at(-1);
      });
      const box = Children.toArray(row.props.children)[0];
      const feedback = box.props.style.at(-1);
      const response = reduced ? feedback.opacity : feedback.transform[0].scale;
      const target = row.props.style;
      assert.equal(response.source.value, 1);
      row.props.onPressIn();
      assert.equal(response.source.value, 0);
      assert.ok(response.outputRange[0] < response.outputRange[1]);
      assert.equal(row.props.accessibilityState.checked, false);
      row.props.onPressOut();
      assert.equal(response.source.value, 1);
      assert.equal(target.minHeight, 48);
      assert.equal(!!response.source.lastTiming, !reduced);
      assert.deepEqual(writes, []);
      row.props.onPress();
      assert.deepEqual(writes, [[first.id, true]]);
    }
  } finally {
    motion.useReducedMotion = originalHook;
  }
});

test('only completed checklists offer an action to start a fresh draft', () => {
  const now = Date.now();
  const task = { id: 'math', title: 'Math', completedAt: now, reminderAt: now, checklist: engine.freshMathChecklist() };
  let opened = 0;
  const props = { now, busy: false, notice: '', snapshot: { tasks: [task], issues: {}, pending: [], permission: 'allowed' },
    onReuse: () => { opened += 1; } };
  function buttonsFor(value) {
    const actions = [];
    textStyles(DetailScreen({ ...props, task: value }), (label, buttons) => {
      if (label === 'Use this checklist again') actions.push(...buttons);
    });
    return actions;
  }
  const actions = buttonsFor(task);
  assert.equal(actions.length, 1);
  actions[0].props.onPress();
  assert.equal(opened, 1);
  assert.equal(buttonsFor({ ...task, completedAt: null }).length, 0);
  assert.equal(buttonsFor({ ...task, checklist: undefined }).length, 0);
});

test('open cards stay cobalt and completed tasks keep neutral surfaces, completion cues and order', () => {
  const now = Date.now();
  const make = (title, important, completedAt) => ({ id: title, title, important, completedAt, reminderAt: now });
  const highlighted = make('Exam', true, null);
  const ordinary = make('Bag', false, null);
  const recent = make('Receipt', true, now);
  const older = make('Reading', false, now - 1000);
  const oldest = make('Poster', false, now - 2000);
  const snapshot = { tasks: [oldest, recent, ordinary, older, highlighted], permission: 'allowed', pending: [], issues: {} };
  const props = { snapshot, now, busy: false, notice: '', recentlyCompletedId: recent.id };
  const today = textStyles(TodayScreen(props));
  assert.equal(today.get('Add task').backgroundColor, colors.accent);
  assert.equal(today.get(highlighted.title).backgroundColor, colors.accent);
  assert.equal(today.get(ordinary.title).backgroundColor, colors.paper);
  assert.deepEqual(today.get('Archive'), { backgroundColor: colors.accent, color: colors.paper });
  function assertCompletion(labels, task) {
    assert.deepEqual(labels.get(task.title), { backgroundColor: colors.surface, color: colors.ink });
    assert.deepEqual(labels.get('✓'), { backgroundColor: colors.surface, color: colors.success });
    assert.deepEqual(labels.get('Completed'), { backgroundColor: colors.surface, color: colors.muted });
  }
  for (const task of [recent, older, oldest]) {
    assertCompletion(today, task);
    assertCompletion(textStyles(DetailScreen({ ...props, task })), task);
  }
  assert.deepEqual([...today.keys()].filter(label => snapshot.tasks.some(task => task.title === label)),
    [highlighted.title, ordinary.title, recent.title, older.title, oldest.title]);
  for (const task of [highlighted, ordinary]) {
    assert.equal(textStyles(DetailScreen({ ...props, task })).get(task.title).backgroundColor, colors.accent);
  }
});

test('Continue is a single task-ID action on the existing featured unfinished checklist', () => {
  const now = new Date(2026, 10, 27, 12).getTime();
  const next = 'Do five practice problems';
  const lead = {
    id: 'chem-1', title: 'Study for chemistry', important: true, completedAt: null, reminderAt: now,
    checklist: engine.freshChemistryChecklist().map((step, i) => ({ ...step, checked: i === 0 })),
  };
  const other = { ...lead, id: 'chem-2', important: false, reminderAt: now - 60_000 };
  const done = { ...lead, id: 'done', completedAt: now };
  const archived = { ...done, id: 'archived', archivedAt: now };
  const opened = [];
  function render(tasks) {
    const actions = [];
    textStyles(TodayScreen({
      snapshot: { tasks, permission: 'allowed', pending: [], issues: {} },
      now, busy: false, notice: '', onOpen: id => opened.push(id),
    }), (label, buttons) => {
      if (label === 'Continue') {
        assert.equal(buttons.length, 1, 'the card is the sole touch target for Continue');
        actions.push(buttons[0]);
      }
    });
    return actions;
  }
  const actions = render([other, archived, done, lead]);
  assert.equal(actions.length, 1);
  assert.equal(actions[0].props.accessibilityRole, 'button');
  assert.ok(actions[0].props.accessibilityHint);
  const contents = textStyles(jsx.jsxs(jsx.Fragment, { children: actions[0].props.children }));
  assert.ok(contents.has(next));
  assert.ok(contents.has(lead.title));
  actions[0].props.onPress();
  assert.deepEqual(opened, [lead.id], 'same-title tasks must route by the selected ID');

  const finishedSteps = { ...lead, checklist: lead.checklist.map(step => ({ ...step, checked: true })) };
  const ordinary = { ...lead, checklist: undefined, firstStep: 'Read chapter four' };
  for (const tasks of [[finishedSteps, other], [ordinary, other], [done], [archived], []]) {
    assert.equal(render(tasks).length, 0, 'a secondary checklist must not replace the selected lead');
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
  assert.ok(textStyles(TodayScreen(props)).has('Review chapter 4 notes'));
  assert.ok(textStyles(DetailScreen(props)).has('Follow-up with this step'));

  const progressed = { ...task, checklist: checklist.map((step, i) => ({ ...step, checked: i === 0 })) };
  const stale = { ...snapshot, tasks: [progressed], issues: { chemistry: 'Retry reminders.' } };
  assert.ok(textStyles(TodayScreen({ ...props, snapshot: stale })).has('Do five practice problems'));
  const detail = state => textStyles(DetailScreen({ ...props, task: progressed, snapshot: state }));
  assert.equal(detail(stale).has('Follow-up with this step'), false);
  const updated = { ...stale, issues: {}, pending: [{ ...followup, body: 'Next: Do five practice problems' }] };
  assert.ok(detail(updated).has('Follow-up with this step'));
  const receipt = updated.pending[0];
  const withReceipt = state => textStyles(DetailScreen({ ...props, task: progressed, snapshot: state, updatedFollowup: receipt }));
  assert.ok(withReceipt(updated).has('Reminder updated · Still at'));
  assert.ok(withReceipt({ ...stale, issues: {} }).has('Reminder status unconfirmed'));
  for (const state of [stale, { ...updated, pending: [receipt, receipt] },
    { ...updated, issues: { '*': 'Queue changed.' } }, { ...updated, pending: [] }]) {
    assert.equal(withReceipt(state).has('Reminder updated · Still at'), false);
    assert.equal(withReceipt(state).has('Follow-up with this step'), false);
  }
  for (const state of [{ ...updated, pending: null }, { ...updated, permission: 'settings' }]) {
    assert.equal(detail(state).has('Follow-up with this step'), false);
  }
});
