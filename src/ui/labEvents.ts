import { playerLabName } from '../engine/state';
import type {
  ActorActionOutcome,
  FundingOffer,
  GameEvent,
  GameState,
  ModelEntity,
  PlayerAction,
  Rival,
} from '../engine/types';
import { money, num, price } from './format';

/**
 * One timeline for the whole market.
 *
 * Everything below already happens somewhere: a release is a headline on The
 * Wire and a `deploy` in the day's actor actions, an exit is a solvency status,
 * a price move is a `setPrice` that only the sentiment penalty ever noticed.
 * None of it was in a shape a chart could mark or a profile page could list, so
 * every surface that wanted "what has this lab done" invented its own answer.
 *
 * Two sources feed one list. `collectLabEvents` reads ticks as they happen,
 * which is the only place a price *change* exists (state keeps the new price,
 * not the old one). `deriveLabEvents` reads durable state, so a save loaded
 * fresh still knows every launch day and every lab that died. They agree on ids,
 * so a happening both of them see is still one happening.
 */

export type LabEventType =
  | 'release'
  | 'openWeights'
  | 'posttrain'
  | 'windDown'
  | 'exit'
  | 'funding'
  | 'price';

/**
 * The filter buckets the charts offer.
 *
 * Post-training gets its own bucket rather than folding into `releases`: a
 * player watching for launches should not have to watch every RL run to see
 * them, and a player reading a capability chart wants exactly the opposite.
 */
export type LabEventCategory =
  | 'releases'
  | 'training'
  | 'exits'
  | 'funding'
  | 'pricing';

export interface LabEvent {
  /** Stable identity of the happening, not of the report of it. */
  id: string;
  /** Absolute day index, same numbering as `DayStats.day`. */
  day: number;
  actorId: string;
  lab: string;
  isPlayer: boolean;
  type: LabEventType;
  category: LabEventCategory;
  title: string;
  detail: string;
  modelId?: string;
}

const CATEGORY_OF: Record<LabEventType, LabEventCategory> = {
  release: 'releases',
  openWeights: 'releases',
  posttrain: 'training',
  windDown: 'exits',
  exit: 'exits',
  funding: 'funding',
  price: 'pricing',
};

export function labEventCategory(type: LabEventType): LabEventCategory {
  return CATEGORY_OF[type];
}

export interface LabEventCategoryView {
  id: LabEventCategory;
  label: string;
}

export const LAB_EVENT_CATEGORIES: readonly LabEventCategoryView[] = [
  { id: 'releases', label: 'RELEASES' },
  { id: 'training', label: 'POST-TRAINS' },
  { id: 'exits', label: 'EXITS' },
  { id: 'funding', label: 'FUNDING' },
  { id: 'pricing', label: 'PRICING' },
];

/** One simulated step: the state before it, the commands it accepted, and what
 * the engine announced — some happenings are commands, some are completions. */
export interface LabEventStep {
  day: number;
  before: GameState;
  after: GameState;
  actorActions: readonly ActorActionOutcome[];
  events?: readonly GameEvent[];
}

// --- Collected from ticks ---------------------------------------------------

export function collectLabEvents(steps: readonly LabEventStep[]): LabEvent[] {
  return steps.flatMap((step) => [
    ...step.actorActions.flatMap((outcome) =>
      outcome.outcome === 'accepted' ? _fromAction(step, outcome) : [],
    ),
    ...(step.events ?? []).flatMap((event) => _fromAnnouncement(step, event)),
  ]);
}

/**
 * The happenings nobody commanded.
 *
 * A post-train completing is not an action a lab took today — it is compute
 * finally adding up — so it arrives as an engine announcement rather than in
 * the day's accepted commands.
 */
function _fromAnnouncement(step: LabEventStep, event: GameEvent): LabEvent[] {
  if (event.kind !== 'posttrainComplete' || !event.actorId) return [];
  const lab = _lab(step.after, event.actorId) ?? _lab(step.before, event.actorId);
  if (!lab) return [];
  const model = _findModel(lab.models, event.modelId ?? '');

  return [
    _event(step.day, lab, 'posttrain', {
      modelId: event.modelId,
      title: `${lab.name} post-trained ${model?.name ?? event.modelId ?? 'a model'}`,
      // The engine already phrased the before/after; re-deriving it here would
      // be a second opinion about the same arithmetic.
      detail: event.message.split('—').slice(1).join('—').trim() || event.message,
    }),
  ];
}

function _fromAction(step: LabEventStep, outcome: ActorActionOutcome): LabEvent[] {
  const lab = _lab(step.before, outcome.actorId);
  if (!lab) return [];
  const action = outcome.action;

  switch (action.type) {
    case 'deploy':
      return _deployEvent(step, lab, action);
    case 'releaseOpenWeights':
      return _openWeightsEvent(step, lab, action);
    case 'setPrice':
      return _priceEvent(step, lab, action);
    case 'acceptFunding':
      return _fundingEvent(step, lab);
    default:
      return [];
  }
}

interface LabIdentity {
  actorId: string;
  name: string;
  isPlayer: boolean;
  models: readonly ModelEntity[];
  pendingOffer?: FundingOffer;
}

function _lab(state: GameState, actorId: string): LabIdentity | undefined {
  if (actorId === 'player') {
    return {
      actorId,
      name: playerLabName(state),
      isPlayer: true,
      models: state.models,
      pendingOffer: state.pendingOffer,
    };
  }
  const rival = state.rivals.find((candidate) => candidate.id === actorId);
  return rival ? _rivalIdentity(rival) : undefined;
}

function _rivalIdentity(rival: Rival): LabIdentity {
  return {
    actorId: rival.id,
    name: rival.name,
    isPlayer: false,
    models: rival.models ?? [],
    pendingOffer: rival.pendingOffer,
  };
}

function _deployEvent(
  step: LabEventStep,
  lab: LabIdentity,
  action: Extract<PlayerAction, { type: 'deploy' }>,
): LabEvent[] {
  // The model is only `serving` in the state AFTER the deploy, and only the
  // after-state carries the capability a post-train may have just added.
  const model =
    _findModel(_lab(step.after, lab.actorId)?.models, action.modelId) ??
    _findModel(lab.models, action.modelId);
  const name = model?.name ?? action.modelId;

  return [
    _event(step.day, lab, 'release', {
      modelId: action.modelId,
      title: `${lab.name} released ${name}`,
      detail: `capability ${num(model?.stats.capability ?? 0)} · ${price(action.price)}/1M tok`,
    }),
  ];
}

function _openWeightsEvent(
  step: LabEventStep,
  lab: LabIdentity,
  action: Extract<PlayerAction, { type: 'releaseOpenWeights' }>,
): LabEvent[] {
  const model = _findModel(lab.models, action.modelId);
  const name = model?.name ?? action.modelId;

  return [
    _event(step.day, lab, 'openWeights', {
      modelId: action.modelId,
      title: `${lab.name} opened the weights of ${name}`,
      detail: 'anyone can run it now — ecosystem up, paid demand down',
    }),
  ];
}

function _priceEvent(
  step: LabEventStep,
  lab: LabIdentity,
  action: Extract<PlayerAction, { type: 'setPrice' }>,
): LabEvent[] {
  const model = _findModel(lab.models, action.modelId);
  // State keeps the new price; only the state *before* the tick still has the
  // old one, which is the whole reason price moves need collecting live.
  const from = model?.price;
  if (from === undefined || from === action.price) return [];
  const cut = action.price < from;
  const name = model?.name ?? action.modelId;

  return [
    _event(step.day, lab, 'price', {
      modelId: action.modelId,
      title: `${lab.name} ${cut ? 'cut' : 'raised'} ${name}`,
      detail: `${price(from)} → ${price(action.price)}/1M tok (${_deltaPct(from, action.price)})`,
    }),
  ];
}

function _fundingEvent(step: LabEventStep, lab: LabIdentity): LabEvent[] {
  const offer = lab.pendingOffer;
  if (!offer) return [];

  return [
    _event(step.day, lab, 'funding', {
      title: `${lab.name} raised ${money(offer.amount)}`,
      detail: `${money(offer.amount)} for ${(offer.equityFraction * 100).toFixed(0)}% at ${money(
        offer.valuation,
      )}${offer.downRound ? ' · DOWN ROUND' : ''}`,
    }),
  ];
}

function _deltaPct(from: number, to: number): string {
  if (from <= 0) return '—';
  const change = ((to - from) / from) * 100;
  return `${change > 0 ? '+' : ''}${change.toFixed(0)}%`;
}

// --- Derived from durable state --------------------------------------------

export function deriveLabEvents(state: GameState): LabEvent[] {
  const labs: LabIdentity[] = [
    {
      actorId: 'player',
      name: playerLabName(state),
      isPlayer: true,
      models: state.models,
    },
    ...state.rivals.map(_rivalIdentity),
  ];

  const events = labs.flatMap((lab) => lab.models.flatMap((model) => _modelEvents(lab, model)));
  for (const rival of state.rivals) {
    events.push(..._lifecycleEvents(rival));
  }
  return _sorted(events);
}

function _modelEvents(lab: LabIdentity, model: ModelEntity): LabEvent[] {
  const events: LabEvent[] = [];
  if (model.releasedDay !== undefined) {
    events.push(
      _event(model.releasedDay, lab, 'release', {
        modelId: model.id,
        title: `${lab.name} released ${model.name}`,
        detail: `capability ${num(model.stats.capability)} · ${price(
          model.launchPrice ?? model.price,
        )}/1M tok at launch`,
      }),
    );
  }
  if (model.openWeightsDay !== undefined) {
    events.push(
      _event(model.openWeightsDay, lab, 'openWeights', {
        modelId: model.id,
        title: `${lab.name} opened the weights of ${model.name}`,
        detail: 'anyone can run it now — ecosystem up, paid demand down',
      }),
    );
  }
  return events;
}

/**
 * A wind-down is announced the day it starts; an exit is only an event once it
 * has happened. `exitDay` is set at announcement and is a *plan* until the lab
 * actually stops trading, and marking a future date on a chart of the past is
 * the one thing a timeline must not do.
 */
function _lifecycleEvents(rival: Rival): LabEvent[] {
  const solvency = rival.solvency;
  if (!solvency) return [];
  const lab = _rivalIdentity(rival);
  const events: LabEvent[] = [];

  if (solvency.windDownStartedDay !== undefined) {
    events.push(
      _event(solvency.windDownStartedDay, lab, 'windDown', {
        title: `${rival.name} began winding down`,
        detail: `insolvent after ${solvency.distressedRaises} distressed round${
          solvency.distressedRaises === 1 ? '' : 's'
        } — investors declined another`,
      }),
    );
  }
  if (solvency.status === 'exited' && solvency.exitDay !== undefined) {
    events.push(
      _event(solvency.exitDay, lab, 'exit', {
        title: `${rival.name} left the market`,
        detail:
          solvency.legacy === 'openWeights'
            ? 'fleet fire-sold, weights opened on the way out'
            : 'fleet fire-sold, weights shelved',
      }),
    );
  }
  return events;
}

// --- Shared -----------------------------------------------------------------

function _event(
  day: number,
  lab: LabIdentity,
  type: LabEventType,
  parts: { title: string; detail: string; modelId?: string },
): LabEvent {
  return {
    id: `${day}:${lab.actorId}:${type}${parts.modelId ? `:${parts.modelId}` : ''}`,
    day,
    actorId: lab.actorId,
    lab: lab.name,
    isPlayer: lab.isPlayer,
    type,
    category: CATEGORY_OF[type],
    ...parts,
  };
}

function _findModel(
  models: readonly ModelEntity[] | undefined,
  modelId: string,
): ModelEntity | undefined {
  return models?.find((candidate) => candidate.id === modelId);
}

/**
 * One happening, one entry. The tick log and the derived history both know
 * about a release; whichever is seen first wins, because they describe the same
 * fact and disagreeing about it is not a possibility worth rendering.
 */
export function mergeLabEvents(
  ...lists: ReadonlyArray<readonly LabEvent[]>
): LabEvent[] {
  const byId = new Map<string, LabEvent>();
  for (const list of lists) {
    for (const event of list) {
      if (!byId.has(event.id)) byId.set(event.id, event);
    }
  }
  return _sorted([...byId.values()]);
}

function _sorted(events: LabEvent[]): LabEvent[] {
  return events.sort((a, b) => (a.day !== b.day ? a.day - b.day : a.id.localeCompare(b.id)));
}

/**
 * Which lab a Wire row is about.
 *
 * Attribution first, and it is not a preference — it is the only reliable
 * answer. `_nextModelId` numbers models per LAB, so a rival's second model and
 * the player's second model are both `model-2`; the first version of this
 * resolved rows by model id, matched the player's portfolio first, and sent
 * every rival headline to the player's own profile.
 *
 * After the id: the lab named in the copy, for rows saved before the engine
 * attributed its events. Then a model id, but only if exactly one lab owns it.
 * A row nobody can be sure about resolves to nobody and renders as plain text —
 * a wrong door is worse than no door.
 */
export function resolveFeedLab(
  state: GameState,
  item: { message: string; modelId?: string; actorId?: string },
): string | undefined {
  if (item.actorId) {
    if (item.actorId === 'player') return 'player';
    return state.rivals.some((rival) => rival.id === item.actorId)
      ? item.actorId
      : undefined;
  }

  const named = state.rivals.find((rival) => item.message.includes(rival.name));
  if (named) return named.id;

  if (item.modelId) {
    const owners = [
      ...(state.models.some((model) => model.id === item.modelId) ? ['player'] : []),
      ...state.rivals
        .filter((rival) => (rival.models ?? []).some((model) => model.id === item.modelId))
        .map((rival) => rival.id),
    ];
    if (owners.length === 1) return owners[0];
  }

  return undefined;
}

export function labEventsForActor(
  events: readonly LabEvent[],
  actorId: string,
): LabEvent[] {
  return events.filter((event) => event.actorId === actorId);
}
