import { describe, expect, it } from 'vitest';
import {
  RIVAL_ACTION_PRIORITY,
  actionControlSlot,
  composeRivalActions,
  type RivalActionGroup,
} from '../../src/engine/ai/RivalActionComposer';
import type { PlayerAction } from '../../src/engine/types';

function v07Action(action: object): PlayerAction {
  return action as PlayerAction;
}

describe('rival action composer', () => {
  it('gives funding highest priority while retaining lower-priority action groups', () => {
    const groups: RivalActionGroup[] = [
      {
        source: 'program',
        actions: [
          {
            type: 'setResearchQueue',
            nodeIds: ['quantization'],
          },
        ],
      },
      {
        source: 'core',
        actions: [
          { type: 'acceptFunding' },
          { type: 'deploy', modelId: 'ready', price: 20 },
        ],
      },
      {
        source: 'service',
        actions: [{ type: 'setRentedGpus', count: 80 }],
      },
      {
        source: 'funding',
        actions: [{ type: 'acceptFunding' }],
      },
    ];

    expect(RIVAL_ACTION_PRIORITY.funding).toBe(400);
    expect(actionControlSlot({ type: 'acceptFunding' })).toBe(
      'funding:accept',
    );
    expect(composeRivalActions(groups)).toEqual([
      { type: 'acceptFunding' },
      { type: 'setRentedGpus', count: 80 },
      { type: 'deploy', modelId: 'ready', price: 20 },
      {
        type: 'setResearchQueue',
        nodeIds: ['quantization'],
      },
    ]);
  });

  it('lets service actions win conflicts while preserving every surviving action in stable order', () => {
    const groups: RivalActionGroup[] = [
      {
        source: 'program',
        actions: [
          { type: 'setRentedGpus', count: 24 },
          { type: 'setPrice', modelId: 'utility', price: 8 },
          { type: 'setResearchFocus', nodeId: 'scalingRecipes' },
          {
            type: 'setResearchQueue',
            nodeIds: ['syntheticData'],
          },
        ],
      },
      {
        source: 'core',
        actions: [
          { type: 'setRentedGpus', count: 40 },
          { type: 'setPrice', modelId: 'flagship', price: 2 },
          { type: 'setPrice', modelId: 'utility', price: 18 },
          {
            type: 'setTrainingReservation',
            runId: 'run-1',
            reservedGpus: 30,
          },
          {
            type: 'setResearchBudget',
            dollarsPerQuarter: 1_200_000,
          },
          { type: 'deploy', modelId: 'ready', price: 20 },
        ],
      },
      {
        source: 'service',
        actions: [
          { type: 'setRentedGpus', count: 80 },
          { type: 'setPrice', modelId: 'flagship', price: 12 },
          {
            type: 'setTrainingAutoReserve',
            runId: 'run-1',
            autoReserve: true,
          },
          { type: 'setResearchFocus', nodeId: 'quantization' },
        ],
      },
    ];

    expect(composeRivalActions(groups)).toEqual([
      { type: 'setRentedGpus', count: 80 },
      { type: 'setPrice', modelId: 'flagship', price: 12 },
      {
        type: 'setTrainingAutoReserve',
        runId: 'run-1',
        autoReserve: true,
      },
      { type: 'setResearchFocus', nodeId: 'quantization' },
      { type: 'setPrice', modelId: 'utility', price: 18 },
      {
        type: 'setResearchBudget',
        dollarsPerQuarter: 1_200_000,
      },
      { type: 'deploy', modelId: 'ready', price: 20 },
      {
        type: 'setResearchQueue',
        nodeIds: ['syntheticData'],
      },
    ]);
  });

  it('keeps research budget, focus, and queue as distinct controls', () => {
    const result = composeRivalActions([
      {
        source: 'program',
        actions: [
          {
            type: 'setResearchQueue',
            nodeIds: ['syntheticData', 'longContext'],
          },
        ],
      },
      {
        source: 'core',
        actions: [
          {
            type: 'setResearchBudget',
            dollarsPerQuarter: 900_000,
          },
        ],
      },
      {
        source: 'service',
        actions: [
          { type: 'setResearchFocus', nodeId: 'quantization' },
        ],
      },
    ]);

    expect(result.map(actionControlSlot)).toEqual([
      'research:focus',
      'research:budget',
      'research:queue',
    ]);
  });

  it('arbitrates each funded-program setting per program and one funding-round start', () => {
    const result = composeRivalActions([
      {
        source: 'program',
        actions: [
          v07Action({
            type: 'setResearchProgramBudgets',
            programId: 'research-1',
            cashBudgetPerDay: 10,
            computeBudgetPerDay: 2,
          }),
          v07Action({
            type: 'setResearchProgramBudgets',
            programId: 'research-2',
            cashBudgetPerDay: 20,
            computeBudgetPerDay: 4,
          }),
          v07Action({ type: 'startFundingRound', stage: 'series-b' }),
        ],
      },
      {
        source: 'core',
        actions: [
          v07Action({
            type: 'setResearchTalentAllocation',
            programId: 'research-1',
            requestedTalentCapacity: 8,
          }),
          v07Action({
            type: 'setResearchProgramActive',
            programId: 'research-1',
            active: false,
          }),
          v07Action({ type: 'startFundingRound', stage: 'series-a' }),
        ],
      },
      {
        source: 'service',
        actions: [
          v07Action({
            type: 'setResearchProgramBudgets',
            programId: 'research-1',
            cashBudgetPerDay: 90,
            computeBudgetPerDay: 9,
          }),
        ],
      },
      {
        source: 'funding',
        actions: [
          v07Action({ type: 'startFundingRound', stage: 'growth' }),
        ],
      },
    ]);

    expect(result).toEqual([
      { type: 'startFundingRound', stage: 'growth' },
      {
        type: 'setResearchProgramBudgets',
        programId: 'research-1',
        cashBudgetPerDay: 90,
        computeBudgetPerDay: 9,
      },
      {
        type: 'setResearchTalentAllocation',
        programId: 'research-1',
        requestedTalentCapacity: 8,
      },
      {
        type: 'setResearchProgramActive',
        programId: 'research-1',
        active: false,
      },
      {
        type: 'setResearchProgramBudgets',
        programId: 'research-2',
        cashBudgetPerDay: 20,
        computeBudgetPerDay: 4,
      },
    ]);
    expect(
      result.map((action) => actionControlSlot(action)),
    ).toEqual([
      'funding:start',
      'research:program:research-1:budgets',
      'research:program:research-1:talent',
      'research:program:research-1:active',
      'research:program:research-2:budgets',
    ]);
  });

  it('arbitrates one public-incumbent capital-budget request', () => {
    const result = composeRivalActions([
      {
        source: 'program',
        actions: [
          v07Action({
            type: 'requestIncumbentCapitalBudget',
            amount: 5_000_000,
          }),
        ],
      },
      {
        source: 'funding',
        actions: [
          v07Action({
            type: 'requestIncumbentCapitalBudget',
            amount: 10_000_000,
          }),
        ],
      },
    ]);

    expect(result).toEqual([
      {
        type: 'requestIncumbentCapitalBudget',
        amount: 10_000_000,
      },
    ]);
    expect(actionControlSlot(result[0]!)).toBe(
      'finance:incumbent-budget-request',
    );
  });

  it('arbitrates duplicate funded-program starts and aggregate hires by durable identity', () => {
    const result = composeRivalActions([
      {
        source: 'core',
        actions: [
          v07Action({
            type: 'startResearchProgram',
            definitionId: 'architecture-recipes',
            cashBudgetPerDay: 100,
            computeBudgetPerDay: 10,
            requestedTalentCapacity: 8,
          }),
          v07Action({
            type: 'hireAggregateTalent',
            domain: 'architectures',
            headcount: 3,
          }),
        ],
      },
      {
        source: 'program',
        actions: [
          v07Action({
            type: 'startResearchProgram',
            definitionId: 'architecture-recipes',
            cashBudgetPerDay: 80,
            computeBudgetPerDay: 8,
            requestedTalentCapacity: 6,
          }),
          v07Action({
            type: 'hireAggregateTalent',
            domain: 'architectures',
            headcount: 2,
          }),
          v07Action({
            type: 'hireAggregateTalent',
            domain: 'automation',
            headcount: 1,
          }),
        ],
      },
    ]);

    expect(result).toEqual([
      {
        type: 'startResearchProgram',
        definitionId: 'architecture-recipes',
        cashBudgetPerDay: 100,
        computeBudgetPerDay: 10,
        requestedTalentCapacity: 8,
      },
      {
        type: 'hireAggregateTalent',
        domain: 'architectures',
        headcount: 3,
      },
      {
        type: 'hireAggregateTalent',
        domain: 'automation',
        headcount: 1,
      },
    ]);
  });

  it('emits at most one purchase and rental command across all plans', () => {
    const result = composeRivalActions([
      {
        source: 'program',
        actions: [
          { type: 'buyGpus', count: 20 },
          { type: 'setRentedGpus', count: 30 },
        ],
      },
      {
        source: 'core',
        actions: [
          { type: 'buyGpus', count: 10 },
          { type: 'setRentedGpus', count: 40 },
        ],
      },
      {
        source: 'service',
        actions: [
          { type: 'buyGpus', count: 3 },
          { type: 'buyGpus', count: 4 },
          { type: 'setRentedGpus', count: 50 },
          { type: 'setRentedGpus', count: 60 },
        ],
      },
    ]);

    expect(result).toEqual([
      { type: 'buyGpus', count: 3 },
      { type: 'setRentedGpus', count: 50 },
    ]);
  });

  it('arbitrates price per model and training allocation per run', () => {
    const result = composeRivalActions([
      {
        source: 'program',
        actions: [
          { type: 'setPrice', modelId: 'm1', price: 5 },
          { type: 'setPrice', modelId: 'm2', price: 6 },
          {
            type: 'setTrainingReservation',
            runId: 'run-1',
            reservedGpus: 20,
          },
          {
            type: 'setTrainingReservation',
            runId: 'run-2',
            reservedGpus: 25,
          },
        ],
      },
      {
        source: 'service',
        actions: [
          { type: 'setPrice', modelId: 'm1', price: 9 },
          {
            type: 'setTrainingAutoReserve',
            runId: 'run-1',
            autoReserve: true,
          },
        ],
      },
    ]);

    expect(result).toEqual([
      { type: 'setPrice', modelId: 'm1', price: 9 },
      {
        type: 'setTrainingAutoReserve',
        runId: 'run-1',
        autoReserve: true,
      },
      { type: 'setPrice', modelId: 'm2', price: 6 },
      {
        type: 'setTrainingReservation',
        runId: 'run-2',
        reservedGpus: 25,
      },
    ]);
  });

  it('is deterministic, pure, and preserves non-control commands', () => {
    const serviceActions = Object.freeze([
      Object.freeze({ type: 'acquireDataSource', sourceId: 'publisherDeal' }),
    ]) satisfies readonly PlayerAction[];
    const coreActions = Object.freeze([
      Object.freeze({ type: 'deploy', modelId: 'ready', price: 22 }),
      Object.freeze({ type: 'releaseOpenWeights', modelId: 'legacy' }),
    ]) satisfies readonly PlayerAction[];
    const groups = Object.freeze([
      Object.freeze({ source: 'core', actions: coreActions }),
      Object.freeze({ source: 'service', actions: serviceActions }),
    ]) satisfies readonly RivalActionGroup[];
    const before = structuredClone(groups);

    const first = composeRivalActions(groups);
    const second = composeRivalActions(groups);

    expect(first).toEqual([
      { type: 'acquireDataSource', sourceId: 'publisherDeal' },
      { type: 'deploy', modelId: 'ready', price: 22 },
      { type: 'releaseOpenWeights', modelId: 'legacy' },
    ]);
    expect(second).toEqual(first);
    expect(groups).toEqual(before);
  });
});
