import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { AccessibilityInfo, Alert, Animated, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { futurePending, type ChecklistStep, type NativePending, type Snapshot, type Task } from './taskEngine';
import { sameFollowup, verifiedFollowup } from './progressFeedback';
import { Button, colors, formatAlertTime, styles } from './ui';
import { BrandLockup } from './BrandLockup';
import { CompletedTaskActions } from './CompletedTaskActions';
import { SmallerStep } from './SmallerStep';
import { useReducedMotion } from './useReducedMotion';

type CommonProps = {
  snapshot: Snapshot;
  busy: boolean;
  now: number;
  notice: string;
  onPermission: () => void;
  onRetry: () => void;
};

type TodayProps = CommonProps & {
  onAdd: () => void;
  onOpen: (id: string) => void;
  onDiagnostics: () => void;
  onQueue: () => void;
  onOpenArchive: () => void;
  onArchive: (id: string) => void;
  recentlyCompletedId?: string;
};

type DetailProps = CommonProps & {
  task: Task;
  savingStepId?: string;
  updatedFollowup?: NativePending;
  onBack: () => void;
  onEdit: () => void;
  onDone: () => void;
  onReuse: () => void;
  onStepChecked: (stepId: string, checked: boolean) => void;
  onRenameStep: (stepId: string, expectedLabel: string, nextLabel: string) => Promise<void>;
};

const todayDate = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
const otherDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

function permissionOff(permission: Snapshot['permission']) {
  return permission === 'ask' || permission === 'settings';
}

function StatusMessage({ message }: { message: string }) {
  if (!message) return null;
  return <Text accessibilityRole="alert" style={s.feedback}>{message}</Text>;
}

function RetryNotice({ issue, onRetry, busy }: { issue?: string; onRetry: () => void; busy: boolean }) {
  if (!issue) return null;
  return (
    <View style={s.panel}>
      <Text accessibilityRole="alert" style={styles.body}>{issue}</Text>
      <Button title="Retry reminders" variant="link" onPress={onRetry} disabled={busy} />
    </View>
  );
}

function PermissionNotice({ permission, onPermission, busy }: {
  permission: Snapshot['permission']; onPermission: () => void; busy: boolean;
}) {
  if (!permissionOff(permission)) return null;
  return (
    <View style={s.panel}>
      <Text style={s.panelTitle}>Notifications off</Text>
      <Text style={styles.body}>Your tasks are saved. Turn on alerts for upcoming reminder times.</Text>
      <Button title={permission === 'settings' ? 'Open iOS Settings' : 'Enable notifications'}
        variant="link" onPress={onPermission} disabled={busy} />
    </View>
  );
}

function nextAction(task: Task) {
  return task.checklist ? task.checklist.find(step => !step.checked)?.text : task.firstStep;
}

function ReminderTiming({ task, snapshot, now, light = false, detail = false, confirmed, updated, continuing = false }: {
  task: Task; snapshot: Snapshot; now: number; light?: boolean; detail?: boolean; confirmed?: NativePending[]; updated?: NativePending;
  continuing?: boolean;
}) {
  if (task.completedAt !== null) return null;
  const style = [s.timing, light && s.onDark];
  if (permissionOff(snapshot.permission)) return <Text style={style}>Notifications off</Text>;
  if (snapshot.pending === null || snapshot.permission === 'unknown') return <Text style={style}>Reminder status unavailable</Text>;
  const alerts = confirmed ?? futurePending(task, snapshot.pending, now);
  const followup = alerts.find(alert => alert.kind === 'followup');
  const observed = followup && verifiedFollowup(snapshot, task.id, now);
  if (snapshot.issues[task.id] || snapshot.issues['*'] ||
      snapshot.pending.some(row => row.taskId === task.id && row.dueAt > now && !alerts.includes(row)) ||
      new Set(alerts.map(alert => alert.kind)).size !== alerts.length ||
      (followup && task.checklist?.length && !observed)) {
    return <Text style={style}>Reminder status unconfirmed</Text>;
  }
  if (!alerts.length) return <Text style={style}>
    {continuing && task.reminderAt <= now ? 'Still open · No upcoming alerts' : 'No upcoming alerts'}
  </Text>;
  const showUpdate = updated && sameFollowup(updated, observed);
  return <View style={s.times}>{alerts.map(alert => {
    const time = formatAlertTime(alert.dueAt, now, task.shortTest);
    if (showUpdate && alert.id === updated.id) {
      return <Text key={alert.id} style={style}>Reminder updated · Still at {time}</Text>;
    }
    const label = alert.kind === 'initial' ? 'Reminder' :
      detail && task.checklist?.length ? 'Follow-up with this step' : 'Follow-up';
    return <Text key={alert.id} style={style}>{label} · {time}</Text>;
  })}</View>;
}

function CompletedLabel() {
  return <Text accessibilityLabel="Completed" style={s.status}>
    <Text style={s.completionCheck}>✓</Text> Completed
  </Text>;
}

function RecentCompletion({ reducedMotion, completedAt }: { reducedMotion: boolean; completedAt: number }) {
  const [settled] = useState(() => new Animated.Value(1));
  const played = useRef(false);
  useEffect(() => {
    // Search or a later refresh can mount this same row again.
    if (reducedMotion || played.current || Date.now() - completedAt > 1500) return;
    played.current = true;
    settled.setValue(0);
    const reveal = Animated.timing(settled, { toValue: 1, duration: 220, useNativeDriver: true });
    reveal.start();
    return () => { reveal.stop(); settled.setValue(1); };
  }, [reducedMotion, completedAt, settled]);
  return <Animated.View style={{
    opacity: settled.interpolate({ inputRange: [0, 1], outputRange: [0.78, 1] }),
    transform: [{ translateY: settled.interpolate({ inputRange: [0, 1], outputRange: [3, 0] }) }],
  }}><CompletedLabel /></Animated.View>;
}

function ResumeStep({ label, reducedMotion }: { label: string; reducedMotion: boolean }) {
  const [opacity] = useState(() => new Animated.Value(1));
  const previous = useRef(label);
  useEffect(() => {
    const changed = previous.current !== label;
    previous.current = label;
    if (!changed || reducedMotion) return;
    opacity.setValue(0.9);
    const fade = Animated.timing(opacity, { toValue: 1, duration: 150, useNativeDriver: true });
    fade.start();
    return () => { fade.stop(); opacity.setValue(1); };
  }, [label, reducedMotion, opacity]);
  return <Animated.View style={{ opacity }}><Text style={s.nextAction}>{label}</Text></Animated.View>;
}

function TaskRow({ task, snapshot, now, onOpen, onArchive, busy, reducedMotion, featured = false }: {
  task: Task; snapshot: Snapshot; now: number; onOpen: (id: string) => void;
  onArchive: (id: string) => void; busy: boolean; reducedMotion: boolean; featured?: boolean;
}) {
  const done = task.completedAt !== null;
  const openHighlight = featured && !done;
  const action = !done && nextAction(task);
  const canContinue = openHighlight && !!task.checklist?.length && !!action;
  const issue = snapshot.issues[task.id];
  const showDate = !done && new Date(task.reminderAt).toDateString() !== new Date(now).toDateString();
  return (
    <Pressable accessibilityRole="button" accessibilityHint="Opens task details" onPress={() => onOpen(task.id)}
      accessibilityActions={done && !busy ? [{ name: 'archive', label: 'Archive' }] : undefined}
      onAccessibilityAction={event => {
        if (done && !busy && event.nativeEvent.actionName === 'archive') onArchive(task.id);
      }}
      style={({ pressed }) => [done ? (featured ? s.featuredBody : s.completedBody) :
        featured ? s.priorityCard : s.row, pressed && (canContinue ? s.resumePressed : s.pressed)]}>
      <Text style={[openHighlight ? s.priorityTitle : s.rowTitle, openHighlight && s.onDark]}>{task.title}</Text>
      {!!action && (featured ? (
        <View style={s.nextBlock}>
          <Text style={s.nextLabel}>Next step</Text>
          {canContinue ? <ResumeStep label={action} reducedMotion={reducedMotion} /> :
            <Text style={s.nextAction}>{action}</Text>}
        </View>
      ) : <Text style={styles.body}>Next: {action}</Text>)}
      {showDate && <Text style={[s.timing, featured && s.onDark]}>
        {task.important ? 'Important · ' : ''}{otherDate.format(task.reminderAt)}
      </Text>}
      {task.completedAt !== null ? (featured ? <RecentCompletion reducedMotion={reducedMotion} completedAt={task.completedAt} /> :
        <CompletedLabel />) : canContinue ? (
        <View style={s.resumeFooter}>
          <View style={s.resumeTiming}><ReminderTiming task={task} snapshot={snapshot} now={now} light continuing /></View>
          <View style={s.continueCue}>
            <Text style={s.continueLabel}>Continue</Text>
            <View accessible={false} style={s.chevron} />
          </View>
        </View>
      ) : <ReminderTiming task={task} snapshot={snapshot} now={now} light={featured} />}
      {!!issue && <Text style={[s.status, openHighlight && s.onDark]}>
        {done ? 'Alert cleanup needs attention' : 'Reminders need attention'}
      </Text>}
    </Pressable>
  );
}

export function TodayScreen({
  snapshot, now, notice, busy, onOpen, onAdd, onPermission, onRetry, onDiagnostics, onQueue,
  onOpenArchive, onArchive, recentlyCompletedId,
}: TodayProps) {
  const [options, setOptions] = useState(false);
  const [search, setSearch] = useState('');
  const [revealedId, reveal] = useState<string | null>(null);
  const reducedMotion = useReducedMotion();
  const heading = useRef<ComponentRef<typeof Text>>(null);
  useEffect(() => {
    if (!recentlyCompletedId) return;
    const frame = requestAnimationFrame(() => {
      if (heading.current) AccessibilityInfo.sendAccessibilityEvent(heading.current, 'focus');
    });
    return () => cancelAnimationFrame(frame);
  }, [recentlyCompletedId]);
  const query = search.trim().toLocaleLowerCase();
  const tasks = snapshot.tasks.filter(task => task.archivedAt === undefined);
  const visible = query ? tasks.filter(task => task.title.toLocaleLowerCase().includes(query)) : tasks;
  const open = visible.filter(task => task.completedAt === null).sort((a, b) => a.reminderAt - b.reminderAt);
  const today = new Date(now).toDateString();
  const isToday = (task: Task) => new Date(task.reminderAt).toDateString() === today;
  const important = open.filter(task => isToday(task) && task.important);
  const ordinary = open.filter(task => isToday(task) && !task.important);
  const otherDays = open.filter(task => !isToday(task));
  const recent = visible.find(task => task.id === recentlyCompletedId && task.completedAt !== null);
  const completed = visible.filter(task => task.completedAt !== null && task.id !== recent?.id)
    .sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0));
  const lead = important[0] ?? ordinary[0] ?? otherDays[0];
  function row(task: Task) {
    const featured = task.id === recent?.id || task.id === lead?.id;
    const content = <TaskRow key={task.id} task={task} snapshot={snapshot} now={now} onOpen={onOpen}
      onArchive={onArchive} busy={busy} featured={featured} reducedMotion={reducedMotion} />;
    if (task.completedAt === null) return content;
    return <CompletedTaskActions key={task.id} id={task.id} title={task.title} featured={featured} busy={busy}
      open={revealedId === task.id} onReveal={reveal} reducedMotion={reducedMotion} onArchive={onArchive}>
      {content}
    </CompletedTaskActions>;
  }

  return (
    <View style={styles.page}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
        directionalLockEnabled onScrollBeginDrag={() => reveal(null)} automaticallyAdjustKeyboardInsets>
        <View>
          <View style={s.topLine}>
            <BrandLockup />
            <Pressable accessibilityRole="button" accessibilityLabel="More options" accessibilityState={{ expanded: options }}
              onPress={() => { reveal(null); setOptions(value => !value); }} style={({ pressed }) => [s.more, pressed && s.pressed]}>
              <Text style={s.moreGlyph}>•••</Text>
            </Pressable>
          </View>
          {options && (
            <View>
              <Button title="Archived Tasks" variant="link" disabled={busy} onPress={onOpenArchive} />
              <Button title="Scheduled requests" variant="link" disabled={busy} onPress={onQueue} />
              <Button title="Notification diagnostics" variant="link" onPress={onDiagnostics} />
            </View>
          )}
          <Text ref={heading} accessible accessibilityRole="header" style={styles.title}>Today</Text>
          <Text style={styles.muted}>{todayDate.format(now)}</Text>
        </View>
        <StatusMessage message={notice} />
        <RetryNotice issue={snapshot.issues['*']} onRetry={onRetry} busy={busy} />
        {(tasks.length >= 6 || !!search) && (
          <TextInput
            accessibilityLabel="Search tasks by title" placeholder="Search tasks by title" value={search}
            onChangeText={text => { reveal(null); setSearch(text); }} returnKeyType="search" clearButtonMode="while-editing" autoCorrect={false}
            placeholderTextColor={colors.muted} style={s.search}
          />
        )}
        {open.length > 0 && <PermissionNotice permission={snapshot.permission} onPermission={onPermission} busy={busy} />}
        {!tasks.length && !query && (
          <View style={s.empty}>
            <Text accessibilityRole="header" style={styles.heading}>
              {snapshot.tasks.length ? 'No tasks on Today' : 'No tasks yet'}
            </Text>
            <Text style={styles.body}>{snapshot.tasks.length
              ? 'Find your archived tasks in More options.' : 'Add a task and choose when you want a reminder.'}</Text>
          </View>
        )}
        {!!query && !visible.length && (
          <View style={s.field}>
            <Text style={styles.body}>No tasks match this search.</Text>
            <Button title="Clear search" variant="link" onPress={() => setSearch('')} />
          </View>
        )}
        {important.length > 0 && (
          <View style={s.priorityGroup}>
            <Text accessibilityRole="header" style={s.groupTitle}>Important</Text>
            {important.map(row)}
          </View>
        )}
        {ordinary.length > 0 && (
          <View style={s.priorityGroup}>
            <Text accessibilityRole="header" style={s.groupTitle}>{important.length ? 'Also today' : 'Open tasks'}</Text>
            {ordinary.map(row)}
          </View>
        )}
        {otherDays.length > 0 && (
          <View style={s.priorityGroup}>
            <Text accessibilityRole="header" style={s.groupTitle}>Other dates</Text>
            {otherDays.map(row)}
          </View>
        )}
        {(recent || completed.length > 0) && (
          <View style={s.priorityGroup}>
            <Text accessibilityRole="header" style={s.groupTitle}>Completed</Text>
            <View>
              {recent && row(recent)}
              {completed.map(row)}
            </View>
          </View>
        )}
      </ScrollView>
      <View style={s.footer}><Button title="Add task" onPress={onAdd} disabled={busy} /></View>
    </View>
  );
}

type ArchiveProps = Pick<CommonProps, 'snapshot' | 'busy' | 'notice'> & {
  onBack: () => void;
  onDelete: (id: string) => void;
};

export function ArchivedScreen({ snapshot, busy, notice, onBack, onDelete }: ArchiveProps) {
  const tasks = snapshot.tasks.filter(task => task.archivedAt !== undefined && task.completedAt !== null)
    .sort((a, b) => b.archivedAt! - a.archivedAt!);
  function confirmDelete(task: Task) {
    Alert.alert(`Delete “${task.title}”?`, 'This permanently deletes the task and its progress from this device.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete permanently', style: 'destructive', onPress: () => onDelete(task.id) },
    ]);
  }
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <Button title="<  Today" accessibilityLabel="Back to Today" variant="link" onPress={onBack} disabled={busy} />
      <Text accessibilityRole="header" style={styles.title}>Archived Tasks</Text>
      <StatusMessage message={notice} />
      {!tasks.length && <Text style={styles.muted}>No archived tasks.</Text>}
      {tasks.map(task => (
        <View style={s.row} key={task.id}>
          <Text style={s.rowTitle}>{task.title}</Text>
          <Text style={styles.muted}>Completed {otherDate.format(task.completedAt!)}</Text>
          {!!snapshot.issues[task.id] && <Text style={styles.body}>{snapshot.issues[task.id]}</Text>}
          <Button title="Delete permanently" accessibilityLabel={`Delete ${task.title} permanently`}
            variant="link" disabled={busy} onPress={() => confirmDelete(task)} />
        </View>
      ))}
    </ScrollView>
  );
}

function ChecklistProgress({ checked, total, reducedMotion }: {
  checked: number; total: number; reducedMotion: boolean;
}) {
  const fraction = checked / total;
  const [fill] = useState(() => new Animated.Value(fraction));
  const lastTarget = useRef(fraction);
  useEffect(() => {
    const changed = lastTarget.current !== fraction;
    lastTarget.current = fraction;
    if (reducedMotion) {
      fill.setValue(fraction);
    } else if (changed) {
      const animation = Animated.timing(fill, {
        toValue: fraction, duration: 150, useNativeDriver: true, isInteraction: false,
      });
      animation.start();
      return () => animation.stop();
    }
  }, [fraction, reducedMotion, fill]);

  const label = `${checked} of ${total} ${total === 1 ? 'step' : 'steps'} done`;
  return <View accessible accessibilityRole="progressbar" accessibilityLabel="Checklist progress"
    accessibilityValue={{ min: 0, max: total, now: checked, text: label }} style={s.progress}>
    <Text accessible={false} style={s.timing}>{label}</Text>
    <View accessible={false} style={s.progressTrack}>
      <Animated.View style={[s.progressFill, { transform: [{ scaleX: fill }] }]} />
    </View>
  </View>;
}

function ChecklistRow({ step, current, disabled, saving, reducedMotion, onStepChecked }: {
  step: ChecklistStep; current: boolean; disabled: boolean; saving: boolean;
  reducedMotion: boolean; onStepChecked: DetailProps['onStepChecked'];
}) {
  const [rest] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (reducedMotion) rest.setValue(1);
    return () => rest.stopAnimation();
  }, [reducedMotion, rest]);

  function release() {
    if (reducedMotion) rest.setValue(1);
    else Animated.timing(rest, { toValue: 1, duration: 120, useNativeDriver: true, isInteraction: false }).start();
  }

  const feedback = reducedMotion
    ? { opacity: rest.interpolate({ inputRange: [0, 1], outputRange: [0.62, 1] }) }
    : { transform: [{ scale: rest.interpolate({ inputRange: [0, 1], outputRange: [0.88, 1] }) }] };
  return <Pressable accessibilityRole="checkbox" accessibilityLabel={step.text}
    accessibilityHint={current ? 'Current next step' : undefined}
    accessibilityState={{ checked: step.checked, disabled, busy: saving }}
    disabled={disabled} style={s.stepRow}
    onPressIn={() => rest.setValue(0)} onPressOut={release}
    onPress={() => onStepChecked(step.id, !step.checked)}>
    <Animated.View style={[s.checkBox, saving && s.savingBox, step.checked && s.checkedBox, feedback]}>
      {step.checked && <Text allowFontScaling={false} style={s.checkmark}>✓</Text>}
    </Animated.View>
    <Text style={[styles.body, s.stepText, step.checked && s.checkedText, current && s.currentText]}>{step.text}</Text>
  </Pressable>;
}

export function DetailScreen({ task, snapshot, now, busy, notice, savingStepId, updatedFollowup, onBack, onEdit, onDone, onReuse, onPermission, onRetry, onStepChecked, onRenameStep }: DetailProps) {
  const done = task.completedAt !== null;
  const issue = [snapshot.issues['*'], snapshot.issues[task.id]].filter(Boolean).join(' ');
  const checklist = task.checklist ?? [];
  const checkedCount = checklist.filter(step => step.checked).length;
  const current = checklist.find(step => !step.checked);
  const action = nextAction(task);
  const confirmed = snapshot.permission === 'allowed' ? futurePending(task, snapshot.pending, now) : [];
  const followupConfirmed = confirmed.some(alert => alert.kind === 'followup');
  const { width, fontScale } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const heading = useRef<ComponentRef<typeof Text>>(null);
  const [opacity] = useState(() => new Animated.Value(1));
  const previous = useRef({ taskId: task.id, stepId: current?.id });
  useEffect(() => {
    const changed = previous.current.taskId === task.id && previous.current.stepId !== current?.id;
    previous.current = { taskId: task.id, stepId: current?.id };
    if (!changed || done) return;
    AccessibilityInfo.announceForAccessibilityWithOptions(
      current ? `Next step: ${current.text}` : 'All steps checked.', { queue: true });
    if (reducedMotion || !current) return;
    opacity.setValue(0.72);
    const fade = Animated.timing(opacity, { toValue: 1, duration: 150, useNativeDriver: true });
    fade.start();
    return () => { fade.stop(); opacity.setValue(1); };
  }, [task.id, current?.id, current?.text, done, reducedMotion, opacity]);
  return (
    <View style={styles.page}>
      <ScrollView contentContainerStyle={styles.content} automaticallyAdjustKeyboardInsets
        keyboardDismissMode="interactive" keyboardShouldPersistTaps="handled">
        <View style={s.topLine}>
          <Button title="‹  Today" accessibilityLabel="Back to Today" variant="link" onPress={onBack} />
          {!done && <Button title="Edit task" variant="link" onPress={onEdit} disabled={busy} />}
        </View>
        <View style={[s.priorityCard, done && s.completedCard]}>
          <Text ref={heading} accessible accessibilityRole="header" style={[s.priorityTitle, !done && s.onDark]}>{task.title}</Text>
          {done ? <CompletedLabel /> : <>
            {(!!action || checklist.length > 0) && <View style={s.nextBlock}>
              <Text style={s.nextLabel}>{action ? 'Next step' : 'Checklist'}</Text>
              <Animated.View style={[{ opacity }, width / fontScale < 375 && { minHeight: 56 * fontScale }]}>
                <Text style={s.nextAction}>{action || 'All steps checked'}</Text>
              </Animated.View>
            </View>}
            <ReminderTiming task={task} snapshot={snapshot} now={now} confirmed={confirmed} updated={updatedFollowup} light detail />
          </>}
          <SmallerStep key={task.id} current={done ? undefined : current} heading={heading}
            busy={busy} reducedMotion={reducedMotion} onRenameStep={onRenameStep} />
          {done && checklist.length > 0 && (
            <Button title="Use this checklist again" variant="secondary" onPress={onReuse} disabled={busy} />
          )}
        </View>
        <StatusMessage message={notice} />
        <RetryNotice issue={issue} busy={busy} onRetry={onRetry} />
        {!done && <PermissionNotice permission={snapshot.permission} onPermission={onPermission} busy={busy} />}
        {done && !checklist.length && !!task.firstStep && (
          <View style={s.field}>
            <Text style={s.fieldLabel}>First step</Text>
            <Text selectable style={styles.body}>{task.firstStep}</Text>
          </View>
        )}
        {checklist.length > 0 && (
          <View>
            <View style={s.checklistHeader}>
              <Text accessibilityRole="header" style={s.groupTitle}>
                {task.checklistTemplate === 'composed' ? 'Checklist' :
                  task.checklistTemplate === 'math' ? 'Math checklist' : 'Chemistry checklist'}
              </Text>
              {!!savingStepId && <Text style={s.timing}>Saving step…</Text>}
            </View>
            <ChecklistProgress checked={checkedCount} total={checklist.length} reducedMotion={reducedMotion} />
            {checklist.map(step => (
              <ChecklistRow key={step.id} step={step} current={!done && current?.id === step.id}
                disabled={done || busy} saving={savingStepId === step.id}
                reducedMotion={reducedMotion} onStepChecked={onStepChecked} />
            ))}
          </View>
        )}
        {!done && !followupConfirmed && (!checklist.length || current) && (
          <View style={s.field}>
            <Text style={s.fieldLabel}>Follow up if still open</Text>
            <Text style={styles.body}>{task.followUp ? 'On' : 'Off'}{task.shortTest ? ' · Short test timing' : ''}</Text>
          </View>
        )}
      </ScrollView>
      <View style={s.footer}>
        <Button title={done ? 'Back to Today' : 'Mark done'} onPress={done ? onBack : onDone} disabled={busy} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  topLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  more: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
  moreGlyph: { color: colors.accent, fontSize: 17, fontWeight: '700', letterSpacing: 1.5 },
  panel: { borderLeftWidth: 3, borderLeftColor: colors.accent, paddingLeft: 14, gap: 6 },
  panelTitle: { color: colors.ink, fontWeight: '700', fontSize: 18 },
  feedback: { color: colors.ink, fontSize: 16, fontWeight: '500' },
  search: {
    color: colors.ink, backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 1,
    borderRadius: 10, minHeight: 48, paddingHorizontal: 14, paddingVertical: 10, fontSize: 17,
  },
  empty: { gap: 8, marginTop: 22 },
  priorityGroup: { gap: 8 },
  priorityCard: { backgroundColor: colors.accent, borderRadius: 20, padding: 20, gap: 14 },
  resumeFooter: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 16, rowGap: 8 },
  resumePressed: { opacity: 0.86 },
  resumeTiming: { flexGrow: 1, maxWidth: '100%' },
  continueCue: { flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '100%' },
  continueLabel: { color: colors.surface, fontSize: 16, fontWeight: '600', flexShrink: 1 },
  chevron: { width: 7, height: 7, borderTopWidth: 2, borderRightWidth: 2, borderColor: colors.surface,
    transform: [{ rotate: '45deg' }] },
  nextBlock: { borderLeftWidth: 2, borderLeftColor: colors.paper, paddingLeft: 12, gap: 3 },
  nextLabel: { color: colors.paper, fontSize: 14, fontWeight: '600' },
  nextAction: { color: colors.surface, fontSize: 22, lineHeight: 28, fontWeight: '600', letterSpacing: -0.3 },
  times: { gap: 3 },
  timing: { color: colors.muted, fontSize: 15, fontVariant: ['tabular-nums'] },
  checklistHeader: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between',
    alignItems: 'baseline', columnGap: 12, rowGap: 4 },
  progress: { gap: 6, paddingBottom: 6 },
  progressTrack: { height: 4, borderRadius: 2, overflow: 'hidden', backgroundColor: colors.line },
  progressFill: { flex: 1, backgroundColor: colors.accent, transformOrigin: 'left center' },
  completedCard: { backgroundColor: colors.surface },
  completionCheck: { color: colors.success, fontWeight: '700' },
  featuredBody: { minHeight: 56, paddingVertical: 21, gap: 8 },
  completedBody: { minHeight: 56, paddingVertical: 14, gap: 4 },
  priorityTitle: { color: colors.ink, fontSize: 29, fontWeight: '700', letterSpacing: -0.4 },
  onDark: { color: colors.paper },
  row: { minHeight: 56, paddingVertical: 14, gap: 4, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  rowTitle: { color: colors.ink, fontSize: 20, fontWeight: '600' },
  status: { color: colors.muted, fontSize: 14, fontWeight: '600' },
  groupTitle: { color: colors.ink, fontSize: 17, fontWeight: '700', marginBottom: 2 },
  pressed: { opacity: 0.72 },
  footer: { paddingHorizontal: 22, paddingVertical: 10, backgroundColor: colors.paper },
  field: { gap: 6 },
  fieldLabel: { fontSize: 15, fontWeight: '700', color: colors.muted },
  stepRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  checkBox: { width: 24, height: 24, borderRadius: 6, borderWidth: 1.5, borderColor: colors.muted,
    justifyContent: 'center', alignItems: 'center' },
  checkedBox: { borderColor: colors.accent, backgroundColor: colors.accent },
  savingBox: { borderColor: colors.accent, borderStyle: 'dashed' },
  checkmark: { color: colors.paper, fontSize: 16, fontWeight: '700' },
  stepText: { flex: 1 },
  currentText: { color: colors.accent, fontWeight: '600' },
  checkedText: { color: colors.muted, textDecorationLine: 'line-through' },
});
