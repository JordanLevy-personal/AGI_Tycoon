import type {
  TrainingPlan,
  TrainingPlanValidationContext,
  TrainingPlanValidationIssue,
  TrainingPlanValidationIssueCode,
  TrainingPlanValidationResult,
  TrainingPlanValidator,
} from './contracts';

const TOTAL_TOLERANCE = 1e-9;

function issue(
  code: TrainingPlanValidationIssueCode,
  path: string,
  message: string,
): TrainingPlanValidationIssue {
  return Object.freeze({ code, path, message });
}

function isPositiveFinite(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

function validatePlan(
  plan: TrainingPlan,
  context: TrainingPlanValidationContext,
): TrainingPlanValidationResult {
  const issues: TrainingPlanValidationIssue[] = [];

  if (plan.id.trim() === '') {
    issues.push(issue('invalid-plan-id', 'id', 'The training plan needs an ID.'));
  }
  if (!context.availableArchitectureIds.includes(plan.architectureId)) {
    issues.push(
      issue(
        'unknown-architecture',
        'architectureId',
        'The selected architecture is not available to this lab.',
      ),
    );
  }
  if (!isPositiveFinite(plan.parameterCountB)) {
    issues.push(
      issue(
        'invalid-parameter-count',
        'parameterCountB',
        'The parameter count must be a positive finite number.',
      ),
    );
  }
  if (!isPositiveFinite(plan.tokenBudgetB)) {
    issues.push(
      issue(
        'invalid-token-budget',
        'tokenBudgetB',
        'The token budget must be a positive finite number.',
      ),
    );
  }
  if (!isPositiveFinite(plan.computeBudgetGpuDays)) {
    issues.push(
      issue(
        'invalid-compute-budget',
        'computeBudgetGpuDays',
        'The compute budget must be a positive finite number.',
      ),
    );
  }

  const corpusIds = new Set<string>();
  let allocatedTokensB = 0;
  let hasDuplicate = false;
  let hasUnowned = false;
  let hasInvalidAllocation = false;
  if (plan.dataset.slices.length === 0) {
    issues.push(
      issue(
        'empty-dataset',
        'dataset.slices',
        'The dataset must contain at least one corpus allocation.',
      ),
    );
  }
  for (const slice of plan.dataset.slices) {
    if (slice.corpusId.trim() === '' || !isPositiveFinite(slice.tokensB)) {
      hasInvalidAllocation = true;
    }
    if (corpusIds.has(slice.corpusId)) {
      hasDuplicate = true;
    }
    corpusIds.add(slice.corpusId);
    if (!context.ownedCorpusIds.includes(slice.corpusId)) {
      hasUnowned = true;
    }
    if (Number.isFinite(slice.tokensB)) {
      allocatedTokensB += slice.tokensB;
    }
  }
  if (hasInvalidAllocation) {
    issues.push(
      issue(
        'invalid-corpus-allocation',
        'dataset.slices',
        'Each corpus allocation needs an ID and a positive finite token amount.',
      ),
    );
  }
  if (hasDuplicate) {
    issues.push(
      issue(
        'duplicate-corpus',
        'dataset.slices',
        'Each corpus can appear only once in a dataset selection.',
      ),
    );
  }
  if (hasUnowned) {
    issues.push(
      issue(
        'unowned-corpus',
        'dataset.slices',
        'The dataset contains a corpus that this lab does not own.',
      ),
    );
  }
  if (
    !isPositiveFinite(plan.dataset.totalTokensB) ||
    Math.abs(plan.dataset.totalTokensB - allocatedTokensB) > TOTAL_TOLERANCE
  ) {
    issues.push(
      issue(
        'dataset-total-mismatch',
        'dataset.totalTokensB',
        'The dataset token total must equal the sum of its corpus allocations.',
      ),
    );
  }
  if (
    isPositiveFinite(plan.tokenBudgetB) &&
    isPositiveFinite(plan.dataset.totalTokensB) &&
    Math.abs(plan.tokenBudgetB - plan.dataset.totalTokensB) > TOTAL_TOLERANCE
  ) {
    issues.push(
      issue(
        'token-budget-selection-mismatch',
        'tokenBudgetB',
        'The token budget must equal the selected dataset token total.',
      ),
    );
  }
  if (
    !Number.isFinite(plan.dataset.syntheticShare) ||
    plan.dataset.syntheticShare < 0 ||
    plan.dataset.syntheticShare > 1
  ) {
    issues.push(
      issue(
        'invalid-synthetic-share',
        'dataset.syntheticShare',
        'The synthetic-data share must be between zero and one.',
      ),
    );
  }

  const weights = Object.values(plan.objectiveWeights);
  const weightTotal = weights.reduce((sum, value) => sum + value, 0);
  if (
    weights.some((value) => !Number.isFinite(value) || value < 0) ||
    Math.abs(weightTotal - 1) > TOTAL_TOLERANCE
  ) {
    issues.push(
      issue(
        'objective-weights-not-normalized',
        'objectiveWeights',
        'Objective weights must be finite, non-negative, and sum to one.',
      ),
    );
  }
  if (
    !context.availableAllocationPolicyIds.includes(plan.allocationPolicyId)
  ) {
    issues.push(
      issue(
        'unknown-allocation-policy',
        'allocationPolicyId',
        'The selected allocation policy is not available to this lab.',
      ),
    );
  }

  const frozenIssues = Object.freeze([...issues]);
  return Object.freeze({
    valid: frozenIssues.length === 0,
    issues: frozenIssues,
  });
}

/** Create the shared player/rival validator. Actor identity is evidence only. */
export function createTrainingPlanValidator(): TrainingPlanValidator {
  return Object.freeze({ validate: validatePlan });
}
