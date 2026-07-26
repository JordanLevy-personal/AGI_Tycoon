import { PROVENANCE_TRUST_GAIN } from '../constants';
import type { DataSource } from '../types';

// Acquirable training data, grounded in how labs actually source it.
// Factors multiply research.multipliers.dataQuality (D in the scaling law),
// so they lift every FUTURE pretrain — data you buy today doesn't retrain
// yesterday's model. Forward hook: each source notes the market segment it
// will bias once capability goes multi-dimensional.

export const DATA_SOURCES: DataSource[] = [
  {
    id: 'refinedCrawl',
    name: 'Refined Web Crawl',
    cost: 500_000,
    feePerQuarter: 0,
    dataQualityFactor: 1.08,
    description:
      'Deduplicated, quality-filtered web text. Table stakes — but filtering pipelines are worth real capability.',
  },
  {
    id: 'codeArchive',
    name: 'Code Archive License',
    cost: 2_000_000,
    feePerQuarter: 100_000,
    dataQualityFactor: 1.15,
    segmentBias: { developers: 1.25 },
    description:
      'Permissively-licensed repositories with commit history. Code is the densest reasoning data there is and biases future models toward developers.',
  },
  {
    id: 'publisherDeal',
    name: 'Publisher Consortium Deal',
    cost: 3_000_000,
    feePerQuarter: 250_000,
    dataQualityFactor: 1.12,
    segmentBias: { enterprise: 1.2 },
    trustOnAcquire: PROVENANCE_TRUST_GAIN,
    description:
      'Licensed books and news with auditable provenance. Raises trust now, improves future enterprise training, and can answer provenance claims in experimental event mode.',
  },
  {
    id: 'scientificCorpus',
    name: 'Scientific Corpus',
    cost: 1_500_000,
    feePerQuarter: 50_000,
    dataQualityFactor: 1.1,
    segmentBias: { developers: 1.1 },
    description:
      'Papers, preprints, and reviews. Long-form technical reasoning your competitors scrape badly, with extra appeal to technical users.',
  },
  {
    id: 'interactionLogs',
    name: 'Opt-in Interaction Logs',
    cost: 1_000_000,
    feePerQuarter: 150_000,
    dataQualityFactor: 1.1,
    segmentBias: { massMarket: 1.2 },
    description:
      'Consented user conversations from serving traffic — a feedback loop that biases future models toward broad consumer use.',
  },
];

export function findDataSource(id: string): DataSource | undefined {
  return DATA_SOURCES.find((source) => source.id === id);
}
