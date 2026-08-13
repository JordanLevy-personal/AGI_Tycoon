import type { PlayerAction, Segment } from '../../engine/types';
import type { SubscriptionPlanKind } from '../../engine/users/SubscriptionPlanValidator';
import {
  createPublishSubscriptionOfferAction,
  createRepriceSubscriptionOfferAction,
  type SubscriptionOfferView,
  type UsersDataModelOption,
} from '../usersDataView';

export interface SubscriptionOfferDraft {
  readonly subscriptionPlanId: string;
  readonly modelId: string;
  readonly segmentId: Segment;
  readonly kind: SubscriptionPlanKind;
  readonly pricePerMonth: number;
  readonly includedTokens: number;
  readonly overagePrice: number;
  readonly durationDays: number;
  readonly dataPolicyId: string;
}

export interface SubscriptionOfferFormProps {
  readonly draft: SubscriptionOfferDraft;
  readonly offers: readonly SubscriptionOfferView[];
  readonly models: readonly UsersDataModelOption[];
  readonly feedback: string;
  readonly onDraftChange: (draft: SubscriptionOfferDraft) => void;
  readonly onFeedback: (message: string) => void;
  readonly act: (action: PlayerAction) => string[];
}

function numberInput(value: string): number {
  return value.trim() === '' ? Number.NaN : Number(value);
}

export function SubscriptionOfferForm({
  draft,
  offers,
  models,
  feedback,
  onDraftChange,
  onFeedback,
  act,
}: SubscriptionOfferFormProps) {
  const repriceCandidates = offers.filter((offer) => offer.active);
  const update = <TKey extends keyof SubscriptionOfferDraft>(
    key: TKey,
    value: SubscriptionOfferDraft[TKey],
  ) => onDraftChange({ ...draft, [key]: value });

  const submit = () => {
    const action = draft.subscriptionPlanId
      ? createRepriceSubscriptionOfferAction({
          subscriptionPlanId: draft.subscriptionPlanId,
          pricePerMonth: draft.pricePerMonth,
          includedTokens: draft.includedTokens,
          overagePrice: draft.overagePrice,
          durationDays: draft.durationDays,
          dataPolicyId: draft.dataPolicyId,
        })
      : createPublishSubscriptionOfferAction({
          modelId: draft.modelId,
          segmentId: draft.segmentId,
          kind: draft.kind,
          pricePerMonth: draft.pricePerMonth,
          includedTokens: draft.includedTokens,
          overagePrice: draft.overagePrice,
          durationDays: draft.durationDays,
          dataPolicyId: draft.dataPolicyId,
        });
    if (!action) {
      onFeedback('Complete the offer with valid non-negative prices and a valid term.');
      return;
    }
    const warnings = act(action);
    onFeedback(
      warnings.length > 0
        ? warnings.join(' ')
        : draft.subscriptionPlanId
          ? 'The replacement offer was published. Existing cohorts keep their accepted terms.'
          : 'The subscription offer was published.',
    );
  };

  return (
    <fieldset className="panel users-data-controls">
      <legend className="panel-title">SUBSCRIPTION OFFER</legend>
      <div style={{ display: 'grid', gap: 8 }}>
        <label htmlFor="subscription-offer-existing">
          Offer to reprice (leave blank to publish a new offer)
        </label>
        <select
          id="subscription-offer-existing"
          value={draft.subscriptionPlanId}
          onChange={(event) => {
            const id = event.target.value;
            const offer = repriceCandidates.find(
              (candidate) => candidate.id === id,
            );
            onDraftChange(
              offer
                ? {
                    subscriptionPlanId: offer.id,
                    modelId: offer.modelId,
                    segmentId: offer.segmentId,
                    kind: offer.kind,
                    pricePerMonth: offer.pricePerMonth,
                    includedTokens: offer.includedTokens,
                    overagePrice: offer.overagePrice,
                    durationDays: offer.durationDays,
                    dataPolicyId: offer.dataPolicyId,
                  }
                : { ...draft, subscriptionPlanId: '' },
            );
          }}
        >
          <option value="">New immutable offer</option>
          {repriceCandidates.map((offer) => (
            <option key={offer.id} value={offer.id}>
              {offer.modelLabel} · {offer.segmentId} · {offer.id}
            </option>
          ))}
        </select>

        <label htmlFor="subscription-offer-model">Model</label>
        <select
          id="subscription-offer-model"
          value={draft.modelId}
          disabled={draft.subscriptionPlanId !== ''}
          onChange={(event) => update('modelId', event.target.value)}
        >
          {models
            .filter((model) => model.serving)
            .map((model) => (
              <option key={model.modelId} value={model.modelId}>
                {model.label}
              </option>
            ))}
        </select>

        <label htmlFor="subscription-offer-segment">Segment</label>
        <select
          id="subscription-offer-segment"
          value={draft.segmentId}
          disabled={draft.subscriptionPlanId !== ''}
          onChange={(event) => update('segmentId', event.target.value as Segment)}
        >
          <option value="developers">Developers</option>
          <option value="enterprise">Enterprise</option>
          <option value="massMarket">Mass market</option>
        </select>

        <label htmlFor="subscription-offer-kind">Access kind</label>
        <select
          id="subscription-offer-kind"
          value={draft.kind}
          disabled={draft.subscriptionPlanId !== ''}
          onChange={(event) =>
            update('kind', event.target.value as SubscriptionPlanKind)
          }
        >
          <option value="free-tier">Free tier</option>
          <option value="paid-api">Paid API</option>
          <option value="enterprise-contract">Enterprise contract</option>
        </select>

        <label htmlFor="subscription-offer-monthly">Monthly price ($)</label>
        <input
          id="subscription-offer-monthly"
          type="number"
          min={0}
          value={draft.pricePerMonth}
          onChange={(event) => update('pricePerMonth', numberInput(event.target.value))}
        />

        <label htmlFor="subscription-offer-included">
          Included tokens per month
        </label>
        <input
          id="subscription-offer-included"
          type="number"
          min={0}
          value={draft.includedTokens}
          onChange={(event) => update('includedTokens', numberInput(event.target.value))}
        />

        <label htmlFor="subscription-offer-overage">
          Overage price ($ per million tokens)
        </label>
        <input
          id="subscription-offer-overage"
          type="number"
          min={0}
          step="0.01"
          value={draft.overagePrice}
          onChange={(event) => update('overagePrice', numberInput(event.target.value))}
        />

        <label htmlFor="subscription-offer-duration">Duration (days)</label>
        <input
          id="subscription-offer-duration"
          type="number"
          min={1}
          step={1}
          value={draft.durationDays}
          onChange={(event) => update('durationDays', numberInput(event.target.value))}
        />

        <label htmlFor="subscription-offer-data-policy">Data policy ID</label>
        <input
          id="subscription-offer-data-policy"
          value={draft.dataPolicyId}
          onChange={(event) => update('dataPolicyId', event.target.value)}
        />

        <button className="btn-primary" type="button" onClick={submit}>
          {draft.subscriptionPlanId ? 'Publish replacement terms' : 'Publish offer'}
        </button>
        <div className="dim" aria-live="polite">
          {feedback}
        </div>
      </div>
    </fieldset>
  );
}
