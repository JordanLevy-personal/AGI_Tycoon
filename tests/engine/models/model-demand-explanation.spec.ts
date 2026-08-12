import { describe, expect, it } from 'vitest';
import { createArchitectureCatalog } from '../../../src/engine/models/ArchitectureCatalog';
import { createModelDemandExplainer } from '../../../src/engine/models/ModelDemandExplanation';
import { createModelIdentityGenerator } from '../../../src/engine/models/ModelIdentityGenerator';
import type {
  DemandStrengthTerm,
  ModelSegment,
} from '../../../src/engine/models/contracts';
import { expectDeepFrozen } from '../training/fixtures';
import {
  ARCHITECTURES,
  DEMAND_RULES,
  GENERATOR_RULES,
  identityInput,
} from './fixtures';

const SEGMENTS = [
  'developers',
  'enterprise',
  'massMarket',
] as const satisfies readonly ModelSegment[];

function strongestSegment(
  strengths: readonly { segment: ModelSegment; strength: number }[],
): ModelSegment {
  return [...strengths].sort((left, right) => right.strength - left.strength)[0]
    .segment;
}

function expectNamedTerm(term: DemandStrengthTerm): void {
  expect(['benchmark', 'trait', 'dataset', 'perception']).toContain(
    term.sourceKind,
  );
  expect(term.sourceId.trim()).not.toBe('');
  expect(term.message.trim()).not.toBe('');
  expect(Number.isFinite(term.multiplier)).toBe(true);
  expect(term.multiplier).toBeGreaterThan(0);
}

describe('v0.5 explained model segment strength', () => {
  it('makes three neutral-price plan identities strongest in different segments', () => {
    const generator = createModelIdentityGenerator(
      createArchitectureCatalog(ARCHITECTURES),
      GENERATOR_RULES,
    );
    const explainer = createModelDemandExplainer(DEMAND_RULES);
    const cases = [
      ['developer', 'developers'],
      ['enterprise', 'enterprise'],
      ['massMarket', 'massMarket'],
    ] as const;

    for (const [archetype, expectedSegment] of cases) {
      const identity = generator.create(identityInput(archetype));
      const explanation = explainer.explain(identity);
      expect(strongestSegment(explanation.segments)).toBe(expectedSegment);
      expect(explanation.segments.map((entry) => entry.segment)).toEqual(
        SEGMENTS,
      );
    }
  });

  it('names and reconciles every benchmark, trait, dataset, and perception multiplier', () => {
    const identity = createModelIdentityGenerator(
      createArchitectureCatalog(ARCHITECTURES),
      GENERATOR_RULES,
    ).create(identityInput('developer'));
    const explanation = createModelDemandExplainer(DEMAND_RULES).explain(
      identity,
    );

    for (const segment of explanation.segments) {
      for (const term of segment.terms) {
        expectNamedTerm(term);
      }
      expect(new Set(segment.terms.map((term) => term.sourceKind))).toEqual(
        new Set(['benchmark', 'trait', 'dataset', 'perception']),
      );
      const reconciled = segment.terms.reduce(
        (strength, term) => strength * term.multiplier,
        1,
      );
      expect(segment.strength).toBeCloseTo(reconciled, 10);
    }
    expectDeepFrozen(explanation);
  });
});
