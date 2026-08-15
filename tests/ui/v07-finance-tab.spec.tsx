import {
  isValidElement,
  type FormEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createFundingRoundSystem } from '../../src/engine/company/FundingRoundSystem';
import {
  LEGACY_V06_RULESET_ID,
  resolveRuleset,
  V07_RULESET_ID,
} from '../../src/engine/core/rules';
import { applyActions, runDay } from '../../src/engine/simulation';
import { createInitialState, currentDay } from '../../src/engine/state';
import type { PlayerAction } from '../../src/engine/types';
import { money } from '../../src/ui/format';
import { buildFundingRoundProjection } from '../../src/ui/fundingRoundProjection';
import {
  FinanceTabView,
  OpenFundingRound,
  StartupFundingPanel,
} from '../../src/ui/tabs/FinanceTab';

type ElementProps = Record<string, unknown> & {
  readonly children?: ReactNode;
};

function findElement(
  node: ReactNode,
  predicate: (element: ReactElement<ElementProps>) => boolean,
): ReactElement<ElementProps> | undefined {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElement(child, predicate);
      if (found) return found;
    }
    return undefined;
  }
  if (!isValidElement(node)) return undefined;
  const element = node as ReactElement<ElementProps>;
  return predicate(element)
    ? element
    : findElement(element.props.children, predicate);
}

function fakeSubmit(offerId: string): FormEvent<HTMLFormElement> {
  return {
    preventDefault: () => undefined,
    currentTarget: {
      elements: {
        namedItem: (name: string) =>
          name === 'offerId' ? { value: offerId } : null,
      },
    },
  } as unknown as FormEvent<HTMLFormElement>;
}

const RULES = resolveRuleset(V07_RULESET_ID, 'challenger');

function financeState() {
  const state = createInitialState(707_201, { rulesetId: V07_RULESET_ID });
  for (const rival of state.rivals) rival.decision.nextDecisionDay = 1_000;
  state.lastClosedFinance = {
    quarter: 1,
    closedDay: 0,
    revenue: 3_000_000,
    opex: 7_000_000,
    research: 3_000_000,
    talent: 1_000_000,
    rent: 500_000,
    dataLicenses: 500_000,
    recurringCostsTotal: 12_000_000,
    realizedNet: -9_000_000,
    netBurn: 9_000_000,
    runwayQuarters: state.company.cash / 9_000_000,
    valuation: state.company.valuation,
    cash: state.company.cash,
    ownershipFraction: state.company.ownershipFraction,
  };
  return state;
}

function openRoundFixture() {
  const initial = financeState();
  const preparing = applyActions(initial, [
    { type: 'startFundingRound', stage: 'series-a' },
  ]).state;
  const first = runDay(preparing, []).state;
  const open = runDay(first, []).state;
  const capital = open.company.capital;
  const round = capital?.rounds.find(({ id }) => id === capital.activeRoundId);
  const offer = round?.offers[0];
  if (!capital || !round || !offer || !round.publication) {
    throw new Error('Finance tab fixture did not publish offers.');
  }
  return { initial, preparing, open, capital, round, offer };
}

function renderFinance(state: ReturnType<typeof createInitialState>): string {
  return renderToStaticMarkup(
    <FinanceTabView
      state={state}
      history={[]}
      dailySeries={[]}
      act={() => []}
    />,
  );
}

describe('v0.7 Finance tab', () => {
  it('keeps the v0.3-v0.6 finance screen and legacy acceptance path unchanged', () => {
    const state = createInitialState(707_202, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    state.pendingOffer = {
      amount: 6_000_000,
      equityFraction: 0.12,
      valuation: 50_000_000,
      downRound: false,
    };
    const html = renderFinance(state);

    expect(html).toContain('DAILY CASH');
    expect(html).toContain('P&amp;L');
    expect(html).toContain('TERM SHEET');
    expect(html).toContain('for <span class="num">12%</span>');
    expect(html).toContain('CAP TABLE');
    expect(html).toContain('VALUATION HISTORY');
    expect(html).not.toContain('STARTUP FINANCE');
    expect(html).not.toContain('START ROUND');
  });

  it('starts the next legal round and presents accessible preparation progress', () => {
    const initial = financeState();
    const actions: PlayerAction[] = [];
    const panel = StartupFundingPanel({
      day: currentDay(initial),
      capital: initial.company.capital!,
      rules: RULES.finance.startupRounds,
      act: (action) => {
        actions.push(action);
        return [];
      },
    });
    const start = findElement(
      panel,
      (element) => element.props['data-finance-action'] === 'start-round',
    );
    const onClick = start?.props.onClick as (() => void) | undefined;
    onClick?.();

    expect(actions).toEqual([{ type: 'startFundingRound', stage: 'series-a' }]);

    const preparing = applyActions(initial, actions).state;
    const html = renderFinance(preparing);

    expect(html).toContain('STARTUP FINANCE');
    expect(html).toContain('SERIES A ROUND');
    expect(html).toContain('PREPARING');
    expect(html).toContain('Offers publish on D2');
    expect(html).toMatch(
      /<progress[^>]+aria-label="Series A round preparation"[^>]+><\/progress>/,
    );
    expect(html).not.toContain('TERM SHEET');
  });

  it('shows exact projection facts and accepts the selected offer by canonical id', () => {
    const fixture = openRoundFixture();
    const projection = buildFundingRoundProjection({
      day: currentDay(fixture.open),
      capital: fixture.capital,
      roundId: fixture.round.id,
      offerId: fixture.offer.id,
    });
    if (projection.kind !== 'ready') throw new Error(projection.reason);

    const html = renderFinance(fixture.open);
    const view = projection.view;

    expect(html).toContain('OFFERS OPEN');
    expect(html).toMatch(
      /<fieldset>[\s\S]*<legend>SELECT AN INVESTOR OFFER<\/legend>/,
    );
    expect(html).toContain(`value="${fixture.offer.id}"`);
    expect(html).toContain('VALUATION RANGE');
    expect(html).toContain(money(view.valuation.low));
    expect(html).toContain(money(view.valuation.base));
    expect(html).toContain(money(view.valuation.high));
    expect(html).toContain('RUNWAY');
    expect(html).toContain('CAP TABLE AND DILUTION');
    expect(html).toContain('OPTION POOL TOP-UP');
    expect(html).toContain('Target pre-money ownership');
    expect(html).toContain(
      `${((view.optionPool?.targetPreMoneyOwnershipFraction ?? 0) * 100).toFixed(2)}%`,
    );
    expect(html).toContain('Added option shares');
    expect(html).toContain(
      (view.optionPool?.addedShares ?? 0).toLocaleString('en-US'),
    );
    expect(html).toContain('Dilution borne by');
    expect(html).toContain(
      view.optionPool?.dilutionBearerHolderIds.join(', ') ?? '',
    );
    expect(html).toContain(`${(view.dilution.immediate * 100).toFixed(2)}%`);
    expect(html).toContain(`${(view.dilution.fullyFunded * 100).toFixed(2)}%`);
    expect(html).toContain('1x non-participating');
    expect(html).toContain('broad-based-weighted-average');
    expect(html).toContain('PROTECTED DECISIONS');
    expect(html).toContain('TRANCHES');
    expect(html).toContain(`D${view.deadlines.offerExpiresDay}`);
    expect(html).toContain(`D${view.deadlines.roundClosesDay}`);
    expect(html).toContain('EXIT EXAMPLE');
    expect(html).toContain(money(view.exitExample.proceeds));
    expect(html).toMatch(/<caption>Projected cap table<\/caption>/);
    expect(html).toContain('PRO FORMA PRE-MONEY');
    expect(html).toMatch(/<caption>Offer tranches and deadlines<\/caption>/);
    expect(html).toMatch(/<caption>Exit payout example<\/caption>/);
    expect(html).toMatch(/aria-live="polite"/);

    const actions: PlayerAction[] = [];
    const panel = OpenFundingRound({
      day: currentDay(fixture.open),
      capital: fixture.capital,
      round: fixture.round,
      act: (action) => {
        actions.push(action);
        return [];
      },
    });
    const form = findElement(
      panel,
      (element) =>
        element.type === 'form' &&
        element.props['aria-label'] === 'Open funding offers',
    );
    const onSubmit = form?.props.onSubmit as
      ((event: FormEvent<HTMLFormElement>) => void) | undefined;
    const selected = fixture.round.offers[1]!;
    onSubmit?.(fakeSubmit(selected.id));

    expect(actions).toEqual([{ type: 'acceptFunding', offerId: selected.id }]);
  });

  it('disables a stale cap-table offer and does not dispatch acceptance', () => {
    const fixture = openRoundFixture();
    const capital = structuredClone(fixture.capital);
    capital.capTable = {
      ...capital.capTable,
      holdings: [
        ...capital.capTable.holdings,
        {
          holderId: 'later-holder',
          securityClassId: 'common',
          shares: 1_000_000,
        },
      ],
    };
    const round = capital.rounds.find(({ id }) => id === fixture.round.id)!;
    const actions: PlayerAction[] = [];
    const panel = OpenFundingRound({
      day: currentDay(fixture.open),
      capital,
      round,
      act: (action) => {
        actions.push(action);
        return [];
      },
    });
    const html = renderToStaticMarkup(panel);
    const form = findElement(
      panel,
      (element) =>
        element.type === 'form' &&
        element.props['aria-label'] === 'Open funding offers',
    );
    const onSubmit = form?.props.onSubmit as
      ((event: FormEvent<HTMLFormElement>) => void) | undefined;

    expect(html).toContain(
      'This funding offer is stale for the current cap table.',
    );
    expect(html).toMatch(
      new RegExp(`id="funding-offer-${fixture.offer.id}"[^>]+disabled=""`),
    );
    onSubmit?.(fakeSubmit(fixture.offer.id));
    expect(actions).toEqual([]);
  });

  it('disables an offer with a missed milestone and does not dispatch acceptance', () => {
    const fixture = openRoundFixture();
    const capital = structuredClone(fixture.capital);
    const roundIndex = capital.rounds.findIndex(
      ({ id }) => id === fixture.round.id,
    );
    const sourceRound = capital.rounds[roundIndex]!;
    capital.rounds[roundIndex] = {
      ...sourceRound,
      offers: sourceRound.offers.map((offer) =>
        offer.id === fixture.offer.id
          ? {
              ...offer,
              tranches: offer.tranches.map((tranche) =>
                tranche.condition.kind === 'milestone'
                  ? {
                      ...tranche,
                      condition: {
                        kind: 'milestone' as const,
                        milestone: {
                          ...tranche.condition.milestone,
                          deadlineDay: currentDay(fixture.open) - 1,
                        },
                      },
                    }
                  : tranche,
              ),
            }
          : offer,
      ),
    };
    const round = capital.rounds[roundIndex]!;
    const actions: PlayerAction[] = [];
    const panel = OpenFundingRound({
      day: currentDay(fixture.open),
      capital,
      round,
      act: (action) => {
        actions.push(action);
        return [];
      },
    });
    const html = renderToStaticMarkup(panel);
    const form = findElement(
      panel,
      (element) =>
        element.type === 'form' &&
        element.props['aria-label'] === 'Open funding offers',
    );
    const onSubmit = form?.props.onSubmit as
      ((event: FormEvent<HTMLFormElement>) => void) | undefined;

    expect(html).toContain(
      'This funding offer has a missed milestone deadline.',
    );
    expect(html).toMatch(
      new RegExp(`id="funding-offer-${fixture.offer.id}"[^>]+disabled=""`),
    );
    onSubmit?.(fakeSubmit(fixture.offer.id));
    expect(actions).toEqual([]);
  });

  it('keeps accepted and failed round outcomes legible and starts the correct next stage', () => {
    const fixture = openRoundFixture();
    const accepted = applyActions(fixture.open, [
      { type: 'acceptFunding', offerId: fixture.offer.id },
    ]).state;
    const acceptedHtml = renderFinance(accepted);

    expect(acceptedHtml).toContain('ROUND ACCEPTED');
    expect(acceptedHtml).toContain(fixture.offer.investorId);
    expect(acceptedHtml).toContain('FUNDED ON CLOSE');
    expect(acceptedHtml).toContain('START SERIES B ROUND');
    const acceptedActions: PlayerAction[] = [];
    const acceptedPanel = StartupFundingPanel({
      day: currentDay(accepted),
      capital: accepted.company.capital!,
      rules: RULES.finance.startupRounds,
      act: (action) => {
        acceptedActions.push(action);
        return [];
      },
    });
    const startSeriesB = findElement(
      acceptedPanel,
      (element) => element.props['data-finance-action'] === 'start-round',
    );
    const startNext = startSeriesB?.props.onClick as (() => void) | undefined;
    startNext?.();
    expect(acceptedActions).toEqual([
      { type: 'startFundingRound', stage: 'series-b' },
    ]);

    const failed = structuredClone(fixture.open);
    failed.company.capital = createFundingRoundSystem(
      RULES.finance.startupRounds.lifecycle,
    ).expireFundingRound(fixture.capital, fixture.round.closesDay + 1);
    const failedHtml = renderFinance(failed);

    expect(failedHtml).toContain('ROUND FAILED');
    expect(failedHtml).toContain(
      `Closed without funding after D${fixture.round.closesDay}`,
    );
    expect(failedHtml).toContain('START SERIES A ROUND');
    expect(failedHtml).not.toContain('ACCEPT SELECTED OFFER');
  });
});
