import { ScrollView, StyleSheet, Text, View } from 'react-native';
import type { Snapshot } from './taskEngine';
import { Button, colors, styles } from './ui';

export function TaskQueueStatus({ snapshot, checkedAt, onBack, onRefresh }: {
  snapshot: Snapshot; checkedAt: number; onBack: () => void; onRefresh: () => void;
}) {
  const requests = snapshot.pending?.slice().sort((a, b) => a.dueAt - b.dueAt);
  const titles = new Map(snapshot.tasks.map(task => [task.id, task.title]));
  return <ScrollView contentContainerStyle={styles.content}>
    <Button title="Back to Today" variant="link" onPress={onBack} />
    <Text accessibilityRole="header" style={styles.heading}>Scheduled requests</Text>
    <Text style={styles.body}>Task alerts in the iOS pending queue. The separate notification test has its own queue view.</Text>
    <Button title="Refresh requests" variant="secondary" onPress={onRefresh} />
    <Text style={styles.muted}>{requests ? `${requests.length} pending · checked ${new Date(checkedAt).toLocaleTimeString()}` :
      'Queue unavailable. Refresh to check again.'}</Text>
    {requests?.map(alert => <View key={alert.id} style={s.record}>
      <Text style={s.title}>{titles.get(alert.taskId) ?? 'Task no longer available'}</Text>
      <Text style={styles.body}>{alert.kind === 'initial' ? 'Initial reminder' : 'Follow-up'} · {new Date(alert.dueAt).toLocaleString()}</Text>
      <Text selectable style={styles.muted}>{alert.id}</Text>
    </View>)}
  </ScrollView>;
}

const s = StyleSheet.create({
  record: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.line, paddingTop: 12, gap: 6 },
  title: { fontSize: 18, fontWeight: '600', color: colors.ink },
});
