import { advanceResearchBy, canFocus } from '../_research';
import type { Contribution, GameState } from '../types';
import type {
  EngineContext,
  SimulationSystem,
  SystemResult,
} from '../core/contracts';

const IDLE_WARNING = 'Research budget idle: no research focus selected';

/** Copy only the domain this system owns. `runDay` invokes this once for the
 * player and once per rival, so cloning the full market and every portfolio
 * here would make a small research extraction an avoidable simulation cost. */
function cloneForResearch(state: Readonly<GameState>): GameState {
  return {
    ...state,
    company: { ...state.company },
    research: {
      ...state.research,
      queue: [...state.research.queue],
      progress: { ...state.research.progress },
      unlocked: [...state.research.unlocked],
      multipliers: { ...state.research.multipliers },
    },
    accrual: {
      startValues: { ...state.accrual.startValues },
      contributions: Object.fromEntries(
        Object.entries(state.accrual.contributions).map(
          ([metric, contributions]) => [
            metric,
            contributions.map((contribution) => ({ ...contribution })),
          ],
        ),
      ),
      headlines: [...state.accrual.headlines],
      warnings: [...state.accrual.warnings],
    },
  };
}

function bookCash(
  state: GameState,
  context: EngineContext,
  amount: number,
): Contribution {
  const contribution: Contribution = {
    source: 'research',
    label: 'Research budget',
    amount,
  };
  state.company.cash += amount;
  if (state.accrual.startValues.cash === undefined) {
    state.accrual.startValues.cash = state.company.cash - amount;
  }
  const cash = state.accrual.contributions.cash ?? [];
  const existing = cash.find(
    (entry) =>
      entry.source === contribution.source && entry.label === contribution.label,
  );
  if (existing) {
    existing.amount += amount;
  } else {
    cash.push({ ...contribution });
  }
  state.accrual.contributions.cash = cash;
  context.trace.book('cash', contribution);
  return contribution;
}

export const dailyResearchSystem: SimulationSystem = {
  id: 'daily-research',
  phase: 'research',

  advance(state, context): SystemResult {
    const next = cloneForResearch(state);
    const events: SystemResult['events'][number][] = [];
    const contributions: Contribution[] = [];

    if (!next.research.focusNodeId && next.research.budgetPerQuarter > 0) {
      const eligibleId = next.research.queue.find(
        (nodeId) => canFocus(nodeId, next.research.unlocked).ok,
      );
      if (eligibleId) {
        next.research.focusNodeId = eligibleId;
        next.research.queue = next.research.queue.filter(
          (nodeId) => nodeId !== eligibleId,
        );
      }
    }

    if (!next.research.focusNodeId) {
      if (
        next.research.budgetPerQuarter > 0 &&
        !next.accrual.warnings.includes(IDLE_WARNING)
      ) {
        next.accrual.warnings.push(IDLE_WARNING);
      }
      return { state: next, events, contributions };
    }

    const dailyCost =
      next.research.budgetPerQuarter / context.rules.research.daysPerQuarter;
    if (dailyCost > 0) {
      contributions.push(bookCash(next, context, -dailyCost));
    }

    const points = dailyCost / context.rules.research.dollarsPerPoint;
    const result = advanceResearchBy(next.research, points);
    next.research = result.research;
    if (result.completedNode) {
      next.accrual.headlines.push(
        `${result.completedNode.name} research complete: ${result.completedNode.description}`,
      );
      events.push({
        kind: 'researchComplete',
        message: `${result.completedNode.name} research complete`,
      });
    }

    return { state: next, events, contributions };
  },
};
