import type { PlayerAction } from '../../engine/types';
import {
  researchBudgetAdvice,
  type ResearchStaffedBudget,
} from '../researchStaffedBudget';

export interface ResearchBudgetAdviceNoteProps {
  readonly programId: string;
  readonly budget: ResearchStaffedBudget;
  readonly cashPerDay: number;
  readonly computePerDay: number;
  readonly act: (action: PlayerAction) => readonly string[];
}

/** Warns when a program's budget and staff do not match, and offers the fix. */
export function ResearchBudgetAdviceNote({
  programId,
  budget,
  cashPerDay,
  computePerDay,
  act,
}: ResearchBudgetAdviceNoteProps) {
  const advice = researchBudgetAdvice({ budget, cashPerDay, computePerDay });
  if (!advice) return null;
  const alreadyMatched =
    cashPerDay === budget.cashPerDay && computePerDay === budget.computePerDay;

  return (
    <div style={{ display: 'grid', gap: 6, justifyItems: 'start' }}>
      <div
        className={advice.kind === 'underused-staff' ? 'dim' : 'warn'}
        role="status"
      >
        {advice.message}
      </div>
      {alreadyMatched ? null : (
        <button
          className="btn"
          type="button"
          onClick={() =>
            act({
              type: 'setResearchProgramBudgets',
              programId,
              cashBudgetPerDay: budget.cashPerDay,
              computeBudgetPerDay: budget.computePerDay,
            })
          }
        >
          MATCH BUDGET TO STAFF
        </button>
      )}
    </div>
  );
}
