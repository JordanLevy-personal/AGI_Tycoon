import { createHash } from 'node:crypto';
import {
  constants as fsConstants,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, join, resolve } from 'node:path';
import type { CrownEndingId, EndingId } from '../src/engine/types';
import {
  renderAutoplayReport,
  type AutoplayRun,
} from '../src/harness/autoplay';
import { autoplayArtifactName } from '../src/harness/autoplayCli';

export const V06_MATRIX_RULESET_ID = 'v0.6.0' as const;
export const V06_MATRIX_HORIZON_DAYS = 1080 as const;
export const V06_MATRIX_SEEDS = Object.freeze(
  Array.from({ length: 20 }, (_, index) => index + 1),
);
export const V06_DIFFICULTIES = [
  'founder',
  'challenger',
  'frontier',
] as const;
export const V06_MAINTAINED_POLICIES = [
  'frontier',
  'cheap',
  'open',
  'enterprise',
  'mediocre',
  'privacy-enterprise',
  'consumer-flywheel',
] as const;
export const V06_CONTROL_POLICIES = [
  'starve-inference',
  'do-nothing',
] as const;

const V06_ALL_POLICIES = [
  ...V06_MAINTAINED_POLICIES,
  ...V06_CONTROL_POLICIES,
] as const;

export const V06_MAINTAINED_RUNSTAMP =
  'v0.6.0-alpha.1-maintained-20seed-final' as const;
export const V06_CONTROLS_RUNSTAMP =
  'v0.6.0-alpha.1-controls-20seed-final' as const;
export const V06_INTEGRITY_RUNSTAMP =
  'v0.6.0-alpha.1-20seed-final' as const;

const CROWN_ENDINGS = new Set<CrownEndingId>([
  'frontierLab',
  'efficientUtility',
  'openEcosystem',
  'trustedEnterprise',
]);

const ENDINGS = new Set<EndingId>([
  ...CROWN_ENDINGS,
  'alsoRan',
  'operatingCollapse',
  'marketIrrelevance',
  'bankrupt',
]);

const TARGET_CROWNS = {
  frontier: 'frontierLab',
  cheap: 'efficientUtility',
  open: 'openEcosystem',
  enterprise: 'trustedEnterprise',
  'privacy-enterprise': 'trustedEnterprise',
  'consumer-flywheel': 'efficientUtility',
} as const satisfies Partial<
  Record<(typeof V06_MAINTAINED_POLICIES)[number], CrownEndingId>
>;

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

type MatrixDifficulty = (typeof V06_DIFFICULTIES)[number];
type MaintainedPolicy = (typeof V06_MAINTAINED_POLICIES)[number];

export interface LoadedV06MatrixArtifact {
  sourcePath: string;
  fileName: string;
  jsonText: string;
  /** Exact source bytes when loaded from disk. In-memory validation fixtures
   * can omit this and use the canonical UTF-8 text. */
  sourceBytes?: Buffer;
  value: AutoplayRun;
}

export interface CrownMembershipRate {
  readonly target: CrownEndingId;
  readonly achieved: number;
  readonly total: number;
  readonly rate: number;
}

export interface V06MatrixAudit {
  readonly crownMembership: Record<string, CrownMembershipRate>;
  readonly mediocre: {
    readonly survivingCells: number;
    readonly emptyAchievedCells: number;
  };
  readonly controls: {
    readonly starveInferenceCells: number;
    readonly doNothingFailureGradientCells: number;
    readonly doNothingAlsoRanCells: number;
    readonly doNothingMarketIrrelevanceCells: number;
    readonly doNothingBankruptCells: number;
  };
  readonly privacyFlywheel: {
    readonly pairedCells: number;
    readonly flywheelHigherCorpusCells: number;
    readonly flywheelHigherRetainedDataCells: number;
    readonly flywheelSyntheticCells: number;
    readonly privacyHigherTrustCells: number;
  };
}

interface ValidatedArtifact extends LoadedV06MatrixArtifact {
  value: AutoplayRun & {
    config: AutoplayRun['config'] & { difficultyId: MatrixDifficulty };
    ending: NonNullable<AutoplayRun['ending']>;
    endingDay: number;
  };
}

export interface ValidatedV06Matrix {
  readonly runs: AutoplayRun[];
  readonly maintained: AutoplayRun[];
  readonly controls: AutoplayRun[];
  readonly audit: V06MatrixAudit;
  readonly artifacts: {
    readonly maintained: ValidatedArtifact[];
    readonly controls: ValidatedArtifact[];
  };
}

export interface V06MatrixPublication {
  readonly directory: string;
  readonly jsonCount: number;
  readonly reportSha256: string;
  readonly manifestSha256: string;
}

export interface V06MatrixConsolidationResult {
  readonly dryRun: boolean;
  readonly sourceArtifactCount: number;
  readonly maintained: V06MatrixPublication;
  readonly controls: V06MatrixPublication;
  readonly integrityDirectory: string;
  readonly audit: V06MatrixAudit;
}

export interface ConsolidateV06MatrixOptions {
  readonly shardRoots: readonly string[];
  readonly outputRoot: string;
  readonly dryRun?: boolean;
}

export interface V06MatrixDirectoryMove {
  readonly source: string;
  readonly destination: string;
}

type DirectoryRename = (source: string, destination: string) => void;

function asObject(value: unknown, path: string, sourcePath: string): Record<string, unknown> {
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

function asNumber(value: unknown, path: string, sourcePath: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${sourcePath}: ${path} must be a finite number`);
  }
  return value;
}

function asInteger(value: unknown, path: string, sourcePath: string): number {
  const result = asNumber(value, path, sourcePath);
  if (!Number.isSafeInteger(result)) {
    throw new Error(`${sourcePath}: ${path} must be a safe integer`);
  }
  return result;
}

function validateNumberFields(
  object: Record<string, unknown>,
  fields: readonly string[],
  path: string,
  sourcePath: string,
): void {
  for (const field of fields) {
    asNumber(object[field], `${path}.${field}`, sourcePath);
  }
}

function validateNumberRecord(value: unknown, path: string, sourcePath: string): void {
  const object = asObject(value, path, sourcePath);
  for (const [key, entry] of Object.entries(object)) {
    asNumber(entry, `${path}.${key}`, sourcePath);
  }
}

function validateFiniteNumbers(value: unknown, path: string, sourcePath: string): void {
  if (typeof value === 'number') {
    asNumber(value, path, sourcePath);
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

function validateQuarters(value: unknown, sourcePath: string): void {
  const quarters = asArray(value, 'quarters', sourcePath);
  for (const [index, entry] of quarters.entries()) {
    const path = `quarters[${index}]`;
    const quarter = asObject(entry, path, sourcePath);
    validateNumberFields(quarter, QUARTER_NUMBER_FIELDS, path, sourcePath);
    const quarterNumber = asInteger(quarter.quarter, `${path}.quarter`, sourcePath);
    const day = asInteger(quarter.day, `${path}.day`, sourcePath);
    if (quarterNumber !== index + 1 || day !== quarterNumber * 90) {
      throw new Error(`${sourcePath}: ${path} must be the canonical quarter-close sample`);
    }
    asString(quarter.benchLeaderLab, `${path}.benchLeaderLab`, sourcePath);
    validateNumberRecord(quarter.rivalCapabilities, `${path}.rivalCapabilities`, sourcePath);
    const segmentShares = asObject(
      quarter.segmentShareServed,
      `${path}.segmentShareServed`,
      sourcePath,
    );
    for (const segment of ['developers', 'enterprise', 'massMarket']) {
      asNumber(
        segmentShares[segment],
        `${path}.segmentShareServed.${segment}`,
        sourcePath,
      );
    }
  }
}

function validateFinal(value: unknown, endingDay: number, sourcePath: string): void {
  const final = asObject(value, 'final', sourcePath);
  validateNumberFields(final, FINAL_NUMBER_FIELDS, 'final', sourcePath);
  if (asInteger(final.day, 'final.day', sourcePath) !== endingDay) {
    throw new Error(`${sourcePath}: final.day must equal endingDay`);
  }
  const rivals = asArray(final.rivals, 'final.rivals', sourcePath);
  for (const [index, entry] of rivals.entries()) {
    const path = `final.rivals[${index}]`;
    const rival = asObject(entry, path, sourcePath);
    for (const field of ['id', 'name', 'strategy', 'status']) {
      asString(rival[field], `${path}.${field}`, sourcePath);
    }
    validateNumberFields(rival, ['capability', 'price', 'cash'], path, sourcePath);
    if (rival.exitDay !== undefined) {
      asInteger(rival.exitDay, `${path}.exitDay`, sourcePath);
    }
  }
}

function validateCompute(value: unknown, sourcePath: string): void {
  const compute = asObject(value, 'compute', sourcePath);
  validateNumberFields(compute, COMPUTE_NUMBER_FIELDS, 'compute', sourcePath);
  for (const [index, entry] of asArray(
    compute.scarcityByQuarter,
    'compute.scarcityByQuarter',
    sourcePath,
  ).entries()) {
    const path = `compute.scarcityByQuarter[${index}]`;
    validateNumberFields(
      asObject(entry, path, sourcePath),
      ['quarter', 'nonemptyShare', 'medianBacklogUnits', 'medianQuoteDays', 'medianQueueLength'],
      path,
      sourcePath,
    );
  }
  for (const [index, entry] of asArray(
    compute.rivalOrders,
    'compute.rivalOrders',
    sourcePath,
  ).entries()) {
    const path = `compute.rivalOrders[${index}]`;
    const order = asObject(entry, path, sourcePath);
    asString(order.lab, `${path}.lab`, sourcePath);
    asString(order.strategy, `${path}.strategy`, sourcePath);
    validateNumberFields(
      order,
      ['units', 'day', 'quarter', 'pricePerUnit', 'etaDays'],
      path,
      sourcePath,
    );
  }
}

function validateRivalOperations(value: unknown, sourcePath: string): void {
  for (const [index, entry] of asArray(value, 'rivalOperations', sourcePath).entries()) {
    const path = `rivalOperations[${index}]`;
    const operation = asObject(entry, path, sourcePath);
    asString(operation.lab, `${path}.lab`, sourcePath);
    asString(operation.strategy, `${path}.strategy`, sourcePath);
    validateNumberFields(
      operation,
      RIVAL_OPERATION_NUMBER_FIELDS,
      path,
      sourcePath,
    );
    const modelParams = asArray(operation.modelParamsB, `${path}.modelParamsB`, sourcePath);
    modelParams.forEach((params, paramsIndex) =>
      asNumber(params, `${path}.modelParamsB[${paramsIndex}]`, sourcePath),
    );
  }
}

function validateUserData(value: unknown, sourcePath: string): void {
  const userData = asObject(value, 'userData', sourcePath);
  asString(userData.retention, 'userData.retention', sourcePath);
  validateNumberFields(userData, USER_DATA_NUMBER_FIELDS, 'userData', sourcePath);
}

function validateArtifact(artifact: LoadedV06MatrixArtifact): ValidatedArtifact {
  const sourcePath = artifact.sourcePath;
  if (basename(sourcePath) !== artifact.fileName) {
    throw new Error(`${sourcePath}: filename metadata does not match the source path`);
  }
  validateFiniteNumbers(artifact.value, '$', sourcePath);
  const run = asObject(artifact.value, '$', sourcePath);
  const seed = asInteger(run.seed, 'seed', sourcePath);
  if (!V06_MATRIX_SEEDS.includes(seed)) {
    throw new Error(`${sourcePath}: seed must be in the final 1..20 matrix`);
  }
  const policy = asString(run.policy, 'policy', sourcePath);
  if (!V06_ALL_POLICIES.includes(policy as (typeof V06_ALL_POLICIES)[number])) {
    throw new Error(`${sourcePath}: policy ${policy} is not in the v0.6 final matrix`);
  }
  const config = asObject(run.config, 'config', sourcePath);
  const difficultyId = asString(config.difficultyId, 'config.difficultyId', sourcePath);
  if (!V06_DIFFICULTIES.includes(difficultyId as MatrixDifficulty)) {
    throw new Error(`${sourcePath}: unknown difficulty ${difficultyId}`);
  }
  if (config.rulesetId !== V06_MATRIX_RULESET_ID) {
    throw new Error(`${sourcePath}: ruleset must be ${V06_MATRIX_RULESET_ID}`);
  }
  if (config.eventsEnabled !== false) {
    throw new Error(`${sourcePath}: event cards must be disabled`);
  }
  if (asInteger(config.days, 'config.days', sourcePath) !== V06_MATRIX_HORIZON_DAYS) {
    throw new Error(`${sourcePath}: config.days must be ${V06_MATRIX_HORIZON_DAYS}`);
  }
  const expectedName = autoplayArtifactName(
    difficultyId as MatrixDifficulty,
    policy,
    seed,
  );
  if (artifact.fileName !== expectedName) {
    throw new Error(
      `${sourcePath}: filename must be ${expectedName}, got ${artifact.fileName}`,
    );
  }

  if (run.ending === undefined || run.endingDay === null) {
    throw new Error(`${sourcePath}: artifact must record a terminal ending`);
  }
  const ending = asObject(run.ending, 'ending', sourcePath);
  const primary = asString(ending.primary, 'ending.primary', sourcePath);
  if (!ENDINGS.has(primary as EndingId)) {
    throw new Error(`${sourcePath}: ending.primary ${primary} is unknown`);
  }
  const achieved = asArray(ending.achieved, 'ending.achieved', sourcePath);
  const achievedSet = new Set<string>();
  for (const [index, entry] of achieved.entries()) {
    const crown = asString(entry, `ending.achieved[${index}]`, sourcePath);
    if (!CROWN_ENDINGS.has(crown as CrownEndingId)) {
      throw new Error(`${sourcePath}: ending.achieved contains unknown crown ${crown}`);
    }
    if (achievedSet.has(crown)) {
      throw new Error(`${sourcePath}: ending.achieved contains duplicate crown ${crown}`);
    }
    achievedSet.add(crown);
  }
  if (
    (achieved.length > 0 && primary !== achieved[0]) ||
    (achieved.length === 0 && CROWN_ENDINGS.has(primary as CrownEndingId))
  ) {
    throw new Error(
      `${sourcePath}: ending.primary must be the first achieved crown or a non-crown headline`,
    );
  }
  const endingDay = asInteger(run.endingDay, 'endingDay', sourcePath);
  if (endingDay < 1 || endingDay > V06_MATRIX_HORIZON_DAYS) {
    throw new Error(`${sourcePath}: endingDay must be in the 1080-day horizon`);
  }

  validateQuarters(run.quarters, sourcePath);
  validateFinal(run.final, endingDay, sourcePath);
  validateCompute(run.compute, sourcePath);
  validateRivalOperations(run.rivalOperations, sourcePath);
  validateUserData(run.userData, sourcePath);
  const anomalies = asArray(run.anomalies, 'anomalies', sourcePath);
  if (anomalies.length > 0) {
    throw new Error(`${sourcePath}: artifact contains ${anomalies.length} anomalies`);
  }

  return artifact as ValidatedArtifact;
}

function matrixKey(run: AutoplayRun): string {
  return `${run.config.difficultyId}/${run.policy}/seed${run.seed}`;
}

function expectedMatrixKeys(): string[] {
  return V06_DIFFICULTIES.flatMap((difficultyId) =>
    V06_ALL_POLICIES.flatMap((policy) =>
      V06_MATRIX_SEEDS.map((seed) => `${difficultyId}/${policy}/seed${seed}`),
    ),
  );
}

function compareArtifacts(left: ValidatedArtifact, right: ValidatedArtifact): number {
  const difficulty =
    V06_DIFFICULTIES.indexOf(left.value.config.difficultyId) -
    V06_DIFFICULTIES.indexOf(right.value.config.difficultyId);
  if (difficulty !== 0) return difficulty;
  const policy =
    V06_ALL_POLICIES.indexOf(left.value.policy as (typeof V06_ALL_POLICIES)[number]) -
    V06_ALL_POLICIES.indexOf(right.value.policy as (typeof V06_ALL_POLICIES)[number]);
  if (policy !== 0) return policy;
  return left.value.seed - right.value.seed;
}

function requireMaintainedSurvival(artifacts: readonly ValidatedArtifact[]): void {
  for (const artifact of artifacts) {
    const run = artifact.value;
    if (
      run.endingDay !== V06_MATRIX_HORIZON_DAYS ||
      run.final.day !== V06_MATRIX_HORIZON_DAYS ||
      run.quarters.length !== 12 ||
      run.final.cash <= 0
    ) {
      throw new Error(
        `${artifact.sourcePath}: maintained policy ${run.policy} must survive all 1080 days with 12 quarters and positive cash`,
      );
    }
  }
}

function auditMaintained(artifacts: readonly ValidatedArtifact[]): {
  crownMembership: Record<string, CrownMembershipRate>;
  mediocre: V06MatrixAudit['mediocre'];
} {
  requireMaintainedSurvival(artifacts);
  const cheap = artifacts.filter((artifact) => artifact.value.policy === 'cheap');
  const cheapFrontier = cheap.find((artifact) =>
    artifact.value.ending.achieved.includes('frontierLab'),
  );
  if (cheapFrontier) {
    throw new Error(`${cheapFrontier.sourcePath}: cheap must never achieve frontierLab`);
  }

  const mediocre = artifacts.filter((artifact) => artifact.value.policy === 'mediocre');
  for (const artifact of mediocre) {
    const headline = artifact.value.ending.primary;
    if (
      (headline !== 'alsoRan' && headline !== 'marketIrrelevance') ||
      artifact.value.ending.achieved.length !== 0
    ) {
      throw new Error(
        `${artifact.sourcePath}: mediocre must survive with an alsoRan or marketIrrelevance headline and empty achieved crowns`,
      );
    }
  }

  const crownMembership: Record<string, CrownMembershipRate> = {};
  for (const [policy, target] of Object.entries(TARGET_CROWNS)) {
    const mine = artifacts.filter((artifact) => artifact.value.policy === policy);
    const achieved = mine.filter((artifact) =>
      artifact.value.ending.achieved.includes(target),
    ).length;
    crownMembership[policy] = {
      target,
      achieved,
      total: mine.length,
      rate: mine.length === 0 ? 0 : achieved / mine.length,
    };
  }
  return {
    crownMembership,
    mediocre: {
      survivingCells: mediocre.length,
      emptyAchievedCells: mediocre.filter(
        (artifact) => artifact.value.ending.achieved.length === 0,
      ).length,
    },
  };
}

function auditControls(artifacts: readonly ValidatedArtifact[]): V06MatrixAudit['controls'] {
  let starveInferenceCells = 0;
  let doNothingFailureGradientCells = 0;
  let doNothingAlsoRanCells = 0;
  let doNothingMarketIrrelevanceCells = 0;
  let doNothingBankruptCells = 0;
  for (const artifact of artifacts) {
    const run = artifact.value;
    if (run.ending.achieved.length !== 0) {
      throw new Error(
        `${artifact.sourcePath}: ${run.policy} failure-gradient control ending.achieved must be empty`,
      );
    }
    if (run.policy === 'starve-inference') {
      if (run.ending.primary !== 'operatingCollapse' || run.endingDay !== 540) {
        throw new Error(
          `${artifact.sourcePath}: starve-inference must end operatingCollapse on day 540`,
        );
      }
      starveInferenceCells += 1;
      continue;
    }
    const frontier = run.config.difficultyId === 'frontier';
    if (frontier) {
      if (
        run.ending.primary !== 'bankrupt' ||
        run.endingDay >= V06_MATRIX_HORIZON_DAYS ||
        run.final.cash >= 0
      ) {
        throw new Error(
          `${artifact.sourcePath}: frontier do-nothing must end bankrupt before day 1080 with negative cash`,
        );
      }
      doNothingBankruptCells += 1;
    } else {
      if (
        (run.ending.primary !== 'alsoRan' &&
          run.ending.primary !== 'marketIrrelevance') ||
        run.endingDay !== V06_MATRIX_HORIZON_DAYS ||
        run.final.cash < 0
      ) {
        throw new Error(
          `${artifact.sourcePath}: ${run.config.difficultyId} do-nothing must be a solvent, empty-achieved failure-gradient ending on day 1080`,
        );
      }
      doNothingFailureGradientCells += 1;
      if (run.ending.primary === 'alsoRan') doNothingAlsoRanCells += 1;
      else doNothingMarketIrrelevanceCells += 1;
    }
  }
  return {
    starveInferenceCells,
    doNothingFailureGradientCells,
    doNothingAlsoRanCells,
    doNothingMarketIrrelevanceCells,
    doNothingBankruptCells,
  };
}

function auditPrivacyFlywheel(
  artifacts: readonly ValidatedArtifact[],
): V06MatrixAudit['privacyFlywheel'] {
  const privacy = artifacts.filter(
    (artifact) => artifact.value.policy === 'privacy-enterprise',
  );
  const flywheel = artifacts.filter(
    (artifact) => artifact.value.policy === 'consumer-flywheel',
  );
  const flywheelByCell = new Map(
    flywheel.map((artifact) => [
      `${artifact.value.config.difficultyId}/seed${artifact.value.seed}`,
      artifact,
    ]),
  );
  let flywheelHigherCorpusCells = 0;
  let flywheelHigherRetainedDataCells = 0;
  let flywheelSyntheticCells = 0;
  let privacyHigherTrustCells = 0;
  for (const privacyArtifact of privacy) {
    const privacyRun = privacyArtifact.value;
    if (privacyRun.userData.retention !== 'zero-retention') {
      throw new Error(
        `${privacyArtifact.sourcePath}: privacy-enterprise must report zero-retention`,
      );
    }
    const key = `${privacyRun.config.difficultyId}/seed${privacyRun.seed}`;
    const flywheelArtifact = flywheelByCell.get(key);
    if (!flywheelArtifact) {
      throw new Error(`${privacyArtifact.sourcePath}: missing consumer-flywheel pair`);
    }
    const flywheelRun = flywheelArtifact.value;
    if (flywheelRun.userData.retention !== 'standard-retention') {
      throw new Error(
        `${flywheelArtifact.sourcePath}: consumer-flywheel must report standard-retention`,
      );
    }
    if (flywheelRun.userData.corpusTokensB <= privacyRun.userData.corpusTokensB) {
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
    flywheelSyntheticCells += 1;
    if (privacyRun.final.trust > flywheelRun.final.trust) {
      privacyHigherTrustCells += 1;
    }
  }
  return {
    pairedCells: privacy.length,
    flywheelHigherCorpusCells,
    flywheelHigherRetainedDataCells,
    flywheelSyntheticCells,
    privacyHigherTrustCells,
  };
}

export function validateV06MatrixArtifacts(
  artifacts: readonly LoadedV06MatrixArtifact[],
): ValidatedV06Matrix {
  const byKey = new Map<string, ValidatedArtifact>();
  for (const sourceArtifact of artifacts) {
    const artifact = validateArtifact(sourceArtifact);
    const key = matrixKey(artifact.value);
    const existing = byKey.get(key);
    if (existing) {
      throw new Error(
        `duplicate matrix cell ${key}: ${existing.sourcePath} and ${artifact.sourcePath}`,
      );
    }
    byKey.set(key, artifact);
  }
  const missing = expectedMatrixKeys().filter((key) => !byKey.has(key));
  if (missing.length > 0) {
    throw new Error(
      `matrix is missing ${missing.length} expected cells: ${missing.slice(0, 8).join(', ')}`,
    );
  }
  if (byKey.size !== 540) {
    throw new Error(`matrix must contain exactly 540 unique cells, got ${byKey.size}`);
  }
  const ordered = [...byKey.values()].sort(compareArtifacts);
  const maintainedArtifacts = ordered.filter((artifact) =>
    V06_MAINTAINED_POLICIES.includes(artifact.value.policy as MaintainedPolicy),
  );
  const controlArtifacts = ordered.filter((artifact) =>
    V06_CONTROL_POLICIES.includes(
      artifact.value.policy as (typeof V06_CONTROL_POLICIES)[number],
    ),
  );
  if (maintainedArtifacts.length !== 420 || controlArtifacts.length !== 120) {
    throw new Error(
      `matrix split must be 420 maintained and 120 controls, got ${maintainedArtifacts.length} and ${controlArtifacts.length}`,
    );
  }
  const maintainedAudit = auditMaintained(maintainedArtifacts);
  const audit: V06MatrixAudit = {
    crownMembership: maintainedAudit.crownMembership,
    mediocre: maintainedAudit.mediocre,
    controls: auditControls(controlArtifacts),
    privacyFlywheel: auditPrivacyFlywheel(maintainedArtifacts),
  };
  return {
    runs: ordered.map((artifact) => artifact.value),
    maintained: maintainedArtifacts.map((artifact) => artifact.value),
    controls: controlArtifacts.map((artifact) => artifact.value),
    audit,
    artifacts: {
      maintained: maintainedArtifacts,
      controls: controlArtifacts,
    },
  };
}

export function loadV06MatrixArtifacts(
  shardRoots: readonly string[],
): LoadedV06MatrixArtifact[] {
  if (shardRoots.length !== 4) {
    throw new Error(
      `the final matrix requires exactly four selected shard roots, got ${shardRoots.length}`,
    );
  }
  const resolvedRoots = shardRoots.map((root) => resolve(root));
  if (new Set(resolvedRoots).size !== resolvedRoots.length) {
    throw new Error('selected shard roots must be unique');
  }
  const artifacts: LoadedV06MatrixArtifact[] = [];
  for (const shardRoot of resolvedRoots) {
    if (!existsSync(shardRoot) || !statSync(shardRoot).isDirectory()) {
      throw new Error(`selected shard root is not a directory: ${shardRoot}`);
    }
    const entries = readdirSync(shardRoot, { withFileTypes: true }).sort(
      (left, right) => left.name.localeCompare(right.name),
    );
    for (const entry of entries) {
      if (!entry.isFile()) {
        throw new Error(
          `selected shard root contains a non-file entry: ${join(shardRoot, entry.name)}`,
        );
      }
      if (entry.name !== 'report.md' && !entry.name.endsWith('.json')) {
        throw new Error(
          `selected shard root contains an unexpected file: ${join(shardRoot, entry.name)}`,
        );
      }
    }
    const reportCount = entries.filter((entry) => entry.name === 'report.md').length;
    const jsonEntries = entries.filter((entry) => entry.name.endsWith('.json'));
    if (reportCount !== 1 || jsonEntries.length !== 135 || entries.length !== 136) {
      throw new Error(
        `${shardRoot}: each selected shard must contain exactly 135 JSON artifacts and one report.md`,
      );
    }
    for (const entry of jsonEntries) {
      const sourcePath = join(shardRoot, entry.name);
      const sourceBytes = readFileSync(sourcePath);
      const jsonText = sourceBytes.toString('utf8');
      let value: unknown;
      try {
        value = JSON.parse(jsonText) as unknown;
      } catch (error) {
        throw new Error(
          `${sourcePath}: invalid JSON: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      artifacts.push({
        sourcePath,
        fileName: entry.name,
        jsonText,
        sourceBytes,
        value: value as AutoplayRun,
      });
    }
  }
  return artifacts;
}

function sha256(content: string | Buffer): string {
  return createHash('sha256').update(content).digest('hex');
}

function manifestFor(artifacts: readonly ValidatedArtifact[]): string {
  return [...artifacts]
    .sort((left, right) => left.fileName.localeCompare(right.fileName))
    .map(
      (artifact) =>
        `${sha256(artifact.sourceBytes ?? artifact.jsonText)}  ${artifact.fileName}`,
    )
    .join('\n') + '\n';
}

function manifestForDirectory(
  directory: string,
  artifacts: readonly ValidatedArtifact[],
): string {
  return [...artifacts]
    .sort((left, right) => left.fileName.localeCompare(right.fileName))
    .map((artifact) => {
      const bytes = readFileSync(join(directory, artifact.fileName));
      return `${sha256(bytes)}  ${artifact.fileName}`;
    })
    .join('\n') + '\n';
}

interface PreparedPublication {
  readonly report: string;
  readonly manifest: string;
  readonly reportSha256: string;
  readonly manifestSha256: string;
}

function preparePublication(
  runs: readonly AutoplayRun[],
  artifacts: readonly ValidatedArtifact[],
  runstamp: string,
  expectedHeader: string,
): PreparedPublication {
  const report = renderAutoplayReport([...runs], { runstamp });
  if (!report.includes(expectedHeader)) {
    throw new Error(`canonical report for ${runstamp} has an unexpected matrix header`);
  }
  const manifest = manifestFor(artifacts);
  return {
    report,
    manifest,
    reportSha256: sha256(report),
    manifestSha256: sha256(manifest),
  };
}

function assertPublicationTargetsAbsent(paths: readonly string[]): void {
  for (const path of paths) {
    if (existsSync(path)) {
      throw new Error(`publication target already exists: ${path}`);
    }
  }
}

function writePublicationDirectory(
  directory: string,
  artifacts: readonly ValidatedArtifact[],
  prepared: PreparedPublication,
): void {
  mkdirSync(directory);
  for (const artifact of artifacts) {
    const sourceBytes = readFileSync(artifact.sourcePath);
    const expectedBytes = artifact.sourceBytes ?? Buffer.from(artifact.jsonText);
    if (!sourceBytes.equals(expectedBytes)) {
      throw new Error(
        `source artifact changed after validation: ${artifact.sourcePath}`,
      );
    }
    const destination = join(directory, artifact.fileName);
    copyFileSync(
      artifact.sourcePath,
      destination,
      fsConstants.COPYFILE_EXCL,
    );
    if (!readFileSync(destination).equals(expectedBytes)) {
      throw new Error(`copied artifact does not match validated bytes: ${destination}`);
    }
  }
  writeFileSync(join(directory, 'report.md'), prepared.report, { flag: 'wx' });
  const expectedFileCount = artifacts.length + 1;
  if (readdirSync(directory).length !== expectedFileCount) {
    throw new Error(
      `staging directory ${directory} must contain exactly ${expectedFileCount} files`,
    );
  }
}

function verifyPublicationDirectory(
  directory: string,
  artifacts: readonly ValidatedArtifact[],
  prepared: PreparedPublication,
): PreparedPublication {
  const report = readFileSync(join(directory, 'report.md'), 'utf8');
  const manifest = manifestForDirectory(directory, artifacts);
  const reportSha256 = sha256(report);
  const manifestSha256 = sha256(manifest);
  if (
    report !== prepared.report ||
    manifest !== prepared.manifest ||
    reportSha256 !== prepared.reportSha256 ||
    manifestSha256 !== prepared.manifestSha256
  ) {
    throw new Error(`staged publication bytes failed verification: ${directory}`);
  }
  return { report, manifest, reportSha256, manifestSha256 };
}

function auditDocument(
  options: ConsolidateV06MatrixOptions,
  validated: ValidatedV06Matrix,
  maintained: PreparedPublication,
  controls: PreparedPublication,
): string {
  return `${JSON.stringify(
    {
      schemaVersion: 1,
      rulesetId: V06_MATRIX_RULESET_ID,
      horizonDays: V06_MATRIX_HORIZON_DAYS,
      eventsEnabled: false,
      seeds: V06_MATRIX_SEEDS,
      difficulties: V06_DIFFICULTIES,
      maintainedPolicies: V06_MAINTAINED_POLICIES,
      controlPolicies: V06_CONTROL_POLICIES,
      selectedShardRoots: options.shardRoots.map((root) => resolve(root)),
      counts: {
        source: validated.runs.length,
        maintained: validated.maintained.length,
        controls: validated.controls.length,
      },
      audit: validated.audit,
      hashes: {
        maintained: {
          reportSha256: maintained.reportSha256,
          jsonManifestSha256: maintained.manifestSha256,
        },
        controls: {
          reportSha256: controls.reportSha256,
          jsonManifestSha256: controls.manifestSha256,
        },
      },
    },
    null,
    2,
  )}\n`;
}

/** Publish prepared directories, then verify them as one logical transaction.
 * Each directory rename is atomic. If a later rename or verification fails,
 * every completed rename is reversed before the error leaves this function. */
export function publishV06MatrixDirectories(
  moves: readonly V06MatrixDirectoryMove[],
  verify: () => void,
  rename: DirectoryRename = renameSync,
): void {
  let publishedCount = 0;
  try {
    for (const move of moves) {
      rename(move.source, move.destination);
      publishedCount += 1;
    }
    verify();
  } catch (error) {
    const rollbackErrors: unknown[] = [];
    for (let index = publishedCount - 1; index >= 0; index -= 1) {
      const move = moves[index]!;
      if (existsSync(move.destination) && !existsSync(move.source)) {
        try {
          rename(move.destination, move.source);
        } catch (rollbackError) {
          rollbackErrors.push(rollbackError);
        }
      }
    }
    if (rollbackErrors.length > 0) {
      throw new AggregateError(
        [error, ...rollbackErrors],
        'matrix publication failed and rollback was incomplete',
      );
    }
    throw error;
  }
}

export function consolidateV06Matrix(
  options: ConsolidateV06MatrixOptions,
): V06MatrixConsolidationResult {
  const artifacts = loadV06MatrixArtifacts(options.shardRoots);
  const validated = validateV06MatrixArtifacts(artifacts);
  const outputRoot = resolve(options.outputRoot);
  const maintainedDirectory = join(outputRoot, V06_MAINTAINED_RUNSTAMP);
  const controlsDirectory = join(outputRoot, V06_CONTROLS_RUNSTAMP);
  const integrityDirectory = join(
    outputRoot,
    '_integrity',
    V06_INTEGRITY_RUNSTAMP,
  );
  assertPublicationTargetsAbsent([
    maintainedDirectory,
    controlsDirectory,
    integrityDirectory,
  ]);

  const maintained = preparePublication(
    validated.maintained,
    validated.artifacts.maintained,
    V06_MAINTAINED_RUNSTAMP,
    '- runs: 420 (3 difficulties x 7 policies x 20 seeds)',
  );
  const controls = preparePublication(
    validated.controls,
    validated.artifacts.controls,
    V06_CONTROLS_RUNSTAMP,
    '- runs: 120 (3 difficulties x 2 policies x 20 seeds)',
  );
  const result: V06MatrixConsolidationResult = {
    dryRun: options.dryRun === true,
    sourceArtifactCount: validated.runs.length,
    maintained: {
      directory: maintainedDirectory,
      jsonCount: validated.maintained.length,
      reportSha256: maintained.reportSha256,
      manifestSha256: maintained.manifestSha256,
    },
    controls: {
      directory: controlsDirectory,
      jsonCount: validated.controls.length,
      reportSha256: controls.reportSha256,
      manifestSha256: controls.manifestSha256,
    },
    integrityDirectory,
    audit: validated.audit,
  };
  if (options.dryRun) return result;

  mkdirSync(outputRoot, { recursive: true });
  mkdirSync(join(outputRoot, '_integrity'), { recursive: true });
  const stageRoot = mkdtempSync(join(outputRoot, '.v06-matrix-audit-stage-'));
  const stagedMaintained = join(stageRoot, V06_MAINTAINED_RUNSTAMP);
  const stagedControls = join(stageRoot, V06_CONTROLS_RUNSTAMP);
  const stagedIntegrity = join(stageRoot, V06_INTEGRITY_RUNSTAMP);
  const moves: V06MatrixDirectoryMove[] = [
    { source: stagedMaintained, destination: maintainedDirectory },
    { source: stagedControls, destination: controlsDirectory },
    { source: stagedIntegrity, destination: integrityDirectory },
  ];
  try {
    writePublicationDirectory(
      stagedMaintained,
      validated.artifacts.maintained,
      maintained,
    );
    writePublicationDirectory(
      stagedControls,
      validated.artifacts.controls,
      controls,
    );
    const verifiedMaintained = verifyPublicationDirectory(
      stagedMaintained,
      validated.artifacts.maintained,
      maintained,
    );
    const verifiedControls = verifyPublicationDirectory(
      stagedControls,
      validated.artifacts.controls,
      controls,
    );
    mkdirSync(stagedIntegrity);
    writeFileSync(
      join(stagedIntegrity, 'maintained-json-sha256.txt'),
      verifiedMaintained.manifest,
      { flag: 'wx' },
    );
    writeFileSync(
      join(stagedIntegrity, 'controls-json-sha256.txt'),
      verifiedControls.manifest,
      { flag: 'wx' },
    );
    writeFileSync(
      join(stagedIntegrity, 'report-sha256.txt'),
      `${verifiedMaintained.reportSha256}  ${V06_MAINTAINED_RUNSTAMP}/report.md\n` +
        `${verifiedControls.reportSha256}  ${V06_CONTROLS_RUNSTAMP}/report.md\n`,
      { flag: 'wx' },
    );
    writeFileSync(
      join(stagedIntegrity, 'manifest-sha256.txt'),
      `${verifiedMaintained.manifestSha256}  maintained-json-sha256.txt\n` +
        `${verifiedControls.manifestSha256}  controls-json-sha256.txt\n`,
      { flag: 'wx' },
    );
    writeFileSync(
      join(stagedIntegrity, 'audit.json'),
      auditDocument(options, validated, verifiedMaintained, verifiedControls),
      { flag: 'wx' },
    );

    assertPublicationTargetsAbsent([
      maintainedDirectory,
      controlsDirectory,
      integrityDirectory,
    ]);
    publishV06MatrixDirectories(
      moves,
      () => {
        verifyPublicationDirectory(
          maintainedDirectory,
          validated.artifacts.maintained,
          verifiedMaintained,
        );
        verifyPublicationDirectory(
          controlsDirectory,
          validated.artifacts.controls,
          verifiedControls,
        );
      },
    );
  } finally {
    rmSync(stageRoot, { recursive: true, force: true });
  }
  return result;
}
