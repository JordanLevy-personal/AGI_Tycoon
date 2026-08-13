import type { RivalStrategy } from '../types.js';
import { V07_RESEARCH_PROGRAM_DEFINITIONS } from '../research/programCatalog.js';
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

function minimumResourceProgram(
  definitionId: string,
): ActorResearchTalentFinanceDoctrine['programs'][number] {
  const definition = V07_RESEARCH_PROGRAM_DEFINITIONS.find(
    (candidate) => candidate.id === definitionId,
  );
  if (!definition) {
    throw new Error(`Unknown v0.7 doctrine program ${definitionId}.`);
  }
  const resourceRatio = Math.min(
    definition.minimumCashPerDay / definition.usefulCashPerDay,
    definition.minimumComputePerDay / definition.usefulComputePerDay,
  );
  return Object.freeze({
    definitionId,
    cashBudgetPerDay: definition.minimumCashPerDay,
    computeBudgetPerDay: definition.minimumComputePerDay,
    requestedTalentCapacity: Math.max(
      definition.talent.minimumCapacity,
      definition.talent.usefulCapacity * resourceRatio,
    ),
  });
}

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
        minimumResourceProgram('architecture-recipes'),
        minimumResourceProgram('automation-research'),
        minimumResourceProgram('alignment-control'),
        minimumResourceProgram('efficiency-inference'),
      ],
    ),
    offerPreference: 'founder-control',
  }),
  cheap: Object.freeze({
    doctrine: doctrine(
      'cheap',
      [
        minimumResourceProgram('architecture-recipes'),
        minimumResourceProgram('efficiency-inference'),
        minimumResourceProgram('automation-research'),
      ],
    ),
    offerPreference: 'immediate-runway',
  }),
  open: Object.freeze({
    doctrine: doctrine(
      'open',
      [
        minimumResourceProgram('data-synthetic-curricula'),
        minimumResourceProgram('architecture-recipes'),
        minimumResourceProgram('automation-research'),
      ],
    ),
    offerPreference: 'founder-control',
  }),
  enterprise: Object.freeze({
    doctrine: doctrine(
      'enterprise',
      [
        minimumResourceProgram('alignment-control'),
        minimumResourceProgram('architecture-recipes'),
        minimumResourceProgram('efficiency-inference'),
        minimumResourceProgram('systems-serving'),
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
        minimumResourceProgram('data-synthetic-curricula'),
        minimumResourceProgram('architecture-recipes'),
        minimumResourceProgram('automation-research'),
      ],
    ),
    offerPreference: 'immediate-runway',
  }),
  mediocre: Object.freeze({
    doctrine: doctrine(
      'mediocre',
      [
        minimumResourceProgram('architecture-recipes'),
        minimumResourceProgram('data-synthetic-curricula'),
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
