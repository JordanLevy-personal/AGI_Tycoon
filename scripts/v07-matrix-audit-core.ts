import { basename } from 'node:path';
import { V07_RULESET_ID } from '../src/engine/core/rules';
import { autoplayArtifactName } from '../src/harness/autoplayCli';

export const V07_MATRIX_HORIZON_DAYS = 1080 as const;
export const V07_MATRIX_SEEDS = Object.freeze(
  Array.from({ length: 20 }, (_, index) => index + 1),
);
export const V07_DIFFICULTIES = [
  'founder',
  'challenger',
  'frontier',
] as const;
export const V07_MAINTAINED_POLICIES = [
  'frontier',
  'cheap',
  'open',
  'enterprise',
  'mediocre',
  'privacy-enterprise',
  'consumer-flywheel',
] as const;
export const V07_CONTROL_POLICIES = [
  'starve-inference',
  'do-nothing',
] as const;

const V07_ALL_POLICIES = [
  ...V07_MAINTAINED_POLICIES,
  ...V07_CONTROL_POLICIES,
] as const;
const V07_FUNDED_RESEARCH_POLICIES = new Set<V07MatrixPolicy>([
  'frontier',
  'cheap',
  'open',
  'enterprise',
  'privacy-enterprise',
]);
const V07_FUNDING_ONLY_POLICIES = new Set<V07MatrixPolicy>([
  'mediocre',
  'consumer-flywheel',
]);
const CROWN_ENDINGS = [
  'frontierLab',
  'efficientUtility',
  'openEcosystem',
  'trustedEnterprise',
] as const;
const NON_CROWN_ENDINGS = [
  'alsoRan',
  'operatingCollapse',
  'marketIrrelevance',
  'bankrupt',
] as const;
const ALL_ENDINGS = [...CROWN_ENDINGS, ...NON_CROWN_ENDINGS] as const;
const TARGET_CROWNS = {
  frontier: 'frontierLab',
  cheap: 'efficientUtility',
  open: 'openEcosystem',
  enterprise: 'trustedEnterprise',
  'privacy-enterprise': 'trustedEnterprise',
} as const;
const REQUIRED_OVERALL_CROWNS = 48;
const REQUIRED_DIFFICULTY_CROWNS = 12;
const QUARTER_NUMBER_FIELDS = [
  'quarter',
  'day',
  'cash',
  'revenuePerDay',
  'netPerDay',
  'benchmarkRank',
  'pricePerfRank',
  'marketShareRequested',
  'marketShareServed',
  'bestCapability',
] as const;
const FINAL_NUMBER_FIELDS = [
  'day',
  'quarter',
  'cash',
  'valuation',
  'trust',
  'hype',
  'ecosystem',
  'ownershipFraction',
  'benchmarkRank',
  'pricePerfRank',
  'marketShareRequested',
  'marketShareServed',
  'bestCapability',
  'revenuePerDay',
  'netPerDay',
  'quartersAtRank1',
] as const;
const USER_DATA_NUMBER_FIELDS = [
  'users',
  'activeToday',
  'active7d',
  'active30d',
  'acquiredUsers',
  'switchedInUsers',
  'switchedOutUsers',
  'churnedUsers',
  'corpusTokensB',
  'usableCorpusTokensB',
  'usableCorpusQuality',
  'collapseRisk',
  'retainedUserTokensB',
  'syntheticComputeConsumed',
  'syntheticCashConsumed',
  'syntheticOutputTokensB',
] as const;
const COMPUTE_NUMBER_FIELDS = [
  'spotPriceStart',
  'spotPricePeak',
  'spotPriceEnd',
  'maxLeadTimeDays',
  'minAvailableSupply',
  'shelfShortDays',
  'peakRentPerQuarter',
  'peakBacklogUnits',
  'productionStart',
  'productionEnd',
  'hyperscalerFleetStart',
  'hyperscalerFleetEnd',
  'peakHyperscalerUtilization',
  'playerOrders',
  'maxPlayerWaitDays',
] as const;
const RIVAL_OPERATION_NUMBER_FIELDS = [
  'daysWithDemand',
  'daysZeroServed',
  'daysBelowServeFloor',
  'daysBelowFloorWithHealthyCash',
  'meanServedShare',
  'peakAutoRentedGpus',
  'meanAutoRentedGpus',
  'daysAutoRenting',
  'peakRentedGpus',
  'ownedGpusStart',
  'ownedGpusEnd',
  'ordersPlaced',
  'unitsOrdered',
  'meanNetPerDay',
  'endPrice',
] as const;
const TALENT_DOMAINS = [
  'alignment',
  'architectures',
  'automation',
  'data',
  'efficiency',
  'systems',
] as const;
const V07_OPENING_TALENT_HEADCOUNT = {
  alignment: 2,
  architectures: 3,
  automation: 0,
  data: 3,
  efficiency: 0,
  systems: 0,
} as const;
const RIVAL_IDENTITIES = {
  frontiermax: { name: 'FrontierMax', strategy: 'frontier' },
  cheapmind: { name: 'CheapMind', strategy: 'cheap' },
  openforge: { name: 'OpenForge', strategy: 'open' },
  enterpriseai: { name: 'EnterpriseAI', strategy: 'enterprise' },
} as const;
const ACTOR_IDENTITIES = {
  player: { actorKind: 'player', labName: undefined, strategyId: undefined },
  frontiermax: {
    actorKind: 'rival',
    labName: 'FrontierMax',
    strategyId: 'frontier',
  },
  cheapmind: {
    actorKind: 'rival',
    labName: 'CheapMind',
    strategyId: 'cheap',
  },
  openforge: {
    actorKind: 'rival',
    labName: 'OpenForge',
    strategyId: 'open',
  },
  enterpriseai: {
    actorKind: 'rival',
    labName: 'EnterpriseAI',
    strategyId: 'enterprise',
  },
} as const;

export type V07MatrixDifficulty = (typeof V07_DIFFICULTIES)[number];
export type V07MaintainedPolicy = (typeof V07_MAINTAINED_POLICIES)[number];
export type V07ControlPolicy = (typeof V07_CONTROL_POLICIES)[number];
type V07MatrixPolicy = (typeof V07_ALL_POLICIES)[number];
type CrownEnding = (typeof CROWN_ENDINGS)[number];
type NonCrownEnding = (typeof NON_CROWN_ENDINGS)[number];
type Ending = (typeof ALL_ENDINGS)[number];
type TargetPolicy = keyof typeof TARGET_CROWNS;

export interface LoadedV07MatrixArtifact {
  readonly sourcePath: string;
  readonly fileName: string;
  readonly value: unknown;
}

export interface CrownMembershipAudit {
  readonly target: CrownEnding;
  readonly achieved: number;
  readonly total: number;
  readonly rate: number;
  readonly byDifficulty: Record<
    V07MatrixDifficulty,
    {
      readonly achieved: number;
      readonly total: number;
      readonly rate: number;
    }
  >;
}

export interface ControlOutcomeObservation {
  readonly cells: number;
  readonly primaryCounts: Partial<Record<NonCrownEnding, number>>;
  readonly minimumEndingDay: number;
  readonly maximumEndingDay: number;
  readonly minimumFinalCash: number;
  readonly maximumFinalCash: number;
}

export interface V07MatrixAudit {
  readonly schemaVersion: 1;
  readonly rulesetId: typeof V07_RULESET_ID;
  readonly horizonDays: typeof V07_MATRIX_HORIZON_DAYS;
  readonly eventsEnabled: false;
  readonly seeds: readonly number[];
  readonly difficulties: typeof V07_DIFFICULTIES;
  readonly maintainedPolicies: typeof V07_MAINTAINED_POLICIES;
  readonly controlPolicies: typeof V07_CONTROL_POLICIES;
  readonly counts: {
    readonly total: number;
    readonly maintained: number;
    readonly controls: number;
  };
  readonly crownMembership: Record<TargetPolicy, CrownMembershipAudit>;
  readonly mediocre: {
    readonly survivingCells: number;
    readonly crownlessCells: number;
  };
  readonly consumerFlywheel: {
    readonly survivingCells: number;
    readonly requiredCrown: null;
  };
  readonly privacyFlywheel: {
    readonly pairedCells: number;
    readonly flywheelHigherCorpusCells: number;
    readonly flywheelHigherRetainedDataCells: number;
    readonly flywheelSyntheticCells: number;
    readonly privacyHigherTrustCells: number;
  };
  readonly controls: {
    readonly cells: number;
    readonly byPolicy: Record<
      V07ControlPolicy,
      Record<V07MatrixDifficulty, ControlOutcomeObservation>
    >;
  };
  readonly integrity: {
    readonly anomalousRuns: 0;
    readonly rejectedActions: 0;
    readonly traceMismatches: 0;
    readonly nonFiniteValues: 0;
    readonly duplicateLifecycleEvents: 0;
  };
}

interface ValidatedRun {
  readonly raw: Record<string, unknown>;
  readonly seed: number;
  readonly policy: V07MatrixPolicy;
  readonly difficultyId: V07MatrixDifficulty;
  readonly ending: {
    readonly primary: Ending;
    readonly achieved: CrownEnding[];
  };
  readonly endingDay: number;
  readonly quarters: unknown[];
  readonly final: {
    readonly cash: number;
    readonly trust: number;
  };
  readonly userData: {
    readonly retention: string;
    readonly corpusTokensB: number;
    readonly retainedUserTokensB: number;
    readonly syntheticComputeConsumed: number;
    readonly syntheticCashConsumed: number;
    readonly syntheticOutputTokensB: number;
  };
}

interface ValidatedArtifact extends LoadedV07MatrixArtifact {
  readonly run: ValidatedRun;
}

export interface ValidatedV07Matrix {
  readonly runs: readonly Record<string, unknown>[];
  readonly maintained: readonly Record<string, unknown>[];
  readonly controls: readonly Record<string, unknown>[];
  readonly audit: V07MatrixAudit;
}

function asObject(
  value: unknown,
  path: string,
  sourcePath: string,
): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${sourcePath}: ${path} must be an object`);
  }
  return value as Record<string, unknown>;
}

function asArray(value: unknown, path: string, sourcePath: string): unknown[] {
  if (!Array.isArray(value)) {
    throw new Error(`${sourcePath}: ${path} must be an array`);
  }
  return value;
}

function asString(value: unknown, path: string, sourcePath: string): string {
  if (typeof value !== 'string') {
    throw new Error(`${sourcePath}: ${path} must be a string`);
  }
  return value;
}

function asFiniteNumber(value: unknown, path: string, sourcePath: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${sourcePath}: ${path} must be a finite number`);
  }
  return value;
}

function asSafeInteger(value: unknown, path: string, sourcePath: string): number {
  const result = asFiniteNumber(value, path, sourcePath);
  if (!Number.isSafeInteger(result)) {
    throw new Error(`${sourcePath}: ${path} must be a safe integer`);
  }
  return result;
}

function asNonnegativeInteger(
  value: unknown,
  path: string,
  sourcePath: string,
): number {
  const result = asSafeInteger(value, path, sourcePath);
  if (result < 0) {
    throw new Error(`${sourcePath}: ${path} must be nonnegative`);
  }
  return result;
}

function asNonnegativeNumber(
  value: unknown,
  path: string,
  sourcePath: string,
): number {
  const result = asFiniteNumber(value, path, sourcePath);
  if (result < 0) {
    throw new Error(`${sourcePath}: ${path} must be nonnegative`);
  }
  return result;
}

function validateNumberFields(
  value: Record<string, unknown>,
  fields: readonly string[],
  path: string,
  sourcePath: string,
): void {
  for (const field of fields) {
    asFiniteNumber(value[field], `${path}.${field}`, sourcePath);
  }
}

function validateCountRecord(
  value: unknown,
  path: string,
  sourcePath: string,
): { readonly object: Record<string, unknown>; readonly total: number } {
  const object = asObject(value, path, sourcePath);
  let total = 0;
  for (const [key, entry] of Object.entries(object)) {
    if (key.length === 0) {
      throw new Error(`${sourcePath}: ${path} keys must be nonempty`);
    }
    total += asNonnegativeInteger(entry, `${path}.${key}`, sourcePath);
  }
  return { object, total };
}

interface ActionCounts {
  readonly total: number;
  readonly accepted: number;
  readonly rejected: number;
  readonly byType: Readonly<Record<string, number>>;
  readonly rejectedByType: Readonly<Record<string, number>>;
}

function validateActionCounts(
  value: unknown,
  path: string,
  sourcePath: string,
): ActionCounts {
  const counts = asObject(value, path, sourcePath);
  const total = asNonnegativeInteger(counts.total, `${path}.total`, sourcePath);
  const accepted = asNonnegativeInteger(
    counts.accepted,
    `${path}.accepted`,
    sourcePath,
  );
  const rejected = asNonnegativeInteger(
    counts.rejected,
    `${path}.rejected`,
    sourcePath,
  );
  if (total !== accepted + rejected) {
    throw new Error(`${sourcePath}: ${path} totals must reconcile`);
  }
  const byType = validateCountRecord(
    counts.byType,
    `${path}.byType`,
    sourcePath,
  );
  if (byType.total !== total) {
    throw new Error(`${sourcePath}: ${path}.byType must sum to total`);
  }
  const rejectedByType = validateCountRecord(
    counts.rejectedByType,
    `${path}.rejectedByType`,
    sourcePath,
  );
  if (rejectedByType.total !== rejected) {
    throw new Error(`${sourcePath}: ${path}.rejectedByType must sum to rejected`);
  }
  for (const [type, count] of Object.entries(rejectedByType.object)) {
    if ((count as number) > (byType.object[type] as number | undefined ?? 0)) {
      throw new Error(
        `${sourcePath}: ${path}.rejectedByType.${type} exceeds ${path}.byType.${type}`,
      );
    }
  }
  return {
    total,
    accepted,
    rejected,
    byType: byType.object as Record<string, number>,
    rejectedByType: rejectedByType.object as Record<string, number>,
  };
}

function addCounts(
  target: Map<string, number>,
  source: Readonly<Record<string, number>>,
): void {
  for (const [key, count] of Object.entries(source)) {
    target.set(key, (target.get(key) ?? 0) + count);
  }
}

function requireMatchingCounts(
  aggregate: Readonly<Record<string, number>>,
  byActor: ReadonlyMap<string, number>,
  path: string,
  sourcePath: string,
): void {
  const keys = new Set([...Object.keys(aggregate), ...byActor.keys()]);
  for (const key of keys) {
    if ((aggregate[key] ?? 0) !== (byActor.get(key) ?? 0)) {
      throw new Error(
        `${sourcePath}: releaseEvidence.actions.byActor ${path} must reconcile with actions.${path}`,
      );
    }
  }
}

function validateFiniteNumbers(value: unknown, path: string, sourcePath: string): void {
  if (typeof value === 'number') {
    asFiniteNumber(value, path, sourcePath);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((entry, index) =>
      validateFiniteNumbers(entry, `${path}[${index}]`, sourcePath),
    );
    return;
  }
  if (value !== null && typeof value === 'object') {
    for (const [key, entry] of Object.entries(value)) {
      validateFiniteNumbers(entry, `${path}.${key}`, sourcePath);
    }
  }
}

function validateReleaseEvidence(
  run: Record<string, unknown>,
  policy: V07MatrixPolicy,
  endingDay: number,
  sourcePath: string,
): void {
  const final = asObject(run.final, 'final', sourcePath);
  const finalOwnership = asFiniteNumber(
    final.ownershipFraction,
    'final.ownershipFraction',
    sourcePath,
  );
  const evidence = asObject(run.releaseEvidence, 'releaseEvidence', sourcePath);
  if (evidence.schemaVersion !== 1) {
    throw new Error(`${sourcePath}: releaseEvidence.schemaVersion must be 1`);
  }
  if (evidence.rulesetId !== V07_RULESET_ID) {
    throw new Error(
      `${sourcePath}: releaseEvidence.rulesetId must be ${V07_RULESET_ID}`,
    );
  }

  const actions = asObject(evidence.actions, 'releaseEvidence.actions', sourcePath);
  const actionCounts = validateActionCounts(
    actions,
    'releaseEvidence.actions',
    sourcePath,
  );
  const rejections = asArray(
    actions.rejections,
    'releaseEvidence.actions.rejections',
    sourcePath,
  );
  if (rejections.length !== actionCounts.rejected) {
    throw new Error(
      `${sourcePath}: releaseEvidence.actions.rejections must match rejected`,
    );
  }
  const byActor = asObject(
    actions.byActor,
    'releaseEvidence.actions.byActor',
    sourcePath,
  );
  let actorTotal = 0;
  let actorAccepted = 0;
  let actorRejected = 0;
  const actorActionCounts = new Map<string, ActionCounts>();
  const actorByType = new Map<string, number>();
  const actorRejectedByType = new Map<string, number>();
  for (const [actorId, value] of Object.entries(byActor)) {
    if (actorId.length === 0) {
      throw new Error(
        `${sourcePath}: releaseEvidence.actions.byActor keys must be nonempty`,
      );
    }
    const actor = validateActionCounts(
      value,
      `releaseEvidence.actions.byActor.${actorId}`,
      sourcePath,
    );
    actorActionCounts.set(actorId, actor);
    actorTotal += actor.total;
    actorAccepted += actor.accepted;
    actorRejected += actor.rejected;
    addCounts(actorByType, actor.byType);
    addCounts(actorRejectedByType, actor.rejectedByType);
  }
  if (
    actorTotal !== actionCounts.total ||
    actorAccepted !== actionCounts.accepted ||
    actorRejected !== actionCounts.rejected
  ) {
    throw new Error(
      `${sourcePath}: releaseEvidence.actions.byActor counts must reconcile with actions`,
    );
  }
  requireMatchingCounts(
    actionCounts.byType,
    actorByType,
    'byType',
    sourcePath,
  );
  requireMatchingCounts(
    actionCounts.rejectedByType,
    actorRejectedByType,
    'rejectedByType',
    sourcePath,
  );
  for (const [index, value] of rejections.entries()) {
    const path = `releaseEvidence.actions.rejections[${index}]`;
    const rejection = asObject(value, path, sourcePath);
    asSafeInteger(rejection.day, `${path}.day`, sourcePath);
    const actorId = asString(rejection.actorId, `${path}.actorId`, sourcePath);
    if (!(actorId in byActor)) {
      throw new Error(`${sourcePath}: ${path}.actorId must identify a counted actor`);
    }
    const origin = asString(rejection.origin, `${path}.origin`, sourcePath);
    if (origin !== 'player' && origin !== 'rival') {
      throw new Error(`${sourcePath}: ${path}.origin must be player or rival`);
    }
    const action = asObject(rejection.action, `${path}.action`, sourcePath);
    asString(action.type, `${path}.action.type`, sourcePath);
    if (rejection.outcome !== 'rejected') {
      throw new Error(`${sourcePath}: ${path}.outcome must be rejected`);
    }
    for (const [warningIndex, warning] of asArray(
      rejection.warnings,
      `${path}.warnings`,
      sourcePath,
    ).entries()) {
      asString(warning, `${path}.warnings[${warningIndex}]`, sourcePath);
    }
    if (rejection.reason !== undefined) {
      asString(rejection.reason, `${path}.reason`, sourcePath);
    }
  }
  if (actionCounts.rejected !== 0 || rejections.length !== 0) {
    throw new Error(`${sourcePath}: releaseEvidence contains rejected actions`);
  }

  const research = asObject(
    evidence.research,
    'releaseEvidence.research',
    sourcePath,
  );
  for (const field of [
    'programsStarted',
    'programsCompleted',
    'completionEffects',
  ] as const) {
    asNonnegativeInteger(
      research[field],
      `releaseEvidence.research.${field}`,
      sourcePath,
    );
  }
  const programsStarted = research.programsStarted as number;
  const programsCompleted = research.programsCompleted as number;
  const completionEffects = research.completionEffects as number;
  if (programsCompleted > programsStarted) {
    throw new Error(
      `${sourcePath}: releaseEvidence.research.programsCompleted cannot exceed programsStarted`,
    );
  }
  const researchResources: Record<string, number> = {};
  for (const field of [
    'cashRequested',
    'cashAllocated',
    'cashConsumed',
    'computeRequested',
    'computeAssigned',
    'computeConsumed',
    'talentRequested',
    'talentAssigned',
    'salaryCash',
  ] as const) {
    researchResources[field] = asNonnegativeNumber(
      research[field],
      `releaseEvidence.research.${field}`,
      sourcePath,
    );
  }
  validateCountRecord(
    research.limitingDays,
    'releaseEvidence.research.limitingDays',
    sourcePath,
  );
  validateCountRecord(
    research.cashProtectionReasons,
    'releaseEvidence.research.cashProtectionReasons',
    sourcePath,
  );

  const talent = asObject(evidence.talent, 'releaseEvidence.talent', sourcePath);
  const talentCounts: Record<string, number> = {};
  const talentMetrics: Record<string, number> = {};
  for (const field of [
    'openingHeadcount',
    'finalHeadcount',
    'hiresStarted',
    'hiresArrived',
  ] as const) {
    talentCounts[field] = asNonnegativeInteger(
      talent[field],
      `releaseEvidence.talent.${field}`,
      sourcePath,
    );
  }
  for (const field of [
    'recruitingCash',
    'salaryCash',
    'assignedCapacity',
    'idleCapacity',
    'overcommittedCapacity',
  ] as const) {
    talentMetrics[field] = asNonnegativeNumber(
      talent[field],
      `releaseEvidence.talent.${field}`,
      sourcePath,
    );
  }
  if (talentMetrics.salaryCash !== research.salaryCash) {
    throw new Error(
      `${sourcePath}: releaseEvidence talent and research salary cash must match`,
    );
  }
  if (talentMetrics.salaryCash <= 0) {
    throw new Error(
      `${sourcePath}: releaseEvidence.talent.salaryCash must be positive`,
    );
  }
  const byDomain = asObject(
    talent.byDomain,
    'releaseEvidence.talent.byDomain',
    sourcePath,
  );
  if (
    Object.keys(byDomain).length !== TALENT_DOMAINS.length ||
    TALENT_DOMAINS.some((domain) => !(domain in byDomain))
  ) {
    throw new Error(
      `${sourcePath}: releaseEvidence.talent.byDomain must contain all six talent domains`,
    );
  }
  const domainTotals = {
    openingHeadcount: 0,
    finalHeadcount: 0,
    hiresStarted: 0,
    hiresArrived: 0,
  };
  for (const domain of TALENT_DOMAINS) {
    const row = asObject(
      byDomain[domain],
      `releaseEvidence.talent.byDomain.${domain}`,
      sourcePath,
    );
    for (const field of Object.keys(domainTotals) as (keyof typeof domainTotals)[]) {
      domainTotals[field] += asNonnegativeInteger(
        row[field],
        `releaseEvidence.talent.byDomain.${domain}.${field}`,
        sourcePath,
      );
    }
    const openingHeadcount = row.openingHeadcount as number;
    const finalHeadcount = row.finalHeadcount as number;
    const hiresStarted = row.hiresStarted as number;
    const hiresArrived = row.hiresArrived as number;
    if (openingHeadcount !== V07_OPENING_TALENT_HEADCOUNT[domain]) {
      throw new Error(
        `${sourcePath}: releaseEvidence.talent.byDomain.${domain}.openingHeadcount must be ${V07_OPENING_TALENT_HEADCOUNT[domain]}`,
      );
    }
    if (finalHeadcount - openingHeadcount !== hiresArrived) {
      throw new Error(
        `${sourcePath}: releaseEvidence.talent.byDomain.${domain} final minus opening headcount must equal hiresArrived`,
      );
    }
    if (hiresArrived > hiresStarted) {
      throw new Error(
        `${sourcePath}: releaseEvidence.talent.byDomain.${domain}.hiresArrived cannot exceed hiresStarted`,
      );
    }
  }
  for (const field of Object.keys(domainTotals) as (keyof typeof domainTotals)[]) {
    if (domainTotals[field] !== talentCounts[field]) {
      throw new Error(
        `${sourcePath}: releaseEvidence.talent.byDomain ${field} must reconcile`,
      );
    }
  }
  if (
    talentCounts.hiresArrived !==
    Math.max(0, talentCounts.finalHeadcount - talentCounts.openingHeadcount)
  ) {
    throw new Error(
      `${sourcePath}: releaseEvidence.talent.hiresArrived must equal final minus opening headcount`,
    );
  }
  if (talentCounts.hiresArrived > talentCounts.hiresStarted) {
    throw new Error(
      `${sourcePath}: releaseEvidence.talent.hiresArrived cannot exceed hiresStarted`,
    );
  }

  const finance = asObject(evidence.finance, 'releaseEvidence.finance', sourcePath);
  const startup = asObject(
    finance.startup,
    'releaseEvidence.finance.startup',
    sourcePath,
  );
  const startupCounts: Record<string, number> = {};
  for (const field of [
    'roundsStarted',
    'offersAccepted',
    'tranchesFunded',
    'tranchesCancelled',
  ] as const) {
    startupCounts[field] = asNonnegativeInteger(
      startup[field],
      `releaseEvidence.finance.startup.${field}`,
      sourcePath,
    );
  }
  const startupCashProceeds = asNonnegativeNumber(
    startup.cashProceeds,
    'releaseEvidence.finance.startup.cashProceeds',
    sourcePath,
  );
  const stage = asString(
    startup.finalStage,
    'releaseEvidence.finance.startup.finalStage',
    sourcePath,
  );
  if (!['founder', 'series-a', 'series-b', 'growth'].includes(stage)) {
    throw new Error(
      `${sourcePath}: releaseEvidence.finance.startup.finalStage is unknown`,
    );
  }
  const ownership = asFiniteNumber(
    startup.founderOwnership,
    'releaseEvidence.finance.startup.founderOwnership',
    sourcePath,
  );
  if (ownership < 0 || ownership > 1) {
    throw new Error(
      `${sourcePath}: releaseEvidence.finance.startup.founderOwnership must be in 0..1`,
    );
  }
  if (ownership !== finalOwnership) {
    throw new Error(
      `${sourcePath}: releaseEvidence.finance.startup.founderOwnership must equal final.ownershipFraction`,
    );
  }
  if (startupCounts.offersAccepted > startupCounts.roundsStarted) {
    throw new Error(
      `${sourcePath}: releaseEvidence.finance.startup.offersAccepted cannot exceed roundsStarted`,
    );
  }
  const expectedStage = [
    'founder',
    'series-a',
    'series-b',
    'growth',
  ][startupCounts.offersAccepted];
  if (expectedStage === undefined || stage !== expectedStage) {
    throw new Error(
      `${sourcePath}: releaseEvidence.finance.startup.finalStage must match offersAccepted`,
    );
  }
  if (
    startupCounts.tranchesFunded + startupCounts.tranchesCancelled !==
    startupCounts.offersAccepted
  ) {
    throw new Error(
      `${sourcePath}: resolved milestone tranches must equal offersAccepted`,
    );
  }
  if (
    (startupCounts.offersAccepted === 0 && startupCashProceeds !== 0) ||
    (startupCounts.offersAccepted > 0 && startupCashProceeds <= 0)
  ) {
    throw new Error(
      `${sourcePath}: startup cash proceeds must match accepted funding`,
    );
  }
  const incumbent = asObject(
    finance.incumbent,
    'releaseEvidence.finance.incumbent',
    sourcePath,
  );
  const incumbentCounts: Record<string, number> = {};
  for (const field of [
    'budgetRequests',
    'budgetApprovals',
    'commitmentsAccepted',
    'commitmentsRejected',
    'obligationsSettled',
  ] as const) {
    incumbentCounts[field] = asNonnegativeInteger(
      incumbent[field],
      `releaseEvidence.finance.incumbent.${field}`,
      sourcePath,
    );
  }
  const incumbentCash: Record<string, number> = {};
  for (const field of ['operatingCash', 'obligationCash'] as const) {
    incumbentCash[field] = asNonnegativeNumber(
      incumbent[field],
      `releaseEvidence.finance.incumbent.${field}`,
      sourcePath,
    );
  }
  if (
    asNonnegativeInteger(
      incumbent.obligationsSettled,
      'releaseEvidence.finance.incumbent.obligationsSettled',
      sourcePath,
    ) !== endingDay
  ) {
    throw new Error(
      `${sourcePath}: releaseEvidence.finance.incumbent.obligationsSettled must equal endingDay`,
    );
  }
  if (
    incumbentCounts.budgetRequests < 1 ||
    incumbentCounts.budgetApprovals < 1 ||
    incumbentCounts.budgetApprovals > incumbentCounts.budgetRequests ||
    incumbentCounts.commitmentsAccepted < 1 ||
    incumbentCounts.commitmentsRejected !== 0 ||
    incumbentCash.operatingCash <= 0 ||
    incumbentCash.obligationCash <= 0
  ) {
    throw new Error(
      `${sourcePath}: public incumbent must use attributed finance without rejected commitments`,
    );
  }
  const lastClosedByActor = asObject(
    finance.lastClosedByActor,
    'releaseEvidence.finance.lastClosedByActor',
    sourcePath,
  );
  const expectedActorIds = Object.keys(ACTOR_IDENTITIES);
  if (
    Object.keys(lastClosedByActor).length !== expectedActorIds.length ||
    expectedActorIds.some((actorId) => !(actorId in lastClosedByActor))
  ) {
    throw new Error(
      `${sourcePath}: releaseEvidence.finance.lastClosedByActor must contain all five actors`,
    );
  }
  const expectedClosedQuarter = Math.floor(endingDay / 90);
  const finalRivals = new Map(
    asArray(final.rivals, 'final.rivals', sourcePath).map((value, index) => {
      const rival = asObject(value, `final.rivals[${index}]`, sourcePath);
      return [
        asString(rival.id, `final.rivals[${index}].id`, sourcePath),
        asString(rival.status, `final.rivals[${index}].status`, sourcePath),
      ] as const;
    }),
  );
  for (const [actorId, value] of Object.entries(lastClosedByActor)) {
    const path = `releaseEvidence.finance.lastClosedByActor.${actorId}`;
    const row = asObject(value, path, sourcePath);
    if (asString(row.actorId, `${path}.actorId`, sourcePath) !== actorId) {
      throw new Error(`${sourcePath}: ${path}.actorId must match its record key`);
    }
    const identity = ACTOR_IDENTITIES[actorId as keyof typeof ACTOR_IDENTITIES];
    if (!identity) {
      throw new Error(`${sourcePath}: ${path} identifies an unknown actor`);
    }
    const kind = asString(row.actorKind, `${path}.actorKind`, sourcePath);
    if (kind !== identity.actorKind) {
      throw new Error(`${sourcePath}: ${path}.actorKind must match the actor`);
    }
    const labName = asString(row.labName, `${path}.labName`, sourcePath);
    if (identity.labName !== undefined && labName !== identity.labName) {
      throw new Error(`${sourcePath}: ${path}.labName must match the actor`);
    }
    if (identity.strategyId === undefined) {
      if (row.strategyId !== undefined) {
        throw new Error(`${sourcePath}: ${path}.strategyId must be absent`);
      }
    } else if (
      asString(row.strategyId, `${path}.strategyId`, sourcePath) !==
      identity.strategyId
    ) {
      throw new Error(`${sourcePath}: ${path}.strategyId must match the actor`);
    }
    validateNumberFields(
      row,
      [
        'quarter',
        'revenue',
        'opex',
        'research',
        'rent',
        'dataLicenses',
        'closedDay',
        'recurringCostsTotal',
        'realizedNet',
        'netBurn',
        'valuation',
        'cash',
        'ownershipFraction',
      ],
      path,
      sourcePath,
    );
    if (row.talent !== undefined) {
      asFiniteNumber(row.talent, `${path}.talent`, sourcePath);
    }
    if (row.lastRoundValuation !== undefined) {
      asFiniteNumber(
        row.lastRoundValuation,
        `${path}.lastRoundValuation`,
        sourcePath,
      );
    }
    if (row.runwayQuarters !== null) {
      asFiniteNumber(row.runwayQuarters, `${path}.runwayQuarters`, sourcePath);
    }
    const rowQuarter = asSafeInteger(row.quarter, `${path}.quarter`, sourcePath);
    const closedDay = asSafeInteger(
      row.closedDay,
      `${path}.closedDay`,
      sourcePath,
    );
    const requiresLatestBook =
      actorId === 'player' || finalRivals.get(actorId) !== 'exited';
    if (
      closedDay !== rowQuarter * 90 ||
      rowQuarter < 1 ||
      rowQuarter > expectedClosedQuarter ||
      (requiresLatestBook && rowQuarter !== expectedClosedQuarter)
    ) {
      throw new Error(
        `${sourcePath}: ${path} must be the last canonical book through endingDay`,
      );
    }
  }
  const integrity = asObject(
    evidence.integrity,
    'releaseEvidence.integrity',
    sourcePath,
  );
  for (const field of [
    'rejectedActions',
    'traceMismatches',
    'nonFiniteValues',
    'duplicateLifecycleEvents',
  ] as const) {
    const count = asNonnegativeInteger(
      integrity[field],
      `releaseEvidence.integrity.${field}`,
      sourcePath,
    );
    if (field === 'rejectedActions' && count !== actionCounts.rejected) {
      throw new Error(
        `${sourcePath}: releaseEvidence.integrity.rejectedActions must equal actions.rejected and be zero for certification`,
      );
    }
    if (count !== 0) {
      throw new Error(
        `${sourcePath}: releaseEvidence.integrity.${field} must be zero`,
      );
    }
  }

  const playerActions = actorActionCounts.get('player');
  const playerByType = playerActions?.byType ?? {};
  const requireActionCount = (
    observed: unknown,
    actionType: string,
    label: string,
  ): void => {
    if (observed !== (playerByType[actionType] ?? 0)) {
      throw new Error(
        `${sourcePath}: ${label} must equal player ${actionType} actions`,
      );
    }
  };
  requireActionCount(
    research.programsStarted,
    'startResearchProgram',
    'releaseEvidence.research.programsStarted',
  );
  requireActionCount(
    startup.roundsStarted,
    'startFundingRound',
    'releaseEvidence.finance.startup.roundsStarted',
  );
  requireActionCount(
    startup.offersAccepted,
    'acceptFunding',
    'releaseEvidence.finance.startup.offersAccepted',
  );

  if (policy === 'do-nothing' && (playerActions?.total ?? 0) !== 0) {
    throw new Error(`${sourcePath}: do-nothing must have zero player actions`);
  }
  if (
    policy === 'starve-inference' &&
    (playerActions?.total !== 1 ||
      playerActions.accepted !== 1 ||
      Object.keys(playerByType).length !== 1 ||
      playerByType.startPretrain !== 1)
  ) {
    throw new Error(
      `${sourcePath}: starve-inference must have exactly one accepted startPretrain player action`,
    );
  }

  const programResourceFields = [
    'cashRequested',
    'cashAllocated',
    'cashConsumed',
    'computeRequested',
    'computeAssigned',
    'computeConsumed',
    'talentRequested',
    'talentAssigned',
  ] as const;
  const playerHireActions = playerByType.hireAggregateTalent ?? 0;
  if ((talentCounts.hiresStarted > 0) !== (playerHireActions > 0)) {
    throw new Error(
      `${sourcePath}: aggregate hiresStarted and player hireAggregateTalent actions must both be present or absent`,
    );
  }
  if (V07_FUNDED_RESEARCH_POLICIES.has(policy)) {
    if (
      programsStarted < 1 ||
      programsCompleted < 1 ||
      completionEffects < 1 ||
      programResourceFields.some((field) => researchResources[field] <= 0)
    ) {
      throw new Error(
        `${sourcePath}: ${policy} must complete funded research with positive cash, compute, talent, and effects`,
      );
    }
  } else if (V07_FUNDING_ONLY_POLICIES.has(policy)) {
    if (
      programsStarted !== 0 ||
      programsCompleted !== 0 ||
      completionEffects !== 0 ||
      programResourceFields.some((field) => researchResources[field] !== 0) ||
      playerHireActions !== 0 ||
      talentCounts.hiresStarted !== 0 ||
      talentCounts.hiresArrived !== 0 ||
      talentMetrics.recruitingCash !== 0
    ) {
      throw new Error(
        `${sourcePath}: ${policy} is funding-only and must not use funded research or aggregate hiring`,
      );
    }
  }

  if (V07_CONTROL_POLICIES.includes(policy as V07ControlPolicy)) {
    if (
      programsStarted !== 0 ||
      programsCompleted !== 0 ||
      completionEffects !== 0 ||
      programResourceFields.some((field) => researchResources[field] !== 0)
    ) {
      throw new Error(
        `${sourcePath}: ${policy} control research must remain zero`,
      );
    }
    if (
      playerHireActions !== 0 ||
      talentCounts.hiresStarted !== 0 ||
      talentCounts.hiresArrived !== 0 ||
      talentMetrics.recruitingCash !== 0
    ) {
      throw new Error(`${sourcePath}: ${policy} control hiring must remain zero`);
    }
    if (ownership !== 1) {
      throw new Error(
        `${sourcePath}: ${policy} control founder ownership must remain one`,
      );
    }
  }

  if (V07_MAINTAINED_POLICIES.includes(policy as V07MaintainedPolicy)) {
    if (
      startupCounts.roundsStarted !== 3 ||
      startupCounts.offersAccepted !== 3 ||
      stage !== 'growth' ||
      startupCashProceeds <= 0 ||
      ownership >= 1
    ) {
      throw new Error(
        `${sourcePath}: ${policy} must complete all three startup rounds with dilution and positive proceeds`,
      );
    }
  }
}

function validateCompute(
  value: unknown,
  endingDay: number,
  sourcePath: string,
): void {
  const compute = asObject(value, 'compute', sourcePath);
  validateNumberFields(compute, COMPUTE_NUMBER_FIELDS, 'compute', sourcePath);
  const scarcity = asArray(
    compute.scarcityByQuarter,
    'compute.scarcityByQuarter',
    sourcePath,
  );
  const expectedScarcityQuarters = Math.ceil(endingDay / 90);
  if (scarcity.length !== expectedScarcityQuarters) {
    throw new Error(
      `${sourcePath}: compute.scarcityByQuarter must contain ${expectedScarcityQuarters} canonical rows`,
    );
  }
  scarcity.forEach((value, index) => {
    const path = `compute.scarcityByQuarter[${index}]`;
    const row = asObject(value, path, sourcePath);
    validateNumberFields(
      row,
      [
        'quarter',
        'nonemptyShare',
        'medianBacklogUnits',
        'medianQuoteDays',
        'medianQueueLength',
      ],
      path,
      sourcePath,
    );
    if (asSafeInteger(row.quarter, `${path}.quarter`, sourcePath) !== index + 1) {
      throw new Error(`${sourcePath}: ${path} must be the canonical quarter row`);
    }
    const nonemptyShare = asFiniteNumber(
      row.nonemptyShare,
      `${path}.nonemptyShare`,
      sourcePath,
    );
    if (nonemptyShare < 0 || nonemptyShare > 1) {
      throw new Error(`${sourcePath}: ${path}.nonemptyShare must be in 0..1`);
    }
  });
  for (const [index, value] of asArray(
    compute.rivalOrders,
    'compute.rivalOrders',
    sourcePath,
  ).entries()) {
    const path = `compute.rivalOrders[${index}]`;
    const order = asObject(value, path, sourcePath);
    asString(order.lab, `${path}.lab`, sourcePath);
    asString(order.strategy, `${path}.strategy`, sourcePath);
    validateNumberFields(
      order,
      ['units', 'day', 'quarter', 'pricePerUnit', 'etaDays'],
      path,
      sourcePath,
    );
    const day = asSafeInteger(order.day, `${path}.day`, sourcePath);
    const quarter = asSafeInteger(order.quarter, `${path}.quarter`, sourcePath);
    if (day < 1 || day > endingDay || quarter !== Math.ceil(day / 90)) {
      throw new Error(`${sourcePath}: ${path} must identify its canonical day and quarter`);
    }
  }
}

function validateRivalOperations(
  value: unknown,
  endingDay: number,
  sourcePath: string,
): void {
  const operations = asArray(value, 'rivalOperations', sourcePath);
  if (operations.length !== Object.keys(RIVAL_IDENTITIES).length) {
    throw new Error(`${sourcePath}: rivalOperations must contain all four rivals`);
  }
  const observed = new Set<string>();
  for (const [index, value] of operations.entries()) {
    const path = `rivalOperations[${index}]`;
    const operation = asObject(value, path, sourcePath);
    const strategy = asString(operation.strategy, `${path}.strategy`, sourcePath);
    const identity = Object.values(RIVAL_IDENTITIES).find(
      (candidate) => candidate.strategy === strategy,
    );
    if (!identity || observed.has(strategy)) {
      throw new Error(`${sourcePath}: rivalOperations must identify four unique rivals`);
    }
    observed.add(strategy);
    if (asString(operation.lab, `${path}.lab`, sourcePath) !== identity.name) {
      throw new Error(`${sourcePath}: ${path}.lab must match its strategy`);
    }
    validateNumberFields(
      operation,
      RIVAL_OPERATION_NUMBER_FIELDS,
      path,
      sourcePath,
    );
    for (const field of [
      'daysWithDemand',
      'daysZeroServed',
      'daysBelowServeFloor',
      'daysBelowFloorWithHealthyCash',
      'daysAutoRenting',
    ] as const) {
      const days = asNonnegativeInteger(
        operation[field],
        `${path}.${field}`,
        sourcePath,
      );
      if (days > endingDay) {
        throw new Error(`${sourcePath}: ${path}.${field} exceeds endingDay`);
      }
    }
    for (const [paramsIndex, params] of asArray(
      operation.modelParamsB,
      `${path}.modelParamsB`,
      sourcePath,
    ).entries()) {
      asFiniteNumber(params, `${path}.modelParamsB[${paramsIndex}]`, sourcePath);
    }
  }
}

function validateFinalRivals(value: unknown, sourcePath: string): void {
  const rivals = asArray(value, 'final.rivals', sourcePath);
  if (rivals.length !== Object.keys(RIVAL_IDENTITIES).length) {
    throw new Error(`${sourcePath}: final.rivals must contain all four rivals`);
  }
  const observed = new Set<string>();
  for (const [index, value] of rivals.entries()) {
    const path = `final.rivals[${index}]`;
    const rival = asObject(value, path, sourcePath);
    const id = asString(rival.id, `${path}.id`, sourcePath);
    const identity = RIVAL_IDENTITIES[id as keyof typeof RIVAL_IDENTITIES];
    if (!identity || observed.has(id)) {
      throw new Error(`${sourcePath}: final.rivals must identify four unique rivals`);
    }
    observed.add(id);
    if (
      asString(rival.name, `${path}.name`, sourcePath) !== identity.name ||
      asString(rival.strategy, `${path}.strategy`, sourcePath) !==
        identity.strategy
    ) {
      throw new Error(`${sourcePath}: ${path} identity must match its actor id`);
    }
    const status = asString(rival.status, `${path}.status`, sourcePath);
    if (!['active', 'windingDown', 'exited'].includes(status)) {
      throw new Error(`${sourcePath}: ${path}.status is unknown`);
    }
    validateNumberFields(rival, ['capability', 'price', 'cash'], path, sourcePath);
    if (rival.exitDay !== undefined) {
      asSafeInteger(rival.exitDay, `${path}.exitDay`, sourcePath);
    }
  }
}

function validateArtifact(artifact: LoadedV07MatrixArtifact): ValidatedArtifact {
  const sourcePath = artifact.sourcePath;
  if (basename(sourcePath) !== artifact.fileName) {
    throw new Error(`${sourcePath}: filename metadata does not match source path`);
  }
  validateFiniteNumbers(artifact.value, '$', sourcePath);
  const run = asObject(artifact.value, '$', sourcePath);
  const seed = asSafeInteger(run.seed, 'seed', sourcePath);
  if (!V07_MATRIX_SEEDS.includes(seed)) {
    throw new Error(`${sourcePath}: seed must be in the final 1..20 matrix`);
  }
  const policy = asString(run.policy, 'policy', sourcePath);
  if (!V07_ALL_POLICIES.includes(policy as V07MatrixPolicy)) {
    throw new Error(`${sourcePath}: policy ${policy} is not in the v0.7 matrix`);
  }
  const config = asObject(run.config, 'config', sourcePath);
  const difficultyId = asString(
    config.difficultyId,
    'config.difficultyId',
    sourcePath,
  );
  if (!V07_DIFFICULTIES.includes(difficultyId as V07MatrixDifficulty)) {
    throw new Error(`${sourcePath}: unknown difficulty ${difficultyId}`);
  }
  if (config.rulesetId !== V07_RULESET_ID) {
    throw new Error(`${sourcePath}: ruleset must be ${V07_RULESET_ID}`);
  }
  if (config.eventsEnabled !== false) {
    throw new Error(`${sourcePath}: event cards must be disabled`);
  }
  if (
    asSafeInteger(config.days, 'config.days', sourcePath) !==
    V07_MATRIX_HORIZON_DAYS
  ) {
    throw new Error(
      `${sourcePath}: config.days must be ${V07_MATRIX_HORIZON_DAYS}`,
    );
  }
  const expectedName = autoplayArtifactName(
    difficultyId as V07MatrixDifficulty,
    policy,
    seed,
  );
  if (artifact.fileName !== expectedName) {
    throw new Error(
      `${sourcePath}: filename must be ${expectedName}, got ${artifact.fileName}`,
    );
  }

  const ending = asObject(run.ending, 'ending', sourcePath);
  const primary = asString(ending.primary, 'ending.primary', sourcePath);
  if (!ALL_ENDINGS.includes(primary as Ending)) {
    throw new Error(`${sourcePath}: ending.primary ${primary} is unknown`);
  }
  const achievedValues = asArray(ending.achieved, 'ending.achieved', sourcePath);
  const achieved: CrownEnding[] = [];
  for (const [index, value] of achievedValues.entries()) {
    const crown = asString(value, `ending.achieved[${index}]`, sourcePath);
    if (!CROWN_ENDINGS.includes(crown as CrownEnding)) {
      throw new Error(`${sourcePath}: ending.achieved contains unknown crown ${crown}`);
    }
    if (achieved.includes(crown as CrownEnding)) {
      throw new Error(`${sourcePath}: ending.achieved contains duplicate crown ${crown}`);
    }
    achieved.push(crown as CrownEnding);
  }
  if (
    (achieved.length > 0 && primary !== achieved[0]) ||
    (achieved.length === 0 && CROWN_ENDINGS.includes(primary as CrownEnding))
  ) {
    throw new Error(
      `${sourcePath}: ending.primary must be the first achieved crown or a non-crown headline`,
    );
  }
  const endingDay = asSafeInteger(run.endingDay, 'endingDay', sourcePath);
  if (endingDay < 1 || endingDay > V07_MATRIX_HORIZON_DAYS) {
    throw new Error(`${sourcePath}: endingDay must be in the 1080-day horizon`);
  }

  const quarters = asArray(run.quarters, 'quarters', sourcePath);
  if (quarters.length !== Math.floor(endingDay / 90)) {
    throw new Error(
      `${sourcePath}: quarters must contain every canonical close through endingDay`,
    );
  }
  quarters.forEach((value, index) => {
    const quarter = asObject(value, `quarters[${index}]`, sourcePath);
    validateNumberFields(
      quarter,
      QUARTER_NUMBER_FIELDS,
      `quarters[${index}]`,
      sourcePath,
    );
    const quarterNumber = asSafeInteger(
      quarter.quarter,
      `quarters[${index}].quarter`,
      sourcePath,
    );
    const day = asSafeInteger(
      quarter.day,
      `quarters[${index}].day`,
      sourcePath,
    );
    if (quarterNumber !== index + 1 || day !== quarterNumber * 90) {
      throw new Error(
        `${sourcePath}: quarters[${index}] must be the canonical quarter close`,
      );
    }
    const rivalCapabilities = asObject(
      quarter.rivalCapabilities,
      `quarters[${index}].rivalCapabilities`,
      sourcePath,
    );
    for (const [rival, capability] of Object.entries(rivalCapabilities)) {
      asFiniteNumber(
        capability,
        `quarters[${index}].rivalCapabilities.${rival}`,
        sourcePath,
      );
    }
    asString(
      quarter.benchLeaderLab,
      `quarters[${index}].benchLeaderLab`,
      sourcePath,
    );
    const segmentShares = asObject(
      quarter.segmentShareServed,
      `quarters[${index}].segmentShareServed`,
      sourcePath,
    );
    for (const segment of ['developers', 'enterprise', 'massMarket']) {
      asFiniteNumber(
        segmentShares[segment],
        `quarters[${index}].segmentShareServed.${segment}`,
        sourcePath,
      );
    }
  });

  const final = asObject(run.final, 'final', sourcePath);
  validateNumberFields(final, FINAL_NUMBER_FIELDS, 'final', sourcePath);
  if (asSafeInteger(final.day, 'final.day', sourcePath) !== endingDay) {
    throw new Error(`${sourcePath}: final.day must equal endingDay`);
  }
  const finalCash = asFiniteNumber(final.cash, 'final.cash', sourcePath);
  const finalTrust = asFiniteNumber(final.trust, 'final.trust', sourcePath);
  if (
    asSafeInteger(final.quarter, 'final.quarter', sourcePath) !== quarters.length
  ) {
    throw new Error(`${sourcePath}: final.quarter must equal closed quarters`);
  }
  validateFinalRivals(final.rivals, sourcePath);

  if (primary === 'bankrupt') {
    if (finalCash >= 0) {
      throw new Error(`${sourcePath}: bankrupt ending requires negative cash`);
    }
  } else if (finalCash < 0) {
    throw new Error(`${sourcePath}: non-bankrupt ending cannot have negative cash`);
  }
  if (primary === 'operatingCollapse' && endingDay % 90 !== 0) {
    throw new Error(
      `${sourcePath}: operatingCollapse must occur on a quarter close`,
    );
  }
  if (
    endingDay < V07_MATRIX_HORIZON_DAYS &&
    primary !== 'bankrupt' &&
    primary !== 'operatingCollapse'
  ) {
    throw new Error(
      `${sourcePath}: ${primary} can end a run only on day 1080`,
    );
  }

  validateCompute(run.compute, endingDay, sourcePath);
  validateRivalOperations(run.rivalOperations, endingDay, sourcePath);

  const anomalies = asArray(run.anomalies, 'anomalies', sourcePath);
  if (anomalies.length !== 0) {
    throw new Error(`${sourcePath}: artifact contains ${anomalies.length} anomalies`);
  }
  validateReleaseEvidence(
    run,
    policy as V07MatrixPolicy,
    endingDay,
    sourcePath,
  );

  const userData = asObject(run.userData, 'userData', sourcePath);
  validateNumberFields(userData, USER_DATA_NUMBER_FIELDS, 'userData', sourcePath);
  const validatedUserData = {
    retention: asString(userData.retention, 'userData.retention', sourcePath),
    corpusTokensB: asFiniteNumber(
      userData.corpusTokensB,
      'userData.corpusTokensB',
      sourcePath,
    ),
    retainedUserTokensB: asFiniteNumber(
      userData.retainedUserTokensB,
      'userData.retainedUserTokensB',
      sourcePath,
    ),
    syntheticComputeConsumed: asFiniteNumber(
      userData.syntheticComputeConsumed,
      'userData.syntheticComputeConsumed',
      sourcePath,
    ),
    syntheticCashConsumed: asFiniteNumber(
      userData.syntheticCashConsumed,
      'userData.syntheticCashConsumed',
      sourcePath,
    ),
    syntheticOutputTokensB: asFiniteNumber(
      userData.syntheticOutputTokensB,
      'userData.syntheticOutputTokensB',
      sourcePath,
    ),
  };

  return {
    ...artifact,
    run: {
      raw: run,
      seed,
      policy: policy as V07MatrixPolicy,
      difficultyId: difficultyId as V07MatrixDifficulty,
      ending: {
        primary: primary as Ending,
        achieved,
      },
      endingDay,
      quarters,
      final: { cash: finalCash, trust: finalTrust },
      userData: validatedUserData,
    },
  };
}

/** Validate one artifact against the complete v0.7 matrix cell contract.
 * This seam lets source and generator preflights fail before a 540-run audit. */
export function assertValidV07MatrixArtifact(
  artifact: LoadedV07MatrixArtifact,
): void {
  validateArtifact(artifact);
}

function matrixKey(run: ValidatedRun): string {
  return `${run.difficultyId}/${run.policy}/seed${run.seed}`;
}

function expectedMatrixKeys(): string[] {
  return V07_DIFFICULTIES.flatMap((difficultyId) =>
    V07_ALL_POLICIES.flatMap((policy) =>
      V07_MATRIX_SEEDS.map((seed) => `${difficultyId}/${policy}/seed${seed}`),
    ),
  );
}

function compareArtifacts(left: ValidatedArtifact, right: ValidatedArtifact): number {
  const difficulty =
    V07_DIFFICULTIES.indexOf(left.run.difficultyId) -
    V07_DIFFICULTIES.indexOf(right.run.difficultyId);
  if (difficulty !== 0) return difficulty;
  const policy =
    V07_ALL_POLICIES.indexOf(left.run.policy) -
    V07_ALL_POLICIES.indexOf(right.run.policy);
  if (policy !== 0) return policy;
  return left.run.seed - right.run.seed;
}

function requireMaintainedSurvival(artifacts: readonly ValidatedArtifact[]): void {
  for (const artifact of artifacts) {
    const run = artifact.run;
    if (
      run.endingDay !== V07_MATRIX_HORIZON_DAYS ||
      run.quarters.length !== 12 ||
      run.final.cash <= 0
    ) {
      throw new Error(
        `${artifact.sourcePath}: maintained policy ${run.policy} must survive all 1080 days with 12 quarters and positive cash`,
      );
    }
  }
}

function crownMembership(
  artifacts: readonly ValidatedArtifact[],
): Record<TargetPolicy, CrownMembershipAudit> {
  return Object.fromEntries(
    Object.entries(TARGET_CROWNS).map(([rawPolicy, target]) => {
      const policy = rawPolicy as TargetPolicy;
      const mine = artifacts.filter((artifact) => artifact.run.policy === policy);
      const byDifficulty = Object.fromEntries(
        V07_DIFFICULTIES.map((difficultyId) => {
          const cells = mine.filter(
            (artifact) => artifact.run.difficultyId === difficultyId,
          );
          const achieved = cells.filter((artifact) =>
            artifact.run.ending.achieved.includes(target),
          ).length;
          if (achieved < REQUIRED_DIFFICULTY_CROWNS) {
            throw new Error(
              `${policy} must achieve ${target} in at least ${REQUIRED_DIFFICULTY_CROWNS}/20 ${difficultyId} cells, got ${achieved}/20`,
            );
          }
          return [
            difficultyId,
            { achieved, total: cells.length, rate: achieved / cells.length },
          ];
        }),
      ) as CrownMembershipAudit['byDifficulty'];
      const achieved = mine.filter((artifact) =>
        artifact.run.ending.achieved.includes(target),
      ).length;
      if (achieved < REQUIRED_OVERALL_CROWNS) {
        throw new Error(
          `${policy} must achieve ${target} in at least ${REQUIRED_OVERALL_CROWNS}/60 cells, got ${achieved}/60`,
        );
      }
      return [
        policy,
        { target, achieved, total: mine.length, rate: achieved / mine.length, byDifficulty },
      ];
    }),
  ) as Record<TargetPolicy, CrownMembershipAudit>;
}

function auditPrivacyFlywheel(
  artifacts: readonly ValidatedArtifact[],
): V07MatrixAudit['privacyFlywheel'] {
  const privacy = artifacts.filter(
    (artifact) => artifact.run.policy === 'privacy-enterprise',
  );
  const flywheel = artifacts.filter(
    (artifact) => artifact.run.policy === 'consumer-flywheel',
  );
  const flywheelByCell = new Map(
    flywheel.map((artifact) => [
      `${artifact.run.difficultyId}/seed${artifact.run.seed}`,
      artifact,
    ]),
  );
  let flywheelHigherCorpusCells = 0;
  let flywheelHigherRetainedDataCells = 0;
  let flywheelSyntheticCells = 0;
  let privacyHigherTrustCells = 0;
  for (const privacyArtifact of privacy) {
    const privacyRun = privacyArtifact.run;
    if (privacyRun.userData.retention !== 'zero-retention') {
      throw new Error(
        `${privacyArtifact.sourcePath}: privacy-enterprise must report zero-retention`,
      );
    }
    const key = `${privacyRun.difficultyId}/seed${privacyRun.seed}`;
    const flywheelArtifact = flywheelByCell.get(key);
    if (!flywheelArtifact) {
      throw new Error(`${privacyArtifact.sourcePath}: missing consumer-flywheel pair`);
    }
    const flywheelRun = flywheelArtifact.run;
    if (flywheelRun.userData.retention !== 'standard-retention') {
      throw new Error(
        `${flywheelArtifact.sourcePath}: consumer-flywheel must report standard-retention`,
      );
    }
    if (
      flywheelRun.userData.corpusTokensB <= privacyRun.userData.corpusTokensB
    ) {
      throw new Error(
        `${flywheelArtifact.sourcePath}: flywheel corpus must exceed matched privacy corpus`,
      );
    }
    flywheelHigherCorpusCells += 1;
    if (
      flywheelRun.userData.retainedUserTokensB <=
      privacyRun.userData.retainedUserTokensB
    ) {
      throw new Error(
        `${flywheelArtifact.sourcePath}: flywheel retained user data must exceed matched privacy data`,
      );
    }
    flywheelHigherRetainedDataCells += 1;
    if (
      flywheelRun.userData.syntheticComputeConsumed <= 0 ||
      flywheelRun.userData.syntheticCashConsumed <= 0 ||
      flywheelRun.userData.syntheticOutputTokensB <= 0
    ) {
      throw new Error(
        `${flywheelArtifact.sourcePath}: consumer-flywheel must settle positive synthetic compute, cash, and output`,
      );
    }
    if (
      flywheelRun.userData.syntheticComputeConsumed <=
        privacyRun.userData.syntheticComputeConsumed ||
      flywheelRun.userData.syntheticCashConsumed <=
        privacyRun.userData.syntheticCashConsumed ||
      flywheelRun.userData.syntheticOutputTokensB <=
        privacyRun.userData.syntheticOutputTokensB
    ) {
      throw new Error(
        `${flywheelArtifact.sourcePath}: flywheel synthetic compute, cash, and output must exceed matched privacy values`,
      );
    }
    flywheelSyntheticCells += 1;
    if (privacyRun.final.trust <= flywheelRun.final.trust) {
      throw new Error(
        `${privacyArtifact.sourcePath}: privacy trust must exceed matched flywheel trust`,
      );
    }
    privacyHigherTrustCells += 1;
  }
  return {
    pairedCells: privacy.length,
    flywheelHigherCorpusCells,
    flywheelHigherRetainedDataCells,
    flywheelSyntheticCells,
    privacyHigherTrustCells,
  };
}

function observeControls(
  artifacts: readonly ValidatedArtifact[],
): V07MatrixAudit['controls'] {
  for (const artifact of artifacts) {
    if (artifact.run.ending.achieved.length !== 0) {
      throw new Error(
        `${artifact.sourcePath}: ${artifact.run.policy} control must have an empty achieved crown list`,
      );
    }
    const expectedPrimary =
      artifact.run.policy === 'starve-inference'
        ? 'operatingCollapse'
        : 'bankrupt';
    if (artifact.run.ending.primary !== expectedPrimary) {
      throw new Error(
        `${artifact.sourcePath}: ${artifact.run.policy} must end ${expectedPrimary}`,
      );
    }
  }
  for (const seed of V07_MATRIX_SEEDS) {
    const endingDay = (difficultyId: V07MatrixDifficulty): number => {
      const artifact = artifacts.find(
        (candidate) =>
          candidate.run.policy === 'do-nothing' &&
          candidate.run.seed === seed &&
          candidate.run.difficultyId === difficultyId,
      );
      if (!artifact) throw new Error(`missing do-nothing seed ${seed} control`);
      return artifact.run.endingDay;
    };
    const founder = endingDay('founder');
    const challenger = endingDay('challenger');
    const frontier = endingDay('frontier');
    if (!(founder > challenger && challenger > frontier)) {
      throw new Error(
        `do-nothing seed ${seed} must end later on Founder than Challenger than Frontier`,
      );
    }
  }
  const byPolicy = Object.fromEntries(
    V07_CONTROL_POLICIES.map((policy) => [
      policy,
      Object.fromEntries(
        V07_DIFFICULTIES.map((difficultyId) => {
          const cells = artifacts.filter(
            (artifact) =>
              artifact.run.policy === policy &&
              artifact.run.difficultyId === difficultyId,
          );
          const primaryCounts = Object.fromEntries(
            NON_CROWN_ENDINGS.map((ending) => [
              ending,
              cells.filter((artifact) => artifact.run.ending.primary === ending)
                .length,
            ]).filter(([, count]) => count !== 0),
          ) as Partial<Record<NonCrownEnding, number>>;
          const endingDays = cells.map((artifact) => artifact.run.endingDay);
          const cash = cells.map((artifact) => artifact.run.final.cash);
          return [
            difficultyId,
            {
              cells: cells.length,
              primaryCounts,
              minimumEndingDay: Math.min(...endingDays),
              maximumEndingDay: Math.max(...endingDays),
              minimumFinalCash: Math.min(...cash),
              maximumFinalCash: Math.max(...cash),
            },
          ];
        }),
      ),
    ]),
  ) as V07MatrixAudit['controls']['byPolicy'];
  return { cells: artifacts.length, byPolicy };
}

export function validateV07MatrixArtifacts(
  artifacts: readonly LoadedV07MatrixArtifact[],
): ValidatedV07Matrix {
  const byKey = new Map<string, ValidatedArtifact>();
  for (const sourceArtifact of artifacts) {
    const artifact = validateArtifact(sourceArtifact);
    const key = matrixKey(artifact.run);
    const existing = byKey.get(key);
    if (existing) {
      throw new Error(
        `duplicate matrix cell ${key}: ${existing.sourcePath} and ${artifact.sourcePath}`,
      );
    }
    byKey.set(key, artifact);
  }
  const missing = expectedMatrixKeys().filter((key) => !byKey.has(key));
  if (missing.length !== 0) {
    throw new Error(
      `matrix is missing ${missing.length} expected cells: ${missing.slice(0, 8).join(', ')}`,
    );
  }
  if (byKey.size !== 540) {
    throw new Error(`matrix must contain exactly 540 unique cells, got ${byKey.size}`);
  }

  const ordered = [...byKey.values()].sort(compareArtifacts);
  const maintained = ordered.filter((artifact) =>
    V07_MAINTAINED_POLICIES.includes(artifact.run.policy as V07MaintainedPolicy),
  );
  const controls = ordered.filter((artifact) =>
    V07_CONTROL_POLICIES.includes(artifact.run.policy as V07ControlPolicy),
  );
  if (maintained.length !== 420 || controls.length !== 120) {
    throw new Error(
      `matrix split must be 420 maintained and 120 controls, got ${maintained.length} and ${controls.length}`,
    );
  }

  requireMaintainedSurvival(maintained);
  const cheapFrontier = maintained.find(
    (artifact) =>
      artifact.run.policy === 'cheap' &&
      artifact.run.ending.achieved.includes('frontierLab'),
  );
  if (cheapFrontier) {
    throw new Error(`${cheapFrontier.sourcePath}: cheap must never achieve frontierLab`);
  }
  const mediocre = maintained.filter(
    (artifact) => artifact.run.policy === 'mediocre',
  );
  for (const artifact of mediocre) {
    if (
      artifact.run.ending.achieved.length !== 0 ||
      (artifact.run.ending.primary !== 'alsoRan' &&
        artifact.run.ending.primary !== 'marketIrrelevance')
    ) {
      throw new Error(
        `${artifact.sourcePath}: mediocre must survive crownless with an alsoRan or marketIrrelevance headline`,
      );
    }
  }
  const consumerFlywheel = maintained.filter(
    (artifact) => artifact.run.policy === 'consumer-flywheel',
  );

  const audit: V07MatrixAudit = {
    schemaVersion: 1,
    rulesetId: V07_RULESET_ID,
    horizonDays: V07_MATRIX_HORIZON_DAYS,
    eventsEnabled: false,
    seeds: V07_MATRIX_SEEDS,
    difficulties: V07_DIFFICULTIES,
    maintainedPolicies: V07_MAINTAINED_POLICIES,
    controlPolicies: V07_CONTROL_POLICIES,
    counts: {
      total: ordered.length,
      maintained: maintained.length,
      controls: controls.length,
    },
    crownMembership: crownMembership(maintained),
    mediocre: {
      survivingCells: mediocre.length,
      crownlessCells: mediocre.filter(
        (artifact) => artifact.run.ending.achieved.length === 0,
      ).length,
    },
    consumerFlywheel: {
      survivingCells: consumerFlywheel.length,
      requiredCrown: null,
    },
    privacyFlywheel: auditPrivacyFlywheel(maintained),
    controls: observeControls(controls),
    integrity: {
      anomalousRuns: 0,
      rejectedActions: 0,
      traceMismatches: 0,
      nonFiniteValues: 0,
      duplicateLifecycleEvents: 0,
    },
  };

  return {
    runs: ordered.map((artifact) => artifact.run.raw),
    maintained: maintained.map((artifact) => artifact.run.raw),
    controls: controls.map((artifact) => artifact.run.raw),
    audit,
  };
}
