import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ownershipBreakdown,
  totalAsConvertedShares,
} from '../../src/engine/company/capTable';
import { createFundingRoundSystem } from '../../src/engine/company/FundingRoundSystem';
import type {
  CapTable,
  CompanyCapitalState,
  FinanceSnapshot,
  FundingRoundOffer,
  FundingRoundPublication,
  FundingStage,
} from '../../src/engine/company/contracts';
import {
  V07_BASE_RULESET,
  V07_RULESET_ID,
} from '../../src/engine/core/rules';
import {
  setResearchProgramActive,
  setResearchProgramCashBudget,
  setResearchProgramComputeBudget,
  setResearchProgramRequestedTalent,
  startResearchProgram,
} from '../../src/engine/research/ResearchProgramActions';
import { createResearchProgramSystem } from '../../src/engine/research/ResearchProgramSystem';
import type { ResearchPortfolioState } from '../../src/engine/research/contracts';
import { V07_RESEARCH_PROGRAM_DEFINITIONS } from '../../src/engine/research/programCatalog';
import { createInitialState } from '../../src/engine/state';
import { startAggregateHire } from '../../src/engine/talent/TalentHiringSystem';
import {
  TALENT_DOMAINS,
  type AggregateTalentDomainState,
  type AggregateTalentState,
} from '../../src/engine/talent/contracts';
import type {
  Company,
  GameState,
  ResearchState,
} from '../../src/engine/types';
import {
  canonicalStateHash,
  createSaveEnvelope,
  migrateSave,
  SaveMigrationError,
} from '../../src/persistence/saveEnvelope';
import { SAVE_SCHEMA_VERSION } from '../../src/version';

type MutableRecord = Record<string, unknown>;

interface MutableEnvelope {
  schemaVersion: number;
  gameVersion: string;
  createdAtIso: string;
  state: MutableRecord;
  presentation: MutableRecord;
}

interface MutableActor {
  readonly id: string;
  readonly path: string;
  readonly company: MutableRecord;
  readonly research: MutableRecord;
}

interface CorruptionCase {
  readonly name: string;
  readonly path: string;
  readonly hint: RegExp;
  corrupt(envelope: MutableEnvelope): void;
}

const FIXTURE_URL = new URL(
  '../fixtures/saves/v0.6.0-alpha.1.json',
  import.meta.url,
);
const CREATED_AT = '2026-08-13T00:30:00.000Z';
const PROJECTED_TOTAL_COMMON_SHARES = 10_000_000;
const V07_FUNDING_SYSTEM = createFundingRoundSystem(
  V07_BASE_RULESET.finance.startupRounds.lifecycle,
);
const V07_RESEARCH_SYSTEM = createResearchProgramSystem();

const EMPTY_PORTFOLIO = {
  programs: [],
  effectFacts: [],
  nextProgramSequence: 1,
} as const;

const INERT_TALENT = {
  providerId: 'aggregate-v1',
  domains: TALENT_DOMAINS.map((domain) => ({
    domain,
    headcount: 0,
    quality: 1,
    capacityPerHead: 1,
    salaryPerHeadPerDay: 0,
  })),
  pendingHires: [],
  nextHireSequence: 1,
} as const;

const HISTORICAL_V07_OPENING_DOMAINS = [
  {
    domain: 'alignment',
    headcount: 3,
    quality: 1,
    capacityPerHead: 1,
    salaryPerHeadPerDay: 1_100,
  },
  {
    domain: 'architectures',
    headcount: 5,
    quality: 1.05,
    capacityPerHead: 1,
    salaryPerHeadPerDay: 1_400,
  },
  {
    domain: 'automation',
    headcount: 2,
    quality: 1,
    capacityPerHead: 1,
    salaryPerHeadPerDay: 1_200,
  },
  {
    domain: 'data',
    headcount: 4,
    quality: 1,
    capacityPerHead: 1,
    salaryPerHeadPerDay: 1_100,
  },
  {
    domain: 'efficiency',
    headcount: 3,
    quality: 1,
    capacityPerHead: 1,
    salaryPerHeadPerDay: 1_200,
  },
  {
    domain: 'systems',
    headcount: 4,
    quality: 1,
    capacityPerHead: 1,
    salaryPerHeadPerDay: 1_100,
  },
] as const satisfies readonly AggregateTalentDomainState[];

function fixture(): unknown {
  return JSON.parse(readFileSync(FIXTURE_URL, 'utf8')) as unknown;
}

function record(value: unknown, path: string): MutableRecord {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`Expected ${path} to be a record.`);
  }
  return value as MutableRecord;
}

function records(value: unknown, path: string): MutableRecord[] {
  if (!Array.isArray(value)) throw new Error(`Expected ${path} to be an array.`);
  value.forEach((entry, index) => record(entry, `${path}[${index}]`));
  return value as MutableRecord[];
}

function mutableActors(envelope: MutableEnvelope): MutableActor[] {
  const player: MutableActor = {
    id: 'player',
    path: 'state',
    company: record(envelope.state.company, 'state.company'),
    research: record(envelope.state.research, 'state.research'),
  };
  const rivals = records(envelope.state.rivals, 'state.rivals').map(
    (rival, index): MutableActor => ({
      id: String(rival.id),
      path: `state.rivals[${index}]`,
      company: record(rival.company, `state.rivals[${index}].company`),
      research: record(rival.research, `state.rivals[${index}].research`),
    }),
  );
  return [player, ...rivals];
}

function mutableActor(
  envelope: MutableEnvelope,
  actorId = 'player',
): MutableActor {
  const actor = mutableActors(envelope).find(({ id }) => id === actorId);
  if (!actor) throw new Error(`Missing actor ${actorId}.`);
  return actor;
}

function nestedRecord(
  source: MutableRecord,
  key: string,
  path: string,
): MutableRecord {
  return record(source[key], `${path}.${key}`);
}

function portfolio(actor: MutableActor): MutableRecord {
  return nestedRecord(actor.research, 'portfolio', `${actor.path}.research`);
}

function talent(actor: MutableActor): MutableRecord {
  return nestedRecord(actor.company, 'talent', `${actor.path}.company`);
}

function capital(actor: MutableActor): MutableRecord {
  return nestedRecord(actor.company, 'capital', `${actor.path}.company`);
}

function capTable(actor: MutableActor): MutableRecord {
  return nestedRecord(capital(actor), 'capTable', `${actor.path}.company.capital`);
}

function validProgram(overrides: MutableRecord = {}): MutableRecord {
  return {
    id: 'player-research-000001',
    definitionId: 'architecture-recipes',
    definitionVersion: 1,
    createdDay: 1,
    cashBudgetPerDay: 0,
    computeBudgetPerDay: 0,
    requestedTalentCapacity: 0,
    progress: 0,
    active: false,
    status: 'planned',
    ...overrides,
  };
}

function installProgram(
  envelope: MutableEnvelope,
  overrides: MutableRecord = {},
): MutableRecord {
  const actorPortfolio = portfolio(mutableActor(envelope));
  const program = validProgram(overrides);
  actorPortfolio.programs = [program];
  actorPortfolio.nextProgramSequence = 2;
  return program;
}

function installCompletedArchitectureProgram(
  envelope: MutableEnvelope,
): MutableRecord {
  const program = installProgram(envelope, {
    progress: 100,
    active: false,
    status: 'complete',
    completedDay: 10,
  });
  portfolio(mutableActor(envelope)).effectFacts = [
    {
      sourceProgramId: program.id,
      completedDay: 10,
      effect: {
        id: 'models.architecture-quality',
        operation: 'multiply',
        value: 1.1,
      },
    },
    {
      sourceProgramId: program.id,
      completedDay: 10,
      effect: {
        id: 'training.algorithmic-efficiency',
        operation: 'multiply',
        value: 1.15,
      },
    },
  ];
  return program;
}

function fundingOffer(
  table: CapTable,
  roundId: string,
  stage: FundingStage,
  id: string,
  investorId: string,
  expiresDay: number,
  milestoneDeadlineDay?: number,
): FundingRoundOffer {
  const preMoneyValuation = 40_000_000;
  return {
    id,
    investorId,
    preMoneyValuation,
    pricePerShare: preMoneyValuation / totalAsConvertedShares(table),
    preferredClassId: `${id}-preferred`,
    antiDilution: 'broad-based-weighted-average',
    liquidationPreference: {
      multiple: 1,
      participation: 'non-participating',
    },
    tranches: [
      ...(milestoneDeadlineDay === undefined
        ? []
        : [
            {
              id: `${id}-milestone`,
              investment: 6_000_000,
              condition: {
                kind: 'milestone' as const,
                milestone: {
                  metricId: 'mau',
                  comparator: 'at-least' as const,
                  threshold: 100_000,
                  deadlineDay: milestoneDeadlineDay,
                },
              },
            },
          ]),
      {
        id: `${id}-close`,
        investment: 4_000_000,
        condition: { kind: 'on-close' },
      },
    ],
    roundId,
    stage,
    governance: {
      founderSeats: 1,
      investorSeats: 1,
      independentSeats: 1,
      protectedDecisions: ['new-financing', 'sale'],
    },
    expiresDay,
  };
}

function fundingPublication(
  stage: FinanceSnapshot['stage'],
  publishedDay: number,
): FundingRoundPublication {
  return {
    publishedDay,
    snapshot: {
      stage,
      revenueRunRate: 2_000_000,
      grossMargin: 0.6,
      growth: 0.5,
      wau: 80_000,
      mau: 200_000,
      retention: 0.55,
      researchAssetValue: 5_000_000,
      frontierPosition: 0.75,
      risk: 0.2,
      cash: 3_000_000,
      recurringBurn: 100_000,
    },
    valuation: {
      before: 10_000_000,
      low: 30_000_000,
      base: 40_000_000,
      high: 50_000_000,
      contributions: [
        {
          source: 'revenue-run-rate',
          label: 'Revenue run rate',
          amount: 30_000_000,
        },
      ],
    },
  };
}

function installPreparingRound(envelope: MutableEnvelope): MutableRecord {
  const actor = mutableActor(envelope);
  const prepared = V07_FUNDING_SYSTEM.startFundingRound(
    capital(actor) as unknown as CompanyCapitalState,
    { openedDay: 10, closesDay: 40 },
  );
  actor.company.capital = structuredClone(prepared) as unknown as MutableRecord;
  return capital(actor);
}

function installOpenRound(envelope: MutableEnvelope): MutableRecord {
  const actor = mutableActor(envelope);
  const prepared = V07_FUNDING_SYSTEM.startFundingRound(
    capital(actor) as unknown as CompanyCapitalState,
    { openedDay: 10, closesDay: 40 },
  );
  const open = V07_FUNDING_SYSTEM.publishFundingOffers(
    prepared,
    [
      fundingOffer(
        prepared.capTable,
        'funding-round-0001',
        'series-a',
        'alpha-offer',
        'alpha-investor',
        30,
      ),
      fundingOffer(
        prepared.capTable,
        'funding-round-0001',
        'series-a',
        'zeta-offer',
        'zeta-investor',
        30,
      ),
    ],
    fundingPublication('founder', 11),
  );
  actor.company.capital = structuredClone(open) as unknown as MutableRecord;
  return capital(actor);
}

function installAcceptedRound(envelope: MutableEnvelope): MutableRecord {
  const actor = mutableActor(envelope);
  const open = installOpenRound(envelope) as unknown as CompanyCapitalState;
  const accepted = V07_FUNDING_SYSTEM.acceptFundingOffer(
    open,
    'alpha-offer',
    { day: 20, metrics: {} },
  ).state;
  actor.company.capital = structuredClone(accepted) as unknown as MutableRecord;
  actor.company.ownershipFraction = ownershipBreakdown(
    accepted.capTable,
  ).positions.find(({ holderId }) => holderId === 'founder')!.ownershipFraction;
  return capital(actor);
}

function installFailedRound(envelope: MutableEnvelope): MutableRecord {
  const actor = mutableActor(envelope);
  const open = installOpenRound(envelope) as unknown as CompanyCapitalState;
  actor.company.capital = structuredClone(
    V07_FUNDING_SYSTEM.expireFundingRound(open, 41),
  ) as unknown as MutableRecord;
  return capital(actor);
}

function researchContext(
  portfolio: Readonly<ResearchPortfolioState>,
  day: number,
) {
  return {
    portfolio,
    definitions: V07_RESEARCH_PROGRAM_DEFINITIONS,
    completedDefinitionIds: [],
    day,
    rules: V07_BASE_RULESET.research.fundedPrograms.settlement,
  } as const;
}

function configureResearchProgram(
  source: Readonly<ResearchPortfolioState>,
  programId: string,
  day: number,
  cashBudgetPerDay: number,
  computeBudgetPerDay: number,
  requestedTalentCapacity: number,
): ResearchPortfolioState {
  let portfolio = setResearchProgramCashBudget({
    ...researchContext(source, day),
    programId,
    cashBudgetPerDay,
  });
  portfolio = setResearchProgramComputeBudget({
    ...researchContext(portfolio, day),
    programId,
    computeBudgetPerDay,
  });
  portfolio = setResearchProgramRequestedTalent({
    ...researchContext(portfolio, day),
    programId,
    requestedTalentCapacity,
  });
  return setResearchProgramActive({
    ...researchContext(portfolio, day),
    programId,
    active: true,
  });
}

function populatedResearchPortfolio(): ResearchPortfolioState {
  let portfolio = startResearchProgram({
    ...researchContext(EMPTY_PORTFOLIO, 1),
    actorId: 'player',
    definitionId: 'architecture-recipes',
    definitionVersion: 1,
  });
  const architectureId = portfolio.programs[0]!.id;
  portfolio = configureResearchProgram(
    portfolio,
    architectureId,
    1,
    100_000,
    16,
    10,
  );
  for (let day = 2; day <= 101; day += 1) {
    portfolio = V07_RESEARCH_SYSTEM.settleDay({
      day,
      portfolio,
      definitions: V07_RESEARCH_PROGRAM_DEFINITIONS,
      availableCash: 100_000,
      resourceGrants: [
        {
          programId: architectureId,
          deliveredCompute: 16,
          assignedTalentCapacity: 10,
          talentQuality: 1,
        },
      ],
      rules: V07_BASE_RULESET.research.fundedPrograms.settlement,
    }).portfolio;
  }

  portfolio = startResearchProgram({
    ...researchContext(portfolio, 102),
    actorId: 'player',
    definitionId: 'data-synthetic-curricula',
    definitionVersion: 1,
  });
  const dataProgramId = portfolio.programs.find(
    ({ definitionId }) => definitionId === 'data-synthetic-curricula',
  )!.id;
  portfolio = configureResearchProgram(
    portfolio,
    dataProgramId,
    102,
    100_000,
    18,
    10,
  );
  return V07_RESEARCH_SYSTEM.settleDay({
    day: 103,
    portfolio,
    definitions: V07_RESEARCH_PROGRAM_DEFINITIONS,
    availableCash: 100_000,
    resourceGrants: [
      {
        programId: dataProgramId,
        deliveredCompute: 18,
        assignedTalentCapacity: 10,
        talentQuality: 1,
      },
    ],
    rules: V07_BASE_RULESET.research.fundedPrograms.settlement,
  }).portfolio;
}

function populatedCapital(
  source: CompanyCapitalState,
): CompanyCapitalState {
  const seriesAPreparing = V07_FUNDING_SYSTEM.startFundingRound(source, {
    openedDay: 10,
    closesDay: 40,
  });
  const seriesAOpen = V07_FUNDING_SYSTEM.publishFundingOffers(
    seriesAPreparing,
    [
      fundingOffer(
        seriesAPreparing.capTable,
        'funding-round-0001',
        'series-a',
        'alpha-offer',
        'alpha-investor',
        30,
        160,
      ),
      fundingOffer(
        seriesAPreparing.capTable,
        'funding-round-0001',
        'series-a',
        'zeta-offer',
        'zeta-investor',
        30,
      ),
    ],
    fundingPublication('founder', 11),
  );
  const accepted = V07_FUNDING_SYSTEM.acceptFundingOffer(
    seriesAOpen,
    'alpha-offer',
    { day: 20, metrics: {} },
  ).state;
  const seriesBPreparing = V07_FUNDING_SYSTEM.startFundingRound(accepted, {
    openedDay: 100,
    closesDay: 140,
  });
  return V07_FUNDING_SYSTEM.publishFundingOffers(
    seriesBPreparing,
    [
      fundingOffer(
        seriesBPreparing.capTable,
        'funding-round-0002',
        'series-b',
        'series-b-alpha',
        'series-b-investor-a',
        130,
      ),
      fundingOffer(
        seriesBPreparing.capTable,
        'funding-round-0002',
        'series-b',
        'series-b-zeta',
        'series-b-investor-z',
        130,
      ),
    ],
    fundingPublication('series-a', 101),
  );
}

function nativeV07Envelope(): MutableEnvelope {
  return structuredClone(
    createSaveEnvelope(
      createInitialState(75_005, { rulesetId: V07_RULESET_ID }),
      { activeTab: 'research' },
      CREATED_AT,
    ),
  ) as unknown as MutableEnvelope;
}

function stateActors(state: GameState): Array<{
  readonly id: string;
  readonly company: Company;
  readonly research: ResearchState;
}> {
  return [
    { id: 'player', company: state.company, research: state.research },
    ...state.rivals.map((rival) => ({
      id: rival.id,
      company: rival.company,
      research: rival.research,
    })),
  ];
}

function legacyProjection(state: GameState): unknown {
  const projected = structuredClone(state) as unknown as MutableRecord;
  const envelope = {
    schemaVersion: SAVE_SCHEMA_VERSION,
    gameVersion: '',
    createdAtIso: '',
    state: projected,
    presentation: {},
  } satisfies MutableEnvelope;
  for (const actor of mutableActors(envelope)) {
    delete actor.research.portfolio;
    delete actor.company.talent;
    delete actor.company.capital;
  }
  return projected;
}

function expectedCapital(ownershipFraction: number): unknown {
  const founderShares =
    PROJECTED_TOTAL_COMMON_SHARES * ownershipFraction;
  const legacyInvestorShares =
    PROJECTED_TOTAL_COMMON_SHARES - founderShares;
  return {
    stage: 'founder',
    capTable: {
      securityClasses: [{ id: 'common', kind: 'common' }],
      holdings: [
        {
          holderId: 'founder',
          securityClassId: 'common',
          shares: founderShares,
        },
        ...(legacyInvestorShares > 0
          ? [
              {
                holderId: 'legacy-investor',
                securityClassId: 'common',
                shares: legacyInvestorShares,
              },
            ]
          : []),
      ],
    },
    governance: {
      founderSeats: 1,
      investorSeats: 0,
      independentSeats: 0,
      protectedDecisions: [],
    },
    rounds: [],
    acceptedAgreements: [],
    nextRoundSequence: 1,
  };
}

const CORRUPTIONS: readonly CorruptionCase[] = [
  {
    name: 'one missing talent domain',
    path: 'state.company.talent.domains',
    hint: /talent|domain|complete|missing/i,
    corrupt(envelope) {
      const domains = records(
        talent(mutableActor(envelope)).domains,
        'state.company.talent.domains',
      );
      domains.pop();
    },
  },
  {
    name: 'a duplicate rival talent domain',
    path: 'state.rivals[0].company.talent.domains[1].domain',
    hint: /talent|domain|duplicate|unique/i,
    corrupt(envelope) {
      const rival = mutableActor(envelope, 'frontiermax');
      const domains = records(
        talent(rival).domains,
        'state.rivals[0].company.talent.domains',
      );
      domains[1]!.domain = domains[0]!.domain;
    },
  },
  {
    name: 'an unknown research definition reference',
    path: 'state.research.portfolio.programs[0].definitionId',
    hint: /research|definition|reference|unknown/i,
    corrupt(envelope) {
      installProgram(envelope, { definitionId: 'missing-definition' });
    },
  },
  {
    name: 'an orphan research effect fact',
    path: 'state.research.portfolio.effectFacts[0].sourceProgramId',
    hint: /effect|program|reference|unknown/i,
    corrupt(envelope) {
      portfolio(mutableActor(envelope)).effectFacts = [
        {
          sourceProgramId: 'missing-program',
          completedDay: 1,
          effect: {
            id: 'models.architecture-quality',
            operation: 'multiply',
            value: 1.1,
          },
        },
      ];
    },
  },
  {
    name: 'a stale research sequence',
    path: 'state.research.portfolio.nextProgramSequence',
    hint: /research|program|sequence|stale/i,
    corrupt(envelope) {
      installProgram(envelope);
      portfolio(mutableActor(envelope)).nextProgramSequence = 1;
    },
  },
  {
    name: 'a research sequence above the rules bound',
    path: 'state.research.portfolio.nextProgramSequence',
    hint: /research|program|sequence|maximum|bound/i,
    corrupt(envelope) {
      portfolio(mutableActor(envelope)).nextProgramSequence = 1_000_001;
    },
  },
  {
    name: 'a research effect fact whose day differs from its completed program',
    path: 'state.research.portfolio.effectFacts[0].completedDay',
    hint: /research|effect|completion|day|match/i,
    corrupt(envelope) {
      installCompletedArchitectureProgram(envelope);
      records(
        portfolio(mutableActor(envelope)).effectFacts,
        'state.research.portfolio.effectFacts',
      )[0]!.completedDay = 11;
    },
  },
  {
    name: 'an invalid research effect value',
    path: 'state.research.portfolio.effectFacts[0].effect.value',
    hint: /research|effect|value|finite|non.?negative/i,
    corrupt(envelope) {
      installCompletedArchitectureProgram(envelope);
      const fact = records(
        portfolio(mutableActor(envelope)).effectFacts,
        'state.research.portfolio.effectFacts',
      )[0]!;
      nestedRecord(
        fact,
        'effect',
        'state.research.portfolio.effectFacts[0]',
      ).value = -1;
    },
  },
  {
    name: 'a research cash budget above the rules bound',
    path: 'state.research.portfolio.programs[0].cashBudgetPerDay',
    hint: /research|cash|budget|maximum|bound/i,
    corrupt(envelope) {
      installProgram(envelope, { cashBudgetPerDay: 500_001 });
    },
  },
  {
    name: 'research progress above its definition bound',
    path: 'state.research.portfolio.programs[0].progress',
    hint: /research|progress|required|work|maximum|bound/i,
    corrupt(envelope) {
      installProgram(envelope, { progress: 101 });
    },
  },
  {
    name: 'a broken rival cap-table class reference',
    path: 'state.rivals[0].company.capital.capTable.holdings[0].securityClassId',
    hint: /capital|cap.?table|class|reference|unknown/i,
    corrupt(envelope) {
      const rival = mutableActor(envelope, 'frontiermax');
      records(
        capTable(rival).holdings,
        'state.rivals[0].company.capital.capTable.holdings',
      )[0]!.securityClassId = 'missing-class';
    },
  },
  {
    name: 'settled plus pending talent above the per-domain maximum',
    path: 'state.company.talent.pendingHires',
    hint: /talent|pending|headcount|domain|maximum|bound/i,
    corrupt(envelope) {
      const actorTalent = talent(mutableActor(envelope));
      const domains = records(
        actorTalent.domains,
        'state.company.talent.domains',
      );
      const architectures = domains.find(
        (domain) => domain.domain === 'architectures',
      );
      if (!architectures) throw new Error('Missing architectures talent.');
      architectures.headcount = 100;
      actorTalent.pendingHires = [
        {
          id: 'aggregate-hire-000001',
          domain: 'architectures',
          headcount: 1,
          arrivesDay: 31,
          recruitingCost: 250_000,
        },
      ];
      actorTalent.nextHireSequence = 2;
    },
  },
  {
    name: 'a funding round sequence stale against an existing round',
    path: 'state.company.capital.nextRoundSequence',
    hint: /capital|funding|round|sequence|stale|follow/i,
    corrupt(envelope) {
      installPreparingRound(envelope).nextRoundSequence = 1;
    },
  },
  {
    name: 'an active funding-round reference without an active round',
    path: 'state.company.capital.activeRoundId',
    hint: /capital|funding|active|round|reference/i,
    corrupt(envelope) {
      capital(mutableActor(envelope)).activeRoundId = 'funding-round-0001';
    },
  },
  {
    name: 'an accepted agreement that references another funding round',
    path: 'state.company.capital.acceptedAgreements[0].offer.roundId',
    hint: /capital|funding|agreement|round|reference|match/i,
    corrupt(envelope) {
      const actorCapital = installAcceptedRound(envelope);
      const agreement = records(
        actorCapital.acceptedAgreements,
        'state.company.capital.acceptedAgreements',
      )[0]!;
      nestedRecord(
        agreement,
        'offer',
        'state.company.capital.acceptedAgreements[0]',
      ).roundId = 'funding-round-0002';
    },
  },
  {
    name: 'a Series B company with no accepted Series A',
    path: 'state.company.capital',
    hint: /company stage.*founder|accepted round/i,
    corrupt(envelope) {
      capital(mutableActor(envelope)).stage = 'series-b';
    },
  },
  {
    name: 'an accepted Series B without an accepted Series A',
    path: 'state.company.capital',
    hint: /accepted funding stage history.*series-a.*series-b.*growth/i,
    corrupt(envelope) {
      const actorCapital = installAcceptedRound(envelope);
      actorCapital.stage = 'series-b';
      const round = records(
        actorCapital.rounds,
        'state.company.capital.rounds',
      )[0]!;
      round.stage = 'series-b';
      for (const publishedOffer of records(
        round.offers,
        'state.company.capital.rounds[0].offers',
      )) {
        publishedOffer.stage = 'series-b';
      }
      nestedRecord(
        nestedRecord(
          round,
          'publication',
          'state.company.capital.rounds[0]',
        ),
        'snapshot',
        'state.company.capital.rounds[0].publication',
      ).stage = 'series-a';
      const agreement = records(
        actorCapital.acceptedAgreements,
        'state.company.capital.acceptedAgreements',
      )[0]!;
      nestedRecord(
        agreement,
        'offer',
        'state.company.capital.acceptedAgreements[0]',
      ).stage = 'series-b';
    },
  },
  {
    name: 'a funding publication with a broken valuation trace',
    path: 'state.company.capital',
    hint: /valuation.*reconcile exactly/i,
    corrupt(envelope) {
      const actorCapital = installAcceptedRound(envelope);
      const round = records(
        actorCapital.rounds,
        'state.company.capital.rounds',
      )[0]!;
      const publication = nestedRecord(
        round,
        'publication',
        'state.company.capital.rounds[0]',
      );
      const valuation = nestedRecord(
        publication,
        'valuation',
        'state.company.capital.rounds[0].publication',
      );
      records(
        valuation.contributions,
        'state.company.capital.rounds[0].publication.valuation.contributions',
      )[0]!.amount = 29_999_999;
    },
  },
  {
    name: 'a non-positive capital share count',
    path: 'state.company.capital.capTable.holdings[0].shares',
    hint: /capital|cap.?table|shares|positive/i,
    corrupt(envelope) {
      records(
        capTable(mutableActor(envelope)).holdings,
        'state.company.capital.capTable.holdings',
      )[0]!.shares = 0;
    },
  },
  {
    name: 'a stale legacy ownership projection',
    path: 'state.company.ownershipFraction',
    hint: /ownership|projection|founder|cap.?table/i,
    corrupt(envelope) {
      mutableActor(envelope).company.ownershipFraction = 0.5;
    },
  },
];

describe('save schema 5 research, talent, and capital state', () => {
  it('rejects a schema-4 envelope relabeled as v0.7', () => {
    const source = fixture() as MutableEnvelope;
    source.state.rulesetId = V07_RULESET_ID;
    const before = structuredClone(source);
    let failure: unknown;

    try {
      migrateSave(source);
    } catch (error) {
      failure = error;
    }

    expect(source).toEqual(before);
    expect(failure).toBeInstanceOf(SaveMigrationError);
    expect((failure as Error).message).toContain('state.rulesetId');
    expect((failure as Error).message).toMatch(/schema.?4|v0\.7|ruleset/i);
  });

  it.each([
    {
      name: 'player research portfolio',
      actorId: 'player',
      target: 'research' as const,
      key: 'portfolio',
      path: 'state.research.portfolio',
    },
    {
      name: 'player talent state',
      actorId: 'player',
      target: 'company' as const,
      key: 'talent',
      path: 'state.company.talent',
    },
    {
      name: 'player capital state',
      actorId: 'player',
      target: 'company' as const,
      key: 'capital',
      path: 'state.company.capital',
    },
    {
      name: 'rival research portfolio',
      actorId: 'frontiermax',
      target: 'research' as const,
      key: 'portfolio',
      path: 'state.rivals[0].research.portfolio',
    },
  ])('rejects schema-4 $name instead of overwriting it', (testCase) => {
    const source = fixture() as MutableEnvelope;
    const actor = mutableActor(source, testCase.actorId);
    actor[testCase.target][testCase.key] = { unexpected: 'schema-five-data' };
    const before = structuredClone(source);
    let failure: unknown;

    try {
      migrateSave(source);
    } catch (error) {
      failure = error;
    }

    expect(source).toEqual(before);
    expect(failure).toBeInstanceOf(SaveMigrationError);
    expect((failure as Error).message).toContain(testCase.path);
    expect((failure as Error).message).toMatch(/schema.?4|already|present/i);
  });

  it('immutably and idempotently projects every schema-4 actor without changing legacy mechanics', () => {
    expect(SAVE_SCHEMA_VERSION).toBe(5);
    const source = fixture();
    const before = structuredClone(source);
    const sourceState = record(record(source, 'source').state, 'source.state');

    const migrated = migrateSave(source);

    expect(source).toEqual(before);
    expect(migrated.schemaVersion).toBe(5);
    expect(migrated.state.rulesetId).toBe('v0.6.0');
    expect(legacyProjection(migrated.state)).toEqual(sourceState);

    const actors = stateActors(migrated.state);
    expect(actors.map(({ id }) => id)).toEqual([
      'player',
      'frontiermax',
      'cheapmind',
      'openforge',
      'enterpriseai',
    ]);
    for (const actor of actors) {
      expect(actor.research.portfolio).toEqual(EMPTY_PORTFOLIO);
      expect(actor.company.talent).toEqual(INERT_TALENT);
      expect(actor.company.capital).toEqual(
        expectedCapital(actor.company.ownershipFraction),
      );
      if (!actor.company.capital) {
        throw new Error(`${actor.id} is missing projected capital.`);
      }
      const founder = ownershipBreakdown(
        actor.company.capital.capTable,
      ).positions.find(({ holderId }) => holderId === 'founder');
      expect(founder?.ownershipFraction).toBeCloseTo(
        actor.company.ownershipFraction,
        12,
      );
    }

    const migratedAgain = migrateSave(migrated);
    expect(migratedAgain).toEqual(migrated);
    expect(migratedAgain).not.toBe(migrated);
    expect(migratedAgain.state).not.toBe(migrated.state);
  });

  it('round-trips a native v0.7 state without changing its deterministic state hash', () => {
    const state = createInitialState(75_006, { rulesetId: V07_RULESET_ID });
    const before = structuredClone(state);
    const envelope = createSaveEnvelope(
      state,
      { activeTab: 'research' },
      CREATED_AT,
    );
    const serialized = JSON.parse(JSON.stringify(envelope)) as unknown;
    const serializedBefore = structuredClone(serialized);

    const restored = migrateSave(serialized);

    expect(envelope.schemaVersion).toBe(5);
    expect(state).toEqual(before);
    expect(serialized).toEqual(serializedBefore);
    expect(restored.state).toEqual(state);
    expect(restored.state).not.toBe(state);
    expect(canonicalStateHash(restored.state)).toBe(canonicalStateHash(state));
  });

  it('does not rewrite an existing schema-five v0.7 talent roster from its saved rules', () => {
    const envelope = nativeV07Envelope();
    for (const actor of mutableActors(envelope)) {
      talent(actor).domains = structuredClone(HISTORICAL_V07_OPENING_DOMAINS);
    }
    const before = structuredClone(envelope);

    const restored = migrateSave(envelope);

    expect(envelope).toEqual(before);
    for (const actor of stateActors(restored.state)) {
      expect(actor.company.talent?.domains).toEqual(
        HISTORICAL_V07_OPENING_DOMAINS,
      );
    }
  });

  it('round-trips valid nonempty v0.7 programs, hiring, and funding lifecycles exactly', () => {
    const state = createInitialState(75_007, { rulesetId: V07_RULESET_ID });
    state.quarter = 2;
    state.dayOfQuarter = 13;
    state.research.portfolio = populatedResearchPortfolio();
    state.company.talent = startAggregateHire({
      state: state.company.talent as AggregateTalentState,
      day: 103,
      domain: 'systems',
      headcount: 3,
      rules: V07_BASE_RULESET.talent.hiring,
    }).state;
    state.company.capital = populatedCapital(
      state.company.capital as CompanyCapitalState,
    );
    state.company.ownershipFraction = ownershipBreakdown(
      state.company.capital.capTable,
    ).positions.find(({ holderId }) => holderId === 'founder')!.ownershipFraction;
    const before = structuredClone(state);

    const envelope = createSaveEnvelope(
      state,
      { activeTab: 'research' },
      CREATED_AT,
    );
    const serialized = JSON.parse(JSON.stringify(envelope)) as unknown;
    const serializedBefore = structuredClone(serialized);
    const restored = migrateSave(serialized);

    expect(state).toEqual(before);
    expect(serialized).toEqual(serializedBefore);
    expect(restored.state).toEqual(state);
    expect(restored.state).not.toBe(state);
    expect(canonicalStateHash(restored.state)).toBe(canonicalStateHash(state));

    const restoredPortfolio = restored.state.research.portfolio!;
    expect(restoredPortfolio.programs).toHaveLength(2);
    expect(
      restoredPortfolio.programs.find(
        ({ definitionId }) => definitionId === 'architecture-recipes',
      ),
    ).toMatchObject({
      progress: 100,
      active: false,
      status: 'complete',
      completedDay: 101,
    });
    expect(restoredPortfolio.effectFacts).toHaveLength(2);
    expect(
      restoredPortfolio.programs.find(
        ({ definitionId }) => definitionId === 'data-synthetic-curricula',
      ),
    ).toMatchObject({
      progress: 1,
      active: true,
      status: 'active',
    });
    expect(restored.state.company.talent?.pendingHires).toEqual([
      {
        id: 'aggregate-hire-000001',
        domain: 'systems',
        headcount: 3,
        arrivesDay: 133,
        recruitingCost: 750_000,
      },
    ]);

    const restoredCapital = restored.state.company.capital!;
    expect(restoredCapital).toMatchObject({
      stage: 'series-a',
      activeRoundId: 'funding-round-0002',
      governance: {
        founderSeats: 1,
        investorSeats: 1,
        independentSeats: 1,
        protectedDecisions: ['new-financing', 'sale'],
      },
      nextRoundSequence: 3,
    });
    expect(restoredCapital.rounds).toMatchObject([
      {
        id: 'funding-round-0001',
        status: 'accepted',
        acceptedOfferId: 'alpha-offer',
        publication: fundingPublication('founder', 11),
      },
      {
        id: 'funding-round-0002',
        status: 'open',
        offers: [{ id: 'series-b-alpha' }, { id: 'series-b-zeta' }],
        publication: fundingPublication('series-a', 101),
      },
    ]);
    const agreement = restoredCapital.acceptedAgreements[0]!;
    expect(agreement.fundedTrancheIds).toEqual(['alpha-offer-close']);
    expect(agreement.cancelledTrancheIds).toEqual([]);
    const pendingMilestone = agreement.offer.tranches.find(
      ({ condition }) => condition.kind === 'milestone',
    );
    expect(pendingMilestone?.id).toBe('alpha-offer-milestone');
    expect(agreement.fundedTrancheIds).not.toContain(pendingMilestone?.id);
    expect(agreement.cancelledTrancheIds).not.toContain(pendingMilestone?.id);
  });

  it.each(CORRUPTIONS)('rejects $name with a useful path', (testCase) => {
    const source = nativeV07Envelope();
    testCase.corrupt(source);
    const before = structuredClone(source);
    let failure: unknown;

    try {
      migrateSave(source);
    } catch (error) {
      failure = error;
    }

    expect(source).toEqual(before);
    expect(failure).toBeInstanceOf(SaveMigrationError);
    expect((failure as Error).message).toContain(testCase.path);
    expect((failure as Error).message).toMatch(testCase.hint);
  });

  it.each([
    {
      status: 'preparing',
      chronology: 'opened day',
      currentDay: 9,
      expectedPath: 'state.company.capital.rounds[0].openedDay',
      install: installPreparingRound,
    },
    {
      status: 'open',
      chronology: 'opened day',
      currentDay: 9,
      expectedPath: 'state.company.capital.rounds[0].openedDay',
      install: installOpenRound,
    },
    {
      status: 'open',
      chronology: 'publication day',
      currentDay: 10,
      expectedPath: 'state.company.capital.rounds[0].publication.publishedDay',
      install: installOpenRound,
    },
    {
      status: 'accepted',
      chronology: 'opened day',
      currentDay: 9,
      expectedPath: 'state.company.capital.rounds[0].openedDay',
      install: installAcceptedRound,
    },
    {
      status: 'accepted',
      chronology: 'publication day',
      currentDay: 10,
      expectedPath: 'state.company.capital.rounds[0].publication.publishedDay',
      install: installAcceptedRound,
    },
    {
      status: 'failed',
      chronology: 'opened day',
      currentDay: 9,
      expectedPath: 'state.company.capital.rounds[0].openedDay',
      install: installFailedRound,
    },
    {
      status: 'failed',
      chronology: 'publication day',
      currentDay: 10,
      expectedPath: 'state.company.capital.rounds[0].publication.publishedDay',
      install: installFailedRound,
    },
  ])(
    'rejects a native $status round whose $chronology is after the current day',
    ({ currentDay, expectedPath, install }) => {
      const source = nativeV07Envelope();
      source.state.dayOfQuarter = currentDay;
      install(source);
      const before = structuredClone(source);
      let failure: unknown;

      try {
        migrateSave(source);
      } catch (error) {
        failure = error;
      }

      expect(source).toEqual(before);
      expect(failure).toBeInstanceOf(SaveMigrationError);
      expect((failure as Error).message).toContain(expectedPath);
      expect((failure as Error).message).toMatch(/after current day/i);
    },
  );
});
