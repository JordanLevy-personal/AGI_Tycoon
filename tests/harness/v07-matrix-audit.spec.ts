import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  renderAutoplayReport,
  type AutoplayRun,
} from '../../src/harness/autoplay';
import { autoplayArtifactName } from '../../src/harness/autoplayCli';
import {
  auditV07MatrixShardRoots,
  parseV07MatrixAuditCli,
  renderV07MatrixAudit,
  V07_MATRIX_AUDIT_HELP,
} from '../../scripts/v07-matrix-audit';
import {
  V07_CONTROL_POLICIES,
  V07_DIFFICULTIES,
  V07_MAINTAINED_POLICIES,
  V07_MATRIX_SEEDS,
  assertValidV07MatrixArtifact,
  type LoadedV07MatrixArtifact,
  validateV07MatrixArtifacts,
} from '../../scripts/v07-matrix-audit-core';

type MatrixDifficulty = (typeof V07_DIFFICULTIES)[number];

const temporaryDirectories: string[] = [];

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

const TARGET_CROWNS = {
  frontier: 'frontierLab',
  cheap: 'efficientUtility',
  open: 'openEcosystem',
  enterprise: 'trustedEnterprise',
  'privacy-enterprise': 'trustedEnterprise',
} as const;

const RIVALS = [
  { id: 'frontiermax', name: 'FrontierMax', strategy: 'frontier' },
  { id: 'cheapmind', name: 'CheapMind', strategy: 'cheap' },
  { id: 'openforge', name: 'OpenForge', strategy: 'open' },
  { id: 'enterpriseai', name: 'EnterpriseAI', strategy: 'enterprise' },
] as const;

const FUNDED_RESEARCH_POLICIES = new Set([
  'frontier',
  'cheap',
  'open',
  'enterprise',
  'privacy-enterprise',
]);

function releaseEvidence(
  policy: string,
  endingDay: number,
): Record<string, unknown> {
  const maintained = V07_MAINTAINED_POLICIES.includes(
    policy as (typeof V07_MAINTAINED_POLICIES)[number],
  );
  const fundedResearch = FUNDED_RESEARCH_POLICIES.has(policy);
  const playerByType: Record<string, number> =
    policy === 'do-nothing'
      ? {}
      : policy === 'starve-inference'
        ? { startPretrain: 1 }
        : {
            startFundingRound: 3,
            acceptFunding: 3,
            ...(fundedResearch ? { startResearchProgram: 1 } : {}),
          };
  const playerTotal = Object.values(playerByType).reduce(
    (sum, count) => sum + count,
    0,
  );
  const lastClosedQuarter = Math.floor(endingDay / 90);
  const openingHeadcount = {
    alignment: 2,
    architectures: 3,
    automation: 0,
    data: 3,
    efficiency: 0,
    systems: 0,
  } as const;
  const byDomain = Object.fromEntries(
    Object.entries(openingHeadcount).map(([domain, headcount]) => [
      domain,
      {
        openingHeadcount: headcount,
        finalHeadcount: headcount,
        hiresStarted: 0,
        hiresArrived: 0,
      },
    ]),
  );
  const salaryCash = endingDay * 9_700;
  return {
    schemaVersion: 1,
    rulesetId: 'v0.7.0',
    actions: {
      total: playerTotal,
      accepted: playerTotal,
      rejected: 0,
      byType: playerByType,
      rejectedByType: {},
      byActor:
        playerTotal === 0
          ? {}
          : {
              player: {
                total: playerTotal,
                accepted: playerTotal,
                rejected: 0,
                byType: playerByType,
                rejectedByType: {},
              },
            },
      rejections: [],
    },
    research: {
      programsStarted: fundedResearch ? 1 : 0,
      programsCompleted: fundedResearch ? 1 : 0,
      completionEffects: fundedResearch ? 2 : 0,
      cashRequested: fundedResearch ? 1_000_000 : 0,
      cashAllocated: fundedResearch ? 1_000_000 : 0,
      cashConsumed: fundedResearch ? 1_000_000 : 0,
      computeRequested: fundedResearch ? 100 : 0,
      computeAssigned: fundedResearch ? 100 : 0,
      computeConsumed: fundedResearch ? 100 : 0,
      talentRequested: fundedResearch ? 10 : 0,
      talentAssigned: fundedResearch ? 10 : 0,
      salaryCash,
      limitingDays: {},
      cashProtectionReasons: {},
    },
    talent: {
      openingHeadcount: 8,
      finalHeadcount: 8,
      hiresStarted: 0,
      hiresArrived: 0,
      recruitingCash: 0,
      salaryCash,
      assignedCapacity: 0,
      idleCapacity: 720,
      overcommittedCapacity: 0,
      byDomain,
    },
    finance: {
      startup: {
        roundsStarted: maintained ? 3 : 0,
        offersAccepted: maintained ? 3 : 0,
        tranchesFunded: maintained ? 1 : 0,
        tranchesCancelled: maintained ? 2 : 0,
        cashProceeds: maintained ? 25_000_000 : 0,
        finalStage: maintained ? 'growth' : 'founder',
        founderOwnership: maintained ? 0.62 : 1,
      },
      incumbent: {
        budgetRequests: 1,
        budgetApprovals: 1,
        commitmentsAccepted: 1,
        commitmentsRejected: 0,
        obligationsSettled: endingDay,
        operatingCash: 1,
        obligationCash: 1,
      },
      lastClosedByActor: Object.fromEntries(
        [
          { actorId: 'player', actorKind: 'player', labName: 'You' },
          ...RIVALS.map((rival) => ({
            actorId: rival.id,
            actorKind: 'rival',
            labName: rival.name,
            strategyId: rival.strategy,
          })),
        ].map((actor) => [
          actor.actorId,
          {
            ...actor,
            quarter: lastClosedQuarter,
            revenue: 4_000_000,
            opex: 2_100_000,
            research: 0,
            talent: 873_000,
            rent: 0,
            dataLicenses: 0,
            closedDay: lastClosedQuarter * 90,
            recurringCostsTotal: 2_973_000,
            realizedNet: 1_027_000,
            netBurn: 0,
            runwayQuarters: null,
            valuation: 100_000_000,
            cash: 10_000_000,
            ownershipFraction: maintained ? 0.62 : 1,
          },
        ]),
      ),
    },
    integrity: {
      rejectedActions: 0,
      traceMismatches: 0,
      nonFiniteValues: 0,
      duplicateLifecycleEvents: 0,
    },
  };
}

function controlEnding(
  difficultyId: MatrixDifficulty,
  policy: string,
): { primary: string; day: number } {
  if (policy === 'starve-inference') {
    return { primary: 'operatingCollapse', day: 540 };
  }
  return {
    primary: 'bankrupt',
    day:
      difficultyId === 'founder'
        ? 912
        : difficultyId === 'challenger'
          ? 772
          : 659,
  };
}

function fixtureRun(
  difficultyId: MatrixDifficulty,
  policy: string,
  seed: number,
): Record<string, unknown> {
  const target = TARGET_CROWNS[policy as keyof typeof TARGET_CROWNS];
  const control = V07_CONTROL_POLICIES.includes(
    policy as (typeof V07_CONTROL_POLICIES)[number],
  );
  const ending = control
    ? controlEnding(difficultyId, policy)
    : {
        primary: target !== undefined && seed <= 16 ? target : 'alsoRan',
        day: 1080,
      };
  const achieved =
    !control && target !== undefined && seed <= 16 ? [target] : [];
  const isPrivacy = policy === 'privacy-enterprise';
  const isFlywheel = policy === 'consumer-flywheel';
  const maintained = V07_MAINTAINED_POLICIES.includes(
    policy as (typeof V07_MAINTAINED_POLICIES)[number],
  );
  const cash = ending.primary === 'bankrupt' ? -1_000 - seed : 1_000_000 + seed;
  const closedQuarters = Math.floor(ending.day / 90);

  return {
    config: {
      days: 1080,
      eventsEnabled: false,
      rulesetId: 'v0.7.0',
      difficultyId,
    },
    seed,
    policy,
    ending: { primary: ending.primary, achieved },
    endingDay: ending.day,
    quarters: Array.from({ length: closedQuarters }, (_, index) => ({
      quarter: index + 1,
      day: (index + 1) * 90,
      cash,
      revenuePerDay: 40_000,
      netPerDay: 10_000,
      benchmarkRank: policy === 'frontier' ? 1 : 2,
      pricePerfRank: policy === 'cheap' ? 1 : 2,
      marketShareRequested: 0.1,
      marketShareServed: 0.09,
      bestCapability: 50,
      rivalCapabilities: { FrontierMax: 51 },
      benchLeaderLab: policy === 'frontier' ? 'player' : 'FrontierMax',
      segmentShareServed: {
        developers: 0.09,
        enterprise: 0.09,
        massMarket: 0.09,
      },
    })),
    final: {
      day: ending.day,
      quarter: Math.floor(ending.day / 90),
      cash,
      valuation: 100_000_000,
      trust: isPrivacy ? 80 : isFlywheel ? 50 : 60,
      hype: 50,
      ecosystem: 20,
      ownershipFraction: maintained ? 0.62 : 1,
      benchmarkRank: policy === 'frontier' ? 1 : 2,
      pricePerfRank: policy === 'cheap' ? 1 : 2,
      marketShareRequested: 0.1,
      marketShareServed: 0.09,
      bestCapability: 50,
      revenuePerDay: 40_000,
      netPerDay: 10_000,
      quartersAtRank1: policy === 'frontier' ? closedQuarters : 0,
      rivals: RIVALS.map((rival) => ({
        ...rival,
        capability: 50,
        price: 10,
        cash: 20_000_000,
        status: 'active',
      })),
    },
    compute: {
      spotPriceStart: 60_000,
      spotPricePeak: 70_000,
      spotPriceEnd: 65_000,
      maxLeadTimeDays: 30,
      minAvailableSupply: 100,
      shelfShortDays: 0,
      peakRentPerQuarter: 20_000,
      peakBacklogUnits: 10,
      productionStart: 100,
      productionEnd: 120,
      hyperscalerFleetStart: 700,
      hyperscalerFleetEnd: 800,
      peakHyperscalerUtilization: 0.8,
      playerOrders: 1,
      maxPlayerWaitDays: 20,
      scarcityByQuarter: Array.from(
        { length: Math.ceil(ending.day / 90) },
        (_, index) => ({
          quarter: index + 1,
          nonemptyShare: 0.5,
          medianBacklogUnits: 10,
          medianQuoteDays: 5,
          medianQueueLength: 1,
        }),
      ),
      rivalOrders: [],
    },
    rivalOperations: RIVALS.map((rival) => ({
      lab: rival.name,
      strategy: rival.strategy,
      daysWithDemand: 0,
      daysZeroServed: 0,
      daysBelowServeFloor: 0,
      daysBelowFloorWithHealthyCash: 0,
      meanServedShare: 1,
      peakAutoRentedGpus: 0,
      meanAutoRentedGpus: 0,
      daysAutoRenting: 0,
      peakRentedGpus: 0,
      ownedGpusStart: 100,
      ownedGpusEnd: 100,
      ordersPlaced: 0,
      unitsOrdered: 0,
      modelParamsB: [10],
      meanNetPerDay: 1_000,
      endPrice: 10,
    })),
    userData: {
      retention: isPrivacy
        ? 'zero-retention'
        : isFlywheel
          ? 'standard-retention'
          : 'opt-in-retention',
      users: 100 + seed,
      activeToday: 20,
      active7d: 60,
      active30d: 90,
      acquiredUsers: 100,
      switchedInUsers: 10,
      switchedOutUsers: 2,
      churnedUsers: 3,
      corpusTokensB: isPrivacy ? 10 + seed : isFlywheel ? 20 + seed : 15 + seed,
      usableCorpusTokensB: isPrivacy ? 8 + seed : isFlywheel ? 18 + seed : 12 + seed,
      usableCorpusQuality: 0.8,
      collapseRisk: 0.01,
      retainedUserTokensB: isPrivacy ? 1 : isFlywheel ? 2 : 1.5,
      syntheticComputeConsumed: isFlywheel ? 10 : 0,
      syntheticCashConsumed: isFlywheel ? 100 : 0,
      syntheticOutputTokensB: isFlywheel ? 3 : 0,
    },
    anomalies: [],
    releaseEvidence: releaseEvidence(policy, ending.day),
  };
}

function matrixArtifacts(): LoadedV07MatrixArtifact[] {
  const policies = [...V07_MAINTAINED_POLICIES, ...V07_CONTROL_POLICIES];
  return V07_DIFFICULTIES.flatMap((difficultyId) =>
    policies.flatMap((policy) =>
      V07_MATRIX_SEEDS.map((seed) => {
        const fileName = autoplayArtifactName(difficultyId, policy, seed);
        return {
          sourcePath: `/selected/${fileName}`,
          fileName,
          value: fixtureRun(difficultyId, policy, seed),
        };
      }),
    ),
  );
}

function object(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('fixture value is not an object');
  }
  return value as Record<string, unknown>;
}

function array(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error('fixture value is not an array');
  return value;
}

function mutateRun(
  artifacts: LoadedV07MatrixArtifact[],
  policy: string,
  seed: number,
  difficultyId: MatrixDifficulty,
  mutate: (run: Record<string, unknown>) => void,
): void {
  const index = artifacts.findIndex((artifact) => {
    const run = object(artifact.value);
    return (
      run.policy === policy &&
      run.seed === seed &&
      object(run.config).difficultyId === difficultyId
    );
  });
  if (index < 0) throw new Error('fixture artifact not found');
  const artifact = artifacts[index]!;
  const run = structuredClone(object(artifact.value));
  mutate(run);
  artifacts[index] = { ...artifact, value: run };
}

function setEnding(
  run: Record<string, unknown>,
  primary: string,
  achieved: string[],
): void {
  const ending = object(run.ending);
  ending.primary = primary;
  ending.achieved = achieved;
}

function writeFourShardRoots(): string[] {
  const root = mkdtempSync(join(tmpdir(), 'agi-v07-matrix-audit-'));
  temporaryDirectories.push(root);
  const seedRanges = [
    [1, 5],
    [6, 10],
    [11, 15],
    [16, 20],
  ] as const;
  const shardRoots = seedRanges.map(([first, last]) =>
    join(
      root,
      `v0.7.0-alpha.1-seeds${first}-${last}-final`,
      'ruleset-v0.7.0',
    ),
  );
  for (const shardRoot of shardRoots) {
    mkdirSync(shardRoot, { recursive: true });
  }
  const artifacts = matrixArtifacts();
  for (const policy of ['mediocre', 'privacy-enterprise'] as const) {
    mutateRun(artifacts, policy, 1, 'founder', (run) => {
      const rival = object(array(object(run.final).rivals)[0]);
      rival.status = 'exited';
      rival.exitDay = 900;
    });
  }
  for (const artifact of artifacts) {
    const run = object(artifact.value);
    const shardIndex = Math.floor(((run.seed as number) - 1) / 5);
    writeFileSync(
      join(shardRoots[shardIndex]!, artifact.fileName),
      `${JSON.stringify(run, null, 2)}\n`,
    );
  }
  for (const [shardIndex, shardRoot] of shardRoots.entries()) {
    const [first, last] = seedRanges[shardIndex]!;
    const matrixPolicyOrder = [
      ...V07_MAINTAINED_POLICIES,
      ...V07_CONTROL_POLICIES,
    ] as readonly string[];
    const runs = artifacts
      .filter((artifact) => {
        const seed = object(artifact.value).seed as number;
        return seed >= first && seed <= last;
      })
      .sort((left, right) => {
        const leftRun = object(left.value);
        const rightRun = object(right.value);
        const leftConfig = object(leftRun.config);
        const rightConfig = object(rightRun.config);
        return (
          V07_DIFFICULTIES.indexOf(
            leftConfig.difficultyId as MatrixDifficulty,
          ) -
            V07_DIFFICULTIES.indexOf(
              rightConfig.difficultyId as MatrixDifficulty,
            ) ||
          matrixPolicyOrder.indexOf(leftRun.policy as string) -
            matrixPolicyOrder.indexOf(rightRun.policy as string) ||
          (leftRun.seed as number) - (rightRun.seed as number)
        );
      })
      .map((artifact) => artifact.value as AutoplayRun);
    writeFileSync(
      join(shardRoot, 'report.md'),
      renderAutoplayReport(runs, {
        runstamp: `v0.7.0-alpha.1-seeds${first}-${last}-final`,
      }),
    );
  }
  return shardRoots;
}

function sha256(content: string | Buffer): string {
  return createHash('sha256').update(content).digest('hex');
}

function canonicalArtifactManifest(shardRoot: string): string {
  const difficultyOrder = new Map(
    V07_DIFFICULTIES.map((difficulty, index) => [difficulty, index]),
  );
  const policies = [...V07_MAINTAINED_POLICIES, ...V07_CONTROL_POLICIES];
  const policyOrder = new Map(policies.map((policy, index) => [policy, index]));
  return readdirSync(shardRoot)
    .filter((fileName) => fileName.endsWith('.json'))
    .map((fileName) => {
      const bytes = readFileSync(join(shardRoot, fileName));
      const run = object(JSON.parse(bytes.toString('utf8')) as unknown);
      const config = object(run.config);
      return {
        seed: run.seed as number,
        difficultyId: config.difficultyId as MatrixDifficulty,
        policy: run.policy as string,
        relativePath: fileName,
        sha256: sha256(bytes),
      };
    })
    .sort(
      (left, right) =>
        left.seed - right.seed ||
        difficultyOrder.get(left.difficultyId)! -
          difficultyOrder.get(right.difficultyId)! ||
        policyOrder.get(left.policy)! - policyOrder.get(right.policy)! ||
        left.relativePath.localeCompare(right.relativePath),
    )
    .map((identity) => JSON.stringify(identity))
    .join('\n') + '\n';
}

describe('v0.7 final matrix audit', () => {
  it('validates one real-shaped artifact without requiring the complete matrix', () => {
    const [artifact] = matrixArtifacts();

    expect(() => assertValidV07MatrixArtifact(artifact!)).not.toThrow();
  });

  it('validates the exact 540-cell matrix and reports the release thresholds', () => {
    const result = validateV07MatrixArtifacts(matrixArtifacts());

    expect(result.runs).toHaveLength(540);
    expect(result.maintained).toHaveLength(420);
    expect(result.controls).toHaveLength(120);
    expect(result.audit.counts).toEqual({
      total: 540,
      maintained: 420,
      controls: 120,
    });
    expect(result.audit.crownMembership.frontier).toEqual({
      target: 'frontierLab',
      achieved: 48,
      total: 60,
      rate: 0.8,
      byDifficulty: {
        founder: { achieved: 16, total: 20, rate: 0.8 },
        challenger: { achieved: 16, total: 20, rate: 0.8 },
        frontier: { achieved: 16, total: 20, rate: 0.8 },
      },
    });
    expect(result.audit.mediocre).toEqual({
      survivingCells: 60,
      crownlessCells: 60,
    });
    expect(result.audit.consumerFlywheel).toEqual({
      survivingCells: 60,
      requiredCrown: null,
    });
    expect(result.audit.privacyFlywheel.pairedCells).toBe(60);
    expect(result.audit.controls.byPolicy['starve-inference'].founder).toMatchObject({
      cells: 20,
      primaryCounts: { operatingCollapse: 20 },
      minimumEndingDay: 540,
      maximumEndingDay: 540,
    });
    expect(result.audit.controls.byPolicy['do-nothing']).toMatchObject({
      founder: { minimumEndingDay: 912, maximumEndingDay: 912 },
      challenger: { minimumEndingDay: 772, maximumEndingDay: 772 },
      frontier: { minimumEndingDay: 659, maximumEndingDay: 659 },
    });
    expect(result.audit.integrity).toEqual({
      anomalousRuns: 0,
      rejectedActions: 0,
      traceMismatches: 0,
      nonFiniteValues: 0,
      duplicateLifecycleEvents: 0,
    });
  });

  it('rejects missing, duplicate, and misnamed Cartesian cells', () => {
    const missing = matrixArtifacts();
    missing.pop();
    expect(() => validateV07MatrixArtifacts(missing)).toThrow(/missing 1/i);

    const duplicate = matrixArtifacts();
    duplicate.push({
      ...duplicate[0]!,
      sourcePath: '/other/founder-frontier-seed1.json',
    });
    expect(() => validateV07MatrixArtifacts(duplicate)).toThrow(/duplicate/i);

    const misnamed = matrixArtifacts();
    misnamed[0] = {
      ...misnamed[0]!,
      sourcePath: '/selected/not-canonical.json',
      fileName: 'not-canonical.json',
    };
    expect(() => validateV07MatrixArtifacts(misnamed)).toThrow(/filename/i);
  });

  it('requires the exact v0.7, events-off, 1080-day configuration', () => {
    const wrongRules = matrixArtifacts();
    mutateRun(wrongRules, 'frontier', 1, 'founder', (run) => {
      object(run.config).rulesetId = 'v0.6.0';
    });
    expect(() => validateV07MatrixArtifacts(wrongRules)).toThrow(/ruleset/i);

    const events = matrixArtifacts();
    mutateRun(events, 'frontier', 1, 'founder', (run) => {
      object(run.config).eventsEnabled = true;
    });
    expect(() => validateV07MatrixArtifacts(events)).toThrow(/event/i);

    const short = matrixArtifacts();
    mutateRun(short, 'frontier', 1, 'founder', (run) => {
      object(run.config).days = 1079;
    });
    expect(() => validateV07MatrixArtifacts(short)).toThrow(/1080/i);
  });

  it('enforces both the 48-of-60 overall and 12-of-20 difficulty crown floors', () => {
    const overall = matrixArtifacts();
    mutateRun(overall, 'frontier', 16, 'founder', (run) => {
      setEnding(run, 'alsoRan', []);
    });
    expect(() => validateV07MatrixArtifacts(overall)).toThrow(/48\/60.*47\/60/i);

    const difficulty = matrixArtifacts();
    for (const seed of [12, 13, 14, 15, 16]) {
      mutateRun(difficulty, 'frontier', seed, 'founder', (run) => {
        setEnding(run, 'alsoRan', []);
      });
    }
    expect(() => validateV07MatrixArtifacts(difficulty)).toThrow(
      /12\/20 founder.*11\/20/i,
    );
  });

  it('keeps Cheap separate from frontier and mediocre solvent and crownless', () => {
    const cheap = matrixArtifacts();
    mutateRun(cheap, 'cheap', 1, 'founder', (run) => {
      setEnding(run, 'efficientUtility', ['efficientUtility', 'frontierLab']);
    });
    expect(() => validateV07MatrixArtifacts(cheap)).toThrow(/cheap.*frontier/i);

    const mediocre = matrixArtifacts();
    mutateRun(mediocre, 'mediocre', 1, 'founder', (run) => {
      setEnding(run, 'efficientUtility', ['efficientUtility']);
    });
    expect(() => validateV07MatrixArtifacts(mediocre)).toThrow(
      /mediocre.*crownless/i,
    );

    const insolvent = matrixArtifacts();
    mutateRun(insolvent, 'mediocre', 1, 'founder', (run) => {
      object(run.final).cash = 0;
    });
    expect(() => validateV07MatrixArtifacts(insolvent)).toThrow(/positive cash/i);
  });

  it('keeps the consumer flywheel solvent without requiring a crown', () => {
    const artifacts = matrixArtifacts();
    const result = validateV07MatrixArtifacts(artifacts);
    expect(result.audit.consumerFlywheel).toEqual({
      survivingCells: 60,
      requiredCrown: null,
    });
    expect(
      result.maintained
        .filter((run) => run.policy === 'consumer-flywheel')
        .every((run) => array(object(run.ending).achieved).length === 0),
    ).toBe(true);

    const insolvent = matrixArtifacts();
    mutateRun(insolvent, 'consumer-flywheel', 1, 'founder', (run) => {
      object(run.final).cash = 0;
    });
    expect(() => validateV07MatrixArtifacts(insolvent)).toThrow(/positive cash/i);
  });

  it.each([
    ['privacy retention', 'privacy-enterprise', (run: Record<string, unknown>) => {
      object(run.userData).retention = 'standard-retention';
    }, /privacy-enterprise.*zero-retention/i],
    ['flywheel retention', 'consumer-flywheel', (run: Record<string, unknown>) => {
      object(run.userData).retention = 'zero-retention';
    }, /consumer-flywheel.*standard-retention/i],
    ['matched corpus', 'consumer-flywheel', (run: Record<string, unknown>) => {
      object(run.userData).corpusTokensB = 11;
    }, /corpus.*privacy/i],
    ['retained data', 'consumer-flywheel', (run: Record<string, unknown>) => {
      object(run.userData).retainedUserTokensB = 1;
    }, /retained user data.*privacy/i],
    ['synthetic settlement', 'consumer-flywheel', (run: Record<string, unknown>) => {
      object(run.userData).syntheticCashConsumed = 0;
    }, /synthetic compute, cash, and output/i],
    ['matched synthetic output', 'privacy-enterprise', (run: Record<string, unknown>) => {
      object(run.userData).syntheticOutputTokensB = 3;
    }, /synthetic.*exceed.*privacy/i],
    ['matched trust', 'consumer-flywheel', (run: Record<string, unknown>) => {
      object(run.final).trust = 80;
    }, /privacy trust.*flywheel trust/i],
  ])('rejects a broken privacy/flywheel %s contract', (_name, policy, mutate, error) => {
    const artifacts = matrixArtifacts();
    mutateRun(artifacts, policy, 1, 'founder', mutate);
    expect(() => validateV07MatrixArtifacts(artifacts)).toThrow(error);
  });

  it('accepts control outcome observations but rejects control crowns', () => {
    const varied = matrixArtifacts();
    mutateRun(varied, 'do-nothing', 1, 'founder', (run) => {
      run.endingDay = 900;
      object(run.ending).primary = 'bankrupt';
      object(run.final).day = 900;
      object(run.final).quarter = 10;
      run.quarters = array(run.quarters).slice(0, 10);
      object(run.compute).scarcityByQuarter = array(
        object(run.compute).scarcityByQuarter,
      ).slice(0, 10);
      const evidence = object(run.releaseEvidence);
      object(object(evidence.finance).incumbent).obligationsSettled = 900;
      for (const book of Object.values(
        object(object(evidence.finance).lastClosedByActor),
      )) {
        object(book).quarter = 10;
        object(book).closedDay = 900;
      }
    });
    const result = validateV07MatrixArtifacts(varied);
    expect(result.audit.controls.byPolicy['do-nothing'].founder).toMatchObject({
      minimumEndingDay: 900,
      maximumEndingDay: 912,
    });

    const crowned = matrixArtifacts();
    mutateRun(crowned, 'do-nothing', 1, 'founder', (run) => {
      setEnding(run, 'efficientUtility', ['efficientUtility']);
      object(run.final).cash = 1;
    });
    expect(() => validateV07MatrixArtifacts(crowned)).toThrow(
      /day 1080|control.*empty achieved crown/i,
    );

    const wrongFamily = matrixArtifacts();
    mutateRun(wrongFamily, 'starve-inference', 1, 'founder', (run) => {
      object(run.ending).primary = 'bankrupt';
      object(run.final).cash = -1;
    });
    expect(() => validateV07MatrixArtifacts(wrongFamily)).toThrow(
      /starve-inference.*operatingCollapse/i,
    );

    const wrongGradient = matrixArtifacts();
    mutateRun(wrongGradient, 'do-nothing', 1, 'challenger', (run) => {
      run.endingDay = 650;
      object(run.final).day = 650;
      object(run.final).quarter = 7;
      run.quarters = array(run.quarters).slice(0, 7);
      object(run.compute).scarcityByQuarter = array(
        object(run.compute).scarcityByQuarter,
      ).slice(0, 8);
      const evidence = object(run.releaseEvidence);
      object(object(evidence.finance).incumbent).obligationsSettled = 650;
      for (const book of Object.values(
        object(object(evidence.finance).lastClosedByActor),
      )) {
        object(book).quarter = 7;
        object(book).closedDay = 630;
      }
    });
    expect(() => validateV07MatrixArtifacts(wrongGradient)).toThrow(
      /Founder.*Challenger.*Frontier/i,
    );
  });

  it('rejects anomalies and missing or malformed release evidence', () => {
    const anomalous = matrixArtifacts();
    mutateRun(anomalous, 'frontier', 1, 'founder', (run) => {
      run.anomalies = [{ day: 1, detector: 'fixture', summary: 'fixture' }];
    });
    expect(() => validateV07MatrixArtifacts(anomalous)).toThrow(/anomal/i);

    const missing = matrixArtifacts();
    mutateRun(missing, 'frontier', 1, 'founder', (run) => {
      delete run.releaseEvidence;
    });
    expect(() => validateV07MatrixArtifacts(missing)).toThrow(/releaseEvidence/i);

    const incomplete = matrixArtifacts();
    mutateRun(incomplete, 'frontier', 1, 'founder', (run) => {
      delete object(object(run.releaseEvidence).research).programsCompleted;
    });
    expect(() => validateV07MatrixArtifacts(incomplete)).toThrow(
      /research.programsCompleted.*number/i,
    );
  });

  it('requires canonical action counts and actor identity reconciliation', () => {
    const wrongTypeTotal = matrixArtifacts();
    mutateRun(wrongTypeTotal, 'frontier', 1, 'founder', (run) => {
      object(object(run.releaseEvidence).actions).byType = {
        startFundingRound: 1,
        acceptFunding: 2,
      };
    });
    expect(() => validateV07MatrixArtifacts(wrongTypeTotal)).toThrow(
      /actions.byType.*total/i,
    );

    const wrongActorTotal = matrixArtifacts();
    mutateRun(wrongActorTotal, 'frontier', 1, 'founder', (run) => {
      const actions = object(object(run.releaseEvidence).actions);
      object(object(actions.byActor).player).total = 1;
    });
    expect(() => validateV07MatrixArtifacts(wrongActorTotal)).toThrow(
      /actions.byActor.player.*reconcile/i,
    );

    const wrongActorTypes = matrixArtifacts();
    mutateRun(wrongActorTypes, 'frontier', 1, 'founder', (run) => {
      object(object(run.releaseEvidence).actions).byType = {
        acceptFunding: 4,
        startFundingRound: 3,
      };
    });
    expect(() => validateV07MatrixArtifacts(wrongActorTypes)).toThrow(
      /byActor.*byType/i,
    );

    const rejected = matrixArtifacts();
    mutateRun(rejected, 'frontier', 1, 'founder', (run) => {
      const evidence = object(run.releaseEvidence);
      const actions = object(evidence.actions);
      actions.accepted = 6;
      actions.rejected = 1;
      actions.rejectedByType = { startFundingRound: 1 };
      actions.rejections = [{
        day: 1,
        actorId: 'player',
        origin: 'player',
        action: { type: 'startFundingRound', stage: 'series-a' },
        outcome: 'rejected',
        warnings: [],
        reason: 'fixture',
      }];
      object(object(actions.byActor).player).accepted = 6;
      object(object(actions.byActor).player).rejected = 1;
      object(object(actions.byActor).player).rejectedByType = {
        startFundingRound: 1,
      };
      object(evidence.integrity).rejectedActions = 1;
    });
    expect(() => validateV07MatrixArtifacts(rejected)).toThrow(/rejected actions/i);
  });

  it.each([
    'rejectedActions',
    'traceMismatches',
    'nonFiniteValues',
    'duplicateLifecycleEvents',
  ] as const)('rejects nonzero release integrity counter %s', (field) => {
    const artifacts = matrixArtifacts();
    mutateRun(artifacts, 'frontier', 1, 'founder', (run) => {
      object(object(run.releaseEvidence).integrity)[field] = 1;
    });
    expect(() => validateV07MatrixArtifacts(artifacts)).toThrow(
      new RegExp(`integrity\\.${field}.*zero`, 'i'),
    );
  });

  it('rejects absent report numbers and nested non-finite evidence', () => {
    const missingFinal = matrixArtifacts();
    mutateRun(missingFinal, 'frontier', 1, 'founder', (run) => {
      delete object(run.final).valuation;
    });
    expect(() => validateV07MatrixArtifacts(missingFinal)).toThrow(
      /final.valuation.*finite number/i,
    );

    const missingQuarter = matrixArtifacts();
    mutateRun(missingQuarter, 'frontier', 1, 'founder', (run) => {
      delete object(array(run.quarters)[0]).netPerDay;
    });
    expect(() => validateV07MatrixArtifacts(missingQuarter)).toThrow(
      /quarters\[0\].netPerDay.*finite number/i,
    );

    const missingUserData = matrixArtifacts();
    mutateRun(missingUserData, 'frontier', 1, 'founder', (run) => {
      delete object(run.userData).users;
    });
    expect(() => validateV07MatrixArtifacts(missingUserData)).toThrow(
      /userData.users.*finite number/i,
    );

    const nonFinite = matrixArtifacts();
    mutateRun(nonFinite, 'frontier', 1, 'founder', (run) => {
      object(object(run.releaseEvidence).research).cashConsumed = Number.NaN;
    });
    expect(() => validateV07MatrixArtifacts(nonFinite)).toThrow(/finite number/i);
  });

  it('requires complete compute, rival operation, rival state, and actor-book evidence', () => {
    const compute = matrixArtifacts();
    mutateRun(compute, 'frontier', 1, 'founder', (run) => {
      delete object(run.compute).spotPricePeak;
    });
    expect(() => validateV07MatrixArtifacts(compute)).toThrow(
      /compute.spotPricePeak.*finite number/i,
    );

    const operations = matrixArtifacts();
    mutateRun(operations, 'frontier', 1, 'founder', (run) => {
      run.rivalOperations = [];
    });
    expect(() => validateV07MatrixArtifacts(operations)).toThrow(
      /rivalOperations.*four/i,
    );

    const rivals = matrixArtifacts();
    mutateRun(rivals, 'frontier', 1, 'founder', (run) => {
      object(run.final).rivals = [];
    });
    expect(() => validateV07MatrixArtifacts(rivals)).toThrow(
      /final.rivals.*four/i,
    );

    const books = matrixArtifacts();
    mutateRun(books, 'frontier', 1, 'founder', (run) => {
      delete object(
        object(object(run.releaseEvidence).finance).lastClosedByActor,
      ).enterpriseai;
    });
    expect(() => validateV07MatrixArtifacts(books)).toThrow(
      /lastClosedByActor.*five/i,
    );
  });

  it('ties lifecycle summaries to canonical player actions and final talent', () => {
    const started = matrixArtifacts();
    mutateRun(started, 'frontier', 1, 'founder', (run) => {
      object(object(run.releaseEvidence).research).programsStarted = 2;
    });
    expect(() => validateV07MatrixArtifacts(started)).toThrow(
      /programsStarted.*startResearchProgram/i,
    );

    const accepted = matrixArtifacts();
    mutateRun(accepted, 'frontier', 1, 'founder', (run) => {
      const actions = object(object(run.releaseEvidence).actions);
      object(actions.byType).acceptFunding = 2;
      actions.total = 6;
      actions.accepted = 6;
      const player = object(object(actions.byActor).player);
      object(player.byType).acceptFunding = 2;
      player.total = 6;
      player.accepted = 6;
    });
    expect(() => validateV07MatrixArtifacts(accepted)).toThrow(
      /offersAccepted.*acceptFunding/i,
    );

    const talent = matrixArtifacts();
    mutateRun(talent, 'frontier', 1, 'founder', (run) => {
      const talentEvidence = object(object(run.releaseEvidence).talent);
      talentEvidence.hiresArrived = 1;
      object(object(talentEvidence.byDomain).architectures).hiresArrived = 1;
    });
    expect(() => validateV07MatrixArtifacts(talent)).toThrow(
      /final.*opening.*hiresArrived/i,
    );

    const duration = matrixArtifacts();
    mutateRun(duration, 'starve-inference', 1, 'founder', (run) => {
      object(object(object(run.releaseEvidence).finance).incumbent)
        .obligationsSettled = 539;
    });
    expect(() => validateV07MatrixArtifacts(duration)).toThrow(
      /obligationsSettled.*endingDay/i,
    );

    const ownership = matrixArtifacts();
    mutateRun(ownership, 'frontier', 1, 'founder', (run) => {
      object(object(object(run.releaseEvidence).finance).startup)
        .founderOwnership = 0.5;
    });
    expect(() => validateV07MatrixArtifacts(ownership)).toThrow(
      /founderOwnership.*final.ownershipFraction/i,
    );

    const stage = matrixArtifacts();
    mutateRun(stage, 'frontier', 1, 'founder', (run) => {
      object(object(object(run.releaseEvidence).finance).startup).finalStage =
        'ipo';
    });
    expect(() => validateV07MatrixArtifacts(stage)).toThrow(/finalStage.*unknown/i);
  });

  it('requires each maintained identity to use its intended v0.7 systems', () => {
    const missingResearch = matrixArtifacts();
    mutateRun(missingResearch, 'frontier', 1, 'founder', (run) => {
      const evidence = object(run.releaseEvidence);
      const actions = object(evidence.actions);
      const byType = object(actions.byType);
      const player = object(object(actions.byActor).player);
      const playerByType = object(player.byType);
      delete byType.startResearchProgram;
      delete playerByType.startResearchProgram;
      actions.total = 6;
      actions.accepted = 6;
      player.total = 6;
      player.accepted = 6;
      const research = object(evidence.research);
      for (const field of [
        'programsStarted',
        'programsCompleted',
        'completionEffects',
        'cashRequested',
        'cashAllocated',
        'cashConsumed',
        'computeRequested',
        'computeAssigned',
        'computeConsumed',
        'talentRequested',
        'talentAssigned',
      ]) {
        research[field] = 0;
      }
    });
    expect(() => validateV07MatrixArtifacts(missingResearch)).toThrow(
      /frontier.*funded research/i,
    );

    const comparisonResearch = matrixArtifacts();
    mutateRun(comparisonResearch, 'mediocre', 1, 'founder', (run) => {
      const evidence = object(run.releaseEvidence);
      const actions = object(evidence.actions);
      const byType = object(actions.byType);
      byType.startResearchProgram = 1;
      actions.total = 7;
      actions.accepted = 7;
      const player = object(object(actions.byActor).player);
      object(player.byType).startResearchProgram = 1;
      player.total = 7;
      player.accepted = 7;
      const research = object(evidence.research);
      research.programsStarted = 1;
      research.programsCompleted = 1;
      research.completionEffects = 1;
      research.cashRequested = 1;
      research.cashAllocated = 1;
      research.cashConsumed = 1;
      research.computeRequested = 1;
      research.computeAssigned = 1;
      research.computeConsumed = 1;
      research.talentRequested = 1;
      research.talentAssigned = 1;
    });
    expect(() => validateV07MatrixArtifacts(comparisonResearch)).toThrow(
      /mediocre.*funding-only/i,
    );

    const incompleteFunding = matrixArtifacts();
    mutateRun(incompleteFunding, 'open', 1, 'founder', (run) => {
      const startup = object(object(object(run.releaseEvidence).finance).startup);
      startup.tranchesCancelled = 1;
    });
    expect(() => validateV07MatrixArtifacts(incompleteFunding)).toThrow(
      /milestone.*offersAccepted/i,
    );
  });

  it('requires exact v0.7 control actions and active incumbent finance', () => {
    const activeDoNothing = matrixArtifacts();
    mutateRun(activeDoNothing, 'do-nothing', 1, 'founder', (run) => {
      const actions = object(object(run.releaseEvidence).actions);
      actions.total = 1;
      actions.accepted = 1;
      actions.byType = { startPretrain: 1 };
      actions.byActor = {
        player: {
          total: 1,
          accepted: 1,
          rejected: 0,
          byType: { startPretrain: 1 },
          rejectedByType: {},
        },
      };
    });
    expect(() => validateV07MatrixArtifacts(activeDoNothing)).toThrow(
      /do-nothing.*zero player actions/i,
    );

    const inertStarve = matrixArtifacts();
    mutateRun(inertStarve, 'starve-inference', 1, 'founder', (run) => {
      const actions = object(object(run.releaseEvidence).actions);
      actions.total = 0;
      actions.accepted = 0;
      actions.byType = {};
      actions.byActor = {};
    });
    expect(() => validateV07MatrixArtifacts(inertStarve)).toThrow(
      /starve-inference.*one.*startPretrain/i,
    );

    const freeIncumbent = matrixArtifacts();
    mutateRun(freeIncumbent, 'frontier', 1, 'founder', (run) => {
      const incumbent = object(object(object(run.releaseEvidence).finance).incumbent);
      incumbent.budgetRequests = 0;
      incumbent.budgetApprovals = 0;
      incumbent.commitmentsAccepted = 0;
      incumbent.operatingCash = 0;
      incumbent.obligationCash = 0;
    });
    expect(() => validateV07MatrixArtifacts(freeIncumbent)).toThrow(
      /public incumbent.*attributed finance/i,
    );
  });

  it('keeps control research, hiring, and founder ownership inert', () => {
    const research = matrixArtifacts();
    mutateRun(research, 'do-nothing', 1, 'founder', (run) => {
      const summary = object(object(run.releaseEvidence).research);
      for (const field of [
        'cashRequested',
        'cashAllocated',
        'cashConsumed',
        'computeRequested',
        'computeAssigned',
        'computeConsumed',
        'talentRequested',
        'talentAssigned',
      ]) {
        summary[field] = 1;
      }
    });
    expect(() => validateV07MatrixArtifacts(research)).toThrow(
      /do-nothing.*research.*zero/i,
    );

    const hiring = matrixArtifacts();
    mutateRun(hiring, 'starve-inference', 1, 'founder', (run) => {
      const talent = object(object(run.releaseEvidence).talent);
      talent.finalHeadcount = 9;
      talent.hiresStarted = 1;
      talent.hiresArrived = 1;
      talent.recruitingCash = 1;
      const architecture = object(object(talent.byDomain).architectures);
      architecture.finalHeadcount = 4;
      architecture.hiresStarted = 1;
      architecture.hiresArrived = 1;
    });
    expect(() => validateV07MatrixArtifacts(hiring)).toThrow(
      /hiresStarted.*hireAggregateTalent/i,
    );

    const dilution = matrixArtifacts();
    mutateRun(dilution, 'do-nothing', 1, 'founder', (run) => {
      object(run.final).ownershipFraction = 0.9;
      object(object(object(run.releaseEvidence).finance).startup)
        .founderOwnership = 0.9;
    });
    expect(() => validateV07MatrixArtifacts(dilution)).toThrow(
      /do-nothing.*founder ownership.*one/i,
    );
  });

  it('requires the lean opening roster, positive payroll, and domain-local hires', () => {
    const payroll = matrixArtifacts();
    mutateRun(payroll, 'frontier', 1, 'founder', (run) => {
      const evidence = object(run.releaseEvidence);
      object(evidence.research).salaryCash = 0;
      object(evidence.talent).salaryCash = 0;
    });
    expect(() => validateV07MatrixArtifacts(payroll)).toThrow(
      /salaryCash.*positive/i,
    );

    const opening = matrixArtifacts();
    mutateRun(opening, 'frontier', 1, 'founder', (run) => {
      const byDomain = object(object(object(run.releaseEvidence).talent).byDomain);
      const architectures = object(byDomain.architectures);
      const data = object(byDomain.data);
      architectures.openingHeadcount = 2;
      architectures.finalHeadcount = 2;
      data.openingHeadcount = 4;
      data.finalHeadcount = 4;
    });
    expect(() => validateV07MatrixArtifacts(opening)).toThrow(
      /architectures.*opening.*3/i,
    );

    const crossDomain = matrixArtifacts();
    mutateRun(crossDomain, 'frontier', 1, 'founder', (run) => {
      const byDomain = object(object(object(run.releaseEvidence).talent).byDomain);
      object(byDomain.alignment).finalHeadcount = 1;
      object(byDomain.data).finalHeadcount = 4;
    });
    expect(() => validateV07MatrixArtifacts(crossDomain)).toThrow(
      /alignment.*final.*opening.*hiresArrived/i,
    );
  });

  it('rejects terminal headlines that cannot occur on the recorded day and cash', () => {
    const positiveBankruptcy = matrixArtifacts();
    mutateRun(positiveBankruptcy, 'do-nothing', 1, 'founder', (run) => {
      object(run.final).cash = 1;
    });
    expect(() => validateV07MatrixArtifacts(positiveBankruptcy)).toThrow(
      /bankrupt.*negative cash/i,
    );

    const earlyAlsoRan = matrixArtifacts();
    mutateRun(earlyAlsoRan, 'do-nothing', 1, 'founder', (run) => {
      object(run.ending).primary = 'alsoRan';
      object(run.final).cash = 1;
    });
    expect(() => validateV07MatrixArtifacts(earlyAlsoRan)).toThrow(
      /alsoRan.*day 1080/i,
    );

    const offQuarterCollapse = matrixArtifacts();
    mutateRun(offQuarterCollapse, 'starve-inference', 1, 'founder', (run) => {
      run.endingDay = 541;
      object(run.final).day = 541;
      object(run.final).quarter = 6;
      object(run.compute).scarcityByQuarter = [
        ...array(object(run.compute).scarcityByQuarter),
        {
          quarter: 7,
          nonemptyShare: 0.5,
          medianBacklogUnits: 10,
          medianQuoteDays: 5,
          medianQueueLength: 1,
        },
      ];
      const evidence = object(run.releaseEvidence);
      object(object(evidence.finance).incumbent).obligationsSettled = 541;
    });
    expect(() => validateV07MatrixArtifacts(offQuarterCollapse)).toThrow(
      /operatingCollapse.*quarter close/i,
    );
  });
});

describe('v0.7 matrix audit CLI boundary', () => {
  it('reads exactly four canonical v0.7 leaf shards and renders stable audit JSON', () => {
    const shardRoots = writeFourShardRoots();
    const audit = auditV07MatrixShardRoots([...shardRoots].reverse());
    const first = renderV07MatrixAudit(audit);
    const second = renderV07MatrixAudit(audit);
    const manifests = shardRoots.map(canonicalArtifactManifest);
    const firstShardReport = readFileSync(join(shardRoots[0]!, 'report.md'), 'utf8');

    expect(audit.counts).toEqual({ total: 540, maintained: 420, controls: 120 });
    expect(firstShardReport.indexOf('| founder/mediocre | 1 |')).toBeLessThan(
      firstShardReport.indexOf('| founder/privacy-enterprise | 1 |'),
    );
    expect(audit.inputIdentity).toEqual({
      schemaVersion: 1,
      shards: shardRoots.map((shardRoot, index) => ({
        resolvedPath: resolve(shardRoot),
        runstamp: `v0.7.0-alpha.1-seeds${index * 5 + 1}-${index * 5 + 5}-final`,
        seeds: Array.from({ length: 5 }, (_, offset) => index * 5 + offset + 1),
        reportSha256: sha256(readFileSync(join(shardRoot, 'report.md'))),
        artifactManifestSha256: sha256(manifests[index]!),
      })),
      combinedManifestSha256: sha256(manifests.join('')),
    });
    expect(first).toBe(second);
    expect(first.endsWith('\n')).toBe(true);
    expect(JSON.parse(first)).toEqual(audit);
  });

  it('requires each report to byte-equal the canonical report for its parent runstamp', () => {
    const shardRoots = writeFourShardRoots();
    const reportPath = join(shardRoots[0]!, 'report.md');
    writeFileSync(reportPath, `${readFileSync(reportPath, 'utf8')}tampered\n`);

    expect(() => auditV07MatrixShardRoots(shardRoots)).toThrow(
      /report\.md.*canonical report.*runstamp/i,
    );
  });

  it('requires four exact five-seed Cartesian shards covering seeds 1 through 20', () => {
    const shardRoots = writeFourShardRoots();
    const seed5Name = autoplayArtifactName('founder', 'frontier', 5);
    const seed6Name = autoplayArtifactName('founder', 'frontier', 6);
    const temporaryPath = join(shardRoots[0]!, '..', 'seed-swap.json');
    renameSync(join(shardRoots[0]!, seed5Name), temporaryPath);
    renameSync(join(shardRoots[1]!, seed6Name), join(shardRoots[0]!, seed6Name));
    renameSync(temporaryPath, join(shardRoots[1]!, seed5Name));

    expect(() => auditV07MatrixShardRoots(shardRoots)).toThrow(
      /exact five-seed.*Cartesian shard|seed range/i,
    );
  });

  it('parses only help and repeated shard options', () => {
    expect(parseV07MatrixAuditCli(['--help'])).toEqual({
      help: true,
      shardRoots: [],
    });
    expect(V07_MATRIX_AUDIT_HELP).toContain('--shard');
    expect(() => parseV07MatrixAuditCli(['--out', '/tmp/output'])).toThrow(
      /unknown option/i,
    );
    expect(() => parseV07MatrixAuditCli(['--shard', '/one'])).toThrow(
      /exactly four/i,
    );
  });

  it('rejects a non-leaf shard path and unexpected shard contents', () => {
    const shardRoots = writeFourShardRoots();
    expect(() =>
      auditV07MatrixShardRoots([
        join(shardRoots[0]!, '..'),
        ...shardRoots.slice(1),
      ]),
    ).toThrow(/ruleset-v0\.7\.0 leaf/i);

    writeFileSync(join(shardRoots[0]!, 'unexpected.txt'), 'unexpected\n');
    expect(() => auditV07MatrixShardRoots(shardRoots)).toThrow(/unexpected file/i);
  });
});
