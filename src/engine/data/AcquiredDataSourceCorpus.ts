import type { CorpusSlice, DataCorpus } from './contracts.js';
import type { AcquiredSourceProfileRules } from '../core/rules.js';
import { findDataSource } from './dataSources.js';

function acquiredSlice(
  sourceId: string,
  profiles: AcquiredSourceProfileRules,
): CorpusSlice | undefined {
  if (!Object.hasOwn(profiles, sourceId)) return undefined;
  const source = findDataSource(sourceId);
  if (!source) return undefined;
  const profile = profiles[sourceId as keyof AcquiredSourceProfileRules];
  return {
    sourceId: source.id,
    ...profile,
    quality: source.dataQualityFactor,
  };
}

/**
 * Reconcile the legacy acquisition ledger into one detached corpus slice per
 * known source. This function does not charge cash, apply trust, or change the
 * legacy data-quality multiplier. Those effects stay in the canonical action.
 */
export function reconcileAcquiredDataSourceCorpus(
  corpus: Readonly<DataCorpus>,
  acquiredSourceIds: readonly string[],
  profiles: AcquiredSourceProfileRules,
): DataCorpus {
  const acquiredSlices = [...new Set(acquiredSourceIds)]
    .sort((left, right) => left.localeCompare(right))
    .flatMap((sourceId) => {
      const slice = acquiredSlice(sourceId, profiles);
      return slice ? [slice] : [];
    });
  const acquiredIds = new Set(acquiredSlices.map((slice) => slice.sourceId));
  return {
    labId: corpus.labId,
    policy: { ...corpus.policy },
    slices: [
      ...corpus.slices
        .filter((slice) => !acquiredIds.has(slice.sourceId))
        .map((slice) => ({ ...slice })),
      ...acquiredSlices,
    ],
  };
}
