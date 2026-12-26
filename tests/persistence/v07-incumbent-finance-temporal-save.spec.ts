import { describe, expect, it } from 'vitest';
import { V07_RULESET_ID } from '../../src/engine/core/rules';
import { runDay } from '../../src/engine/simulation';
import { createInitialState, currentDay } from '../../src/engine/state';
import type { GameState } from '../../src/engine/types';
import {
  canonicalStateHash,
  createSaveEnvelope,
  migrateSave,
  SaveMigrationError,
} from '../../src/persistence/saveEnvelope';

const CREATED_AT = '2026-08-13T20:00:00.000Z';

const DAY_50 = (() => {
  let state = createInitialState(70_751, { rulesetId: V07_RULESET_ID });
  for (let day = 1; day <= 50; day += 1) {
    state = runDay(state, []).state;
  }
  return state;
})();

/** Its own copy each time, because the tests below corrupt it. */
function liveIncumbentState(): GameState {
  return structuredClone(DAY_50);
}

function incumbent(state: GameState) {
  const rival = state.rivals.find(({ strategy }) => strategy === 'enterprise');
  if (!rival?.company.incumbentFinance) {
    throw new Error('Missing live public-incumbent finance state.');
  }
  return rival.company.incumbentFinance;
}

describe('schema-five public-incumbent finance temporal validation', () => {
  it('round-trips a settled request, approval, and program commitments exactly', () => {
    const state = liveIncumbentState();
    const finance = incumbent(state);

    expect(finance.capitalBudget.approvedDay).toBe(47);
    expect(finance.capitalBudget.approvedAmount).toBeGreaterThan(15_000_000);
    expect(finance.commitments.length).toBeGreaterThan(0);
    expect(finance.lastSettledDay).toBe(50);

    const envelope = createSaveEnvelope(state, {}, CREATED_AT);
    const restored = migrateSave(JSON.parse(JSON.stringify(envelope)) as unknown);

    expect(restored.state).toEqual(
      JSON.parse(JSON.stringify(envelope.state)) as GameState,
    );
    expect(canonicalStateHash(restored.state)).toBe(
      canonicalStateHash(envelope.state),
    );
  });

  it.each([
    'current last-settled day',
    'last-settled day',
    'approved day',
    'request day',
    'commitment day',
  ] as const)('rejects an invalid %s', (field) => {
    const state = liveIncumbentState();
    const finance = incumbent(state);
    const futureDay = currentDay(state) + 1;

    if (field === 'current last-settled day') {
      finance.lastSettledDay = currentDay(state);
    } else if (field === 'last-settled day') {
      finance.lastSettledDay = futureDay;
    } else if (field === 'approved day') {
      finance.capitalBudget.approvedDay = futureDay;
    } else if (field === 'request day') {
      finance.pendingBudgetRequest = {
        id: `capital-budget-request-${String(finance.nextBudgetRequestSequence).padStart(6, '0')}`,
        requestedDay: futureDay,
        decisionDay: futureDay + finance.approvalDecisionDelayDays,
        amount: 1,
      };
      finance.nextBudgetRequestSequence += 1;
    } else {
      finance.commitments.push({
        programId: 'future-program',
        committedDay: futureDay,
        amount: 1,
      });
      finance.capitalBudget.committedAmount += 1;
    }

    const envelope = createSaveEnvelope(
      liveIncumbentState(),
      {},
      CREATED_AT,
    ) as unknown as Record<string, unknown>;
    const envelopeState = envelope.state as GameState;
    const target = incumbent(envelopeState);
    Object.assign(target, structuredClone(finance));

    expect(() => migrateSave(envelope)).toThrowError(SaveMigrationError);
    expect(() => migrateSave(envelope)).toThrow(/incumbentFinance|future|current day/i);
  });
});
