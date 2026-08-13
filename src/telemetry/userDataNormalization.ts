import type {
  SequencedTelemetryCohortDailyState,
  SequencedTelemetryCorpusSliceState,
  SequencedTelemetryDataPolicyOutcome,
  SequencedTelemetrySyntheticSettlement,
  SequencedTelemetryUserFlow,
  TelemetryCohortDailyState,
  TelemetryCorpusSliceState,
  TelemetryDataPolicyOutcome,
  TelemetrySyntheticSettlement,
  TelemetryUserFlow,
} from './userData.js';

export interface UserDataSequenceCursor {
  readonly cohortDailyStates?: number;
  readonly userFlows?: number;
  readonly dataPolicyOutcomes?: number;
  readonly corpusSliceStates?: number;
  readonly syntheticSettlements?: number;
}

export const NORMALIZED_USER_DATA_ENCODING = 'normalized-v1' as const;

export const NORMALIZED_USER_DATA_STREAMS = [
  'cohortDailyStates',
  'userFlows',
  'dataPolicyOutcomes',
  'corpusSliceStates',
  'syntheticSettlements',
] as const;

export type NormalizedUserDataStream =
  (typeof NORMALIZED_USER_DATA_STREAMS)[number];

export interface NormalizedTelemetryRow {
  /** Absolute stream sequence. It remains stable across recovery compaction. */
  readonly seq: number;
  /** Positional values whose public names are restored by the decoder. */
  readonly values: readonly unknown[];
}

export interface NormalizedUserDataDictionary {
  /** [cohortId, actorId, actorKind, segmentId, modelId, planId] */
  readonly cohorts: Array<readonly unknown[]>;
  /** [policyId, retention] */
  readonly policies: Array<readonly unknown[]>;
  /** [actorId, actorKind, sourceId, provenance, domain] */
  readonly corpusSlices: Array<readonly unknown[]>;
  /** [actorId, actorKind, programId, generatorModelId, curationProgramId|null] */
  readonly syntheticPrograms: Array<readonly unknown[]>;
  /** Stable reason descriptors. Numeric outcomes stay on each settled row. */
  readonly evidence: Array<readonly unknown[]>;
}

export interface NormalizedUserDataTelemetry {
  readonly userDataEncoding: typeof NORMALIZED_USER_DATA_ENCODING;
  readonly userDataDictionary: NormalizedUserDataDictionary;
  readonly cohortDailyStates: NormalizedTelemetryRow[];
  readonly userFlows: NormalizedTelemetryRow[];
  readonly dataPolicyOutcomes: NormalizedTelemetryRow[];
  readonly corpusSliceStates: NormalizedTelemetryRow[];
  readonly syntheticSettlements: NormalizedTelemetryRow[];
}

export interface RichUserDataTelemetry {
  readonly cohortDailyStates?: readonly TelemetryCohortDailyState[];
  readonly userFlows?: readonly TelemetryUserFlow[];
  readonly dataPolicyOutcomes?: readonly TelemetryDataPolicyOutcome[];
  readonly corpusSliceStates?: readonly TelemetryCorpusSliceState[];
  readonly syntheticSettlements?: readonly TelemetrySyntheticSettlement[];
}

export interface DecodedUserDataTelemetry {
  readonly cohortDailyStates: SequencedTelemetryCohortDailyState[];
  readonly userFlows: SequencedTelemetryUserFlow[];
  readonly dataPolicyOutcomes: SequencedTelemetryDataPolicyOutcome[];
  readonly corpusSliceStates: SequencedTelemetryCorpusSliceState[];
  readonly syntheticSettlements: SequencedTelemetrySyntheticSettlement[];
}

interface DictionaryIndexes {
  readonly cohorts: Map<string, number>;
  readonly policies: Map<string, number>;
  readonly corpusSlices: Map<string, number>;
  readonly syntheticPrograms: Map<string, number>;
  readonly evidence: Map<string, number>;
}

const INDEX_CACHE = new WeakMap<NormalizedUserDataDictionary, DictionaryIndexes>();

function indexesFor(
  dictionary: NormalizedUserDataDictionary,
): DictionaryIndexes {
  const cached = INDEX_CACHE.get(dictionary);
  if (cached) return cached;
  const create = (values: Array<readonly unknown[]>): Map<string, number> =>
    new Map(values.map((value, index) => [JSON.stringify(value), index]));
  const indexes = {
    cohorts: create(dictionary.cohorts),
    policies: create(dictionary.policies),
    corpusSlices: create(dictionary.corpusSlices),
    syntheticPrograms: create(dictionary.syntheticPrograms),
    evidence: create(dictionary.evidence),
  };
  INDEX_CACHE.set(dictionary, indexes);
  return indexes;
}

function intern(
  values: Array<readonly unknown[]>,
  index: Map<string, number>,
  value: readonly unknown[],
): number {
  const key = JSON.stringify(value);
  const existing = index.get(key);
  if (existing !== undefined) return existing;
  const next = values.length;
  values.push(value);
  index.set(key, next);
  return next;
}

function sequenceStart(
  rows: readonly NormalizedTelemetryRow[],
  base: number,
): number {
  const last = rows.at(-1)?.seq;
  return typeof last === 'number' && Number.isInteger(last)
    ? last + 1
    : base;
}

function relationshipValues(value: {
  readonly loyalty: number;
  readonly satisfaction: number;
  readonly switchingFriction: number;
}): readonly number[] {
  return [value.loyalty, value.satisfaction, value.switchingFriction];
}

function cohortDimension(record: {
  readonly cohortId: string;
  readonly actorId: string;
  readonly actorKind?: 'player' | 'rival';
  readonly segmentId: string;
  readonly modelId: string;
  readonly subscriptionPlanId: string;
}): readonly unknown[] {
  return [
    record.cohortId,
    record.actorId,
    record.actorKind ?? (record.actorId === 'player' ? 'player' : 'rival'),
    record.segmentId,
    record.modelId,
    record.subscriptionPlanId,
  ];
}

export function createNormalizedUserDataTelemetry(): NormalizedUserDataTelemetry {
  return {
    userDataEncoding: NORMALIZED_USER_DATA_ENCODING,
    userDataDictionary: {
      cohorts: [],
      policies: [],
      corpusSlices: [],
      syntheticPrograms: [],
      evidence: [],
    },
    cohortDailyStates: [],
    userFlows: [],
    dataPolicyOutcomes: [],
    corpusSliceStates: [],
    syntheticSettlements: [],
  };
}

export function isNormalizedUserDataTelemetry(
  value: unknown,
): value is NormalizedUserDataTelemetry {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Partial<NormalizedUserDataTelemetry>;
  const dictionary = candidate.userDataDictionary;
  return (
    candidate.userDataEncoding === NORMALIZED_USER_DATA_ENCODING &&
    typeof dictionary === 'object' &&
    dictionary !== null &&
    Array.isArray(dictionary.cohorts) &&
    Array.isArray(dictionary.policies) &&
    Array.isArray(dictionary.corpusSlices) &&
    Array.isArray(dictionary.syntheticPrograms) &&
    Array.isArray(dictionary.evidence) &&
    NORMALIZED_USER_DATA_STREAMS.every((stream) =>
      Array.isArray(candidate[stream]),
    )
  );
}

/**
 * Append exact settled records to a compact plain-data journal. The journal is
 * safe to clone and serialize. Only repeated labels and dimension strings are
 * interned; every numeric input and applied outcome stays on its original row.
 */
export function appendNormalizedUserDataTelemetry(
  target: NormalizedUserDataTelemetry,
  source: RichUserDataTelemetry,
  baseCursor: UserDataSequenceCursor = {},
): void {
  const dictionary = target.userDataDictionary;
  const indexes = indexesFor(dictionary);
  const cohortRef = (record: Parameters<typeof cohortDimension>[0]): number =>
    intern(dictionary.cohorts, indexes.cohorts, cohortDimension(record));
  const evidenceRef = (descriptor: readonly unknown[]): number =>
    intern(dictionary.evidence, indexes.evidence, descriptor);

  let seq = sequenceStart(
    target.cohortDailyStates,
    baseCursor.cohortDailyStates ?? 0,
  );
  for (const record of source.cohortDailyStates ?? []) {
    const relationshipBefore = relationshipValues(record.relationshipBefore);
    const relationshipAfter = relationshipValues(record.relationshipAfter);
    target.cohortDailyStates.push({
      seq,
      values: [
        record.day,
        cohortRef(record),
        record.usersBefore,
        record.usersAfter,
        record.activeToday,
        record.active7d,
        record.active30d,
        record.requestedTokens,
        record.servedTokens,
        ...relationshipBefore,
        ...relationshipAfter,
        record.retentionReasons.map((reason) => [
          evidenceRef([
            'retention',
            reason.sourceKind,
            reason.sourceId,
            reason.message,
          ]),
          reason.signal,
          reason.activityRateDelta,
          reason.churnRateDelta,
        ]),
        record.loyaltyContributions.map((contribution) => [
          evidenceRef([
            'loyalty',
            contribution.sourceKind,
            contribution.sourceId,
            contribution.message,
          ]),
          contribution.signal,
          ...relationshipValues(contribution.requestedDelta),
          ...relationshipValues(contribution.appliedDelta),
        ]),
      ],
    });
    seq += 1;
  }

  seq = sequenceStart(target.userFlows, baseCursor.userFlows ?? 0);
  for (const record of source.userFlows ?? []) {
    target.userFlows.push({
      seq,
      values: [
        record.day,
        cohortRef(record),
        record.usersBefore,
        record.acquiredUsers,
        record.switchedInUsers,
        record.switchedOutUsers,
        record.churnedUsers,
        record.usersAfter,
      ],
    });
    seq += 1;
  }

  seq = sequenceStart(
    target.dataPolicyOutcomes,
    baseCursor.dataPolicyOutcomes ?? 0,
  );
  for (const record of source.dataPolicyOutcomes ?? []) {
    const policy = intern(dictionary.policies, indexes.policies, [
      record.policyId,
      record.retention,
    ]);
    target.dataPolicyOutcomes.push({
      seq,
      values: [
        record.day,
        cohortRef(record),
        policy,
        record.servedTokens,
        record.eligibleTokens,
        record.retainedTokens,
        record.corpusTokensB,
        record.consentRate,
        record.consentQuality,
        record.requestedTrustDelta,
        record.appliedTrustDelta,
        record.requestedSatisfactionDelta,
        record.appliedSatisfactionDelta,
      ],
    });
    seq += 1;
  }

  seq = sequenceStart(
    target.corpusSliceStates,
    baseCursor.corpusSliceStates ?? 0,
  );
  for (const record of source.corpusSliceStates ?? []) {
    const slice = intern(dictionary.corpusSlices, indexes.corpusSlices, [
      record.actorId,
      record.actorKind,
      record.sourceId,
      record.provenance,
      record.domain,
    ]);
    target.corpusSliceStates.push({
      seq,
      values: [
        record.day,
        slice,
        record.tokensB,
        record.tokensAddedB,
        record.quality,
        record.freshness,
        record.consentQuality,
        record.totalTokensB,
        record.usableTokensB,
        record.usableQuality,
        record.collapseRisk,
        record.reasons.map((reason) => [
          evidenceRef(['corpus', reason.code, reason.message]),
          reason.appliedFactor,
        ]),
        record.selected,
      ],
    });
    seq += 1;
  }

  seq = sequenceStart(
    target.syntheticSettlements,
    baseCursor.syntheticSettlements ?? 0,
  );
  for (const record of source.syntheticSettlements ?? []) {
    const program = intern(
      dictionary.syntheticPrograms,
      indexes.syntheticPrograms,
      [
        record.actorId,
        record.actorKind,
        record.programId,
        record.generatorModelId,
        record.curationProgramId ?? null,
      ],
    );
    target.syntheticSettlements.push({
      seq,
      values: [
        record.day,
        program,
        record.requestedCompute,
        record.computeConsumed,
        record.cashRequested,
        record.cashConsumed,
        record.baseOutputTokensB,
        record.outputTokensB,
        record.outputQuality,
        record.curationStrength,
        record.reasons.map((reason) => [
          evidenceRef(['synthetic', reason.code, reason.message]),
          reason.appliedFactor,
        ]),
      ],
    });
    seq += 1;
  }
}

function tuple(
  values: readonly (readonly unknown[])[],
  index: unknown,
  label: string,
): readonly unknown[] {
  if (typeof index !== 'number' || !Number.isInteger(index) || !values[index]) {
    throw new Error(`Invalid normalized user-data ${label} reference.`);
  }
  return values[index]!;
}

function number(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Invalid normalized user-data ${label}.`);
  }
  return value;
}

function string(value: unknown, label: string): string {
  if (typeof value !== 'string') {
    throw new Error(`Invalid normalized user-data ${label}.`);
  }
  return value;
}

function booleanValue(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') {
    throw new Error(`Invalid normalized user-data ${label}.`);
  }
  return value;
}

function rowParts(row: NormalizedTelemetryRow): readonly unknown[] {
  if (!Number.isInteger(row.seq) || row.seq < 0 || !Array.isArray(row.values)) {
    throw new Error('Invalid normalized user-data row.');
  }
  return row.values;
}

function decodeRelationship(
  values: readonly unknown[],
  offset: number,
): { loyalty: number; satisfaction: number; switchingFriction: number } {
  return {
    loyalty: number(values[offset], 'loyalty'),
    satisfaction: number(values[offset + 1], 'satisfaction'),
    switchingFriction: number(values[offset + 2], 'switching friction'),
  };
}

function nestedRows(value: unknown, label: string): readonly unknown[][] {
  if (!Array.isArray(value) || !value.every(Array.isArray)) {
    throw new Error(`Invalid normalized user-data ${label}.`);
  }
  return value;
}

/** Reconstruct the exact public schema-4 DTO records from normalized rows. */
export function decodeNormalizedUserDataTelemetry(
  source: unknown,
): DecodedUserDataTelemetry {
  if (!isNormalizedUserDataTelemetry(source)) {
    throw new Error('Telemetry payload has no normalized user-data journal.');
  }
  const dictionary = source.userDataDictionary;
  const cohort = (reference: unknown) =>
    tuple(dictionary.cohorts, reference, 'cohort');
  const evidence = (reference: unknown) =>
    tuple(dictionary.evidence, reference, 'evidence');

  return {
    cohortDailyStates: source.cohortDailyStates.map((row) => {
      const values = rowParts(row);
      const dimension = cohort(values[1]);
      return {
        day: number(values[0], 'day'),
        actorId: string(dimension[1], 'actor id'),
        actorKind: string(dimension[2], 'actor kind') as 'player' | 'rival',
        cohortId: string(dimension[0], 'cohort id'),
        segmentId: string(dimension[3], 'segment id') as never,
        modelId: string(dimension[4], 'model id'),
        subscriptionPlanId: string(dimension[5], 'subscription plan id'),
        usersBefore: number(values[2], 'users before'),
        usersAfter: number(values[3], 'users after'),
        activeToday: number(values[4], 'active today'),
        active7d: number(values[5], 'active 7d'),
        active30d: number(values[6], 'active 30d'),
        requestedTokens: number(values[7], 'requested tokens'),
        servedTokens: number(values[8], 'served tokens'),
        relationshipBefore: decodeRelationship(values, 9),
        relationshipAfter: decodeRelationship(values, 12),
        retentionReasons: nestedRows(values[15], 'retention reasons').map(
          (reason) => {
            const descriptor = evidence(reason[0]);
            return {
              sourceKind: string(descriptor[1], 'retention kind') as never,
              sourceId: string(descriptor[2], 'retention source'),
              message: string(descriptor[3], 'retention message'),
              signal: number(reason[1], 'retention signal'),
              activityRateDelta: number(reason[2], 'activity delta'),
              churnRateDelta: number(reason[3], 'churn delta'),
            };
          },
        ),
        loyaltyContributions: nestedRows(
          values[16],
          'loyalty contributions',
        ).map((contribution) => {
          const descriptor = evidence(contribution[0]);
          return {
            sourceKind: string(descriptor[1], 'loyalty kind') as never,
            sourceId: string(descriptor[2], 'loyalty source'),
            message: string(descriptor[3], 'loyalty message'),
            signal: number(contribution[1], 'loyalty signal'),
            requestedDelta: decodeRelationship(contribution, 2),
            appliedDelta: decodeRelationship(contribution, 5),
          };
        }),
        seq: row.seq,
      };
    }),
    userFlows: source.userFlows.map((row) => {
      const values = rowParts(row);
      const dimension = cohort(values[1]);
      return {
        day: number(values[0], 'day'),
        cohortId: string(dimension[0], 'cohort id'),
        segmentId: string(dimension[3], 'segment id') as never,
        actorId: string(dimension[1], 'actor id'),
        modelId: string(dimension[4], 'model id'),
        subscriptionPlanId: string(dimension[5], 'subscription plan id'),
        usersBefore: number(values[2], 'users before'),
        acquiredUsers: number(values[3], 'acquired users'),
        switchedInUsers: number(values[4], 'switched in users'),
        switchedOutUsers: number(values[5], 'switched out users'),
        churnedUsers: number(values[6], 'churned users'),
        usersAfter: number(values[7], 'users after'),
        seq: row.seq,
      };
    }),
    dataPolicyOutcomes: source.dataPolicyOutcomes.map((row) => {
      const values = rowParts(row);
      const dimension = cohort(values[1]);
      const policy = tuple(dictionary.policies, values[2], 'policy');
      return {
        day: number(values[0], 'day'),
        actorId: string(dimension[1], 'actor id'),
        actorKind: string(dimension[2], 'actor kind') as 'player' | 'rival',
        cohortId: string(dimension[0], 'cohort id'),
        segmentId: string(dimension[3], 'segment id') as never,
        modelId: string(dimension[4], 'model id'),
        subscriptionPlanId: string(dimension[5], 'subscription plan id'),
        policyId: string(policy[0], 'policy id'),
        retention: string(policy[1], 'retention') as never,
        servedTokens: number(values[3], 'served tokens'),
        eligibleTokens: number(values[4], 'eligible tokens'),
        retainedTokens: number(values[5], 'retained tokens'),
        corpusTokensB: number(values[6], 'corpus tokens'),
        consentRate: number(values[7], 'consent rate'),
        consentQuality: number(values[8], 'consent quality'),
        requestedTrustDelta: number(values[9], 'requested trust delta'),
        appliedTrustDelta: number(values[10], 'applied trust delta'),
        requestedSatisfactionDelta: number(
          values[11],
          'requested satisfaction delta',
        ),
        appliedSatisfactionDelta: number(
          values[12],
          'applied satisfaction delta',
        ),
        seq: row.seq,
      };
    }),
    corpusSliceStates: source.corpusSliceStates.map((row) => {
      const values = rowParts(row);
      const dimension = tuple(
        dictionary.corpusSlices,
        values[1],
        'corpus slice',
      );
      return {
        day: number(values[0], 'day'),
        actorId: string(dimension[0], 'actor id'),
        actorKind: string(dimension[1], 'actor kind') as 'player' | 'rival',
        sourceId: string(dimension[2], 'source id'),
        provenance: string(dimension[3], 'provenance') as never,
        domain: string(dimension[4], 'domain') as never,
        tokensB: number(values[2], 'tokens'),
        tokensAddedB: number(values[3], 'tokens added'),
        quality: number(values[4], 'quality'),
        freshness: number(values[5], 'freshness'),
        consentQuality: number(values[6], 'consent quality'),
        totalTokensB: number(values[7], 'total tokens'),
        usableTokensB: number(values[8], 'usable tokens'),
        usableQuality: number(values[9], 'usable quality'),
        collapseRisk: number(values[10], 'collapse risk'),
        reasons: nestedRows(values[11], 'corpus reasons').map((reason) => {
          const descriptor = evidence(reason[0]);
          return {
            code: string(descriptor[1], 'corpus reason code') as never,
            message: string(descriptor[2], 'corpus reason message'),
            appliedFactor: number(reason[1], 'corpus reason factor'),
          };
        }),
        // normalized-v1 rows written before complete inventory telemetry only
        // contained selected slices, so absence means selected for replay.
        selected:
          values.length <= 12
            ? true
            : booleanValue(values[12], 'corpus slice selected'),
        seq: row.seq,
      };
    }),
    syntheticSettlements: source.syntheticSettlements.map((row) => {
      const values = rowParts(row);
      const dimension = tuple(
        dictionary.syntheticPrograms,
        values[1],
        'synthetic program',
      );
      const curationProgramId = dimension[4];
      return {
        day: number(values[0], 'day'),
        actorId: string(dimension[0], 'actor id'),
        actorKind: string(dimension[1], 'actor kind') as 'player' | 'rival',
        programId: string(dimension[2], 'program id'),
        generatorModelId: string(dimension[3], 'generator model id'),
        requestedCompute: number(values[2], 'requested compute'),
        computeConsumed: number(values[3], 'compute consumed'),
        cashRequested: number(values[4], 'cash requested'),
        cashConsumed: number(values[5], 'cash consumed'),
        baseOutputTokensB: number(values[6], 'base output tokens'),
        outputTokensB: number(values[7], 'output tokens'),
        outputQuality: number(values[8], 'output quality'),
        ...(typeof curationProgramId === 'string'
          ? { curationProgramId }
          : {}),
        curationStrength: number(values[9], 'curation strength'),
        reasons: nestedRows(values[10], 'synthetic reasons').map((reason) => {
          const descriptor = evidence(reason[0]);
          return {
            code: string(descriptor[1], 'synthetic reason code') as never,
            message: string(descriptor[2], 'synthetic reason message'),
            appliedFactor: number(reason[1], 'synthetic reason factor'),
          };
        }),
        seq: row.seq,
      };
    }),
  };
}

/** Convert a rich schema-4 source or retain a detached normalized source. */
export function normalizeUserDataTelemetry(
  source: RichUserDataTelemetry | NormalizedUserDataTelemetry,
  baseCursor?: UserDataSequenceCursor,
): NormalizedUserDataTelemetry {
  if (isNormalizedUserDataTelemetry(source)) return structuredClone(source);
  const normalized = createNormalizedUserDataTelemetry();
  appendNormalizedUserDataTelemetry(normalized, source, baseCursor);
  return normalized;
}
