import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { CrownEndingId, EndingId } from '../../src/engine/types';
import type { AutoplayRun } from '../../src/harness/autoplay';
import { autoplayArtifactName } from '../../src/harness/autoplayCli';
import {
  consolidateV06Matrix,
  type LoadedV06MatrixArtifact,
  publishV06MatrixDirectories,
  validateV06MatrixArtifacts,
  V06_CONTROL_POLICIES,
  V06_CONTROLS_RUNSTAMP,
  V06_DIFFICULTIES,
  V06_MAINTAINED_POLICIES,
  V06_MAINTAINED_RUNSTAMP,
  V06_MATRIX_SEEDS,
} from '../../scripts/v06-matrix-audit-core';

const temporaryDirectories: string[] = [];

function sha256(content: string): string {
  return createHash('sha256').update(content).digest('hex');
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

const TARGET_CROWNS: Partial<Record<string, CrownEndingId>> = {
  frontier: 'frontierLab',
  cheap: 'efficientUtility',
  open: 'openEcosystem',
  enterprise: 'trustedEnterprise',
  'privacy-enterprise': 'trustedEnterprise',
  'consumer-flywheel': 'efficientUtility',
};

function endingFor(
  difficultyId: (typeof V06_DIFFICULTIES)[number],
  policy: string,
  seed: number,
): { primary: EndingId; achieved: CrownEndingId[]; day: number } {
  if (policy === 'starve-inference') {
    return { primary: 'operatingCollapse', achieved: [], day: 540 };
  }
  if (policy === 'do-nothing') {
    return difficultyId === 'frontier'
      ? { primary: 'bankrupt', achieved: [], day: 956 }
      : {
          primary: difficultyId === 'founder' ? 'alsoRan' : 'marketIrrelevance',
          achieved: [],
          day: 1080,
        };
  }
  if (policy === 'mediocre') {
    return { primary: 'alsoRan', achieved: [], day: 1080 };
  }
  const target = TARGET_CROWNS[policy];
  const achieved = target !== undefined && seed % 2 === 1 ? [target] : [];
  return {
    primary: achieved[0] ?? 'alsoRan',
    achieved,
    day: 1080,
  };
}

function fixtureRun(
  difficultyId: (typeof V06_DIFFICULTIES)[number],
  policy: string,
  seed: number,
): AutoplayRun {
  const ending = endingFor(difficultyId, policy, seed);
  const completedQuarters = Math.floor(ending.day / 90);
  const isPrivacy = policy === 'privacy-enterprise';
  const isFlywheel = policy === 'consumer-flywheel';
  const cash = ending.primary === 'bankrupt' ? -1 : 1_000_000 + seed;
  return {
    config: {
      days: 1080,
      eventsEnabled: false,
      rulesetId: 'v0.6.0',
      difficultyId,
    },
    seed,
    policy,
    ending: { primary: ending.primary, achieved: ending.achieved },
    endingDay: ending.day,
    quarters: Array.from({ length: completedQuarters }, (_, index) => ({
      quarter: index + 1,
      day: (index + 1) * 90,
      cash,
      revenuePerDay: 1_000 + seed,
      netPerDay: 100 + seed,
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
      quarter: Math.ceil(ending.day / 90),
      cash,
      valuation: 2_000_000,
      trust: isPrivacy ? 80 : isFlywheel ? 50 : 60,
      hype: 50,
      ecosystem: 20,
      ownershipFraction: 0.8,
      benchmarkRank: policy === 'frontier' ? 1 : 2,
      pricePerfRank: policy === 'cheap' ? 1 : 2,
      marketShareRequested: 0.1,
      marketShareServed: 0.09,
      bestCapability: 50,
      revenuePerDay: 1_000,
      netPerDay: 100,
      quartersAtRank1: policy === 'frontier' ? 12 : 0,
      rivals: [],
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
      scarcityByQuarter: [],
      rivalOrders: [],
    },
    rivalOperations: [],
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
  };
}

function matrixArtifacts(): LoadedV06MatrixArtifact[] {
  const policies = [...V06_MAINTAINED_POLICIES, ...V06_CONTROL_POLICIES];
  return V06_DIFFICULTIES.flatMap((difficultyId) =>
    policies.flatMap((policy) =>
      V06_MATRIX_SEEDS.map((seed) => {
        const fileName = autoplayArtifactName(difficultyId, policy, seed);
        const run = fixtureRun(difficultyId, policy, seed);
        return {
          sourcePath: `/selected/${fileName}`,
          fileName,
          jsonText: `${JSON.stringify(run, null, 2)}\n`,
          value: run,
        };
      }),
    ),
  );
}

function mutateRun(
  artifacts: LoadedV06MatrixArtifact[],
  policy: string,
  seed: number,
  difficultyId: (typeof V06_DIFFICULTIES)[number],
  mutate: (run: AutoplayRun) => void,
): void {
  const artifact = artifacts.find(
    (candidate) =>
      candidate.value.policy === policy &&
      candidate.value.seed === seed &&
      candidate.value.config.difficultyId === difficultyId,
  );
  if (!artifact) throw new Error('fixture artifact not found');
  const run = structuredClone(artifact.value);
  mutate(run);
  artifact.value = run;
  artifact.jsonText = `${JSON.stringify(run, null, 2)}\n`;
}

function writeFourShards(root: string): string[] {
  const shards = [
    [1, 5],
    [6, 10],
    [11, 15],
    [16, 20],
  ] as const;
  const roots = shards.map(([first, last]) => join(root, `seed${first}-${last}`));
  for (const shardRoot of roots) mkdirSync(shardRoot, { recursive: true });
  for (const artifact of matrixArtifacts()) {
    const shardIndex = Math.floor((artifact.value.seed - 1) / 5);
    writeFileSync(join(roots[shardIndex]!, artifact.fileName), artifact.jsonText);
  }
  for (const shardRoot of roots) {
    writeFileSync(join(shardRoot, 'report.md'), '# Fixture shard report\n');
  }
  return roots;
}

describe('v0.6 final matrix audit', () => {
  it('validates the exact 540-cell Cartesian identity and reports target-crown rates', () => {
    const result = validateV06MatrixArtifacts(matrixArtifacts());

    expect(result.runs).toHaveLength(540);
    expect(result.maintained).toHaveLength(420);
    expect(result.controls).toHaveLength(120);
    expect(result.audit.crownMembership.frontier).toEqual({
      target: 'frontierLab',
      achieved: 30,
      total: 60,
      rate: 0.5,
    });
    expect(result.audit.crownMembership['consumer-flywheel']).toEqual({
      target: 'efficientUtility',
      achieved: 30,
      total: 60,
      rate: 0.5,
    });
    expect(result.audit.privacyFlywheel.pairedCells).toBe(60);
    expect(result.audit.controls.doNothingFailureGradientCells).toBe(40);
  });

  it('rejects incomplete, duplicate, misnamed, or malformed matrix artifacts', () => {
    const missing = matrixArtifacts();
    missing.pop();
    expect(() => validateV06MatrixArtifacts(missing)).toThrow(/missing.*1/i);

    const duplicate = matrixArtifacts();
    duplicate.push({ ...duplicate[0]!, sourcePath: '/other/duplicate.json' });
    expect(() => validateV06MatrixArtifacts(duplicate)).toThrow(/duplicate/i);

    const misnamed = matrixArtifacts();
    misnamed[0] = {
      ...misnamed[0]!,
      sourcePath: '/selected/not-the-canonical-name.json',
      fileName: 'not-the-canonical-name.json',
    };
    expect(() => validateV06MatrixArtifacts(misnamed)).toThrow(/filename/i);

    const wrongRules = matrixArtifacts();
    mutateRun(wrongRules, 'frontier', 1, 'founder', (run) => {
      run.config.rulesetId = 'v0.5.0';
    });
    expect(() => validateV06MatrixArtifacts(wrongRules)).toThrow(/ruleset/i);

    const events = matrixArtifacts();
    mutateRun(events, 'frontier', 1, 'founder', (run) => {
      run.config.eventsEnabled = true;
    });
    expect(() => validateV06MatrixArtifacts(events)).toThrow(/event/i);

    const horizon = matrixArtifacts();
    mutateRun(horizon, 'frontier', 1, 'founder', (run) => {
      run.config.days = 1079;
    });
    expect(() => validateV06MatrixArtifacts(horizon)).toThrow(/1080/i);

    const noEnding = matrixArtifacts();
    mutateRun(noEnding, 'frontier', 1, 'founder', (run) => {
      delete run.ending;
      run.endingDay = null;
    });
    expect(() => validateV06MatrixArtifacts(noEnding)).toThrow(/terminal ending/i);

    const anomalous = matrixArtifacts();
    mutateRun(anomalous, 'frontier', 1, 'founder', (run) => {
      run.anomalies = [{
        day: 1,
        detector: 'fixture',
        summary: 'fixture anomaly',
        candidateCauses: [],
      }];
    });
    expect(() => validateV06MatrixArtifacts(anomalous)).toThrow(/anomal/i);

    const wrongNumber = matrixArtifacts();
    mutateRun(wrongNumber, 'frontier', 1, 'founder', (run) => {
      run.final.cash = 'not-a-number' as unknown as number;
    });
    expect(() => validateV06MatrixArtifacts(wrongNumber)).toThrow(/final\.cash.*number/i);
  });

  it('accepts only full-run solvent crownless failure-gradient headlines for mediocre', () => {
    const marketIrrelevance = matrixArtifacts();
    mutateRun(marketIrrelevance, 'mediocre', 1, 'founder', (run) => {
      run.ending!.primary = 'marketIrrelevance';
    });
    expect(() => validateV06MatrixArtifacts(marketIrrelevance)).not.toThrow();

    const early = matrixArtifacts();
    mutateRun(early, 'mediocre', 1, 'founder', (run) => {
      run.endingDay = 990;
      run.final.day = 990;
      run.quarters = run.quarters.slice(0, 11);
    });
    expect(() => validateV06MatrixArtifacts(early)).toThrow(/survive all 1080 days/i);

    const insolvent = matrixArtifacts();
    mutateRun(insolvent, 'mediocre', 1, 'founder', (run) => {
      run.final.cash = -1;
    });
    expect(() => validateV06MatrixArtifacts(insolvent)).toThrow(/positive cash/i);

    const crowned = matrixArtifacts();
    mutateRun(crowned, 'mediocre', 1, 'founder', (run) => {
      run.ending!.primary = 'efficientUtility';
      run.ending!.achieved = ['efficientUtility'];
    });
    expect(() => validateV06MatrixArtifacts(crowned)).toThrow(/mediocre.*empty/i);
  });

  it('rejects identity and privacy-versus-flywheel contract violations', () => {
    const cheapFrontier = matrixArtifacts();
    mutateRun(cheapFrontier, 'cheap', 1, 'founder', (run) => {
      run.ending!.achieved.push('frontierLab');
    });
    expect(() => validateV06MatrixArtifacts(cheapFrontier)).toThrow(/cheap.*frontier/i);

    const wrongControl = matrixArtifacts();
    mutateRun(wrongControl, 'do-nothing', 1, 'frontier', (run) => {
      run.ending!.primary = 'marketIrrelevance';
    });
    expect(() => validateV06MatrixArtifacts(wrongControl)).toThrow(/do-nothing.*bankrupt/i);

    const crownedFounderIdle = matrixArtifacts();
    mutateRun(crownedFounderIdle, 'do-nothing', 1, 'founder', (run) => {
      run.ending!.primary = 'efficientUtility';
      run.ending!.achieved = ['efficientUtility'];
    });
    expect(() => validateV06MatrixArtifacts(crownedFounderIdle)).toThrow(
      /do-nothing.*failure-gradient/i,
    );

    const wrongRetention = matrixArtifacts();
    mutateRun(wrongRetention, 'privacy-enterprise', 1, 'founder', (run) => {
      run.userData.retention = 'standard-retention';
    });
    expect(() => validateV06MatrixArtifacts(wrongRetention)).toThrow(/privacy-enterprise.*zero-retention/i);

    const noTradeoff = matrixArtifacts();
    mutateRun(noTradeoff, 'consumer-flywheel', 1, 'founder', (run) => {
      run.userData.corpusTokensB = 0;
    });
    expect(() => validateV06MatrixArtifacts(noTradeoff)).toThrow(/corpus.*privacy/i);
  });
});

describe('v0.6 final matrix consolidation', () => {
  it('dry-runs, then atomically publishes only canonical JSON and reports with external hashes', () => {
    const temporaryRoot = mkdtempSync(join(tmpdir(), 'agi-v06-matrix-audit-'));
    temporaryDirectories.push(temporaryRoot);
    const shardRoots = writeFourShards(join(temporaryRoot, 'raw'));
    const outputRoot = join(temporaryRoot, 'published');

    const dryRun = consolidateV06Matrix({ shardRoots, outputRoot, dryRun: true });
    expect(dryRun.dryRun).toBe(true);
    expect(dryRun.maintained.jsonCount).toBe(420);
    expect(dryRun.controls.jsonCount).toBe(120);
    expect(existsSync(outputRoot)).toBe(false);

    const published = consolidateV06Matrix({ shardRoots, outputRoot });
    const maintainedFiles = readdirSync(published.maintained.directory).sort();
    const controlFiles = readdirSync(published.controls.directory).sort();
    expect(basename(published.maintained.directory)).toBe(V06_MAINTAINED_RUNSTAMP);
    expect(basename(published.controls.directory)).toBe(V06_CONTROLS_RUNSTAMP);
    expect(maintainedFiles).toHaveLength(421);
    expect(controlFiles).toHaveLength(121);
    expect(maintainedFiles.filter((name) => name.endsWith('.json'))).toHaveLength(420);
    expect(controlFiles.filter((name) => name.endsWith('.json'))).toHaveLength(120);
    expect(maintainedFiles.filter((name) => name === 'report.md')).toHaveLength(1);
    expect(controlFiles.filter((name) => name === 'report.md')).toHaveLength(1);
    expect(readFileSync(join(published.maintained.directory, 'report.md'), 'utf8')).toContain(
      '- runs: 420 (3 difficulties x 7 policies x 20 seeds)',
    );
    expect(readFileSync(join(published.controls.directory, 'report.md'), 'utf8')).toContain(
      '- runs: 120 (3 difficulties x 2 policies x 20 seeds)',
    );

    const maintainedManifest = readFileSync(
      join(published.integrityDirectory, 'maintained-json-sha256.txt'),
      'utf8',
    ).trim().split('\n');
    const controlsManifest = readFileSync(
      join(published.integrityDirectory, 'controls-json-sha256.txt'),
      'utf8',
    ).trim().split('\n');
    expect(maintainedManifest).toHaveLength(420);
    expect(controlsManifest).toHaveLength(120);
    expect(published.maintained.manifestSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(published.maintained.reportSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(published.controls.manifestSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(published.controls.reportSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(published.maintained.manifestSha256).toBe(
      sha256(`${maintainedManifest.join('\n')}\n`),
    );
    expect(published.controls.manifestSha256).toBe(
      sha256(`${controlsManifest.join('\n')}\n`),
    );
    expect(published.maintained.reportSha256).toBe(
      sha256(readFileSync(join(published.maintained.directory, 'report.md'), 'utf8')),
    );
    expect(published.controls.reportSha256).toBe(
      sha256(readFileSync(join(published.controls.directory, 'report.md'), 'utf8')),
    );
    expect(readdirSync(published.integrityDirectory)).toContain('audit.json');

    expect(() => consolidateV06Matrix({ shardRoots, outputRoot })).toThrow(
      /already exists/i,
    );
  });

  it('does not create a publication root when a shard set is incomplete', () => {
    const temporaryRoot = mkdtempSync(join(tmpdir(), 'agi-v06-matrix-audit-'));
    temporaryDirectories.push(temporaryRoot);
    const shardRoots = writeFourShards(join(temporaryRoot, 'raw'));
    const missing = readdirSync(shardRoots[0]!).find((name) => name.endsWith('.json'));
    if (!missing) throw new Error('fixture shard has no JSON');
    rmSync(join(shardRoots[0]!, missing));
    const outputRoot = join(temporaryRoot, 'published');

    expect(() => consolidateV06Matrix({ shardRoots, outputRoot })).toThrow(
      /135 JSON artifacts.*report\.md/i,
    );
    expect(existsSync(outputRoot)).toBe(false);
  });

  it('rejects an ambiguous shard root that contains an unexpected file', () => {
    const temporaryRoot = mkdtempSync(join(tmpdir(), 'agi-v06-matrix-audit-'));
    temporaryDirectories.push(temporaryRoot);
    const shardRoots = writeFourShards(join(temporaryRoot, 'raw'));
    writeFileSync(join(shardRoots[0]!, 'worker.log'), 'unexpected\n');

    expect(() =>
      consolidateV06Matrix({
        shardRoots,
        outputRoot: join(temporaryRoot, 'published'),
        dryRun: true,
      }),
    ).toThrow(/unexpected file/i);
  });

  it('requires four unique selected shard roots', () => {
    const temporaryRoot = mkdtempSync(join(tmpdir(), 'agi-v06-matrix-audit-'));
    temporaryDirectories.push(temporaryRoot);
    const shardRoots = writeFourShards(join(temporaryRoot, 'raw'));
    const outputRoot = join(temporaryRoot, 'published');

    expect(() =>
      consolidateV06Matrix({ shardRoots: shardRoots.slice(0, 3), outputRoot }),
    ).toThrow(/exactly four/i);
    expect(() =>
      consolidateV06Matrix({
        shardRoots: [shardRoots[0]!, shardRoots[0]!, shardRoots[2]!, shardRoots[3]!],
        outputRoot,
      }),
    ).toThrow(/must be unique/i);
    expect(existsSync(outputRoot)).toBe(false);
  });

  it('rolls back every completed final-directory rename after a later failure', () => {
    const temporaryRoot = mkdtempSync(join(tmpdir(), 'agi-v06-matrix-audit-'));
    temporaryDirectories.push(temporaryRoot);
    const stageRoot = join(temporaryRoot, 'stage');
    const outputRoot = join(temporaryRoot, 'published');
    mkdirSync(stageRoot);
    mkdirSync(outputRoot);
    const moves = ['maintained', 'controls', 'integrity'].map((name) => {
      const source = join(stageRoot, name);
      mkdirSync(source);
      return { source, destination: join(outputRoot, name) };
    });

    expect(() =>
      publishV06MatrixDirectories(
        moves,
        () => undefined,
        (source, destination) => {
          if (destination === moves[1]!.destination) {
            throw new Error('injected second-rename failure');
          }
          renameSync(source, destination);
        },
      ),
    ).toThrow(/injected second-rename failure/i);
    for (const move of moves) {
      expect(existsSync(move.source)).toBe(true);
      expect(existsSync(move.destination)).toBe(false);
    }
  });
});
