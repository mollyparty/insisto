import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import * as Notifications from 'expo-notifications';
import Diagnostics from './Diagnostics';
import { TaskEditor } from './TaskEditor';
import type { ChecklistSeed } from './taskDraft';
import { ArchivedScreen, DetailScreen, TodayScreen } from './TaskScreens';
import { TaskQueueStatus } from './TaskQueueStatus';
import { Button } from './ui';
import { engine, playCompletionHaptic, readTaskTap, requestTaskPermission } from './taskNative';
import type { ChecklistEditPatch, NativePending, Snapshot, TaskDraft } from './taskEngine';
import { completionMessage, updatedFollowup, verifiedFollowup } from './progressFeedback';

type Route =
  | { name: 'today' | 'archived' | 'permission' | 'diagnostics' | 'queue' }
  | { name: 'detail'; id: string }
  | { name: 'edit'; id?: string }
  | { name: 'reuse'; sourceId: string; seed: ChecklistSeed };
type Tap = NonNullable<ReturnType<typeof readTaskTap>>;
type StepFeedback =
  | { kind: 'saving'; taskId: string; stepId: string }
  | { kind: 'renaming'; taskId: string }
  | { kind: 'updated'; alert: NativePending }
  | { kind: 'failed'; taskId: string; message: string };
const today: Route = { name: 'today' };

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false,
  }),
});

function problem(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function Insisto() {
  const [route, setRoute] = useState<Route>(today);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now);
  const [completion, setCompletion] = useState<{ id: string; clearedFollowup: boolean }>();
  const [stepFeedback, setStepFeedback] = useState<StepFeedback>();
  const current = useRef<Snapshot | null>(null);
  const pendingTap = useRef<Tap | null>(null);
  const handledTap = useRef('');
  const mutationBusy = useRef(false);
  const refreshing = useRef<Promise<void> | null>(null);
  const active = useRef(true);
  const inspectingQueue = useRef(false);

  const openTap = useCallback(() => {
    const tap = pendingTap.current;
    if (!tap || !current.current || mutationBusy.current) return;
    const task = current.current.tasks.find(item => item.id === tap.taskId);
    pendingTap.current = null;
    handledTap.current = tap.key;
    inspectingQueue.current = false;
    setStepFeedback(undefined);
    setCompletion(undefined);
    if (task) {
      setRoute({ name: 'detail', id: task.id });
      setNotice(task.completedAt !== null ? 'You already completed this task.' : '');
    } else {
      setRoute(today);
      setNotice('This reminder belongs to a task that is no longer on this device.');
    }
    // A second tap can arrive while the previous response is being consumed.
    if (readTaskTap(Notifications.getLastNotificationResponse())?.key === tap.key) {
      Notifications.clearLastNotificationResponse();
    }
  }, []);

  const showSnapshot = useCallback((next: Snapshot) => {
    if (!active.current) return;
    current.current = next;
    setSnapshot(next);
    const time = Date.now();
    setNow(time);
    setLoadError('');
    openTap();
  }, [openTap]);

  const refresh = useCallback((): Promise<void> => {
    // Lifecycle and retry timers must not repair the evidence while it is being inspected.
    if (inspectingQueue.current) return Promise.resolve();
    if (refreshing.current) return refreshing.current;
    const work = engine.refresh().then(showSnapshot).catch((error: unknown) => {
      if (!active.current) return;
      const message = problem(error);
      setLoadError(message);
      if (current.current) {
        // Keep an open editor mounted across a transient read failure.
        const previous = current.current;
        const stale: Snapshot = { ...previous, pending: null, permission: 'unknown',
          issues: { ...previous.issues, '*': message } };
        current.current = stale;
        setSnapshot(stale);
      }
    }).finally(() => { refreshing.current = null; });
    refreshing.current = work;
    return work;
  }, [showSnapshot]);

  useEffect(() => {
    active.current = true;
    const queueTap = (response: Notifications.NotificationResponse | null) => {
      const tap = readTaskTap(response);
      if (!tap || tap.key === handledTap.current) return;
      pendingTap.current = tap;
      openTap();
      void refresh();
    };
    const taps = Notifications.addNotificationResponseReceivedListener(queueTap);
    queueTap(Notifications.getLastNotificationResponse());
    const arrivals = Notifications.addNotificationReceivedListener(() => { void refresh(); });
    const state = AppState.addEventListener('change', value => {
      if (value === 'active') { setNow(Date.now()); void refresh(); }
    });
    void refresh();
    return () => { active.current = false; taps.remove(); arrivals.remove(); state.remove(); };
  }, [openTap, refresh]);

  // Refresh the visible state at the next native due time or local midnight.
  useEffect(() => {
    if (!snapshot) return;
    const midnight = new Date(now);
    midnight.setHours(24, 0, 0, 0);
    const nextTime = (snapshot.pending ?? []).reduce((next, alert) =>
      alert.dueAt > now ? Math.min(next, alert.dueAt) : next, midnight.getTime());
    const timer = setTimeout(() => {
      setNow(Date.now());
      if (AppState.currentState === 'active') void refresh();
    }, Math.max(100, nextTime - Date.now() + 100));
    return () => clearTimeout(timer);
  }, [snapshot, now, refresh]);

  const issueSignature = JSON.stringify(snapshot?.issues ?? {});
  useEffect(() => {
    if (issueSignature === '{}') return;
    // Retry interrupted cleanup without holding the UI busy or spinning indefinitely.
    const timers = [3000, 15000, 60000].map(delay => setTimeout(() => {
      if (AppState.currentState === 'active') void refresh();
    }, delay));
    return () => timers.forEach(clearTimeout);
  }, [issueSignature, refresh]);

  function navigate(target: Route) {
    inspectingQueue.current = target.name === 'queue';
    setNotice('');
    setCompletion(undefined);
    setStepFeedback(undefined);
    setRoute(target);
  }

  async function openQueue() {
    if (mutationBusy.current) return;
    inspectingQueue.current = true;
    // Let a repair that started on Today finish before the inspector takes its first reading.
    await refreshing.current;
    if (active.current && inspectingQueue.current) navigate({ name: 'queue' });
  }

  async function action(operation: () => Promise<void>) {
    if (mutationBusy.current) return;
    inspectingQueue.current = false;
    mutationBusy.current = true;
    setBusy(true);
    try {
      await operation();
    } finally {
      mutationBusy.current = false;
      setBusy(false);
      openTap();
    }
  }

  async function save(draft: TaskDraft) {
    const editingId = route.name === 'edit' ? route.id : undefined;
    await action(async () => {
      const next = await engine.save(draft, editingId);
      showSnapshot(next);
      setNotice(editingId ? 'Changes saved.' : 'Task saved.');
      setRoute(!editingId && next.permission === 'ask' ? { name: 'permission' } : today);
    });
  }

  async function saveChecklistEdit(patch: ChecklistEditPatch) {
    const id = route.name === 'edit' ? route.id : undefined;
    if (!id) throw new Error('Reopen this task to edit its steps.');
    await action(async () => {
      let next: Snapshot;
      try {
        next = await engine.editChecklist(id, patch);
      } catch (error) {
        // Keep the draft mounted. Cancel returns to the latest task and its observed alerts.
        const latest = await engine.inspectTask(id).catch(() => null);
        if (latest) showSnapshot(latest);
        throw error;
      }
      showSnapshot(next);
      setNotice(next.issues[id] || next.issues['*']
        ? 'Changes saved. Open this task to check its reminders.' : 'Changes saved.');
      setRoute(today);
    });
  }

  function done(id: string) {
    void action(async () => {
      const prior = verifiedFollowup(current.current, id, Date.now());
      const next = await engine.complete(id);
      showSnapshot(next);
      setStepFeedback(undefined);
      setCompletion({ id, clearedFollowup: !!prior && prior.dueAt > Date.now() });
      setNotice('');
      setRoute(today);
      if (next.didComplete) void playCompletionHaptic();
    }).catch(error => setNotice('Could not save completion. ' + problem(error)));
  }

  function checkStep(taskId: string, stepId: string, checked: boolean) {
    void action(async () => {
      const prior = verifiedFollowup(current.current, taskId, Date.now());
      const saving = { kind: 'saving', taskId, stepId } as const;
      setStepFeedback(saving);
      setNotice('');
      try {
        const next = await engine.setStepChecked(taskId, stepId, checked);
        const alert = updatedFollowup(prior, verifiedFollowup(next, taskId, Date.now()));
        showSnapshot(next);
        // Leaving Detail dismisses feedback even if the native operation is still in flight.
        setStepFeedback(previous => previous === saving ? (alert && { kind: 'updated', alert }) : previous);
      } catch (error) {
        const message = 'Could not save checklist progress. ' + problem(error);
        setStepFeedback(previous => previous === saving ? { kind: 'failed', taskId, message } : previous);
      }
    });
  }

  async function renameStep(taskId: string, stepId: string, expected: string, replacement: string) {
    // Unlike a repeated checkbox tap, an editor must never interpret a skipped write as success.
    if (mutationBusy.current) throw new Error('Another change is saving. Try again in a moment.');
    await action(async () => {
      const prior = verifiedFollowup(current.current, taskId, Date.now());
      const editing = { kind: 'renaming', taskId } as const;
      setStepFeedback(editing);
      setNotice('');
      try {
        const next = await engine.renameNextStep(taskId, stepId, expected, replacement);
        const alert = updatedFollowup(prior, verifiedFollowup(next, taskId, Date.now()));
        showSnapshot(next);
        setStepFeedback(previous => previous === editing ? (alert && { kind: 'updated', alert }) : previous);
      } catch (error) {
        const latest = await engine.inspectTask(taskId).catch(() => null);
        if (latest) showSnapshot(latest);
        setStepFeedback(previous => previous === editing ? undefined : previous);
        throw error;
      }
    });
  }

  function archive(id: string) {
    void action(async () => {
      showSnapshot(await engine.archive(id));
      setCompletion(undefined);
      setNotice('Task moved to Archived Tasks.');
    }).catch(error => setNotice(problem(error)));
  }

  function deleteArchived(id: string) {
    void action(async () => {
      showSnapshot(await engine.deleteArchived(id));
      setNotice('Task permanently deleted.');
    }).catch(error => setNotice(problem(error)));
  }

  function permission() {
    void action(async () => {
      await requestTaskPermission();
      const next = await engine.refresh();
      showSnapshot(next);
      if (route.name === 'permission') setRoute(today);
      setNotice('');
    }).catch(error => setNotice('Could not update notification access. ' + problem(error)));
  }

  let screen;
  let feedback = notice;
  if (route.name === 'today' && completion && snapshot && !notice) {
    feedback = completionMessage(snapshot, completion.id, completion.clearedFollowup);
  }
  const shared = { now, busy, notice: feedback, onRetry: () => { void refresh(); }, onPermission: permission };
  if (!snapshot) {
    screen = <View style={s.state}>
      {loadError ? <>
        <Text accessibilityRole="header" style={s.title}>Couldn’t open your tasks</Text>
        <Text selectable style={s.body}>{loadError}</Text>
        <Button title="Try again" onPress={() => { void refresh(); }} />
      </> : <><ActivityIndicator color="#06469F" /><Text style={s.body}>Opening your tasks…</Text></>}
    </View>;
  } else if (route.name === 'diagnostics') {
    screen = <Diagnostics onBack={() => { navigate(today); void refresh(); }} />;
  } else if (route.name === 'queue') {
    screen = <TaskQueueStatus tasks={snapshot.tasks} onBack={() => navigate(today)} />;
  } else if (route.name === 'archived') {
    screen = <ArchivedScreen snapshot={snapshot} busy={busy} notice={notice} onBack={() => navigate(today)}
      onDelete={deleteArchived} />;
  } else if (route.name === 'permission') {
    screen = <ScrollView contentContainerStyle={s.permission}>
      <Text style={s.kicker}>TASK SAVED</Text>
      <Text accessibilityRole="header" style={s.title}>Let Insisto remind you</Text>
      <Text style={s.body}>Allow notifications to see your reminders on the Lock Screen. You can turn them on later from Today.</Text>
      {!!notice && notice !== 'Task saved.' && <Text accessibilityLiveRegion="polite" style={s.body}>{notice}</Text>}
      <Button title="Enable notifications" variant="primary" disabled={busy} onPress={permission} />
      <Button title="Not now" variant="link" disabled={busy} onPress={() => {
        setRoute(today); setNotice('Task saved. You can enable notifications from Today.');
      }} />
    </ScrollView>;
  } else if (route.name === 'edit' || route.name === 'reuse') {
    const task = route.name === 'edit' ? snapshot.tasks.find(item => item.id === route.id) : undefined;
    const returnId = route.name === 'reuse' ? route.sourceId : task?.id;
    screen = <TaskEditor key={route.name === 'reuse' ? `reuse:${route.sourceId}` : route.id ?? 'new'}
      task={task} reuseChecklist={route.name === 'reuse' ? route.seed : undefined}
      busy={busy} onSave={save} onSaveChecklistEdit={saveChecklistEdit}
      onCancel={() => navigate(returnId ? { name: 'detail', id: returnId } : today)} />;
  } else {
    const task = route.name === 'detail' ? snapshot.tasks.find(item => item.id === route.id) : undefined;
    screen = task ?
      <DetailScreen key={task.id} {...shared} snapshot={snapshot} task={task} onBack={() => navigate(today)}
        notice={stepFeedback?.kind === 'failed' && stepFeedback.taskId === task.id ? stepFeedback.message : notice}
        savingStepId={stepFeedback?.kind === 'saving' && stepFeedback.taskId === task.id ? stepFeedback.stepId : undefined}
        updatedFollowup={stepFeedback?.kind === 'updated' ? stepFeedback.alert : undefined}
        onStepChecked={(id, checked) => checkStep(task.id, id, checked)}
        onRenameStep={(id, expected, replacement) => renameStep(task.id, id, expected, replacement)}
        onReuse={() => {
          if (task.completedAt !== null && task.checklist?.length) {
            navigate({ name: 'reuse', sourceId: task.id, seed: { title: task.title, steps: task.checklist.map(step => step.text) } });
          }
        }}
        onEdit={() => navigate({ name: 'edit', id: task.id })} onDone={() => done(task.id)} /> :
      <TodayScreen {...shared} snapshot={snapshot} recentlyCompletedId={completion?.id} onAdd={() => navigate({ name: 'edit' })}
        onArchive={archive} onOpenArchive={() => navigate({ name: 'archived' })}
        onQueue={() => { void openQueue(); }}
        onOpen={id => navigate({ name: 'detail', id })} onDiagnostics={() => navigate({ name: 'diagnostics' })} />;
  }
  return <SafeAreaView style={s.page}><StatusBar barStyle="dark-content" />{screen}</SafeAreaView>;
}

export default function App() {
  return <SafeAreaProvider><Insisto /></SafeAreaProvider>;
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#EEF0F2' },
  state: { flex: 1, justifyContent: 'center', padding: 24, gap: 16 },
  permission: { flexGrow: 1, justifyContent: 'center', padding: 24, gap: 18 },
  kicker: { fontSize: 12, fontWeight: '700', letterSpacing: 1.2, color: '#06469F' },
  title: { fontSize: 31, fontWeight: '700', color: '#141414' },
  body: { fontSize: 17, color: '#141414' },
});
