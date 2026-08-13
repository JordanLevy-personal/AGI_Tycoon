import { describe, expect, it } from 'vitest';
import {
  LEGACY_V06_RULESET_ID,
  V07_RULESET_ID,
} from '../../src/engine/core/rules';
import { runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type {
  DayResult,
  MetricTrace,
  PlayerAction,
} from '../../src/engine/types';
import { runAutoplay } from '../../src/harness/autoplay';
import { createV07AutoplayEvidenceCollector } from '../../src/harness/v07AutoplayEvidence';

function expectDeeplyFrozen(value: unknown): void {
  if (typeof value !== 'object' || value === null) return;
  expect(Object.isFrozen(value)).toBe(true);
  for (const child of Object.values(value as Record<string, unknown>)) {
    expectDeeplyFrozen(child);
  }
}

function withQuarterTrace(
  result: Readonly<DayResult>,
  trace: Readonly<MetricTrace>,
): DayResult {
  return {
    ...structuredClone(result),
    quarterReport: {
      quarter: 1,
      traces: [structuredClone(trace)],
      headlines: [],
      warnings: [],
      benchmarkRank: 1,
      pricePerfRank: 1,
      actorFinance: [],
    },
  };
}

function withPlayerResearchCashTrace(
  result: Readonly<DayResult>,
  trace: Omit<Readonly<MetricTrace>, 'metric'>,
): DayResult {
  const clone = structuredClone(result);
  const player = clone.researchTalentFinance?.find(
    (row) => row.actorId === 'player' && row.research !== undefined,
  );
  if (!player?.research) {
    throw new Error('Test fixture requires player research evidence.');
  }
  player.research.researchDay.cashTrace = structuredClone(trace);
  return clone;
}

describe('v0.7 autoplay release evidence', () => {
  it('collects a compact actor-attributed release record from exact day results', () => {
    const run = runAutoplay({
      seed: 7,
      policyId: 'frontier',
      rulesetId: V07_RULESET_ID,
      difficultyId: 'challenger',
      days: 90,
    });
    const evidence = run.releaseEvidence;

    expect(evidence).toBeDefined();
    expect(evidence).toMatchObject({
      schemaVersion: 1,
      rulesetId: V07_RULESET_ID,
      actions: {
        total: expect.any(Number),
        accepted: expect.any(Number),
        rejected: 0,
        rejections: [],
      },
      research: {
        programsStarted: expect.any(Number),
        cashRequested: expect.any(Number),
        cashAllocated: expect.any(Number),
        cashConsumed: expect.any(Number),
        computeRequested: expect.any(Number),
        computeAssigned: expect.any(Number),
        computeConsumed: expect.any(Number),
        talentRequested: expect.any(Number),
        talentAssigned: expect.any(Number),
      },
      talent: {
        openingHeadcount: 8,
        finalHeadcount: expect.any(Number),
        hiresStarted: expect.any(Number),
        recruitingCash: expect.any(Number),
        salaryCash: expect.any(Number),
      },
      finance: {
        startup: {
          roundsStarted: expect.any(Number),
          finalStage: 'series-a',
          founderOwnership: expect.any(Number),
        },
        incumbent: {
          obligationsSettled: 90,
          operatingCash: expect.any(Number),
          obligationCash: expect.any(Number),
        },
      },
      integrity: {
        rejectedActions: 0,
        traceMismatches: 0,
        nonFiniteValues: 0,
        duplicateLifecycleEvents: 0,
      },
    });
    expect(evidence!.actions.total).toBeGreaterThan(0);
    expect(evidence!.actions.accepted).toBe(evidence!.actions.total);
    expect(evidence!.actions.byActor.player?.total).toBeGreaterThan(0);
    expect(evidence!.research.programsStarted).toBeGreaterThan(0);
    expect(evidence!.research.cashRequested).toBeGreaterThan(0);
    expect(evidence!.research.salaryCash).toBeGreaterThan(0);
    expect(evidence!.talent.salaryCash).toBe(
      evidence!.research.salaryCash,
    );
    expect(evidence!.finance.startup.founderOwnership).toBe(
      run.final.ownershipFraction,
    );
    expect(evidence!.finance.startup.founderOwnership).toBeLessThan(1);
    expect(Object.keys(evidence!.talent.byDomain)).toEqual([
      'alignment',
      'architectures',
      'automation',
      'data',
      'efficiency',
      'systems',
    ]);
    expect(Object.keys(evidence!.finance.lastClosedByActor)).toEqual([
      'cheapmind',
      'enterpriseai',
      'frontiermax',
      'openforge',
      'player',
    ]);
    expect(evidence!.finance.lastClosedByActor.player).toMatchObject({
      actorId: 'player',
      actorKind: 'player',
      quarter: 1,
      closedDay: 90,
    });
    expect(evidence!.finance.incumbent.operatingCash).toBeGreaterThan(0);
    expect(evidence!.finance.incumbent.obligationCash).toBeGreaterThan(0);
    expect(Object.keys(evidence!.actions.byType)).toEqual(
      Object.keys(evidence!.actions.byType).toSorted(),
    );
    expectDeeplyFrozen(evidence);
  });

  it('retains the complete rejected receipt and counts it by actor and type', () => {
    const opening = createInitialState(70_799, {
      rulesetId: V07_RULESET_ID,
      difficultyId: 'challenger',
    });
    const action: PlayerAction = {
      type: 'hireAggregateTalent',
      domain: 'alignment',
      headcount: 0,
    };
    const result = runDay(opening, [action]);
    const collector = createV07AutoplayEvidenceCollector(opening);

    collector.recordDay(result);
    const evidence = collector.finish(result);

    expect(evidence.actions).toMatchObject({
      total: result.actorActions.length,
      accepted: result.actorActions.length - 1,
      rejected: 1,
      byType: { hireAggregateTalent: 1 },
      rejectedByType: { hireAggregateTalent: 1 },
      byActor: {
        player: {
          total: 1,
          accepted: 0,
          rejected: 1,
          byType: { hireAggregateTalent: 1 },
          rejectedByType: { hireAggregateTalent: 1 },
        },
      },
    });
    expect(evidence.actions.rejections).toEqual([
      {
        day: 1,
        actorId: 'player',
        origin: 'player',
        action,
        outcome: 'rejected',
        warnings: result.actorActions[0]!.warnings,
        reason: result.actorActions[0]!.reason,
      },
    ]);
    expect(evidence.integrity.rejectedActions).toBe(1);
    expectDeeplyFrozen(evidence);
  });

  it('accepts the bounded reassociation residual from a real aggregated quarter trace', () => {
    const opening = createInitialState(70_796, {
      rulesetId: V07_RULESET_ID,
      difficultyId: 'challenger',
    });
    const day = withQuarterTrace(runDay(opening, []), {
      metric: 'cash',
      before: 19_171_519.512_728_807,
      contributions: [
        {
          source: 'talent:salary',
          label: 'Aggregate talent salaries',
          amount: -873_000,
        },
        {
          source: 'serving:nova-1',
          label: 'Subscription revenue from Nova-1',
          amount: 345_300.479_999_999_9,
        },
        {
          source: 'serving:model-2',
          label: 'Subscription revenue from Base',
          amount: 2_107_180.247_2,
        },
        {
          source: 'opex',
          label: 'Operating expenses',
          amount: -2_099_999.999_999_997,
        },
        {
          source: 'rent',
          label: 'Hyperscaler rent',
          amount: -1_173_921.681_344_816_5,
        },
        {
          source: 'research:player-research-000001',
          label: 'Architecture Scaling Recipes research budget',
          amount: -150_000,
        },
      ],
      after: 17_327_078.558_584_142,
    });
    const collector = createV07AutoplayEvidenceCollector(opening);

    collector.recordDay(day);
    const evidence = collector.finish(day);

    expect(evidence.integrity.traceMismatches).toBe(0);
    expect(evidence.integrity).not.toHaveProperty('traceMismatchDetails');
  });

  it('keeps the tighter atomic tolerance for a research trace at the same boundary', () => {
    const opening = createInitialState(70_794, {
      rulesetId: V07_RULESET_ID,
      difficultyId: 'challenger',
    });
    const day = withPlayerResearchCashTrace(runDay(opening, []), {
      before: 19_171_519.512_728_807,
      contributions: [
        {
          source: 'research',
          label: 'Research cash',
          amount: -1_844_440.954_144_813_6,
        },
      ],
      after: 17_327_078.558_584_142,
    });
    const collector = createV07AutoplayEvidenceCollector(opening);

    collector.recordDay(day);
    const evidence = collector.finish(day);

    expect(evidence.integrity.traceMismatches).toBe(1);
    expect(evidence.integrity.traceMismatchDetails).toMatchObject([
      {
        day: 1,
        actorId: 'player',
        traceId: 'research:cash',
        residual: 1.490_116_119_384_765_6e-7,
      },
    ]);
    expect(evidence.integrity.traceMismatchDetails?.[0]!.allowed).toBeCloseTo(
      1.362_218_392_325_247e-7,
      18,
    );
  });

  it('retains exact diagnostics for a material trace mismatch', () => {
    const opening = createInitialState(70_795, {
      rulesetId: V07_RULESET_ID,
      difficultyId: 'challenger',
    });
    const day = withQuarterTrace(runDay(opening, []), {
      metric: 'cash',
      before: 10,
      contributions: [
        { source: 'revenue', label: 'Serving revenue', amount: 1 },
      ],
      after: 11.01,
    });
    const collector = createV07AutoplayEvidenceCollector(opening);

    collector.recordDay(day);
    const evidence = collector.finish(day);

    expect(evidence.integrity.traceMismatches).toBe(1);
    expect(evidence.integrity.traceMismatchDetails).toEqual([
      {
        day: 1,
        actorId: 'player',
        traceId: 'quarter:cash',
        metric: 'cash',
        before: 10,
        contributionTotal: 1,
        after: 11.01,
        residual: expect.closeTo(0.01),
        allowed: expect.any(Number),
      },
    ]);
    expect(evidence.integrity.traceMismatchDetails?.[0]!.allowed).toBeLessThan(
      0.01,
    );
    expectDeeplyFrozen(evidence.integrity.traceMismatchDetails);
  });

  it('omits the property and JSON key from an exact v0.6 run', () => {
    const run = runAutoplay({
      seed: 7,
      policyId: 'frontier',
      rulesetId: LEGACY_V06_RULESET_ID,
      days: 1,
    });

    expect(Object.hasOwn(run, 'releaseEvidence')).toBe(false);
    expect(JSON.stringify(run)).not.toContain('releaseEvidence');
  });

  it('rejects duplicate, out-of-order, and unrecorded final days', () => {
    const opening = createInitialState(70_798, {
      rulesetId: V07_RULESET_ID,
    });
    const day1 = runDay(opening, []);
    const day2 = runDay(day1.state, []);

    const duplicate = createV07AutoplayEvidenceCollector(opening);
    duplicate.recordDay(day1);
    expect(() => duplicate.recordDay(day1)).toThrow(/strictly increase/i);

    const skipped = createV07AutoplayEvidenceCollector(opening);
    expect(() => skipped.recordDay(day2)).toThrow(/expected day 1/i);

    const unfinished = createV07AutoplayEvidenceCollector(opening);
    unfinished.recordDay(day1);
    expect(() => unfinished.finish(day2)).toThrow(/last recorded day/i);
  });

  it('detects a funding lifecycle transition replayed on a later day', () => {
    const opening = createInitialState(70_797, {
      rulesetId: V07_RULESET_ID,
    });
    const day1 = runDay(opening, [
      { type: 'startFundingRound', stage: 'series-a' },
    ]);
    const day2 = runDay(day1.state, []);
    const published = day2.researchTalentFinance?.find(
      (row) => row.actorId === 'player' && row.funding?.events.length,
    );
    expect(published?.funding?.events[0]?.kind).toBe('offer-published');

    const day3 = runDay(day2.state, []);
    const replayed = structuredClone(day3);
    replayed.researchTalentFinance = published
      ? [
          {
            ...structuredClone(published),
            day: day3.dayStats.day,
            funding: {
              ...structuredClone(published.funding!),
              events: [structuredClone(published.funding!.events[0]!)],
            },
          },
        ]
      : [];

    const collector = createV07AutoplayEvidenceCollector(opening);
    collector.recordDay(day1);
    collector.recordDay(day2);
    collector.recordDay(replayed);

    expect(collector.finish(replayed).integrity.duplicateLifecycleEvents).toBe(
      1,
    );
  });
});
