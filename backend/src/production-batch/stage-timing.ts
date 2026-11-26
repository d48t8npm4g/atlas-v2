export type TimedProductionStageEvent = {
  eventType: 'START' | 'PAUSE' | 'RESUME' | 'COMPLETE';
  downtimeReason?: string | null;
  occurredAt: Date | string;
};

export type ProductionStageTiming = {
  elapsedSeconds: number;
  activeSeconds: number;
  downtimeSeconds: number;
  targetVarianceMinutes: number | null;
  downtimeByReason: Record<string, number>;
};

export function toJsonSafeProductionStageEvents<
  T extends { ledgerSequence: bigint | number | string },
>(events: T[]) {
  return events.map((event) => ({
    ...event,
    ledgerSequence: event.ledgerSequence.toString(),
  }));
}

export function calculateProductionStageTiming(
  events: TimedProductionStageEvent[],
  targetMinutes: number | null,
  now = new Date(),
): ProductionStageTiming {
  let startedAt: number | null = null;
  let activeFrom: number | null = null;
  let pausedFrom: number | null = null;
  let activeMilliseconds = 0;
  let pausedReason: string | null = null;
  let endAt: number | null = null;
  const downtimeByReasonMilliseconds: Record<string, number> = {};

  for (const event of events) {
    const occurredAt = new Date(event.occurredAt).getTime();
    if (!Number.isFinite(occurredAt)) continue;
    if (event.eventType === 'START') {
      startedAt = occurredAt;
      activeFrom = occurredAt;
      continue;
    }
    if (event.eventType === 'PAUSE') {
      if (activeFrom !== null && occurredAt >= activeFrom) {
        activeMilliseconds += occurredAt - activeFrom;
      }
      activeFrom = null;
      pausedFrom = occurredAt;
      pausedReason = event.downtimeReason ?? 'OTHER';
      continue;
    }
    if (event.eventType === 'RESUME') {
      if (pausedFrom !== null && occurredAt >= pausedFrom) {
        const interval = occurredAt - pausedFrom;
        if (pausedReason) {
          downtimeByReasonMilliseconds[pausedReason] =
            (downtimeByReasonMilliseconds[pausedReason] ?? 0) + interval;
        }
      }
      pausedFrom = null;
      pausedReason = null;
      activeFrom = occurredAt;
      continue;
    }
    if (event.eventType === 'COMPLETE') {
      if (activeFrom !== null && occurredAt >= activeFrom) {
        activeMilliseconds += occurredAt - activeFrom;
      }
      activeFrom = null;
      pausedFrom = null;
      pausedReason = null;
      endAt = occurredAt;
    }
  }

  if (startedAt !== null) {
    const effectiveEnd = endAt ?? now.getTime();
    if (activeFrom !== null && effectiveEnd >= activeFrom) {
      activeMilliseconds += effectiveEnd - activeFrom;
    }
    if (pausedFrom !== null && effectiveEnd >= pausedFrom) {
      const interval = effectiveEnd - pausedFrom;
      if (pausedReason) {
        downtimeByReasonMilliseconds[pausedReason] =
          (downtimeByReasonMilliseconds[pausedReason] ?? 0) + interval;
      }
    }
  }

  const elapsedSeconds =
    startedAt === null
      ? 0
      : Math.max(0, Math.floor(((endAt ?? now.getTime()) - startedAt) / 1000));
  const activeSeconds = Math.max(0, Math.floor(activeMilliseconds / 1000));
  const downtimeSeconds = Math.max(0, elapsedSeconds - activeSeconds);
  const downtimeByReason = Object.fromEntries(
    Object.entries(downtimeByReasonMilliseconds).map(([reason, duration]) => [
      reason,
      Math.max(0, Math.floor(duration / 1000)),
    ]),
  );
  return {
    elapsedSeconds,
    activeSeconds,
    downtimeSeconds,
    targetVarianceMinutes:
      targetMinutes === null
        ? null
        : Math.round((activeSeconds / 60 - targetMinutes) * 100) / 100,
    downtimeByReason,
  };
}
