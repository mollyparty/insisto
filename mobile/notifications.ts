import * as Notifications from 'expo-notifications';
import { OWNER, ownedAlert, type TestQueue } from './testQueue';

export function runLabel(runId: string) {
  return runId.slice(-6).toUpperCase();
}

// Both the diagnostic harness and real tasks use the same one-shot iOS request.
export function scheduleLocalAlert(id: string, dueAt: number, title: string, body: string, data: Record<string, string | number>) {
  return Notifications.scheduleNotificationAsync({
    identifier: id,
    content: { title, body, sound: 'default', data },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(dueAt) },
  });
}

export const deviceQueue: TestQueue = {
  async pending() {
    const requests = await Notifications.getAllScheduledNotificationsAsync();
    return requests.flatMap((request) => {
      const alert = ownedAlert(request.identifier, request.content.data);
      return alert ? [alert] : [];
    });
  },

  async schedule(alert) {
    const isFirst = alert.kind === 'initial';
    const label = runLabel(alert.runId);
    return scheduleLocalAlert(alert.id, alert.dueAt,
      isFirst ? `1 · Study for chemistry · ${label}` : `2 · Chemistry follow-up · ${label}`,
      isFirst ? 'Your chemistry exam is tomorrow.' : 'Chemistry is still on your list. Start with chapter 4 notes.',
      { owner: OWNER, runId: alert.runId, kind: alert.kind, dueAt: alert.dueAt });
  },

  cancel(id) {
    return Notifications.cancelScheduledNotificationAsync(id);
  },
};
