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
      'Permissively-licensed repositories with commit history. Code is the densest reasoning data there is. (Future: developer segment.)',
  },
  {
    id: 'publisherDeal',
    name: 'Publisher Consortium Deal',
    cost: 3_000_000,
    feePerQuarter: 250_000,
    dataQualityFactor: 1.12,
    segmentBias: { enterprise: 1.2 },
    description:
      'Licensed books and news with clean provenance — the corpus enterprise counsel signs off on. (Future: enterprise trust.)',
  },
  {
    id: 'scientificCorpus',
    name: 'Scientific Corpus',
    cost: 1_500_000,
    feePerQuarter: 50_000,
    dataQualityFactor: 1.1,
    segmentBias: { developers: 1.1 },
    description:
      'Papers, preprints, and reviews. Long-form technical reasoning your competitors scrape badly. (Future: research segment.)',
  },
  {
    id: 'interactionLogs',
    name: 'Opt-in Interaction Logs',
    cost: 1_000_000,
    feePerQuarter: 150_000,
    dataQualityFactor: 1.1,
    segmentBias: { massMarket: 1.2 },
    description:
      'Consented user conversations from serving traffic — the feedback loop every lab wants and few disclose. (Future: consumer segment.)',
  },
];

export function findDataSource(id: string): DataSource | undefined {
  return DATA_SOURCES.find((source) => source.id === id);
}
