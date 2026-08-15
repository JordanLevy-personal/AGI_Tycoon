import { describe, expect, it } from 'vitest';
import {
  LEGACY_V05_RULESET_ID,
  LEGACY_V06_RULESET_ID,
  resolveRuleset,
} from '../../src/engine/core/rules';
import {
  createCorpusQualityModel,
} from '../../src/engine/data/CorpusQualityModel';
import {
  createSyntheticDataModel,
} from '../../src/engine/data/SyntheticDataModel';
import type {
  CorpusQualityOutcome,
  DataEconomyRules,
  DataRetention,
  SyntheticDataOutcome,
  SyntheticDataProgram,
  SyntheticDataRules,
} from '../../src/engine/data/contracts';
import { runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type {
  ActorDataEconomyState,
  Contribution,
  DayResult,
  GameState,
  Segment,
} from '../../src/engine/types';

interface DataRetentionLaw {
  readonly eligibleFraction: number;
  readonly consentRate: number;
  readonly consentQuality: number;
  readonly sourceQuality: number;
  readonly trustDelta: number;
  readonly relationshipHarmSeverity: number;
}

/** Minimum numeric rules needed by the live data-economy composition. */
interface DataEconomyIntegrationRules {
  readonly enabled: boolean;
  readonly userData: {
    /** The engine serves millions of tokens; corpus slices store billions. */
    readonly engineTokenUnitsPerCorpusBillion: number;
    readonly segmentSensitivity: Readonly<
      Record<
        Segment,
        {
          readonly trustMultiplier: number;
          readonly relationshipMultiplier: number;
        }
      >
    >;
    readonly retention: Readonly<Record<DataRetention, DataRetentionLaw>>;
  };
  readonly corpusQuality: DataEconomyRules;
  readonly synthetic: SyntheticDataRules & {
    readonly sliceFreshness: number;
    readonly sliceConsentQuality: number;
  };
}

interface DataPolicyOutcomeRecord {
  readonly day: number;
  readonly actorId: string;
  readonly actorKind: 'player' | 'rival';
  readonly cohortId: string;
  readonly segmentId: Segment;
  readonly modelId: string;
  readonly subscriptionPlanId: string;
  readonly policyId: string;
  readonly retention: DataRetention;
  readonly servedTokens: number;
  readonly eligibleTokens: number;
  readonly retainedTokens: number;
  readonly corpusTokensB: number;
  readonly consentRate: number;
  readonly consentQuality: number;
  readonly requestedTrustDelta: number;
  readonly appliedTrustDelta: number;
  readonly requestedSatisfactionDelta: number;
  readonly appliedSatisfactionDelta: number;
}

interface CorpusSliceStateRecord {
  readonly day: number;
  readonly actorId: string;
  readonly actorKind: 'player' | 'rival';
  readonly sourceId: string;
  readonly selected: boolean;
  readonly provenance: 'licensed' | 'public' | 'user' | 'synthetic';
  readonly domain: 'general' | 'code' | 'interaction' | 'reasoning';
  readonly tokensB: number;
  readonly tokensAddedB: number;
  readonly quality: number;
  readonly freshness: number;
  readonly consentQuality: number;
  readonly totalTokensB: number;
  readonly usableTokensB: number;
  readonly usableQuality: number;
  readonly collapseRisk: number;
  readonly reasons: CorpusQualityOutcome['reasons'];
}

interface SyntheticSettlementRecord extends SyntheticDataOutcome {
  readonly day: number;
  readonly actorKind: 'player' | 'rival';
  /** Raw settlement inputs stay transient so telemetry can audit the adapter. */
  readonly deliveredCompute: number;
  readonly availableCash: number;
  readonly generatorQuality: number;
  readonly curationProgramId?: string;
  readonly curationStrength: number;
  readonly sourceId: string;
  readonly cashContribution: Contribution;
}

/** Transient day evidence. Durable state stores assets and latest quality only. */
interface DataEconomyDay {
  readonly day: number;
  readonly dataPolicyOutcomes: readonly DataPolicyOutcomeRecord[];
  readonly corpusSliceStates: readonly CorpusSliceStateRecord[];
  readonly syntheticSettlements: readonly SyntheticSettlementRecord[];
}

function dataRules(): DataEconomyIntegrationRules {
  return resolveRuleset('v0.6.0').dataEconomy as unknown as DataEconomyIntegrationRules;
}

function dataDay(result: DayResult): DataEconomyDay {
  const day = (result as DayResult & { dataEconomy?: DataEconomyDay })
    .dataEconomy;
  expect(
    day,
    'v0.6 runDay must return transient data-policy, corpus, and synthetic outcomes',
  ).toBeDefined();
  if (!day) throw new Error('Missing v0.6 data-economy day outcome.');
  return day;
}

function actorData(state: GameState, actorId: string): ActorDataEconomyState {
  const actor = state.dataEconomy.actors.find(
    (candidate) => candidate.actorId === actorId,
  );
  if (!actor) throw new Error(`Missing data-economy actor ${actorId}.`);
  return actor;
}

function configureRetention(
  state: GameState,
  actorId: string,
  retention: DataRetention,
): void {
  const actor = actorData(state, actorId);
  const policyId = `${actorId}-${retention}`;
  actor.corpus = {
    ...actor.corpus,
    policy: { id: policyId, retention },
  };
  actor.subscriptionPlans = actor.subscriptionPlans.map((plan) => ({
    ...plan,
    dataPolicyId: policyId,
  }));
}

function playerPolicyRows(result: DayResult): readonly DataPolicyOutcomeRecord[] {
  return dataDay(result).dataPolicyOutcomes.filter(
    (row) => row.actorId === 'player',
  );
}

function sum(
  values: readonly number[],
): number {
  return values.reduce((total, value) => total + value, 0);
}

function userCorpusTokens(state: GameState, actorId = 'player'): number {
  return sum(
    actorData(state, actorId).corpus.slices
      .filter((slice) => slice.provenance === 'user')
      .map((slice) => slice.tokensB),
  );
}

function policyLoyaltyDelta(result: DayResult, actorId = 'player'): number {
  const day = result.userEconomy as unknown as {
    cohorts: Array<{
      actorId: string;
      loyaltyContributions: Array<{
        sourceKind: string;
        appliedDelta: { loyalty: number };
      }>;
    }>;
  } | undefined;
  if (!day) throw new Error('Missing user-economy day outcome.');
  return sum(
    day.cohorts
      .filter((cohort) => cohort.actorId === actorId)
      .flatMap((cohort) => cohort.loyaltyContributions)
      .filter((contribution) => contribution.sourceKind === 'data-policy')
      .map((contribution) => contribution.appliedDelta.loyalty),
  );
}

function policyLoyaltySignals(result: DayResult, actorId = 'player'): number[] {
  const day = result.userEconomy as unknown as {
    cohorts: Array<{
      actorId: string;
      loyaltyContributions: Array<{
        sourceKind: string;
        signal: number;
      }>;
    }>;
  } | undefined;
  if (!day) throw new Error('Missing user-economy day outcome.');
  return day.cohorts
    .filter((cohort) => cohort.actorId === actorId)
    .flatMap((cohort) => cohort.loyaltyContributions)
    .filter((contribution) => contribution.sourceKind === 'data-policy')
    .map((contribution) => contribution.signal);
}

function policyScenario(retention: DataRetention): DayResult {
  const state = createInitialState(60_630, {
    rulesetId: LEGACY_V06_RULESET_ID,
  });
  configureRetention(state, 'player', retention);
  return runDay(state, []);
}

function program(
  actorId: string,
  generatorModelId: string,
  overrides: Partial<SyntheticDataProgram> = {},
): SyntheticDataProgram {
  return {
    id: `${actorId}-synthetic-integration`,
    generatorModelId,
    computePerDay: 12,
    cashPerDay: 12_000,
    curationProgramId: 'human-review',
    ...overrides,
  };
}

function setProgram(
  state: GameState,
  actorId: string,
  value: SyntheticDataProgram,
  curationStrength = 0.8,
): void {
  const actor = actorData(state, actorId);
  actor.syntheticPrograms = [{ ...value }];
  actor.corpusSelection = {
    ...actor.corpusSelection,
    curationStrength,
  };
}

function syntheticCore(
  settlement: SyntheticSettlementRecord,
): SyntheticDataOutcome {
  return {
    actorId: settlement.actorId,
    programId: settlement.programId,
    generatorModelId: settlement.generatorModelId,
    requestedCompute: settlement.requestedCompute,
    computeConsumed: settlement.computeConsumed,
    cashRequested: settlement.cashRequested,
    cashConsumed: settlement.cashConsumed,
    baseOutputTokensB: settlement.baseOutputTokensB,
    outputTokensB: settlement.outputTokensB,
    outputQuality: settlement.outputQuality,
    reasons: settlement.reasons,
  };
}

describe('v0.6 live consent-bound corpus integration', () => {
  it('uses served usage only and makes the retention tradeoff measurable', () => {
    const zero = policyScenario('zero-retention');
    const optIn = policyScenario('opt-in-retention');
    const standard = policyScenario('standard-retention');
    const zeroRows = playerPolicyRows(zero);
    const optInRows = playerPolicyRows(optIn);
    const standardRows = playerPolicyRows(standard);

    expect(zeroRows.length).toBeGreaterThan(0);
    expect(optInRows).toHaveLength(zeroRows.length);
    expect(standardRows).toHaveLength(zeroRows.length);

    for (const row of [...zeroRows, ...optInRows, ...standardRows]) {
      expect(row.eligibleTokens).toBeLessThanOrEqual(row.servedTokens + 1e-9);
      expect(row.retainedTokens).toBeLessThanOrEqual(row.eligibleTokens + 1e-9);
      expect(row.corpusTokensB).toBeCloseTo(
        row.retainedTokens / dataRules().userData.engineTokenUnitsPerCorpusBillion,
        12,
      );
    }

    const zeroRetained = sum(zeroRows.map((row) => row.retainedTokens));
    const optInRetained = sum(optInRows.map((row) => row.retainedTokens));
    const standardRetained = sum(standardRows.map((row) => row.retainedTokens));
    expect(zeroRetained).toBe(0);
    expect(userCorpusTokens(zero.state)).toBe(0);
    expect(optInRetained).toBeGreaterThan(0);
    expect(standardRetained).toBeGreaterThan(optInRetained);
    expect(userCorpusTokens(optIn.state)).toBeCloseTo(
      sum(optInRows.map((row) => row.corpusTokensB)),
      12,
    );
    expect(userCorpusTokens(standard.state)).toBeCloseTo(
      sum(standardRows.map((row) => row.corpusTokensB)),
      12,
    );

    for (const [result, retention] of [
      [zero, 'zero-retention'],
      [optIn, 'opt-in-retention'],
      [standard, 'standard-retention'],
    ] as const) {
      const law = dataRules().userData.retention[retention];
      const rows = playerPolicyRows(result);
      expect(
        policyLoyaltySignals(result).every((signal) =>
          rows.some(
            (row) =>
              signal ===
              Math.min(
                1,
                law.relationshipHarmSeverity *
                  dataRules().userData.segmentSensitivity[row.segmentId]
                    .relationshipMultiplier,
              ),
          ),
        ),
      ).toBe(true);
      for (const slice of actorData(result.state, 'player').corpus.slices.filter(
        (candidate) => candidate.provenance === 'user',
      )) {
        expect(slice.quality).toBe(law.sourceQuality);
        expect(slice.consentQuality).toBe(law.consentQuality);
      }
    }

    const zeroTrust = sum(zeroRows.map((row) => row.requestedTrustDelta));
    const standardTrust = sum(
      standardRows.map((row) => row.requestedTrustDelta),
    );
    expect(standardTrust).toBeLessThan(zeroTrust);
    expect(standard.state.company.trust).toBeLessThan(zero.state.company.trust);
    expect(policyLoyaltyDelta(standard)).toBeLessThan(policyLoyaltyDelta(zero));
    expect(
      sum(standardRows.map((row) => row.requestedSatisfactionDelta)),
    ).toBeLessThan(
      sum(zeroRows.map((row) => row.requestedSatisfactionDelta)),
    );
  });

  it('never turns requested but unserved tokens into user data', () => {
    const state = createInitialState(60_631, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    configureRetention(state, 'player', 'standard-retention');
    state.company.gpus = 0;
    state.company.rentedGpus = 0;
    state.company.rentals = {};
    state.company.autoRent = undefined;
    state.company.autoRentedGpus = 0;
    state.trainingRuns = [];

    const result = runDay(state, []);
    const rows = playerPolicyRows(result);

    expect(result.dayStats.demandTokens).toBeGreaterThan(0);
    expect(result.dayStats.servedTokens).toBe(0);
    expect(sum(rows.map((row) => row.servedTokens))).toBe(0);
    expect(sum(rows.map((row) => row.retainedTokens))).toBe(0);
    expect(sum(rows.map((row) => row.corpusTokensB))).toBe(0);
    expect(userCorpusTokens(result.state)).toBe(0);
  });

  it('merges cohort usage into bounded durable policy buckets', () => {
    let state = createInitialState(60_636, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    configureRetention(state, 'player', 'standard-retention');

    for (let elapsed = 0; elapsed < 120; elapsed += 1) {
      state = runDay(state, []).state;
    }

    const userSlices = actorData(state, 'player').corpus.slices.filter(
      (slice) => slice.provenance === 'user',
    );
    expect(userSlices).toHaveLength(1);
    expect(userSlices[0]).toMatchObject({
      sourceId: 'user:standard-retention',
      provenance: 'user',
      domain: 'interaction',
    });
    expect(userSlices[0]!.tokensB).toBeGreaterThan(0);
  });
});

describe('v0.6 live synthetic-data and corpus-quality integration', () => {
  it('settles real idle compute and cash through the shared pure law and attribution', () => {
    const source = createInitialState(60_632, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    configureRetention(source, 'player', 'zero-retention');
    const actor = actorData(source, 'player');
    actor.corpus = {
      ...actor.corpus,
      slices: [
        {
          sourceId: 'licensed-sentinel',
          provenance: 'licensed',
          domain: 'code',
          tokensB: 12,
          quality: 0.9,
          freshness: 0.8,
          consentQuality: 1,
        },
      ],
    };
    actor.corpusSelection = {
      selectedSourceIds: ['licensed-sentinel'],
      curationStrength: 0.8,
    };
    const playerProgram = program('player', source.models[0].id);
    setProgram(source, 'player', playerProgram);
    const before = structuredClone(source);
    const withoutProgram = structuredClone(source);
    actorData(withoutProgram, 'player').syntheticPrograms = [];

    const baseline = runDay(withoutProgram, []);
    const result = runDay(source, []);
    const settlement = dataDay(result).syntheticSettlements.find(
      (row) => row.actorId === 'player' && row.programId === playerProgram.id,
    );
    expect(settlement).toBeDefined();
    if (!settlement) throw new Error('Missing player synthetic settlement.');

    const idleCompute = Math.max(
      0,
      baseline.dayStats.freeGpus - baseline.dayStats.gpusServing,
    );
    expect(settlement.deliveredCompute).toBeCloseTo(
      Math.min(playerProgram.computePerDay, idleCompute),
      12,
    );
    expect(settlement.computeConsumed).toBeLessThanOrEqual(
      settlement.deliveredCompute + 1e-9,
    );
    expect(settlement.cashConsumed).toBeLessThanOrEqual(
      settlement.availableCash + 1e-9,
    );

    const expected = createSyntheticDataModel().settle({
      actorId: 'player',
      program: playerProgram,
      generator: {
        modelId: playerProgram.generatorModelId,
        available: true,
        quality: settlement.generatorQuality,
      },
      deliveredCompute: settlement.deliveredCompute,
      availableCash: settlement.availableCash,
      curationStrength: settlement.curationStrength,
      rules: dataRules().synthetic,
    });
    expect(syntheticCore(settlement)).toEqual(expected);
    expect(settlement.outputTokensB).toBeGreaterThan(0);
    expect(
      baseline.state.company.cash - result.state.company.cash,
    ).toBeCloseTo(settlement.cashConsumed, 8);
    expect(
      result.dayStats.costToday - baseline.dayStats.costToday,
    ).toBeCloseTo(settlement.cashConsumed, 8);

    expect(settlement.cashContribution).toMatchObject({
      source: `syntheticData:${playerProgram.id}`,
      amount: -settlement.cashConsumed,
    });
    expect(
      result.state.accrual.contributions.cash?.find(
        (entry) => entry.source === `syntheticData:${playerProgram.id}`,
      ),
    ).toMatchObject({ amount: -settlement.cashConsumed });

    const afterActor = actorData(result.state, 'player');
    expect(afterActor.corpus.slices).toHaveLength(
      before.dataEconomy.actors.find((entry) => entry.actorId === 'player')!
        .corpus.slices.length + 1,
    );
    expect(afterActor.corpus.slices[0]).toEqual(
      actorData(before, 'player').corpus.slices[0],
    );
    expect(afterActor.corpus.slices[0]).not.toBe(
      actorData(before, 'player').corpus.slices[0],
    );
    expect(
      afterActor.corpus.slices.find(
        (slice) => slice.sourceId === settlement.sourceId,
      ),
    ).toMatchObject({
      provenance: 'synthetic',
      domain: 'reasoning',
      tokensB: settlement.outputTokensB,
      quality: settlement.outputQuality,
      freshness: dataRules().synthetic.sliceFreshness,
      consentQuality: dataRules().synthetic.sliceConsentQuality,
    });
    expect(source).toEqual(before);

    const firstSyntheticSlice = afterActor.corpus.slices.find(
      (slice) => slice.sourceId === settlement.sourceId,
    );
    expect(firstSyntheticSlice).toBeDefined();
    const secondResult = runDay(result.state, []);
    const secondSettlement = dataDay(secondResult).syntheticSettlements.find(
      (row) => row.actorId === 'player' && row.programId === playerProgram.id,
    );
    expect(secondSettlement).toBeDefined();
    if (!secondSettlement) {
      throw new Error('Missing second player synthetic settlement.');
    }
    expect(secondSettlement.sourceId).toBe(settlement.sourceId);
    const secondActor = actorData(secondResult.state, 'player');
    const durableProgramSlices = secondActor.corpus.slices.filter(
      (slice) => slice.sourceId === settlement.sourceId,
    );
    expect(durableProgramSlices).toHaveLength(1);
    expect(durableProgramSlices[0]!.tokensB).toBeCloseTo(
      (firstSyntheticSlice?.tokensB ?? 0) + secondSettlement.outputTokensB,
      12,
    );
    expect(secondActor.corpus.slices).toHaveLength(afterActor.corpus.slices.length);
  });

  it('records selected and unselected corpus inventory while storing only the selected aggregate', () => {
    const state = createInitialState(60_633, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    configureRetention(state, 'player', 'zero-retention');
    const actor = actorData(state, 'player');
    actor.corpus = {
      ...actor.corpus,
      slices: [
        {
          sourceId: 'stale-public',
          provenance: 'public',
          domain: 'general',
          tokensB: 10,
          quality: 1,
          freshness: 0.05,
          consentQuality: 0.8,
        },
        {
          sourceId: 'recursive-synthetic',
          provenance: 'synthetic',
          domain: 'reasoning',
          tokensB: 190,
          quality: 1.25,
          freshness: 0.7,
          consentQuality: 1,
        },
        {
          sourceId: 'unselected-licensed',
          provenance: 'licensed',
          domain: 'code',
          tokensB: 25,
          quality: 1.4,
          freshness: 0.95,
          consentQuality: 0.99,
        },
      ],
    };
    actor.corpusSelection = {
      selectedSourceIds: ['recursive-synthetic', 'stale-public'],
      curationStrength: 0.05,
    };

    const result = runDay(state, []);
    const day = dataDay(result);
    const after = actorData(result.state, 'player');
    const expected = createCorpusQualityModel().evaluate({
      corpus: after.corpus,
      selectedSourceIds: after.corpusSelection.selectedSourceIds,
      curationStrength: after.corpusSelection.curationStrength,
      rules: dataRules().corpusQuality,
    });

    expect(after.latestCorpusQuality).toEqual(expected);
    expect(after.latestCorpusQuality?.collapseRisk).toBeGreaterThan(0);
    const corpusRows = day.corpusSliceStates.filter(
      (row) => row.actorId === 'player',
    );
    expect(corpusRows.map((row) => row.sourceId).sort()).toEqual([
      'recursive-synthetic',
      'stale-public',
      'unselected-licensed',
    ]);
    expect(
      Object.fromEntries(corpusRows.map((row) => [row.sourceId, row.selected])),
    ).toEqual({
      'recursive-synthetic': true,
      'stale-public': true,
      'unselected-licensed': false,
    });
    for (const row of corpusRows) {
      expect(row.totalTokensB).toBe(expected.totalTokensB);
      expect(row.usableTokensB).toBe(expected.usableTokensB);
      expect(row.usableQuality).toBe(expected.usableQuality);
      expect(row.collapseRisk).toBe(expected.collapseRisk);
      expect(row.reasons).toEqual(expected.reasons);
    }

    const durable = result.state.dataEconomy as unknown as Record<string, unknown>;
    const durableActor = after as unknown as Record<string, unknown>;
    expect(Object.hasOwn(durable, 'days')).toBe(false);
    expect(Object.hasOwn(durable, 'history')).toBe(false);
    expect(Object.hasOwn(durableActor, 'dataPolicyOutcomes')).toBe(false);
    expect(Object.hasOwn(durableActor, 'corpusSliceStates')).toBe(false);
    expect(Object.hasOwn(durableActor, 'syntheticSettlements')).toBe(false);
  });

  it('keeps durable synthetic corpus buckets bounded across daily settlements', () => {
    let state = createInitialState(60_635, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    state.company.cash = 100_000_000;
    configureRetention(state, 'player', 'zero-retention');
    const value = program('player', state.models[0].id, {
      computePerDay: 1,
      cashPerDay: 2_000,
    });
    setProgram(state, 'player', value, 0.75);
    let settledDays = 0;

    for (let elapsed = 0; elapsed < 60; elapsed += 1) {
      const result = runDay(state, []);
      settledDays += dataDay(result).syntheticSettlements.filter(
        (row) => row.actorId === 'player' && row.programId === value.id,
      ).length;
      state = result.state;
    }

    const synthetic = actorData(state, 'player').corpus.slices.filter(
      (slice) => slice.provenance === 'synthetic',
    );
    expect(settledDays).toBe(60);
    expect(synthetic).toHaveLength(1);
    expect(synthetic[0]!.sourceId).toBe(`synthetic:${value.id}`);
  });

  it('attributes same-named daily corpus additions to the owning actor only', () => {
    const state = createInitialState(60_638, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    configureRetention(state, 'player', 'opt-in-retention');
    configureRetention(state, state.rivals[0]!.id, 'opt-in-retention');
    const before = new Map(
      state.dataEconomy.actors.map((actor) => [
        actor.actorId,
        sum(
          actor.corpus.slices
            .filter((slice) => slice.sourceId === 'user:opt-in-retention')
            .map((slice) => slice.tokensB),
        ),
      ]),
    );

    const result = runDay(state, []);
    const day = dataDay(result);
    for (const actor of result.state.dataEconomy.actors) {
      const policyAdded = sum(
        day.dataPolicyOutcomes
          .filter(
            (row) =>
              row.actorId === actor.actorId &&
              row.retention === 'opt-in-retention',
          )
          .map((row) => row.corpusTokensB),
      );
      if (policyAdded === 0) continue;
      const stateRow = day.corpusSliceStates.find(
        (row) =>
          row.actorId === actor.actorId &&
          row.sourceId === 'user:opt-in-retention',
      );
      const durable = sum(
        actor.corpus.slices
          .filter((slice) => slice.sourceId === 'user:opt-in-retention')
          .map((slice) => slice.tokensB),
      );
      expect(stateRow?.tokensAddedB, actor.actorId).toBeCloseTo(
        policyAdded,
        12,
      );
      expect(
        durable - (before.get(actor.actorId) ?? 0),
        actor.actorId,
      ).toBeCloseTo(policyAdded, 12);
    }
  });

  it('gives equivalent player and rival programs the same resource law', () => {
    const source = createInitialState(60_634, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    const rival = source.rivals[0];
    const playerModel = source.models[0];
    const rivalModel = rival.models[0];
    configureRetention(source, 'player', 'standard-retention');
    configureRetention(source, rival.id, 'standard-retention');
    rival.decision.nextDecisionDay = 10_000;
    rival.company.gpus = source.company.gpus;
    rival.company.rentedGpus = source.company.rentedGpus;
    rival.company.cash = source.company.cash;
    rivalModel.stats = { ...playerModel.stats };
    rivalModel.baseCapability = playerModel.baseCapability;
    rivalModel.dataQuality = playerModel.dataQuality;
    rivalModel.algoEfficiency = playerModel.algoEfficiency;

    const playerProgram = program('player', playerModel.id, {
      computePerDay: 1,
      cashPerDay: 2_000,
    });
    const rivalProgram = program(rival.id, rivalModel.id, {
      computePerDay: 1,
      cashPerDay: 2_000,
    });
    setProgram(source, 'player', playerProgram, 0.75);
    setProgram(source, rival.id, rivalProgram, 0.75);
    const baselineState = structuredClone(source);
    actorData(baselineState, 'player').syntheticPrograms = [];
    actorData(baselineState, rival.id).syntheticPrograms = [];

    const baseline = runDay(baselineState, []);
    const result = runDay(source, []);
    const day = dataDay(result);
    const settlements = day.syntheticSettlements;
    const playerSettlement = settlements.find(
      (row) => row.actorId === 'player',
    );
    const rivalSettlement = settlements.find(
      (row) => row.actorId === rival.id,
    );
    expect(playerSettlement).toBeDefined();
    expect(rivalSettlement).toBeDefined();
    if (!playerSettlement || !rivalSettlement) {
      throw new Error('Missing player/rival synthetic parity settlements.');
    }

    const comparable = (row: SyntheticSettlementRecord) => ({
      requestedCompute: row.requestedCompute,
      computeConsumed: row.computeConsumed,
      cashRequested: row.cashRequested,
      cashConsumed: row.cashConsumed,
      baseOutputTokensB: row.baseOutputTokensB,
      outputTokensB: row.outputTokensB,
      outputQuality: row.outputQuality,
      generatorQuality: row.generatorQuality,
      curationStrength: row.curationStrength,
      reasons: row.reasons,
    });
    expect(comparable(rivalSettlement)).toEqual(comparable(playerSettlement));

    const policyLaw = dataRules().userData.retention['standard-retention'];
    const parityPolicyRows = day.dataPolicyOutcomes.filter(
      (row) => row.actorId === 'player' || row.actorId === rival.id,
    );
    expect(
      new Set(parityPolicyRows.map((row) => row.actorId)),
    ).toEqual(new Set(['player', rival.id]));
    for (const row of parityPolicyRows) {
      expect(row.retention).toBe('standard-retention');
      expect(row.eligibleTokens).toBeCloseTo(
        row.servedTokens * policyLaw.eligibleFraction,
        12,
      );
      expect(row.retainedTokens).toBeCloseTo(
        row.eligibleTokens * policyLaw.consentRate,
        12,
      );
      expect(row.consentRate).toBe(policyLaw.consentRate);
      expect(row.consentQuality).toBe(policyLaw.consentQuality);
    }

    const baselineRival = baseline.state.rivals.find(
      (candidate) => candidate.id === rival.id,
    )!;
    const resultRival = result.state.rivals.find(
      (candidate) => candidate.id === rival.id,
    )!;
    expect(
      baseline.state.company.cash - result.state.company.cash,
    ).toBeCloseTo(playerSettlement.cashConsumed, 8);
    expect(
      baselineRival.company.cash - resultRival.company.cash,
    ).toBeCloseTo(rivalSettlement.cashConsumed, 8);
    expect(playerSettlement.cashContribution).toMatchObject({
      source: `syntheticData:${playerProgram.id}`,
      amount: -playerSettlement.cashConsumed,
    });
    expect(rivalSettlement.cashContribution).toMatchObject({
      source: `syntheticData:${rivalProgram.id}`,
      amount: -rivalSettlement.cashConsumed,
    });
  });
});

describe('v0.5 data-economy compatibility', () => {
  it('keeps legacy rules inert and emits no invented data day', () => {
    const state = createInitialState(50_640, {
      rulesetId: LEGACY_V05_RULESET_ID,
    });
    const before = structuredClone(state.dataEconomy);
    const result = runDay(state, []);

    expect(
      (result as DayResult & { dataEconomy?: DataEconomyDay }).dataEconomy,
    ).toBeUndefined();
    expect(result.state.dataEconomy).toEqual(before);
    expect(result.state.dataEconomy.actors).toEqual([]);
  });
});
