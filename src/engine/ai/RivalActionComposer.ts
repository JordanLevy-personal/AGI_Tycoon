import type { PlayerAction } from '../types';

export type RivalActionSource =
  | 'funding'
  | 'service'
  | 'compute'
  | 'core'
  | 'program';

export interface RivalActionGroup {
  readonly source: RivalActionSource;
  readonly actions: readonly PlayerAction[];
}

/** Higher-priority plans claim a control slot before lower-priority plans. */
export const RIVAL_ACTION_PRIORITY: Readonly<
  Record<RivalActionSource, number>
> = Object.freeze({
  funding: 400,
  service: 300,
  // Below the service response, which is answering an outage happening now,
  // and above the core program, whose rental ramp is a floor rather than a
  // plan. A capacity decision that reads the market beats one that reads a
  // calendar.
  compute: 250,
  core: 200,
  program: 100,
});

/**
 * Merge independently planned canonical commands without letting a lower
 * priority concern undo a higher priority one.
 *
 * The composer does not validate or mutate actions. It only arbitrates
 * controls that represent one setting, preserving group and action order for
 * every surviving command. The canonical executor remains the sole owner of
 * validation and effects.
 */
export function composeRivalActions(
  groups: readonly RivalActionGroup[],
): PlayerAction[] {
  const orderedGroups = groups
    .map((group, index) => ({ group, index }))
    .sort(
      (left, right) =>
        RIVAL_ACTION_PRIORITY[right.group.source] -
          RIVAL_ACTION_PRIORITY[left.group.source] ||
        left.index - right.index,
    );
  const claimedSlots = new Set<string>();
  const composed: PlayerAction[] = [];

  for (const { group } of orderedGroups) {
    for (const action of group.actions) {
      const slot = actionControlSlot(action);
      if (slot && claimedSlots.has(slot)) {
        continue;
      }
      if (slot) {
        claimedSlots.add(slot);
      }
      composed.push(action);
    }
  }

  return composed;
}

/**
 * Settings sharing a slot cannot both survive one decision batch. Commands
 * outside these focused control surfaces pass through in stable order.
 */
export function actionControlSlot(
  action: PlayerAction,
): string | undefined {
  switch (action.type) {
    case 'requestIncumbentCapitalBudget':
      return 'finance:incumbent-budget-request';
    case 'acceptFunding':
      return 'funding:accept';
    case 'startFundingRound':
      return 'funding:start';
    case 'setRentedGpus':
      return 'compute:rental';
    case 'buyGpus':
      return 'compute:purchase';
    case 'setAutoRent':
      return 'compute:auto-rent';
    case 'setPrice':
      return `price:${action.modelId}`;
    case 'publishSubscriptionOffer':
      return `offer:${action.modelId}:${action.segmentId}`;
    case 'repriceSubscriptionOffer':
      return `offer:${action.subscriptionPlanId}`;
    case 'setDataPolicy':
      return 'data:policy';
    case 'startSyntheticDataProgram':
      return 'data:synthetic:new';
    case 'adjustSyntheticDataProgram':
    case 'stopSyntheticDataProgram':
      return `data:synthetic:${action.programId}`;
    case 'setCorpusSelection':
      return 'data:corpus-selection';
    case 'setResearchBudget':
      return 'research:budget';
    case 'setResearchFocus':
      return 'research:focus';
    case 'setResearchQueue':
      return 'research:queue';
    case 'startResearchProgram':
      return `research:new:${action.definitionId}`;
    case 'setResearchProgramBudgets':
      return `research:program:${action.programId}:budgets`;
    case 'setResearchTalentAllocation':
      return `research:program:${action.programId}:talent`;
    case 'setResearchProgramActive':
      return `research:program:${action.programId}:active`;
    case 'hireAggregateTalent':
      return `talent:hire:${action.domain}`;
    case 'setTrainingReservation':
    case 'setTrainingAutoReserve':
      return `training-allocation:${action.runId}`;
    default:
      return undefined;
  }
}
