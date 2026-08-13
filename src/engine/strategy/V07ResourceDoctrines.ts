import type { RivalStrategy } from '../types.js';
import {
  FounderControlOfferSelector,
  ImmediateRunwayOfferSelector,
  type ActorResearchTalentFinanceDoctrine,
  type FundingOfferSelector,
} from './ActorResearchTalentFinancePolicy.js';

export type V07ResourceDoctrineId =
  | 'frontier'
  | 'cheap'
  | 'open'
  | 'enterprise'
  | 'consumer-flywheel'
  | 'mediocre';

export interface V07ResourcePolicyProfile {
  readonly doctrine: ActorResearchTalentFinanceDoctrine;
  readonly offerPreference: 'founder-control' | 'immediate-runway';
}

const FUNDING_TRIGGER = Object.freeze({
  earliestQuarterByStage: Object.freeze({
    founder: 1,
    'series-a': 4,
    'series-b': 8,
  }),
});

function doctrine(
  id: V07ResourceDoctrineId,
  programs: ActorResearchTalentFinanceDoctrine['programs'],
  publicIncumbent?: NonNullable<
    ActorResearchTalentFinanceDoctrine['funding']['publicIncumbent']
  >,
): ActorResearchTalentFinanceDoctrine {
  return Object.freeze({
    id: `v0.7-${id}`,
    programs: Object.freeze(programs.map((program) => Object.freeze(program))),
    funding:
      publicIncumbent === undefined
        ? FUNDING_TRIGGER
        : Object.freeze({
            ...FUNDING_TRIGGER,
            publicIncumbent: Object.freeze(publicIncumbent),
          }),
  });
}

export const V07_RESOURCE_POLICY_PROFILES: Readonly<
  Record<V07ResourceDoctrineId, V07ResourcePolicyProfile>
> = Object.freeze({
  frontier: Object.freeze({
    doctrine: doctrine(
      'frontier',
      [
        {
          definitionId: 'architecture-recipes',
          cashBudgetPerDay: 25_000,
          computeBudgetPerDay: 4,
          requestedTalentCapacity: 8,
        },
        {
          definitionId: 'automation-research',
          cashBudgetPerDay: 35_000,
          computeBudgetPerDay: 5,
          requestedTalentCapacity: 3,
        },
        {
          definitionId: 'alignment-control',
          cashBudgetPerDay: 20_000,
          computeBudgetPerDay: 2,
          requestedTalentCapacity: 2,
        },
        {
          definitionId: 'efficiency-inference',
          cashBudgetPerDay: 20_000,
          computeBudgetPerDay: 3,
          requestedTalentCapacity: 2,
        },
      ],
    ),
    offerPreference: 'founder-control',
  }),
  cheap: Object.freeze({
    doctrine: doctrine(
      'cheap',
      [
        {
          definitionId: 'architecture-recipes',
          cashBudgetPerDay: 25_000,
          computeBudgetPerDay: 4,
          requestedTalentCapacity: 7,
        },
        {
          definitionId: 'efficiency-inference',
          cashBudgetPerDay: 20_000,
          computeBudgetPerDay: 3,
          requestedTalentCapacity: 2,
        },
        {
          definitionId: 'automation-research',
          cashBudgetPerDay: 35_000,
          computeBudgetPerDay: 5,
          requestedTalentCapacity: 3,
        },
      ],
    ),
    offerPreference: 'immediate-runway',
  }),
  open: Object.freeze({
    doctrine: doctrine(
      'open',
      [
        {
          definitionId: 'data-synthetic-curricula',
          cashBudgetPerDay: 25_000,
          computeBudgetPerDay: 4,
          requestedTalentCapacity: 8,
        },
        {
          definitionId: 'architecture-recipes',
          cashBudgetPerDay: 25_000,
          computeBudgetPerDay: 4,
          requestedTalentCapacity: 6,
        },
        {
          definitionId: 'automation-research',
          cashBudgetPerDay: 35_000,
          computeBudgetPerDay: 5,
          requestedTalentCapacity: 3,
        },
      ],
    ),
    offerPreference: 'founder-control',
  }),
  enterprise: Object.freeze({
    doctrine: doctrine(
      'enterprise',
      [
        {
          definitionId: 'alignment-control',
          cashBudgetPerDay: 20_000,
          computeBudgetPerDay: 2,
          requestedTalentCapacity: 7,
        },
        {
          definitionId: 'architecture-recipes',
          cashBudgetPerDay: 25_000,
          computeBudgetPerDay: 4,
          requestedTalentCapacity: 2,
        },
        {
          definitionId: 'efficiency-inference',
          cashBudgetPerDay: 20_000,
          computeBudgetPerDay: 3,
          requestedTalentCapacity: 2,
        },
        {
          definitionId: 'systems-serving',
          cashBudgetPerDay: 30_000,
          computeBudgetPerDay: 4,
          requestedTalentCapacity: 3,
        },
      ],
      {
        reserveThreshold: 15_000_000,
        requestAmount: 60_000_000,
      },
    ),
    offerPreference: 'founder-control',
  }),
  'consumer-flywheel': Object.freeze({
    doctrine: doctrine(
      'consumer-flywheel',
      [
        {
          definitionId: 'data-synthetic-curricula',
          cashBudgetPerDay: 25_000,
          computeBudgetPerDay: 4,
          requestedTalentCapacity: 9,
        },
        {
          definitionId: 'architecture-recipes',
          cashBudgetPerDay: 25_000,
          computeBudgetPerDay: 4,
          requestedTalentCapacity: 6,
        },
        {
          definitionId: 'automation-research',
          cashBudgetPerDay: 35_000,
          computeBudgetPerDay: 5,
          requestedTalentCapacity: 3,
        },
      ],
    ),
    offerPreference: 'immediate-runway',
  }),
  mediocre: Object.freeze({
    doctrine: doctrine(
      'mediocre',
      [
        {
          definitionId: 'architecture-recipes',
          cashBudgetPerDay: 25_000,
          computeBudgetPerDay: 4,
          requestedTalentCapacity: 6,
        },
        {
          definitionId: 'data-synthetic-curricula',
          cashBudgetPerDay: 25_000,
          computeBudgetPerDay: 4,
          requestedTalentCapacity: 2,
        },
      ],
    ),
    offerPreference: 'immediate-runway',
  }),
});

const HARNESS_PROFILE_IDS: Readonly<Record<string, V07ResourceDoctrineId>> =
  Object.freeze({
    frontier: 'frontier',
    cheap: 'cheap',
    open: 'open',
    enterprise: 'enterprise',
    'privacy-enterprise': 'enterprise',
    'consumer-flywheel': 'consumer-flywheel',
    mediocre: 'mediocre',
  });

export function v07ResourceProfileForHarnessPolicy(
  policyId: string,
): V07ResourcePolicyProfile | undefined {
  const id = HARNESS_PROFILE_IDS[policyId];
  return id === undefined ? undefined : V07_RESOURCE_POLICY_PROFILES[id];
}

export function v07ResourceProfileForRival(
  strategy: RivalStrategy,
): V07ResourcePolicyProfile {
  return V07_RESOURCE_POLICY_PROFILES[strategy];
}

export function createV07FundingOfferSelector(
  profile: V07ResourcePolicyProfile,
): FundingOfferSelector {
  return profile.offerPreference === 'founder-control'
    ? new FounderControlOfferSelector()
    : new ImmediateRunwayOfferSelector();
}
