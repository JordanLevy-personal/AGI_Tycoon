import type {
  ActorDataEconomyState,
  DataEconomyState,
} from '../types.js';

type CorpusQualityState = NonNullable<
  ActorDataEconomyState['latestCorpusQuality']
>;

/** Copy one corpus-quality value without sharing its nested audit records. */
export function cloneCorpusQualityState(
  source: CorpusQualityState,
): CorpusQualityState {
  return {
    ...source,
    selectedSourceIds: [...source.selectedSourceIds],
    reasons: source.reasons.map((reason) => ({ ...reason })),
  };
}

/**
 * Copy one actor's durable commercial and data state.
 *
 * The result has the same values as the source. It does not share any mutable
 * array or record with the source.
 */
export function cloneActorDataEconomyState(
  source: Readonly<ActorDataEconomyState>,
): ActorDataEconomyState {
  return {
    ...source,
    subscriptionPlans: source.subscriptionPlans.map((plan) => ({ ...plan })),
    subscriptionPriceChanges: source.subscriptionPriceChanges.map((fact) => ({
      ...fact,
    })),
    corpus: {
      ...source.corpus,
      slices: source.corpus.slices.map((slice) => ({ ...slice })),
      policy: { ...source.corpus.policy },
    },
    corpusSelection: {
      ...source.corpusSelection,
      selectedSourceIds: [...source.corpusSelection.selectedSourceIds],
    },
    syntheticPrograms: source.syntheticPrograms.map((program) => ({
      ...program,
    })),
    latestCorpusQuality: source.latestCorpusQuality
      ? cloneCorpusQualityState(source.latestCorpusQuality)
      : undefined,
  };
}

/** Copy the complete actor registry without changing actor order. */
export function cloneDataEconomyState(
  source: Readonly<DataEconomyState>,
): DataEconomyState {
  return {
    actors: source.actors.map(cloneActorDataEconomyState),
  };
}
