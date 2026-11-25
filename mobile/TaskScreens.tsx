import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { futurePending, nextPending, type Snapshot, type Task } from './taskEngine';
import { Button, colors, formatAlertTime, styles } from './ui';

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
  recentlyCompletedId?: string;
};

type DetailProps = CommonProps & {
  task: Task;
  onBack: () => void;
  onEdit: () => void;
  onDone: () => void;
  onStepChecked: (stepId: string, checked: boolean) => void;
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

function TaskRow({ task, snapshot, now, onOpen, featured = false }: {
  task: Task; snapshot: Snapshot; now: number; onOpen: (id: string) => void; featured?: boolean;
}) {
  const done = task.completedAt !== null;
  const standout = featured || (task.important && !done);
  const state = done ? 'Completed' : task.important ? 'Important · Open' : 'Open';
  const actual = snapshot.permission === 'allowed' ? futurePending(task, snapshot.pending, now) : [];
  const issue = snapshot.issues[task.id];
  const day = new Date(task.reminderAt);
  const daySuffix = day.toDateString() === new Date(now).toDateString() ? '' : ` · ${otherDate.format(day)}`;
  let reminderState = '';
  if (!done) {
    if (permissionOff(snapshot.permission)) reminderState = 'Notifications off';
    else if (snapshot.permission === 'unknown' || snapshot.pending === null) reminderState = 'Reminder status unavailable';
    else if (!actual.length && !issue) reminderState = 'No upcoming alerts';
  }
  return (
    <Pressable accessibilityRole="button" accessibilityHint="Opens task details" onPress={() => onOpen(task.id)}
      style={({ pressed }) => [standout ? s.priorityCard : s.row, pressed && s.pressed]}>
      <Text style={[s.status, standout && s.onDark]}>{state}{daySuffix}</Text>
      <Text style={[standout ? s.priorityTitle : s.rowTitle, standout && s.onDark]}>{task.title}</Text>
      {actual.map(alert => (
        <Text key={alert.id} style={[styles.muted, standout && s.onDark]}>
          {alert.kind === 'initial' ? 'Reminder' : 'Follow-up'} · {formatAlertTime(alert.dueAt, now, task.shortTest)}
        </Text>
      ))}
      {!!reminderState && <Text style={[styles.muted, standout && s.onDark]}>{reminderState}</Text>}
      {!!issue && (
        <Text style={[s.status, standout && s.onDark]}>
          {done ? 'Alert cleanup needs attention' : 'Reminders need attention'}
        </Text>
      )}
    </Pressable>
  );
}

export function TodayScreen({
  snapshot, now, notice, busy, onOpen, onAdd, onPermission, onRetry, onDiagnostics, onQueue, recentlyCompletedId,
}: TodayProps) {
  const [options, setOptions] = useState(false);
  const [search, setSearch] = useState('');
  const query = search.trim().toLocaleLowerCase();
  const visible = query ? snapshot.tasks.filter(task => task.title.toLocaleLowerCase().includes(query)) : snapshot.tasks;
  const open = visible.filter(task => task.completedAt === null).sort((a, b) => a.reminderAt - b.reminderAt);
  const today = new Date(now).toDateString();
  const isToday = (task: Task) => new Date(task.reminderAt).toDateString() === today;
  const important = open.filter(task => isToday(task) && task.important);
  const ordinary = open.filter(task => isToday(task) && !task.important);
  const otherDays = open.filter(task => !isToday(task));
  const recent = visible.find(task => task.id === recentlyCompletedId && task.completedAt !== null);
  const completed = visible.filter(task => task.completedAt !== null && task.id !== recent?.id)
    .sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0));
  const row = (task: Task) => <TaskRow key={task.id} task={task} snapshot={snapshot} now={now} onOpen={onOpen} />;

  return (
    <View style={styles.page}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
        automaticallyAdjustKeyboardInsets>
        <View>
          <View style={s.topLine}>
            <Text style={s.brand}>INSISTO</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="More options" accessibilityState={{ expanded: options }}
              onPress={() => setOptions(value => !value)} style={({ pressed }) => [s.more, pressed && s.pressed]}>
              <Text style={s.moreGlyph}>•••</Text>
            </Pressable>
          </View>
          {options && (
            <View>
              <Button title="Scheduled requests" variant="link" disabled={busy} onPress={onQueue} />
              <Button title="Notification diagnostics" variant="link" onPress={onDiagnostics} />
            </View>
          )}
          <Text accessibilityRole="header" style={styles.title}>Today</Text>
          <Text style={styles.muted}>{todayDate.format(now)}</Text>
        </View>
        <StatusMessage message={notice} />
        <RetryNotice issue={snapshot.issues['*']} onRetry={onRetry} busy={busy} />
        {snapshot.tasks.length >= 6 && (
          <TextInput
            accessibilityLabel="Search tasks by title" placeholder="Search tasks by title" value={search}
            onChangeText={setSearch} returnKeyType="search" clearButtonMode="while-editing" autoCorrect={false}
            placeholderTextColor={colors.muted} style={s.search}
          />
        )}
        {recent && <TaskRow task={recent} featured snapshot={snapshot} now={now} onOpen={onOpen} />}
        {open.length > 0 && <PermissionNotice permission={snapshot.permission} onPermission={onPermission} busy={busy} />}
        {!snapshot.tasks.length && (
          <View style={s.empty}>
            <Text accessibilityRole="header" style={styles.heading}>No tasks yet</Text>
            <Text style={styles.body}>Add a task and choose when you want a reminder.</Text>
          </View>
        )}
        {!!query && !visible.length && (
          <View style={s.field}>
            <Text style={styles.body}>No tasks match this search.</Text>
            <Button title="Clear search" variant="link" onPress={() => setSearch('')} />
          </View>
        )}
        {important.length > 0 && <View style={s.priorityGroup}>{important.map(row)}</View>}
        {ordinary.length > 0 && (
          <View>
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
        {completed.length > 0 && (
          <View>
            <Text accessibilityRole="header" style={s.groupTitle}>Completed</Text>
            {completed.map(row)}
          </View>
        )}
      </ScrollView>
      <View style={s.footer}><Button title="Add task" onPress={onAdd} disabled={busy} /></View>
    </View>
  );
}

export function DetailScreen({ task, snapshot, now, busy, notice, onBack, onEdit, onDone, onPermission, onRetry, onStepChecked }: DetailProps) {
  const done = task.completedAt !== null;
  const next = !done && snapshot.permission === 'allowed' ? nextPending(task, snapshot.pending, now) : null;
  const issue = [snapshot.issues['*'], snapshot.issues[task.id]].filter(Boolean).join(' ');
  const checklist = task.checklist ?? [];
  const checkedCount = checklist.filter(step => step.checked).length;
  return (
    <View style={styles.page}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={s.topLine}>
          <Button title="‹  Today" accessibilityLabel="Back to Today" variant="link" onPress={onBack} />
          {!done && <Button title="Edit task" variant="link" onPress={onEdit} disabled={busy} />}
        </View>
        <Text accessibilityRole="header" style={styles.title}>Task detail</Text>
        <View style={s.priorityCard}>
          <Text style={[s.status, s.onDark]}>{done ? 'Completed' : task.important ? 'Important · Open' : 'Open'}</Text>
          <Text style={[s.priorityTitle, s.onDark]}>{task.title}</Text>
        </View>
        <StatusMessage message={notice} />
        <RetryNotice issue={issue} busy={busy} onRetry={onRetry} />
        {!done && <PermissionNotice permission={snapshot.permission} onPermission={onPermission} busy={busy} />}
        {checklist.length > 0 && (
          <View style={s.field}>
            <Text accessibilityRole="header" style={s.groupTitle}>
              {task.checklistTemplate === 'math' ? 'Math checklist' : 'Chemistry checklist'}
            </Text>
            <Text style={styles.muted}>{checkedCount} of {checklist.length} checked</Text>
            {checklist.map(step => (
              <Pressable key={step.id}
                accessibilityRole="checkbox" accessibilityLabel={step.text}
                accessibilityState={{ checked: step.checked, disabled: done || busy }}
                disabled={done || busy} onPress={() => onStepChecked(step.id, !step.checked)}
                style={({ pressed }) => [s.stepRow, pressed && s.pressed]}>
                <View style={[s.checkBox, step.checked && s.checkedBox]}>
                  {step.checked && <Text allowFontScaling={false} style={s.checkmark}>✓</Text>}
                </View>
                <Text style={[styles.body, s.stepText]}>{step.text}</Text>
              </Pressable>
            ))}
            {!done && checkedCount === checklist.length && (
              <Text style={styles.muted}>All steps checked. Mark the task done when you’re finished.</Text>
            )}
          </View>
        )}
        {!checklist.length && !!task.firstStep && (
          <View style={s.field}>
            <Text style={s.fieldLabel}>First step</Text>
            <Text selectable style={styles.body}>{task.firstStep}</Text>
          </View>
        )}
        {next && (
          <View style={s.field}>
            <Text style={s.fieldLabel}>Next scheduled alert</Text>
            <Text style={styles.body}>
              {next.kind === 'initial' ? 'Reminder' : 'Follow-up'} · {formatAlertTime(next.dueAt, now, task.shortTest)}
            </Text>
          </View>
        )}
        {!done && (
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
  brand: { color: colors.ink, fontSize: 12, fontWeight: '700', letterSpacing: 2 },
  panel: { borderLeftWidth: 3, borderLeftColor: colors.accent, paddingLeft: 14, gap: 6 },
  panelTitle: { color: colors.ink, fontWeight: '700', fontSize: 18 },
  feedback: { color: colors.ink, fontSize: 16, fontWeight: '500' },
  search: {
    color: colors.ink, backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 1,
    borderRadius: 10, minHeight: 48, paddingHorizontal: 14, paddingVertical: 10, fontSize: 17,
  },
  empty: { gap: 8, marginTop: 22 },
  priorityGroup: { gap: 12 },
  priorityCard: { backgroundColor: colors.ink, borderRadius: 20, padding: 21, gap: 8 },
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
  checkmark: { color: colors.paper, fontSize: 16, fontWeight: '700' },
  stepText: { flex: 1 },
});
