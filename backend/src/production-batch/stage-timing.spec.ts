import { describe, expect, it } from '@jest/globals';
import {
  calculateProductionStageTiming,
  toJsonSafeProductionStageEvents,
} from './stage-timing.js';

describe('calculateProductionStageTiming', () => {
  it('separates run time from reason-coded downtime and compares with target', () => {
    const timing = calculateProductionStageTiming(
      [
        { eventType: 'START', occurredAt: '2026-11-26T08:00:00.000Z' },
        {
          eventType: 'PAUSE',
          downtimeReason: 'BREAKDOWN',
          occurredAt: '2026-11-26T08:01:00.000Z',
        },
        { eventType: 'RESUME', occurredAt: '2026-11-26T08:02:00.000Z' },
        { eventType: 'COMPLETE', occurredAt: '2026-11-26T08:03:00.000Z' },
      ],
      2,
      new Date('2026-11-26T08:10:00.000Z'),
    );

    expect(timing).toEqual({
      elapsedSeconds: 180,
      activeSeconds: 120,
      downtimeSeconds: 60,
      targetVarianceMinutes: 0,
      downtimeByReason: { BREAKDOWN: 60 },
    });
  });

  it('includes an open pause in current downtime without counting it as run time', () => {
    const timing = calculateProductionStageTiming(
      [
        { eventType: 'START', occurredAt: '2026-11-26T08:00:00.000Z' },
        {
          eventType: 'PAUSE',
          downtimeReason: 'QUALITY_HOLD',
          occurredAt: '2026-11-26T08:01:00.000Z',
        },
      ],
      null,
      new Date('2026-11-26T08:04:00.000Z'),
    );

    expect(timing).toEqual({
      elapsedSeconds: 240,
      activeSeconds: 60,
      downtimeSeconds: 180,
      targetVarianceMinutes: null,
      downtimeByReason: { QUALITY_HOLD: 180 },
    });
  });

  it('converts database BigInt ledger positions into JSON-safe strings', () => {
    const events = toJsonSafeProductionStageEvents([
      {
        ledgerSequence: 9007199254740993n,
        eventType: 'START' as const,
        occurredAt: new Date('2026-11-26T08:00:00.000Z'),
      },
    ]);

    expect(events[0]?.ledgerSequence).toBe('9007199254740993');
    expect(() => JSON.stringify(events)).not.toThrow();
  });
});
