import {
  RIVAL_PRICE_REANCHOR_FRACTION,
  RIVAL_PRICE_REANCHOR_HEALTHY_DAYS,
  RIVAL_PRICE_UNDERCUT_FRACTION,
} from '../constants';
import type { RivalRules } from '../core/rules';
import type {
  ActorDayStats,
  ModelEntity,
  PlayerAction,
  RivalStrategy,
} from '../types';
import {
  cheapMarginPriceTarget,
  competitiveAnchorPrice,
  dominatingOffer,
  isOffAnchor,
  reanchoredPrice,
  type MarketPriceOffer,
} from './RivalPricing';

export interface RivalPriceLadderInput {
  readonly day: number;
  readonly actorId: string;
  readonly coreStrategy: RivalStrategy;
  readonly activeProgram: RivalStrategy;
  readonly servingModels: readonly ModelEntity[];
  readonly marketOffers: readonly MarketPriceOffer[];
  readonly evidence?: Pick<ActorDayStats, 'day' | 'models'>;
  readonly healthyServiceDays: number;
  readonly programChanged: boolean;
  readonly rules: RivalRules;
}

type PriceAction = Extract<PlayerAction, { type: 'setPrice' }>;

function priceActionFor(
  input: RivalPriceLadderInput,
  model: ModelEntity,
): PriceAction | undefined {
  const modelBook = input.evidence?.models?.find(
    (entry) => entry.modelId === model.id,
  );
  if (!modelBook || !Number.isFinite(model.price) || model.price <= 0) {
    return undefined;
  }

  const dominator = dominatingOffer(
    {
      actorId: input.actorId,
      capability: model.stats.capability,
      price: model.price,
    },
    input.marketOffers,
  );
  const anchor = competitiveAnchorPrice(
    input.coreStrategy,
    input.activeProgram,
    model,
    dominator,
  );
  const undercutting = dominator !== undefined && anchor < model.price;

  if (
    input.coreStrategy === 'cheap' &&
    input.rules.modelMarginPricingEnabled &&
    !input.programChanged &&
    !undercutting
  ) {
    const price = cheapMarginPriceTarget(model.price, anchor, modelBook);
    return price === undefined
      ? undefined
      : { type: 'setPrice', modelId: model.id, price };
  }

  const settled =
    input.healthyServiceDays >= RIVAL_PRICE_REANCHOR_HEALTHY_DAYS;
  if (
    !isOffAnchor(model.price, anchor) ||
    (!input.programChanged && !settled && !undercutting)
  ) {
    return undefined;
  }
  const price = reanchoredPrice(
    model.price,
    anchor,
    undercutting
      ? RIVAL_PRICE_UNDERCUT_FRACTION
      : RIVAL_PRICE_REANCHOR_FRACTION,
  );
  return price === model.price
    ? undefined
    : { type: 'setPrice', modelId: model.id, price };
}

/** Review every live offer from that model's exact settled contribution book. */
export function selectRivalPriceLadderActions(
  input: RivalPriceLadderInput,
): readonly PriceAction[] {
  if (!input.evidence || input.evidence.day >= input.day) return [];
  return [...input.servingModels]
    .filter((model) => model.status === 'serving')
    .sort((left, right) => left.id.localeCompare(right.id))
    .flatMap((model) => {
      const action = priceActionFor(input, model);
      return action ? [action] : [];
    });
}
