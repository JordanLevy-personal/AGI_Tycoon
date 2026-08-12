import { describe, expect, it } from 'vitest';
import {
  createDatasetSelectionResolver,
  type CorpusDescriptor,
  type DatasetSelectionResolutionContext,
  type DatasetSelectionResolutionIssueCode,
} from '../../../src/engine/training/DatasetSelectionResolver';
import type { DatasetSelection } from '../../../src/engine/training/contracts';
import { deepFreeze, expectDeepFrozen } from './fixtures';

const CORPUS_CATALOG = [
  {
    id: 'licensed-code',
    availableTokensB: 300,
    dataQualityFactor: 1.15,
    benchmarkBias: { coding: 1.3 },
    segmentBias: { developers: 1.25 },
  },
  {
    id: 'publisher-text',
    availableTokensB: 300,
    dataQualityFactor: 1.12,
    benchmarkBias: { knowledge: 1.2, alignment: 1.1 },
    segmentBias: { enterprise: 1.2 },
  },
] as const satisfies readonly CorpusDescriptor[];

function context(
  ownedCorpusIds: readonly string[] = ['licensed-code', 'publisher-text'],
): DatasetSelectionResolutionContext {
  return {
    ownedCorpusIds,
    corpusCatalog: CORPUS_CATALOG,
    maximumTokenBudgetB: 200,
  };
}

function oneCorpusSelection(
  corpusId = 'licensed-code',
  tokensB = 200,
): DatasetSelection {
  return {
    slices: [{ corpusId, tokensB }],
    totalTokensB: tokensB,
    syntheticShare: 0,
  };
}

function resolvedOrThrow(
  result: ReturnType<
    ReturnType<typeof createDatasetSelectionResolver>['resolve']
  >,
) {
  expect(result.valid).toBe(true);
  expect(result.issues).toEqual([]);
  if (!result.valid || !result.resolved) {
    throw new Error('Expected one resolved dataset selection');
  }
  return result.resolved;
}

describe('v0.5 DatasetSelectionResolver contract', () => {
  it('applies effects from selected corpora only', () => {
    const result = createDatasetSelectionResolver().resolve(
      oneCorpusSelection('licensed-code'),
      context(),
    );
    const resolved = resolvedOrThrow(result);

    expect(resolved.dataQualityFactor).toBeCloseTo(1.15, 8);
    expect(resolved.benchmarkBias).toEqual({
      knowledge: 1,
      reasoning: 1,
      coding: 1.3,
      alignment: 1,
    });
    expect(resolved.segmentBias).toEqual({
      developers: 1.25,
      enterprise: 1,
      massMarket: 1,
    });
    expect(resolved.reasons.map((reason) => reason.corpusId)).toEqual([
      'licensed-code',
    ]);
    expect(resolved.reasons.map((reason) => reason.corpusId)).not.toContain(
      'publisher-text',
    );
  });

  it('rejects empty, duplicate, unowned, and over-budget selections', () => {
    const cases: readonly [
      string,
      DatasetSelection,
      DatasetSelectionResolutionContext,
      DatasetSelectionResolutionIssueCode,
    ][] = [
      [
        'empty',
        { slices: [], totalTokensB: 0, syntheticShare: 0 },
        context(),
        'empty-selection',
      ],
      [
        'duplicate',
        {
          slices: [
            { corpusId: 'licensed-code', tokensB: 100 },
            { corpusId: 'licensed-code', tokensB: 100 },
          ],
          totalTokensB: 200,
          syntheticShare: 0,
        },
        context(),
        'duplicate-corpus',
      ],
      [
        'unowned',
        oneCorpusSelection('publisher-text'),
        context(['licensed-code']),
        'unowned-corpus',
      ],
      [
        'over-budget',
        oneCorpusSelection('licensed-code', 250),
        context(),
        'token-budget-exceeded',
      ],
    ];
    const resolver = createDatasetSelectionResolver();

    for (const [label, selection, resolutionContext, expectedCode] of cases) {
      const result = resolver.resolve(selection, resolutionContext);
      expect(result.valid, label).toBe(false);
      expect(result.resolved, label).toBeUndefined();
      expect(
        result.issues.map((issue) => issue.code),
        label,
      ).toEqual([expectedCode]);
      expect(result.issues[0]?.message.trim().length, label).toBeGreaterThan(0);
    }
  });

  it('does not mutate inputs and returns a detached, deeply immutable result', () => {
    const selection = deepFreeze(oneCorpusSelection());
    const resolutionContext = deepFreeze(structuredClone(context()));
    const before = structuredClone({ selection, resolutionContext });

    const result = createDatasetSelectionResolver().resolve(
      selection,
      resolutionContext,
    );
    const resolved = resolvedOrThrow(result);

    expect({ selection, resolutionContext }).toEqual(before);
    expect(resolved.selection).toEqual(selection);
    expect(resolved.selection).not.toBe(selection);
    expect(resolved.selection.slices).not.toBe(selection.slices);
    expectDeepFrozen(result);
  });

  it('cannot retroactively change effects already captured by an existing model', () => {
    const resolver = createDatasetSelectionResolver();
    const publisher = resolvedOrThrow(
      resolver.resolve(oneCorpusSelection('publisher-text'), context()),
    );
    const existingModel = deepFreeze({
      id: 'existing-model',
      dataQualityFactor: publisher.dataQualityFactor,
      benchmarkBias: { ...publisher.benchmarkBias },
      segmentBias: { ...publisher.segmentBias },
      dataset: publisher.selection,
    });
    const before = structuredClone(existingModel);

    const nextPlan = resolvedOrThrow(
      resolver.resolve(oneCorpusSelection('licensed-code'), context()),
    );

    expect(existingModel).toEqual(before);
    expect(nextPlan.dataQualityFactor).not.toBe(existingModel.dataQualityFactor);
    expect(nextPlan.segmentBias).not.toEqual(existingModel.segmentBias);
  });
});
