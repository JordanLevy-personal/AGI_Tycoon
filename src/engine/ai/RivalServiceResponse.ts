import {
  DAYS_PER_QUARTER,
  GPU_RENT_PER_QUARTER,
  RIVAL_PRICE_REANCHOR_FRACTION,
  RIVAL_PRICE_REANCHOR_HEALTHY_DAYS,
  RIVAL_PRICE_UNDERCUT_FRACTION,
} from '../constants';
import type {
  ActorDayStats,
  PlayerAction,
  RivalStrategy,
} from '../types';
import {
  CURRENT_BASE_RULESET,
  type RivalRules,
} from '../core/rules';
import {
  cheapMarginPriceTarget,
  isOffAnchor,
  reanchoredPrice,
  repairedPrice,
} from './RivalPricing';

export const SERVICE_OUTAGE_THRESHOLD = 0.05;
export const SERVICE_SATURATION_THRESHOLD = 0.98;
export const PROFITABLE_RENT_MULTIPLIER = 1.1;

/**
 * The smallest settled operating record needed to distinguish an outage from
 * unused capacity and to test whether one more rented GPU can pay for itself.
 */
export type RivalServiceEvidence = Pick<
  ActorDayStats,
  | 'day'
  | 'demandTokens'
  | 'degradation'
  | 'revenueToday'
  | 'freeGpus'
  | 'gpusServing'
  | 'models'
> &
  Partial<Pick<ActorDayStats, 'costToday' | 'netToday'>>;

export interface RivalServiceModel {
  id: string;
  price: number;
}

export interface RivalServiceTrainingRun {
  id: string;
  autoReserve?: boolean;
}

/**
 * A narrow, immutable decision boundary. The caller is responsible for
 * supplying eligible research nodes, keeping tech-tree validation outside this
 * operating policy and inside the canonical action pipeline.
 */
export interface RivalServiceResponseInput {
  day: number;
  strategy: RivalStrategy;
  currentRentedGpus: number;
  /** Live $/GPU/quarter from the shared compute market. Defaults to the
   * reference rate, which is what a pre-Cycle-3 caller assumed. */
  rentPerQuarter?: number;
  evidence?: RivalServiceEvidence;
  servingModel?: RivalServiceModel;
  trainingRuns: readonly RivalServiceTrainingRun[];
  eligibleResearchNodeIds: readonly string[];
  currentResearchFocusNodeId?: string;
  /** What the *active* program says this model should cost. Omitted leaves
   * the pre-Cycle-2 behaviour: repair with no ceiling and no reversion. */
  doctrinePrice?: number;
  /** Consecutive settled days served without a material outage. */
  healthyServiceDays?: number;
  /** True on the tick a strategic pivot changed the active program — and so
   * changed the price the lab is meant to be charging. */
  programChanged?: boolean;
  /** Balance pass 2: somebody on sale today beats this lab's flagship on both
   * capability and price. A dominated offer is one nobody rational buys, so the
   * lab answers now rather than waiting out a healthy window. */
  dominated?: boolean;
}

export interface RivalServiceDoctrine {
  strategy: RivalStrategy;
  /** Largest instant rental increase this strategy tolerates at one review. */
  maximumRentalStep: number;
  /** Bounded price repair when serving another token would lose money. */
  priceRepairFraction: number;
  /** Strategy-specific preference among currently eligible efficiency work. */
  inferenceResearchPriority: readonly string[];
}

export type RivalServiceResponseRule =
  | 'no-causal-evidence'
  | 'healthy-service'
  | 'profitable-margin-cut'
  | 'healthy-price-reanchor'
  | 'pivot-price-reanchor'
  | 'dominated-price-cut'
  | 'outage-not-saturated'
  | 'profitable-capacity-recovery'
  | 'unprofitable-service-repair';

export interface RivalServiceResponse {
  actions: PlayerAction[];
  ruleId: RivalServiceResponseRule;
  evidenceDay?: number;
  rationale: string;
}

export const RIVAL_SERVICE_DOCTRINES: Readonly<
  Record<RivalStrategy, RivalServiceDoctrine>
> = {
  frontier: {
    strategy: 'frontier',
    maximumRentalStep: 32,
    priceRepairFraction: 0.05,
    inferenceResearchPriority: [
      'moe',
      'quantization',
      'speculativeDecoding',
      'longContext',
    ],
  },
  cheap: {
    strategy: 'cheap',
    maximumRentalStep: 8,
    priceRepairFraction: 0.15,
    inferenceResearchPriority: [
      'quantization',
      'speculativeDecoding',
      'distillation',
    ],
  },
  open: {
    strategy: 'open',
    maximumRentalStep: 12,
    priceRepairFraction: 0.06,
    inferenceResearchPriority: [
      'quantization',
      'speculativeDecoding',
      'moe',
    ],
  },
  enterprise: {
    strategy: 'enterprise',
    maximumRentalStep: 24,
    priceRepairFraction: 0.1,
    inferenceResearchPriority: [
      'speculativeDecoding',
      'quantization',
      'longContext',
    ],
  },
};

function noActions(
  ruleId: RivalServiceResponseRule,
  rationale: string,
  evidenceDay?: number,
): RivalServiceResponse {
  return {
    actions: [],
    ruleId,
    ...(evidenceDay !== undefined ? { evidenceDay } : {}),
    rationale,
  };
}

function finiteNonNegative(value: number): number {
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

function isSaturated(evidence: RivalServiceEvidence): boolean {
  if (finiteNonNegative(evidence.demandTokens) <= 0) {
    return false;
  }
  const freeGpus = finiteNonNegative(evidence.freeGpus);
  const servingGpus = finiteNonNegative(evidence.gpusServing);
  if (freeGpus === 0) {
    return true;
  }
  return servingGpus / freeGpus >= SERVICE_SATURATION_THRESHOLD;
}

function rentalStep(
  evidence: RivalServiceEvidence,
  doctrine: RivalServiceDoctrine,
): number {
  const degradation = Math.min(
    1,
    finiteNonNegative(evidence.degradation),
  );
  const serviceLevel = Math.max(0.01, 1 - degradation);
  const servingGpus = finiteNonNegative(evidence.gpusServing);
  const freeGpus = finiteNonNegative(evidence.freeGpus);
  const estimatedRequiredGpus = servingGpus / serviceLevel;
  const estimatedShortfall = Math.max(
    1,
    Math.ceil(estimatedRequiredGpus - freeGpus),
  );
  return Math.min(doctrine.maximumRentalStep, estimatedShortfall);
}

function priceRepairAction(
  model: RivalServiceModel | undefined,
  doctrine: RivalServiceDoctrine,
  doctrinePrice: number | undefined,
): PlayerAction | undefined {
  if (!model || !Number.isFinite(model.price) || model.price <= 0) {
    return undefined;
  }
  const price = repairedPrice(
    model.price,
    doctrinePrice,
    doctrine.priceRepairFraction,
  );
  if (price === model.price) {
    return undefined;
  }
  return { type: 'setPrice', modelId: model.id, price };
}

/**
 * The reversion half of price repair. A lab that has served cleanly for a
 * sustained window — or has just pivoted into a different program — walks its
 * price one step back toward what that program charges.
 */
type ReanchorRule =
  | 'healthy-price-reanchor'
  | 'pivot-price-reanchor'
  | 'dominated-price-cut';

function _priceReanchorAction(
  input: RivalServiceResponseInput,
  rivalRules: RivalRules,
): { action: PlayerAction; ruleId: ReanchorRule } | undefined {
  const model = input.servingModel;
  const anchor = input.doctrinePrice;
  if (
    !model ||
    anchor === undefined ||
    !Number.isFinite(anchor) ||
    anchor <= 0 ||
    !Number.isFinite(model.price) ||
    model.price <= 0 ||
    !isOffAnchor(model.price, anchor)
  ) {
    return undefined;
  }

  const pivoted = input.programChanged === true;
  const settled =
    (input.healthyServiceDays ?? 0) >= RIVAL_PRICE_REANCHOR_HEALTHY_DAYS;
  // Balance pass 2. Domination is only an argument for coming DOWN: a lab
  // beaten on both axes whose anchor sits above its price has a capability
  // problem, not a pricing one, and raising the tag would be the wrong answer.
  const undercutting = input.dominated === true && anchor < model.price;
  // Once a CheapMind actor has model-level books, its ordinary healthy price
  // posture comes from that model's realized margin. Generic mean reversion
  // would otherwise undo the margin floor at the next healthy review. Pivots
  // and market domination remain explicit reasons to change posture.
  const hasModelBooks =
    rivalRules.modelMarginPricingEnabled &&
    input.evidence?.models !== undefined;
  if (
    input.strategy === 'cheap' &&
    hasModelBooks &&
    !pivoted &&
    !undercutting
  ) {
    return undefined;
  }
  if (!pivoted && !settled && !undercutting) {
    return undefined;
  }

  const price = reanchoredPrice(
    model.price,
    anchor,
    undercutting ? RIVAL_PRICE_UNDERCUT_FRACTION : RIVAL_PRICE_REANCHOR_FRACTION,
  );
  if (price === model.price) {
    return undefined;
  }
  return {
    action: { type: 'setPrice', modelId: model.id, price },
    ruleId: undercutting
      ? 'dominated-price-cut'
      : pivoted
        ? 'pivot-price-reanchor'
        : 'healthy-price-reanchor',
  };
}

function _reanchorResponse(
  input: RivalServiceResponseInput,
  evidenceDay: number,
  rivalRules: RivalRules,
): RivalServiceResponse | undefined {
  const reanchor = _priceReanchorAction(input, rivalRules);
  if (!reanchor) {
    return undefined;
  }
  return {
    actions: [reanchor.action],
    ruleId: reanchor.ruleId,
    evidenceDay,
    rationale: _reanchorRationale(input.strategy, reanchor.ruleId),
  };
}

function _profitableMarginResponse(
  input: RivalServiceResponseInput,
  evidence: RivalServiceEvidence,
): RivalServiceResponse | undefined {
  if (
    input.strategy !== 'cheap' ||
    !input.servingModel ||
    input.doctrinePrice === undefined
  ) {
    return undefined;
  }
  const modelEvidence = evidence.models?.find(
    (model) => model.modelId === input.servingModel?.id,
  );
  if (!modelEvidence) {
    return undefined;
  }
  const price = cheapMarginPriceTarget(
    input.servingModel.price,
    input.doctrinePrice,
    {
      revenue: modelEvidence.revenue,
      cost: modelEvidence.cost,
    },
  );
  if (price === undefined) {
    return undefined;
  }
  return {
    actions: [
      { type: 'setPrice', modelId: input.servingModel.id, price },
    ],
    ruleId: 'profitable-margin-cut',
    evidenceDay: evidence.day,
    rationale:
      'cheap lowers price by one bounded step because its settled operating margin can fund the cut.',
  };
}

function _reanchorRationale(
  strategy: RivalStrategy,
  ruleId: ReanchorRule,
): string {
  switch (ruleId) {
    case 'dominated-price-cut':
      return `${strategy} cuts price: a better model is on sale for less, and nobody buys a dominated one.`;
    case 'pivot-price-reanchor':
      return `${strategy} repositions price toward what its active program charges.`;
    case 'healthy-price-reanchor':
      return `${strategy} walks an emergency price repair back toward its doctrine after a sustained healthy window.`;
  }
}

function efficiencyFocusAction(
  input: RivalServiceResponseInput,
  doctrine: RivalServiceDoctrine,
): PlayerAction | undefined {
  const eligible = new Set(input.eligibleResearchNodeIds);
  const nodeId = doctrine.inferenceResearchPriority.find(
    (candidate) =>
      candidate !== input.currentResearchFocusNodeId &&
      eligible.has(candidate),
  );
  return nodeId ? { type: 'setResearchFocus', nodeId } : undefined;
}

/**
 * Choose a bounded, strategy-specific response from a settled prior-day book.
 *
 * Profitable saturated demand gets capacity and nothing else. When another
 * rented GPU cannot cover its daily rent, the controller instead protects
 * serving compute, makes one bounded price repair, and selects eligible
 * inference-efficiency research. Mutation and validation remain the shared
 * canonical action executor's responsibility.
 */
export function selectRivalServiceResponse(
  input: RivalServiceResponseInput,
  rivalRules: RivalRules = CURRENT_BASE_RULESET.rivals,
): RivalServiceResponse {
  const evidence = input.evidence;
  if (!evidence || evidence.day >= input.day) {
    return noActions(
      'no-causal-evidence',
      'No settled prior-day service result is available.',
    );
  }

  const degradation = finiteNonNegative(evidence.degradation);
  if (degradation < SERVICE_OUTAGE_THRESHOLD) {
    return (
      (rivalRules.modelMarginPricingEnabled
        ? _profitableMarginResponse(input, evidence)
        : undefined) ??
      _reanchorResponse(input, evidence.day, rivalRules) ??
      noActions(
        'healthy-service',
        'Service degradation remains below the operating response threshold.',
        evidence.day,
      )
    );
  }

  if (!isSaturated(evidence)) {
    // Capacity is not the problem, so a pivot's price posture still lands.
    return (
      _reanchorResponse(input, evidence.day, rivalRules) ??
      noActions(
        'outage-not-saturated',
        'The service issue is not caused by saturated inference capacity.',
        evidence.day,
      )
    );
  }

  const doctrine = RIVAL_SERVICE_DOCTRINES[input.strategy];
  const dailyRentPerGpu =
    (input.rentPerQuarter ?? GPU_RENT_PER_QUARTER) / DAYS_PER_QUARTER;
  const servingGpus = finiteNonNegative(evidence.gpusServing);
  const revenuePerServingGpu =
    servingGpus > 0
      ? finiteNonNegative(evidence.revenueToday) / servingGpus
      : 0;
  const profitableRentalThreshold =
    dailyRentPerGpu * PROFITABLE_RENT_MULTIPLIER;
  const capacityIsProfitable =
    revenuePerServingGpu +
      Math.max(1e-9, profitableRentalThreshold * 1e-12) >=
    profitableRentalThreshold;

  if (capacityIsProfitable) {
    const currentRentals = Math.round(
      finiteNonNegative(input.currentRentedGpus),
    );
    const targetRentals =
      currentRentals + rentalStep(evidence, doctrine);
    return {
      actions: [{ type: 'setRentedGpus', count: targetRentals }],
      ruleId: 'profitable-capacity-recovery',
      evidenceDay: evidence.day,
      rationale: `${input.strategy} adds bounded rental capacity because realized revenue per serving GPU covers at least 1.10x daily rent.`,
    };
  }

  const actions: PlayerAction[] = input.trainingRuns
    .filter((run) => !run.autoReserve)
    .map((run) => ({
      type: 'setTrainingAutoReserve',
      runId: run.id,
      autoReserve: true,
    }));
  const priceAction = priceRepairAction(
    input.servingModel,
    doctrine,
    input.doctrinePrice,
  );
  if (priceAction) {
    actions.push(priceAction);
  }
  const focusAction = efficiencyFocusAction(input, doctrine);
  if (focusAction) {
    actions.push(focusAction);
  }

  return {
    actions,
    ruleId: 'unprofitable-service-repair',
    evidenceDay: evidence.day,
    rationale: `${input.strategy} protects serving compute and unit economics instead of renting into an unprofitable outage.`,
  };
}
