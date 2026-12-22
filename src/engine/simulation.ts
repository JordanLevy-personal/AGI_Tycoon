import {
  AUTO_RENT_DEFAULT_MAX_GPUS,
  AUTO_RENT_DEFAULT_MAX_RATE,
  AUTO_RENT_HEADROOM,
  AUTO_RENT_RELEASE_SLACK,
  DAYS_PER_QUARTER,
  DISTILL_CAPABILITY_FACTOR,
  DISTILL_COMPUTE_FRACTION,
  DISTILL_EFFICIENCY,
  DISTILL_PARAMS_FACTOR,
  GPU_SHIPPING_FLOOR_DAYS,
  HYPE_DECAY,
  HYPE_ON_MODEL_COMPLETE,
  HYPE_RANK_BONUS,
  LAUNCH_DEMAND_BASE,
  LAUNCH_RAMP_DAYS,
  MOMENTUM_DECAY_DAILY,
  MOMENTUM_ON_DEGRADED_DAY,
  MOMENTUM_ON_RANK_GAIN,
  MOMENTUM_ON_RELEASE,
  MOMENTUM_SENTIMENT_DRIFT,
  OPEN_WEIGHTS_RAMP_DAYS,
  REFERENCE_PARAMS_B,
  RIVAL_FIRE_SALE_FRACTION,
  RIVAL_TRAINING_HOLD_FLOOR_FRACTION,
  RIVAL_WIND_DOWN_DAYS,
  SEGMENTS,
  SENTIMENT_BAD_VALUE_RELEASE,
  SENTIMENT_DEGRADATION_DAY,
  SENTIMENT_DEPRECATION,
  SENTIMENT_OPEN_RELEASE,
  SENTIMENT_PRICE_CUT,
  SENTIMENT_PRICE_HIKE,
  TRUST_PENALTY_UNSERVED,
  TRUST_RECOVERY_MIN_CAPABILITY,
  TRUST_RECOVERY_NO_OUTAGE,
} from './constants';
import {
  addSegmentsInto,
  computeDailyServing,
  dailyDemandBySegment,
  dailyDemandTokens,
  demandSwitchingDeltas,
  defaultDemandMix,
  emptySegments,
  modelSegmentDemandUtility,
  modelSegmentProductQuality,
  normalizeFromTotals,
  perGpuDailyThroughput,
  segmentScore,
  sumSegments,
} from './_demand';
import {
  competitiveHaloMultiplier,
  resolveContestedMarket,
  type MarketOffer,
} from './_contest';
import { quarterlyOpex } from './_economy';
import { drawEvent, resolveEvent } from './_events';
import {
  accrueQuarterFinance,
  emptyQuarterFinanceLedger,
  investorsAreDone,
  markValuationDaily,
  settleQuarterFinance,
  type UserQualityValuationInput,
} from './_funding';
import {
  advanceGpuMarketDaily,
  benchmarkEligibleRivals,
  benchmarkLeaderboard,
  checkSaturation,
  isBoardEligible,
  playerBenchmarkRank,
  playerPricePerfRank,
  pricePerfEligibleRivals,
} from './_market';
import {
  advanceHyperscalerUtilization,
  hyperscalerExpansionOrder,
  refreshHyperscalerQuotes,
  releaseToPools,
  rentFromPools,
} from './_hyperscalers';
import {
  advanceProducerDaily,
  advanceProducerQuarter,
  openOrderFor,
  placeGpuOrder,
} from './_producer';
import { deprecationOutcome, openReleaseOutcome } from './_portfolio';
import { canFocus } from './_research';
import {
  compactRivalMarketMemory,
  recordRivalMarketEvidence,
} from './ai/RivalMarketMemory';
import { planRivalDecision } from './ai/RivalPolicy';
import { nextStartupFundingStage } from './strategy/ActorResearchTalentFinancePolicy.js';
import type { MarketPriceOffer } from './ai/RivalPricing';
import { SERVICE_OUTAGE_THRESHOLD } from './ai/RivalServiceResponse';
import type { RivalUserDataObservation } from './ai/RivalUserDataPolicy';
import {
  estimateRivalDemand,
  type RivalMarketEstimate,
  type RivalModelDemandAllocation,
} from './ai/RivalMarket';
import {
  computeRivalServing,
  type RivalDemandRequest,
} from './ai/RivalOperations';
import { findTechNode, isTechNodeEnabled } from './data/techTree';
import {
  DISTILLATION_DISABLED_REASON,
  isDistillationEnabled,
} from './featureFlags';
import { SCALING_K } from './constants';
import {
  capabilityFromCompute,
  posttrainBenchGains,
  posttrainCapability,
  pretrainBenchSplit,
} from './_scaling';
import {
  createRng,
  fundingPolicyDraw,
  rivalCadenceJitterDays,
  rivalTrainingCompute,
  segmentDemandWobble,
} from './rng';
import type { EngineContext, TraceBooker } from './core/contracts';
import { EngineKernel } from './core/EngineKernel';
import {
  BASE_RULESET,
  resolveRuleset,
  type Ruleset,
  type UserEconomyRules,
} from './core/rules';
import {
  completeModelLabRun,
  createModelLabAllocator,
  explainRichModelDemand,
  prepareModelLabRun,
  recordModelLabProgress,
} from './modelLab/ModelLaboratory';
import { createEarnedPerceptionUpdater } from './models/EarnedPerceptionUpdater.js';
import type { EarnedPerceptionUpdate } from './models/EarnedPerceptionUpdater.js';
import { resnapshotPosttrainedIdentity } from './models/ModelIdentityResnapshot.js';
import type {
  ModelLabActorKind,
  ModelLabDomainEvent,
} from './modelLab/events.js';
import type {
  CompatibilityScalingLaw,
  CompatibilityScalingLawInput,
} from './training/contracts';
import { TRAINING_ALLOCATION_EPSILON } from './training/TrainingAllocator.js';
import { dailyResearchSystem } from './research/DailyResearchSystem';
import {
  reservedResearchGpus,
  wholeResearchGpus,
} from './research/ResearchComputeReservation.js';
import { ProgramResearchEffectReader } from './research/ResearchEffectReader.js';
import {
  settleActorResearchTalentDay,
  type ActorResearchTalentDayResult,
} from './research/ActorResearchTalentDay.js';
import {
  setResearchProgramActive,
  setResearchProgramCashBudget,
  setResearchProgramComputeBudget,
  setResearchProgramRequestedTalent,
  startResearchProgram,
} from './research/ResearchProgramActions.js';
import type {
  ResearchPortfolioState,
  ResearchProgramActionContext,
} from './research/contracts.js';
import { V07_RESEARCH_PROGRAM_DEFINITIONS } from './research/programCatalog.js';
import { startAggregateHire } from './talent/TalentHiringSystem.js';
import { createFundingRoundSystem } from './company/FundingRoundSystem.js';
import { createFundingPolicy } from './company/FundingPolicy.js';
import type { FinanceSnapshot } from './company/contracts.js';
import {
  commitIncumbentProgramSpend,
  requestIncumbentCapitalBudget,
  settleIncumbentFinanceDay,
} from './company/IncumbentFinanceSystem.js';
import {
  acceptedFundingOfferResult,
  needsActorFundingDaySettlement,
  settleActorFundingDay,
  type ActorFundingDayResult,
} from './company/ActorFundingDay.js';
import { ownershipBreakdown } from './company/capTable.js';
import {
  buildStartupFinanceSnapshot,
  buildStartupFinanceSnapshotFromActor,
  type StartupFinanceActorFacts,
} from './company/StartupFinanceSnapshot.js';
import { createStartupValuationModel } from './company/StartupValuationModel.js';
import { findDataSource } from './data/dataSources';
import { reconcileAcquiredDataSourceCorpus } from './data/AcquiredDataSourceCorpus.js';
import { createCorpusQualityModel } from './data/CorpusQualityModel.js';
import { cloneDataEconomyState } from './data/DataEconomyStateClone.js';
import {
  finalizeDataEconomyDay,
  settleDataEconomy,
  type DataEconomyActorResources,
  type SettledDataEconomy,
} from './data/DataEconomySystem.js';
import { currentDay, normalizeRival, playerLabName } from './state';
import {
  prepareUserEconomy,
  settleUserEconomy,
  type PreparedUserEconomy,
  type UserEconomyDay,
  type UserMarketActorSnapshot,
} from './users/UserEconomySystem.js';
import { createCohortDemandModel } from './users/CohortDemandModel.js';
import type { UserPopulationState } from './users/contracts.js';
import {
  createSubscriptionServingAdapter,
  type CohortServingRow,
} from './users/SubscriptionServingAdapter.js';
import {
  createSubscriptionPlanValidator,
  createSubscriptionPriceChangeFact,
  type SubscriptionPlan,
} from './users/SubscriptionPlanValidator.js';
import type {
  ActionResult,
  ActorActionOutcome,
  ActorDataEconomyState,
  ActorDayStats,
  ActorIncumbentFinanceEvent,
  ActorQuarterFinanceStats,
  ActorResearchTalentFinanceDay,
  AutoRentSettings,
  Contribution,
  DayResult,
  DayCostBreakdown,
  DayStats,
  GameEvent,
  GameState,
  GpuDelivery,
  Hyperscaler,
  MetricTrace,
  ModelEntity,
  PlayerAction,
  QuarterAccrual,
  QuarterFinanceSummary,
  QuarterReport,
  QuarterResult,
  Rival,
  RivalDecisionTelemetry,
  RivalExitLegacy,
  RivalSolvencyState,
  RivalStrategy,
  Rng,
  Segment,
  TrainingRun,
} from './types';

interface ReservationPlan {
  effectiveByRunId: Map<string, number>;
  totalEffectiveReserved: number;
  freeGpus: number;
}

interface ActionContext {
  deprecationToday: number;
  actorActions: ActorActionOutcome[];
  modelLabEvents: ModelLabDomainEvent[];
  researchTalentFinance: ActorResearchTalentFinanceDay[];
}

type ActorResearchTalentFinanceDayDraft = Omit<
  ActorResearchTalentFinanceDay,
  'cash' | 'valuation' | 'ownershipFraction'
>;

export function applyActions(
  state: GameState,
  actions: PlayerAction[],
): ActionResult {
  const next = _cloneState(state);
  next.accrual = _cloneAccrual(state.accrual);
  _snapshotQuarterStart(next);
  const warningStart = next.accrual.warnings.length;
  const context = _applyActions(next, actions, 'player', 'player');
  return {
    state: next,
    warnings: next.accrual.warnings.slice(warningStart),
    actorActions: context.actorActions,
    modelLabEvents: context.modelLabEvents,
    ...(context.researchTalentFinance.length > 0
      ? { researchTalentFinance: context.researchTalentFinance }
      : {}),
  };
}

/**
 * Execute canonical commands against one embedded rival lab without advancing
 * the clock. This is the public adapter counterpart to `applyActions`: both
 * controllers share `_applyActions`, while this seam owns only rival lookup,
 * resource adaptation, and the compatibility projection used by leaderboards.
 */
export function applyRivalActions(
  state: GameState,
  rivalId: string,
  actions: PlayerAction[],
): ActionResult {
  const next = _cloneState(state);
  const rivalIndex = next.rivals.findIndex(
    (candidate) => candidate.id === rivalId,
  );
  if (rivalIndex < 0) {
    return {
      state: next,
      warnings: [`rival actions rejected: unknown actor ${rivalId}`],
      actorActions: actions.map((action) => ({
        actorId: rivalId,
        origin: 'rival',
        action: { ...action },
        outcome: 'rejected',
        warnings: [`rival actions rejected: unknown actor ${rivalId}`],
        reason: `rival actions rejected: unknown actor ${rivalId}`,
      })),
      modelLabEvents: [],
    };
  }

  const rival = normalizeRival(
    next.rivals[rivalIndex],
    next.quarter,
    next.dayOfQuarter,
  );
  const shell = _rivalShell(next, rival);
  _snapshotQuarterStart(shell);
  const warningStart = shell.accrual.warnings.length;
  const context = _applyActions(shell, actions, rival.id, 'rival');
  _sortDataEconomyActors(next);
  next.rivals[rivalIndex] = _projectRivalActions(
    _syncRivalResources(rival, shell, rival.decision),
    context.actorActions,
    next.quarter,
  );

  return {
    state: next,
    warnings: shell.accrual.warnings.slice(warningStart),
    actorActions: context.actorActions,
    modelLabEvents: context.modelLabEvents,
    ...(context.researchTalentFinance.length > 0
      ? { researchTalentFinance: context.researchTalentFinance }
      : {}),
  };
}

/** Persistence assigns legacy identity before a state reaches the engine. */
function _rulesForState(state: Readonly<GameState>): Ruleset {
  return resolveRuleset(state);
}

function _compatibilityScalingLaw(rules: Ruleset): CompatibilityScalingLaw {
  return Object.freeze({
    estimate(input: CompatibilityScalingLawInput) {
      return capabilityFromCompute(
        input.computeBudgetGpuDays,
        input.algorithmicEfficiency,
        input.dataQuality,
        input.parameterCountB,
        rules.training,
      );
    },
  });
}

export function runDay(
  state: GameState,
  actions: PlayerAction[],
  rng?: Rng,
): DayResult {
  const rules = _rulesForState(state);
  const day = currentDay(state);
  const fundingPublicationSnapshots = _fundingPublicationSnapshots(
    state,
    day,
    rules,
  );
  // Current-rules user state is read-only until `settleUserEconomy` returns a
  // detached replacement. Avoid cloning the complete bounded ledger at both
  // ends of the same tick. Action-only and legacy paths keep the normal
  // boundary clone because they do not guarantee a final user settlement.
  let next = _cloneState(state, { shareUserMarket: rules.users.enabled });
  next.accrual = _cloneAccrual(state.accrual);
  const events: GameEvent[] = [];
  const modelPerceptionUpdates: EarnedPerceptionUpdate[] = [];
  const playerTrustBefore = next.company.trust;

  _snapshotQuarterStart(next);
  const actionContext = _applyActions(next, actions, 'player', 'player');
  const modelLabEvents = [...actionContext.modelLabEvents];
  _receiveDeliveries(next, day, events);
  // The production line runs after the day's orders are in, so an order placed
  // today is in the queue the line is working through today. That ordering is
  // load-bearing rather than cosmetic: `applyActions(s, a)` then `runDay(_, [])`
  // has to equal `runDay(s, a)` — the instant-actions contract — and a producer
  // that ran first would give the two paths different queues to build against.
  _advanceProducerDay(next, day);
  _advanceHyperscalerDay(next, day);
  // Assigned-cohort activity is known at tick start. Project completed D-1 and
  // D-2 buckets once for every actor so current demand and its volatility floor
  // come from one actor-neutral source.
  const assignedCohortForecasts = rules.users.enabled
    ? _assignedCohortForecastsByActor(next.userMarket, day, rules.users)
    : undefined;
  _applyAutoRent(
    next,
    rules.users.enabled,
    assignedCohortForecasts?.get('player'),
  );
  _growTamDaily(next);
  // Legacy rules keep the installed-token law byte-for-byte. Current rules
  // allocate finite people once and never contest their tokens a second time.
  const rampingModelIds = rules.users.enabled
    ? new Set(_servableModels(next).map((model) => model.id))
    : _advanceDemandRamps(next);
  if (!rules.users.enabled) {
    _switchDemandDaily(next);
  }
  const rivalAdvance = _advanceRivalAgents(
    next,
    day,
    events,
    rules,
    assignedCohortForecasts,
  );
  _sortDataEconomyActors(next);
  modelLabEvents.push(...rivalAdvance.modelLabEvents);
  const preparedUserEconomy = rules.users.enabled
    ? _prepareUserMarketDay(next, rivalAdvance, day, rules)
    : undefined;
  const contest = preparedUserEconomy
    ? _userMarketRequests(preparedUserEconomy)
    : _resolveMarketDay(next, rivalAdvance, day, rules);
  const cohortServingRows: CohortServingRow[] = [];
  const rivalResearchTalentFinance = _settleRivalDay(
    next,
    day,
    rivalAdvance,
    contest,
    events,
    modelPerceptionUpdates,
    rules,
    preparedUserEconomy,
    cohortServingRows,
  );
  const reservations = _planReservations(
    next,
    _servingHeadroomGpus(next, contest.playerRequests),
  );
  const momentumKick = _advanceTraining(
    next,
    reservations,
    events,
    {
      day,
      actorKind: 'player',
      events: modelLabEvents,
    },
    1,
    rules,
  );
  const servingBeforeResearch = _servingGpusAfterTraining(next, reservations);
  let researchSpend = 0;
  let talentSpend = 0;
  let researchComputeGpus = 0;
  let playerResearch: ActorResearchTalentDayResult | undefined;
  let playerResearchBefore: ResearchPortfolioState | undefined;
  if (rules.research.mode === 'funded-programs') {
    playerResearchBefore = structuredClone(next.research.portfolio!);
    const funded = _runDailyFundedResearch(
      next,
      'player',
      day,
      wholeResearchGpus(
        servingBeforeResearch,
        _servingHeadroomGpus(next, contest.playerRequests),
      ),
      rules,
    );
    researchSpend = funded.researchSpend;
    talentSpend = funded.talentSpend;
    researchComputeGpus = funded.assignedResearchGpus;
    playerResearch = funded.evidence;
  } else {
    const researchResult = _runDailyResearch(next, events, rules);
    next = researchResult.state;
    researchSpend = researchResult.spend;
  }
  const servingGpus = Math.max(0, servingBeforeResearch - researchComputeGpus);
  const serving = _serveDaily(
    next,
    servingGpus,
    rampingModelIds,
    contest.playerRequests,
    !preparedUserEconomy,
  );
  const playerSubscriptions = preparedUserEconomy
    ? _settleActorSubscriptions(
        preparedUserEconomy,
        'player',
        serving.models,
        rules.users.daysPerMonth,
        rules.users.demand.tokensPerEngineUnit,
      )
    : undefined;
  if (playerSubscriptions) {
    cohortServingRows.push(...playerSubscriptions.cohorts);
    for (const modelOutcome of serving.models) {
      const model = next.models.find(
        (candidate) => candidate.id === modelOutcome.modelId,
      );
      if (!model) continue;
      const revenue = playerSubscriptions.revenueByModel.get(model.id) ?? 0;
      modelOutcome.revenue = revenue;
      _mutateCash(
        next,
        `serving:${model.id}`,
        `Subscription revenue from ${model.name}`,
        revenue,
      );
      model.lifetime.revenue += revenue;
    }
    serving.revenueToday = playerSubscriptions.revenueToday;
  }
  modelPerceptionUpdates.push(
    ..._updateEarnedModelPerceptions(
      next.models,
      'player',
      day,
      serving.models,
      rules,
      playerSubscriptions?.activeUsersByModel,
    ),
  );
  _updateTrust(next, serving.degradation, actionContext.deprecationToday);
  _updateSentimentForServing(next, serving.degradation);
  _updateMomentum(next, serving.degradation, momentumKick);
  _decayHype(next);
  const settledDataEconomy =
    preparedUserEconomy && rules.dataEconomy.enabled
      ? settleDataEconomy({
          day,
          // Preparation already produced a detached, frozen commercial
          // registry. Settlement clones its actors before mutation, so another
          // whole-registry clone on `next` would only duplicate ownership work.
          dataEconomy: preparedUserEconomy.dataEconomy,
          serving: cohortServingRows,
          resources: _dataEconomyResources(
            next,
            servingGpus,
            serving.gpusServing,
          ),
          rules: rules.dataEconomy,
        })
      : undefined;
  let syntheticDataSpend = 0;
  let appliedTrustDeltaByActor: Record<string, number> = {};
  if (settledDataEconomy) {
    const trustBeforeByActor = Object.fromEntries([
      ['player', next.company.trust],
      ...next.rivals.map((rival) => [rival.id, rival.company.trust] as const),
    ]);
    // Settlement owns a detached, deeply frozen replacement. Transfer that
    // value directly; cloning it again serialized the complete growing corpus
    // registry without adding isolation or mutability needed by this tick.
    next.dataEconomy = settledDataEconomy.dataEconomy;
    syntheticDataSpend = _applyDataEconomySettlement(
      next,
      settledDataEconomy,
      day,
    );
    appliedTrustDeltaByActor = Object.fromEntries([
      ['player', next.company.trust - (trustBeforeByActor.player ?? 0)],
      ...next.rivals.map(
        (rival) =>
          [
            rival.id,
            rival.company.trust - (trustBeforeByActor[rival.id] ?? 0),
          ] as const,
      ),
    ]);
  }
  const settledUserEconomy = preparedUserEconomy
    ? settleUserEconomy({
        prepared: preparedUserEconomy,
        serving: cohortServingRows,
        actorTrust: Object.fromEntries([
          ['player', next.company.trust],
          ...next.rivals.map(
            (rival) => [rival.id, rival.company.trust] as const,
          ),
        ]),
        dataPolicyHarmByCohortId: settledDataEconomy?.policyHarmByCohortId,
        rules: rules.users,
      })
    : undefined;
  if (settledUserEconomy) {
    // The user system already returns a detached, deeply frozen ledger. The
    // next tick reads it as a value and produces another replacement, so a
    // second whole-ledger clone here only repeats the ownership boundary.
    next.userMarket = settledUserEconomy.market;
    _projectCohortDemandCompatibility(next, settledUserEconomy.day);
  }
  const dataEconomyDay = settledDataEconomy
    ? finalizeDataEconomyDay({
        day: settledDataEconomy.day,
        appliedTrustDeltaByActor,
        relationshipConsequences: (
          settledUserEconomy?.day.cohorts ?? []
        ).flatMap((cohort) => {
          const contribution = cohort.loyaltyContributions.find(
            (candidate) => candidate.sourceKind === 'data-policy',
          );
          return contribution
            ? [
                {
                  cohortId: cohort.cohortId,
                  requestedSatisfactionDelta:
                    contribution.requestedDelta.satisfaction,
                  appliedSatisfactionDelta:
                    contribution.appliedDelta.satisfaction,
                },
              ]
            : [];
        }),
      })
    : undefined;
  const opex = _bookOpex(next);
  const rent = _bookRent(next);
  const dataLicenses = _bookDataLicenses(next) + syntheticDataSpend;
  const settledRivalResearchTalentFinance = _settleRivalFunding(
    next,
    day,
    rules,
    fundingPublicationSnapshots,
    rivalResearchTalentFinance,
  );
  const playerFunding = _settleDailyFunding(
    next,
    day,
    rules,
    {
      actorId: 'player',
      ...(state.lastClosedFinance ? { finance: state.lastClosedFinance } : {}),
      userMarket: next.userMarket,
      marketFrontierCapability: _maxBenchmarkCapability(next),
    },
    fundingPublicationSnapshots.get('player'),
  );
  const costBreakdown: DayCostBreakdown = {
    opex,
    rent,
    research: researchSpend,
    ...(rules.talent.mode === 'aggregate' ? { talent: talentSpend } : {}),
    dataLicenses,
  };
  const costToday = opex + rent + researchSpend + talentSpend + dataLicenses;
  const revenueQuarterToDate = _quarterRevenueToDate(next);
  const playerActorStats: ActorDayStats = {
    day,
    actorId: 'player',
    actorKind: 'player',
    labName: playerLabName(next),
    cash: next.company.cash,
    demandTokens: serving.demandTokens,
    servedTokens: serving.servedTokens,
    segmentDemand: { ...serving.segmentDemand },
    segmentServed: { ...serving.segmentServed },
    revenueToday: serving.revenueToday,
    costToday,
    netToday: serving.revenueToday - costToday,
    degradation: serving.degradation,
    ownedGpus: next.company.gpus,
    rentedGpus: next.company.rentedGpus,
    reservedGpus: reservations.totalEffectiveReserved,
    freeGpus: servingGpus,
    gpusServing: serving.gpusServing,
    gpusRequested: serving.gpusRequested,
    trust: next.company.trust,
    trustDelta: next.company.trust - playerTrustBefore,
    sentiment: next.company.sentiment,
    momentum: next.company.momentum,
  };
  const actorStats = [
    playerActorStats,
    ...next.rivals.flatMap((rival) =>
      rival.lastDayStats?.day === day ? [{ ...rival.lastDayStats }] : [],
    ),
  ];
  if (state.dayOfQuarter === DAYS_PER_QUARTER) {
    next.rivals = next.rivals.map((rival) =>
      _closeRivalQuarterFinance(
        rival,
        next.quarter,
        day,
        rules.finance.mode,
        _userQualityValuation(next, rival.id, rules),
      ),
    );
  }
  const marketStats = _marketShareStats(next, actorStats);
  const playerFundingEvidence = _mergeActorFundingDayResults(
    actionContext.researchTalentFinance,
    playerFunding,
  );

  const researchTalentFinanceDrafts: ActorResearchTalentFinanceDayDraft[] =
    rules.research.mode === 'funded-programs'
      ? [
          {
            day,
            actorId: 'player',
            actorKind: 'player',
            ...(playerResearch ? { research: playerResearch } : {}),
            ...(playerResearchBefore
              ? { researchBefore: playerResearchBefore }
              : {}),
            ...(playerFundingEvidence &&
            playerFundingEvidence.events.length > 0
              ? { funding: playerFundingEvidence }
              : {}),
            ...(_shouldSnapshotCapital(
              day,
              next.company.capital,
              playerFundingEvidence,
            )
              ? { capital: structuredClone(next.company.capital!) }
              : {}),
          },
          ...settledRivalResearchTalentFinance,
        ]
      : [];

  const dayStats: DayStats = {
    day,
    demandTokens: serving.demandTokens,
    servedTokens: serving.servedTokens,
    degradation: serving.degradation,
    freeGpus: servingGpus,
    reservedGpus: reservations.totalEffectiveReserved,
    cash: next.company.cash,
    revenueToday: serving.revenueToday,
    costToday,
    netToday: serving.revenueToday - costToday,
    costBreakdown,
    revenueQuarterToDate,
    valuation: markValuationDaily({
      revenueToDate: revenueQuarterToDate,
      daysElapsed: state.dayOfQuarter,
      hype: next.company.hype,
      userQuality: _userQualityValuation(next, 'player', rules),
    }),
    gpusServing: serving.gpusServing,
    rentedGpus: next.company.rentedGpus,
    hype: next.company.hype,
    trust: next.company.trust,
    ecosystem: next.company.ecosystem,
    sentiment: next.company.sentiment,
    momentum: next.company.momentum,
    tam: next.market.tamTokens,
    ...marketStats,
    segmentDemand: serving.segmentDemand,
    models: serving.models,
    actorStats,
  };
  // Everything a rival did was attributed as it was pushed; everything left in
  // the player's feed came off the player's own state. Naming that here rather
  // than at each push site keeps the shared training/research/delivery code
  // free of an identity it does not have (it also runs inside rival shells).
  for (const event of events) {
    event.actorId = event.actorId ?? 'player';
  }
  _recordRivalMarketEvidence(next, dayStats);
  // Last thing in the tick: everyone transacted today on the terms quoted at
  // yesterday's close, so no lab gets a better price for acting earlier.
  advanceHyperscalerUtilization(next.hyperscalers);
  refreshHyperscalerQuotes(next.hyperscalers);
  advanceGpuMarketDaily(next.gpuMarket, next.hyperscalers, next.quarter);

  if (state.dayOfQuarter === DAYS_PER_QUARTER) {
    const quarterReport = _closeQuarter(
      next,
      rng ?? createRng(state.seed + state.quarter),
      events,
    );
    return {
      state: next,
      dayStats,
      events,
      actorActions: [
        ...actionContext.actorActions,
        ...rivalAdvance.actorActions,
      ],
      rivalDecisions: rivalAdvance.rivalDecisions,
      modelLabEvents,
      modelPerceptionUpdates,
      userEconomy: settledUserEconomy?.day,
      dataEconomy: dataEconomyDay,
      ...(rules.research.mode === 'funded-programs'
        ? {
            researchTalentFinance: _finalizeResearchTalentFinanceEvidence(
              next,
              researchTalentFinanceDrafts,
            ),
          }
        : {}),
      quarterReport,
    };
  }

  next.dayOfQuarter += 1;
  return {
    state: next,
    dayStats,
    events,
    actorActions: [...actionContext.actorActions, ...rivalAdvance.actorActions],
    rivalDecisions: rivalAdvance.rivalDecisions,
    modelLabEvents,
    modelPerceptionUpdates,
    userEconomy: settledUserEconomy?.day,
    dataEconomy: dataEconomyDay,
    ...(rules.research.mode === 'funded-programs'
      ? {
          researchTalentFinance: _finalizeResearchTalentFinanceEvidence(
            next,
            researchTalentFinanceDrafts,
          ),
        }
      : {}),
  };
}

/**
 * What the next day looks like if nothing changes — a projection, not a tick.
 *
 * The dashboard opens paused, so before the first unpause there is no settled
 * day and every vital reads `--`: the opening decision, which the whole run
 * branches from, is made against a blank screen. This runs the real pipeline
 * and keeps only the numbers, discarding the state it produced. `runDay` clones
 * before it touches anything, so the state passed in is never written to; the
 * contract test pins that rather than trusting the comment.
 */
export function previewDay(state: GameState, rng?: Rng): DayStats {
  return runDay(state, [], rng).dayStats;
}

export function runQuarter(
  state: GameState,
  actions: PlayerAction[],
  rng?: Rng,
): QuarterResult {
  let result = runDay(state, actions, rng);
  while (!result.quarterReport) {
    result = runDay(result.state, []);
  }
  return { state: result.state, report: result.quarterReport };
}

function _snapshotQuarterStart(state: GameState): void {
  if (
    state.dayOfQuarter !== 1 ||
    Object.keys(state.accrual.startValues).length > 0
  ) {
    return;
  }

  state.accrual.startValues = {
    cash: state.company.cash,
    hype: state.company.hype,
    trust: state.company.trust,
    ecosystem: state.company.ecosystem,
    sentiment: state.company.sentiment,
    gpus: state.company.gpus,
    valuation: state.company.valuation,
    benchmarkRank: playerBenchmarkRank(state),
  };

  for (const model of _servableModels(state)) {
    state.accrual.startValues[_modelDemandMetric(model.id)] = model.demandBase;
  }
}

function _requireUserDataActions(
  state: GameState,
  actionType: PlayerAction['type'],
): boolean {
  const rules = _rulesForState(state);
  if (rules.users.enabled && rules.dataEconomy.enabled) return true;
  _warn(
    state,
    `${actionType} rejected: user and data actions require an enabled user and data economy`,
  );
  return false;
}

function _actingDataEconomy(
  state: GameState,
  actorId: string,
  actionType: PlayerAction['type'],
): ActorDataEconomyState | undefined {
  const actor = state.dataEconomy.actors.find(
    (candidate) => candidate.actorId === actorId,
  );
  if (!actor) {
    _warn(
      state,
      `${actionType} rejected: missing data-economy actor ${actorId}`,
    );
  }
  return actor;
}

/** Map durable pre-v0.6 acquisition assets into the current actor's corpus.
 * This adapter is deliberately inert under legacy rulesets. */
function _reconcileActingAcquiredCorpus(
  state: GameState,
  actorId: string,
): void {
  const rules = _rulesForState(state);
  if (!rules.users.enabled || !rules.dataEconomy.enabled) return;
  const actor = state.dataEconomy.actors.find(
    (candidate) => candidate.actorId === actorId,
  );
  if (!actor) return;
  actor.corpus = reconcileAcquiredDataSourceCorpus(
    actor.corpus,
    state.dataSources,
    rules.dataEconomy.acquiredSourceProfiles,
  );
}

function _validateSubscriptionPlan(
  state: GameState,
  actor: ActorDataEconomyState,
  plan: SubscriptionPlan,
  actionType: PlayerAction['type'],
): boolean {
  const servingModelIds = state.models
    .filter(
      (model) => model.status === 'serving' || model.status === 'openWeights',
    )
    .map((model) => model.id);
  const availableDataPolicyIds = [
    actor.corpus.policy.id,
    ...actor.subscriptionPlans.map((candidate) => candidate.dataPolicyId),
  ];
  const validation = createSubscriptionPlanValidator().validate(plan, {
    actorId: actor.actorId,
    servingModelIds,
    availableDataPolicyIds: [...new Set(availableDataPolicyIds)],
  });
  if (validation.valid) return true;
  _warn(
    state,
    `${actionType} rejected: ${validation.issues
      .map((issue) => issue.code)
      .join(', ')}`,
  );
  return false;
}

function _hasActiveSubscriptionSlot(
  actor: ActorDataEconomyState,
  candidate: SubscriptionPlan,
  day: number,
): boolean {
  const superseded = new Set(
    actor.subscriptionPriceChanges.map(
      (fact) => fact.previousSubscriptionPlanId,
    ),
  );
  return actor.subscriptionPlans.some(
    (plan) =>
      plan.modelId === candidate.modelId &&
      plan.segmentId === candidate.segmentId &&
      plan.kind === candidate.kind &&
      plan.startsDay <= day &&
      plan.expiresDay >= day &&
      !superseded.has(plan.id),
  );
}

function _isSupersededSubscriptionPlan(
  actor: ActorDataEconomyState,
  subscriptionPlanId: string,
): boolean {
  return actor.subscriptionPriceChanges.some(
    (fact) => fact.previousSubscriptionPlanId === subscriptionPlanId,
  );
}

function _commercialSlotChangedToday(
  actor: ActorDataEconomyState,
  plan: SubscriptionPlan,
  day: number,
): boolean {
  const plansById = new Map(
    actor.subscriptionPlans.map((candidate) => [candidate.id, candidate]),
  );
  return actor.subscriptionPriceChanges.some((fact) => {
    if (fact.effectiveDay !== day) return false;
    const current = plansById.get(fact.currentSubscriptionPlanId);
    return (
      current?.modelId === plan.modelId &&
      current.segmentId === plan.segmentId &&
      current.kind === plan.kind
    );
  });
}

/** Publish replacement overage terms for every current billable offer.
 * Existing cohorts keep their prior immutable plan IDs until lifecycle
 * renewal. This makes the old model-level command a shorthand for explicit
 * v0.6 commercial facts instead of a second hidden price authority. */
function _publishModelListPrice(
  state: GameState,
  actor: ActorDataEconomyState,
  modelId: string,
  overagePrice: number,
): boolean {
  const day = currentDay(state);
  const currentPlans = actor.subscriptionPlans
    .filter(
      (plan) =>
        plan.modelId === modelId &&
        plan.kind !== 'free-tier' &&
        plan.startsDay <= day &&
        plan.expiresDay >= day &&
        !_isSupersededSubscriptionPlan(actor, plan.id),
    )
    .sort((left, right) => left.id.localeCompare(right.id));
  if (
    currentPlans.some((plan) => _commercialSlotChangedToday(actor, plan, day))
  ) {
    _warn(
      state,
      'setPrice rejected: a commercial slot for this model already changed today',
    );
    return false;
  }
  if (
    !_hasSafeSequenceRoom(
      actor.nextSubscriptionPlanSequence,
      currentPlans.length,
    )
  ) {
    _warn(
      state,
      'setPrice rejected: the bounded commercial sequence is exhausted',
    );
    return false;
  }
  const limits = _rulesForState(state).dataEconomy.limits;
  if (
    actor.subscriptionPlans.length + currentPlans.length >
      limits.maximumSubscriptionPlans ||
    actor.subscriptionPriceChanges.length + currentPlans.length >
      limits.maximumSubscriptionPriceChanges
  ) {
    _warn(state, 'setPrice rejected: the bounded commercial history is full');
    return false;
  }
  const replacements = currentPlans.map((previous, index) => {
    const sequence = Math.max(1, actor.nextSubscriptionPlanSequence) + index;
    const durationDays = previous.expiresDay - day + 1;
    const current: SubscriptionPlan = {
      ...previous,
      id: `${actor.actorId}-subscription-${String(sequence).padStart(6, '0')}`,
      overagePrice,
      startsDay: day,
      durationDays,
      expiresDay: day + durationDays - 1,
    };
    return { previous, current };
  });

  for (const replacement of replacements) {
    if (
      !_validateSubscriptionPlan(state, actor, replacement.current, 'setPrice')
    ) {
      return false;
    }
  }
  for (const replacement of replacements) {
    actor.subscriptionPlans.push(replacement.current);
    actor.subscriptionPriceChanges.push(
      createSubscriptionPriceChangeFact({
        previousPlan: replacement.previous,
        currentPlan: replacement.current,
        effectiveDay: day,
      }),
    );
  }
  actor.nextSubscriptionPlanSequence += replacements.length;
  return true;
}

function _hasSafeSequenceRoom(sequence: number, count = 1): boolean {
  return (
    Number.isSafeInteger(sequence) &&
    sequence >= 1 &&
    Number.isSafeInteger(count) &&
    count >= 0 &&
    sequence <= Number.MAX_SAFE_INTEGER - count
  );
}

function _validateSyntheticProgramAction(
  state: GameState,
  action: {
    generatorModelId: string;
    computePerDay: number;
    cashPerDay: number;
    curationProgramId?: string;
  },
  actionType: PlayerAction['type'],
): boolean {
  const generator = state.models.find(
    (model) =>
      model.id === action.generatorModelId &&
      (model.status === 'serving' ||
        model.status === 'openWeights' ||
        model.status === 'ready'),
  );
  const invalidFields = [
    ...(!generator ? ['generatorModelId'] : []),
    ...(!Number.isFinite(action.computePerDay) || action.computePerDay <= 0
      ? ['computePerDay']
      : []),
    ...(!Number.isFinite(action.cashPerDay) || action.cashPerDay < 0
      ? ['cashPerDay']
      : []),
    ...(action.curationProgramId !== undefined &&
    action.curationProgramId.trim().length === 0
      ? ['curationProgramId']
      : []),
  ];
  if (invalidFields.length === 0) return true;
  _warn(
    state,
    `${actionType} rejected: ${invalidFields.join(', ')} are invalid`,
  );
  return false;
}

function _applyDomainAction<T>(
  state: GameState,
  actionType: PlayerAction['type'],
  transition: () => T,
): T | undefined {
  try {
    return transition();
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    _warn(state, `${actionType} rejected: ${detail}`);
    return undefined;
  }
}

function _fundedResearchContext(
  state: GameState,
  rules: Ruleset,
  portfolio: Readonly<ResearchPortfolioState> | undefined = state.research
    .portfolio,
): ResearchProgramActionContext {
  if (rules.research.mode !== 'funded-programs') {
    throw new Error(
      'v0.7 funded research actions are unavailable under legacy research rules',
    );
  }
  if (!portfolio) {
    throw new Error('v0.7 funded research portfolio is missing');
  }
  return {
    portfolio,
    definitions: V07_RESEARCH_PROGRAM_DEFINITIONS,
    completedDefinitionIds: [],
    day: currentDay(state),
    rules: rules.research.fundedPrograms.settlement,
  };
}

function _fundedResearchEffects(
  state: Readonly<GameState>,
  rules: Readonly<Ruleset>,
): ProgramResearchEffectReader | undefined {
  return _portfolioResearchEffects(state.research.portfolio, rules);
}

function _portfolioResearchEffects(
  portfolio: Readonly<ResearchPortfolioState> | undefined,
  rules: Readonly<Ruleset>,
): ProgramResearchEffectReader | undefined {
  return rules.research.mode === 'funded-programs' && portfolio
    ? new ProgramResearchEffectReader(portfolio)
    : undefined;
}

function _requireProgramResource(
  label: string,
  value: number,
  maximum: number,
): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${label} must be finite non-negative`);
  }
  if (value > maximum) {
    throw new RangeError(`${label} exceeds the resolved rules maximum`);
  }
}

function _requireProgramActivationRoom(
  portfolio: Readonly<ResearchPortfolioState>,
  maximumActivePrograms: number,
  programId?: string,
): void {
  const target =
    programId === undefined
      ? undefined
      : portfolio.programs.find((program) => program.id === programId);
  if (programId !== undefined && !target) {
    throw new Error(`Unknown research program ${programId}.`);
  }
  if (target?.active) return;
  const active = portfolio.programs.filter(
    (program) => program.active && program.completedDay === undefined,
  ).length;
  if (active >= maximumActivePrograms) {
    throw new RangeError(
      'Cannot activate research: active program limit reached',
    );
  }
}

function _instantCapitalEvidence(
  state: Readonly<GameState>,
  actorId: string,
  origin: ActorActionOutcome['origin'],
  funding?: ActorFundingDayResult,
): ActorResearchTalentFinanceDay {
  if (!state.company.capital) {
    throw new Error(
      `Cannot emit instant capital evidence for actor ${actorId} without capital state.`,
    );
  }
  return structuredClone({
    day: currentDay(state),
    actorId,
    actorKind: origin,
    cash: state.company.cash,
    valuation: state.company.valuation,
    ownershipFraction: state.company.ownershipFraction,
    ...(funding ? { funding } : {}),
    capital: state.company.capital,
  });
}

function _instantIncumbentFinanceEvidence(
  state: Readonly<GameState>,
  actorId: string,
  origin: ActorActionOutcome['origin'],
  event: Readonly<ActorIncumbentFinanceEvent>,
): ActorResearchTalentFinanceDay {
  const incumbentFinance = state.company.incumbentFinance;
  if (!incumbentFinance) {
    throw new Error(
      `Cannot emit public-incumbent evidence for actor ${actorId} without incumbent finance state.`,
    );
  }
  return structuredClone({
    day: currentDay(state),
    actorId,
    actorKind: origin,
    cash: state.company.cash,
    valuation: state.company.valuation,
    ownershipFraction: state.company.ownershipFraction,
    incumbentFinance: {
      state: incumbentFinance,
      events: [event],
    },
  });
}

function _applyActions(
  state: GameState,
  actions: PlayerAction[],
  actorId: string,
  origin: ActorActionOutcome['origin'],
): ActionContext {
  let deprecationToday = 0;
  const actorActions: ActorActionOutcome[] = [];
  const modelLabEvents: ModelLabDomainEvent[] = [];
  const researchTalentFinance: ActorResearchTalentFinanceDay[] = [];

  // Native v0.6 saves can already own legacy data assets. Hydrate those
  // assets without replaying the paid acquisition effects.
  _reconcileActingAcquiredCorpus(state, actorId);

  for (const action of actions) {
    const warningStart = state.accrual.warnings.length;
    switch (action.type) {
      case 'buyGpus':
        if (Number.isInteger(action.count) && action.count <= 0) {
          _warn(state, 'buyGpus rejected: count must be positive');
          break;
        }
        if (!_isFiniteNonNegativeInteger(action.count)) {
          _warn(
            state,
            'buyGpus rejected: count must be a finite positive integer',
          );
          break;
        }
        // Compute market v2: no size is clamped and no size is refused. You
        // join the back of the producer's FIFO queue against production that
        // has not happened yet — a backorder — and the cash leaves today,
        // which is what "committed to purchase" means. What you buy with the
        // wait is a position: an order placed behind you never touches your
        // ETA, and one placed before you already has.
        //
        // One position per lab, though. While your order is unfulfilled you
        // are out of the market and everybody else keeps ordering into the
        // queue you are standing in, which is what makes "how many" a
        // commitment rather than a habit.
        if (_rejectSecondGpuOrder(state, actorId)) {
          break;
        }
        _placeLabGpuOrder(state, actorId, action.count);
        break;

      case 'setAutoRent': {
        const settings = _normalizedAutoRent(state, action);
        if (!settings) {
          break;
        }
        state.company.autoRent = settings;
        break;
      }

      case 'setRentedGpus': {
        if (Number.isInteger(action.count) && action.count < 0) {
          _warn(state, 'setRentedGpus rejected: count must be non-negative');
          break;
        }
        if (!_isFiniteNonNegativeInteger(action.count)) {
          _warn(
            state,
            'setRentedGpus rejected: count must be a finite non-negative integer',
          );
          break;
        }
        // The whole point of renting: the fleet changes the moment you click.
        // What you cannot do is rent a rack nobody owns — a rental draws down
        // a *specific* hyperscaler's pool, cheapest quote first, until that
        // pool is out and the next one takes over.
        const wanted = action.count - state.company.rentedGpus;
        if (wanted > 0) {
          const rented = _rentGpus(state, wanted);
          if (rented < wanted) {
            _warn(
              state,
              `setRentedGpus clamped: the hyperscalers had only ${rented} more GPUs free`,
            );
          }
        } else if (wanted < 0) {
          _releaseGpus(state, -wanted);
        }
        break;
      }

      case 'setPrice': {
        const model = _findModel(state, action.modelId);
        if (
          !model ||
          (model.status !== 'serving' && model.status !== 'openWeights')
        ) {
          _warn(state, `setPrice rejected: unknown model ${action.modelId}`);
          break;
        }
        if (!Number.isFinite(action.price) || action.price <= 0) {
          _warn(
            state,
            'setPrice rejected: price must be a finite positive number',
          );
          break;
        }
        const rules = _rulesForState(state);
        if (rules.users.enabled && rules.dataEconomy.enabled) {
          const actor = _actingDataEconomy(state, actorId, action.type);
          if (!actor) break;
          if (!_publishModelListPrice(state, actor, model.id, action.price)) {
            break;
          }
        }
        const oldPrice = model.price;
        model.price = action.price;
        if (oldPrice > 0 && action.price > oldPrice) {
          const increasePct = ((action.price - oldPrice) / oldPrice) * 100;
          _mutateSentiment(
            state,
            'priceChange',
            `Sentiment penalty from ${model.name} price hike`,
            -SENTIMENT_PRICE_HIKE * (increasePct / 10),
          );
        } else if (oldPrice > 0 && action.price < oldPrice) {
          const decreasePct = ((oldPrice - action.price) / oldPrice) * 100;
          _mutateSentiment(
            state,
            'priceChange',
            `Sentiment lift from ${model.name} price cut`,
            SENTIMENT_PRICE_CUT * (decreasePct / 10),
          );
        }
        break;
      }

      case 'setResearchBudget':
        if (_rulesForState(state).research.mode !== 'legacy-nodes') {
          _warn(
            state,
            'setResearchBudget rejected: legacy research controls are unavailable under v0.7 funded-program rules',
          );
          break;
        }
        if (action.dollarsPerQuarter < 0) {
          _warn(
            state,
            'setResearchBudget rejected: budget must be non-negative',
          );
          break;
        }
        state.research.budgetPerQuarter = action.dollarsPerQuarter;
        break;

      case 'setResearchFocus': {
        if (_rulesForState(state).research.mode !== 'legacy-nodes') {
          _warn(
            state,
            'setResearchFocus rejected: legacy research controls are unavailable under v0.7 funded-program rules',
          );
          break;
        }
        const focus = canFocus(action.nodeId, state.research.unlocked);
        if (!focus.ok) {
          _warn(
            state,
            focus.reason ??
              `setResearchFocus rejected: unknown node ${action.nodeId}`,
          );
          break;
        }
        state.research.focusNodeId = action.nodeId;
        break;
      }

      case 'setResearchQueue': {
        if (_rulesForState(state).research.mode !== 'legacy-nodes') {
          _warn(
            state,
            'setResearchQueue rejected: legacy research controls are unavailable under v0.7 funded-program rules',
          );
          break;
        }
        const queue: string[] = [];
        for (const nodeId of action.nodeIds) {
          const node = findTechNode(nodeId);
          if (!node) {
            _warn(state, `setResearchQueue dropped unknown node: ${nodeId}`);
            continue;
          }
          if (state.research.unlocked.includes(nodeId)) {
            _warn(
              state,
              `setResearchQueue dropped already unlocked node: ${nodeId}`,
            );
            continue;
          }
          // Dropped rather than kept-and-skipped: a queue whose head can never
          // clear is a queue that never advances.
          if (!isTechNodeEnabled(nodeId)) {
            _warn(
              state,
              `setResearchQueue dropped ${nodeId}: ${DISTILLATION_DISABLED_REASON}`,
            );
            continue;
          }
          queue.push(node.id);
        }
        state.research.queue = queue;
        break;
      }

      case 'startResearchProgram': {
        const rules = _rulesForState(state);
        const portfolio = _applyDomainAction(state, action.type, () => {
          const context = _fundedResearchContext(state, rules);
          const limits = rules.research.fundedPrograms.limits;
          _requireProgramResource(
            'Research cash budget per day',
            action.cashBudgetPerDay,
            limits.maximumCashPerDay,
          );
          _requireProgramResource(
            'Research compute budget per day',
            action.computeBudgetPerDay,
            limits.maximumComputePerDay,
          );
          _requireProgramResource(
            'Requested research talent capacity',
            action.requestedTalentCapacity,
            limits.maximumTalentCapacity,
          );
          _requireProgramActivationRoom(
            context.portfolio,
            limits.maximumActivePrograms,
          );
          const definition = V07_RESEARCH_PROGRAM_DEFINITIONS.find(
            (candidate) => candidate.id === action.definitionId,
          );
          if (!definition) {
            throw new Error(
              `Unknown research definition ${action.definitionId}.`,
            );
          }
          let next = startResearchProgram({
            ...context,
            actorId,
            definitionId: definition.id,
            definitionVersion: definition.version,
          });
          const programId = next.programs.find(
            (program) => program.definitionId === definition.id,
          )!.id;
          next = setResearchProgramCashBudget({
            ..._fundedResearchContext(state, rules, next),
            programId,
            cashBudgetPerDay: action.cashBudgetPerDay,
          });
          next = setResearchProgramComputeBudget({
            ..._fundedResearchContext(state, rules, next),
            programId,
            computeBudgetPerDay: action.computeBudgetPerDay,
          });
          next = setResearchProgramRequestedTalent({
            ..._fundedResearchContext(state, rules, next),
            programId,
            requestedTalentCapacity: action.requestedTalentCapacity,
          });
          return setResearchProgramActive({
            ..._fundedResearchContext(state, rules, next),
            programId,
            active: true,
          });
        });
        if (portfolio) state.research.portfolio = portfolio;
        break;
      }

      case 'setResearchProgramBudgets': {
        const rules = _rulesForState(state);
        const portfolio = _applyDomainAction(state, action.type, () => {
          const context = _fundedResearchContext(state, rules);
          const limits = rules.research.fundedPrograms.limits;
          _requireProgramResource(
            'Research cash budget per day',
            action.cashBudgetPerDay,
            limits.maximumCashPerDay,
          );
          _requireProgramResource(
            'Research compute budget per day',
            action.computeBudgetPerDay,
            limits.maximumComputePerDay,
          );
          const withCash = setResearchProgramCashBudget({
            ...context,
            programId: action.programId,
            cashBudgetPerDay: action.cashBudgetPerDay,
          });
          return setResearchProgramComputeBudget({
            ..._fundedResearchContext(state, rules, withCash),
            programId: action.programId,
            computeBudgetPerDay: action.computeBudgetPerDay,
          });
        });
        if (portfolio) state.research.portfolio = portfolio;
        break;
      }

      case 'setResearchTalentAllocation': {
        const rules = _rulesForState(state);
        const portfolio = _applyDomainAction(state, action.type, () => {
          const context = _fundedResearchContext(state, rules);
          _requireProgramResource(
            'Requested research talent capacity',
            action.requestedTalentCapacity,
            rules.research.fundedPrograms.limits.maximumTalentCapacity,
          );
          return setResearchProgramRequestedTalent({
            ...context,
            programId: action.programId,
            requestedTalentCapacity: action.requestedTalentCapacity,
          });
        });
        if (portfolio) state.research.portfolio = portfolio;
        break;
      }

      case 'setResearchProgramActive': {
        const rules = _rulesForState(state);
        const portfolio = _applyDomainAction(state, action.type, () => {
          const context = _fundedResearchContext(state, rules);
          if (action.active) {
            _requireProgramActivationRoom(
              context.portfolio,
              rules.research.fundedPrograms.limits.maximumActivePrograms,
              action.programId,
            );
          }
          return setResearchProgramActive({
            ...context,
            programId: action.programId,
            active: action.active,
          });
        });
        if (portfolio) state.research.portfolio = portfolio;
        break;
      }

      case 'hireAggregateTalent': {
        const rules = _rulesForState(state);
        const result = _applyDomainAction(state, action.type, () => {
          if (rules.talent.mode !== 'aggregate') {
            throw new Error(
              'v0.7 aggregate hiring is unavailable under legacy talent rules',
            );
          }
          if (!state.company.talent) {
            throw new Error('v0.7 aggregate talent state is missing');
          }
          return startAggregateHire({
            state: state.company.talent,
            day: currentDay(state),
            domain: action.domain,
            headcount: action.headcount,
            rules: rules.talent.hiring,
          });
        });
        if (result) {
          state.company.talent = result.state;
          _mutateCash(
            state,
            'talent:recruiting',
            `Recruiting ${action.headcount} ${action.domain} talent`,
            result.recruitingCashContribution,
          );
        }
        break;
      }

      case 'startFundingRound': {
        const rules = _rulesForState(state);
        const capital = _applyDomainAction(state, action.type, () => {
          if (rules.finance.mode !== 'startup-rounds') {
            throw new Error(
              'v0.7 startup rounds are unavailable under legacy finance rules',
            );
          }
          if (!state.company.capital) {
            throw new Error('v0.7 company capital state is missing');
          }
          const day = currentDay(state);
          const next = createFundingRoundSystem(
            rules.finance.startupRounds.lifecycle,
          ).startFundingRound(state.company.capital, {
            openedDay: day,
            closesDay: day + rules.finance.startupRounds.roundWindowDays,
          });
          const active = next.rounds.find(
            (round) => round.id === next.activeRoundId,
          );
          if (active?.stage !== action.stage) {
            throw new Error(
              `requested ${action.stage} but the next funding stage is ${active?.stage ?? 'unavailable'}`,
            );
          }
          return next;
        });
        if (capital) {
          state.company.capital = capital;
          researchTalentFinance.push(
            _instantCapitalEvidence(state, actorId, origin),
          );
        }
        break;
      }

      case 'requestIncumbentCapitalBudget': {
        const rules = _rulesForState(state);
        const incumbentFinance = _applyDomainAction(
          state,
          action.type,
          () => {
            if (
              rules.finance.mode !== 'startup-rounds' ||
              !rules.finance.publicIncumbent
            ) {
              throw new Error(
                'public-incumbent capital budgets are unavailable under these finance rules',
              );
            }
            if (!state.company.incumbentFinance || state.company.capital) {
              throw new Error(
                'actor is not governed by public-incumbent finance',
              );
            }
            return requestIncumbentCapitalBudget({
              state: state.company.incumbentFinance,
              day: currentDay(state),
              amount: action.amount,
              rules: rules.finance.publicIncumbent,
            });
          },
        );
        if (incumbentFinance) {
          state.company.incumbentFinance = incumbentFinance;
          const request = incumbentFinance.pendingBudgetRequest;
          if (!request) {
            throw new Error(
              'Accepted incumbent budget request produced no pending request.',
            );
          }
          researchTalentFinance.push(
            _instantIncumbentFinanceEvidence(state, actorId, origin, {
              kind: 'budget-requested',
              actorId,
              day: currentDay(state),
              request,
              amount: request.amount,
            }),
          );
        }
        break;
      }

      case 'acquireDataSource': {
        const source = findDataSource(action.sourceId);
        if (!source) {
          _warn(
            state,
            `acquireDataSource rejected: unknown source ${action.sourceId}`,
          );
          break;
        }
        if (state.dataSources.includes(source.id)) {
          _warn(
            state,
            `acquireDataSource rejected: already acquired ${action.sourceId}`,
          );
          break;
        }
        state.dataSources.push(source.id);
        _reconcileActingAcquiredCorpus(state, actorId);
        _mutateCash(
          state,
          'dataAcquisition',
          `Acquired ${source.name}`,
          -source.cost,
        );
        state.research.multipliers.dataQuality *= source.dataQualityFactor;
        if (source.trustOnAcquire) {
          _mutateTrust(
            state,
            `dataProvenance:${source.id}`,
            `${source.name} licensed provenance`,
            source.trustOnAcquire,
          );
        }
        break;
      }

      case 'setDataPolicy': {
        if (!_requireUserDataActions(state, action.type)) break;
        const actor = _actingDataEconomy(state, actorId, action.type);
        if (!actor) break;
        if (
          action.retention !== 'zero-retention' &&
          action.retention !== 'opt-in-retention' &&
          action.retention !== 'standard-retention'
        ) {
          _warn(state, 'setDataPolicy rejected: retention is not supported');
          break;
        }
        actor.corpus = {
          ...actor.corpus,
          policy: {
            id: `${actorId}-${action.retention}`,
            retention: action.retention,
          },
        };
        break;
      }

      case 'publishSubscriptionOffer': {
        if (!_requireUserDataActions(state, action.type)) break;
        const actor = _actingDataEconomy(state, actorId, action.type);
        if (!actor) break;
        if (
          actor.subscriptionPlans.length >=
          _rulesForState(state).dataEconomy.limits.maximumSubscriptionPlans
        ) {
          _warn(
            state,
            'publishSubscriptionOffer rejected: the bounded commercial history is full',
          );
          break;
        }
        if (!_hasSafeSequenceRoom(actor.nextSubscriptionPlanSequence)) {
          _warn(
            state,
            'publishSubscriptionOffer rejected: the bounded commercial sequence is exhausted',
          );
          break;
        }
        const sequence = Math.max(1, actor.nextSubscriptionPlanSequence);
        const day = currentDay(state);
        const plan: SubscriptionPlan = {
          id: `${actorId}-subscription-${String(sequence).padStart(6, '0')}`,
          actorId,
          modelId: action.modelId,
          segmentId: action.segmentId,
          kind: action.kind,
          pricePerMonth: action.pricePerMonth,
          includedTokens: action.includedTokens,
          overagePrice: action.overagePrice,
          startsDay: day,
          durationDays: action.durationDays,
          expiresDay: day + action.durationDays - 1,
          dataPolicyId: action.dataPolicyId,
        };
        if (!_validateSubscriptionPlan(state, actor, plan, action.type)) break;
        if (_hasActiveSubscriptionSlot(actor, plan, day)) {
          _warn(
            state,
            'publishSubscriptionOffer rejected: an active offer already occupies this actor, model, segment, and kind slot',
          );
          break;
        }
        actor.subscriptionPlans.push(plan);
        actor.nextSubscriptionPlanSequence = sequence + 1;
        break;
      }

      case 'repriceSubscriptionOffer': {
        if (!_requireUserDataActions(state, action.type)) break;
        const actor = _actingDataEconomy(state, actorId, action.type);
        if (!actor) break;
        const previous = actor.subscriptionPlans.find(
          (plan) => plan.id === action.subscriptionPlanId,
        );
        if (!previous) {
          _warn(
            state,
            `repriceSubscriptionOffer rejected: unknown subscription plan ${action.subscriptionPlanId}`,
          );
          break;
        }
        if (_isSupersededSubscriptionPlan(actor, previous.id)) {
          _warn(
            state,
            'repriceSubscriptionOffer rejected: the subscription plan is already superseded',
          );
          break;
        }
        const day = currentDay(state);
        if (_commercialSlotChangedToday(actor, previous, day)) {
          _warn(
            state,
            'repriceSubscriptionOffer rejected: this commercial slot already changed today',
          );
          break;
        }
        const limits = _rulesForState(state).dataEconomy.limits;
        if (
          actor.subscriptionPlans.length >= limits.maximumSubscriptionPlans ||
          actor.subscriptionPriceChanges.length >=
            limits.maximumSubscriptionPriceChanges
        ) {
          _warn(
            state,
            'repriceSubscriptionOffer rejected: the bounded commercial history is full',
          );
          break;
        }
        if (!_hasSafeSequenceRoom(actor.nextSubscriptionPlanSequence)) {
          _warn(
            state,
            'repriceSubscriptionOffer rejected: the bounded commercial sequence is exhausted',
          );
          break;
        }
        const sequence = Math.max(1, actor.nextSubscriptionPlanSequence);
        const current: SubscriptionPlan = {
          ...previous,
          id: `${actorId}-subscription-${String(sequence).padStart(6, '0')}`,
          pricePerMonth: action.pricePerMonth,
          includedTokens: action.includedTokens,
          overagePrice: action.overagePrice,
          startsDay: day,
          durationDays: action.durationDays,
          expiresDay: day + action.durationDays - 1,
          dataPolicyId: action.dataPolicyId ?? previous.dataPolicyId,
        };
        if (!_validateSubscriptionPlan(state, actor, current, action.type))
          break;
        actor.subscriptionPlans.push(current);
        actor.subscriptionPriceChanges.push(
          createSubscriptionPriceChangeFact({
            previousPlan: previous,
            currentPlan: current,
            effectiveDay: day,
          }),
        );
        actor.nextSubscriptionPlanSequence = sequence + 1;
        break;
      }

      case 'startSyntheticDataProgram': {
        if (!_requireUserDataActions(state, action.type)) break;
        const actor = _actingDataEconomy(state, actorId, action.type);
        if (
          !actor ||
          !_validateSyntheticProgramAction(state, action, action.type)
        ) {
          break;
        }
        const limits = _rulesForState(state).dataEconomy.limits;
        if (
          actor.syntheticPrograms.length >=
          limits.maximumActiveSyntheticPrograms
        ) {
          _warn(
            state,
            'startSyntheticDataProgram rejected: the active synthetic-program limit is reached',
          );
          break;
        }
        if (!_hasSafeSequenceRoom(actor.nextSyntheticProgramSequence)) {
          _warn(
            state,
            'startSyntheticDataProgram rejected: the bounded synthetic-program sequence is exhausted',
          );
          break;
        }
        const retainedSyntheticSources = new Set(
          actor.corpus.slices
            .filter((slice) => slice.provenance === 'synthetic')
            .map((slice) => slice.sourceId),
        );
        const unsettledPrograms = actor.syntheticPrograms.filter(
          (program) => !retainedSyntheticSources.has(`synthetic:${program.id}`),
        ).length;
        if (
          retainedSyntheticSources.size + unsettledPrograms >=
          limits.maximumSyntheticCorpusSlices
        ) {
          _warn(
            state,
            'startSyntheticDataProgram rejected: the synthetic corpus-slice limit is reached',
          );
          break;
        }
        const sequence = Math.max(1, actor.nextSyntheticProgramSequence);
        actor.syntheticPrograms.push({
          id: `${actorId}-synthetic-${String(sequence).padStart(6, '0')}`,
          generatorModelId: action.generatorModelId,
          computePerDay: action.computePerDay,
          cashPerDay: action.cashPerDay,
          curationProgramId: action.curationProgramId,
        });
        actor.nextSyntheticProgramSequence = sequence + 1;
        break;
      }

      case 'adjustSyntheticDataProgram': {
        if (!_requireUserDataActions(state, action.type)) break;
        const actor = _actingDataEconomy(state, actorId, action.type);
        if (
          !actor ||
          !_validateSyntheticProgramAction(state, action, action.type)
        ) {
          break;
        }
        const index = actor.syntheticPrograms.findIndex(
          (program) => program.id === action.programId,
        );
        if (index < 0) {
          _warn(
            state,
            `adjustSyntheticDataProgram rejected: unknown program ${action.programId}`,
          );
          break;
        }
        actor.syntheticPrograms[index] = {
          id: action.programId,
          generatorModelId: action.generatorModelId,
          computePerDay: action.computePerDay,
          cashPerDay: action.cashPerDay,
          curationProgramId: action.curationProgramId,
        };
        break;
      }

      case 'stopSyntheticDataProgram': {
        if (!_requireUserDataActions(state, action.type)) break;
        const actor = _actingDataEconomy(state, actorId, action.type);
        if (!actor) break;
        const index = actor.syntheticPrograms.findIndex(
          (program) => program.id === action.programId,
        );
        if (index < 0) {
          _warn(
            state,
            `stopSyntheticDataProgram rejected: unknown program ${action.programId}`,
          );
          break;
        }
        actor.syntheticPrograms.splice(index, 1);
        break;
      }

      case 'setCorpusSelection': {
        if (!_requireUserDataActions(state, action.type)) break;
        const actor = _actingDataEconomy(state, actorId, action.type);
        if (!actor) break;
        const selectedSourceIds = [...new Set(action.selectedSourceIds)].sort();
        const owned = new Set(
          actor.corpus.slices.map((slice) => slice.sourceId),
        );
        const invalidSelection =
          selectedSourceIds.length !== action.selectedSourceIds.length ||
          selectedSourceIds.some((sourceId) => !owned.has(sourceId));
        const invalidCuration =
          !Number.isFinite(action.curationStrength) ||
          action.curationStrength < 0 ||
          action.curationStrength > 1;
        if (invalidSelection || invalidCuration) {
          const fields = [
            ...(invalidSelection ? ['selectedSourceIds'] : []),
            ...(invalidCuration ? ['curationStrength'] : []),
          ];
          _warn(
            state,
            `setCorpusSelection rejected: ${fields.join(', ')} are invalid`,
          );
          break;
        }
        actor.corpusSelection = {
          selectedSourceIds,
          curationStrength: action.curationStrength,
        };
        actor.latestCorpusQuality = structuredClone(
          createCorpusQualityModel().evaluate({
            corpus: actor.corpus,
            selectedSourceIds,
            curationStrength: action.curationStrength,
            rules: _rulesForState(state).dataEconomy.corpusQuality,
          }),
        );
        break;
      }

      case 'startPretrain': {
        if ('plan' in action) {
          const rules = _rulesForState(state);
          const sharePercent =
            'allocationSharePercent' in action
              ? action.allocationSharePercent
              : action.initialAllocationSharePercent;
          if (
            !Number.isFinite(sharePercent) ||
            sharePercent < 0 ||
            sharePercent > 100
          ) {
            _warn(
              state,
              'startPretrain rejected: allocation share must be between 0 and 100',
            );
            break;
          }
          const runSequence = state.nextTrainingRunSequence ?? 1;
          const prepared = prepareModelLabRun({
            actorId,
            runSequence,
            plan: action.plan,
            acquiredCorpusIds: state.dataSources,
            actorData:
              rules.users.enabled && rules.dataEconomy.enabled
                ? state.dataEconomy.actors.find(
                    (candidate) => candidate.actorId === actorId,
                  )
                : undefined,
            acquiredSourceModelLabCorpusIds:
              rules.dataEconomy.acquiredSourceModelLabCorpusIds,
            actorOwnedCorpusEnabled:
              rules.users.enabled && rules.dataEconomy.enabled,
            algorithmicEfficiency: state.research.multipliers.algoEfficiency,
            rulesetId: state.rulesetId,
            seed: state.seed,
            rules: rules.modelLab,
            compatibilityScalingLaw: _compatibilityScalingLaw(rules),
            researchEffects: _fundedResearchEffects(state, rules),
          });
          if (!prepared.ok) {
            for (const message of prepared.messages) {
              _warn(state, `startPretrain rejected: ${message}`);
            }
            break;
          }

          const model = _createTrainingModel(
            state,
            action.name,
            prepared.plan.parameterCountB,
          );
          model.dataQuality = prepared.datasetEvidence.dataQualityFactor;
          model.segmentBias = undefined;
          const rentedForRun = _rentForRun(
            state,
            action.rentGpusForRun,
            action.type,
          );
          const runId = _nextRunId(state);
          const allocations = createModelLabAllocator().setShare(
            state.trainingRuns.flatMap((run) =>
              run.plan && run.allocation
                ? [
                    {
                      runId: run.id,
                      sharePercent: run.allocation.sharePercent,
                    },
                  ]
                : [],
            ),
            runId,
            sharePercent,
          );
          for (const allocation of allocations) {
            const existing = state.trainingRuns.find(
              (run) => run.id === allocation.runId,
            );
            if (existing?.plan) existing.allocation = allocation;
          }
          state.models.push(model);
          state.trainingRuns.push({
            id: runId,
            kind: 'pretrain',
            modelId: model.id,
            reservedGpus: 0,
            autoReserve: true,
            rentedForRun,
            targetGpuDays: prepared.plan.computeBudgetGpuDays,
            investedGpuDays: 0,
            runSequence,
            plan: prepared.plan,
            projection: prepared.projection,
            datasetEvidence: prepared.datasetEvidence,
            allocation: allocations.find(
              (allocation) => allocation.runId === runId,
            ) ?? { runId, sharePercent },
            checkpointRecord: prepared.checkpointRecord,
            chainedPosttrainGpuDays:
              action.posttrainGpuDays !== undefined &&
              action.posttrainGpuDays > 0
                ? action.posttrainGpuDays
                : undefined,
          });
          state.nextTrainingRunSequence = runSequence + 1;
          modelLabEvents.push({
            kind: 'plan-created',
            day: currentDay(state),
            actorId,
            actorKind: origin,
            trainingRunId: runId,
            runSequence,
            plan: structuredClone(prepared.plan),
            allocationSharePercent: sharePercent,
          });
          break;
        }

        const model = _createTrainingModel(
          state,
          action.name,
          action.paramsB ?? REFERENCE_PARAMS_B,
        );
        // Rent BEFORE clamping so the reservation can count the new capacity.
        const rentedForRun = _rentForRun(
          state,
          action.rentGpusForRun,
          action.type,
        );
        const reservedGpus = _clampReservation(
          state,
          action.reservedGpus,
          action.type,
        );
        state.models.push(model);
        state.trainingRuns.push({
          id: _nextRunId(state),
          kind: 'pretrain',
          modelId: model.id,
          reservedGpus,
          autoReserve: action.autoReserve,
          rentedForRun,
          targetGpuDays: action.targetGpuDays,
          investedGpuDays: 0,
          chainedPosttrainGpuDays:
            action.posttrainGpuDays !== undefined && action.posttrainGpuDays > 0
              ? action.posttrainGpuDays
              : undefined,
        });
        break;
      }

      case 'setTrainingAllocation': {
        const selected = state.trainingRuns.find(
          (run) => run.id === action.runId && run.plan,
        );
        if (!selected) {
          _warn(
            state,
            `setTrainingAllocation rejected: unknown model-lab run ${action.runId}`,
          );
          break;
        }
        if (
          !Number.isFinite(action.sharePercent) ||
          action.sharePercent < 0 ||
          action.sharePercent > 100
        ) {
          _warn(
            state,
            'setTrainingAllocation rejected: share must be between 0 and 100',
          );
          break;
        }
        const allocations = createModelLabAllocator().setShare(
          state.trainingRuns.flatMap((run) =>
            run.plan && run.allocation
              ? [
                  {
                    runId: run.id,
                    sharePercent: run.allocation.sharePercent,
                  },
                ]
              : [],
          ),
          action.runId,
          action.sharePercent,
        );
        for (const allocation of allocations) {
          const run = state.trainingRuns.find(
            (candidate) => candidate.id === allocation.runId,
          );
          if (run?.plan) run.allocation = allocation;
        }
        break;
      }

      case 'startPosttrain': {
        const model = _findModel(state, action.modelId);
        if (
          !model ||
          model.status === 'training' ||
          model.status === 'deprecated'
        ) {
          _warn(
            state,
            `startPosttrain rejected: unknown model ${action.modelId}`,
          );
          break;
        }
        const alreadyRunning = state.trainingRuns.some(
          (run) => run.kind === 'posttrain' && run.modelId === action.modelId,
        );
        if (alreadyRunning) {
          _warn(
            state,
            `startPosttrain rejected: ${action.modelId} already has a post-train running`,
          );
          break;
        }
        const rentedForRun = _rentForRun(
          state,
          action.rentGpusForRun,
          action.type,
        );
        const alignmentControl = _fundedResearchEffects(
          state,
          _rulesForState(state),
        )?.read('alignment.control-confidence', 1);
        state.trainingRuns.push({
          id: _nextRunId(state),
          kind: 'posttrain',
          modelId: model.id,
          reservedGpus: _clampReservation(
            state,
            action.reservedGpus,
            action.type,
          ),
          autoReserve: action.autoReserve,
          rentedForRun,
          targetGpuDays: action.targetGpuDays,
          investedGpuDays: 0,
          ...(alignmentControl?.contributions.length
            ? { researchEffectTraces: [alignmentControl] }
            : {}),
        });
        break;
      }

      case 'distill': {
        // The parked-mechanic gate, ahead of the unlock check: the player and
        // every rival execute this same case, so one line is the whole parity
        // story. See constants.ts DISTILLATION_ENABLED for why.
        const distillationUnlock = _fundedResearchEffects(
          state,
          _rulesForState(state),
        )?.readUnlock('feature.distillation');
        const fundedDistillation = distillationUnlock?.unlocked === true;
        if (!isDistillationEnabled() && !fundedDistillation) {
          _warn(state, `distill rejected: ${DISTILLATION_DISABLED_REASON}`);
          break;
        }
        if (
          !fundedDistillation &&
          !state.research.unlocked.includes('distillation')
        ) {
          _warn(
            state,
            'distill rejected: distillation research is not unlocked',
          );
          break;
        }
        const source = _findModel(state, action.sourceModelId);
        if (
          !source ||
          (source.status !== 'serving' &&
            source.status !== 'openWeights' &&
            source.status !== 'ready')
        ) {
          _warn(
            state,
            `distill rejected: unknown model ${action.sourceModelId}`,
          );
          break;
        }
        const model = _createTrainingModel(
          state,
          action.name,
          source.paramsB * DISTILL_PARAMS_FACTOR,
        );
        model.stats.efficiency = DISTILL_EFFICIENCY;
        model.stats.safety = source.stats.safety;
        const targetGpuDays =
          DISTILL_COMPUTE_FRACTION * source.investedPretrainCompute;
        // Distills default to AUTO: soak idle GPUs with serving protected,
        // like any other run. (They used to reserve one GPU per GPU-day and
        // swallow the fleet.) An explicit reservation opts out of auto.
        const distillAuto =
          action.autoReserve ?? action.reservedGpus === undefined;
        const requestedGpus = action.reservedGpus ?? 0;
        state.models.push(model);
        state.trainingRuns.push({
          id: _nextRunId(state),
          kind: 'distill',
          modelId: model.id,
          reservedGpus: _clampReservation(state, requestedGpus, action.type),
          autoReserve: distillAuto,
          targetGpuDays,
          investedGpuDays: 0,
          distillCapability:
            DISTILL_CAPABILITY_FACTOR * source.stats.capability,
          distillKnowledge: DISTILL_CAPABILITY_FACTOR * source.stats.knowledge,
          distillAlignment: DISTILL_CAPABILITY_FACTOR * source.stats.alignment,
          ...(distillationUnlock?.unlocked
            ? { researchUnlockTraces: [distillationUnlock] }
            : {}),
        });
        break;
      }

      case 'setTrainingReservation': {
        const run = state.trainingRuns.find(
          (candidate) => candidate.id === action.runId,
        );
        if (!run) {
          _warn(
            state,
            `setTrainingReservation rejected: unknown run ${action.runId}`,
          );
          break;
        }
        if (!_isFiniteNonNegativeInteger(action.reservedGpus)) {
          _warn(
            state,
            'setTrainingReservation rejected: reservation must be a finite non-negative integer',
          );
          break;
        }
        run.reservedGpus = _clampReservation(
          state,
          action.reservedGpus,
          action.type,
        );
        run.autoReserve = false;
        break;
      }

      case 'setTrainingAutoReserve': {
        const run = state.trainingRuns.find(
          (candidate) => candidate.id === action.runId,
        );
        if (!run) {
          _warn(
            state,
            `setTrainingAutoReserve rejected: unknown run ${action.runId}`,
          );
          break;
        }
        run.autoReserve = action.autoReserve;
        break;
      }

      case 'deploy': {
        const model = _findModel(state, action.modelId);
        if (!model || model.status !== 'ready') {
          _warn(state, `deploy rejected: unknown model ${action.modelId}`);
          break;
        }
        if (!Number.isFinite(action.price) || action.price <= 0) {
          _warn(
            state,
            'deploy rejected: price must be a finite positive number',
          );
          break;
        }
        model.status = 'serving';
        model.price = action.price;
        model.releasedQuarter = state.quarter;
        // Provenance, written once: the day it went on sale and what it cost
        // that day. A relaunch of the same entity keeps the original launch.
        model.releasedDay = model.releasedDay ?? currentDay(state);
        model.launchPrice = model.launchPrice ?? action.price;
        const seeds = emptySegments();
        for (const segment of _segmentKeys()) {
          const score = segmentScore(model, segment);
          seeds[segment] =
            LAUNCH_DEMAND_BASE *
            (1 + state.company.hype / 100) *
            (score / 50) *
            SEGMENTS[segment].tamShare;
        }
        const launchDemand = _sumSegments(seeds);
        model.demandBase = 0;
        model.demandMix = normalizeFromTotals(seeds);
        model.demandRamp = _foldRamp(
          model.demandRamp,
          launchDemand,
          LAUNCH_RAMP_DAYS,
        );
        if (_isBadValueRelease(state, model)) {
          _mutateSentiment(
            state,
            'badValueRelease',
            `Sentiment penalty from weak value release for ${model.name}`,
            SENTIMENT_BAD_VALUE_RELEASE,
          );
        }
        break;
      }

      case 'deprecate': {
        const model = _findServingModel(state, action.modelId);
        if (!model) {
          _warn(state, `deprecate rejected: unknown model ${action.modelId}`);
          break;
        }
        const totalServingDemandBase = state.models
          .filter((candidate) => candidate.status === 'serving')
          .reduce((sum, candidate) => sum + candidate.demandBase, 0);
        const outcome = deprecationOutcome(
          model.demandBase,
          totalServingDemandBase,
        );
        const remaining = state.models.filter(
          (candidate) =>
            candidate.status === 'serving' && candidate.id !== model.id,
        );
        const remainingDemand = remaining.reduce(
          (sum, candidate) => sum + candidate.demandBase,
          0,
        );
        const removedDemand = -model.demandBase;

        model.status = 'deprecated';
        model.demandBase = 0;
        model.demandMix = normalizeFromTotals(model.demandMix);
        _accrueDemand(
          state,
          model,
          'deprecation',
          `Deprecated ${model.name}`,
          removedDemand,
        );

        if (remainingDemand > 0) {
          for (const survivor of remaining) {
            const migrated =
              outcome.migratedDemand * (survivor.demandBase / remainingDemand);
            survivor.demandBase += migrated;
            _accrueDemand(
              state,
              survivor,
              'deprecation',
              `Demand migrated to ${survivor.name}`,
              migrated,
            );
          }
        }

        deprecationToday += outcome.trustPenalty;
        _mutateTrust(
          state,
          'deprecation',
          'Trust penalty from deprecation',
          -outcome.trustPenalty,
        );
        _mutateSentiment(
          state,
          'deprecation',
          `Sentiment penalty from deprecating ${model.name}`,
          SENTIMENT_DEPRECATION,
        );
        break;
      }

      case 'releaseOpenWeights': {
        const model = _findServingModel(state, action.modelId);
        if (!model) {
          _warn(
            state,
            `releaseOpenWeights rejected: unknown model ${action.modelId}`,
          );
          break;
        }
        const previousDemandBase = model.demandBase;
        const outcome = openReleaseOutcome(model);
        model.status = 'openWeights';
        model.openWeightsDay = model.openWeightsDay ?? currentDay(state);
        model.demandMix = normalizeFromTotals(model.demandMix);
        model.demandRamp = _foldRamp(
          model.demandRamp,
          -(previousDemandBase - outcome.retainedDemandBase),
          OPEN_WEIGHTS_RAMP_DAYS,
        );
        _mutateHype(
          state,
          'openRelease',
          `Open release hype for ${model.name}`,
          outcome.hypeSpike,
        );
        _mutateEcosystem(
          state,
          'openRelease',
          `Open release ecosystem for ${model.name}`,
          outcome.ecosystemGain,
        );
        _mutateSentiment(
          state,
          'openRelease',
          `Sentiment lift from open release for ${model.name}`,
          SENTIMENT_OPEN_RELEASE,
        );
        break;
      }

      case 'acceptFunding': {
        const rules = _rulesForState(state);
        if (rules.finance.mode === 'startup-rounds') {
          const result = _applyDomainAction(state, action.type, () => {
            const capital = state.company.capital;
            if (!capital) {
              throw new Error('v0.7 company capital state is missing');
            }
            const active = capital.rounds.find(
              (round) => round.id === capital.activeRoundId,
            );
            if (!active || active.status !== 'open') {
              throw new Error('company has no active open v0.7 funding round');
            }
            let offerId = action.offerId;
            if (offerId === undefined) {
              if (active.offers.length !== 1) {
                throw new Error(
                  'offerId is required when a v0.7 round has multiple offers',
                );
              }
              offerId = active.offers[0]!.id;
            }
            const acceptedOffer = active.offers.find(
              (offer) => offer.id === offerId,
            );
            if (!acceptedOffer) {
              throw new Error(`Unknown funding offer: ${offerId}`);
            }
            const transition = createFundingRoundSystem(
              rules.finance.startupRounds.lifecycle,
            ).acceptFundingOffer(capital, offerId, {
              day: currentDay(state),
              metrics: {},
            });
            const founderOwnership =
              ownershipBreakdown(transition.state.capTable).positions.find(
                (position) => position.holderId === 'founder',
              )?.ownershipFraction ?? 0;
            return { transition, founderOwnership, acceptedOffer };
          });
          if (result) {
            const funding = _bookFundingCash(
              state,
              acceptedFundingOfferResult({
                offer: result.acceptedOffer,
                transition: result.transition,
              }),
            );
            state.company.capital = funding.capital;
            state.company.ownershipFraction = result.founderOwnership;
            researchTalentFinance.push(
              _instantCapitalEvidence(state, actorId, origin, funding),
            );
          }
          break;
        }
        const offer = state.pendingOffer;
        if (!offer) {
          _warn(state, 'acceptFunding rejected: no funding offer pending');
          break;
        }
        _mutateCash(state, 'funding', 'Funding round proceeds', offer.amount);
        state.company.ownershipFraction *= 1 - offer.equityFraction;
        state.lastRoundValuation = offer.valuation;
        state.pendingOffer = undefined;
        break;
      }
    }

    const warnings = state.accrual.warnings.slice(warningStart);
    const reason = warnings.find((warning) => warning.includes('rejected'));
    actorActions.push({
      actorId,
      origin,
      action: structuredClone(action),
      outcome: reason ? 'rejected' : 'accepted',
      warnings,
      ...(reason ? { reason } : {}),
    });
  }

  return {
    deprecationToday,
    actorActions,
    modelLabEvents,
    researchTalentFinance,
  };
}

/**
 * Split today's fleet between training reservations and serving headroom.
 *
 * `demandGpus` is the fleet the day's serving book is going to ask for, and
 * every caller has to say what it is, because *where* that number comes from
 * differs by ruleset and getting it wrong is not a rounding error — it is the
 * difference between an auto run taking the idle tail of a cluster and taking
 * the cluster. Current rules use the same cohort-derived tick-start forecast
 * for every actor; legacy rules retain their installed-demand forecast.
 */
function _planReservations(
  state: GameState,
  demandGpus: number,
): ReservationPlan {
  const fleet = _fleetGpus(state);
  const richRuns = state.trainingRuns.filter((run) => run.plan !== undefined);
  const legacyAutoRuns = state.trainingRuns.filter(
    (run) => run.plan === undefined && run.autoReserve,
  );
  const manualReserved = state.trainingRuns.reduce(
    (sum, run) =>
      sum +
      (run.plan === undefined && !run.autoReserve
        ? _plannedManualHold(run)
        : 0),
    0,
  );
  // Research budgets a few GPUs and training can absorb a whole fleet, so
  // training takes what serving and research leave.
  const researchGpus = reservedResearchGpus(state.research.portfolio);
  const richAllocation = createModelLabAllocator().assignDay({
    totalGpus: Math.max(0, fleet - manualReserved),
    servingRequiredGpus: Math.max(0, demandGpus) + researchGpus,
    allocations: richRuns.map((run) => ({
      runId: run.id,
      sharePercent: run.allocation?.sharePercent ?? 0,
    })),
    workloads: richRuns.map((run) => ({
      runId: run.id,
      remainingGpuDays: _remainingGpuDays(run),
    })),
  });
  const richByRunId = new Map(
    richAllocation.assignments.map((assignment) => [
      assignment.runId,
      assignment.assignedGpus,
    ]),
  );
  const legacyIdle = richAllocation.idleGpus;
  const autoByRunId = _shareIdleAcrossAutoRuns(legacyAutoRuns, legacyIdle);
  const totalReserved = state.trainingRuns.reduce((sum, run) => {
    if (run.plan) return sum + (richByRunId.get(run.id) ?? 0);
    if (run.autoReserve) return sum + (autoByRunId.get(run.id) ?? 0);
    return sum + _plannedManualHold(run);
  }, 0);
  const scale =
    totalReserved > fleet && totalReserved > 0 ? fleet / totalReserved : 1;
  const effectiveByRunId = new Map<string, number>();
  let totalEffectiveReserved = 0;

  for (const run of state.trainingRuns) {
    const planned = run.plan
      ? (richByRunId.get(run.id) ?? 0)
      : run.autoReserve
        ? (autoByRunId.get(run.id) ?? 0)
        : _plannedManualHold(run);
    const effective = planned * scale;
    effectiveByRunId.set(run.id, effective);
    totalEffectiveReserved += effective;
  }

  _warnOnStarvedAutoRuns(state, legacyAutoRuns, legacyIdle);

  return {
    effectiveByRunId,
    totalEffectiveReserved,
    freeGpus: Math.max(0, fleet - totalEffectiveReserved),
  };
}

/** Compute a run can still absorb. A 271 GPU-day run at 90 GPUs/day needs 1
 * on its fourth day, and `_advanceTraining` will only invest 1 — so the day's
 * plan must withhold 1, not 90. The other 89 belong to serving and auto runs
 * *today*, not tomorrow. */
function _remainingGpuDays(run: TrainingRun): number {
  return Math.max(0, run.targetGpuDays - run.investedGpuDays);
}

function _plannedManualHold(run: TrainingRun): number {
  return Math.min(Math.max(0, run.reservedGpus), _remainingGpuDays(run));
}

/**
 * GPUs the serving book will ask for today.
 *
 * With `requested` present this is the contested allocation, matched to how
 * `computeDailyServing` reads the same map: a servable model missing from it
 * was allocated nothing.
 */
function _servingHeadroomGpus(
  state: GameState,
  requested?: ReadonlyMap<string, Record<Segment, number>>,
): number {
  return _servableModels(state).reduce((sum, model) => {
    const throughput = perGpuDailyThroughput(
      model,
      state.research.multipliers.inferenceThroughput,
    );
    if (throughput <= 0) {
      return sum;
    }
    const tokens = requested
      ? sumSegments(requested.get(model.id) ?? emptySegments())
      : dailyDemandTokens(model, state.company.hype, state.company.ecosystem);
    return sum + tokens / throughput;
  }, 0);
}

/**
 * Hand the idle pool to the auto runs, evenly, capping each at the compute it
 * can still absorb and re-sharing whatever that frees. Without the re-share, a
 * run one GPU-day from done would sit on an equal slice it cannot spend.
 */
function _shareIdleAcrossAutoRuns(
  autoRuns: readonly TrainingRun[],
  idle: number,
): Map<string, number> {
  const shares = new Map<string, number>(autoRuns.map((run) => [run.id, 0]));
  let pool = Math.max(0, idle);
  let open = autoRuns.filter((run) => _remainingGpuDays(run) > 0);

  while (open.length > 0 && pool > 1e-12) {
    const share = pool / open.length;
    const capped = open.filter((run) => _remainingGpuDays(run) <= share);
    if (capped.length === 0) {
      for (const run of open) {
        shares.set(run.id, share);
      }
      break;
    }
    for (const run of capped) {
      const remaining = _remainingGpuDays(run);
      shares.set(run.id, remaining);
      pool -= remaining;
    }
    const settled = new Set(capped.map((run) => run.id));
    open = open.filter((run) => !settled.has(run.id));
  }

  return shares;
}

/** An auto run pinned at zero is a legitimate outcome — manual reservations
 * and customers both outrank it — but a run that makes no progress for days
 * with nothing in the log reads as a broken simulation rather than a full one. */
function _warnOnStarvedAutoRuns(
  state: GameState,
  autoRuns: readonly TrainingRun[],
  idle: number,
): void {
  if (idle > 1e-12 || !autoRuns.some((run) => _remainingGpuDays(run) > 0)) {
    return;
  }
  const warning =
    'auto-reserve training is getting 0 GPUs: manual reservations and serving demand already claim the whole fleet';
  if (!state.accrual.warnings.includes(warning)) {
    _warn(state, warning);
  }
}

/**
 * Serving headroom, re-checked against the fleet still on the floor.
 *
 * A run that completes hands its rentals back inside `_advanceTraining` —
 * after the day's plan fixed `freeGpus` from the pre-handback fleet. Serving
 * must not run on GPUs the lab has already returned to the shared shelf.
 */
function _servingGpusAfterTraining(
  state: GameState,
  reservations: ReservationPlan,
): number {
  const stillHeld = state.trainingRuns.reduce(
    (sum, run) => sum + (reservations.effectiveByRunId.get(run.id) ?? 0),
    0,
  );
  return Math.min(
    reservations.freeGpus,
    Math.max(0, _fleetGpus(state) - stillHeld),
  );
}

function _receiveDeliveries(
  state: GameState,
  currentAbsoluteDay: number,
  events: GameEvent[],
): void {
  const pending = [];

  for (const delivery of state.pendingGpuDeliveries) {
    if (delivery.arrivesOnDay <= currentAbsoluteDay) {
      state.company.gpus += delivery.count;
      _accrue(state, 'gpus', 'delivery', 'GPUs came online', delivery.count);
      state.accrual.headlines.push(`${delivery.count} GPUs came online`);
      events.push({
        kind: 'gpusOnline',
        message: `${delivery.count} GPUs came online`,
      });
    } else {
      pending.push(delivery);
    }
  }

  state.pendingGpuDeliveries = pending;
}

function _growTamDaily(state: GameState): void {
  if (state.market.tamGrowthPerQuarter === 0) {
    return;
  }
  state.market.tamTokens *=
    (1 + state.market.tamGrowthPerQuarter) ** (1 / DAYS_PER_QUARTER);
}

/** Everything one rival carries from "it has acted" to "it has been paid".
 * The market is contested in between, so acting and settling are two passes. */
interface RivalDayContext {
  operatingRival: Rival;
  shell: GameState;
  decision: Rival['decision'];
  todayActions: ActorActionOutcome[];
  /** Instant capital transitions accepted during this actor's board meeting. */
  actionResearchTalentFinance: ActorResearchTalentFinanceDay[];
  reservations: ReservationPlan;
  momentumKick: number;
  researchSpend: number;
  talentSpend: number;
  researchComputeGpus: number;
  trustBefore: number;
  deprecationToday: number;
  /** Absent once the lab has left: an exited lab makes no offers. */
  appeal?: RivalMarketEstimate;
  solvency: RivalSolvencyState;
  /** False once the lab has exited — it no longer acts, serves, or books. */
  trading: boolean;
}

interface RivalDayPlan {
  actorActions: ActorActionOutcome[];
  rivalDecisions: RivalDecisionTelemetry[];
  modelLabEvents: ModelLabDomainEvent[];
  contexts: RivalDayContext[];
  /** The lab holding the benchmark at the opening of the day. */
  benchmarkLeaderLab?: string;
  /** Public capability score at the opening of the day. */
  benchmarkLeaderCapability: number;
  playerIsBenchmarkLeader: boolean;
}

/** What each strategy does with its weights when the lights go out.
 *
 * An open lab's entire thesis is the commons, and a cheap lab never kept its
 * advantage in the weights anyway — both dump them on the way out. A frontier
 * lab's weights are the last asset its creditors can price (and the one thing
 * its safety story will not let it hand over), and an enterprise lab's
 * customer contracts forbid it — both shelve them. */
const RIVAL_EXIT_LEGACY: Readonly<Record<RivalStrategy, RivalExitLegacy>> = {
  frontier: 'shelved',
  enterprise: 'shelved',
  open: 'openWeights',
  cheap: 'openWeights',
};

function _isDistressRaise(ruleId: string): boolean {
  return (
    ruleId === 'cash-distress-accept' || ruleId === 'runway-distress-accept'
  );
}

/** Insolvent, with no round on the table and no investor left to ask. */
function _isTerminallyInsolvent(
  rival: Rival,
  solvency: RivalSolvencyState,
  financeRules: Ruleset['finance'],
): boolean {
  if (rival.company.cash >= 0) return false;
  if (financeRules.mode === 'startup-rounds') {
    const capital = rival.company.capital;
    const legacyPatienceExhausted = investorsAreDone(
      solvency.distressedRaises,
      rival.finance.lastClosed?.netBurn ?? 0,
    );
    const hasStartupFundingPath =
      capital !== undefined &&
      (capital.activeRoundId !== undefined ||
        (!legacyPatienceExhausted &&
          nextStartupFundingStage(capital.stage) !== undefined &&
          capital.rounds.length <
            financeRules.startupRounds.lifecycle.maximumRounds));
    return !hasStartupFundingPath;
  }
  const hasFundingPath = rival.pendingOffer !== undefined;
  return (
    !hasFundingPath &&
    investorsAreDone(
      solvency.distressedRaises,
      rival.finance.lastClosed?.netBurn ?? 0,
    )
  );
}

/**
 * One day of a rival's lifecycle: solvent, winding down, or gone.
 *
 * A lab that runs out of both cash and investors announces its wind-down and
 * keeps trading for a month — long enough for the player to read The Wire and
 * position for the share that is about to come loose — and then leaves, fleet
 * fire-sold and portfolio closed. This is also the late-game release valve:
 * consolidation hands contested demand back to whoever is still standing.
 */
function _advanceRivalLifecycle(
  rival: Rival,
  shell: GameState,
  state: GameState,
  day: number,
  events: GameEvent[],
  financeRules: Ruleset['finance'],
): RivalSolvencyState {
  const solvency: RivalSolvencyState = { ...rival.solvency };
  if (solvency.status === 'exited') {
    return solvency;
  }

  if (solvency.status === 'active') {
    if (!_isTerminallyInsolvent(rival, solvency, financeRules)) {
      return solvency;
    }
    solvency.status = 'windingDown';
    solvency.windDownStartedDay = day;
    solvency.exitDay = day + RIVAL_WIND_DOWN_DAYS;
    _announceRival(
      state,
      events,
      'rivalWindDown',
      `${rival.name} is insolvent and has begun winding down — its investors declined another round.`,
      rival.id,
    );
    return solvency;
  }

  if (day < (solvency.exitDay ?? Number.POSITIVE_INFINITY)) {
    return solvency;
  }

  solvency.status = 'exited';
  solvency.legacy = RIVAL_EXIT_LEGACY[rival.strategy];
  _fireSaleFleet(shell, rival.name);
  _closeRivalPortfolio(shell);
  _announceRival(
    state,
    events,
    'rivalExit',
    solvency.legacy === 'openWeights'
      ? `${rival.name} has shut down and released ${rival.modelName}'s weights on the way out.`
      : `${rival.name} has shut down; ${rival.modelName} was shelved with the company.`,
    rival.id,
  );
  return solvency;
}

/** Everyone knows why the fleet is for sale, so it does not fetch book value.
 * The racks themselves do not evaporate: somebody bought them, and in a market
 * with three hyperscalers in it, somebody is one of the hyperscalers. They
 * come back as rentable capacity, which is what makes fleet conservation an
 * invariant the whole simulation can be checked against. */
function _fireSaleFleet(shell: GameState, labName: string): void {
  const proceeds =
    shell.company.gpus * shell.gpuMarket.pricePerGpu * RIVAL_FIRE_SALE_FRACTION;
  if (proceeds > 0) {
    _mutateCash(
      shell,
      'fireSale',
      `Fire sale of ${labName}'s GPU fleet`,
      proceeds,
    );
  }
  _absorbFleetIntoPools(shell.hyperscalers, shell.company.gpus);
  shell.company.gpus = 0;
  // The rented half of a dead lab's fleet goes straight back to the pools it
  // came from — those racks are somebody else's property and always were.
  _releaseGpus(shell, shell.company.rentedGpus);
  shell.company.rentedGpus = 0;
  shell.company.rentals = {};
  shell.company.autoRentedGpus = 0;
  shell.company.autoRent = undefined;
  shell.trainingRuns = [];
  shell.pendingGpuDeliveries = [];
}

/** Nothing an exited lab shipped is still on sale, whatever happened to the
 * weights: the legacy decides what the benchmark board remembers, not what
 * the market can buy. */
function _closeRivalPortfolio(shell: GameState): void {
  for (const model of shell.models) {
    if (model.status === 'deprecated') {
      continue;
    }
    model.status = 'deprecated';
    model.demandBase = 0;
    model.demandRamp = undefined;
  }
}

function _announceRival(
  state: GameState,
  events: GameEvent[],
  kind: GameEvent['kind'],
  message: string,
  actorId: string,
): void {
  state.accrual.headlines.push(message);
  events.push({ kind, message, actorId });
}

/** Autonomous rivals decide through canonical PlayerAction commands and then
 * advance on the same resource/training machinery as the player. The adapter
 * keeps policy, action execution, and compatibility projections separate.
 *
 * Pass one only: decide, act, train, and price an appeal. Funded research and
 * serving both wait for pass two, after the user allocator has produced the
 * actor's exact settled request book. */
/**
 * Everything a customer could put on a purchase order today, as capability
 * against price.
 *
 * Eligibility is the leaderboards' own — `isBoardEligible` for what is on sale,
 * `pricePerfEligibleRivals` for whose catalogue still trades — so a lab's idea
 * of the market is exactly the board the player reads on the Models tab.
 */
function _marketPriceOffers(state: GameState): MarketPriceOffer[] {
  const offers: MarketPriceOffer[] = [];
  const collect = (actorId: string, models: readonly ModelEntity[]): void => {
    for (const model of models) {
      if (!isBoardEligible(model) || model.price <= 0) continue;
      offers.push({
        actorId,
        capability: model.stats.capability,
        price: model.price,
      });
    }
  };
  collect('player', state.models);
  for (const rival of pricePerfEligibleRivals(state.rivals)) {
    collect(rival.id, rival.models ?? []);
  }
  return offers;
}

function _rivalUserDataObservation(
  state: GameState,
  shell: GameState,
  rival: Rival,
  servingForecastGpus: number,
): RivalUserDataObservation | undefined {
  const actorData = state.dataEconomy.actors.find(
    (actor) => actor.actorId === rival.id,
  );
  if (!actorData) return undefined;

  const assignedUsersBySegment: Record<Segment, number> = {
    developers: 0,
    enterprise: 0,
    massMarket: 0,
  };
  for (const cohort of state.userMarket.cohorts) {
    if (cohort.labId !== rival.id) continue;
    assignedUsersBySegment[cohort.segmentId] += cohort.users;
  }
  const unallocatedUsersBySegment: Record<Segment, number> = {
    developers: 0,
    enterprise: 0,
    massMarket: 0,
  };
  for (const population of state.userMarket.segmentPopulations) {
    unallocatedUsersBySegment[population.segmentId] =
      population.unallocatedUsers;
  }
  const trainingHolds = shell.trainingRuns.reduce(
    (total, run) =>
      total +
      Math.min(
        Math.max(0, run.reservedGpus),
        Math.max(0, run.targetGpuDays - run.investedGpuDays),
      ),
    0,
  );

  return {
    actorData: structuredClone(actorData),
    assignedUsersBySegment,
    unallocatedUsersBySegment,
    idleComputeGpus: Math.max(
      0,
      _fleetGpus(shell) - Math.max(0, servingForecastGpus) - trainingHolds,
    ),
  };
}

function _advanceRivalAgents(
  state: GameState,
  day: number,
  events: GameEvent[],
  rules: Ruleset,
  assignedCohortForecasts?: ReadonlyMap<string, ActorCohortRequestForecast>,
): RivalDayPlan {
  const actorActions: ActorActionOutcome[] = [];
  const rivalDecisions: RivalDecisionTelemetry[] = [];
  const modelLabEvents: ModelLabDomainEvent[] = [];
  const playerBestCapability = _bestPlayerCapability(state) ?? 0;
  // Customer demand is priced against the benchmark leader known at the
  // opening of the day. A release earns the leader multiplier on the next
  // tick, avoiding actor-order advantages inside this map.
  const benchmarkLeader = benchmarkLeaderboard(state)[0];
  const benchmarkLeaderLab = benchmarkLeader?.lab;
  const benchmarkLeaderCapability = benchmarkLeader?.score ?? 0;
  const playerIsBenchmarkLeader = playerBenchmarkRank(state) === 1;
  // Balance pass 2: the price/capability cross-section every lab can see —
  // read once, at the opening of the day, so no rival prices against a move a
  // rival earlier in the loop made this morning.
  const marketOffers = _marketPriceOffers(state);
  const contexts = state.rivals.map((rawRival) => {
    // `runDay` already normalized and caller-detached every rival in
    // `_cloneState`. Normalizing again here cloned every rich model and
    // training record a second time before `_rivalShell` built the isolated
    // actionable copy. Standalone `applyRivalActions` keeps its boundary
    // normalization; this daily path owns an already-normalized record.
    const rival = rawRival;
    let shell = _rivalShell(state, rival);
    const trustBefore = rival.company.trust;
    const solvency = _advanceRivalLifecycle(
      rival,
      shell,
      state,
      day,
      events,
      rules.finance,
    );
    let decision = { ...rival.decision };
    let todayActions: ActorActionOutcome[] = [];
    let actionResearchTalentFinance: ActorResearchTalentFinanceDay[] = [];
    let deprecationToday = 0;

    if (solvency.status === 'exited') {
      // A lab that has left the market keeps its history and nothing else.
      return {
        operatingRival: _syncRivalResources(rival, shell, decision),
        shell,
        decision,
        todayActions,
        actionResearchTalentFinance,
        reservations: _planReservations(shell, 0),
        momentumKick: 0,
        researchSpend: 0,
        talentSpend: 0,
        researchComputeGpus: 0,
        trustBefore,
        deprecationToday,
        solvency,
        trading: false,
      };
    }

    // The causal fleet forecast. Every capacity decision below — what to rent,
    // what to buy, what training may hold, what is left to serve with — reads
    // this one number, computed once before the board meeting.
    const servingForecastGpus = _rivalServingForecastGpus(
      shell,
      rival,
      rules.users.enabled,
      assignedCohortForecasts?.get(rival.id),
    );

    // A lab in wind-down is a going concern that has stopped making plans.
    if (solvency.status === 'active' && day >= decision.nextDecisionDay) {
      const fundingOffer = rival.pendingOffer
        ? { ...rival.pendingOffer }
        : undefined;
      const plan = planRivalDecision(
        {
          day,
          quarter: state.quarter,
          playerBestCapability,
          benchmarkCeiling: state.market.benchmarkCeiling,
          rival,
          rentPerQuarter: state.gpuMarket.rentPerQuarter,
          gpuSpotPrice: state.gpuMarket.pricePerGpu,
          openGpuOrderUnits:
            openOrderFor(state.gpuMarket.producer, rival.id)?.order.units ?? 0,
          servingForecastGpus,
          marketOffers,
          trainingRules: rules.training,
          modelLabRules: rules.modelLab,
          acquiredSourceModelLabCorpusIds:
            rules.dataEconomy.acquiredSourceModelLabCorpusIds,
          rivalRules: rules.rivals,
          resourceRules: {
            research: rules.research,
            talent: rules.talent,
            finance: rules.finance,
          },
          commercialLimits: rules.dataEconomy.limits,
          userData:
            rules.users.enabled && rules.dataEconomy.enabled
              ? _rivalUserDataObservation(
                  state,
                  shell,
                  rival,
                  servingForecastGpus,
                )
              : undefined,
        },
        rules.rivals,
      );
      const context = _applyActions(shell, plan.actions, rival.id, 'rival');
      deprecationToday = context.deprecationToday;
      todayActions = context.actorActions;
      actionResearchTalentFinance = context.researchTalentFinance;
      actorActions.push(...todayActions);
      modelLabEvents.push(...context.modelLabEvents);
      const evidenceDay =
        plan.response.evidenceDay !== undefined &&
        plan.response.evidenceDay < day
          ? plan.response.evidenceDay
          : undefined;
      const operatingEvidenceDay =
        plan.operating.evidenceDay !== undefined &&
        plan.operating.evidenceDay < day
          ? plan.operating.evidenceDay
          : undefined;
      const fundingEvidenceDay =
        plan.funding.evidenceDay !== undefined && plan.funding.evidenceDay < day
          ? plan.funding.evidenceDay
          : undefined;
      const fundingAccepted = todayActions.some(
        (entry) =>
          entry.outcome === 'accepted' && entry.action.type === 'acceptFunding',
      );
      if (fundingAccepted && _isDistressRaise(plan.funding.ruleId)) {
        solvency.distressedRaises += 1;
      }
      rivalDecisions.push({
        day,
        actorId: rival.id,
        coreStrategy: rival.strategy,
        previousProgram: plan.response.previousProgram,
        activeProgram: plan.response.activeProgram,
        responseRuleId: plan.response.ruleId,
        ...(evidenceDay !== undefined ? { evidenceDay } : {}),
        operatingRuleId: plan.operating.ruleId,
        ...(operatingEvidenceDay !== undefined ? { operatingEvidenceDay } : {}),
        operatingRationale: plan.operating.rationale,
        fundingRuleId: plan.funding.ruleId,
        ...(fundingEvidenceDay !== undefined ? { fundingEvidenceDay } : {}),
        ...(plan.funding.evidenceQuarter !== undefined
          ? { fundingEvidenceQuarter: plan.funding.evidenceQuarter }
          : {}),
        ...(typeof plan.funding.runwayQuarters === 'number' &&
        Number.isFinite(plan.funding.runwayQuarters)
          ? { fundingRunwayQuarters: plan.funding.runwayQuarters }
          : {}),
        fundingRationale: plan.funding.rationale,
        computeRuleId: plan.compute.ruleId,
        ...(plan.compute.orderedUnits > 0
          ? { computeOrderedUnits: plan.compute.orderedUnits }
          : {}),
        computeRationale: plan.compute.rationale,
        rationale: plan.response.rationale,
      });
      const operatingBook =
        plan.operating.acted &&
        operatingEvidenceDay !== undefined &&
        rival.lastDayStats?.day === operatingEvidenceDay
          ? rival.lastDayStats
          : undefined;
      decision = {
        ...decision,
        // A competitor's board meeting does not run on a metronome, and a
        // player should not be able to time one to the day.
        nextDecisionDay:
          day +
          Math.max(
            1,
            decision.cadenceDays +
              rivalCadenceJitterDays(state.seed, rival.id, day),
          ),
        activeProgram: plan.response.activeProgram,
        lastPivotDay: plan.response.lastPivotDay,
        lastResponseRuleId: plan.response.ruleId,
        lastResponseEvidenceDay: plan.response.lastResponseEvidenceDay,
        marketResponse: plan.response.marketResponse,
        operatingResponse: operatingBook
          ? {
              ruleId: plan.operating.ruleId,
              summary: plan.operating.rationale,
              evidence:
                `${((1 - operatingBook.degradation) * 100).toFixed(0)}% served · ` +
                `$${Math.round(operatingBook.revenueToday).toLocaleString('en-US')} revenue · ` +
                `${operatingBook.netToday >= 0 ? '+' : '-'}$${Math.round(Math.abs(operatingBook.netToday)).toLocaleString('en-US')} net/day`,
              evidenceDay: operatingBook.day,
            }
          : decision.operatingResponse,
        capitalResponse: fundingOffer
          ? {
              ruleId: plan.funding.ruleId,
              outcome: fundingAccepted ? 'accepted' : 'held',
              summary: plan.funding.rationale,
              evidence:
                `${fundingAccepted ? 'Raised' : 'Held'} ` +
                `$${Math.round(fundingOffer.amount).toLocaleString('en-US')} ` +
                `for ${(fundingOffer.equityFraction * 100).toFixed(0)}% at ` +
                `$${Math.round(fundingOffer.valuation).toLocaleString('en-US')} valuation · ` +
                `${(shell.company.ownershipFraction * 100).toFixed(1)}% founder ownership`,
              ...(fundingEvidenceDay !== undefined
                ? { evidenceDay: fundingEvidenceDay }
                : {}),
              ...(plan.funding.evidenceQuarter !== undefined
                ? { evidenceQuarter: plan.funding.evidenceQuarter }
                : {}),
              runwayQuarters:
                plan.funding.runwayQuarters ??
                rival.finance.lastClosed?.runwayQuarters ??
                null,
            }
          : decision.capitalResponse,
        lastRationale: plan.rationale,
      };
      if (
        todayActions.some(
          (entry) =>
            entry.outcome === 'accepted' &&
            entry.action.type === 'startPretrain',
        )
      ) {
        decision.modelCounter += 1;
      }
    }

    const rivalEvents: GameEvent[] = [];
    _receiveDeliveries(shell, day, rivalEvents);
    // The same auto-rent pass the player gets, off the same kind of forecast:
    // one mechanism, honoured daily, for every lab in the market.
    _applyAutoRentFor(shell, servingForecastGpus);
    // Serve-first: training yields to a paying book, down to a floor. See
    // `_enforceRivalServeFirst`.
    _enforceRivalServeFirst(shell, servingForecastGpus);
    // Pass one runs before user allocation, so every current-rules actor plans
    // from the same tick-start cohort activity forecast. Legacy rivals retain
    // their installed-demand and settled-book recovery law.
    const reservations = _planReservations(shell, servingForecastGpus);
    const momentumKick = _advanceTraining(
      shell,
      reservations,
      rivalEvents,
      {
        day,
        actorKind: 'rival',
        events: modelLabEvents,
      },
      rivalTrainingCompute(state.seed, rival.id, day),
      rules,
    );
    let researchSpend = 0;
    let talentSpend = 0;
    let researchComputeGpus = 0;
    // Legacy research has no finite cohort-serving contract. Funded research
    // waits for pass two so player and rival actors both protect the exact
    // post-allocation serving book before they receive any remaining compute.
    if (rules.research.mode !== 'funded-programs') {
      const researchResult = _runDailyResearch(shell, rivalEvents, rules);
      shell = researchResult.state;
      researchSpend = researchResult.spend;
    }
    // A rival's routine training noise stays off the player's wire, but a
    // completed post-train is market news for the same reason a release is:
    // it moved a competitor's benchmark, and the player can see benchmarks.
    for (const rivalEvent of rivalEvents) {
      if (rivalEvent.kind === 'posttrainComplete') {
        events.push({ ...rivalEvent, actorId: rival.id });
      }
    }
    const operatingRival = _projectRivalActions(
      _syncRivalResources(rival, shell, decision),
      todayActions,
      state.quarter,
    );
    const appeal = estimateRivalDemand(
      operatingRival,
      state.market,
      benchmarkLeaderLab,
      {
        benchmarkLeaderCapability,
        marketRules: rules.market,
      },
    );

    return {
      operatingRival,
      shell,
      decision,
      todayActions,
      actionResearchTalentFinance,
      reservations,
      momentumKick,
      researchSpend,
      talentSpend,
      researchComputeGpus,
      trustBefore,
      deprecationToday,
      appeal,
      solvency,
      trading: true,
    };
  });

  return {
    actorActions,
    rivalDecisions,
    modelLabEvents,
    contexts,
    benchmarkLeaderLab,
    benchmarkLeaderCapability,
    playerIsBenchmarkLeader,
  };
}

/**
 * Pass two: hand each rival the tokens the contested market actually gave it,
 * then close its operating books exactly as the player's are closed.
 */
function _settleRivalDay(
  state: GameState,
  day: number,
  plan: RivalDayPlan,
  contest: ContestedMarketDay,
  events: GameEvent[],
  modelPerceptionUpdates: EarnedPerceptionUpdate[],
  rules: Ruleset,
  preparedUserEconomy?: PreparedUserEconomy,
  cohortServingRows: CohortServingRow[] = [],
): ActorResearchTalentFinanceDayDraft[] {
  const researchTalentFinance: ActorResearchTalentFinanceDayDraft[] = [];
  state.rivals = plan.contexts.map((context) => {
    const {
      operatingRival,
      shell,
      decision,
      todayActions,
      actionResearchTalentFinance,
      reservations,
      momentumKick,
      researchSpend,
      talentSpend,
      researchComputeGpus,
      trustBefore,
      deprecationToday,
      solvency,
    } = context;
    if (!context.trading) {
      // Exited: no serving, no books, no new operating record. The market
      // redistributes its demand simply because it stopped bidding.
      return { ...operatingRival, solvency };
    }
    const rivalRequest =
      contest.rivalRequests.get(operatingRival.id) ?? _emptyRivalRequest();
    const incumbentOperating = _settleDailyIncumbentFinance(
      shell,
      operatingRival.id,
      day,
      rules,
    );
    const incumbentFinanceEvents: ActorIncumbentFinanceEvent[] = [
      ...actionResearchTalentFinance.flatMap(
        ({ incumbentFinance }) => incumbentFinance?.events ?? [],
      ),
      ...(incumbentOperating?.events ?? []),
    ];
    let settledOperatingRival = operatingRival;
    let settledResearchSpend = researchSpend;
    let settledTalentSpend = talentSpend;
    let settledResearchComputeGpus = researchComputeGpus;
    let settledResearch: ActorResearchTalentDayResult | undefined;
    let researchBefore: ResearchPortfolioState | undefined;
    if (rules.research.mode === 'funded-programs') {
      const requestsByModel = new Map<string, Record<Segment, number>>();
      for (const request of rivalRequest.modelDemand) {
        const modelRequest =
          requestsByModel.get(request.modelId) ?? emptySegments();
        addSegmentsInto(modelRequest, request.demandBySegment);
        requestsByModel.set(request.modelId, modelRequest);
      }
      const servingBeforeResearch = _servingGpusAfterTraining(
        shell,
        reservations,
      );
      researchBefore = structuredClone(shell.research.portfolio!);
      const funded = _runDailyFundedResearch(
        shell,
        operatingRival.id,
        day,
        wholeResearchGpus(
          servingBeforeResearch,
          _servingHeadroomGpus(shell, requestsByModel),
        ),
        rules,
        shell.company.incumbentFinance
          ? Math.max(
              0,
              shell.company.incumbentFinance.capitalBudget.approvedAmount -
                shell.company.incumbentFinance.capitalBudget.committedAmount,
            )
          : undefined,
      );
      settledResearchSpend = funded.researchSpend;
      settledTalentSpend = funded.talentSpend;
      settledResearchComputeGpus = funded.assignedResearchGpus;
      settledResearch = funded.evidence;
      incumbentFinanceEvents.push(...funded.incumbentFinanceEvents);
      settledOperatingRival = _syncRivalResources(
        operatingRival,
        shell,
        decision,
      );
    }
    const servingGpus = Math.max(
      0,
      _servingGpusAfterTraining(shell, reservations) -
        settledResearchComputeGpus,
    );
    const serving = computeRivalServing(
      settledOperatingRival,
      rivalRequest,
      servingGpus,
    );
    const subscriptions = preparedUserEconomy
      ? _settleActorSubscriptions(
          preparedUserEconomy,
          settledOperatingRival.id,
          serving.models,
          rules.users.daysPerMonth,
          rules.users.demand.tokensPerEngineUnit,
        )
      : undefined;
    if (subscriptions) {
      cohortServingRows.push(...subscriptions.cohorts);
      for (const modelOutcome of serving.models) {
        modelOutcome.revenue =
          subscriptions.revenueByModel.get(modelOutcome.modelId) ?? 0;
      }
    }
    for (const modelOutcome of serving.models) {
      const model = shell.models.find(
        (candidate) => candidate.id === modelOutcome.modelId,
      );
      if (!model) {
        continue;
      }
      _mutateCash(
        shell,
        `serving:${model.id}`,
        subscriptions
          ? `Subscription revenue from ${model.name}`
          : `Revenue from ${model.name}`,
        modelOutcome.revenue,
      );
      model.lifetime.revenue += modelOutcome.revenue;
      model.lifetime.cost += modelOutcome.cost;
    }
    modelPerceptionUpdates.push(
      ..._updateEarnedModelPerceptions(
        shell.models,
        settledOperatingRival.id,
        day,
        serving.models,
        rules,
        subscriptions?.activeUsersByModel,
      ),
    );
    _updateTrust(shell, serving.degradation, deprecationToday);
    _updateSentimentForServing(shell, serving.degradation);
    _updateMomentum(shell, serving.degradation, momentumKick);
    _decayHype(shell);
    const actionFundingEvidence = _mergeActorFundingDayResults(
      actionResearchTalentFinance,
      undefined,
    );
    const opex =
      _bookOpex(shell) + (incumbentOperating?.operatingCost ?? 0);
    const rent = _bookRent(shell);
    const dataLicenses = _bookDataLicenses(shell);
    const costToday =
      opex + rent + settledResearchSpend + settledTalentSpend + dataLicenses;
    const revenueToday =
      serving.models.reduce((sum, model) => sum + model.revenue, 0) +
      (incumbentOperating?.operatingRevenue ?? 0);

    let rival = _syncRivalResources(settledOperatingRival, shell, {
      ...decision,
      // A sustained run of clean days is the evidence a lab needs before it
      // walks an emergency price repair back toward its doctrine.
      healthyServiceDays:
        serving.degradation < SERVICE_OUTAGE_THRESHOLD
          ? (decision.healthyServiceDays ?? 0) + 1
          : 0,
    });
    rival.solvency = solvency;
    rival.finance = {
      ...rival.finance,
      current: accrueQuarterFinance(rival.finance.current, {
        revenue: revenueToday,
        opex,
        research: settledResearchSpend,
        ...(rules.talent.mode === 'aggregate'
          ? { talent: settledTalentSpend }
          : {}),
        rent,
        dataLicenses,
      }),
    };
    rival.lastDayStats = {
      day,
      actorId: rival.id,
      actorKind: 'rival',
      labName: rival.name,
      strategyId: rival.strategy,
      cash: rival.company.cash,
      demandTokens: serving.demandTokens,
      servedTokens: serving.servedTokens,
      segmentDemand: { ...serving.segmentDemand },
      segmentServed: { ...serving.segmentServed },
      revenueToday,
      costToday,
      netToday: revenueToday - costToday,
      models: serving.models.map((model) => ({
        modelId: model.modelId,
        revenue: model.revenue,
        cost: model.cost,
      })),
      degradation: serving.degradation,
      ownedGpus: rival.company.gpus,
      rentedGpus: rival.company.rentedGpus,
      reservedGpus: reservations.totalEffectiveReserved,
      freeGpus: servingGpus,
      gpusServing: serving.models.reduce(
        (sum, model) => sum + model.gpusUsed,
        0,
      ),
      gpusRequested: serving.gpusRequested,
      trust: rival.company.trust,
      trustDelta: rival.company.trust - trustBefore,
      sentiment: rival.company.sentiment,
      momentum: rival.company.momentum,
    };
    if (rules.research.mode === 'funded-programs') {
      researchTalentFinance.push({
        day,
        actorId: rival.id,
        actorKind: 'rival',
        ...(settledResearch ? { research: settledResearch } : {}),
        ...(researchBefore ? { researchBefore } : {}),
        ...(actionFundingEvidence && actionFundingEvidence.events.length > 0
          ? { funding: actionFundingEvidence }
          : {}),
        ...(shell.company.incumbentFinance
          ? {
              incumbentFinance: {
                state: structuredClone(shell.company.incumbentFinance),
                events: structuredClone(incumbentFinanceEvents),
              },
            }
          : {}),
        ...(_shouldSnapshotCapital(
          day,
          rival.company.capital,
          actionFundingEvidence,
        )
          ? { capital: structuredClone(rival.company.capital!) }
          : {}),
      });
    }
    for (const entry of todayActions) {
      const action = entry.action;
      if (entry.outcome !== 'accepted' || action.type !== 'deploy') {
        continue;
      }
      const model = rival.models.find(
        (candidate) => candidate.id === action.modelId,
      );
      if (!model) {
        continue;
      }
      const message = `${rival.name} deployed ${model.name} — capability ${model.stats.capability.toFixed(0)}`;
      state.accrual.headlines.push(message);
      events.push({
        kind: 'rivalRelease',
        message,
        modelId: model.id,
        actorId: rival.id,
      });
    }

    return {
      ...rival,
      hype: rival.company.hype,
      momentum: rival.company.momentum,
    };
  });
  return researchTalentFinance;
}

/**
 * Close the parts of the startup-funding lifecycle that depend only on public,
 * settled actor evidence. The pure lifecycle owns legal and cap-table changes;
 * this adapter owns the one central cash attribution entry.
 */
type StartupFundingActorContext = Omit<
  StartupFinanceActorFacts,
  'company' | 'models' | 'research'
>;

/** Settle every rival from the same closed cohort book as the player. Rival
 * operations are already complete; this pass owns only funding transitions,
 * cash attribution, and the corresponding detached adapter evidence. */
function _settleRivalFunding(
  state: GameState,
  day: number,
  rules: Ruleset,
  publicationSnapshots: ReadonlyMap<string, FinanceSnapshot>,
  drafts: readonly ActorResearchTalentFinanceDayDraft[],
): ActorResearchTalentFinanceDayDraft[] {
  if (rules.finance.mode !== 'startup-rounds') return [...drafts];

  const draftByActor = new Map(drafts.map((draft) => [draft.actorId, draft]));
  const settledByActor = new Map<string, ActorResearchTalentFinanceDayDraft>();
  state.rivals = state.rivals.map((rival) => {
    const draft = draftByActor.get(rival.id);
    if (!draft) return rival;

    if (
      !rival.company.capital ||
      !needsActorFundingDaySettlement({
        capital: rival.company.capital,
        day,
        publicationScheduled: publicationSnapshots.has(rival.id),
      })
    ) {
      settledByActor.set(rival.id, draft);
      return rival;
    }

    const shell = _rivalShell(state, rival);
    const daily = _settleDailyFunding(
      shell,
      day,
      rules,
      {
        actorId: rival.id,
        ...(rival.finance.lastClosed
          ? { finance: rival.finance.lastClosed }
          : {}),
        userMarket: state.userMarket,
        marketFrontierCapability: _maxBenchmarkCapability(state),
      },
      publicationSnapshots.get(rival.id),
    );
    const funding = _combineActorFundingDayResults([
      ...(draft.funding ? [draft.funding] : []),
      ...(daily ? [daily] : []),
    ]);
    const settledRival = _syncRivalResources(rival, shell, rival.decision);
    const rivalWithSettledCash =
      settledRival.lastDayStats?.day === day
        ? {
            ...settledRival,
            lastDayStats: {
              ...settledRival.lastDayStats,
              cash: settledRival.company.cash,
            },
          }
        : settledRival;
    settledByActor.set(rival.id, {
      ...draft,
      ...(funding && funding.events.length > 0 ? { funding } : {}),
      ...(_shouldSnapshotCapital(day, rivalWithSettledCash.company.capital, funding)
        ? { capital: structuredClone(rivalWithSettledCash.company.capital!) }
        : {}),
    });
    return rivalWithSettledCash;
  });

  return drafts.map((draft) => settledByActor.get(draft.actorId) ?? draft);
}

/**
 * Freeze offer-pricing facts at one complete public boundary: the state that
 * entered this tick. Daily serving, research, and cost work can then proceed
 * without creating a hybrid snapshot whose fields come from different days.
 */
function _fundingPublicationSnapshots(
  state: Readonly<GameState>,
  day: number,
  rules: Ruleset,
): ReadonlyMap<string, FinanceSnapshot> {
  const snapshots = new Map<string, FinanceSnapshot>();
  if (rules.finance.mode !== 'startup-rounds') return snapshots;

  const actors = [
    { actorId: 'player', capital: state.company.capital },
    ...state.rivals.map((rival) => ({
      actorId: rival.id,
      capital: rival.company.capital,
    })),
  ];
  for (const actor of actors) {
    const activeRound = actor.capital?.activeRoundId
      ? actor.capital.rounds.find(
          (round) => round.id === actor.capital?.activeRoundId,
        )
      : undefined;
    if (
      activeRound?.status !== 'preparing' ||
      day <
        activeRound.openedDay +
          rules.finance.startupRounds.preparationDays ||
      day > activeRound.closesDay
    ) {
      continue;
    }
    snapshots.set(
      actor.actorId,
      buildStartupFinanceSnapshot(state, actor.actorId),
    );
  }
  return snapshots;
}

function _settleDailyFunding(
  state: GameState,
  day: number,
  rules: Ruleset,
  actor: StartupFundingActorContext,
  publicationSnapshot?: FinanceSnapshot,
): ActorFundingDayResult | undefined {
  if (rules.finance.mode !== 'startup-rounds' || !state.company.capital) {
    return;
  }

  const activeRound = state.company.capital.activeRoundId
    ? state.company.capital.rounds.find(
        (round) => round.id === state.company.capital?.activeRoundId,
      )
    : undefined;
  const shouldPublish =
    activeRound?.status === 'preparing' &&
    day >=
      activeRound.openedDay + rules.finance.startupRounds.preparationDays &&
    day <= activeRound.closesDay;
  const needsObligationSettlement = needsActorFundingDaySettlement({
    capital: state.company.capital,
    day,
  });
  if (!needsObligationSettlement && !shouldPublish) return;
  const dailySnapshot = buildStartupFinanceSnapshotFromActor({
    ...actor,
    company: state.company,
    models: state.models,
    research: state.research,
  });
  const evidence = {
    day,
    metrics: {
      'released-model': _servableModels(state).length,
      mau: dailySnapshot.mau,
    },
  } as const;
  const results: ActorFundingDayResult[] = [];

  // Close older accepted obligations first. A same-day milestone can issue
  // shares, so the next offer book must use the resulting fully diluted table.
  if (needsObligationSettlement) {
    const settledObligations = _bookFundingCash(
      state,
      settleActorFundingDay({
        capital: state.company.capital,
        evidence,
        rules: rules.finance.startupRounds.lifecycle,
      }),
    );
    results.push(settledObligations);
    state.company.capital = structuredClone(settledObligations.capital);
    state.company.ownershipFraction =
      ownershipBreakdown(settledObligations.capital.capTable).positions.find(
        ({ holderId }) => holderId === 'founder',
      )?.ownershipFraction ?? 0;
  }

  if (shouldPublish) {
    if (!publicationSnapshot) {
      throw new Error(
        `Funding publication for ${actor.actorId} has no tick-start snapshot.`,
      );
    }
    const currentRound = state.company.capital.activeRoundId
      ? state.company.capital.rounds.find(
          (round) => round.id === state.company.capital?.activeRoundId,
        )
      : undefined;
    if (!currentRound || currentRound.status !== 'preparing') {
      throw new Error(
        `Funding publication for ${actor.actorId} lost its preparing round.`,
      );
    }
    const valuation = createStartupValuationModel(
      rules.finance.startupRounds.valuation,
    ).value(publicationSnapshot);
    let drawIndex = 0;
    const roundSequence = state.company.capital.nextRoundSequence - 1;
    const offers = createFundingPolicy(
      rules.finance.startupRounds.policy,
    ).createOffers({
      snapshot: publicationSnapshot,
      valuation,
      capital: state.company.capital,
      round: currentRound,
      rng: () => fundingPolicyDraw(state.seed, day, roundSequence, drawIndex++),
    });
    const published = _bookFundingCash(
      state,
      settleActorFundingDay({
        capital: state.company.capital,
        evidence,
        rules: rules.finance.startupRounds.lifecycle,
        publication: { offers, snapshot: publicationSnapshot, valuation },
      }),
    );
    results.push(published);
    state.company.capital = structuredClone(published.capital);
    state.company.ownershipFraction =
      ownershipBreakdown(published.capital.capTable).positions.find(
        ({ holderId }) => holderId === 'founder',
      )?.ownershipFraction ?? 0;
  }

  return _combineActorFundingDayResults(results);
}

/** Book each proceeds-bearing lifecycle event through the central accrual
 * helper and return the exact before/contribution/after evidence. Event order
 * and contribution order are one contract of the pure funding adapter. */
function _bookFundingCash(
  state: GameState,
  result: Readonly<ActorFundingDayResult>,
): ActorFundingDayResult {
  let contributionIndex = 0;
  const events = result.events.map((event) => {
    if (event.cashProceeds === 0) return structuredClone(event);
    const contribution = result.cashContributions[contributionIndex++];
    if (!contribution || contribution.amount !== event.cashProceeds) {
      throw new Error(
        `Funding event ${event.kind}:${event.trancheId ?? event.roundId} has no matching cash contribution.`,
      );
    }
    const before = state.company.cash;
    _mutateCash(
      state,
      contribution.source,
      contribution.label,
      contribution.amount,
    );
    return {
      ...structuredClone(event),
      cashTrace: {
        before,
        contributions: [structuredClone(contribution)],
        after: state.company.cash,
      },
    };
  });
  if (contributionIndex !== result.cashContributions.length) {
    throw new Error(
      'Funding cash contribution has no matching lifecycle event.',
    );
  }
  return structuredClone({ ...result, events });
}

/** Preserve instant canonical-action transitions when the rest of the same
 * tick also settles the daily funding lifecycle. Cash was already booked by
 * each transition; this helper only combines detached evidence in causal
 * order, with the daily result owning the final capital state. */
function _mergeActorFundingDayResults(
  actionEvidence: readonly ActorResearchTalentFinanceDay[],
  daily: ActorFundingDayResult | undefined,
): ActorFundingDayResult | undefined {
  const actionResults = actionEvidence.flatMap(({ funding }) =>
    funding ? [funding] : [],
  );
  return _combineActorFundingDayResults([
    ...actionResults,
    ...(daily ? [daily] : []),
  ]);
}

function _combineActorFundingDayResults(
  results: readonly ActorFundingDayResult[],
): ActorFundingDayResult | undefined {
  if (results.length === 0) return undefined;

  const final = results.at(-1)!;
  return structuredClone({
    capital: final.capital,
    cashContributions: results.flatMap(({ cashContributions }) =>
      structuredClone(cashContributions),
    ),
    fundedTrancheIds: [
      ...new Set(results.flatMap(({ fundedTrancheIds }) => fundedTrancheIds)),
    ].sort(),
    cancelledTrancheIds: [
      ...new Set(
        results.flatMap(({ cancelledTrancheIds }) => cancelledTrancheIds),
      ),
    ].sort(),
    events: results.flatMap(({ events }) => structuredClone(events)),
  });
}

function _shouldSnapshotCapital(
  day: number,
  capital: Readonly<NonNullable<GameState['company']['capital']>> | undefined,
  funding: ActorFundingDayResult | undefined,
): boolean {
  if (!capital) return false;
  return (
    day === 1 ||
    (funding?.events.length ?? 0) > 0 ||
    capital.rounds.some((round) => round.openedDay === day)
  );
}

/** Add the final compatibility company facts, then detach the full adapter
 * record from the returned simulation state. Quarter-close valuation changes
 * are complete before this helper runs. */
function _finalizeResearchTalentFinanceEvidence(
  state: Readonly<GameState>,
  drafts: readonly ActorResearchTalentFinanceDayDraft[],
): ActorResearchTalentFinanceDay[] {
  return drafts.map((draft) => {
    const company =
      draft.actorKind === 'player'
        ? state.company
        : state.rivals.find((rival) => rival.id === draft.actorId)?.company;
    if (!company) {
      throw new Error(
        `Cannot finalize research, talent, and finance evidence for unknown actor ${draft.actorId}.`,
      );
    }
    return structuredClone({
      ...draft,
      cash: company.cash,
      valuation: company.valuation,
      ownershipFraction: company.ownershipFraction,
    });
  });
}

/** Close only the rival's finance books. Market, benchmark, events, and player
 * quarter lifecycle remain owned by `_closeQuarter`. */
function _closeRivalQuarterFinance(
  rival: Rival,
  quarter: number,
  closedDay: number,
  financeMode: Ruleset['finance']['mode'],
  userQuality?: UserQualityValuationInput,
): Rival {
  const ledger =
    rival.finance.current.quarter === quarter
      ? rival.finance.current
      : emptyQuarterFinanceLedger(quarter, false);
  if (!ledger.complete) {
    return {
      ...rival,
      finance: {
        current: emptyQuarterFinanceLedger(quarter + 1),
        lastClosed: rival.finance.lastClosed,
      },
    };
  }
  const settlement = settleQuarterFinance({
    quarterRevenue: ledger.revenue,
    recurringCosts: {
      opex: ledger.opex,
      research: ledger.research,
      talent: ledger.talent ?? 0,
      rent: ledger.rent,
      dataLicenses: ledger.dataLicenses,
    },
    hype: rival.company.hype,
    cash: rival.company.cash,
    lastRoundValuation: rival.lastRoundValuation,
    patience: { distressedRaises: rival.solvency.distressedRaises },
    userQuality,
  });
  const legacyOffer =
    financeMode === 'legacy-offer' ? settlement.offer : undefined;
  const book = {
    quarter: ledger.quarter,
    revenue: ledger.revenue,
    opex: ledger.opex,
    research: ledger.research,
    ...(ledger.talent !== undefined ? { talent: ledger.talent } : {}),
    rent: ledger.rent,
    dataLicenses: ledger.dataLicenses,
  };
  const summary: QuarterFinanceSummary = {
    ...book,
    closedDay,
    recurringCostsTotal: settlement.recurringCostsTotal,
    realizedNet: settlement.realizedNet,
    netBurn: settlement.netBurn,
    runwayQuarters: settlement.runwayQuarters,
    valuation: settlement.valuation,
    cash: rival.company.cash,
    ownershipFraction: rival.company.ownershipFraction,
    lastRoundValuation: rival.lastRoundValuation,
    offer: legacyOffer ? { ...legacyOffer } : undefined,
  };

  return {
    ...rival,
    company: {
      ...rival.company,
      valuation: settlement.valuation,
    },
    pendingOffer: legacyOffer ? { ...legacyOffer } : undefined,
    finance: {
      current: emptyQuarterFinanceLedger(quarter + 1),
      lastClosed: summary,
    },
  };
}

/**
 * Record today's market outcome only after every rival has decided and acted.
 * A Dn policy therefore sees memory through Dn-1, while the returned state is
 * ready to expose Dn as causal evidence on the next tick.
 */
function _recordRivalMarketEvidence(
  state: GameState,
  dayStats: DayStats,
): void {
  const ranked = [...dayStats.shares].sort(
    (left, right) =>
      right.share - left.share || left.actorId.localeCompare(right.actorId),
  );
  const rankByActor = new Map(
    ranked.map((entry, index) => [entry.actorId, index + 1] as const),
  );
  const leader = ranked[0];

  state.rivals = state.rivals.map((rival) => {
    const share = dayStats.shares.find((entry) => entry.actorId === rival.id);
    if (!share) {
      return rival;
    }

    return {
      ...rival,
      decision: {
        ...rival.decision,
        marketMemory: compactRivalMarketMemory(
          recordRivalMarketEvidence(rival.decision.marketMemory, {
            day: dayStats.day,
            quarter: Math.floor((dayStats.day - 1) / DAYS_PER_QUARTER) + 1,
            marketShare: share.share,
            rank: rankByActor.get(rival.id),
            segmentShares: { ...share.segmentShares },
            playerShare: dayStats.marketShare,
            leaderActorId: leader?.actorId,
            leaderShare: leader?.share,
          }),
        ),
      },
    };
  });
}

function _rivalShell(state: GameState, rival: Rival): GameState {
  return {
    rulesetId: state.rulesetId,
    difficultyId: state.difficultyId,
    quarter: state.quarter,
    dayOfQuarter: state.dayOfQuarter,
    seed: state.seed,
    company: _cloneCompany(rival.company),
    models: rival.models.map((model) => ({
      ...model,
      stats: { ...model.stats },
      demandMix: { ...model.demandMix },
      demandRamp: model.demandRamp ? { ...model.demandRamp } : undefined,
      segmentBias: model.segmentBias ? { ...model.segmentBias } : undefined,
      identity: model.identity ? structuredClone(model.identity) : undefined,
      demandExplanation: model.demandExplanation
        ? structuredClone(model.demandExplanation)
        : undefined,
      trainingRealization: model.trainingRealization
        ? structuredClone(model.trainingRealization)
        : undefined,
      lifetime: { ...model.lifetime },
    })),
    trainingRuns: rival.trainingRuns.map((run) => _cloneTrainingRun(run)),
    nextTrainingRunSequence: rival.nextTrainingRunSequence ?? 1,
    research: _cloneResearchState(rival.research),
    rivals: [],
    market: { ...state.market },
    // Shared by reference on purpose: this is THE compute market, and a rival
    // acting through `_applyActions` has to stand in the same producer queue
    // and draw down the same hyperscaler pools the player does.
    gpuMarket: state.gpuMarket,
    hyperscalers: state.hyperscalers,
    pendingGpuDeliveries: rival.pendingGpuDeliveries.map((delivery) => ({
      ...delivery,
    })),
    dataSources: [...rival.dataSources],
    // Rival shells only read the caller-owned immutable cohort snapshot, and
    // final user settlement replaces it with a detached result. Sharing this
    // snapshot avoids four full ledger clones per simulated day.
    userMarket: state.userMarket,
    // The outer day clone already owns a caller-detached actor record.
    // Canonical rival actions can reach only this one record, so the shell can
    // transfer that ownership by reference without another clone or copyback.
    dataEconomy: {
      actors: state.dataEconomy.actors.filter(
        (actor) => actor.actorId === rival.id,
      ),
    },
    pendingOffer: rival.pendingOffer ? { ...rival.pendingOffer } : undefined,
    lastRoundValuation: rival.lastRoundValuation,
    eventsEnabled: false,
    accrual: {
      startValues: {},
      contributions: {},
      headlines: [],
      warnings: [],
    },
  };
}

/** Keep actor registry order independent from rival iteration order. */
function _sortDataEconomyActors(state: GameState): void {
  state.dataEconomy.actors.sort((left, right) =>
    left.actorId.localeCompare(right.actorId),
  );
}

function _syncRivalResources(
  rival: Rival,
  shell: GameState,
  decision: Rival['decision'],
): Rival {
  return {
    ...rival,
    company: shell.company,
    models: shell.models,
    trainingRuns: shell.trainingRuns,
    nextTrainingRunSequence: shell.nextTrainingRunSequence,
    research: shell.research,
    pendingGpuDeliveries: shell.pendingGpuDeliveries,
    dataSources: shell.dataSources,
    pendingOffer: shell.pendingOffer,
    lastRoundValuation: shell.lastRoundValuation,
    decision,
  };
}

function _projectRivalActions(
  rival: Rival,
  actorActions: readonly ActorActionOutcome[],
  quarter: number,
): Rival {
  let projected = rival;

  for (const entry of actorActions) {
    if (entry.outcome !== 'accepted') {
      continue;
    }
    const action = entry.action;
    if (action.type === 'deploy') {
      const model = projected.models.find(
        (candidate) => candidate.id === action.modelId,
      );
      if (!model) {
        continue;
      }
      projected = {
        ...projected,
        modelName: model.name,
        modelVersion: projected.modelVersion + 1,
        capability: model.stats.capability,
        price: model.price,
        lastReleaseQuarter: quarter,
        momentum: projected.company.momentum,
      };
    } else if (action.type === 'setPrice') {
      const model = projected.models.find(
        (candidate) => candidate.id === action.modelId,
      );
      if (model?.name === projected.modelName) {
        projected = { ...projected, price: model.price };
      }
    }
  }

  return projected;
}

/**
 * `computeNoise` is the seeded, bounded multiplier on how much a completed run
 * *effectively* got out of its cluster. Rivals pass one; the player always
 * passes 1, so the player's own training stays a promise the UI can keep.
 *
 * It multiplies compute, not capability, because the scaling law is
 * logarithmic: +/-5% of effective compute is +/-0.4 capability points, which
 * is a real edge over a run without being a coin flip on a close benchmark
 * race. The same +/-5% applied to capability directly would be +/-3 points at
 * the frontier — a quarter and a half of growth, decided by a dice roll.
 */
function _advanceTraining(
  state: GameState,
  reservations: ReservationPlan,
  events: GameEvent[],
  modelLab: {
    readonly day: number;
    readonly actorKind: ModelLabActorKind;
    readonly events: ModelLabDomainEvent[];
  },
  computeNoise = 1,
  rules: Ruleset = BASE_RULESET,
): number {
  const remaining: TrainingRun[] = [];
  let momentumKick = 0;
  let completedRichRun = false;

  for (const run of state.trainingRuns) {
    const investedToday = reservations.effectiveByRunId.get(run.id) ?? 0;
    // The final day invests only what the run still needs — no overshoot.
    const absorbed = run.autoReserve
      ? investedToday
      : Math.min(run.reservedGpus, investedToday);
    const advanced: TrainingRun = {
      ...run,
      lastInvestedGpus: absorbed,
      investedGpuDays: Math.min(
        run.targetGpuDays,
        run.investedGpuDays + absorbed,
      ),
    };
    if (
      advanced.targetGpuDays - advanced.investedGpuDays <=
      TRAINING_ALLOCATION_EPSILON
    ) {
      advanced.investedGpuDays = advanced.targetGpuDays;
    }
    if (advanced.plan && advanced.checkpointRecord) {
      const previousCheckpointCount =
        advanced.checkpointRecord.checkpoints.length;
      advanced.checkpointRecord = recordModelLabProgress(
        advanced.checkpointRecord,
        advanced.investedGpuDays,
        rules.modelLab,
      );
      if (advanced.projection) {
        for (const checkpoint of advanced.checkpointRecord.checkpoints.slice(
          previousCheckpointCount,
        )) {
          modelLab.events.push({
            kind: 'checkpoint-recorded',
            day: modelLab.day,
            actorId: advanced.checkpointRecord.key.actorId,
            actorKind: modelLab.actorKind,
            trainingRunId: advanced.id,
            runSequence: advanced.checkpointRecord.key.runSequence,
            checkpoint: structuredClone(checkpoint),
            projection: structuredClone(advanced.projection),
          });
        }
      }
    }

    if (advanced.investedGpuDays < advanced.targetGpuDays) {
      remaining.push(advanced);
      continue;
    }

    const model = _findModel(state, advanced.modelId);
    if (!model) {
      continue;
    }

    _releaseRunRentals(state, advanced, model.name);

    if (advanced.kind === 'pretrain') {
      if (
        advanced.plan &&
        advanced.datasetEvidence &&
        advanced.checkpointRecord
      ) {
        const completion = completeModelLabRun({
          record: advanced.checkpointRecord,
          seed: state.seed,
          plan: advanced.plan,
          datasetEvidence: advanced.datasetEvidence,
          rulesetId: state.rulesetId,
          rules: rules.modelLab,
        });
        model.identity = completion.identity;
        model.demandExplanation = explainRichModelDemand(
          completion.identity,
          rules.modelLab,
        );
        model.trainingRealization = completion.realization;
        model.status = 'ready';
        model.stats.knowledge = completion.identity.benchmarks.knowledge;
        model.stats.alignment = completion.identity.benchmarks.alignment;
        model.stats.capability = completion.identity.compatibilityCapability;
        model.baseCapability = completion.identity.compatibilityCapability;
        model.investedPretrainCompute = advanced.investedGpuDays;
        modelLab.events.push({
          kind: 'training-completed',
          day: modelLab.day,
          actorId: completion.realization.key.actorId,
          actorKind: modelLab.actorKind,
          trainingRunId: advanced.id,
          runSequence: completion.realization.key.runSequence,
          modelId: model.id,
          realization: structuredClone(completion.realization),
          identity: structuredClone(completion.identity),
        });
        completedRichRun = true;
      } else {
        const capability = capabilityFromCompute(
          advanced.investedGpuDays * computeNoise,
          model.algoEfficiency,
          model.dataQuality,
          model.paramsB,
          rules.training,
        );
        const split = pretrainBenchSplit(capability);
        model.status = 'ready';
        model.baseCapability = capability;
        model.stats.capability = capability;
        model.stats.knowledge = split.knowledge;
        model.stats.alignment = split.alignment;
        model.investedPretrainCompute = advanced.investedGpuDays;
      }
      _mutateHype(
        state,
        'modelComplete',
        `Model completion hype for ${model.name}`,
        HYPE_ON_MODEL_COMPLETE,
      );
      state.accrual.headlines.push(`${model.name} completed training`);
      events.push({
        kind: 'modelReady',
        message: `${model.name} finished training - ready to deploy`,
        modelId: model.id,
      });
      momentumKick += MOMENTUM_ON_RELEASE;
      _chainPosttrain(state, remaining, advanced, model);
    } else if (advanced.kind === 'posttrain') {
      const previousCapability = model.stats.capability;
      const previousAlignment = model.stats.alignment;
      model.stats.capability = posttrainCapability(
        model.baseCapability,
        state.research.multipliers.postTrainHeadroom,
        model.investedPosttrainCompute +
          advanced.investedGpuDays * computeNoise,
      );
      const gains = posttrainBenchGains(
        model.stats.capability - previousCapability,
      );
      const alignmentControl = advanced.researchEffectTraces?.find(
        (trace) => trace.effectId === 'alignment.control-confidence',
      );
      model.stats.knowledge += gains.knowledge;
      model.stats.alignment +=
        gains.alignment * (alignmentControl?.after ?? 1);
      model.stats.capability =
        (model.stats.knowledge + model.stats.alignment) / 2;
      model.investedPosttrainCompute += advanced.investedGpuDays;
      if (model.identity) {
        model.identity = resnapshotPosttrainedIdentity(model.identity, {
          knowledge: model.stats.knowledge,
          alignment: model.stats.alignment,
        });
        model.demandExplanation = explainRichModelDemand(
          model.identity,
          rules.modelLab,
        );
        modelLab.events.push({
          kind: 'posttraining-completed',
          day: modelLab.day,
          actorId: model.identity.provenance.actorId,
          actorKind: modelLab.actorKind,
          trainingRunId: advanced.id,
          runSequence: model.identity.provenance.runSequence,
          modelId: model.id,
          identity: structuredClone(model.identity),
        });
      }
      state.accrual.headlines.push(`${model.name} completed post-training`);
      // Its own kind, not `modelReady`: a post-train on a model that is already
      // serving has nothing to deploy, and stopping the clock to say so is an
      // interruption that asks the player for a decision they cannot make.
      events.push({
        kind: 'posttrainComplete',
        message: `${model.name} post-training complete — alignment ${previousAlignment.toFixed(
          0,
        )} → ${model.stats.alignment.toFixed(0)}, capability ${previousCapability.toFixed(
          0,
        )} → ${model.stats.capability.toFixed(0)}`,
        modelId: model.id,
      });
    } else {
      // Distillation has no compute law of its own, so the same compute draw
      // is converted to the capability points it would have been worth:
      // SCALING_K points per 10x of effective compute.
      const noiseShift = SCALING_K * Math.log10(computeNoise);
      const capability =
        (advanced.distillCapability ?? model.stats.capability) + noiseShift;
      const split = pretrainBenchSplit(capability);
      model.status = 'ready';
      model.baseCapability = capability;
      model.stats.capability = capability;
      // The bench split rides the same draw as the aggregate, so
      // capability === (knowledge + alignment) / 2 stays true.
      model.stats.knowledge =
        advanced.distillKnowledge !== undefined
          ? advanced.distillKnowledge + noiseShift
          : split.knowledge;
      model.stats.alignment =
        advanced.distillAlignment !== undefined
          ? advanced.distillAlignment + noiseShift
          : split.alignment;
      model.stats.efficiency = DISTILL_EFFICIENCY;
      model.investedPretrainCompute = advanced.investedGpuDays;
      state.accrual.headlines.push(`${model.name} completed distillation`);
      events.push({
        kind: 'modelReady',
        message: `${model.name} finished training - ready to deploy`,
        modelId: model.id,
      });
      momentumKick += MOMENTUM_ON_RELEASE;
    }
  }

  if (completedRichRun) {
    _redistributeRemainingModelLabAllocations(remaining);
  }
  state.trainingRuns = remaining;
  return momentumKick;
}

function _redistributeRemainingModelLabAllocations(runs: TrainingRun[]): void {
  const richRuns = runs.filter((run) => run.plan && run.allocation);
  if (richRuns.length === 0) return;
  const total = richRuns.reduce(
    (sum, run) => sum + (run.allocation?.sharePercent ?? 0),
    0,
  );
  const equal = total <= 1e-12 ? 100 / richRuns.length : undefined;
  let assigned = 0;
  for (const [index, run] of richRuns.entries()) {
    const sharePercent =
      index === richRuns.length - 1
        ? Math.max(0, 100 - assigned)
        : (equal ?? ((run.allocation?.sharePercent ?? 0) / total) * 100);
    assigned += sharePercent;
    run.allocation = { runId: run.id, sharePercent };
  }
}

/** Pre-allocated post-training: a completing pretrain with a chained budget
 * immediately rolls its reservation into a posttrain run on the new model. */
function _chainPosttrain(
  state: GameState,
  remaining: TrainingRun[],
  completedPretrain: TrainingRun,
  model: ModelEntity,
): void {
  const budget = completedPretrain.chainedPosttrainGpuDays ?? 0;
  if (budget <= 0) {
    return;
  }

  const alignmentControl = _fundedResearchEffects(
    state,
    _rulesForState(state),
  )?.read('alignment.control-confidence', 1);
  remaining.push({
    id: _nextRunId(state, remaining),
    kind: 'posttrain',
    modelId: model.id,
    // The chain inherits the pretrain's reservation — that is the point of
    // pre-allocating — but `_releaseRunRentals` has already run, so a pretrain
    // that rented its own cluster leaves a number the fleet can no longer
    // honour. `startPosttrain` clamps an explicit reservation to the fleet;
    // chaining is the same claim and gets the same clamp.
    reservedGpus: Math.min(
      Math.max(0, completedPretrain.reservedGpus),
      _fleetGpus(state),
    ),
    autoReserve: completedPretrain.autoReserve,
    targetGpuDays: budget,
    investedGpuDays: 0,
    ...(alignmentControl?.contributions.length
      ? { researchEffectTraces: [alignmentControl] }
      : {}),
  });
  state.accrual.headlines.push(`${model.name} moved to post-training`);
}

const RESEARCH_TRACE_BOOKER: TraceBooker = {
  // DailyResearchSystem writes the canonical accrual entry into state. This
  // composition adapter therefore needs no second trace sink.
  book() {},
};

const DAILY_RESEARCH_KERNEL = new EngineKernel([dailyResearchSystem]);

function _researchContext(
  state: Readonly<GameState>,
  rules: Ruleset,
): EngineContext {
  return {
    rules,
    rng: createRng(state.seed),
    trace: RESEARCH_TRACE_BOOKER,
  };
}

function _runDailyResearch(
  state: Readonly<GameState>,
  events: GameEvent[],
  rules: Ruleset,
): { state: GameState; spend: number } {
  const result = DAILY_RESEARCH_KERNEL.advance(
    state,
    _researchContext(state, rules),
  );
  events.push(...result.events);
  const spend = result.contributions.length
    ? -result.contributions.reduce(
        (total, contribution) => total + contribution.amount,
        0,
      )
    : 0;
  return { state: result.state, spend };
}

function _projectResearchMultiplier(
  state: GameState,
  key: 'algoEfficiency' | 'inferenceThroughput' | 'dataQuality',
  effectId:
    | 'training.algorithmic-efficiency'
    | 'inference.throughput'
    | 'data.corpus-quality',
  beforePortfolio: Readonly<ResearchPortfolioState>,
  afterPortfolio: Readonly<ResearchPortfolioState>,
): void {
  const priorFactor = new ProgramResearchEffectReader(beforePortfolio).read(
    effectId,
    1,
  ).after;
  const nextFactor = new ProgramResearchEffectReader(afterPortfolio).read(
    effectId,
    1,
  ).after;
  const before = state.research.multipliers[key];
  const nonProgramBase = before / priorFactor;
  const after = nonProgramBase * nextFactor;
  state.research.multipliers[key] = after;
  _accrue(
    state,
    `research:${key}`,
    `research:${effectId}`,
    `${effectId} program projection`,
    after - before,
  );
}

/** Re-project complete typed facts over the non-program multiplier base.
 * Dividing out the prior fact set preserves acquired-data and other domain
 * contributions, while applying the complete next set makes replay idempotent. */
function _applyFundedResearchEffects(
  state: GameState,
  beforePortfolio: Readonly<ResearchPortfolioState>,
  afterPortfolio: Readonly<ResearchPortfolioState>,
): void {
  _projectResearchMultiplier(
    state,
    'algoEfficiency',
    'training.algorithmic-efficiency',
    beforePortfolio,
    afterPortfolio,
  );
  _projectResearchMultiplier(
    state,
    'inferenceThroughput',
    'inference.throughput',
    beforePortfolio,
    afterPortfolio,
  );
  _projectResearchMultiplier(
    state,
    'dataQuality',
    'data.corpus-quality',
    beforePortfolio,
    afterPortfolio,
  );
}

interface FundedResearchSettlement {
  readonly researchSpend: number;
  readonly talentSpend: number;
  readonly assignedResearchGpus: number;
  readonly evidence: ActorResearchTalentDayResult;
  readonly incumbentFinanceEvents: readonly ActorIncumbentFinanceEvent[];
}

interface IncumbentOperatingSettlement {
  readonly operatingRevenue: number;
  readonly operatingCost: number;
  readonly events: readonly ActorIncumbentFinanceEvent[];
}

function _settleDailyIncumbentFinance(
  state: GameState,
  actorId: string,
  day: number,
  rules: Ruleset,
): IncumbentOperatingSettlement | undefined {
  const incumbentFinance = state.company.incumbentFinance;
  if (!incumbentFinance) return undefined;
  const incumbentRules = rules.finance.publicIncumbent;
  if (
    rules.finance.mode !== 'startup-rounds' ||
    !incumbentRules ||
    state.company.capital
  ) {
    throw new Error(
      `${actorId} public-incumbent state conflicts with resolved finance rules.`,
    );
  }
  const settled = settleIncumbentFinanceDay({
    state: incumbentFinance,
    day,
    cashBefore: state.company.cash,
    rules: incumbentRules,
  });
  let operatingRevenue = 0;
  let operatingCost = 0;
  for (const contribution of settled.operatingCashTrace.contributions) {
    _mutateCash(
      state,
      contribution.source,
      contribution.label,
      contribution.amount,
    );
    if (contribution.amount >= 0) operatingRevenue += contribution.amount;
    else operatingCost += -contribution.amount;
  }
  if (state.company.cash !== settled.operatingCashTrace.after) {
    throw new Error(
      `${actorId} public-incumbent operating cash trace did not reconcile.`,
    );
  }
  state.company.incumbentFinance = structuredClone(settled.state);
  const events: ActorIncumbentFinanceEvent[] = [
    {
      kind: 'obligations-settled',
      actorId,
      day,
      amount: operatingCost,
      operatingCashTrace: settled.operatingCashTrace,
    },
  ];
  if (settled.capitalBudgetTrace && settled.approvedRequestId) {
    events.push({
      kind: 'budget-approved',
      actorId,
      day,
      requestId: settled.approvedRequestId,
      amount:
        settled.capitalBudgetTrace.after -
        settled.capitalBudgetTrace.before,
      capitalBudgetTrace: settled.capitalBudgetTrace,
    });
  }
  return { operatingRevenue, operatingCost, events };
}

function _runDailyFundedResearch(
  state: GameState,
  actorId: string,
  day: number,
  availableResearchGpus: number,
  rules: Ruleset,
  maximumResearchCash?: number,
): FundedResearchSettlement {
  const portfolio = state.research.portfolio;
  const talent = state.company.talent;
  if (!portfolio || !talent) {
    throw new Error(
      `${actorId} is missing funded-research or aggregate-talent state.`,
    );
  }
  const evidence = settleActorResearchTalentDay({
    actorId,
    day,
    availableCash: Math.max(0, state.company.cash),
    ...(maximumResearchCash !== undefined ? { maximumResearchCash } : {}),
    availableResearchGpus,
    portfolio,
    talent,
    definitions: V07_RESEARCH_PROGRAM_DEFINITIONS,
    rules: {
      research: rules.research.fundedPrograms.settlement,
      hiring: rules.talent.hiring,
    },
  });

  const incumbentFinanceEvents: ActorIncumbentFinanceEvent[] = [];
  state.company.talent = structuredClone(evidence.talent);
  if (evidence.salaryCashContribution !== 0) {
    _mutateCash(
      state,
      'talent:salary',
      'Aggregate talent salaries',
      evidence.salaryCashContribution,
    );
  }
  for (const contribution of evidence.researchDay.cashTrace.contributions) {
    if (state.company.incumbentFinance) {
      const incumbentRules = rules.finance.publicIncumbent;
      if (!incumbentRules) {
        throw new Error(
          `${actorId} has public-incumbent state without resolved incumbent rules.`,
        );
      }
      const programId = contribution.source.startsWith('research:')
        ? contribution.source.slice('research:'.length)
        : '';
      const amount = -contribution.amount;
      const authorization = commitIncumbentProgramSpend({
        state: state.company.incumbentFinance,
        day,
        programId,
        amount,
        availableOperatingCash: state.company.cash,
        rules: incumbentRules,
      });
      if (authorization.status !== 'accepted') {
        throw new Error(
          `${actorId} research settlement exceeded its public-incumbent authority: ${authorization.reason}.`,
        );
      }
      if (authorization.authorizedAmount !== amount) {
        throw new Error(
          `${actorId} public-incumbent authorization changed the settled research amount.`,
        );
      }
      // The pure finance service freezes its detached result. GameState keeps
      // mutable value records for save-fixture projection and the next actor
      // adapter, so cross that boundary here instead of relying on a later
      // startup-funding shell that public incumbents never need.
      state.company.incumbentFinance = structuredClone(authorization.state);
      incumbentFinanceEvents.push({
        kind: 'program-commitment-accepted',
        actorId,
        day,
        programId,
        amount,
        committedCapitalTrace: authorization.committedCapitalTrace,
      });
    }
    _mutateCash(
      state,
      contribution.source,
      contribution.label,
      contribution.amount,
    );
  }
  _applyFundedResearchEffects(state, portfolio, evidence.portfolio);
  state.research.portfolio = structuredClone(evidence.portfolio);

  return {
    researchSpend: -evidence.researchCashContribution,
    talentSpend: -evidence.salaryCashContribution,
    assignedResearchGpus: evidence.computeAllocation.assignedCompute,
    evidence,
    incumbentFinanceEvents,
  };
}

/** Today's contested market, sliced the way each actor's serving code wants. */
interface ContestedMarketDay {
  /** Player model id -> tokens the market asked that model for, by segment. */
  playerRequests: Map<string, Record<Segment, number>>;
  /** Rival id -> its whole slice of the pool. */
  rivalRequests: Map<string, RivalDemandRequest>;
}

interface ActorSubscriptionSettlement {
  readonly cohorts: readonly CohortServingRow[];
  readonly revenueByModel: ReadonlyMap<string, number>;
  readonly activeUsersByModel: ReadonlyMap<string, number>;
  readonly revenueToday: number;
}

/** Convert durable cohort state into the bounded investor-facing user asset.
 * Legacy rules omit this input and keep the exact revenue/hype valuation. */
function _userQualityValuation(
  state: Readonly<GameState>,
  actorId: string,
  rules: Ruleset,
): UserQualityValuationInput | undefined {
  const valuationRules = rules.finance.userQuality;
  if (!rules.users.enabled || !valuationRules) return undefined;
  const cohorts = state.userMarket.cohorts.filter(
    (cohort) => cohort.labId === actorId,
  );
  const retainedUsers = cohorts.reduce(
    (total, cohort) => total + Math.max(0, cohort.users),
    0,
  );
  const monthlyActiveUsers = cohorts.reduce(
    (total, cohort) => total + Math.max(0, cohort.active30d),
    0,
  );
  const addressableUsers = state.userMarket.segmentPopulations.reduce(
    (total, segment) => total + Math.max(0, segment.totalUsers),
    0,
  );
  const weighted = (field: 'loyalty' | 'satisfaction'): number =>
    retainedUsers > 0
      ? cohorts.reduce(
          (total, cohort) => total + Math.max(0, cohort.users) * cohort[field],
          0,
        ) / retainedUsers
      : 0;
  return {
    monthlyActiveUsers,
    retainedUsers,
    addressableUsers,
    averageLoyalty: weighted('loyalty'),
    averageSatisfaction: weighted('satisfaction'),
    ...valuationRules,
  };
}

function _userMarketActors(
  state: GameState,
  plan: RivalDayPlan,
): UserMarketActorSnapshot[] {
  const snapshot = (
    actorId: string,
    awareness: number,
    trust: number,
    models: readonly ModelEntity[],
  ): UserMarketActorSnapshot => ({
    actorId,
    awareness,
    trust,
    models: models
      .filter(
        (model) => model.status === 'serving' || model.status === 'openWeights',
      )
      .map((model) => ({
        modelId: model.id,
        releasedDay: model.releasedDay,
        pricePerMillionTokens: model.price,
        qualityBySegment: _modelProductQualityBySegment(model),
      })),
  });

  return [
    snapshot('player', state.company.hype, state.company.trust, state.models),
    ...plan.contexts
      .filter((context) => context.trading)
      .map((context) =>
        snapshot(
          context.operatingRival.id,
          context.shell.company.hype,
          context.shell.company.trust,
          context.shell.models,
        ),
      ),
  ];
}

function _prepareUserMarketDay(
  state: GameState,
  plan: RivalDayPlan,
  day: number,
  rules: Ruleset,
): PreparedUserEconomy {
  const prepared = prepareUserEconomy({
    seed: state.seed,
    day,
    market: state.userMarket,
    dataEconomy: state.dataEconomy,
    actors: _userMarketActors(state, plan),
    rules: rules.users,
    commercialLimits: {
      maximumSubscriptionPlans:
        rules.dataEconomy.limits.maximumSubscriptionPlans,
    },
  });
  // The current rules settle data immediately below and install a detached
  // settled registry. Keep this fallback only for a future rules combination
  // that enables users without enabling daily data settlement.
  if (!rules.dataEconomy.enabled) {
    state.dataEconomy = structuredClone(prepared.dataEconomy);
  }
  return prepared;
}

/** Cohort assignments are already the market choice. This adapter only shapes
 * their exact requested tokens for the existing serving-capacity machinery. */
function _userMarketRequests(
  prepared: PreparedUserEconomy,
): ContestedMarketDay {
  const playerRequests = new Map<string, Record<Segment, number>>();
  const rivalRequests = new Map<string, MutableRivalRequest>();
  for (const request of prepared.modelRequests) {
    const tokensBySegment = { ...request.tokensBySegment };
    if (request.actorId === 'player') {
      playerRequests.set(request.modelId, tokensBySegment);
      continue;
    }
    const bucket = rivalRequests.get(request.actorId) ?? _emptyRivalRequest();
    bucket.modelDemand.push({
      modelId: request.modelId,
      demandTokens: request.requestedTokens,
      demandBySegment: tokensBySegment,
    });
    addSegmentsInto(bucket.tokensBySegment, tokensBySegment);
    rivalRequests.set(request.actorId, bucket);
  }
  return { playerRequests, rivalRequests };
}

/** Keep the legacy model field truthful for shared UI, reports, and ending
 * consumers without making it an authority under the cohort ruleset. Cohort
 * requests are daily engine-token units; demandBase is the same book expressed
 * as a quarterly total. */
function _projectCohortDemandCompatibility(
  state: GameState,
  userEconomy: UserEconomyDay,
): void {
  const requestedByModel = new Map<
    string,
    { readonly actorId: string; totals: Record<Segment, number> }
  >();
  for (const row of userEconomy.cohorts) {
    const key = `${row.actorId}\u0000${row.modelId}`;
    const current = requestedByModel.get(key) ?? {
      actorId: row.actorId,
      totals: emptySegments(),
    };
    current.totals[row.segmentId] += Math.max(0, row.requestedTokens);
    requestedByModel.set(key, current);
  }

  const project = (
    actorId: string,
    models: ModelEntity[],
    tracePlayer: boolean,
  ) => {
    for (const model of models) {
      const serving =
        model.status === 'serving' || model.status === 'openWeights';
      const totals = serving
        ? (requestedByModel.get(`${actorId}\u0000${model.id}`)?.totals ??
          emptySegments())
        : emptySegments();
      const requestedToday = sumSegments(totals);
      const projected = requestedToday * DAYS_PER_QUARTER;
      const delta = projected - model.demandBase;
      model.demandBase = projected;
      if (requestedToday > 0) {
        model.demandMix = normalizeFromTotals(totals);
      }
      if (tracePlayer && delta !== 0) {
        _accrueDemand(
          state,
          model,
          'users:cohort-demand',
          `Cohort demand projection for ${model.name}`,
          delta,
        );
      }
    }
  };

  project('player', state.models, true);
  for (const rival of state.rivals) {
    project(rival.id, rival.models, false);
  }
}

function _settleActorSubscriptions(
  prepared: PreparedUserEconomy,
  actorId: string,
  models: readonly {
    modelId: string;
    demandTokens: number;
    servedTokens: number;
  }[],
  daysPerMonth: number,
  tokensPerEngineUnit: number,
): ActorSubscriptionSettlement {
  const cohorts = prepared.market.cohorts.filter(
    (cohort) => cohort.labId === actorId,
  );
  const cohortIds = new Set(cohorts.map((cohort) => cohort.id));
  const actorData = prepared.dataEconomy.actors.find(
    (actor) => actor.actorId === actorId,
  );
  const demandRows = prepared.cohortDemand.rows.filter((row) =>
    cohortIds.has(row.cohortId),
  );
  const outcome = createSubscriptionServingAdapter().settle({
    day: prepared.day,
    daysPerMonth,
    tokensPerEngineUnit,
    plans: actorData?.subscriptionPlans ?? [],
    cohorts,
    cohortDemand: {
      rows: demandRows,
      activeUsers: demandRows.reduce((sum, row) => sum + row.activeUsers, 0),
      requestedTokens: demandRows.reduce(
        (sum, row) => sum + row.requestedTokens,
        0,
      ),
    },
    capacityRows: models.map((model) => ({
      actorId,
      modelId: model.modelId,
      requestedTokens: model.demandTokens,
      servedTokens: model.servedTokens,
    })),
  });
  if (outcome.billing.issues.length > 0) {
    throw new Error(
      `Subscription settlement failed for ${actorId}: ${outcome.billing.issues
        .map((issue) => `${issue.code}:${issue.subjectId}`)
        .join(', ')}`,
    );
  }
  return {
    cohorts: outcome.cohorts,
    revenueByModel: new Map(
      outcome.billing.models.map((model) => [model.modelId, model.revenue]),
    ),
    activeUsersByModel: new Map(
      outcome.billing.models.map((model) => [model.modelId, model.activeUsers]),
    ),
    revenueToday: outcome.billing.revenue,
  };
}

function _syntheticGeneratorQuality(model: ModelEntity): number {
  const capability = Number.isFinite(model.stats.capability)
    ? Math.max(0, model.stats.capability)
    : 0;
  const dataQuality = Number.isFinite(model.dataQuality)
    ? Math.max(0, model.dataQuality)
    : 0;
  return Math.min(2, (capability / 50) * dataQuality);
}

function _dataEconomyResources(
  state: GameState,
  playerFreeGpus: number,
  playerServingGpus: number,
): DataEconomyActorResources[] {
  const rules = _rulesForState(state);
  const generators = (models: readonly ModelEntity[]) =>
    models.map((model) => ({
      modelId: model.id,
      available:
        model.status === 'serving' ||
        model.status === 'openWeights' ||
        model.status === 'ready',
      quality: _syntheticGeneratorQuality(model),
    }));
  const resources: DataEconomyActorResources[] = [
    {
      actorId: 'player',
      actorKind: 'player',
      idleCompute: Math.max(0, playerFreeGpus - playerServingGpus),
      availableCash: Math.max(0, state.company.cash),
      generators: generators(state.models),
      researchEffects: _portfolioResearchEffects(
        state.research.portfolio,
        rules,
      ),
    },
  ];
  for (const rival of state.rivals) {
    const stats = rival.lastDayStats;
    if (!stats || stats.day !== currentDay(state)) continue;
    resources.push({
      actorId: rival.id,
      actorKind: 'rival',
      idleCompute: Math.max(0, stats.freeGpus - stats.gpusServing),
      // Rival operating books are already closed when this shared adapter
      // runs. Add the standard daily costs back so both actor kinds expose
      // the same pre-opex cash point to the synthetic-data law.
      availableCash: Math.max(0, rival.company.cash + stats.costToday),
      generators: generators(rival.models),
      researchEffects: _portfolioResearchEffects(
        rival.research.portfolio,
        rules,
      ),
    });
  }
  return resources;
}

function _applyDataEconomySettlement(
  state: GameState,
  settlement: SettledDataEconomy,
  day: number,
): number {
  const playerTrustDelta = settlement.trustDeltaByActor.player ?? 0;
  _mutateTrust(
    state,
    `dataPolicy:${day}`,
    'Published data policy trust effect',
    playerTrustDelta,
  );

  let playerSpend = 0;
  for (const row of settlement.day.syntheticSettlements) {
    if (row.actorId !== 'player' || row.cashConsumed <= 0) continue;
    _mutateCash(
      state,
      row.cashContribution.source,
      row.cashContribution.label,
      row.cashContribution.amount,
    );
    playerSpend += row.cashConsumed;
  }

  state.rivals = state.rivals.map((rival) => {
    const requestedTrustDelta = settlement.trustDeltaByActor[rival.id] ?? 0;
    const trustBefore = rival.company.trust;
    const trust = Math.min(100, Math.max(0, trustBefore + requestedTrustDelta));
    const trustDelta = trust - trustBefore;
    const syntheticSpend = settlement.cashCostByActor[rival.id] ?? 0;
    const company = {
      ...rival.company,
      cash: rival.company.cash - syntheticSpend,
      trust,
    };
    const lastDayStats =
      rival.lastDayStats?.day === day
        ? {
            ...rival.lastDayStats,
            cash: company.cash,
            costToday: rival.lastDayStats.costToday + syntheticSpend,
            netToday: rival.lastDayStats.netToday - syntheticSpend,
            trust,
            trustDelta: rival.lastDayStats.trustDelta + trustDelta,
          }
        : rival.lastDayStats;
    const finance =
      syntheticSpend > 0
        ? {
            ...rival.finance,
            current: accrueQuarterFinance(rival.finance.current, {
              revenue: 0,
              opex: 0,
              research: 0,
              rent: 0,
              dataLicenses: syntheticSpend,
            }),
          }
        : rival.finance;
    return { ...rival, company, lastDayStats, finance };
  });

  return playerSpend;
}

/**
 * Divide one contested pool per segment across every serving actor-model.
 *
 * This is the single place demand becomes tokens. The player and every rival
 * bring the same two numbers — organic appeal and product quality — through
 * the same helpers, so nobody has a private demand curve any more.
 */
function _resolveMarketDay(
  state: GameState,
  plan: RivalDayPlan,
  day: number,
  rules: Ruleset,
): ContestedMarketDay {
  const playerHalo = competitiveHaloMultiplier({
    benchmarkLeader: plan.playerIsBenchmarkLeader,
    capabilityGap:
      (_bestPlayerCapability(state) ?? 0) - plan.benchmarkLeaderCapability,
    trust: state.company.trust,
    marketRules: rules.market,
  });
  const offers: MarketOffer[] = [
    ..._servableModels(state).map((model) => ({
      actorId: 'player',
      modelId: model.id,
      appealBySegment: dailyDemandBySegment(
        model,
        state.company.hype,
        state.company.ecosystem,
      ),
      qualityBySegment: _modelQualityBySegment(model),
      halo: playerHalo,
    })),
    ...plan.contexts.flatMap((context) =>
      context.appeal ? _rivalMarketOffers(context, context.appeal) : [],
    ),
  ];
  const outcome = resolveContestedMarket(
    {
      offers,
      tamTokens: state.market.tamTokens,
      adoption: state.market.segmentAdoption,
      // Customers arrive lumpy. Mean-preserving, so the long-run pool is the
      // deterministic pool and Cycle 1's conservation contract is untouched.
      demandWobble: (segment) => segmentDemandWobble(state.seed, day, segment),
    },
    rules.market,
  );
  state.market.segmentAdoption = outcome.adoption;

  const playerRequests = new Map<string, Record<Segment, number>>();
  const rivalRequests = new Map<string, MutableRivalRequest>();
  for (const allocation of outcome.allocations) {
    if (allocation.actorId === 'player') {
      playerRequests.set(allocation.modelId, allocation.tokensBySegment);
      continue;
    }

    const bucket =
      rivalRequests.get(allocation.actorId) ?? _emptyRivalRequest();
    bucket.modelDemand.push({
      modelId: allocation.modelId,
      demandTokens: allocation.tokens,
      demandBySegment: allocation.tokensBySegment,
    });
    addSegmentsInto(bucket.tokensBySegment, allocation.tokensBySegment);
    rivalRequests.set(allocation.actorId, bucket);
  }

  return { playerRequests, rivalRequests };
}

interface MutableRivalRequest {
  tokensBySegment: Record<Segment, number>;
  modelDemand: RivalModelDemandAllocation[];
}

function _emptyRivalRequest(): MutableRivalRequest {
  return { tokensBySegment: emptySegments(), modelDemand: [] };
}

function _rivalMarketOffers(
  context: RivalDayContext,
  appeal: RivalMarketEstimate,
): MarketOffer[] {
  return appeal.modelDemand.map((allocation) => {
    const model = context.operatingRival.models.find(
      (candidate) => candidate.id === allocation.modelId,
    );
    return {
      actorId: context.operatingRival.id,
      modelId: allocation.modelId,
      appealBySegment: { ...allocation.demandBySegment },
      qualityBySegment: model ? _modelQualityBySegment(model) : emptySegments(),
      halo: appeal.halo,
    };
  });
}

function _modelQualityBySegment(model: ModelEntity): Record<Segment, number> {
  return Object.fromEntries(
    _segmentKeys().map((segment) => [
      segment,
      modelSegmentDemandUtility(model, segment),
    ]),
  ) as Record<Segment, number>;
}

function _modelProductQualityBySegment(
  model: ModelEntity,
): Record<Segment, number> {
  return Object.fromEntries(
    _segmentKeys().map((segment) => [
      segment,
      modelSegmentProductQuality(model, segment),
    ]),
  ) as Record<Segment, number>;
}

interface SettledModelPerceptionRow {
  readonly modelId: string;
  readonly demandTokens: number;
  readonly servedTokens: number;
  readonly revenue: number;
}

function _updateEarnedModelPerceptions(
  models: ModelEntity[],
  actorId: string,
  day: number,
  settled: readonly SettledModelPerceptionRow[],
  rules: Ruleset,
  activeUsersByModel?: ReadonlyMap<string, number>,
): EarnedPerceptionUpdate[] {
  if (!rules.modelLab.enabled) return [];

  const updater = createEarnedPerceptionUpdater(
    rules.modelLab.earnedPerceptions,
  );
  const settledById = new Map(
    settled.map((row) => [row.modelId, row] as const),
  );
  const updates: EarnedPerceptionUpdate[] = [];
  for (const model of [...models].sort((left, right) =>
    left.id.localeCompare(right.id),
  )) {
    if (!model.identity) continue;
    const row = settledById.get(model.id);
    if (!row || row.demandTokens <= 0) continue;

    const serviceShortfall = Math.max(
      0,
      1 - row.servedTokens / row.demandTokens,
    );
    const update = updater.update(model.identity.earnedPerceptions, {
      subject: { actorId, modelId: model.id },
      day,
      reliability: {
        requestedTokens: row.demandTokens,
        servedTokens: row.servedTokens,
      },
      ...(activeUsersByModel?.has(model.id)
        ? {
            usage: {
              activeUsers: activeUsersByModel.get(model.id) ?? 0,
            },
          }
        : {}),
      pricingValue: {
        pricePerMillionTokens: model.price,
        realizedValue: model.identity.compatibilityCapability,
      },
      incidents:
        serviceShortfall > 0
          ? [
              {
                incidentId: 'service-shortfall',
                severity: serviceShortfall,
              },
            ]
          : [],
    });
    model.identity = {
      ...model.identity,
      earnedPerceptions: update.after,
    };
    model.demandExplanation = explainRichModelDemand(
      model.identity,
      rules.modelLab,
    );
    updates.push(update);
  }
  return updates;
}

function _serveDaily(
  state: GameState,
  freeGpus: number,
  suppressDemandEvolutionIds = new Set<string>(),
  requestedBySegment?: ReadonlyMap<string, Record<Segment, number>>,
  bookLegacyRevenue = true,
): {
  demandTokens: number;
  servedTokens: number;
  degradation: number;
  revenueToday: number;
  gpusServing: number;
  gpusRequested: number;
  models: DayStats['models'];
  segmentDemand: DayStats['segmentDemand'];
  segmentServed: DayStats['segmentDemand'];
} {
  const models = _servableModels(state);
  const outcome = computeDailyServing({
    models,
    freeGpus,
    hype: state.company.hype,
    ecosystem: state.company.ecosystem,
    trust: state.company.trust,
    sentiment: state.company.sentiment,
    momentum: state.company.momentum,
    inferenceThroughput: state.research.multipliers.inferenceThroughput,
    tamGrowthPerQuarter: state.market.tamGrowthPerQuarter,
    suppressDemandEvolutionIds,
    requestedBySegment,
  });

  for (const modelOutcome of outcome.models) {
    const model = models.find(
      (candidate) => candidate.id === modelOutcome.modelId,
    );
    if (!model) {
      continue;
    }
    if (bookLegacyRevenue) {
      _mutateCash(
        state,
        `serving:${model.id}`,
        `Revenue from ${model.name}`,
        modelOutcome.revenue,
      );
      model.lifetime.revenue += modelOutcome.revenue;
    }
    model.lifetime.cost += modelOutcome.cost;

    const demandDelta = modelOutcome.nextDemandBase - model.demandBase;
    model.demandBase = modelOutcome.nextDemandBase;
    model.demandMix = modelOutcome.nextDemandMix;
    if (demandDelta !== 0) {
      _accrueDemand(
        state,
        model,
        `serving:${model.id}`,
        `Demand update for ${model.name}`,
        demandDelta,
      );
    }
  }

  const segmentDemand = emptySegments();
  const segmentServed = emptySegments();
  for (const model of outcome.models) {
    addSegmentsInto(segmentDemand, model.demandBySegment);
    addSegmentsInto(segmentServed, model.servedBySegment);
  }

  return {
    demandTokens: outcome.demandTokens,
    servedTokens: outcome.servedTokens,
    // Honest signal: the fraction of today's demand that went unserved.
    degradation: outcome.degradation,
    revenueToday: outcome.models.reduce((sum, model) => sum + model.revenue, 0),
    gpusServing: outcome.models.reduce((sum, model) => sum + model.gpusUsed, 0),
    gpusRequested: outcome.gpusRequested,
    segmentDemand,
    segmentServed,
    models: outcome.models.map((model) => ({
      modelId: model.modelId,
      demandTokens: model.demandTokens,
      servedTokens: model.servedTokens,
      revenue: model.revenue,
      gpusUsed: model.gpusUsed,
      cost: model.cost,
      demandFactors: model.demandFactors,
      demandBySegment: model.demandBySegment,
    })),
  };
}

/**
 * The one canonical market share, measured on tokens actually delivered.
 *
 * Requested demand a lab cannot serve is not market share: it is a queue of
 * disappointed customers, and it already costs that lab trust, sentiment and
 * momentum. Standings, endings, telemetry and the UI all read this number;
 * `demandTokens` rides along as a clearly separate diagnostic.
 */
function _marketShareStats(
  state: GameState,
  actorStats: readonly ActorDayStats[],
): Pick<DayStats, 'marketShare' | 'shares'> {
  const labels = new Map(
    state.rivals.map(
      (rival) =>
        [rival.id, { lab: rival.name, strategy: rival.strategy }] as const,
    ),
  );
  const totalServed = actorStats.reduce(
    (sum, row) => sum + Math.max(0, row.servedTokens),
    0,
  );
  const segmentTotals = emptySegments();
  for (const row of actorStats) {
    addSegmentsInto(segmentTotals, row.segmentServed);
  }

  const shares = actorStats.map((row) => {
    const label = labels.get(row.actorId);
    return {
      actorId: row.actorId,
      lab: label?.lab ?? row.labName,
      ...(label?.strategy ? { strategy: label.strategy } : {}),
      share: totalServed > 0 ? Math.max(0, row.servedTokens) / totalServed : 0,
      servedTokens: row.servedTokens,
      demandTokens: row.demandTokens,
      segmentShares: Object.fromEntries(
        _segmentKeys().map((segment) => [
          segment,
          segmentTotals[segment] > 0
            ? row.segmentServed[segment] / segmentTotals[segment]
            : 0,
        ]),
      ) as Record<Segment, number>,
      isPlayer: row.actorKind === 'player',
    };
  });

  return {
    // A market with nobody serving belongs to nobody, not to the player.
    marketShare: shares.find((entry) => entry.isPlayer)?.share ?? 0,
    shares,
  };
}

function _advanceDemandRamps(state: GameState): Set<string> {
  const rampingModelIds = new Set<string>();
  for (const model of _servableModels(state)) {
    const ramp = model.demandRamp;
    if (!ramp) {
      continue;
    }
    rampingModelIds.add(model.id);

    const nextDay = ramp.day + 1;
    const transfer =
      nextDay >= ramp.days
        ? ramp.remaining
        : ramp.remaining *
          (_rampWeight(nextDay, ramp.days) /
            _remainingRampWeight(nextDay, ramp.days));
    model.demandBase = Math.max(0, model.demandBase + transfer);
    _accrueDemand(
      state,
      model,
      transfer >= 0 ? 'launch' : 'openRelease',
      transfer >= 0
        ? `Launch adoption for ${model.name}`
        : `Open release demand shift for ${model.name}`,
      transfer,
    );

    const remaining = ramp.remaining - transfer;
    if (nextDay >= ramp.days) {
      model.demandRamp = undefined;
    } else {
      model.demandRamp = { ...ramp, remaining, day: nextDay };
    }
  }
  return rampingModelIds;
}

function _switchDemandDaily(state: GameState): void {
  const models = _servableModels(state);
  const deltas = demandSwitchingDeltas(models);
  if (deltas.size === 0) {
    return;
  }

  for (const model of models) {
    const bySegment = emptySegments();
    const mix = normalizeFromTotals(model.demandMix);
    for (const segment of _segmentKeys()) {
      bySegment[segment] = Math.max(
        0,
        model.demandBase * mix[segment] +
          (deltas.get(model.id)?.[segment] ?? 0),
      );
    }

    const nextDemandBase = _sumSegments(bySegment);
    const delta = nextDemandBase - model.demandBase;
    model.demandBase = nextDemandBase;
    model.demandMix = nextDemandBase > 0 ? normalizeFromTotals(bySegment) : mix;
    if (delta !== 0) {
      _accrueDemand(
        state,
        model,
        'switching',
        'Users switching between models',
        delta,
      );
    }
  }
}

function _remainingRampWeight(day: number, days: number): number {
  let total = 0;
  for (let cursor = day; cursor <= days; cursor += 1) {
    total += _rampWeight(cursor, days);
  }
  return total;
}

function _rampWeight(day: number, days: number): number {
  return Math.sin((Math.PI * day) / (days + 1)) ** 2;
}

function _updateTrust(
  state: GameState,
  degradation: number,
  deprecationToday: number,
): void {
  if (degradation > 0) {
    const penalty = (TRUST_PENALTY_UNSERVED * degradation) / DAYS_PER_QUARTER;
    _mutateTrust(
      state,
      'unservedDemand',
      'Trust penalty from unmet demand',
      -penalty,
    );
    return;
  }

  const bestServingCapability = Math.max(
    0,
    ..._servableModels(state).map((model) => model.stats.capability),
  );
  if (
    deprecationToday === 0 &&
    _servableModels(state).length > 0 &&
    bestServingCapability >= TRUST_RECOVERY_MIN_CAPABILITY &&
    state.company.trust < 100
  ) {
    const recovery = Math.min(
      TRUST_RECOVERY_NO_OUTAGE / DAYS_PER_QUARTER,
      100 - state.company.trust,
    );
    _mutateTrust(
      state,
      'trustRecovery',
      'Trust rebuilt by flawless serving',
      recovery,
    );
  }
}

function _updateSentimentForServing(
  state: GameState,
  degradation: number,
): void {
  if (degradation <= 0) {
    return;
  }
  _mutateSentiment(
    state,
    'degradation',
    'Sentiment penalty from degraded serving',
    -SENTIMENT_DEGRADATION_DAY * degradation,
  );
}

function _updateMomentum(
  state: GameState,
  degradation: number,
  kick: number,
): void {
  const drift =
    state.company.sentiment > 60
      ? MOMENTUM_SENTIMENT_DRIFT
      : state.company.sentiment < 40
        ? -MOMENTUM_SENTIMENT_DRIFT
        : 0;
  const degraded = degradation > 0 ? MOMENTUM_ON_DEGRADED_DAY : 0;
  state.company.momentum = Math.min(
    1,
    Math.max(
      -1,
      state.company.momentum * MOMENTUM_DECAY_DAILY + drift + degraded + kick,
    ),
  );
}

function _decayHype(state: GameState): void {
  const nextHype = state.company.hype * HYPE_DECAY ** (1 / DAYS_PER_QUARTER);
  _mutateHype(
    state,
    'hypeDecay',
    'Daily hype decay',
    nextHype - state.company.hype,
  );
}

function _bookOpex(state: GameState): number {
  // Owned GPUs only: rented GPUs carry no opex, just the rent line below.
  const dailyOpex = quarterlyOpex(state.company.gpus) / DAYS_PER_QUARTER;
  _mutateCash(state, 'opex', 'Operating expenses', -dailyOpex);
  return dailyOpex;
}

/**
 * Rent, billed pool by pool.
 *
 * Compute market v2 has no single market rate: a lab that filled up on cheap
 * Nimbus racks and then had to top up on Stratus pays both bills, at both
 * pools' live quotes. `gpuMarket.rentPerQuarter` is the cheapest *quote*, not
 * what anybody is actually paying.
 */
function _bookRent(state: GameState): number {
  if (state.company.rentedGpus <= 0) {
    return 0;
  }
  const rentals = state.company.rentals ?? {};
  let attributed = 0;
  let quarterly = 0;
  for (const host of state.hyperscalers) {
    const units = rentals[host.id] ?? 0;
    attributed += units;
    quarterly += units * host.quotePerQuarter;
  }
  // Units the lab holds but no pool claims — a fixture, or a save migrated
  // before rentals were attributed — bill at the headline quote rather than
  // riding free. Rent is a cost the books must always see.
  quarterly +=
    Math.max(0, state.company.rentedGpus - attributed) *
    state.gpuMarket.rentPerQuarter;
  if (quarterly <= 0) {
    return 0;
  }
  const dailyRent = quarterly / DAYS_PER_QUARTER;
  _mutateCash(state, 'rent', 'Hyperscaler rent', -dailyRent);
  return dailyRent;
}

function _bookDataLicenses(state: GameState): number {
  const quarterlyFees = state.dataSources.reduce((sum, sourceId) => {
    const source = findDataSource(sourceId);
    return sum + (source?.feePerQuarter ?? 0);
  }, 0);
  if (quarterlyFees <= 0) {
    return 0;
  }

  const dailyFees = quarterlyFees / DAYS_PER_QUARTER;
  _mutateCash(state, 'dataLicenses', 'Data license fees', -dailyFees);
  return dailyFees;
}

function _closeQuarter(
  state: GameState,
  rng: Rng,
  events: GameEvent[],
): QuarterReport {
  const rules = _rulesForState(state);
  const quarter = state.quarter;
  const startRank =
    state.accrual.startValues.benchmarkRank ?? playerBenchmarkRank(state);

  const saturation = checkSaturation(
    state.market,
    _maxBenchmarkCapability(state),
  );
  state.market = saturation.market;
  if (saturation.headline) {
    state.accrual.headlines.push(saturation.headline);
  }

  const endRank = playerBenchmarkRank(state);
  const rankBonus = _rankHypeBonus(startRank, endRank);
  if (rankBonus !== 0) {
    _mutateHype(
      state,
      'benchmarkRank',
      'Benchmark rank improvement hype',
      rankBonus,
    );
    state.company.momentum = Math.min(
      1,
      Math.max(-1, state.company.momentum + MOMENTUM_ON_RANK_GAIN),
    );
  }

  _applyEvent(state, rng);
  // The fabs re-tool for the quarter about to begin, against the order book
  // they saw two quarters ago. Daily production and the price/ETA/rent
  // re-quote already happened in `runDay`, before this close.
  advanceProducerQuarter(state.gpuMarket.producer, quarter + 1, state.seed);

  const quarterRevenue = _quarterRevenueToDate(state);
  const recurringCosts = {
    opex: Math.max(0, -_sourceTotal(state, 'cash', 'opex')),
    research: Math.max(
      0,
      -_sourceTotal(state, 'cash', 'research') -
        _sourcePrefixTotal(state, 'cash', 'research:'),
    ),
    ...(rules.talent.mode === 'aggregate'
      ? {
          talent: Math.max(0, -_sourceTotal(state, 'cash', 'talent:salary')),
        }
      : {}),
    rent: Math.max(0, -_sourceTotal(state, 'cash', 'rent')),
    dataLicenses: Math.max(
      0,
      -_sourceTotal(state, 'cash', 'dataLicenses') -
        _sourcePrefixTotal(state, 'cash', 'syntheticData:'),
    ),
  };
  const settlement = settleQuarterFinance({
    quarterRevenue,
    recurringCosts,
    hype: state.company.hype,
    cash: state.company.cash,
    lastRoundValuation: state.lastRoundValuation,
    userQuality: _userQualityValuation(state, 'player', rules),
  });
  _mutateValuation(
    state,
    'valuationUpdate',
    'Valuation marked to revenue, hype, and durable user quality',
    settlement.valuation - state.company.valuation,
  );

  const legacyOffer =
    rules.finance.mode === 'legacy-offer' ? settlement.offer : undefined;
  state.pendingOffer = legacyOffer ? { ...legacyOffer } : undefined;
  if (state.pendingOffer) {
    events.push({
      kind: 'offerReceived',
      message: 'Investors are offering a round',
    });
  }

  const playerFinance: ActorQuarterFinanceStats = {
    actorId: 'player',
    actorKind: 'player',
    labName: playerLabName(state),
    quarter,
    closedDay: quarter * DAYS_PER_QUARTER,
    revenue: quarterRevenue,
    ...recurringCosts,
    recurringCostsTotal: settlement.recurringCostsTotal,
    realizedNet: settlement.realizedNet,
    netBurn: settlement.netBurn,
    runwayQuarters: settlement.runwayQuarters,
    valuation: settlement.valuation,
    cash: state.company.cash,
    ownershipFraction: state.company.ownershipFraction,
    lastRoundValuation: state.lastRoundValuation,
    offer: legacyOffer ? { ...legacyOffer } : undefined,
  };
  state.lastClosedFinance = { ...playerFinance };
  const rivalFinance = state.rivals.flatMap(
    (rival): ActorQuarterFinanceStats[] => {
      const summary = rival.finance.lastClosed;
      if (!summary || summary.quarter !== quarter) {
        return [];
      }
      return [
        {
          ...summary,
          actorId: rival.id,
          actorKind: 'rival',
          labName: rival.name,
          strategyId: rival.strategy,
          offer: summary.offer ? { ...summary.offer } : undefined,
        },
      ];
    },
  );
  const report: QuarterReport = {
    quarter,
    traces: _buildTraces(state),
    headlines: [...state.accrual.headlines],
    warnings: [...state.accrual.warnings],
    benchmarkRank: endRank,
    pricePerfRank: playerPricePerfRank(state),
    actorFinance: [playerFinance, ...rivalFinance],
  };

  state.quarter += 1;
  state.dayOfQuarter = 1;
  state.accrual = {
    startValues: {},
    contributions: {},
    headlines: [],
    warnings: [],
  };
  return report;
}

function _applyEvent(state: GameState, rng: Rng): void {
  if (!state.eventsEnabled) {
    return;
  }
  const card = drawEvent(rng);
  const resolved = resolveEvent(card, state.dataSources);
  const source = `event:${card.id}`;
  state.accrual.headlines.push(resolved.headline);
  if (resolved.effects.cash) {
    _mutateCash(state, source, resolved.headline, resolved.effects.cash);
  }
  if (resolved.effects.hype) {
    _mutateHype(state, source, resolved.headline, resolved.effects.hype);
  }
  if (resolved.effects.trust) {
    _mutateTrust(state, source, resolved.headline, resolved.effects.trust);
  }
}

function _buildTraces(state: GameState): MetricTrace[] {
  return Object.entries(state.accrual.startValues)
    .filter(([metric]) => metric !== 'benchmarkRank')
    .map(([metric, before]) => ({
      metric,
      before,
      after: _metricValue(state, metric),
      contributions: state.accrual.contributions[metric] ?? [],
    }));
}

function _metricValue(state: GameState, metric: string): number {
  switch (metric) {
    case 'cash':
      return state.company.cash;
    case 'hype':
      return state.company.hype;
    case 'trust':
      return state.company.trust;
    case 'ecosystem':
      return state.company.ecosystem;
    case 'sentiment':
      return state.company.sentiment;
    case 'gpus':
      return state.company.gpus;
    case 'valuation':
      return state.company.valuation;
    case 'research:algoEfficiency':
      return state.research.multipliers.algoEfficiency;
    case 'research:inferenceThroughput':
      return state.research.multipliers.inferenceThroughput;
    case 'research:dataQuality':
      return state.research.multipliers.dataQuality;
    default:
      if (metric.startsWith('model:') && metric.endsWith(':demandBase')) {
        const modelId = metric.slice('model:'.length, -':demandBase'.length);
        return _findModel(state, modelId)?.demandBase ?? 0;
      }
      return state.accrual.startValues[metric] ?? 0;
  }
}

function _mutateCash(
  state: GameState,
  source: string,
  label: string,
  amount: number,
): void {
  state.company.cash += amount;
  _accrue(state, 'cash', source, label, amount);
}

function _mutateHype(
  state: GameState,
  source: string,
  label: string,
  amount: number,
): void {
  state.company.hype += amount;
  _accrue(state, 'hype', source, label, amount);
}

function _mutateTrust(
  state: GameState,
  source: string,
  label: string,
  amount: number,
): void {
  const before = state.company.trust;
  state.company.trust = Math.min(100, Math.max(0, before + amount));
  _accrue(state, 'trust', source, label, state.company.trust - before);
}

function _mutateSentiment(
  state: GameState,
  source: string,
  label: string,
  amount: number,
): void {
  const before = state.company.sentiment;
  state.company.sentiment = Math.min(100, Math.max(0, before + amount));
  _accrue(state, 'sentiment', source, label, state.company.sentiment - before);
}

function _mutateEcosystem(
  state: GameState,
  source: string,
  label: string,
  amount: number,
): void {
  state.company.ecosystem += amount;
  _accrue(state, 'ecosystem', source, label, amount);
}

function _mutateValuation(
  state: GameState,
  source: string,
  label: string,
  amount: number,
): void {
  state.company.valuation += amount;
  _accrue(state, 'valuation', source, label, amount);
}

function _accrueDemand(
  state: GameState,
  model: ModelEntity,
  source: string,
  label: string,
  amount: number,
): void {
  _accrue(state, _modelDemandMetric(model.id), source, label, amount);
}

function _accrue(
  state: GameState,
  metric: string,
  source: string,
  label: string,
  amount: number,
): void {
  if (amount === 0) {
    return;
  }
  if (state.accrual.startValues[metric] === undefined) {
    state.accrual.startValues[metric] = _metricValue(state, metric) - amount;
  }
  const existing = state.accrual.contributions[metric] ?? [];
  const current = existing.find(
    (contribution) =>
      contribution.source === source && contribution.label === label,
  );
  if (current) {
    current.amount += amount;
  } else {
    existing.push({ source, label, amount });
  }
  state.accrual.contributions[metric] = existing;
}

function _warn(state: GameState, warning: string): void {
  state.accrual.warnings.push(warning);
}

function _isFiniteNonNegativeInteger(value: number): boolean {
  return Number.isFinite(value) && Number.isInteger(value) && value >= 0;
}

function _clampReservation(
  state: GameState,
  requested: number,
  action: string,
): number {
  const normalized = Math.max(0, requested);
  const clamped = Math.min(normalized, _fleetGpus(state));
  if (clamped !== normalized) {
    _warn(
      state,
      `${action} reservation clamped to the GPU fleet (owned + rented)`,
    );
  }
  return clamped;
}

/** The fleet every reservation and serving decision sees: owned + rented.
 * Only capex, opex, and deliveries stay owned-only. */
function _fleetGpus(state: GameState): number {
  return state.company.gpus + state.company.rentedGpus;
}

/** Rent GPUs for one training run at action time. Returns the count the run
 * must release on completion, or undefined when nothing was rented. */
function _rentForRun(
  state: GameState,
  requested: number | undefined,
  action: string,
): number | undefined {
  if (requested === undefined || requested === 0) {
    return undefined;
  }
  if (requested < 0) {
    _warn(state, `${action} rentGpusForRun ignored: must be non-negative`);
    return undefined;
  }
  const rented = _rentGpus(state, requested);
  if (rented < requested) {
    _warn(
      state,
      `${action} rented only ${rented} of ${requested} GPUs: the hyperscalers are short`,
    );
  }
  return rented === 0 ? undefined : rented;
}

// ---------------------------------------------------------------------------
// Compute market v2 — the producer's queue and the hyperscalers' pools
// ---------------------------------------------------------------------------

/**
 * Draw racks out of the hyperscaler pools, cheapest quote first, and book them
 * against this lab. Returns what the pools could actually give: a market can be
 * out of *racks* even though it is never out of *orders*.
 */
function _rentGpus(
  state: GameState,
  wanted: number,
  maxRatePerQuarter = Number.POSITIVE_INFINITY,
): number {
  const moves = rentFromPools(state.hyperscalers, wanted, maxRatePerQuarter);
  const rentals = _labRentals(state);
  let total = 0;
  for (const move of moves) {
    rentals[move.hostId] = (rentals[move.hostId] ?? 0) + move.units;
    total += move.units;
  }
  state.company.rentedGpus += total;
  return total;
}

/** Hand racks back to the pools they came from, priciest first. */
function _releaseGpus(state: GameState, wanted: number): number {
  const rentals = _labRentals(state);
  const moves = releaseToPools(state.hyperscalers, rentals, wanted);
  let total = 0;
  for (const move of moves) {
    rentals[move.hostId] = Math.max(
      0,
      (rentals[move.hostId] ?? 0) + move.units,
    );
    total -= move.units;
  }
  state.company.rentedGpus = Math.max(0, state.company.rentedGpus - total);
  state.company.autoRentedGpus = Math.max(
    0,
    Math.min(state.company.autoRentedGpus ?? 0, state.company.rentedGpus),
  );
  return total;
}

function _labRentals(state: GameState): Record<string, number> {
  if (!state.company.rentals) {
    state.company.rentals = {};
  }
  return state.company.rentals;
}

/**
 * True when this lab already has an unfulfilled order, in which case it says so
 * — naming the order in the way and how long it still has to run, because
 * "rejected" without a date is not a decision anybody can act on.
 */
function _rejectSecondGpuOrder(state: GameState, buyerId: string): boolean {
  const open = openOrderFor(state.gpuMarket.producer, buyerId);
  if (!open) {
    return false;
  }
  _warn(
    state,
    `buyGpus rejected: one open order per lab — ${open.order.id} for ` +
      `${open.order.units} GPUs is still in the producer's queue ` +
      `(ETA ${open.order.etaDays} days, position ${open.index + 1} of ` +
      `${state.gpuMarket.producer.queue.length})`,
  );
  return true;
}

/** Place one lab's committed backorder and take the cash for it today. */
function _placeLabGpuOrder(
  state: GameState,
  buyerId: string,
  units: number,
): void {
  const price = state.gpuMarket.pricePerGpu;
  placeGpuOrder(state.gpuMarket.producer, {
    buyerId,
    buyerKind: 'lab',
    units,
    orderedOnDay: currentDay(state),
    pricePerUnit: price,
    quarter: state.quarter,
  });
  _mutateCash(state, 'capex', 'GPU purchase', -units * price);
}

/**
 * One day on the production line, for the whole market.
 *
 * Output accrues against the head of the queue and orders ship *whole* — the
 * atomicity rule lives in `advanceProducerDaily`; this is where a shipped
 * order becomes a delivery on its buyer's books, after the shipping floor.
 */
function _advanceProducerDay(state: GameState, day: number): void {
  const shipped = advanceProducerDaily(state.gpuMarket.producer, day);
  for (const order of shipped) {
    const delivery: GpuDelivery = {
      count: order.units,
      orderedOnDay: order.orderedOnDay,
      arrivesOnDay: day + GPU_SHIPPING_FLOOR_DAYS,
    };
    if (order.buyerKind === 'hyperscaler') {
      const host = state.hyperscalers.find(
        (candidate) => candidate.id === order.buyerId,
      );
      if (host) {
        host.standingOrders = Math.max(0, host.standingOrders - order.units);
        host.pendingDeliveries.push(delivery);
      }
      continue;
    }
    if (order.buyerId === 'player') {
      state.pendingGpuDeliveries.push(delivery);
      continue;
    }
    const rival = state.rivals.find(
      (candidate) => candidate.id === order.buyerId,
    );
    // A lab that exited while its order was in the queue does not come back
    // for the racks; the units are simply never claimed.
    rival?.pendingGpuDeliveries.push(delivery);
  }
}

/** Split a wound-down lab's racks across the pools, in proportion to how big
 * each already is — the buyers with the most datacentre space take the most. */
function _absorbFleetIntoPools(
  hyperscalers: Hyperscaler[],
  units: number,
): void {
  const whole = Math.max(0, Math.round(units));
  if (whole <= 0 || hyperscalers.length === 0) {
    return;
  }
  const totalFleet = hyperscalers.reduce((sum, host) => sum + host.fleet, 0);
  let placed = 0;
  for (const host of hyperscalers.slice(0, -1)) {
    const share =
      totalFleet > 0 ? Math.floor((whole * host.fleet) / totalFleet) : 0;
    host.fleet += share;
    placed += share;
  }
  hyperscalers[hyperscalers.length - 1]!.fleet += whole - placed;
}

/** The hyperscalers' own day: racks land, and a pool running hot on trailing
 * utilization joins the same queue the labs are standing in. */
function _advanceHyperscalerDay(state: GameState, day: number): void {
  for (const host of state.hyperscalers) {
    const landed = host.pendingDeliveries.filter(
      (delivery) => delivery.arrivesOnDay <= day,
    );
    if (landed.length > 0) {
      host.fleet += landed.reduce((sum, delivery) => sum + delivery.count, 0);
      host.pendingDeliveries = host.pendingDeliveries.filter(
        (delivery) => delivery.arrivesOnDay > day,
      );
    }

    const units = hyperscalerExpansionOrder(host);
    if (units <= 0) {
      continue;
    }
    placeGpuOrder(state.gpuMarket.producer, {
      buyerId: host.id,
      buyerKind: 'hyperscaler',
      units,
      orderedOnDay: day,
      pricePerUnit: state.gpuMarket.pricePerGpu,
      quarter: state.quarter,
    });
    host.standingOrders += units;
  }
}

// ---------------------------------------------------------------------------
// Auto-rent — one mechanism, honoured daily, for the player and every rival
// ---------------------------------------------------------------------------

function _normalizedAutoRent(
  state: GameState,
  action: Extract<PlayerAction, { type: 'setAutoRent' }>,
): AutoRentSettings | undefined {
  const existing = state.company.autoRent;
  const maxRatePerQuarter =
    action.maxRatePerQuarter ??
    existing?.maxRatePerQuarter ??
    AUTO_RENT_DEFAULT_MAX_RATE;
  const maxGpus =
    action.maxGpus ?? existing?.maxGpus ?? AUTO_RENT_DEFAULT_MAX_GPUS;
  if (!Number.isFinite(maxRatePerQuarter) || maxRatePerQuarter < 0) {
    _warn(
      state,
      'setAutoRent rejected: maxRatePerQuarter must be a non-negative number',
    );
    return undefined;
  }
  if (!Number.isFinite(maxGpus) || maxGpus < 0) {
    _warn(state, 'setAutoRent rejected: maxGpus must be a non-negative number');
    return undefined;
  }
  return { enabled: action.enabled === true, maxRatePerQuarter, maxGpus };
}

/**
 * The GPUs this lab needs on the floor today: what its serving book will ask
 * for, with a day of slack, plus whatever its manual training reservations are
 * holding. The caller supplies the ruleset's actor-neutral demand forecast;
 * this function applies the same capacity law for player and rival.
 */
function _autoRentTargetFleet(state: GameState, servingGpus: number): number {
  const serving = Math.max(0, servingGpus) * AUTO_RENT_HEADROOM;
  const training = state.trainingRuns.reduce(
    (sum, run) => sum + (run.autoReserve ? 0 : _plannedManualHold(run)),
    0,
  );
  return serving + training;
}

/** Honour the auto-rent flag for one lab. Rents only what the fleet is short,
 * never from a pool quoting above the cap, never past the unit cap; releases
 * only what auto-rent itself added, and only once the fleet has real slack. */
function _applyAutoRentFor(state: GameState, servingGpus: number): void {
  const settings = state.company.autoRent;
  if (!settings?.enabled) {
    return;
  }
  const fleet = _fleetGpus(state);
  const target = _autoRentTargetFleet(state, servingGpus);
  const autoHeld = state.company.autoRentedGpus ?? 0;

  if (target > fleet) {
    const room = Math.max(0, settings.maxGpus - autoHeld);
    const wanted = Math.min(Math.ceil(target - fleet), room);
    if (wanted <= 0) {
      return;
    }
    const rented = _rentGpus(state, wanted, settings.maxRatePerQuarter);
    state.company.autoRentedGpus = autoHeld + rented;
    return;
  }

  if (autoHeld > 0 && fleet > target * AUTO_RENT_RELEASE_SLACK) {
    const excess = Math.min(autoHeld, Math.floor(fleet - target));
    if (excess > 0) {
      const released = _releaseGpus(state, excess);
      state.company.autoRentedGpus = Math.max(0, autoHeld - released);
    }
  }
}

/** The player's own auto-rent pass. Rivals run the identical function against
 * their shell inside `_advanceRivalAgents`. */
function _applyAutoRent(
  state: GameState,
  userEconomyEnabled: boolean,
  assignedCohortForecast?: ActorCohortRequestForecast,
): void {
  _applyAutoRentFor(
    state,
    _actorServingForecastGpus(
      state,
      userEconomyEnabled,
      assignedCohortForecast,
    ),
  );
}

// ---------------------------------------------------------------------------
// Rival GPU allocation sanity
// ---------------------------------------------------------------------------

/**
 * Ruleset-aware rival capacity forecast. Current rules use the shared cohort
 * projection. Legacy rivals retain their installed demand curve and the prior
 * settled request as a blackout-recovery floor.
 */
function _rivalServingForecastGpus(
  shell: GameState,
  rival: Rival,
  userEconomyEnabled: boolean,
  assignedCohortForecast?: ActorCohortRequestForecast,
): number {
  const actorForecast = _actorServingForecastGpus(
    shell,
    userEconomyEnabled,
    assignedCohortForecast,
  );
  if (userEconomyEnabled) return actorForecast;

  const settledRequest = _settledRequestedGpus(rival.lastDayStats);
  // Tagged legacy rules still use the installed model demand curve as their
  // authority. The settled book remains a floor for blackout recovery.
  return Math.max(actorForecast, settledRequest);
}

interface ActorCohortRequestForecast {
  readonly current: ReadonlyMap<string, Record<Segment, number>>;
  readonly prior: ReadonlyMap<string, Record<Segment, number>>;
}

/** One actor-neutral forecast law. Current demand reads completed D-1 activity;
 * the same cohorts projected from D-2 provide a one-day volatility floor. Both
 * inputs are already durable in the bounded activity buckets. */
function _actorServingForecastGpus(
  state: GameState,
  userEconomyEnabled: boolean,
  forecast?: ActorCohortRequestForecast,
): number {
  if (!userEconomyEnabled) return _servingHeadroomGpus(state);
  if (!forecast) return 0;
  return Math.max(
    _servingHeadroomGpus(state, forecast.current),
    _servingHeadroomGpus(state, forecast.prior),
  );
}

/** Exact request maps for the two completed activity buckets visible at tick
 * start. Cohorts keep one current actor/model assignment, so the older activity
 * floor cannot double-count a cohort across actors. */
function _assignedCohortForecastsByActor(
  userMarket: UserPopulationState,
  day: number,
  rules: UserEconomyRules,
): Map<string, ActorCohortRequestForecast> {
  const cohortById = new Map(
    userMarket.cohorts.map((cohort) => [cohort.id, cohort] as const),
  );
  const project = (
    projectionDay: number,
  ): Map<string, Map<string, Record<Segment, number>>> => {
    const projected = createCohortDemandModel(rules.demand).project({
      day: projectionDay,
      cohorts: userMarket.cohorts,
    });
    const requests = new Map<string, Map<string, Record<Segment, number>>>();
    for (const row of projected.rows) {
      const cohort = cohortById.get(row.cohortId);
      if (!cohort) continue;
      const actorRequests = requests.get(cohort.labId) ?? new Map();
      const modelRequest = actorRequests.get(cohort.modelId) ?? emptySegments();
      modelRequest[cohort.segmentId] += Math.max(0, row.requestedTokens);
      actorRequests.set(cohort.modelId, modelRequest);
      requests.set(cohort.labId, actorRequests);
    }
    return requests;
  };
  const current = project(day);
  const prior = project(day - 1);
  const forecasts = new Map<string, ActorCohortRequestForecast>();
  for (const actorId of new Set([...current.keys(), ...prior.keys()])) {
    forecasts.set(actorId, {
      current: current.get(actorId) ?? new Map(),
      prior: prior.get(actorId) ?? new Map(),
    });
  }
  return forecasts;
}

function _settledRequestedGpus(evidence: ActorDayStats | undefined): number {
  if (!evidence) {
    return 0;
  }
  const requested = evidence.gpusRequested;
  if (typeof requested === 'number' && Number.isFinite(requested)) {
    return Math.max(0, requested);
  }
  // A save written before `gpusRequested` existed. Fall back to the old
  // arithmetic, which is right whenever the lab served anything at all.
  const serviceLevel = Math.max(
    0.01,
    1 - Math.min(1, Math.max(0, evidence.degradation)),
  );
  return Math.max(0, evidence.gpusServing) / serviceLevel;
}

/**
 * Serve-first: stop a rival parking its cluster on a training run while paying
 * customers walk.
 *
 * A rival policy sizes its reservation as a fraction of the fleet at the moment
 * it opens a run (`reserveFraction`, up to 0.78 for the frontier doctrine) and
 * never revisits it, so a lab whose book grew afterwards drops requests with
 * GPUs sitting on a reservation the run finishes no sooner for holding. Bug
 * report, Jordan 2026-07-27, and again 2026-07-28: "cheapmind will spend all
 * their compute on training and just not serve anyone."
 *
 * The first fix covered manual holds only, and missed the case that was
 * actually happening: `selectRivalServiceResponse` turns runs AUTO-reserved
 * when serving is unprofitable — meaning "take only idle capacity", which is
 * protective — but the idle estimate was the broken one, so the protective act
 * handed the run the entire cluster. That half is fixed where it broke, in the
 * forecast `_planReservations` divides the fleet with; an auto run needs no
 * valve once "idle" means idle. This valve stays on manual holds, which are the
 * ones `_planReservations` is obliged to honour in full.
 *
 * The floor matters as much as the yield: a lab that stops training entirely to
 * chase today's tokens has lost the game on a longer clock, so
 * `RIVAL_TRAINING_HOLD_FLOOR_FRACTION` of the fleet is never taken away. Holds
 * only ever move *down* here — a safety valve on the policy's decision, not a
 * second policy quietly outbidding the first.
 */
function _enforceRivalServeFirst(
  shell: GameState,
  servingForecastGpus: number,
): void {
  const runs = shell.trainingRuns.filter((run) => !run.autoReserve);
  if (runs.length === 0 || servingForecastGpus <= 0) {
    return;
  }
  const fleet = _fleetGpus(shell);
  const allowed = Math.max(
    fleet * RIVAL_TRAINING_HOLD_FLOOR_FRACTION,
    fleet - servingForecastGpus,
  );
  const held = runs.reduce(
    (sum, run) => sum + Math.max(0, run.reservedGpus),
    0,
  );
  if (held <= allowed + 1e-9) {
    return;
  }
  const scale = allowed / held;
  for (const run of runs) {
    run.reservedGpus = Math.max(0, Math.floor(run.reservedGpus * scale));
  }
}

function _releaseRunRentals(
  state: GameState,
  run: TrainingRun,
  modelName: string,
): void {
  if (!run.rentedForRun) {
    return;
  }
  const released = _releaseGpus(state, run.rentedForRun);
  state.accrual.headlines.push(
    `Released ${released} rented GPUs after ${modelName}`,
  );
}

function _createTrainingModel(
  state: GameState,
  name: string,
  paramsB: number,
): ModelEntity {
  const segmentBias = _trainingSegmentBias(state);
  return {
    id: _nextModelId(state),
    name,
    status: 'training',
    stats: {
      capability: 0,
      knowledge: 0,
      alignment: 0,
      efficiency: 50,
      safety: 50,
    },
    paramsB,
    baseCapability: 0,
    investedPretrainCompute: 0,
    investedPosttrainCompute: 0,
    dataQuality: state.research.multipliers.dataQuality,
    algoEfficiency: state.research.multipliers.algoEfficiency,
    price: 0,
    demandBase: 0,
    demandMix: defaultDemandMix(),
    segmentBias,
    lifetime: { revenue: 0, cost: 0 },
  };
}

function _trainingSegmentBias(
  state: GameState,
): Partial<Record<Segment, number>> | undefined {
  const bias = _segmentKeys().reduce(
    (acc, segment) => ({ ...acc, [segment]: 1 }),
    {} as Record<Segment, number>,
  );
  let hasBias = false;

  for (const sourceId of state.dataSources) {
    const source = findDataSource(sourceId);
    if (!source?.segmentBias) {
      continue;
    }
    hasBias = true;
    for (const segment of _segmentKeys()) {
      bias[segment] *= source.segmentBias[segment] ?? 1;
    }
  }

  if (!hasBias) {
    return undefined;
  }

  return bias;
}

function _nextModelId(state: GameState): string {
  let counter = state.models.length + 1;
  let id = `model-${counter}`;
  while (state.models.some((model) => model.id === id)) {
    counter += 1;
    id = `model-${counter}`;
  }
  return id;
}

function _nextRunId(state: GameState, extraRuns: TrainingRun[] = []): string {
  const taken = (id: string) =>
    state.trainingRuns.some((run) => run.id === id) ||
    extraRuns.some((run) => run.id === id);
  let counter = state.trainingRuns.length + extraRuns.length + 1;
  let id = `run-${state.quarter}-${counter}`;
  while (taken(id)) {
    counter += 1;
    id = `run-${state.quarter}-${counter}`;
  }
  return id;
}

function _findModel(
  state: GameState,
  modelId: string,
): ModelEntity | undefined {
  return state.models.find((model) => model.id === modelId);
}

function _findServingModel(
  state: GameState,
  modelId: string,
): ModelEntity | undefined {
  return state.models.find(
    (model) => model.id === modelId && model.status === 'serving',
  );
}

function _servableModels(state: GameState): ModelEntity[] {
  return state.models.filter(
    (model) => model.status === 'serving' || model.status === 'openWeights',
  );
}

/** The player's side of the public boards. Delegates to `isBoardEligible` so
 * benchmark saturation and rival catch-up measure the same published frontier
 * the leaderboards do — and so a rival, whose own `capability` only moves when
 * it deploys, is racing the player on identical terms. */
function _benchmarkEligibleModels(state: GameState): ModelEntity[] {
  return state.models.filter(isBoardEligible);
}

function _maxBenchmarkCapability(state: GameState): number {
  const rivalMax = Math.max(
    0,
    ...benchmarkEligibleRivals(state.rivals).map((rival) => rival.capability),
  );
  const playerMax = Math.max(
    0,
    ..._benchmarkEligibleModels(state).map((model) => model.stats.capability),
  );
  return Math.max(rivalMax, playerMax);
}

function _bestPlayerCapability(state: GameState): number | undefined {
  const capabilities = _benchmarkEligibleModels(state).map(
    (model) => model.stats.capability,
  );
  return capabilities.length > 0 ? Math.max(...capabilities) : undefined;
}

function _rankHypeBonus(startRank: number, endRank: number): number {
  if (endRank >= startRank) {
    return 0;
  }
  return HYPE_RANK_BONUS[endRank - 1] ?? 0;
}

function _modelDemandMetric(modelId: string): string {
  return `model:${modelId}:demandBase`;
}

function _foldRamp(
  current: ModelEntity['demandRamp'],
  amount: number,
  days: number,
): ModelEntity['demandRamp'] {
  if (!current) {
    return { remaining: amount, day: 0, days };
  }
  return {
    remaining: current.remaining + amount,
    day: current.day,
    days: Math.max(current.days, days),
  };
}

function _isBadValueRelease(state: GameState, model: ModelEntity): boolean {
  const rivals = pricePerfEligibleRivals(state.rivals);
  if (rivals.length === 0 || model.price <= 0) {
    return false;
  }
  const value = model.stats.capability / model.price;
  return rivals.every(
    (rival) => rival.capability / Math.max(rival.price, 0.01) > value,
  );
}

/** The player's serving revenue booked since the quarter opened. The daily
 * mark and the quarter settlement read this one function, so the live
 * valuation cannot drift from the number the close settles on. */
function _quarterRevenueToDate(state: GameState): number {
  return _sumContributions(
    state.accrual.contributions.cash?.filter((contribution) =>
      contribution.source.startsWith('serving:'),
    ) ?? [],
  );
}

function _sourceTotal(
  state: GameState,
  metric: string,
  source: string,
): number {
  return (state.accrual.contributions[metric] ?? [])
    .filter((contribution) => contribution.source === source)
    .reduce((sum, contribution) => sum + contribution.amount, 0);
}

function _sourcePrefixTotal(
  state: GameState,
  metric: string,
  prefix: string,
): number {
  return (state.accrual.contributions[metric] ?? [])
    .filter((contribution) => contribution.source.startsWith(prefix))
    .reduce((sum, contribution) => sum + contribution.amount, 0);
}

function _sumContributions(contributions: Contribution[]): number {
  return contributions.reduce(
    (sum, contribution) => sum + contribution.amount,
    0,
  );
}

function _sumSegments(values: Record<Segment, number>): number {
  return _segmentKeys().reduce((sum, segment) => sum + values[segment], 0);
}

function _segmentKeys(): Segment[] {
  return Object.keys(SEGMENTS) as Segment[];
}

function _cloneState(
  state: GameState,
  options: { readonly shareUserMarket?: boolean } = {},
): GameState {
  return {
    ...state,
    company: _cloneCompany(state.company),
    models: state.models.map((model) => ({
      ...model,
      stats: { ...model.stats },
      demandMix: { ...model.demandMix },
      demandRamp: model.demandRamp ? { ...model.demandRamp } : undefined,
      segmentBias: model.segmentBias ? { ...model.segmentBias } : undefined,
      identity: model.identity ? structuredClone(model.identity) : undefined,
      demandExplanation: model.demandExplanation
        ? structuredClone(model.demandExplanation)
        : undefined,
      trainingRealization: model.trainingRealization
        ? structuredClone(model.trainingRealization)
        : undefined,
      lifetime: { ...model.lifetime },
    })),
    trainingRuns: state.trainingRuns.map((run) => _cloneTrainingRun(run)),
    research: _cloneResearchState(state.research),
    rivals: state.rivals.map((rival) =>
      normalizeRival(rival, state.quarter, state.dayOfQuarter),
    ),
    market: { ...state.market },
    gpuMarket: {
      ...state.gpuMarket,
      producer: {
        ...state.gpuMarket.producer,
        queue: state.gpuMarket.producer.queue.map((order) => ({ ...order })),
        orderedByQuarter: { ...state.gpuMarket.producer.orderedByQuarter },
      },
    },
    hyperscalers: state.hyperscalers.map((host) => ({
      ...host,
      pendingDeliveries: host.pendingDeliveries.map((delivery) => ({
        ...delivery,
      })),
    })),
    pendingGpuDeliveries: state.pendingGpuDeliveries.map((delivery) => ({
      ...delivery,
    })),
    dataSources: [...state.dataSources],
    userMarket: options.shareUserMarket
      ? state.userMarket
      : structuredClone(state.userMarket),
    dataEconomy: cloneDataEconomyState(state.dataEconomy),
    pendingOffer: state.pendingOffer ? { ...state.pendingOffer } : undefined,
    accrual: _cloneAccrual(state.accrual),
  };
}

function _cloneTrainingRun(run: TrainingRun): TrainingRun {
  return {
    ...run,
    plan: run.plan ? structuredClone(run.plan) : undefined,
    projection: run.projection ? structuredClone(run.projection) : undefined,
    datasetEvidence: run.datasetEvidence
      ? structuredClone(run.datasetEvidence)
      : undefined,
    allocation: run.allocation ? { ...run.allocation } : undefined,
    checkpointRecord: run.checkpointRecord
      ? structuredClone(run.checkpointRecord)
      : undefined,
    researchEffectTraces: run.researchEffectTraces
      ? structuredClone(run.researchEffectTraces)
      : undefined,
    researchUnlockTraces: run.researchUnlockTraces
      ? structuredClone(run.researchUnlockTraces)
      : undefined,
  };
}

/** `rentals` names which pool every rented rack came from, so it has to be
 * copied rather than shared: a rival shell writing into the player's map would
 * hand racks back to the wrong hyperscaler. */
function _cloneCompany(company: GameState['company']): GameState['company'] {
  return {
    ...company,
    rentals: company.rentals ? { ...company.rentals } : undefined,
    autoRent: company.autoRent ? { ...company.autoRent } : undefined,
    ...(company.talent ? { talent: structuredClone(company.talent) } : {}),
    ...(company.capital ? { capital: structuredClone(company.capital) } : {}),
    ...(company.incumbentFinance
      ? { incumbentFinance: structuredClone(company.incumbentFinance) }
      : {}),
  };
}

function _cloneResearchState(
  research: GameState['research'],
): GameState['research'] {
  return {
    ...research,
    queue: [...research.queue],
    progress: { ...research.progress },
    unlocked: [...research.unlocked],
    multipliers: { ...research.multipliers },
    ...(research.portfolio
      ? { portfolio: structuredClone(research.portfolio) }
      : {}),
  };
}

function _cloneAccrual(accrual: QuarterAccrual): QuarterAccrual {
  return {
    startValues: { ...accrual.startValues },
    contributions: Object.fromEntries(
      Object.entries(accrual.contributions).map(([metric, contributions]) => [
        metric,
        contributions.map((contribution) => ({ ...contribution })),
      ]),
    ),
    headlines: [...accrual.headlines],
    warnings: [...accrual.warnings],
  };
}
