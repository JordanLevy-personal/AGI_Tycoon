import { describe, expect, it } from 'vitest';
import {
  createSaveEnvelope,
  migrateSave,
} from '../../src/persistence/saveEnvelope';
import {
  LEGACY_V06_RULESET_ID,
  resolveRuleset,
  V07_RULESET_ID,
} from '../../src/engine/core/rules';
import { createSyntheticDataModel } from '../../src/engine/data/SyntheticDataModel';
import { prepareModelLabRun } from '../../src/engine/modelLab/ModelLaboratory';
import { ProgramResearchEffectReader } from '../../src/engine/research/ResearchEffectReader';
import type {
  ResearchEffectReadResult,
  ResearchPortfolioState,
  ResearchProgramDefinition,
} from '../../src/engine/research/contracts';
import { V07_RESEARCH_PROGRAM_DEFINITIONS } from '../../src/engine/research/programCatalog';
import {
  applyActions,
  applyRivalActions,
  runDay,
} from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type { TrainingPlan } from '../../src/engine/training/contracts';
import type { GameState, PlayerAction } from '../../src/engine/types';
import { syntheticDataInput } from './data/fixtures';

const RULES = resolveRuleset(V07_RULESET_ID, 'challenger');

function definition(id: string): ResearchProgramDefinition {
  const found = V07_RESEARCH_PROGRAM_DEFINITIONS.find(
    (candidate) => candidate.id === id,
  );
  if (!found) throw new Error(`Missing research definition ${id}`);
  return found;
}

function completedPortfolio(
  definitionId: string,
  actorId = 'player',
): ResearchPortfolioState {
  const source = definition(definitionId);
  const programId = `${actorId}-research-000001`;
  return {
    programs: [
      {
        id: programId,
        definitionId: source.id,
        definitionVersion: source.version,
        createdDay: 1,
        cashBudgetPerDay: source.usefulCashPerDay,
        computeBudgetPerDay: source.usefulComputePerDay,
        requestedTalentCapacity: source.talent.usefulCapacity,
        progress: source.requiredWork,
        active: false,
        status: 'complete',
        completedDay: 1,
      },
    ],
    effectFacts: source.effects.map((effect) => ({
      sourceProgramId: programId,
      completedDay: 1,
      effect: { ...effect },
    })),
    nextProgramSequence: 2,
  };
}

function reader(definitionId: string): ProgramResearchEffectReader {
  return new ProgramResearchEffectReader(completedPortfolio(definitionId));
}

function expectExactTrace(trace: ResearchEffectReadResult): void {
  let current = trace.before;
  for (const contribution of trace.contributions) {
    expect(contribution.before).toBe(current);
    expect(contribution.before + contribution.amount).toBe(
      contribution.after,
    );
    current = contribution.after;
  }
  expect(current).toBe(trace.after);
}

function balancedPlan(overrides: Partial<TrainingPlan> = {}): TrainingPlan {
  return {
    id: 'v07-effect-plan',
    architectureId: 'balanced-dense',
    parameterCountB: 10,
    tokenBudgetB: 200,
    computeBudgetGpuDays: 1_000,
    dataset: {
      slices: [{ corpusId: 'public-web', tokensB: 200 }],
      totalTokensB: 200,
      syntheticShare: 0,
    },
    objectiveWeights: {
      knowledge: 0.25,
      reasoning: 0.25,
      coding: 0.25,
      alignment: 0.25,
    },
    allocationPolicyId: 'weighted-idle',
    ...overrides,
  };
}

function prepare(
  plan: TrainingPlan,
  researchEffects?: ProgramResearchEffectReader,
) {
  const prepared = prepareModelLabRun({
    actorId: 'player',
    runSequence: 1,
    plan,
    acquiredCorpusIds: [],
    actorOwnedCorpusEnabled:
      RULES.users.enabled && RULES.dataEconomy.enabled,
    algorithmicEfficiency: 1,
    researchEffects,
    rulesetId: V07_RULESET_ID,
    seed: 70_731,
    rules: RULES.modelLab,
    compatibilityScalingLaw: {
      estimate(input) {
        return (
          input.computeBudgetGpuDays *
          input.algorithmicEfficiency *
          input.dataQuality
        );
      },
    },
  });
  if (!prepared.ok) throw new Error(prepared.messages.join(' '));
  return prepared;
}

function traceFor(
  projection: ReturnType<typeof prepare>['projection'],
  effectId: ResearchEffectReadResult['effectId'],
): ResearchEffectReadResult {
  const trace = projection.researchEffectTraces?.find(
    (candidate) => candidate.effectId === effectId,
  );
  if (!trace) throw new Error(`Missing ${effectId} projection trace`);
  expectExactTrace(trace);
  return trace;
}

function installCompletedProgram(
  state: GameState,
  definitionId: string,
): void {
  state.research.portfolio = completedPortfolio(definitionId);
}

function quietState(seed: number): GameState {
  const state = createInitialState(seed, { rulesetId: V07_RULESET_ID });
  for (const rival of state.rivals) rival.decision.nextDecisionDay = 1_000_000;
  for (const cohort of state.userMarket.cohorts) {
    cohort.users = 0;
    cohort.activeToday = 0;
    cohort.active7d = 0;
    cohort.active30d = 0;
  }
  for (const population of state.userMarket.segmentPopulations) {
    population.unallocatedUsers = population.totalUsers;
  }
  for (const model of state.models) {
    model.demandBase = 0;
    model.demandRamp = undefined;
  }
  return state;
}

describe('v0.7 completed research-effect reachability', () => {
  it('uses token efficiency to improve a token-limited canonical model projection', () => {
    const tokenBudgetB = 200 / 1.1;
    const plan = balancedPlan({
      tokenBudgetB,
      dataset: {
        slices: [{ corpusId: 'public-web', tokensB: tokenBudgetB }],
        totalTokensB: tokenBudgetB,
        syntheticShare: 0,
      },
    });
    const baseline = prepare(plan);
    const improved = prepare(plan, reader('efficiency-inference'));
    const trace = traceFor(
      improved.projection,
      'training.token-efficiency',
    );

    expect(trace).toMatchObject({ before: 1, after: 1.1 });
    expect(improved.projection.p50.knowledge).toBeGreaterThan(
      baseline.projection.p50.knowledge,
    );
  });

  it('applies corpus and architecture quality to named benchmark projections', () => {
    const baseline = prepare(balancedPlan());
    const corpus = prepare(
      balancedPlan(),
      reader('data-synthetic-curricula'),
    );
    const architecture = prepare(
      balancedPlan(),
      reader('architecture-recipes'),
    );
    const corpusTrace = traceFor(
      corpus.projection,
      'data.corpus-quality',
    );
    const architectureTrace = traceFor(
      architecture.projection,
      'models.architecture-quality',
    );

    expect(corpusTrace).toMatchObject({ before: 1, after: 1.1 });
    expect(architectureTrace).toMatchObject({ before: 1, after: 1.1 });
    expect(corpus.projection.p50.knowledge).toBeCloseTo(
      baseline.projection.p50.knowledge * 1.1,
      10,
    );
    expect(architecture.projection.p50.knowledge).toBeCloseTo(
      baseline.projection.p50.knowledge * 1.1,
      10,
    );
  });

  it('raises the named evaluation-confidence projection with an exact trace', () => {
    const baseline = prepare(balancedPlan());
    const evaluated = prepare(balancedPlan(), reader('alignment-control'));
    const trace = traceFor(evaluated.projection, 'evaluation.quality');

    expect(trace).toMatchObject({
      before: baseline.projection.confidence,
      after: baseline.projection.confidence * 1.08,
    });
    expect(evaluated.projection.confidence).toBe(trace.after);
    expect(evaluated.projection.p50).toEqual(baseline.projection.p50);
  });

  it('routes model effects through startPretrain and preserves its evidence on reload', () => {
    const baselineState = createInitialState(70_734, {
      rulesetId: V07_RULESET_ID,
    });
    for (const rival of baselineState.rivals) {
      rival.decision.nextDecisionDay = 1_000_000;
    }
    const researchedState = structuredClone(baselineState);
    installCompletedProgram(researchedState, 'architecture-recipes');
    const action: PlayerAction = {
      type: 'startPretrain',
      name: 'Effect Route',
      plan: balancedPlan(),
      allocationSharePercent: 100,
    };
    const baseline = applyActions(baselineState, [action]);
    const researched = applyActions(researchedState, [action]);
    const projection = researched.state.trainingRuns[0]!.projection!;
    const trace = traceFor(projection, 'models.architecture-quality');

    expect(researched.warnings).toEqual([]);
    expect(projection.p50.knowledge).toBeCloseTo(
      baseline.state.trainingRuns[0]!.projection!.p50.knowledge * 1.1,
      10,
    );
    const restored = migrateSave(
      createSaveEnvelope(
        researched.state,
        {},
        '2026-08-13T10:00:00.000Z',
      ),
    ).state;
    expect(
      restored.trainingRuns[0]?.projection?.researchEffectTraces,
    ).toEqual(projection.researchEffectTraces);
    expectExactTrace(trace);
  });

  it('uses synthetic curation to increase canonical output with exact attribution', () => {
    const effects = reader('data-synthetic-curricula');
    const baseline = createSyntheticDataModel().settle(
      syntheticDataInput({ curationStrength: 0.8 }),
    );
    const improved = createSyntheticDataModel().settle(
      syntheticDataInput({ curationStrength: 0.8, researchEffects: effects }),
    );
    const trace = improved.researchEffectTraces?.find(
      (candidate) => candidate.effectId === 'data.synthetic-curation',
    );

    expect(trace).toBeDefined();
    expectExactTrace(trace!);
    expect(trace).toMatchObject({ before: 0.8, after: 1 });
    expect(improved.outputTokensB).toBeGreaterThan(baseline.outputTokensB);
    expect(improved.outputQuality).toBeGreaterThan(baseline.outputQuality);
  });

  it('routes synthetic curation through the shared v0.7 daily actor adapter', () => {
    const baselineState = quietState(70_735);
    baselineState.company.gpus = 100;
    const actor = baselineState.dataEconomy.actors.find(
      (candidate) => candidate.actorId === 'player',
    )!;
    actor.corpusSelection.curationStrength = 0.8;
    actor.syntheticPrograms = [
      {
        id: 'player-synthetic-000001',
        generatorModelId: baselineState.models[0]!.id,
        computePerDay: 1,
        cashPerDay: 1_000,
        curationProgramId: 'data-synthetic-curricula',
      },
    ];
    actor.nextSyntheticProgramSequence = 2;
    const researchedState = structuredClone(baselineState);
    installCompletedProgram(researchedState, 'data-synthetic-curricula');

    const baseline = runDay(baselineState, []);
    const researched = runDay(researchedState, []);
    const baselineRow = baseline.dataEconomy!.syntheticSettlements.find(
      (candidate) => candidate.actorId === 'player',
    )!;
    const researchedRow = researched.dataEconomy!.syntheticSettlements.find(
      (candidate) => candidate.actorId === 'player',
    )!;
    const trace = researchedRow.researchEffectTraces?.find(
      (candidate) => candidate.effectId === 'data.synthetic-curation',
    );

    expect(trace).toBeDefined();
    expectExactTrace(trace!);
    expect(researchedRow.outputTokensB).toBeGreaterThan(
      baselineRow.outputTokensB,
    );
    expect(researchedRow.outputQuality).toBeGreaterThan(
      baselineRow.outputQuality,
    );
  });

  it('freezes alignment control into startPosttrain and changes final alignment', () => {
    const baselineState = quietState(70_732);
    const researchedState = structuredClone(baselineState);
    installCompletedProgram(researchedState, 'alignment-control');
    baselineState.company.gpus = 100;
    researchedState.company.gpus = 100;
    const action: PlayerAction = {
      type: 'startPosttrain',
      modelId: baselineState.models[0]!.id,
      targetGpuDays: 1,
      reservedGpus: 1,
      autoReserve: false,
    };
    const baselineStarted = applyActions(baselineState, [action]);
    const researchedStarted = applyActions(researchedState, [action]);
    const trace = researchedStarted.state.trainingRuns[0]
      ?.researchEffectTraces?.find(
        (candidate) =>
          candidate.effectId === 'alignment.control-confidence',
      );

    expect(baselineStarted.warnings).toEqual([]);
    expect(researchedStarted.warnings).toEqual([]);
    expect(trace).toBeDefined();
    expectExactTrace(trace!);
    expect(trace).toMatchObject({ before: 1, after: 1.12 });

    const baseline = runDay(baselineStarted.state, []);
    const researched = runDay(researchedStarted.state, []);
    expect(researched.state.models[0]!.stats.alignment).toBeGreaterThan(
      baseline.state.models[0]!.stats.alignment,
    );
  });

  it('unlocks distill only from completed v0.7 research and names its source', () => {
    const v07 = quietState(70_733);
    installCompletedProgram(v07, 'distillation-methods');
    const action: PlayerAction = {
      type: 'distill',
      sourceModelId: v07.models[0]!.id,
      name: 'Reachable Student',
    };
    const accepted = applyActions(v07, [action]);
    const unlock = accepted.state.trainingRuns[0]?.researchUnlockTraces?.find(
      (candidate) => candidate.effectId === 'feature.distillation',
    );

    expect(accepted.warnings).toEqual([]);
    expect(accepted.actorActions[0]).toMatchObject({ outcome: 'accepted' });
    expect(accepted.state.trainingRuns[0]?.kind).toBe('distill');
    expect(unlock).toEqual({
      effectId: 'feature.distillation',
      unlocked: true,
      contributions: [
        {
          source: 'research:player-research-000001',
          label:
            'feature.distillation from player-research-000001',
          completedDay: 1,
        },
      ],
    });

    const rivalState = quietState(70_736);
    const rival = rivalState.rivals[0]!;
    rival.research.portfolio = completedPortfolio(
      'distillation-methods',
      rival.id,
    );
    const rivalAccepted = applyRivalActions(rivalState, rival.id, [
      { ...action, sourceModelId: rival.models[0]!.id },
    ]);
    const settledRival = rivalAccepted.state.rivals[0]!;
    expect(rivalAccepted.warnings).toEqual([]);
    expect(rivalAccepted.actorActions[0]).toMatchObject({
      actorId: rival.id,
      origin: 'rival',
      outcome: 'accepted',
    });
    expect(settledRival.trainingRuns[0]?.researchUnlockTraces).toEqual([
      {
        effectId: 'feature.distillation',
        unlocked: true,
        contributions: [
          {
            source: `research:${rival.id}-research-000001`,
            label:
              `feature.distillation from ${rival.id}-research-000001`,
            completedDay: 1,
          },
        ],
      },
    ]);

    const v06 = createInitialState(70_733, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    v06.research.unlocked = ['distillation'];
    const parked = applyActions(v06, [
      { ...action, sourceModelId: v06.models[0]!.id },
    ]);
    expect(parked.actorActions[0]).toMatchObject({ outcome: 'rejected' });
    expect(parked.warnings).toEqual([
      'distill rejected: distillation is disabled pending rework',
    ]);
  });
});
