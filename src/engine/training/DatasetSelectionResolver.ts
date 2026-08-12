import type {
  BenchmarkId,
  BenchmarkVector,
  DatasetSelection,
} from './contracts';

export type TrainingSegment = 'developers' | 'enterprise' | 'massMarket';

export interface CorpusDescriptor {
  readonly id: string;
  readonly availableTokensB: number;
  readonly dataQualityFactor: number;
  readonly benchmarkBias?: Partial<Readonly<Record<BenchmarkId, number>>>;
  readonly segmentBias?: Partial<Readonly<Record<TrainingSegment, number>>>;
}

export interface DatasetSelectionResolutionContext {
  readonly ownedCorpusIds: readonly string[];
  readonly corpusCatalog: readonly CorpusDescriptor[];
  readonly maximumTokenBudgetB: number;
}

export type DatasetSelectionResolutionIssueCode =
  | 'empty-selection'
  | 'invalid-allocation'
  | 'duplicate-corpus'
  | 'unknown-corpus'
  | 'unowned-corpus'
  | 'dataset-total-mismatch'
  | 'token-budget-exceeded'
  | 'corpus-capacity-exceeded'
  | 'invalid-synthetic-share';

export interface DatasetSelectionResolutionIssue {
  readonly code: DatasetSelectionResolutionIssueCode;
  readonly message: string;
}

export interface DatasetSelectionReason {
  readonly corpusId: string;
  readonly message: string;
}

export interface ResolvedDatasetSelection {
  readonly selection: DatasetSelection;
  readonly dataQualityFactor: number;
  readonly benchmarkBias: BenchmarkVector;
  readonly segmentBias: Readonly<Record<TrainingSegment, number>>;
  readonly reasons: readonly DatasetSelectionReason[];
}

export interface DatasetSelectionResolution {
  readonly valid: boolean;
  readonly issues: readonly DatasetSelectionResolutionIssue[];
  readonly resolved?: ResolvedDatasetSelection;
}

export interface DatasetSelectionResolver {
  resolve(
    selection: DatasetSelection,
    context: DatasetSelectionResolutionContext,
  ): DatasetSelectionResolution;
}

const BENCHMARKS = [
  'knowledge',
  'reasoning',
  'coding',
  'alignment',
] as const satisfies readonly BenchmarkId[];

const SEGMENTS = [
  'developers',
  'enterprise',
  'massMarket',
] as const satisfies readonly TrainingSegment[];

const TOTAL_TOLERANCE = 1e-9;

function round(value: number): number {
  return Math.round(value * 1_000_000_000_000) / 1_000_000_000_000;
}

function invalid(
  code: DatasetSelectionResolutionIssueCode,
  message: string,
): DatasetSelectionResolution {
  const issue = Object.freeze({ code, message });
  return Object.freeze({
    valid: false,
    issues: Object.freeze([issue]),
  });
}

function cloneSelection(selection: DatasetSelection): DatasetSelection {
  return Object.freeze({
    slices: Object.freeze(
      selection.slices.map((slice) => Object.freeze({ ...slice })),
    ),
    totalTokensB: selection.totalTokensB,
    syntheticShare: selection.syntheticShare,
  });
}

function validateSelection(
  selection: DatasetSelection,
  context: DatasetSelectionResolutionContext,
): DatasetSelectionResolution | undefined {
  if (selection.slices.length === 0) {
    return invalid(
      'empty-selection',
      'Select at least one corpus for this training run.',
    );
  }
  if (
    selection.slices.some(
      (slice) =>
        slice.corpusId.trim() === '' ||
        !Number.isFinite(slice.tokensB) ||
        slice.tokensB <= 0,
    )
  ) {
    return invalid(
      'invalid-allocation',
      'Each selected corpus needs an ID and a positive finite token amount.',
    );
  }

  const selectedIds = selection.slices.map((slice) => slice.corpusId);
  if (new Set(selectedIds).size !== selectedIds.length) {
    return invalid(
      'duplicate-corpus',
      'Each corpus can appear only once in one training plan.',
    );
  }
  const catalogById = new Map(
    context.corpusCatalog.map((descriptor) => [descriptor.id, descriptor]),
  );
  if (selectedIds.some((corpusId) => !catalogById.has(corpusId))) {
    return invalid(
      'unknown-corpus',
      'The selection contains a corpus that is not in the corpus catalog.',
    );
  }
  if (
    selectedIds.some((corpusId) => !context.ownedCorpusIds.includes(corpusId))
  ) {
    return invalid(
      'unowned-corpus',
      'The lab does not own every corpus in this training plan.',
    );
  }

  const allocatedTokensB = selection.slices.reduce(
    (sum, slice) => sum + slice.tokensB,
    0,
  );
  if (
    !Number.isFinite(selection.totalTokensB) ||
    Math.abs(selection.totalTokensB - allocatedTokensB) > TOTAL_TOLERANCE
  ) {
    return invalid(
      'dataset-total-mismatch',
      'The dataset total must equal the sum of selected corpus allocations.',
    );
  }
  if (
    !Number.isFinite(context.maximumTokenBudgetB) ||
    selection.totalTokensB > context.maximumTokenBudgetB
  ) {
    return invalid(
      'token-budget-exceeded',
      'The selected dataset is larger than this training plan allows.',
    );
  }
  if (
    selection.slices.some((slice) => {
      const descriptor = catalogById.get(slice.corpusId);
      return (
        !descriptor ||
        !Number.isFinite(descriptor.availableTokensB) ||
        slice.tokensB > descriptor.availableTokensB
      );
    })
  ) {
    return invalid(
      'corpus-capacity-exceeded',
      'A selected allocation is larger than its corpus can supply.',
    );
  }
  if (
    !Number.isFinite(selection.syntheticShare) ||
    selection.syntheticShare < 0 ||
    selection.syntheticShare > 1
  ) {
    return invalid(
      'invalid-synthetic-share',
      'The synthetic-data share must be between zero and one.',
    );
  }
  return undefined;
}

function weightedFactor(
  selection: DatasetSelection,
  descriptors: ReadonlyMap<string, CorpusDescriptor>,
  factor: (descriptor: CorpusDescriptor) => number,
): number {
  const weightedDelta = selection.slices.reduce((sum, slice) => {
    const descriptor = descriptors.get(slice.corpusId);
    if (!descriptor) {
      return sum;
    }
    const weight = slice.tokensB / selection.totalTokensB;
    return sum + weight * (factor(descriptor) - 1);
  }, 0);
  return round(1 + weightedDelta);
}

function resolveSelection(
  selection: DatasetSelection,
  context: DatasetSelectionResolutionContext,
): DatasetSelectionResolution {
  const failure = validateSelection(selection, context);
  if (failure) {
    return failure;
  }
  const descriptors = new Map(
    context.corpusCatalog.map((descriptor) => [descriptor.id, descriptor]),
  );
  const dataQualityFactor = weightedFactor(
    selection,
    descriptors,
    (descriptor) => descriptor.dataQualityFactor,
  );
  const benchmarkBias = Object.freeze(
    Object.fromEntries(
      BENCHMARKS.map((benchmark) => [
        benchmark,
        weightedFactor(
          selection,
          descriptors,
          (descriptor) => descriptor.benchmarkBias?.[benchmark] ?? 1,
        ),
      ]),
    ) as Record<BenchmarkId, number>,
  );
  const segmentBias = Object.freeze(
    Object.fromEntries(
      SEGMENTS.map((segment) => [
        segment,
        weightedFactor(
          selection,
          descriptors,
          (descriptor) => descriptor.segmentBias?.[segment] ?? 1,
        ),
      ]),
    ) as Record<TrainingSegment, number>,
  );
  const reasons = Object.freeze(
    selection.slices.map((slice) =>
      Object.freeze({
        corpusId: slice.corpusId,
        message: `${slice.corpusId} supplies ${round(
          (slice.tokensB / selection.totalTokensB) * 100,
        )}% of the selected training tokens.`,
      }),
    ),
  );
  const resolved = Object.freeze({
    selection: cloneSelection(selection),
    dataQualityFactor,
    benchmarkBias,
    segmentBias,
    reasons,
  });
  return Object.freeze({
    valid: true,
    issues: Object.freeze([]),
    resolved,
  });
}

/** Create the pure per-run resolver. It never reads or changes a model. */
export function createDatasetSelectionResolver(): DatasetSelectionResolver {
  return Object.freeze({ resolve: resolveSelection });
}
