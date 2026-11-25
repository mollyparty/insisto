import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativePending, Task } from './taskEngine';
import { inspectTaskQueue } from './taskNative';
import { Button, colors, styles } from './ui';

export function TaskQueueStatus({ tasks, onBack }: {
  tasks: Task[]; onBack: () => void;
}) {
  const [reading, setReading] = useState<{ requests: NativePending[]; at: number } | null>(null);
  const [error, setError] = useState('');
  const sequence = useRef(0);
  const read = useCallback(async () => {
    const token = ++sequence.current;
    try {
      const requests = await inspectTaskQueue();
      if (token !== sequence.current) return;
      setReading({ requests: requests.slice().sort((a, b) => a.dueAt - b.dueAt), at: Date.now() });
      setError('');
    } catch {
      if (token !== sequence.current) return;
      setReading(null);
      setError('The queue could not be read. Tap Refresh requests to try again.');
    }
  }, []);
  useEffect(() => {
    void read();
    const sub = AppState.addEventListener('change', state => { if (state === 'active') void read(); });
    return () => { sequence.current++; sub.remove(); };
  }, [read]);
  const titles = new Map(tasks.map(task => [task.id, task.title]));
  return <ScrollView contentContainerStyle={styles.content}>
    <Button title="Back to Today" variant="link" onPress={onBack} />
    <Text accessibilityRole="header" style={styles.heading}>Scheduled requests</Text>
    <Text style={styles.body}>Task alerts in the iOS pending queue. The separate notification test has its own queue view.</Text>
    <Button title="Refresh requests" variant="secondary" onPress={() => { void read(); }} />
    <Text style={styles.muted}>{error || (reading ? `${reading.requests.length} pending · checked ${new Date(reading.at).toLocaleTimeString()}` :
      'Reading the iOS queue…')}</Text>
    {reading?.requests.map(alert => <View key={alert.id} style={s.record}>
      <Text style={s.title}>{titles.get(alert.taskId) ?? 'Task no longer available'}</Text>
      <Text style={styles.body}>{alert.kind === 'initial' ? 'Initial reminder' : 'Follow-up'}</Text>
      <Text selectable style={styles.body}>{alert.body ?? 'Body unavailable'}</Text>
      <Text selectable style={styles.muted}>Recorded due time · {alert.dueAt > 0 ? new Date(alert.dueAt).toLocaleString() : 'Unknown'}</Text>
      {alert.dueAt > 0 && <Text selectable style={styles.muted}>Due UTC · {new Date(alert.dueAt).toISOString()}</Text>}
      <Text selectable style={styles.muted}>Task ID · {alert.taskId}</Text>
      <Text selectable style={styles.muted}>Request ID · {alert.id}</Text>
    </View>)}
  </ScrollView>;
}

const s = StyleSheet.create({
  record: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.line, paddingTop: 12, gap: 6 },
  title: { fontSize: 18, fontWeight: '600', color: colors.ink },
});
