import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { deviceQueue, runLabel } from './notifications';
import { cancelFollowup, FOLLOWUP_SECONDS, INITIAL_SECONDS, resetTest, scheduleRun, type AlertRecord } from './testQueue';

type Permission = Awaited<ReturnType<typeof Notifications.getPermissionsAsync>>;

function clock(time: number) {
  return new Date(time).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function describePermission(info: Permission | null) {
  if (!info) return 'Checking permission…';
  if (info.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL) return 'Quiet delivery only';
  if (info.granted) return 'Allowed';
  return info.status === 'denied' ? 'Denied' : 'Permission not requested';
}

function lockAlertsAllowed(info: Permission | null) {
  return !!info?.granted && info.ios?.status !== Notifications.IosAuthorizationStatus.PROVISIONAL
    && info.ios?.allowsDisplayOnLockScreen !== false;
}

function Action({ title, disabled, onPress, primary = false }: {
  title: string; disabled?: boolean; onPress: () => void; primary?: boolean;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled }}
      disabled={disabled} onPress={onPress}
      style={({ pressed }) => [s.button, primary && s.primary, disabled && s.disabled, pressed && s.pressed]}>
      <Text style={[s.buttonText, primary && s.primaryText]}>{title}</Text>
    </Pressable>
  );
}

export default function Diagnostics({ onBack }: { onBack: () => void }) {
  const [permission, setPermission] = useState<Permission | null>(null);
  const [records, setRecords] = useState<AlertRecord[]>([]);
  const [pending, setPending] = useState<AlertRecord[] | null>(null);
  const [asOf, setAsOf] = useState<number | null>(null);
  const [cancelTime, setCancelTime] = useState<number | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const refreshQueue = useCallback(async () => {
    try {
      const requests = (await deviceQueue.pending()).sort((a, b) => a.dueAt - b.dueAt);
      setPending(requests);
      setAsOf(Date.now());
      // Recover any pending test after a JS reload using the native queue alone.
      if (requests.length) setRecords(previous => previous.length ? previous : requests);
    } catch (error) {
      setPending(null);
      setAsOf(null);
      throw error;
    }
  }, []);

  const perform = useCallback(async (action: () => Promise<void>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      await action();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }, []);

  const refresh = useCallback(async () => {
    setPermission(await Notifications.getPermissionsAsync());
    await refreshQueue();
  }, [refreshQueue]);

  useEffect(() => {
    void perform(refresh);
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') void perform(refresh);
    });
    return () => sub.remove();
  }, [perform, refresh]);

  const canAlert = lockAlertsAllowed(permission);
  const settingsNeeded = permission !== null && !canAlert && (!permission.canAskAgain || permission.granted);
  const followup = records.find(record => record.kind === 'followup');
  const hasFollowup = followup && pending?.some(record => record.id === followup.id);
  const runtime = Constants.executionEnvironment === ExecutionEnvironment.StoreClient
    ? `Expo Go ${Constants.expoVersion ?? ''}`.trim() : Constants.executionEnvironment;

  async function enable() {
    if (settingsNeeded) {
      await Linking.openSettings();
      return;
    }
    const info = await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true, allowBadge: false } });
    setPermission(info);
    setMessage(lockAlertsAllowed(info) ? 'Ready to schedule.' : 'Allow Lock Screen alerts for Expo Go in iOS Settings.');
  }

  async function schedule() {
    const info = await Notifications.getPermissionsAsync();
    setPermission(info);
    if (!lockAlertsAllowed(info)) throw new Error('Enable Lock Screen alerts before scheduling.');
    try {
      const pair = await scheduleRun(deviceQueue);
      setRecords(pair);
      setCancelTime(null);
      setMessage('Both requests queued. Go to the Home Screen and lock the phone now.');
    } finally {
      await refreshQueue();
    }
  }

  async function cancel() {
    if (!followup) return;
    try {
      const checkedAt = await cancelFollowup(deviceQueue, followup);
      setCancelTime(checkedAt);
      setMessage('Relock now. Watch past the original follow-up time.');
    } finally {
      await refreshQueue();
    }
  }

  async function reset() {
    try {
      await resetTest(deviceQueue);
      setRecords([]);
      setCancelTime(null);
      setMessage('Test reset. Previously delivered alerts may still be in Notification Center.');
    } finally {
      await refreshQueue();
    }
  }

  return (
    <View style={s.page}>
      <ScrollView contentContainerStyle={s.content}>
        <Action title="Back to Today" disabled={busy} onPress={onBack} />
        <Text accessibilityRole="header" style={s.title}>Notification test</Text>
        <Text style={s.muted}>{runtime} · iOS {Platform.Version}</Text>
        <View style={s.section}>
          <Text style={s.label}>Notification permission</Text>
          <Text style={s.value}>{describePermission(permission)}</Text>
          <Text style={s.muted}>Lock Screen alerts: {permission?.ios?.allowsDisplayOnLockScreen == null
            ? 'check iOS Settings' : permission.ios.allowsDisplayOnLockScreen ? 'on' : 'off'}</Text>
          {!canAlert && <Action title={settingsNeeded ? 'Open iOS Settings' : 'Enable notifications'}
            disabled={busy || !permission} onPress={() => void perform(enable)} />}
        </View>
        <Text style={s.body}>The initial reminder is due in {INITIAL_SECONDS}s and the follow-up in {FOLLOWUP_SECONDS}s. Observe both on the locked phone. On the second run, cancel after seeing the initial reminder.</Text>
        <Action title="Schedule Test" primary disabled={busy || !canAlert || pending === null || pending.length > 0}
          onPress={() => void perform(schedule)} />
        <Action title="Cancel Follow-up" disabled={busy || !hasFollowup} onPress={() => void perform(cancel)} />
        {!!message && <Text accessibilityLiveRegion="polite" style={s.message}>{message}</Text>}
        {cancelTime !== null && followup && (
          <Text selectable style={s.proof}>Follow-up verified absent at {clock(cancelTime)} · originally due {clock(followup.dueAt)}</Text>
        )}
        <View style={s.section}>
          <Text accessibilityRole="header" style={s.value}>{records.length ? `Run ${runLabel(records[0].runId)}` : 'Test requests'}</Text>
          <Text style={s.muted}>{pending === null || asOf === null ? 'Queue status unknown' :
            `${pending.length} pending at ${clock(asOf)}`}</Text>
          {records.map(record => (
            <View key={record.id} style={s.record}>
              <Text style={s.label}>{record.kind === 'initial' ? '1 · Initial reminder' : '2 · Follow-up'} · {clock(record.dueAt)}</Text>
              <Text style={s.muted}>{pending === null ? 'Queue status unknown' :
                pending.some(item => item.id === record.id) ? 'Pending at last check' : 'Absent at last check'}</Text>
              <Text selectable style={s.id}>{record.id}</Text>
            </View>
          ))}
        </View>
        <Action title="Refresh status" disabled={busy} onPress={() => void perform(refresh)} />
        <Action title="Reset test" disabled={busy} onPress={() => void perform(reset)} />
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#EEF0F2' },
  content: { paddingHorizontal: 20, paddingVertical: 12, gap: 10 },
  title: { fontSize: 30, fontWeight: '700', color: '#141414' },
  section: { backgroundColor: 'white', padding: 14, borderRadius: 10, gap: 6 },
  value: { fontSize: 20, fontWeight: '600', color: '#141414' },
  label: { fontSize: 16, fontWeight: '600', color: '#141414' },
  body: { fontSize: 16, color: '#141414' },
  muted: { fontSize: 14, color: '#48515A' },
  message: { fontSize: 16, color: '#141414' },
  proof: { fontSize: 16, fontWeight: '600', color: '#06469F' },
  id: { fontSize: 13, color: '#48515A', fontFamily: 'Menlo' },
  record: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#929BA3', paddingTop: 8, gap: 3 },
  button: { justifyContent: 'center', alignItems: 'center', minHeight: 46, backgroundColor: 'white',
    borderWidth: 1, borderColor: '#66717B', borderRadius: 8, padding: 10 },
  buttonText: { fontSize: 16, fontWeight: '600', textAlign: 'center', color: '#141414' },
  primary: { backgroundColor: '#06469F', borderColor: '#06469F' },
  primaryText: { color: 'white' },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.75 },
});
