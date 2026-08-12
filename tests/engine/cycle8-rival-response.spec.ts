import { describe, expect, it } from 'vitest';
import type { RivalStrategy } from '../../src/engine/types';
import type { RivalMarketMemory } from '../../src/engine/ai/RivalMarketMemory';
import {
  selectRivalResponse,
  type RivalResponseConfig,
  type RivalResponseState,
} from '../../src/engine/ai/RivalResponse';

const RECOVERY_POLICY: Readonly<Record<RivalStrategy, RivalStrategy>> =
  Object.freeze({
    frontier: 'cheap',
    cheap: 'enterprise',
    open: 'frontier',
    enterprise: 'open',
  });

const CONFIG: RivalResponseConfig = Object.freeze({
  shareLossThreshold: 0.2,
  cooldownDays: 90,
});

function memory(
  completedQuarterShares: readonly number[],
): RivalMarketMemory {
  return completedQuarterShares.map((marketShare, index) => ({
    day: (index + 1) * 90,
    quarter: index + 1,
    marketShare,
  }));
}

function choose(
  day: number,
  marketMemory: RivalMarketMemory,
  state?: RivalResponseState,
) {
  return selectRivalResponse({
    day,
    coreStrategy: 'frontier',
    recoveryPolicy: RECOVERY_POLICY,
    memory: marketMemory,
    state,
    config: CONFIG,
  });
}

describe('Cycle 8 rival response selector', () => {
  it('uses the stable core program when there is not enough completed-quarter evidence', () => {
    const selection = choose(1, memory([]));
    const oneQuarter = choose(91, memory([0.25]));

    expect(selection).toMatchObject({
      strategy: 'frontier',
      mode: 'core',
      state: { coreStrategy: 'frontier' },
    });
    expect(oneQuarter).toMatchObject({
      strategy: 'frontier',
      mode: 'core',
      state: { coreStrategy: 'frontier' },
    });
  });

  it('chooses the configured recovery program at a 20% completed-quarter share loss', () => {
    const selection = choose(181, memory([0.625, 0.5]));

    expect(selection).toMatchObject({
      strategy: 'cheap',
      mode: 'recovery',
      shareLoss: 0.2,
      state: {
        coreStrategy: 'frontier',
        recoveryStartedDay: 181,
        recoveryUntilDay: 271,
      },
    });
  });

  it('does not trigger below the configured loss threshold', () => {
    const selection = choose(181, memory([0.625, 0.505]));

    expect(selection).toMatchObject({
      strategy: 'frontier',
      mode: 'core',
      state: { coreStrategy: 'frontier' },
    });
  });

  it('consumes each new core-hold quarter once without repeating its evidence', () => {
    const firstQuarter = choose(91, memory([0.25]));
    const repeatedFirstQuarter = choose(
      98,
      memory([0.25]),
      firstQuarter.state,
    );
    const secondQuarter = choose(
      181,
      memory([0.25, 0.21]),
      repeatedFirstQuarter.state,
    );
    const repeatedSecondQuarter = choose(
      188,
      memory([0.25, 0.21]),
      secondQuarter.state,
    );

    expect(firstQuarter).toMatchObject({
      strategy: 'frontier',
      mode: 'core',
      evidenceDay: 90,
      state: { lastEvaluatedEvidenceDay: 90 },
    });
    expect(repeatedFirstQuarter.evidenceDay).toBeUndefined();
    expect(repeatedFirstQuarter.state.lastEvaluatedEvidenceDay).toBe(90);
    expect(secondQuarter).toMatchObject({
      strategy: 'frontier',
      mode: 'core',
      evidenceDay: 180,
      state: { lastEvaluatedEvidenceDay: 180 },
    });
    expect(repeatedSecondQuarter.evidenceDay).toBeUndefined();
    expect(repeatedSecondQuarter.state.lastEvaluatedEvidenceDay).toBe(180);
  });

  it('keeps the recovery program stable throughout its 90-day cooldown', () => {
    const triggered = choose(181, memory([0.5, 0.39]));
    const duringCooldown = choose(270, memory([0.5, 0.39]), triggered.state);

    expect(duringCooldown).toMatchObject({
      strategy: 'cheap',
      mode: 'recovery',
      state: {
        coreStrategy: 'frontier',
        recoveryStartedDay: 181,
        recoveryUntilDay: 271,
      },
    });
  });

  it('returns to the original core program after recovery instead of permanently pivoting', () => {
    const triggered = choose(181, memory([0.5, 0.39]));
    const recovered = choose(
      271,
      memory([0.5, 0.39, 0.4]),
      triggered.state,
    );

    expect(recovered).toMatchObject({
      strategy: 'frontier',
      mode: 'core',
      state: { coreStrategy: 'frontier' },
    });
  });

  it('consumes evidence accumulated during recovery before the next cadence can re-pivot', () => {
    const triggered = choose(181, memory([0.5, 0.39]));
    const recovered = choose(
      271,
      memory([0.5, 0.39, 0.3]),
      triggered.state,
    );
    const nextCadence = choose(
      278,
      memory([0.5, 0.39, 0.3]),
      recovered.state,
    );

    expect(recovered).toMatchObject({
      strategy: 'frontier',
      mode: 'core',
      evidenceDay: 270,
      state: {
        coreStrategy: 'frontier',
        lastEvaluatedEvidenceDay: 270,
      },
    });
    expect(nextCadence).toMatchObject({
      strategy: 'frontier',
      mode: 'core',
      state: {
        coreStrategy: 'frontier',
        lastEvaluatedEvidenceDay: 270,
      },
    });
    expect(nextCadence.evidenceDay).toBeUndefined();

    const genuinelyNewLoss = choose(
      361,
      memory([0.5, 0.39, 0.3, 0.23]),
      nextCadence.state,
    );
    expect(genuinelyNewLoss).toMatchObject({
      strategy: 'cheap',
      mode: 'recovery',
      evidenceDay: 360,
      state: {
        recoveryStartedDay: 361,
        recoveryUntilDay: 451,
        lastEvaluatedEvidenceDay: 360,
      },
    });
  });

  it('is deterministic and never mutates the core strategy or recovery mapping', () => {
    const marketMemory = Object.freeze(memory([0.5, 0.39]));
    const policyBefore = { ...RECOVERY_POLICY };

    const first = choose(181, marketMemory);
    const second = choose(181, marketMemory);

    expect(first).toEqual(second);
    expect(first.state.coreStrategy).toBe('frontier');
    expect(RECOVERY_POLICY).toEqual(policyBefore);
    expect(marketMemory).toEqual(memory([0.5, 0.39]));
  });
});
