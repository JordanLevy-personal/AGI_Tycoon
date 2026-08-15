import type { DataEconomyFeatureRules } from '../core/rules.js';
import type {
  ActorDataEconomyState,
  Contribution,
  DataEconomyState,
  Segment,
} from '../types.js';
import type { CohortServingRow } from '../users/SubscriptionServingAdapter.js';
import type { SubscriptionPlan } from '../users/SubscriptionPlanValidator.js';
import { createCorpusQualityModel } from './CorpusQualityModel.js';
import {
  cloneActorDataEconomyState,
  cloneCorpusQualityState,
} from './DataEconomyStateClone.js';
import { createSyntheticDataModel } from './SyntheticDataModel.js';
import type {
  CorpusSlice,
  CorpusQualityOutcome,
  DataRetention,
  SyntheticDataOutcome,
} from './contracts.js';
import type { ResearchEffectReader } from '../research/contracts.js';

interface DataPolicyRecordBase {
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
}

/** Internal settlement before bounded state mutations are known. */
export interface DataPolicySettlementRecord extends DataPolicyRecordBase {
  readonly requestedTrustDelta: number;
  readonly relationshipHarmSeverity: number;
}

/** Final audit record. Requested and applied effects are never conflated. */
export interface DataPolicyOutcomeRecord extends DataPolicyRecordBase {
  readonly requestedTrustDelta: number;
  readonly appliedTrustDelta: number;
  readonly requestedSatisfactionDelta: number;
  readonly appliedSatisfactionDelta: number;
}

export interface CorpusSliceStateRecord {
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

export interface SyntheticSettlementRecord extends SyntheticDataOutcome {
  readonly day: number;
  readonly actorKind: 'player' | 'rival';
  readonly deliveredCompute: number;
  readonly availableCash: number;
  readonly generatorQuality: number;
  readonly curationProgramId?: string;
  readonly curationStrength: number;
  readonly sourceId: string;
  readonly cashContribution: Contribution;
}

/** Transient audit evidence. Durable state keeps only assets and latest quality. */
export interface DataEconomyDay {
  readonly day: number;
  readonly dataPolicyOutcomes: readonly DataPolicyOutcomeRecord[];
  readonly corpusSliceStates: readonly CorpusSliceStateRecord[];
  readonly syntheticSettlements: readonly SyntheticSettlementRecord[];
}

/** Internal data settlement used until trust and relationship bounds apply. */
export interface DataEconomySettlementDay {
  readonly day: number;
  readonly dataPolicyOutcomes: readonly DataPolicySettlementRecord[];
  readonly corpusSliceStates: readonly CorpusSliceStateRecord[];
  readonly syntheticSettlements: readonly SyntheticSettlementRecord[];
}

export interface DataPolicyRelationshipConsequence {
  readonly cohortId: string;
  readonly requestedSatisfactionDelta: number;
  readonly appliedSatisfactionDelta: number;
}

export interface DataEconomyActorResources {
  readonly actorId: string;
  readonly actorKind: 'player' | 'rival';
  readonly idleCompute: number;
  readonly availableCash: number;
  readonly generators: readonly {
    readonly modelId: string;
    readonly available: boolean;
    readonly quality: number;
  }[];
  readonly researchEffects?: ResearchEffectReader;
}

export interface SettleDataEconomyInput {
  readonly day: number;
  readonly dataEconomy: DataEconomyState;
  readonly serving: readonly CohortServingRow[];
  readonly resources: readonly DataEconomyActorResources[];
  readonly rules: DataEconomyFeatureRules;
}

export interface SettledDataEconomy {
  readonly dataEconomy: DataEconomyState;
  readonly day: DataEconomySettlementDay;
  readonly trustDeltaByActor: Readonly<Record<string, number>>;
  readonly cashCostByActor: Readonly<Record<string, number>>;
  readonly policyHarmByCohortId: Readonly<Record<string, number>>;
}

function finiteNonnegative(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function clamp(value: number, minimum: number, maximum: number): number {
  if (!Number.isFinite(value)) return minimum;
  return Math.min(maximum, Math.max(minimum, value));
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value as Record<string, unknown>)) {
      deepFreeze(child);
    }
    Object.freeze(value);
  }
  return value;
}

function actorKind(actorId: string): 'player' | 'rival' {
  return actorId === 'player' ? 'player' : 'rival';
}

function retentionFromPolicyId(policyId: string): DataRetention | undefined {
  if (policyId.endsWith('zero-retention')) return 'zero-retention';
  if (policyId.endsWith('opt-in-retention')) return 'opt-in-retention';
  if (policyId.endsWith('standard-retention')) return 'standard-retention';
  return undefined;
}

function retentionForPlan(
  actor: ActorDataEconomyState,
  plan: SubscriptionPlan,
): DataRetention {
  if (plan.dataPolicyId === actor.corpus.policy.id) {
    return actor.corpus.policy.retention;
  }
  return retentionFromPolicyId(plan.dataPolicyId) ?? actor.corpus.policy.retention;
}

function appendSelectedWhenEmpty(
  actor: ActorDataEconomyState,
  sourceIds: readonly string[],
): void {
  if (actor.corpusSelection.selectedSourceIds.length > 0) return;
  actor.corpusSelection = {
    ...actor.corpusSelection,
    selectedSourceIds: [...new Set(sourceIds)].sort(compareText),
  };
}

function mergeCorpusSlice(
  actor: ActorDataEconomyState,
  incoming: CorpusSlice,
): void {
  const existing = actor.corpus.slices.find(
    (slice) => slice.sourceId === incoming.sourceId,
  );
  if (!existing) {
    actor.corpus = {
      ...actor.corpus,
      slices: [
        ...actor.corpus.slices.map((slice) => ({ ...slice })),
        { ...incoming },
      ],
    };
    return;
  }
  const existingTokens = finiteNonnegative(existing.tokensB);
  const addedTokens = finiteNonnegative(incoming.tokensB);
  const totalTokens = existingTokens + addedTokens;
  const weighted = (before: number, added: number): number =>
    before === added
      ? before
      : totalTokens > 0
      ? (before * existingTokens + added * addedTokens) / totalTokens
      : 0;
  actor.corpus = {
    ...actor.corpus,
    slices: actor.corpus.slices.map((slice) =>
      slice.sourceId === incoming.sourceId
        ? {
            ...slice,
            tokensB: totalTokens,
            quality: weighted(slice.quality, incoming.quality),
            freshness: weighted(slice.freshness, incoming.freshness),
            consentQuality: weighted(
              slice.consentQuality,
              incoming.consentQuality,
            ),
          }
        : { ...slice },
    ),
  };
}

function settleDataPolicies(
  input: SettleDataEconomyInput,
  actors: ActorDataEconomyState[],
  tokensAddedBySource: Map<string, number>,
): {
  readonly outcomes: DataPolicySettlementRecord[];
  readonly trustDeltaByActor: Record<string, number>;
  readonly policyHarmByCohortId: Record<string, number>;
} {
  const outcomes: DataPolicySettlementRecord[] = [];
  const trustDeltaByActor: Record<string, number> = {};
  const policyHarmByCohortId: Record<string, number> = {};
  const actorById = new Map(actors.map((actor) => [actor.actorId, actor]));
  const rowsByActor = new Map<string, CohortServingRow[]>();
  for (const row of input.serving) {
    const rows = rowsByActor.get(row.actorId) ?? [];
    rows.push(row);
    rowsByActor.set(row.actorId, rows);
  }

  for (const [actorId, servingRows] of [...rowsByActor].sort(([left], [right]) =>
    compareText(left, right),
  )) {
    const actor = actorById.get(actorId);
    if (!actor) continue;
    const planById = new Map(actor.subscriptionPlans.map((plan) => [plan.id, plan]));
    const canonicalRows = [...servingRows]
      .sort((left, right) => compareText(left.cohortId, right.cohortId))
      .flatMap((row) => {
        const plan = planById.get(row.subscriptionPlanId);
        return plan ? [{ row, plan }] : [];
      });
    const activeUserTotal = canonicalRows.reduce(
      (total, { row }) => total + finiteNonnegative(row.activeUsers),
      0,
    );
    const servedTokenTotal = canonicalRows.reduce(
      (total, { row }) => total + finiteNonnegative(row.servedTokens),
      0,
    );
    const newSourceIds: string[] = [];
    let actorTrustDelta = 0;

    for (const { row, plan } of canonicalRows) {
      const retention = retentionForPlan(actor, plan);
      const law = input.rules.userData.retention[retention];
      const sensitivity = input.rules.userData.segmentSensitivity[row.segmentId];
      const servedTokens = finiteNonnegative(row.servedTokens);
      const eligibleTokens = servedTokens * clamp(law.eligibleFraction, 0, 1);
      const retainedTokens = eligibleTokens * clamp(law.consentRate, 0, 1);
      const corpusTokensB =
        retainedTokens /
        Math.max(1, finiteNonnegative(
          input.rules.userData.engineTokenUnitsPerCorpusBillion,
        ));
      const exposureWeight = activeUserTotal > 0
        ? finiteNonnegative(row.activeUsers) / activeUserTotal
        : servedTokenTotal > 0
          ? servedTokens / servedTokenTotal
          : 1 / Math.max(1, canonicalRows.length);
      const requestedTrustDelta =
        law.trustDelta * sensitivity.trustMultiplier * exposureWeight;
      const relationshipHarmSeverity = clamp(
        law.relationshipHarmSeverity * sensitivity.relationshipMultiplier,
        0,
        1,
      );
      actorTrustDelta += requestedTrustDelta;
      policyHarmByCohortId[row.cohortId] = relationshipHarmSeverity;
      outcomes.push({
        day: input.day,
        actorId,
        actorKind: actorKind(actorId),
        cohortId: row.cohortId,
        segmentId: row.segmentId,
        modelId: row.modelId,
        subscriptionPlanId: row.subscriptionPlanId,
        policyId: plan.dataPolicyId,
        retention,
        servedTokens,
        eligibleTokens,
        retainedTokens,
        corpusTokensB,
        consentRate: law.consentRate,
        consentQuality: law.consentQuality,
        requestedTrustDelta,
        relationshipHarmSeverity,
      });

      if (corpusTokensB <= 0) continue;
      // Cohort-level policy outcomes remain transient telemetry. The durable
      // learning asset is one compatible bucket per actor and policy, so a
      // long run cannot grow saved corpus state with historical cohort IDs.
      const sourceId = `user:${retention}`;
      mergeCorpusSlice(actor, {
        sourceId,
        provenance: 'user',
        domain: 'interaction',
        tokensB: corpusTokensB,
        quality: law.sourceQuality,
        freshness: 1,
        consentQuality: law.consentQuality,
      });
      tokensAddedBySource.set(
        `${actorId}\u0000${sourceId}`,
        (tokensAddedBySource.get(`${actorId}\u0000${sourceId}`) ?? 0) +
          corpusTokensB,
      );
      newSourceIds.push(sourceId);
    }
    trustDeltaByActor[actorId] = actorTrustDelta;
    appendSelectedWhenEmpty(actor, newSourceIds);
  }

  return { outcomes, trustDeltaByActor, policyHarmByCohortId };
}

function settleSyntheticPrograms(
  input: SettleDataEconomyInput,
  actors: ActorDataEconomyState[],
  tokensAddedBySource: Map<string, number>,
): {
  readonly settlements: SyntheticSettlementRecord[];
  readonly cashCostByActor: Record<string, number>;
} {
  const settlements: SyntheticSettlementRecord[] = [];
  const cashCostByActor: Record<string, number> = {};
  const resourcesByActor = new Map(
    input.resources.map((resource) => [resource.actorId, resource]),
  );
  const model = createSyntheticDataModel();

  for (const actor of [...actors].sort((left, right) =>
    compareText(left.actorId, right.actorId),
  )) {
    const resources = resourcesByActor.get(actor.actorId);
    if (!resources) continue;
    const generatorById = new Map(
      resources.generators.map((generator) => [generator.modelId, generator]),
    );
    let remainingCompute = finiteNonnegative(resources.idleCompute);
    let remainingCash = finiteNonnegative(resources.availableCash);
    let cashCost = 0;
    const newSourceIds: string[] = [];

    for (const program of [...actor.syntheticPrograms].sort((left, right) =>
      compareText(left.id, right.id),
    )) {
      const generator = generatorById.get(program.generatorModelId);
      const deliveredCompute = Math.min(
        finiteNonnegative(program.computePerDay),
        remainingCompute,
      );
      const generatorQuality = generator?.available
        ? clamp(
            generator.quality,
            0,
            input.rules.synthetic.maximumGeneratorQuality,
          )
        : 0;
      const curationStrength = clamp(
        actor.corpusSelection.curationStrength,
        0,
        input.rules.synthetic.maximumCurationStrength,
      );
      const outcome = model.settle({
        actorId: actor.actorId,
        program,
        generator,
        deliveredCompute,
        availableCash: remainingCash,
        curationStrength,
        rules: input.rules.synthetic,
        researchEffects: resources.researchEffects,
      });
      const sourceId = `synthetic:${program.id}`;
      const cashContribution: Contribution = {
        source: `syntheticData:${program.id}`,
        label: `Synthetic data program ${program.id}`,
        amount: -outcome.cashConsumed,
      };
      settlements.push({
        ...outcome,
        day: input.day,
        actorKind: resources.actorKind,
        deliveredCompute,
        availableCash: remainingCash,
        generatorQuality,
        curationProgramId: program.curationProgramId,
        curationStrength,
        sourceId,
        cashContribution,
      });
      remainingCompute = Math.max(0, remainingCompute - outcome.computeConsumed);
      remainingCash = Math.max(0, remainingCash - outcome.cashConsumed);
      cashCost += outcome.cashConsumed;

      if (outcome.outputTokensB <= 0) continue;
      mergeCorpusSlice(actor, {
        sourceId,
        provenance: 'synthetic',
        domain: 'reasoning',
        tokensB: outcome.outputTokensB,
        quality: outcome.outputQuality,
        freshness: input.rules.synthetic.sliceFreshness,
        consentQuality: input.rules.synthetic.sliceConsentQuality,
      });
      tokensAddedBySource.set(
        `${actor.actorId}\u0000${sourceId}`,
        outcome.outputTokensB,
      );
      newSourceIds.push(sourceId);
    }
    cashCostByActor[actor.actorId] = cashCost;
    appendSelectedWhenEmpty(actor, newSourceIds);
  }

  return { settlements, cashCostByActor };
}

function evaluateCorpora(
  input: SettleDataEconomyInput,
  actors: ActorDataEconomyState[],
  tokensAddedBySource: ReadonlyMap<string, number>,
): CorpusSliceStateRecord[] {
  const rows: CorpusSliceStateRecord[] = [];
  const model = createCorpusQualityModel();
  for (const actor of [...actors].sort((left, right) =>
    compareText(left.actorId, right.actorId),
  )) {
    const quality = model.evaluate({
      corpus: actor.corpus,
      selectedSourceIds: actor.corpusSelection.selectedSourceIds,
      curationStrength: actor.corpusSelection.curationStrength,
      rules: input.rules.corpusQuality,
    });
    actor.latestCorpusQuality = cloneCorpusQualityState(quality);
    const selectedSourceIds = new Set(quality.selectedSourceIds);
    for (const slice of [...actor.corpus.slices].sort((left, right) =>
      compareText(left.sourceId, right.sourceId),
    )) {
      const sourceId = slice.sourceId;
      rows.push({
        day: input.day,
        actorId: actor.actorId,
        actorKind: actorKind(actor.actorId),
        sourceId,
        selected: selectedSourceIds.has(sourceId),
        provenance: slice.provenance,
        domain: slice.domain,
        tokensB: slice.tokensB,
        tokensAddedB:
          tokensAddedBySource.get(`${actor.actorId}\u0000${sourceId}`) ?? 0,
        quality: slice.quality,
        freshness: slice.freshness,
        consentQuality: slice.consentQuality,
        totalTokensB: quality.totalTokensB,
        usableTokensB: quality.usableTokensB,
        usableQuality: quality.usableQuality,
        collapseRisk: quality.collapseRisk,
        reasons: quality.reasons,
      });
    }
  }
  return rows;
}

export function settleDataEconomy(
  input: SettleDataEconomyInput,
): SettledDataEconomy {
  const actors = input.dataEconomy.actors.map(cloneActorDataEconomyState);
  const tokensAddedBySource = new Map<string, number>();
  const policies = settleDataPolicies(input, actors, tokensAddedBySource);
  const synthetic = settleSyntheticPrograms(input, actors, tokensAddedBySource);
  const corpusSliceStates = evaluateCorpora(
    input,
    actors,
    tokensAddedBySource,
  );

  return deepFreeze({
    dataEconomy: {
      actors: actors.sort((left, right) => compareText(left.actorId, right.actorId)),
    },
    day: {
      day: input.day,
      dataPolicyOutcomes: policies.outcomes,
      corpusSliceStates,
      syntheticSettlements: synthetic.settlements,
    },
    trustDeltaByActor: policies.trustDeltaByActor,
    cashCostByActor: synthetic.cashCostByActor,
    policyHarmByCohortId: policies.policyHarmByCohortId,
  });
}

export function finalizeDataEconomyDay(input: {
  readonly day: DataEconomySettlementDay;
  readonly appliedTrustDeltaByActor: Readonly<Record<string, number>>;
  readonly relationshipConsequences: readonly DataPolicyRelationshipConsequence[];
}): DataEconomyDay {
  const relationshipByCohort = new Map(
    input.relationshipConsequences.map((consequence) => [
      consequence.cohortId,
      consequence,
    ]),
  );
  const rowsByActor = new Map<string, DataPolicySettlementRecord[]>();
  for (const row of input.day.dataPolicyOutcomes) {
    const rows = rowsByActor.get(row.actorId) ?? [];
    rows.push(row);
    rowsByActor.set(row.actorId, rows);
  }

  const appliedTrustByCohort = new Map<string, number>();
  for (const [actorId, rows] of [...rowsByActor].sort(([left], [right]) =>
    compareText(left, right),
  )) {
    const canonicalRows = [...rows].sort((left, right) =>
      compareText(left.cohortId, right.cohortId),
    );
    const requestedTotal = canonicalRows.reduce(
      (total, row) => total + row.requestedTrustDelta,
      0,
    );
    let appliedRemaining = finiteNonnegative(
      Math.abs(input.appliedTrustDeltaByActor[actorId] ?? 0),
    );
    appliedRemaining =
      (input.appliedTrustDeltaByActor[actorId] ?? 0) < 0
        ? -appliedRemaining
        : appliedRemaining;

    for (const [index, row] of canonicalRows.entries()) {
      const isLast = index === canonicalRows.length - 1;
      const appliedTrustDelta = requestedTotal === 0
        ? 0
        : isLast
          ? appliedRemaining
          : (input.appliedTrustDeltaByActor[actorId] ?? 0) *
            (row.requestedTrustDelta / requestedTotal);
      appliedTrustByCohort.set(row.cohortId, appliedTrustDelta);
      appliedRemaining -= appliedTrustDelta;
    }
  }

  return deepFreeze({
    day: input.day.day,
    dataPolicyOutcomes: input.day.dataPolicyOutcomes.map((row) => {
      const relationship = relationshipByCohort.get(row.cohortId);
      const {
        relationshipHarmSeverity: _relationshipHarmSeverity,
        ...publicRow
      } = row;
      return {
        ...publicRow,
        appliedTrustDelta: appliedTrustByCohort.get(row.cohortId) ?? 0,
        requestedSatisfactionDelta:
          relationship?.requestedSatisfactionDelta ?? 0,
        appliedSatisfactionDelta:
          relationship?.appliedSatisfactionDelta ?? 0,
      };
    }),
    corpusSliceStates: input.day.corpusSliceStates,
    syntheticSettlements: input.day.syntheticSettlements,
  });
}
