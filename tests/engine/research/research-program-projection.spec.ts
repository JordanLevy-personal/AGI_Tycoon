import { describe, expect, it } from 'vitest';
import {
  projectResearchProgramCompletion,
} from '../../../src/engine/research/ResearchProgramProjection';
import type {
  ResearchProgramDefinition,
  ResearchProgramRules,
} from '../../../src/engine/research/contracts';

const RULES: ResearchProgramRules = {
  baseDailyWork: 1,
  minimumTalentQualityFactor: 0.5,
  maximumTalentQualityFactor: 1.5,
  maximumPrograms: 8,
  maximumEffectFacts: 32,
  maximumProgramSequence: 1_000_000,
};

const DEFINITION: ResearchProgramDefinition = {
  id: 'horizon-test',
  version: 1,
  name: 'Horizon Test',
  domain: 'architectures',
  prerequisiteDefinitionIds: [],
  requiredWork: 2,
  minimumCashPerDay: 25,
  usefulCashPerDay: 100,
  minimumComputePerDay: 4,
  usefulComputePerDay: 16,
  talent: {
    domain: 'architectures',
    minimumCapacity: 2,
    usefulCapacity: 10,
  },
  effects: [],
};

describe('v0.7 research-program completion projection', () => {
  it('uses the executor resource, quality, and automation law in one exact trace', () => {
    expect(
      projectResearchProgramCompletion({
        definition: DEFINITION,
        progress: 0,
        cashPerDay: 100,
        computePerDay: 8,
        requestedTalentCapacity: 10,
        talentQuality: 1.25,
        rules: RULES,
        researchAutomationMultiplier: 1.2,
        startDay: 1_079,
        finalDay: 1_080,
      }),
    ).toEqual({
      definitionId: 'horizon-test',
      startDay: 1_079,
      finalDay: 1_080,
      availableDays: 2,
      progressBefore: 0,
      remainingWork: 2,
      resourceRatios: {
        cash: 1,
        compute: 0.5,
        talent: 1,
      },
      throughputRatio: 0.5,
      talentQualityFactor: 1.25,
      researchAutomationMultiplier: 1.2,
      effectiveBaseDailyWork: 1.2,
      dailyWork: 0.75,
      projectedWork: 1.5,
      canComplete: false,
    });
  });

  it('allows completion on the exact final inclusive day and rejects one day less', () => {
    const exact = projectResearchProgramCompletion({
      definition: DEFINITION,
      progress: 0,
      cashPerDay: 100,
      computePerDay: 16,
      requestedTalentCapacity: 10,
      talentQuality: 1,
      rules: RULES,
      researchAutomationMultiplier: 1,
      startDay: 1_079,
      finalDay: 1_080,
    });
    const short = projectResearchProgramCompletion({
      definition: DEFINITION,
      progress: 0,
      cashPerDay: 100,
      computePerDay: 16,
      requestedTalentCapacity: 10,
      talentQuality: 1,
      rules: RULES,
      researchAutomationMultiplier: 1,
      startDay: 1_080,
      finalDay: 1_080,
    });

    expect(exact).toMatchObject({
      availableDays: 2,
      dailyWork: 1,
      projectedWork: 2,
      completionDay: 1_080,
      canComplete: true,
    });
    expect(short).toMatchObject({
      availableDays: 1,
      projectedWork: 1,
      canComplete: false,
    });
    expect(short).not.toHaveProperty('completionDay');
  });
});
