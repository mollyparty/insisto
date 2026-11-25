export const INITIAL_SECONDS = 15;
export const FOLLOWUP_SECONDS = 60;
export const OWNER = 'insisto.milestone1.local-alerts.v1';

export type AlertKind = 'initial' | 'followup';

export type AlertRecord = {
  id: string;
  kind: AlertKind;
  dueAt: number;
  runId: string;
};

export type TestQueue = {
  // The native adapter filters the shared queue through ownedAlert.
  pending(): Promise<AlertRecord[]>;
  schedule(alert: AlertRecord): Promise<string>;
  cancel(id: string): Promise<void>;
};

export function ownedAlert(identifier: string, data: unknown): AlertRecord | null {
  if (!identifier || typeof data !== 'object' || data === null) return null;
  const payload = data as Record<string, unknown>;
  const { owner, runId, kind, dueAt } = payload;
  if (
    owner !== OWNER || typeof runId !== 'string' || runId.length === 0 ||
    (kind !== 'initial' && kind !== 'followup') ||
    typeof dueAt !== 'number' || !Number.isSafeInteger(dueAt) || dueAt <= 0
  ) return null;

  return { id: identifier, kind, dueAt, runId };
}

function sameAlert(left: AlertRecord, right: AlertRecord): boolean {
  return left.runId === right.runId && left.kind === right.kind && left.dueAt === right.dueAt;
}

async function checkRemoval(queue: TestQueue, matches: (alert: AlertRecord) => boolean, deadline = Infinity) {
  const retryMs = 120;
  let remaining = (await queue.pending()).filter(matches);
  // iOS starts removing pending requests without a completion callback.
  if (remaining.length && Date.now() + retryMs < deadline) {
    await new Promise<void>(resolve => setTimeout(resolve, retryMs));
    remaining = (await queue.pending()).filter(matches);
  }
  return { remaining, checkedAt: Date.now() };
}

async function clearPending(queue: TestQueue, runId?: string, acceptedIds: string[] = []) {
  const matches = (alert: AlertRecord) => runId === undefined || alert.runId === runId;
  const ids = new Set(acceptedIds);
  try {
    for (const alert of await queue.pending()) {
      if (matches(alert)) ids.add(alert.id);
    }
  } catch (error) {
    if (ids.size === 0) throw error;
    // A partial schedule can still be reversed using IDs returned by iOS.
  }

  await Promise.allSettled([...ids].map(id => queue.cancel(id)));
  const { remaining } = await checkRemoval(queue, matches);
  if (remaining.length > 0) {
    throw new Error(`Still pending: ${remaining.map(alert => alert.id).join(', ')}. Retry Reset.`);
  }
}

export async function resetTest(queue: TestQueue): Promise<void> {
  await clearPending(queue);
}

export async function scheduleRun(queue: TestQueue): Promise<AlertRecord[]> {
  if ((await queue.pending()).length > 0) {
    throw new Error('A test request is already pending. Use Reset before scheduling again.');
  }

  // Match the whole-second precision of iOS calendar notification triggers.
  const start = Math.ceil(Date.now() / 1000) * 1000;
  const runId = `${start.toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const record = (kind: AlertKind, seconds: number): AlertRecord => ({
    id: `insisto-m1-${runId}-${kind}`,
    kind, dueAt: start + seconds * 1000, runId,
  });
  const planned = [record('initial', INITIAL_SECONDS), record('followup', FOLLOWUP_SECONDS)];
  const acceptedIds: string[] = [];

  try {
    for (const alert of planned) {
      acceptedIds.push(await queue.schedule(alert));
    }
    const pending = (await queue.pending()).filter(alert => alert.runId === runId);
    if (pending.length !== 2 || Date.now() >= planned[0].dueAt) {
      throw new Error('Could not verify both requests before the first alert time. Repeat this run.');
    }
    return planned.map(alert => {
      const match = pending.find(candidate => sameAlert(candidate, alert));
      if (!match) throw new Error(`iOS did not confirm the ${alert.kind} request.`);
      return match;
    });
  } catch (error) {
    try {
      await clearPending(queue, runId, acceptedIds);
    } catch (cleanupError) {
      const detail = cleanupError instanceof Error ? cleanupError.message : String(cleanupError);
      const original = error instanceof Error ? error.message : String(error);
      throw new Error(`${original} Cleanup could not be confirmed. Use Reset and check the queue. ${detail}`);
    }
    throw error;
  }
}

export async function cancelFollowup(queue: TestQueue, alert: AlertRecord): Promise<number> {
  if (alert.kind !== 'followup') throw new Error('Choose the follow-up request to cancel.');
  const pending = await queue.pending();
  const target = pending.find(candidate => sameAlert(candidate, alert));
  if (!target) throw new Error('The follow-up was already absent. Repeat Run B to verify cancellation.');
  if (Date.now() >= target.dueAt) throw new Error('The follow-up was already due. Repeat Run B.');
  if (pending.some(candidate => candidate.runId === target.runId && candidate.kind === 'initial')) {
    throw new Error('Wait for the initial alert on the locked phone, then return to cancel the follow-up.');
  }

  await queue.cancel(target.id);
  const { remaining, checkedAt } = await checkRemoval(queue, candidate => sameAlert(candidate, target), target.dueAt);
  if (checkedAt >= target.dueAt) {
    throw new Error('The queue was checked after the deadline. Repeat Run B to verify early cancellation.');
  }
  if (remaining.length > 0) {
    throw new Error('The follow-up is still pending. Cancellation could not be verified.');
  }
  return checkedAt;
}
