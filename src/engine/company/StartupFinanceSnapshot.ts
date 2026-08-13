import type { FinanceSnapshot } from './contracts.js';
import { V07_RESEARCH_PROGRAM_DEFINITIONS } from '../research/programCatalog.js';
import type { ResearchProgramDefinition } from '../research/contracts.js';
import type {
  Company,
  GameState,
  ModelEntity,
  QuarterFinanceSummary,
  ResearchState,
} from '../types.js';
import type { UserPopulationState } from '../users/contracts.js';
import { isBoardEligible } from '../_market.js';

const QUARTERS_PER_YEAR = 4;
const DAYS_PER_QUARTER = 90;

export interface StartupFinanceActorFacts {
  readonly actorId: string;
  readonly company: Readonly<Company>;
  readonly models: readonly ModelEntity[];
  readonly research: Readonly<ResearchState>;
  readonly finance?: Readonly<QuarterFinanceSummary>;
  readonly userMarket: Readonly<UserPopulationState>;
  readonly marketFrontierCapability: number;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function actorSource(
  state: Readonly<GameState>,
  actorId: string,
): StartupFinanceActorFacts {
  if (actorId === 'player') {
    return {
      company: state.company,
      models: state.models,
      research: state.research,
      finance: state.lastClosedFinance,
      actorId,
      userMarket: state.userMarket,
      marketFrontierCapability: marketFrontierCapability(state),
    };
  }
  const rival = state.rivals.find(({ id }) => id === actorId);
  if (!rival) {
    throw new Error(`Startup finance snapshot references unknown actor ${actorId}.`);
  }
  return {
    company: rival.company,
    models: rival.models,
    research: rival.research,
    finance: rival.finance.lastClosed,
    actorId,
    userMarket: state.userMarket,
    marketFrontierCapability: marketFrontierCapability(state),
  };
}

function researchAssetValue(research: Readonly<ResearchState>): number {
  const definitions = new Map<string, Readonly<ResearchProgramDefinition>>(
    V07_RESEARCH_PROGRAM_DEFINITIONS.map((definition) => [
      `${definition.id}@${definition.version}`,
      definition,
    ] as const),
  );
  return (research.portfolio?.programs ?? []).reduce((total, program) => {
    const definition = definitions.get(
      `${program.definitionId}@${program.definitionVersion}`,
    );
    if (!definition) {
      throw new Error(
        `Startup finance snapshot cannot value ${program.definitionId}@${program.definitionVersion}.`,
      );
    }
    const progress = clamp(program.progress, 0, definition.requiredWork);
    return total + progress * definition.usefulCashPerDay;
  }, 0);
}

function bestCapability(models: readonly ModelEntity[]): number {
  return models.reduce(
    (best, model) =>
      isBoardEligible(model)
        ? Math.max(best, model.stats.capability)
        : best,
    0,
  );
}

function marketFrontierCapability(state: Readonly<GameState>): number {
  return Math.max(
    bestCapability(state.models),
    ...state.rivals.map((rival) => bestCapability(rival.models)),
  );
}

/**
 * Project one startup's public engine facts into the small valuation contract.
 * The policy receives no private rival state and cannot mutate this snapshot.
 */
export function buildStartupFinanceSnapshot(
  state: Readonly<GameState>,
  actorId: string,
): FinanceSnapshot {
  return buildStartupFinanceSnapshotFromActor(actorSource(state, actorId));
}

/** Project an actor shell with an explicitly supplied shared market view. */
export function buildStartupFinanceSnapshotFromActor(
  actor: StartupFinanceActorFacts,
): FinanceSnapshot {
  const capital = actor.company.capital;
  if (!capital) {
    throw new Error(
      `Startup finance snapshot requires capital state for ${actor.actorId}.`,
    );
  }
  const cohorts = actor.userMarket.cohorts.filter(
    ({ labId }) => labId === actor.actorId,
  );
  const users = cohorts.reduce((sum, cohort) => sum + cohort.users, 0);
  const wau = cohorts.reduce((sum, cohort) => sum + cohort.active7d, 0);
  const mau = cohorts.reduce((sum, cohort) => sum + cohort.active30d, 0);
  const revenue = actor.finance?.revenue ?? 0;
  const directCosts =
    (actor.finance?.rent ?? 0) + (actor.finance?.dataLicenses ?? 0);
  const frontier = actor.marketFrontierCapability;
  const actorCapability = bestCapability(actor.models);

  return Object.freeze({
    stage: capital.stage,
    revenueRunRate: revenue * QUARTERS_PER_YEAR,
    grossMargin:
      revenue > 0 ? clamp((revenue - directCosts) / revenue, 0, 1) : 0,
    growth: actor.company.momentum,
    wau,
    mau,
    retention: users > 0 ? clamp(mau / users, 0, 1) : 0,
    researchAssetValue: researchAssetValue(actor.research),
    frontierPosition:
      frontier > 0 ? clamp(actorCapability / frontier, 0, 1) : 0,
    risk: clamp((100 - actor.company.trust) / 100, 0, 1),
    cash: Math.max(0, actor.company.cash),
    recurringBurn: (actor.finance?.netBurn ?? 0) / DAYS_PER_QUARTER,
  });
}
