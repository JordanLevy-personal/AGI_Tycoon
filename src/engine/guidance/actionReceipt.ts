import { findDataSource } from '../data/dataSources';
import { findTechNode } from '../data/techTree';
import { getResearchProgramDefinition } from '../research/programCatalog';
import type { ActorActionOutcome, GameState } from '../types';
import type { ActionReceipt } from './types';

export interface ActionReceiptInput {
  before: GameState;
  after: GameState;
  outcome: ActorActionOutcome;
}

function modelName(state: GameState, modelId: string): string {
  return state.models.find((model) => model.id === modelId)?.name ?? modelId;
}

function compactMoney(amount: number): string {
  const absolute = Math.abs(amount);
  if (absolute >= 1_000_000_000) return `$${(amount / 1_000_000_000).toFixed(1)}B`;
  if (absolute >= 1_000_000) return `$${(amount / 1_000_000).toFixed(1)}M`;
  if (absolute >= 1_000) return `$${(amount / 1_000).toFixed(0)}K`;
  return `$${amount.toFixed(0)}`;
}

function researchProgramName(state: GameState, programId: string): string {
  const program = state.research.portfolio?.programs.find(
    (candidate) => candidate.id === programId,
  );
  if (!program) return programId;
  return (
    getResearchProgramDefinition(
      program.definitionId,
      program.definitionVersion,
    )?.name ?? program.definitionId
  );
}

function startedResearchProgramName(
  before: GameState,
  after: GameState,
  definitionId: string,
): string {
  const previousIds = new Set(
    before.research.portfolio?.programs.map((program) => program.id) ?? [],
  );
  const program = after.research.portfolio?.programs.find(
    (candidate) =>
      candidate.definitionId === definitionId && !previousIds.has(candidate.id),
  );
  return program
    ? researchProgramName(after, program.id)
    : definitionId;
}

function fundingStageLabel(
  stage: 'series-a' | 'series-b' | 'growth',
): string {
  if (stage === 'series-a') return 'Series A';
  if (stage === 'series-b') return 'Series B';
  return 'Growth';
}

function talentDomainLabel(domain: string): string {
  return domain === 'architectures' ? 'architecture' : domain;
}

export function buildActionReceipt(
  input: ActionReceiptInput,
): ActionReceipt | undefined {
  const { before, after, outcome } = input;
  if (
    outcome.origin !== 'player' ||
    outcome.actorId !== 'player' ||
    outcome.outcome !== 'accepted'
  ) {
    return undefined;
  }

  const action = outcome.action;
  const base = {
    tone: 'success' as const,
    actionType: action.type,
  };

  switch (action.type) {
    case 'requestIncumbentCapitalBudget':
      return undefined;
    case 'buyGpus': {
      // Compute market v2: an order joins the producer's queue rather than
      // going straight into transit, so the receipt reads the queue and quotes
      // the ETA the queue derived — the number that will keep moving.
      const placed = after.gpuMarket.producer.queue.find(
        (order) =>
          !before.gpuMarket.producer.queue.some((earlier) => earlier.id === order.id),
      );
      const units = placed?.units ?? 0;
      const eta = placed?.etaDays;
      return {
        ...base,
        title: 'GPU order placed',
        detail:
          eta === undefined
            ? `${units.toLocaleString()} GPUs ordered.`
            : `${units.toLocaleString()} GPUs ordered; ~${eta} days out at today's queue.`,
      };
    }
    case 'setRentedGpus':
      return {
        ...base,
        title: 'Rental fleet updated',
        detail: `${after.company.rentedGpus.toLocaleString()} rented GPUs are available immediately.`,
      };
    case 'setAutoRent':
      return {
        ...base,
        title: action.enabled ? 'Auto-rent on' : 'Auto-rent off',
        detail: action.enabled
          ? `The engine will rent to meet the book, never above ${compactMoney(
              after.company.autoRent?.maxRatePerQuarter ?? 0,
            )}/GPU/quarter.`
          : 'Rentals are back under manual control.',
      };
    case 'setPrice':
      return {
        ...base,
        title: 'Price updated',
        detail: `${modelName(after, action.modelId)} is now ${compactMoney(action.price)}/1M tokens.`,
      };
    case 'setResearchBudget':
      return {
        ...base,
        title: 'R&D budget updated',
        detail: `${compactMoney(action.dollarsPerQuarter)} committed per quarter.`,
      };
    case 'setResearchFocus':
      return {
        ...base,
        title: 'Research focused',
        detail: `${findTechNode(action.nodeId)?.name ?? action.nodeId} is now the active program.`,
      };
    case 'setResearchQueue':
      return {
        ...base,
        title: 'Research queue updated',
        detail: `${action.nodeIds.length} research ${
          action.nodeIds.length === 1 ? 'program' : 'programs'
        } queued.`,
      };
    case 'startResearchProgram':
      return {
        ...base,
        title: 'Research program started',
        detail:
          `${startedResearchProgramName(before, after, action.definitionId)} ` +
          `started at ${compactMoney(action.cashBudgetPerDay)}/day, ` +
          `${action.computeBudgetPerDay.toLocaleString()} GPUs/day, and ` +
          `${action.requestedTalentCapacity.toLocaleString()} talent capacity.`,
      };
    case 'setResearchProgramBudgets':
      return {
        ...base,
        title: 'Research budgets updated',
        detail:
          `${researchProgramName(after, action.programId)} now has ` +
          `${compactMoney(action.cashBudgetPerDay)}/day and ` +
          `${action.computeBudgetPerDay.toLocaleString()} GPUs/day.`,
      };
    case 'setResearchTalentAllocation':
      return {
        ...base,
        title: 'Research talent updated',
        detail:
          `${researchProgramName(after, action.programId)} now requests ` +
          `${action.requestedTalentCapacity.toLocaleString()} talent capacity.`,
      };
    case 'setResearchProgramActive':
      return {
        ...base,
        title: action.active
          ? 'Research program resumed'
          : 'Research program paused',
        detail: action.active
          ? `${researchProgramName(after, action.programId)} will use its configured resources.`
          : `${researchProgramName(after, action.programId)} will stop daily resource use.`,
      };
    case 'hireAggregateTalent': {
      const previousIds = new Set(
        before.company.talent?.pendingHires.map((hire) => hire.id) ?? [],
      );
      const hire = after.company.talent?.pendingHires.find(
        (candidate) => !previousIds.has(candidate.id),
      );
      const recruitingCost = hire?.recruitingCost ??
        Math.max(0, before.company.cash - after.company.cash);
      return {
        ...base,
        title: 'Talent search started',
        detail:
          `${action.headcount.toLocaleString()} ${talentDomainLabel(action.domain)} ` +
          `hires are due on day ${hire?.arrivesDay ?? 'pending'}; ` +
          `${compactMoney(recruitingCost)} recruiting cost booked.`,
      };
    }
    case 'startFundingRound': {
      const round = after.company.capital?.rounds.find(
        (candidate) => candidate.id === after.company.capital?.activeRoundId,
      );
      const stage = fundingStageLabel(action.stage);
      return {
        ...base,
        title: `${stage} round started`,
        detail: round
          ? `${stage} is preparing and closes on day ${round.closesDay}.`
          : `${stage} is preparing.`,
      };
    }
    case 'acquireDataSource': {
      const source = findDataSource(action.sourceId);
      const trustGain = Math.max(
        0,
        after.company.trust - before.company.trust,
      );
      return {
        ...base,
        title: 'Data acquired',
        detail: source
          ? `${source.name} secured${
              trustGain > 0 ? `; trust +${trustGain.toFixed(0)} now` : ''
            } and future training data quality improved.`
          : `${action.sourceId} is available to future training runs.`,
      };
    }
    case 'setDataPolicy':
      return {
        ...base,
        title: 'Data policy updated',
        detail: `${action.retention} now governs new retained interaction data.`,
      };
    case 'publishSubscriptionOffer':
      return {
        ...base,
        title: 'Offer published',
        detail: `${action.segmentId} users can now choose the ${action.kind} offer.`,
      };
    case 'repriceSubscriptionOffer':
      return {
        ...base,
        title: 'Offer repriced',
        detail: `Replacement terms were published for ${action.subscriptionPlanId}.`,
      };
    case 'startSyntheticDataProgram':
      return {
        ...base,
        title: 'Synthetic data started',
        detail: `${action.computePerDay.toLocaleString()} GPUs/day requested from ${modelName(after, action.generatorModelId)}.`,
      };
    case 'adjustSyntheticDataProgram':
      return {
        ...base,
        title: 'Synthetic data updated',
        detail: `${action.programId} now requests ${action.computePerDay.toLocaleString()} GPUs/day.`,
      };
    case 'stopSyntheticDataProgram':
      return {
        ...base,
        title: 'Synthetic data stopped',
        detail: `${action.programId} no longer consumes compute or cash.`,
      };
    case 'setCorpusSelection':
      return {
        ...base,
        title: 'Corpus selection updated',
        detail: `${action.selectedSourceIds.length} corpus ${
          action.selectedSourceIds.length === 1 ? 'source' : 'sources'
        } selected.`,
      };
    case 'startPretrain':
      return {
        ...base,
        title: 'Training started',
        detail:
          'plan' in action
            ? `${action.name} targets ${action.plan.computeBudgetGpuDays.toLocaleString()} GPU-days with ${(
                'allocationSharePercent' in action
                  ? action.allocationSharePercent
                  : action.initialAllocationSharePercent
              ).toLocaleString()}% of idle GPUs.`
            : `${action.name} targets ${action.targetGpuDays.toLocaleString()} GPU-days with ${action.reservedGpus.toLocaleString()} GPUs reserved.`,
      };
    case 'startPosttrain':
      return {
        ...base,
        title: 'Post-training started',
        detail: `${modelName(after, action.modelId)} targets ${action.targetGpuDays.toLocaleString()} GPU-days of alignment work.`,
      };
    case 'distill':
      return {
        ...base,
        title: 'Distillation started',
        detail: `${action.name} is learning from ${modelName(before, action.sourceModelId)}.`,
      };
    case 'setTrainingReservation':
      return {
        ...base,
        title: 'Training reservation updated',
        detail: `${action.reservedGpus.toLocaleString()} GPUs reserved for ${action.runId}.`,
      };
    case 'setTrainingAutoReserve':
      return {
        ...base,
        title: 'Training allocation updated',
        detail: action.autoReserve
          ? 'The run now soaks idle GPUs automatically.'
          : 'The run now uses its manual reservation.',
      };
    case 'setTrainingAllocation':
      return {
        ...base,
        title: 'Training allocation updated',
        detail: `${action.sharePercent.toLocaleString()}% of idle GPUs assigned to ${action.runId}.`,
      };
    case 'deploy':
      return {
        ...base,
        title: 'Model deployed',
        detail: `${modelName(after, action.modelId)} launched at ${compactMoney(action.price)}/1M tokens.`,
      };
    case 'deprecate':
      return {
        ...base,
        title: 'Model deprecated',
        detail: `${modelName(before, action.modelId)} has left service; migration and trust effects are live.`,
      };
    case 'releaseOpenWeights':
      return {
        ...base,
        title: 'Open weights released',
        detail: `${modelName(after, action.modelId)} is now compounding ecosystem reach.`,
      };
    case 'acceptFunding': {
      const previousOfferIds = new Set(
        before.company.capital?.acceptedAgreements.map(
          (agreement) => agreement.offer.id,
        ) ?? [],
      );
      const agreement = after.company.capital?.acceptedAgreements.find(
        (candidate) =>
          candidate.offer.id === action.offerId ||
          !previousOfferIds.has(candidate.offer.id),
      );
      if (agreement) {
        const proceeds = Math.max(
          0,
          after.company.cash - before.company.cash,
        );
        return {
          ...base,
          title: 'Funding accepted',
          detail:
            `${compactMoney(proceeds)} added from ${agreement.offer.investorId} ` +
            `in ${fundingStageLabel(agreement.offer.stage)}; founder ownership ` +
            `is ${(after.company.ownershipFraction * 100).toFixed(1)}%.`,
        };
      }
      const offer = before.pendingOffer;
      return {
        ...base,
        title: 'Funding accepted',
        detail: offer
          ? `${compactMoney(offer.amount)} added for ${(offer.equityFraction * 100).toFixed(0)}% equity.`
          : 'The funding round closed.',
      };
    }
  }
}
