import type {
  CorpusQualityInput,
  DataCorpus,
  DataEconomyRules,
  SyntheticDataInput,
} from '../../../src/engine/data/contracts';

export const DATA_ECONOMY_RULES = {
  minimumQuality: 0,
  maximumQuality: 2,
  freshnessWeight: 0.25,
  consentWeight: 0.2,
  freshRealDataThreshold: 0.35,
  syntheticShareThreshold: 0.5,
  maximumCollapseRisk: 1,
} as const satisfies DataEconomyRules;

export function dataCorpus(
  labId = 'player',
  slices = [
    {
      sourceId: 'licensed-code',
      provenance: 'licensed' as const,
      domain: 'code' as const,
      tokensB: 80,
      quality: 1.2,
      freshness: 0.8,
      consentQuality: 1,
    },
    {
      sourceId: 'fresh-user-feedback',
      provenance: 'user' as const,
      domain: 'interaction' as const,
      tokensB: 20,
      quality: 1.1,
      freshness: 1,
      consentQuality: 0.9,
    },
    {
      sourceId: 'curated-synthetic',
      provenance: 'synthetic' as const,
      domain: 'reasoning' as const,
      tokensB: 40,
      quality: 1.25,
      freshness: 0.9,
      consentQuality: 1,
    },
  ],
): DataCorpus {
  return {
    labId,
    slices,
    policy: {
      id: 'opt-in-retention',
      retention: 'opt-in-retention',
    },
  };
}

export function corpusQualityInput(
  overrides: Partial<CorpusQualityInput> = {},
): CorpusQualityInput {
  return {
    corpus: dataCorpus(),
    selectedSourceIds: [
      'licensed-code',
      'fresh-user-feedback',
      'curated-synthetic',
    ],
    curationStrength: 0.8,
    rules: DATA_ECONOMY_RULES,
    ...overrides,
  };
}

export function syntheticDataInput(
  overrides: Partial<SyntheticDataInput> = {},
): SyntheticDataInput {
  return {
    actorId: 'player',
    program: {
      id: 'player-synthetic-1',
      generatorModelId: 'player-frontier',
      computePerDay: 120,
      cashPerDay: 48_000,
      curationProgramId: 'reasoning-curation',
    },
    generator: {
      modelId: 'player-frontier',
      available: true,
      quality: 1.35,
    },
    deliveredCompute: 80,
    availableCash: 60_000,
    curationStrength: 0.85,
    rules: {
      outputTokensBPerCompute: 0.025,
      cashPerCompute: 400,
      maximumGeneratorQuality: 2,
      maximumCurationStrength: 1,
    },
    ...overrides,
  };
}

export function deepFreeze<T>(value: T): Readonly<T> {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value as Record<string, unknown>)) {
      deepFreeze(child);
    }
    Object.freeze(value);
  }
  return value;
}

export function expectDeepFrozen(value: unknown): void {
  if (value === null || typeof value !== 'object') {
    return;
  }
  if (!Object.isFrozen(value)) {
    throw new Error('Expected every returned data-economy record to be frozen');
  }
  for (const child of Object.values(value as Record<string, unknown>)) {
    expectDeepFrozen(child);
  }
}
