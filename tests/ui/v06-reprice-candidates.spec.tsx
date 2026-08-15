import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LEGACY_V06_RULESET_ID } from '../../src/engine/core/rules';
import { createInitialState } from '../../src/engine/state';
import type { ActorDataEconomyState, PlayerAction } from '../../src/engine/types';
import { createSubscriptionPriceChangeFact } from '../../src/engine/users/SubscriptionPlanValidator';
import {
  SubscriptionOfferForm,
  type SubscriptionOfferDraft,
} from '../../src/ui/components/SubscriptionOfferForm';
import { buildUsersDataView } from '../../src/ui/usersDataView';

function playerData(state: ReturnType<typeof createInitialState>): ActorDataEconomyState {
  const actor = state.dataEconomy.actors.find(
    (candidate) => candidate.actorId === 'player',
  );
  if (!actor) throw new Error('Missing player data economy.');
  return actor;
}

type ElementProps = Record<string, unknown> & { readonly children?: ReactNode };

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

const REPLACEMENT_DRAFT = {
  subscriptionPlanId: 'player-offer-current',
  modelId: 'nova-1',
  segmentId: 'enterprise',
  kind: 'enterprise-contract',
  pricePerMonth: 900,
  includedTokens: 5_000_000,
  overagePrice: 8,
  durationDays: 90,
  dataPolicyId: ' player-zero-retention ',
} as const satisfies SubscriptionOfferDraft;

describe('v0.6 reprice candidates', () => {
  it('preserves immutable offer history but renders only active, non-superseded plans as reprice candidates', () => {
    const state = createInitialState(606_904, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    const actor = playerData(state);
    const source = actor.subscriptionPlans[0];
    if (!source) throw new Error('Missing initial player subscription plan.');
    const superseded = {
      ...source,
      id: 'player-offer-superseded',
      startsDay: 1,
      durationDays: 100,
      expiresDay: 100,
    };
    const current = {
      ...superseded,
      id: 'player-offer-current',
      startsDay: 10,
      durationDays: 91,
      expiresDay: 100,
    };
    const expired = {
      ...source,
      id: 'player-offer-expired',
      startsDay: 1,
      durationDays: 5,
      expiresDay: 5,
    };
    actor.subscriptionPlans = [superseded, current, expired];
    actor.subscriptionPriceChanges = [
      createSubscriptionPriceChangeFact({
        previousPlan: superseded,
        currentPlan: current,
        effectiveDay: current.startsDay,
      }),
    ];

    const models = state.models.map((model) => ({
      modelId: model.id,
      label: model.name,
      serving: model.status === 'serving' || model.status === 'openWeights',
    }));
    const view = buildUsersDataView({
      actorId: 'player',
      day: 20,
      market: state.userMarket,
      dataEconomy: state.dataEconomy,
      models,
    });

    expect(view.offers.map((offer) => offer.id)).toEqual([
      expired.id,
      superseded.id,
      current.id,
    ]);
    expect(
      Object.fromEntries(view.offers.map((offer) => [offer.id, offer.active])),
    ).toEqual({
      [expired.id]: false,
      [superseded.id]: false,
      [current.id]: true,
    });

    const html = renderToStaticMarkup(
      <SubscriptionOfferForm
        draft={{
          subscriptionPlanId: '',
          modelId: current.modelId,
          segmentId: current.segmentId,
          kind: current.kind,
          pricePerMonth: current.pricePerMonth,
          includedTokens: current.includedTokens,
          overagePrice: current.overagePrice,
          durationDays: current.durationDays,
          dataPolicyId: current.dataPolicyId,
        }}
        offers={view.offers}
        models={view.modelOptions}
        feedback=""
        onDraftChange={() => undefined}
        onFeedback={() => undefined}
        act={() => []}
      />,
    );

    expect(html).toContain(`value="${current.id}"`);
    expect(html).not.toContain(`value="${superseded.id}"`);
    expect(html).not.toContain(`value="${expired.id}"`);
  });

  it('keeps the data-policy field editable in replacement mode', () => {
    const changes: SubscriptionOfferDraft[] = [];
    const form = SubscriptionOfferForm({
      draft: REPLACEMENT_DRAFT,
      offers: [],
      models: [],
      feedback: '',
      onDraftChange: (draft) => changes.push(draft),
      onFeedback: () => undefined,
      act: () => [],
    });
    const policyInput = findElement(
      form,
      (element) => element.props.id === 'subscription-offer-data-policy',
    );

    expect(policyInput).toBeDefined();
    const onChange = policyInput?.props.onChange as
      | ((event: { readonly target: { readonly value: string } }) => void)
      | undefined;
    onChange?.({ target: { value: 'player-standard-retention' } });
    expect(changes).toEqual([
      { ...REPLACEMENT_DRAFT, dataPolicyId: 'player-standard-retention' },
    ]);
    expect(policyInput?.props.disabled).not.toBe(true);
  });

  it('submits the selected successor policy in the canonical reprice action', () => {
    const actions: PlayerAction[] = [];
    const form = SubscriptionOfferForm({
      draft: REPLACEMENT_DRAFT,
      offers: [],
      models: [],
      feedback: '',
      onDraftChange: () => undefined,
      onFeedback: () => undefined,
      act: (action) => {
        actions.push(action);
        return [];
      },
    });
    const submit = findElement(
      form,
      (element) =>
        element.type === 'button' && element.props.className === 'btn-primary',
    );
    const onClick = submit?.props.onClick as (() => void) | undefined;

    expect(onClick).toBeTypeOf('function');
    onClick?.();
    expect(actions).toEqual([
      {
        type: 'repriceSubscriptionOffer',
        subscriptionPlanId: 'player-offer-current',
        pricePerMonth: 900,
        includedTokens: 5_000_000,
        overagePrice: 8,
        durationDays: 90,
        dataPolicyId: 'player-zero-retention',
      },
    ]);
  });
});
