import AsyncStorage from '@react-native-async-storage/async-storage';
import { randomUUID } from 'expo-crypto';
import * as Notifications from 'expo-notifications';
import { Linking, Platform } from 'react-native';
import { scheduleLocalAlert } from './notifications';
import { createTaskEngine, type NativePending, type TaskQueue } from './taskEngine';
import { decodeTasks, encodeTasks } from './taskStorageCodec';

const STORAGE_KEY = '@insisto/tasks';
const OWNER = 'insisto.tasks.v1';

export async function playCompletionHaptic(): Promise<void> {
  if (Platform.OS !== 'ios') return;
  try {
    const Haptics = await import('expo-haptics');
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  } catch {
    // System settings or unavailable hardware can silence this optional feedback.
  }
}

function permissionState(info: Notifications.NotificationPermissionsStatus): 'allowed' | 'ask' | 'settings' {
  const iosStatus = info.ios?.status;
  if (iosStatus === Notifications.IosAuthorizationStatus.DENIED) return 'settings';
  if (info.granted || iosStatus === Notifications.IosAuthorizationStatus.EPHEMERAL) {
    if (iosStatus === Notifications.IosAuthorizationStatus.PROVISIONAL || info.ios?.allowsDisplayOnLockScreen === false) {
      return 'settings';
    }
    return 'allowed';
  }
  return info.canAskAgain ? 'ask' : 'settings';
}

export async function readPermission() {
  return permissionState(await Notifications.getPermissionsAsync());
}

export async function requestTaskPermission(): Promise<void> {
  const state = await readPermission();
  if (state === 'ask') {
    await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true, allowBadge: false } });
  } else if (state === 'settings') {
    await Linking.openSettings();
  }
}

function taskAlert(request: Notifications.NotificationRequest): NativePending | null {
  const data = request.content.data;
  if (data?.owner !== OWNER || !request.identifier) return null;
  const { taskId, kind, revision, dueAt } = data;
  if (typeof taskId !== 'string' || !taskId || (kind !== 'initial' && kind !== 'followup')
    || typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0
    || typeof dueAt !== 'number' || !Number.isSafeInteger(dueAt) || dueAt <= 0) return null;
  return { id: request.identifier, taskId, kind, revision, dueAt };
}

export function readTaskTap(response: Notifications.NotificationResponse | null) {
  if (!response || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return null;
  const alert = taskAlert(response.notification.request);
  if (!alert) return null;
  return { taskId: alert.taskId, key: JSON.stringify([alert.id, alert.revision, alert.kind, response.notification.date]) };
}

/** Read exactly what iOS currently has pending for production tasks. */
export async function inspectTaskQueue(): Promise<NativePending[]> {
  const requests = await Notifications.getAllScheduledNotificationsAsync();
  const result: NativePending[] = [];
  for (const request of requests) {
    if (request.content.data?.owner !== OWNER || !request.identifier) continue;
    // Keep the identifier of malformed owned requests so the engine can remove them.
    const pending = taskAlert(request) ?? { id: request.identifier, taskId: '', revision: 0, kind: 'initial', dueAt: 0 };
    result.push({ ...pending, body: request.content.body ?? undefined });
  }
  return result;
}

const queue: TaskQueue = {
  pending: inspectTaskQueue,
  schedule(alert) {
    const { taskId, kind, dueAt, revision } = alert;
    return scheduleLocalAlert(alert.id, dueAt, alert.title, alert.body, { owner: OWNER, taskId, kind, dueAt, revision });
  },
  cancel: id => Notifications.cancelScheduledNotificationAsync(id),
};

export const engine = createTaskEngine({
  newId: randomUUID,
  read: async () => decodeTasks(await AsyncStorage.getItem(STORAGE_KEY)),
  write: tasks => AsyncStorage.setItem(STORAGE_KEY, encodeTasks(tasks)),
  queue,
  permission: readPermission,
});
