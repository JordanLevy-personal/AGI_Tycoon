import type { GameState } from '../engine/types';
import type { UserPopulationState } from '../engine/users/contracts.js';
import { createCorpusQualityModel } from '../engine/data/CorpusQualityModel.js';
import type { DataCorpus } from '../engine/data/contracts.js';
import {
  createSubscriptionPlanValidator,
  createSubscriptionPriceChangeFact,
  type SubscriptionPlan,
  type SubscriptionPriceChangeFact,
} from '../engine/users/SubscriptionPlanValidator.js';
import {
  DEFAULT_DIFFICULTY_ID,
  LEGACY_V031_RULESET_ID,
  resolveRuleset,
  type DifficultyId,
  type Ruleset,
  type RulesetId,
} from '../engine/core/rules';
import { GAME_VERSION, SAVE_SCHEMA_VERSION } from '../version';
import {
  assertValidSchemaFiveResearchTalentCapitalState,
  migrateSchemaFourStateToFive,
  projectStateForSchemaFive,
  SchemaFiveStateError,
} from './saveSchemaFive.js';

export const LEGACY_V030_GAME_VERSION = '0.3.0' as const;

/**
 * A raw v0.3.0 save did not record a creation time. Use a stable ISO sentinel
 * instead of inventing a wall-clock value during replay or migration.
 */
export const LEGACY_SAVE_CREATED_AT_ISO = '1970-01-01T00:00:00.000Z' as const;

export type SavePresentation = Record<string, unknown>;

export interface SaveEnvelope<
  TPresentation extends SavePresentation = SavePresentation,
> {
  readonly schemaVersion: number;
  readonly gameVersion: string;
  readonly createdAtIso: string;
  readonly state: GameState;
  readonly presentation: TPresentation;
}

export interface SaveMigration {
  readonly from: number;
  readonly to: number;
  migrate(input: unknown): unknown;
}

export class SaveMigrationError extends Error {
  readonly fromSchemaVersion: number;
  readonly toSchemaVersion: number;

  constructor(from: number, to: number, detail: string, options?: ErrorOptions) {
    super(
      `Could not migrate save from schema ${from} to schema ${to}: ${detail}`,
      options,
    );
    this.name = 'SaveMigrationError';
    this.fromSchemaVersion = from;
    this.toSchemaVersion = to;
  }
}

function asCurrentSchemaFiveError<T>(operation: () => T): T {
  try {
    return operation();
  } catch (cause) {
    if (cause instanceof SchemaFiveStateError) {
      throw new SaveMigrationError(
        SAVE_SCHEMA_VERSION,
        SAVE_SCHEMA_VERSION,
        cause.message,
        { cause },
      );
    }
    throw cause;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function inertUserMarket(): UserPopulationState {
  return {
    segmentPopulations: [],
    cohorts: [],
    nextCohortSequence: 1,
    maximumCohorts: 256,
  };
}

function requireValidStateIdentity(state: Record<string, unknown>): Ruleset {
  if (
    typeof state.rulesetId !== 'string' ||
    typeof state.difficultyId !== 'string'
  ) {
    throw new SaveMigrationError(
      SAVE_SCHEMA_VERSION,
      SAVE_SCHEMA_VERSION,
      `schema ${SAVE_SCHEMA_VERSION} state is missing ruleset or difficulty identity`,
    );
  }
  try {
    return resolveRuleset(
      state.rulesetId as RulesetId,
      state.difficultyId as DifficultyId,
    );
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    throw new SaveMigrationError(
      SAVE_SCHEMA_VERSION,
      SAVE_SCHEMA_VERSION,
      `invalid ruleset identity: ${detail}`,
      { cause },
    );
  }
}

function isPositiveSequence(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 1;
}

function requireModelLabSequences(state: Record<string, unknown>): void {
  if (!isPositiveSequence(state.nextTrainingRunSequence)) {
    throw new SaveMigrationError(
      SAVE_SCHEMA_VERSION,
      SAVE_SCHEMA_VERSION,
      'schema 3 state is missing a valid next training sequence',
    );
  }
  if (
    !Array.isArray(state.rivals) ||
    state.rivals.some(
      (rival) =>
        !isRecord(rival) ||
        !isPositiveSequence(rival.nextTrainingRunSequence),
    )
  ) {
    throw new SaveMigrationError(
      SAVE_SCHEMA_VERSION,
      SAVE_SCHEMA_VERSION,
      'schema 3 rival is missing a valid next training sequence',
    );
  }
}

function isNonnegativeSafeInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

const USER_SEGMENTS = new Set([
  'developers',
  'enterprise',
  'massMarket',
]);
const SUBSCRIPTION_KINDS = new Set([
  'free-tier',
  'paid-api',
  'enterprise-contract',
]);
const DATA_RETENTIONS = new Set([
  'zero-retention',
  'opt-in-retention',
  'standard-retention',
]);
const DATA_PROVENANCES = new Set([
  'licensed',
  'public',
  'user',
  'synthetic',
]);
const DATA_DOMAINS = new Set([
  'general',
  'code',
  'interaction',
  'reasoning',
]);

interface ActorReference {
  readonly modelIds: ReadonlySet<string>;
}

interface PlanReference {
  readonly actorId: string;
  readonly modelId: string;
  readonly segmentId: string;
  readonly plan: SubscriptionPlan;
}

function invalidSchemaFour(path: string, detail: string): never {
  throw new SaveMigrationError(
    SAVE_SCHEMA_VERSION,
    SAVE_SCHEMA_VERSION,
    `${path}: ${detail}`,
  );
}

function requireRecord(
  value: unknown,
  path: string,
  label: string,
): Record<string, unknown> {
  if (!isRecord(value)) {
    invalidSchemaFour(path, `${label} must be a record`);
  }
  return value;
}

function requireArray(
  value: unknown,
  path: string,
  label: string,
): unknown[] {
  if (!Array.isArray(value)) {
    invalidSchemaFour(path, `${label} must be an array`);
  }
  return value;
}

function requireNonemptyString(
  value: unknown,
  path: string,
  label: string,
): string {
  if (typeof value !== 'string' || value.trim() === '') {
    invalidSchemaFour(path, `${label} must be a non-empty string`);
  }
  return value;
}

function requireNonnegativeInteger(
  value: unknown,
  path: string,
  label: string,
): number {
  if (!isNonnegativeSafeInteger(value)) {
    invalidSchemaFour(path, `${label} must be a finite non-negative whole number`);
  }
  return value;
}

function requirePositiveInteger(
  value: unknown,
  path: string,
  label: string,
): number {
  if (!isPositiveSequence(value)) {
    invalidSchemaFour(path, `${label} must be a positive whole number`);
  }
  return value;
}

function requireFiniteNonnegative(
  value: unknown,
  path: string,
  label: string,
): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    invalidSchemaFour(path, `${label} must be a finite non-negative number`);
  }
  return value;
}

function requireFinitePositive(
  value: unknown,
  path: string,
  label: string,
): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    invalidSchemaFour(path, `${label} must be a finite positive number`);
  }
  return value;
}

function requireUnitInterval(
  value: unknown,
  path: string,
  label: string,
): number {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < 0 ||
    value > 1
  ) {
    invalidSchemaFour(path, `${label} must be finite and between zero and one`);
  }
  return value;
}

function requireKnownValue(
  value: unknown,
  allowed: ReadonlySet<string>,
  path: string,
  label: string,
): string {
  const text = requireNonemptyString(value, path, label);
  if (!allowed.has(text)) {
    invalidSchemaFour(path, `${label} is not supported`);
  }
  return text;
}

function requireUsage(
  value: unknown,
  path: string,
  maximumTailShape?: number,
  expected?: {
    readonly medianTokensPerActiveUser: number;
    readonly tailShape: number;
    readonly maximumTokensPerUser: number;
  },
): void {
  const usage = requireRecord(value, path, 'usage distribution');
  const median = requireFiniteNonnegative(
    usage.medianTokensPerActiveUser,
    `${path}.medianTokensPerActiveUser`,
    'median usage',
  );
  const tailShape = requireFiniteNonnegative(
    usage.tailShape,
    `${path}.tailShape`,
    'usage tail',
  );
  if (maximumTailShape !== undefined && tailShape > maximumTailShape) {
    invalidSchemaFour(
      `${path}.tailShape`,
      `usage tail exceeds the resolved rules maximum ${maximumTailShape}`,
    );
  }
  const maximum = requireFiniteNonnegative(
    usage.maximumTokensPerUser,
    `${path}.maximumTokensPerUser`,
    'maximum usage',
  );
  if (maximum < median) {
    invalidSchemaFour(
      `${path}.maximumTokensPerUser`,
      'maximum usage must not be below median usage',
    );
  }
  if (
    expected &&
    median !== expected.medianTokensPerActiveUser
  ) {
    invalidSchemaFour(
      `${path}.medianTokensPerActiveUser`,
      'median usage must match the resolved segment rules',
    );
  }
  if (expected && tailShape !== expected.tailShape) {
    invalidSchemaFour(
      `${path}.tailShape`,
      'usage tail must match the resolved segment rules',
    );
  }
  if (expected && maximum !== expected.maximumTokensPerUser) {
    invalidSchemaFour(
      `${path}.maximumTokensPerUser`,
      'maximum usage must match the resolved segment rules',
    );
  }
}

function generatedSequence(id: string, prefix: string): number | undefined {
  if (!id.startsWith(prefix)) return undefined;
  const remainder = id.slice(prefix.length);
  const suffix =
    prefix === 'cohort-'
      ? remainder.slice(remainder.lastIndexOf('-') + 1)
      : remainder;
  if (!/^\d+$/.test(suffix)) return undefined;
  const sequence = Number(suffix);
  return Number.isSafeInteger(sequence) && sequence >= 1
    ? sequence
    : undefined;
}

function requireFreshSequence(
  value: unknown,
  ids: readonly string[],
  prefix: string,
  path: string,
  label: string,
): void {
  const next = requirePositiveInteger(value, path, `${label} sequence`);
  const highest = Math.max(
    0,
    ...ids.flatMap((id) => {
      const sequence = generatedSequence(id, prefix);
      return sequence === undefined ? [] : [sequence];
    }),
  );
  if (next <= highest) {
    invalidSchemaFour(
      path,
      `${label} sequence is stale; it must be greater than ${highest}`,
    );
  }
}

function actorReferences(
  state: Record<string, unknown>,
): ReadonlyMap<string, ActorReference> {
  const result = new Map<string, ActorReference>();
  const collectModels = (value: unknown, path: string): ReadonlySet<string> => {
    const modelIds = new Set<string>();
    for (const [index, candidate] of requireArray(
      value,
      path,
      'actor models',
    ).entries()) {
      const modelPath = `${path}[${index}]`;
      const model = requireRecord(candidate, modelPath, 'model');
      const id = requireNonemptyString(model.id, `${modelPath}.id`, 'model ID');
      if (modelIds.has(id)) {
        invalidSchemaFour(`${modelPath}.id`, 'model IDs must be unique per actor');
      }
      modelIds.add(id);
    }
    return modelIds;
  };

  result.set('player', { modelIds: collectModels(state.models, 'state.models') });
  for (const [index, candidate] of requireArray(
    state.rivals,
    'state.rivals',
    'rivals',
  ).entries()) {
    const path = `state.rivals[${index}]`;
    const rival = requireRecord(candidate, path, 'rival');
    const id = requireNonemptyString(rival.id, `${path}.id`, 'rival actor ID');
    if (result.has(id)) {
      invalidSchemaFour(`${path}.id`, 'actor IDs must be unique');
    }
    result.set(id, {
      modelIds: collectModels(rival.models, `${path}.models`),
    });
  }
  return result;
}

function requireSegmentPopulation(
  value: unknown,
  path: string,
  seenSegments: Set<string>,
  rules?: Ruleset['users']['population']['segments'][number],
): Record<string, unknown> {
  const population = requireRecord(value, path, 'segment population');
  const segmentId = requireKnownValue(
    population.segmentId,
    USER_SEGMENTS,
    `${path}.segmentId`,
    'segment ID',
  );
  if (seenSegments.has(segmentId)) {
    invalidSchemaFour(`${path}.segmentId`, 'segment population IDs must be unique');
  }
  seenSegments.add(segmentId);
  const totalUsers = requireNonnegativeInteger(
    population.totalUsers,
    `${path}.totalUsers`,
    'total users',
  );
  if (rules && totalUsers > rules.maximumUsers) {
    invalidSchemaFour(
      `${path}.totalUsers`,
      `segment population exceeds the resolved rules maximum ${rules.maximumUsers}`,
    );
  }
  const unallocatedUsers = requireNonnegativeInteger(
    population.unallocatedUsers,
    `${path}.unallocatedUsers`,
    'unallocated users',
  );
  if (unallocatedUsers > totalUsers) {
    invalidSchemaFour(
      `${path}.unallocatedUsers`,
      'unallocated users cannot exceed the segment population',
    );
  }
  const relationship = requireRecord(
    population.initialRelationship,
    `${path}.initialRelationship`,
    'initial relationship',
  );
  for (const field of ['loyalty', 'satisfaction', 'switchingFriction'] as const) {
    requireUnitInterval(
      relationship[field],
      `${path}.initialRelationship.${field}`,
      field,
    );
  }
  requireUsage(population.usage, `${path}.usage`, undefined, rules?.usage);
  return population;
}

function requireCohort(
  value: unknown,
  path: string,
  seenIds: Set<string>,
  rules?: Ruleset['users'],
): Record<string, unknown> {
  const cohort = requireRecord(value, path, 'user cohort');
  const id = requireNonemptyString(cohort.id, `${path}.id`, 'cohort ID');
  if (seenIds.has(id)) {
    invalidSchemaFour(`${path}.id`, 'cohort IDs must be unique; duplicate ID found');
  }
  seenIds.add(id);
  requireKnownValue(
    cohort.segmentId,
    USER_SEGMENTS,
    `${path}.segmentId`,
    'cohort segment',
  );
  requireNonemptyString(cohort.labId, `${path}.labId`, 'cohort lab actor reference');
  requireNonemptyString(cohort.modelId, `${path}.modelId`, 'cohort model reference');
  requireNonemptyString(
    cohort.subscriptionPlanId,
    `${path}.subscriptionPlanId`,
    'cohort subscription plan reference',
  );
  requireNonnegativeInteger(
    cohort.acquiredDay,
    `${path}.acquiredDay`,
    'cohort acquisition day',
  );
  const users = requireNonnegativeInteger(
    cohort.users,
    `${path}.users`,
    'cohort users',
  );
  const active7d = requireNonnegativeInteger(
    cohort.active7d,
    `${path}.active7d`,
    'active7d users',
  );
  const active30d = requireNonnegativeInteger(
    cohort.active30d,
    `${path}.active30d`,
    'active30d users',
  );
  if (active7d > active30d) {
    invalidSchemaFour(
      `${path}.active7d`,
      'active7d weekly users cannot exceed active30d monthly users',
    );
  }
  if (active30d > users) {
    invalidSchemaFour(
      `${path}.active30d`,
      'active30d monthly users cannot exceed cohort users',
    );
  }
  for (const field of [
    'loyalty',
    'satisfaction',
    'awareness',
    'switchingFriction',
  ] as const) {
    requireUnitInterval(cohort[field], `${path}.${field}`, field);
  }
  requireUsage(
    cohort.usage,
    `${path}.usage`,
    rules?.demand.maximumTailShape,
    rules?.population.segments.find(
      (candidate) => candidate.segmentId === cohort.segmentId,
    )?.usage,
  );

  const bucketDays = new Set<number>();
  const activityBuckets = requireArray(
    cohort.activityBuckets,
    `${path}.activityBuckets`,
    'activity buckets',
  );
  if (
    rules &&
    activityBuckets.length > rules.retention.activity.maximumBuckets
  ) {
    invalidSchemaFour(
      `${path}.activityBuckets`,
      `activity bucket count exceeds the resolved maximum ${rules.retention.activity.maximumBuckets}`,
    );
  }
  for (const [index, candidate] of activityBuckets.entries()) {
    const bucketPath = `${path}.activityBuckets[${index}]`;
    const bucket = requireRecord(candidate, bucketPath, 'activity bucket');
    const day = requireNonnegativeInteger(
      bucket.day,
      `${bucketPath}.day`,
      'activity bucket day',
    );
    if (bucketDays.has(day)) {
      invalidSchemaFour(`${bucketPath}.day`, 'activity bucket days must be unique');
    }
    bucketDays.add(day);
    const bucketUsers = requireNonnegativeInteger(
      bucket.users,
      `${bucketPath}.users`,
      'activity bucket users',
    );
    if (bucketUsers > users) {
      invalidSchemaFour(
        `${bucketPath}.users`,
        'activity bucket users cannot exceed cohort users',
      );
    }
  }
  return cohort;
}

function requireSubscriptionPlan(
  value: unknown,
  path: string,
  actorId: string,
  modelIds: ReadonlySet<string>,
  plans: Map<string, PlanReference>,
  availableDataPolicyIds: readonly string[],
): Record<string, unknown> {
  const plan = requireRecord(value, path, 'subscription plan');
  const id = requireNonemptyString(plan.id, `${path}.id`, 'subscription plan ID');
  if (plans.has(id)) {
    invalidSchemaFour(`${path}.id`, 'subscription plan IDs must be unique; duplicate ID found');
  }
  if (plan.actorId !== actorId) {
    invalidSchemaFour(`${path}.actorId`, 'subscription plan actor reference must match its owner');
  }
  const modelId = requireNonemptyString(
    plan.modelId,
    `${path}.modelId`,
    'subscription plan model reference',
  );
  if (!modelIds.has(modelId)) {
    invalidSchemaFour(`${path}.modelId`, 'subscription plan model reference is unknown for this actor');
  }
  const segmentId = requireKnownValue(
    plan.segmentId,
    USER_SEGMENTS,
    `${path}.segmentId`,
    'subscription plan segment',
  );
  requireKnownValue(
    plan.kind,
    SUBSCRIPTION_KINDS,
    `${path}.kind`,
    'subscription plan kind',
  );
  for (const field of [
    'pricePerMonth',
    'includedTokens',
    'overagePrice',
  ] as const) {
    requireFiniteNonnegative(plan[field], `${path}.${field}`, field);
  }
  const startsDay = requirePositiveInteger(
    plan.startsDay,
    `${path}.startsDay`,
    'subscription plan start day',
  );
  const durationDays = requirePositiveInteger(
    plan.durationDays,
    `${path}.durationDays`,
    'subscription plan duration',
  );
  const expiresDay = requirePositiveInteger(
    plan.expiresDay,
    `${path}.expiresDay`,
    'subscription plan expiry',
  );
  if (startsDay + durationDays - 1 !== expiresDay) {
    invalidSchemaFour(
      `${path}.expiresDay`,
      'subscription plan expiry must equal the inclusive end of its term',
    );
  }
  requireNonemptyString(
    plan.dataPolicyId,
    `${path}.dataPolicyId`,
    'subscription plan data policy reference',
  );
  const typedPlan = plan as unknown as SubscriptionPlan;
  const validation = createSubscriptionPlanValidator().validate(typedPlan, {
    actorId,
    servingModelIds: [...modelIds],
    availableDataPolicyIds,
  });
  if (!validation.valid) {
    const issue = validation.issues[0]!;
    invalidSchemaFour(
      `${path}.${issue.path}`,
      issue.message,
    );
  }
  plans.set(id, { actorId, modelId, segmentId, plan: typedPlan });
  return plan;
}

function requireCorpus(
  actor: Record<string, unknown>,
  path: string,
  actorId: string,
  rules?: Ruleset['dataEconomy']['corpusQuality'],
): ReadonlySet<string> {
  const corpusPath = `${path}.corpus`;
  const corpus = requireRecord(actor.corpus, corpusPath, 'actor corpus');
  if (corpus.labId !== actorId) {
    invalidSchemaFour(`${corpusPath}.labId`, 'corpus lab reference must match its actor');
  }
  const policy = requireRecord(
    corpus.policy,
    `${corpusPath}.policy`,
    'data policy',
  );
  requireNonemptyString(policy.id, `${corpusPath}.policy.id`, 'data policy ID');
  requireKnownValue(
    policy.retention,
    DATA_RETENTIONS,
    `${corpusPath}.policy.retention`,
    'data retention',
  );

  const sourceIds = new Set<string>();
  for (const [index, candidate] of requireArray(
    corpus.slices,
    `${corpusPath}.slices`,
    'corpus slices',
  ).entries()) {
    const slicePath = `${corpusPath}.slices[${index}]`;
    const slice = requireRecord(candidate, slicePath, 'corpus slice');
    const sourceId = requireNonemptyString(
      slice.sourceId,
      `${slicePath}.sourceId`,
      'corpus source ID',
    );
    if (sourceIds.has(sourceId)) {
      invalidSchemaFour(`${slicePath}.sourceId`, 'corpus source IDs must be unique; duplicate source ID found');
    }
    sourceIds.add(sourceId);
    requireKnownValue(
      slice.provenance,
      DATA_PROVENANCES,
      `${slicePath}.provenance`,
      'corpus provenance',
    );
    requireKnownValue(
      slice.domain,
      DATA_DOMAINS,
      `${slicePath}.domain`,
      'corpus domain',
    );
    requireFinitePositive(slice.tokensB, `${slicePath}.tokensB`, 'corpus tokens');
    const quality = requireFinitePositive(
      slice.quality,
      `${slicePath}.quality`,
      'corpus quality',
    );
    if (rules && quality > rules.maximumQuality) {
      invalidSchemaFour(
        `${slicePath}.quality`,
        `corpus quality exceeds the resolved rules maximum ${rules.maximumQuality}`,
      );
    }
    requireUnitInterval(slice.freshness, `${slicePath}.freshness`, 'corpus freshness');
    requireUnitInterval(
      slice.consentQuality,
      `${slicePath}.consentQuality`,
      'corpus consent quality',
    );
  }
  return sourceIds;
}

function requireCorpusSelection(
  actor: Record<string, unknown>,
  path: string,
  sourceIds: ReadonlySet<string>,
  maximumCurationStrength = 1,
): readonly string[] {
  const selectionPath = `${path}.corpusSelection`;
  const selection = requireRecord(
    actor.corpusSelection,
    selectionPath,
    'corpus selection',
  );
  const selectedIds = requireArray(
    selection.selectedSourceIds,
    `${selectionPath}.selectedSourceIds`,
    'selected corpus source IDs',
  );
  const selected = new Set<string>();
  for (const [index, value] of selectedIds.entries()) {
    const sourcePath = `${selectionPath}.selectedSourceIds[${index}]`;
    const sourceId = requireNonemptyString(value, sourcePath, 'selected source ID');
    if (!sourceIds.has(sourceId)) {
      invalidSchemaFour(sourcePath, 'corpus selection must reference an owned source');
    }
    if (selected.has(sourceId)) {
      invalidSchemaFour(sourcePath, 'corpus selection IDs must be unique; duplicate selection found');
    }
    selected.add(sourceId);
  }
  const curationStrength = requireUnitInterval(
    selection.curationStrength,
    `${selectionPath}.curationStrength`,
    'corpus curation strength',
  );
  if (curationStrength > maximumCurationStrength) {
    invalidSchemaFour(
      `${selectionPath}.curationStrength`,
      `corpus curation exceeds the resolved rules maximum ${maximumCurationStrength}`,
    );
  }
  return [...selected];
}

function requireLatestCorpusQuality(
  actor: Record<string, unknown>,
  path: string,
  actorId: string,
  sourceIds: ReadonlySet<string>,
  selection: readonly string[],
  corpusQualityRules?: Ruleset['dataEconomy']['corpusQuality'],
): void {
  if (actor.latestCorpusQuality === undefined) return;
  const qualityPath = `${path}.latestCorpusQuality`;
  const quality = requireRecord(
    actor.latestCorpusQuality,
    qualityPath,
    'latest corpus quality',
  );
  if (quality.labId !== actorId) {
    invalidSchemaFour(`${qualityPath}.labId`, 'latest corpus quality must belong to its actor');
  }
  const selected = new Set<string>();
  for (const [index, value] of requireArray(
    quality.selectedSourceIds,
    `${qualityPath}.selectedSourceIds`,
    'latest selected source IDs',
  ).entries()) {
    const sourcePath = `${qualityPath}.selectedSourceIds[${index}]`;
    const sourceId = requireNonemptyString(value, sourcePath, 'latest selected source ID');
    if (selected.has(sourceId)) {
      invalidSchemaFour(sourcePath, 'latest selected source IDs must be unique');
    }
    if (!sourceIds.has(sourceId)) {
      invalidSchemaFour(sourcePath, 'latest corpus quality references an unknown source');
    }
    selected.add(sourceId);
  }

  const totalTokensB = requireFiniteNonnegative(
    quality.totalTokensB,
    `${qualityPath}.totalTokensB`,
    'total corpus tokens',
  );
  const realTokensB = requireFiniteNonnegative(
    quality.realTokensB,
    `${qualityPath}.realTokensB`,
    'real corpus tokens',
  );
  const syntheticTokensB = requireFiniteNonnegative(
    quality.syntheticTokensB,
    `${qualityPath}.syntheticTokensB`,
    'synthetic corpus tokens',
  );
  const usableTokensB = requireFiniteNonnegative(
    quality.usableTokensB,
    `${qualityPath}.usableTokensB`,
    'usable corpus tokens',
  );
  const tolerance = Math.max(1, totalTokensB) * 1e-9;
  if (Math.abs(realTokensB + syntheticTokensB - totalTokensB) > tolerance) {
    invalidSchemaFour(
      `${qualityPath}.totalTokensB`,
      'total corpus tokens must equal real plus synthetic tokens',
    );
  }
  if (usableTokensB > totalTokensB + tolerance) {
    invalidSchemaFour(
      `${qualityPath}.usableTokensB`,
      'usable corpus tokens cannot exceed total corpus tokens',
    );
  }
  const baseQuality = requireFiniteNonnegative(
    quality.baseQuality,
    `${qualityPath}.baseQuality`,
    'base corpus quality',
  );
  const usableQuality = requireFiniteNonnegative(
    quality.usableQuality,
    `${qualityPath}.usableQuality`,
    'usable corpus quality',
  );
  if (usableQuality > baseQuality + 1e-9) {
    invalidSchemaFour(
      `${qualityPath}.usableQuality`,
      'usable corpus quality cannot exceed base corpus quality',
    );
  }
  if (
    corpusQualityRules &&
    (baseQuality > corpusQualityRules.maximumQuality ||
      usableQuality > corpusQualityRules.maximumQuality)
  ) {
    invalidSchemaFour(
      `${qualityPath}.baseQuality`,
      `stored corpus quality exceeds the resolved rules maximum ${corpusQualityRules.maximumQuality}`,
    );
  }
  for (const field of ['freshness', 'consentQuality', 'collapseRisk'] as const) {
    requireUnitInterval(quality[field], `${qualityPath}.${field}`, field);
  }
  for (const [index, candidate] of requireArray(
    quality.reasons,
    `${qualityPath}.reasons`,
    'corpus quality reasons',
  ).entries()) {
    const reasonPath = `${qualityPath}.reasons[${index}]`;
    const reason = requireRecord(candidate, reasonPath, 'corpus quality reason');
    requireNonemptyString(reason.code, `${reasonPath}.code`, 'quality reason code');
    requireNonemptyString(
      reason.message,
      `${reasonPath}.message`,
      'quality reason message',
    );
    requireUnitInterval(
      reason.appliedFactor,
      `${reasonPath}.appliedFactor`,
      'quality reason factor',
    );
  }

  if (
    corpusQualityRules &&
    JSON.stringify([...selected].sort()) !==
      JSON.stringify([...selection].sort())
  ) {
    invalidSchemaFour(
      `${qualityPath}.selectedSourceIds`,
      'latest corpus quality selection must match the durable corpus selection',
    );
  }

  if (corpusQualityRules) {
    const corpus = actor.corpus as DataCorpus;
    const durableSelection = actor.corpusSelection as {
      readonly curationStrength: number;
    };
    const expected = createCorpusQualityModel().evaluate({
      corpus,
      selectedSourceIds: selection,
      curationStrength: durableSelection.curationStrength,
      rules: corpusQualityRules,
    });
    const actualCanonical = JSON.stringify(
      canonicalValue(quality, new WeakSet()),
    );
    const expectedCanonical = JSON.stringify(
      canonicalValue(expected, new WeakSet()),
    );
    if (actualCanonical !== expectedCanonical) {
      invalidSchemaFour(
        qualityPath,
        'latest corpus quality must reconcile with the selected owned slices and versioned rules',
      );
    }
  }
}

function requireSyntheticPrograms(
  actor: Record<string, unknown>,
  path: string,
  actorId: string,
  modelIds: ReadonlySet<string>,
  limits?: Ruleset['dataEconomy']['limits'],
): readonly string[] {
  const programIds = new Set<string>();
  for (const [index, candidate] of requireArray(
    actor.syntheticPrograms,
    `${path}.syntheticPrograms`,
    'synthetic programs',
  ).entries()) {
    const programPath = `${path}.syntheticPrograms[${index}]`;
    const program = requireRecord(candidate, programPath, 'synthetic program');
    const id = requireNonemptyString(
      program.id,
      `${programPath}.id`,
      'synthetic program ID',
    );
    if (programIds.has(id)) {
      invalidSchemaFour(`${programPath}.id`, 'synthetic program IDs must be unique; duplicate ID found');
    }
    programIds.add(id);
    const generatorModelId = requireNonemptyString(
      program.generatorModelId,
      `${programPath}.generatorModelId`,
      'synthetic generator model reference',
    );
    if (!modelIds.has(generatorModelId)) {
      invalidSchemaFour(
        `${programPath}.generatorModelId`,
        'synthetic generator model reference is unknown for this actor',
      );
    }
    requireFinitePositive(
      program.computePerDay,
      `${programPath}.computePerDay`,
      'synthetic compute per day',
    );
    requireFiniteNonnegative(
      program.cashPerDay,
      `${programPath}.cashPerDay`,
      'synthetic cash per day',
    );
    if (program.curationProgramId !== undefined) {
      requireNonemptyString(
        program.curationProgramId,
        `${programPath}.curationProgramId`,
        'curation program reference',
      );
    }
  }
  if (
    limits &&
    programIds.size > limits.maximumActiveSyntheticPrograms
  ) {
    invalidSchemaFour(
      `${path}.syntheticPrograms`,
      `active synthetic program count exceeds the resolved maximum ${limits.maximumActiveSyntheticPrograms}`,
    );
  }
  requireFreshSequence(
    actor.nextSyntheticProgramSequence,
    [...programIds],
    `${actorId}-synthetic-`,
    `${path}.nextSyntheticProgramSequence`,
    'synthetic program',
  );
  return [...programIds];
}

function requirePriceChangeReferences(
  actor: Record<string, unknown>,
  path: string,
  actorId: string,
  modelIds: ReadonlySet<string>,
  plans: ReadonlyMap<string, PlanReference>,
): void {
  const predecessorIds = new Set<string>();
  const changedSlotDays = new Set<string>();
  for (const [index, candidate] of requireArray(
    actor.subscriptionPriceChanges,
    `${path}.subscriptionPriceChanges`,
    'subscription price changes',
  ).entries()) {
    const factPath = `${path}.subscriptionPriceChanges[${index}]`;
    const fact = requireRecord(candidate, factPath, 'subscription price change');
    if (fact.actorId !== actorId) {
      invalidSchemaFour(`${factPath}.actorId`, 'price change actor reference must match its owner');
    }
    const modelId = requireNonemptyString(
      fact.modelId,
      `${factPath}.modelId`,
      'price change model reference',
    );
    if (!modelIds.has(modelId)) {
      invalidSchemaFour(`${factPath}.modelId`, 'price change model reference is unknown');
    }
    const segmentId = requireKnownValue(
      fact.segmentId,
      USER_SEGMENTS,
      `${factPath}.segmentId`,
      'price change segment',
    );
    const referencedPlans: SubscriptionPlan[] = [];
    for (const field of [
      'previousSubscriptionPlanId',
      'currentSubscriptionPlanId',
    ] as const) {
      const planId = requireNonemptyString(
        fact[field],
        `${factPath}.${field}`,
        'price change plan reference',
      );
      const plan = plans.get(planId);
      if (
        !plan ||
        plan.actorId !== actorId ||
        plan.modelId !== modelId ||
        plan.segmentId !== segmentId
      ) {
        invalidSchemaFour(
          `${factPath}.${field}`,
          'price change plan reference does not match this actor, model, and segment',
        );
      }
      referencedPlans.push(plan.plan);
    }
    const previousPlan = referencedPlans[0]!;
    const currentPlan = referencedPlans[1]!;
    if (predecessorIds.has(previousPlan.id)) {
      invalidSchemaFour(
        `${factPath}.previousSubscriptionPlanId`,
        'one subscription plan can be superseded only once',
      );
    }
    predecessorIds.add(previousPlan.id);
    const effectiveDay = requirePositiveInteger(
      fact.effectiveDay,
      `${factPath}.effectiveDay`,
      'price change effective day',
    );
    if (effectiveDay !== currentPlan.startsDay) {
      invalidSchemaFour(
        `${factPath}.effectiveDay`,
        'price change effective day must match the successor plan start day',
      );
    }
    const slotDay = [
      modelId,
      segmentId,
      currentPlan.kind,
      effectiveDay,
    ].join('\u0000');
    if (changedSlotDays.has(slotDay)) {
      invalidSchemaFour(
        `${factPath}.effectiveDay`,
        'one commercial slot can change only once on an effective day',
      );
    }
    changedSlotDays.add(slotDay);
    const expected = createSubscriptionPriceChangeFact({
      previousPlan,
      currentPlan,
      effectiveDay,
    });
    for (const field of [
      'previousPricePerMonth',
      'currentPricePerMonth',
      'absolutePriceChange',
      'fractionalPriceChange',
      'previousOveragePrice',
      'currentOveragePrice',
    ] as const satisfies readonly (keyof SubscriptionPriceChangeFact)[]) {
      const actual = fact[field];
      if (
        typeof actual !== 'number' ||
        !Number.isFinite(actual) ||
        actual !== expected[field]
      ) {
        invalidSchemaFour(
          `${factPath}.${field}`,
          `price change ${field} must be finite and match the referenced plan terms`,
        );
      }
    }
  }
}

function requireUserDataState(
  state: Record<string, unknown>,
  rules: Ruleset,
): void {
  const userMarket = requireRecord(
    state.userMarket,
    'state.userMarket',
    'schema 4 user market',
  );
  const populationValues = requireArray(
    userMarket.segmentPopulations,
    'state.userMarket.segmentPopulations',
    'schema 4 user market segment populations',
  );
  const seenSegments = new Set<string>();
  const populationRules = new Map(
    rules.users.population.segments.map((entry) => [entry.segmentId, entry]),
  );
  const populations = populationValues.map((population, index) => {
    const row = requireRecord(
      population,
      `state.userMarket.segmentPopulations[${index}]`,
      'segment population',
    );
    return requireSegmentPopulation(
      row,
      `state.userMarket.segmentPopulations[${index}]`,
      seenSegments,
      rules.users.enabled
        ? populationRules.get(row.segmentId as never)
        : undefined,
    );
  });
  if (
    rules.users.enabled &&
    (seenSegments.size !== populationRules.size ||
      [...populationRules.keys()].some((segment) => !seenSegments.has(segment)))
  ) {
    invalidSchemaFour(
      'state.userMarket.segmentPopulations',
      'segment populations must match the resolved rules segment registry',
    );
  }
  const cohortValues = requireArray(
    userMarket.cohorts,
    'state.userMarket.cohorts',
    'schema 4 user market cohorts',
  );
  const seenCohortIds = new Set<string>();
  const cohorts = cohortValues.map((cohort, index) =>
    requireCohort(
      cohort,
      `state.userMarket.cohorts[${index}]`,
      seenCohortIds,
      rules.users.enabled ? rules.users : undefined,
    ),
  );
  if (
    !isPositiveSequence(userMarket.maximumCohorts) ||
    cohortValues.length > userMarket.maximumCohorts
  ) {
    invalidSchemaFour(
      'state.userMarket.maximumCohorts',
      'schema 4 user market has an invalid maximum cohort count',
    );
  }
  if (
    rules.users.enabled &&
    userMarket.maximumCohorts !== rules.users.population.maximumCohorts
  ) {
    invalidSchemaFour(
      'state.userMarket.maximumCohorts',
      `maximum cohort count must equal the resolved rules maximum ${rules.users.population.maximumCohorts}`,
    );
  }
  requireFreshSequence(
    userMarket.nextCohortSequence,
    [...seenCohortIds],
    'cohort-',
    'state.userMarket.nextCohortSequence',
    'cohort',
  );

  const knownActors = actorReferences(state);
  const dataEconomy = requireRecord(
    state.dataEconomy,
    'state.dataEconomy',
    'schema 4 data economy',
  );
  const actorValues = requireArray(
    dataEconomy.actors,
    'state.dataEconomy.actors',
    'schema 4 data economy actors',
  );
  const actorRows: {
    readonly actor: Record<string, unknown>;
    readonly actorId: string;
    readonly path: string;
    readonly reference: ActorReference;
  }[] = [];
  const dataActorsById = new Map<string, Record<string, unknown>>();
  const dataActorReferences = new Map<string, ActorReference>();
  for (const [index, candidate] of actorValues.entries()) {
    const path = `state.dataEconomy.actors[${index}]`;
    const actor = requireRecord(candidate, path, 'data-economy actor');
    const actorId = requireNonemptyString(
      actor.actorId,
      `${path}.actorId`,
      'data-economy actor ID',
    );
    if (dataActorsById.has(actorId)) {
      invalidSchemaFour(`${path}.actorId`, 'data-economy actor IDs must be unique; duplicate actor ID found');
    }
    const reference = knownActors.get(actorId) ?? {
      modelIds: new Set(
        requireArray(
          actor.subscriptionPlans,
          `${path}.subscriptionPlans`,
          'historical actor subscription plans',
        ).flatMap((candidate, planIndex) => {
          const planPath = `${path}.subscriptionPlans[${planIndex}]`;
          const plan = requireRecord(candidate, planPath, 'subscription plan');
          return [
            requireNonemptyString(
              plan.modelId,
              `${planPath}.modelId`,
              'historical actor model reference',
            ),
          ];
        }),
      ),
    };
    dataActorsById.set(actorId, actor);
    dataActorReferences.set(actorId, reference);
    actorRows.push({ actor, actorId, path, reference });
  }
  const expectedDataActors = new Set(knownActors.keys());
  if (
    rules.dataEconomy.enabled &&
    (dataActorsById.size !== expectedDataActors.size ||
      dataActorsById.size > rules.dataEconomy.limits.maximumDataActors ||
      [...dataActorsById.keys()].some((actorId) => !expectedDataActors.has(actorId)) ||
      [...expectedDataActors].some((actorId) => !dataActorsById.has(actorId)))
  ) {
    const invalidRow = actorRows.find(
      (row) => !expectedDataActors.has(row.actorId),
    );
    invalidSchemaFour(
      invalidRow ? `${invalidRow.path}.actorId` : 'state.dataEconomy.actors',
      'data-economy actors must exactly match the bounded current game actor registry',
    );
  }

  const plans = new Map<string, PlanReference>();
  for (const row of actorRows) {
    const planValues = requireArray(
      row.actor.subscriptionPlans,
      `${row.path}.subscriptionPlans`,
      'subscription plans',
    );
    const corpus = requireRecord(
      row.actor.corpus,
      `${row.path}.corpus`,
      'actor corpus',
    );
    const policy = requireRecord(
      corpus.policy,
      `${row.path}.corpus.policy`,
      'data policy',
    );
    const policyId = requireNonemptyString(
      policy.id,
      `${row.path}.corpus.policy.id`,
      'data policy ID',
    );
    if (
      rules.dataEconomy.enabled &&
      policyId !== `${row.actorId}-${String(policy.retention)}`
    ) {
      invalidSchemaFour(
        `${row.path}.corpus.policy.id`,
        'data policy ID must match its actor and retention mode',
      );
    }
    const availableDataPolicyIds = rules.dataEconomy.enabled
      ? [...DATA_RETENTIONS].map(
          (retention) => `${row.actorId}-${retention}`,
        )
      : [
          policyId,
          ...planValues.flatMap((candidate) => {
            if (
              !isRecord(candidate) ||
              typeof candidate.dataPolicyId !== 'string'
            ) {
              return [];
            }
            return [candidate.dataPolicyId];
          }),
        ];
    if (
      rules.dataEconomy.enabled &&
      planValues.length > rules.dataEconomy.limits.maximumSubscriptionPlans
    ) {
      invalidSchemaFour(
        `${row.path}.subscriptionPlans`,
        `subscription plan count exceeds the resolved maximum ${rules.dataEconomy.limits.maximumSubscriptionPlans}`,
      );
    }
    const priceChanges = requireArray(
      row.actor.subscriptionPriceChanges,
      `${row.path}.subscriptionPriceChanges`,
      'subscription price changes',
    );
    if (
      rules.dataEconomy.enabled &&
      priceChanges.length >
        rules.dataEconomy.limits.maximumSubscriptionPriceChanges
    ) {
      invalidSchemaFour(
        `${row.path}.subscriptionPriceChanges`,
        `subscription price-change count exceeds the resolved maximum ${rules.dataEconomy.limits.maximumSubscriptionPriceChanges}`,
      );
    }
    const actorPlanIds: string[] = [];
    for (const [index, candidate] of planValues.entries()) {
      const plan = requireSubscriptionPlan(
        candidate,
        `${row.path}.subscriptionPlans[${index}]`,
        row.actorId,
        row.reference.modelIds,
        plans,
        [...new Set(availableDataPolicyIds)],
      );
      actorPlanIds.push(plan.id as string);
    }
    requireFreshSequence(
      row.actor.nextSubscriptionPlanSequence,
      actorPlanIds,
      `${row.actorId}-subscription-`,
      `${row.path}.nextSubscriptionPlanSequence`,
      'subscription plan',
    );
    const sourceIds = requireCorpus(
      row.actor,
      row.path,
      row.actorId,
      rules.dataEconomy.enabled
        ? rules.dataEconomy.corpusQuality
        : undefined,
    );
    if (
      rules.dataEconomy.enabled &&
      sourceIds.size > rules.dataEconomy.limits.maximumCorpusSlices
    ) {
      invalidSchemaFour(
        `${row.path}.corpus.slices`,
        `corpus slice count exceeds the resolved maximum ${rules.dataEconomy.limits.maximumCorpusSlices}`,
      );
    }
    const selection = requireCorpusSelection(
      row.actor,
      row.path,
      sourceIds,
      rules.dataEconomy.enabled
        ? rules.dataEconomy.synthetic.maximumCurationStrength
        : 1,
    );
    requireLatestCorpusQuality(
      row.actor,
      row.path,
      row.actorId,
      sourceIds,
      selection,
      rules.dataEconomy.enabled
        ? rules.dataEconomy.corpusQuality
        : undefined,
    );
    requireSyntheticPrograms(
      row.actor,
      row.path,
      row.actorId,
      row.reference.modelIds,
      rules.dataEconomy.enabled ? rules.dataEconomy.limits : undefined,
    );
    if (rules.dataEconomy.enabled) {
      const syntheticSlices = [...sourceIds].filter((sourceId) =>
        sourceId.startsWith('synthetic:'),
      ).length;
      if (
        syntheticSlices >
        rules.dataEconomy.limits.maximumSyntheticCorpusSlices
      ) {
        invalidSchemaFour(
          `${row.path}.corpus.slices`,
          `synthetic corpus slice count exceeds the resolved maximum ${rules.dataEconomy.limits.maximumSyntheticCorpusSlices}`,
        );
      }
    }
  }
  for (const row of actorRows) {
    requirePriceChangeReferences(
      row.actor,
      row.path,
      row.actorId,
      row.reference.modelIds,
      plans,
    );
  }

  const assignedBySegment = new Map<string, number>();
  for (const [index, cohort] of cohorts.entries()) {
    const path = `state.userMarket.cohorts[${index}]`;
    const labId = cohort.labId as string;
    const actor = knownActors.get(labId) ?? dataActorReferences.get(labId);
    if (!actor || !dataActorsById.has(labId)) {
      invalidSchemaFour(`${path}.labId`, 'cohort lab actor reference is unknown');
    }
    const modelId = cohort.modelId as string;
    if (!actor.modelIds.has(modelId)) {
      invalidSchemaFour(`${path}.modelId`, 'cohort model reference is unknown for its actor');
    }
    const planId = cohort.subscriptionPlanId as string;
    const plan = plans.get(planId);
    if (
      !plan ||
      plan.actorId !== labId ||
      plan.modelId !== modelId ||
      plan.segmentId !== cohort.segmentId
    ) {
      invalidSchemaFour(
        `${path}.subscriptionPlanId`,
        'cohort subscription plan reference does not match its actor, model, and segment',
      );
    }
    const segmentId = cohort.segmentId as string;
    if (!seenSegments.has(segmentId)) {
      invalidSchemaFour(`${path}.segmentId`, 'cohort segment has no population record');
    }
    assignedBySegment.set(
      segmentId,
      (assignedBySegment.get(segmentId) ?? 0) + (cohort.users as number),
    );
  }
  for (const [index, population] of populations.entries()) {
    const path = `state.userMarket.segmentPopulations[${index}]`;
    const assigned = assignedBySegment.get(population.segmentId as string) ?? 0;
    const unallocated = population.unallocatedUsers as number;
    const total = population.totalUsers as number;
    if (assigned + unallocated !== total) {
      invalidSchemaFour(
        path,
        `population conservation failed: assigned ${assigned} plus unallocated ${unallocated} must equal total ${total}`,
      );
    }
  }
}

function inferredNextTrainingRunSequence(actor: Record<string, unknown>): number {
  const sequences: number[] = [];
  if (Array.isArray(actor.trainingRuns)) {
    for (const run of actor.trainingRuns) {
      if (isRecord(run) && isPositiveSequence(run.runSequence)) {
        sequences.push(run.runSequence);
      }
    }
  }
  if (Array.isArray(actor.models)) {
    for (const model of actor.models) {
      if (!isRecord(model) || !isRecord(model.identity)) continue;
      const provenance = model.identity.provenance;
      if (isRecord(provenance) && isPositiveSequence(provenance.runSequence)) {
        sequences.push(provenance.runSequence);
      }
    }
  }
  return Math.max(1, ...sequences.map((sequence) => sequence + 1));
}

function schemaVersionOf(input: unknown): number {
  if (!isRecord(input) || !Object.hasOwn(input, 'schemaVersion')) return 0;
  const version = input.schemaVersion;
  if (!Number.isSafeInteger(version) || (version as number) < 0) {
    throw new SaveMigrationError(
      0,
      SAVE_SCHEMA_VERSION,
      `invalid schema version ${String(version)}`,
    );
  }
  return version as number;
}

/**
 * Run a linear save-migration chain against a private clone. A migration can
 * mutate its working value, but it cannot mutate the caller's source value.
 */
export class SaveMigrationRegistry {
  readonly #targetSchemaVersion: number;
  readonly #migrations: ReadonlyMap<number, SaveMigration>;

  constructor(targetSchemaVersion: number, migrations: readonly SaveMigration[]) {
    if (!Number.isSafeInteger(targetSchemaVersion) || targetSchemaVersion < 0) {
      throw new Error(`Invalid target save schema ${targetSchemaVersion}.`);
    }

    const bySource = new Map<number, SaveMigration>();
    for (const migration of migrations) {
      if (bySource.has(migration.from)) {
        throw new Error(`Duplicate save migration from schema ${migration.from}.`);
      }
      if (migration.to !== migration.from + 1) {
        throw new Error(
          `Save migration must advance one schema: ${migration.from} -> ${migration.to}.`,
        );
      }
      bySource.set(migration.from, migration);
    }

    this.#targetSchemaVersion = targetSchemaVersion;
    this.#migrations = bySource;
  }

  migrate(source: unknown): unknown {
    const sourceVersion = schemaVersionOf(source);
    if (sourceVersion > this.#targetSchemaVersion) {
      throw new SaveMigrationError(
        sourceVersion,
        this.#targetSchemaVersion,
        `newer save schema ${sourceVersion} is not supported`,
      );
    }

    let working: unknown;
    try {
      working = clone(source);
    } catch (cause) {
      throw new SaveMigrationError(
        sourceVersion,
        this.#targetSchemaVersion,
        'source value could not be cloned',
        { cause },
      );
    }

    let version = sourceVersion;
    while (version < this.#targetSchemaVersion) {
      const migration = this.#migrations.get(version);
      if (!migration) {
        throw new SaveMigrationError(
          version,
          this.#targetSchemaVersion,
          `missing migration from schema ${version}`,
        );
      }

      try {
        working = migration.migrate(working);
      } catch (cause) {
        const detail = cause instanceof Error ? cause.message : String(cause);
        throw new SaveMigrationError(version, migration.to, detail, { cause });
      }

      const migratedVersion = schemaVersionOf(working);
      if (migratedVersion !== migration.to) {
        throw new SaveMigrationError(
          version,
          migration.to,
          `migration returned schema ${migratedVersion}`,
        );
      }
      version = migration.to;
    }

    return working;
  }
}

const V030_TO_SCHEMA_ONE: SaveMigration = {
  from: 0,
  to: 1,
  migrate(input) {
    if (!isRecord(input) || !isRecord(input.state)) {
      throw new Error('legacy v0.3.0 save is missing its game state');
    }

    const { state, ...presentation } = input;
    return {
      schemaVersion: 1,
      gameVersion: LEGACY_V030_GAME_VERSION,
      createdAtIso: LEGACY_SAVE_CREATED_AT_ISO,
      state,
      presentation,
    };
  },
};

const SCHEMA_ONE_TO_TWO: SaveMigration = {
  from: 1,
  to: 2,
  migrate(input) {
    if (!isRecord(input) || !isRecord(input.state)) {
      throw new Error('schema 1 save is missing its game state');
    }
    return {
      ...input,
      schemaVersion: 2,
      state: {
        ...input.state,
        rulesetId: LEGACY_V031_RULESET_ID,
        difficultyId: DEFAULT_DIFFICULTY_ID,
      },
    };
  },
};

const SCHEMA_TWO_TO_THREE: SaveMigration = {
  from: 2,
  to: 3,
  migrate(input) {
    if (!isRecord(input) || !isRecord(input.state)) {
      throw new Error('schema 2 save is missing its game state');
    }
    const state = input.state;
    const rivals = Array.isArray(state.rivals)
      ? state.rivals.map((rival) => {
          if (!isRecord(rival)) return rival;
          return {
            ...rival,
            nextTrainingRunSequence: inferredNextTrainingRunSequence(rival),
          };
        })
      : state.rivals;
    return {
      ...input,
      schemaVersion: 3,
      state: {
        ...state,
        nextTrainingRunSequence: inferredNextTrainingRunSequence(state),
        rivals,
      },
    };
  },
};

const SCHEMA_THREE_TO_FOUR: SaveMigration = {
  from: 3,
  to: 4,
  migrate(input) {
    if (!isRecord(input) || !isRecord(input.state)) {
      throw new Error('schema 3 save is missing its game state');
    }
    return {
      ...input,
      schemaVersion: 4,
      state: {
        ...input.state,
        userMarket: inertUserMarket(),
        dataEconomy: { actors: [] },
      },
    };
  },
};

const SCHEMA_FOUR_TO_FIVE: SaveMigration = {
  from: 4,
  to: 5,
  migrate(input) {
    if (!isRecord(input) || !isRecord(input.state)) {
      throw new Error('schema 4 save is missing its game state');
    }
    migrateSchemaFourStateToFive(input.state);
    return { ...input, schemaVersion: 5 };
  },
};

const DEFAULT_SAVE_MIGRATIONS = new SaveMigrationRegistry(
  SAVE_SCHEMA_VERSION,
  [
    V030_TO_SCHEMA_ONE,
    SCHEMA_ONE_TO_TWO,
    SCHEMA_TWO_TO_THREE,
    SCHEMA_THREE_TO_FOUR,
    SCHEMA_FOUR_TO_FIVE,
  ],
);

function currentEnvelope(input: unknown): SaveEnvelope {
  if (!isRecord(input)) {
    throw new SaveMigrationError(0, SAVE_SCHEMA_VERSION, 'save must be an object');
  }
  if (input.schemaVersion !== SAVE_SCHEMA_VERSION) {
    throw new SaveMigrationError(
      Number(input.schemaVersion) || 0,
      SAVE_SCHEMA_VERSION,
      `expected schema ${SAVE_SCHEMA_VERSION}`,
    );
  }
  if (
    typeof input.gameVersion !== 'string' ||
    typeof input.createdAtIso !== 'string' ||
    !isRecord(input.state) ||
    !isRecord(input.presentation)
  ) {
    throw new SaveMigrationError(
      SAVE_SCHEMA_VERSION,
      SAVE_SCHEMA_VERSION,
      `schema ${SAVE_SCHEMA_VERSION} envelope is missing version, creation time, state, or presentation`,
    );
  }
  const state = input.state;
  const rules = requireValidStateIdentity(state);
  requireModelLabSequences(state);
  requireUserDataState(state, rules);
  asCurrentSchemaFiveError(() =>
    assertValidSchemaFiveResearchTalentCapitalState(state, rules),
  );
  return input as unknown as SaveEnvelope;
}

/** Create a new save. The UI adapter supplies the clock value explicitly. */
export function createSaveEnvelope<TPresentation extends SavePresentation>(
  state: GameState,
  presentation: TPresentation,
  createdAtIso: string,
): SaveEnvelope<TPresentation> {
  const rules = requireValidStateIdentity(
    state as unknown as Record<string, unknown>,
  );
  const persistedState = asCurrentSchemaFiveError(() =>
    projectStateForSchemaFive(state, rules),
  );
  requireModelLabSequences(
    persistedState as unknown as Record<string, unknown>,
  );
  requireUserDataState(
    persistedState as unknown as Record<string, unknown>,
    rules,
  );
  asCurrentSchemaFiveError(() =>
    assertValidSchemaFiveResearchTalentCapitalState(
      persistedState as unknown as Record<string, unknown>,
      rules,
    ),
  );
  return {
    schemaVersion: SAVE_SCHEMA_VERSION,
    gameVersion: GAME_VERSION,
    createdAtIso,
    state: persistedState,
    presentation: clone(presentation),
  };
}

/** Decode a current envelope or migrate an unversioned v0.3.0 store value. */
export function migrateSave(input: unknown): SaveEnvelope {
  return currentEnvelope(DEFAULT_SAVE_MIGRATIONS.migrate(input));
}

function canonicalValue(value: unknown, seen: WeakSet<object>): unknown {
  if (Array.isArray(value)) {
    if (seen.has(value)) throw new TypeError('Cannot hash a cyclic state.');
    seen.add(value);
    const result = value.map((item) => canonicalValue(item, seen));
    seen.delete(value);
    return result;
  }
  if (!isRecord(value)) return value;
  if (seen.has(value)) throw new TypeError('Cannot hash a cyclic state.');

  seen.add(value);
  const result: Record<string, unknown> = {};
  for (const key of Object.keys(value).sort()) {
    const item = value[key];
    if (item !== undefined) result[key] = canonicalValue(item, seen);
  }
  seen.delete(value);
  return result;
}

/** Stable, key-order-independent FNV-1a hash of the canonical JSON state. */
export function canonicalStateHash(state: GameState): string {
  const canonical = JSON.stringify(canonicalValue(state, new WeakSet()));
  let hash = 0xcbf29ce484222325n;
  for (let index = 0; index < canonical.length; index += 1) {
    hash ^= BigInt(canonical.charCodeAt(index));
    hash = BigInt.asUintN(64, hash * 0x100000001b3n);
  }
  return `fnv1a64:${hash.toString(16).padStart(16, '0')}`;
}
