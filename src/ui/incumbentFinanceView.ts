import type {
  IncumbentFinanceState,
  IncumbentProgramCommitment,
} from '../engine/company/contracts';
import { money } from './format';

export interface IncumbentCapitalBudgetView {
  readonly approvedAmount: number;
  readonly approvedLabel: string;
  readonly committedAmount: number;
  readonly committedLabel: string;
  readonly availableAmount: number;
  readonly availableLabel: string;
}

export interface IncumbentBudgetRequestView {
  readonly id: string;
  readonly amount: number;
  readonly amountLabel: string;
  readonly requestedDay: number;
  readonly decisionDay: number;
  readonly decisionLabel: string;
}

export interface IncumbentObligationsView {
  readonly amountPerDay: number;
  readonly amountPerDayLabel: string;
}

export interface IncumbentCommitmentView {
  readonly programId: string;
  readonly amount: number;
  readonly amountLabel: string;
  readonly committedDay: number;
  readonly committedDayLabel: string;
}

export interface IncumbentFinanceView {
  readonly stageLabel: 'PUBLIC INCUMBENT';
  readonly capitalBudget: IncumbentCapitalBudgetView;
  readonly pendingBudgetRequest?: IncumbentBudgetRequestView;
  readonly obligations: IncumbentObligationsView;
  readonly latestCommitment?: IncumbentCommitmentView;
}

export function buildIncumbentFinanceView(
  finance: IncumbentFinanceState,
): IncumbentFinanceView {
  const { capitalBudget, pendingBudgetRequest } = finance;
  const availableAmount =
    capitalBudget.approvedAmount - capitalBudget.committedAmount;
  const obligationsPerDay = finance.obligations.reduce(
    (total, obligation) => total + obligation.amountPerDay,
    0,
  );
  const latestCommitment = _latestCommitment(finance.commitments);

  return {
    stageLabel: 'PUBLIC INCUMBENT',
    capitalBudget: {
      approvedAmount: capitalBudget.approvedAmount,
      approvedLabel: money(capitalBudget.approvedAmount),
      committedAmount: capitalBudget.committedAmount,
      committedLabel: money(capitalBudget.committedAmount),
      availableAmount,
      availableLabel: money(availableAmount),
    },
    ...(pendingBudgetRequest
      ? {
          pendingBudgetRequest: {
            id: pendingBudgetRequest.id,
            amount: pendingBudgetRequest.amount,
            amountLabel: money(pendingBudgetRequest.amount),
            requestedDay: pendingBudgetRequest.requestedDay,
            decisionDay: pendingBudgetRequest.decisionDay,
            decisionLabel: `decision D${pendingBudgetRequest.decisionDay}`,
          },
        }
      : {}),
    obligations: {
      amountPerDay: obligationsPerDay,
      amountPerDayLabel: `${money(obligationsPerDay)}/day`,
    },
    ...(latestCommitment
      ? {
          latestCommitment: {
            programId: latestCommitment.programId,
            amount: latestCommitment.amount,
            amountLabel: money(latestCommitment.amount),
            committedDay: latestCommitment.committedDay,
            committedDayLabel: `committed D${latestCommitment.committedDay}`,
          },
        }
      : {}),
  };
}

function _latestCommitment(
  commitments: readonly IncumbentProgramCommitment[],
): IncumbentProgramCommitment | undefined {
  let latest: IncumbentProgramCommitment | undefined;
  for (const commitment of commitments) {
    if (!latest || commitment.committedDay >= latest.committedDay) {
      latest = commitment;
    }
  }
  return latest;
}
