import { describe, expect, it } from 'vitest';
import {
  getResearchProgramDefinition,
  V07_RESEARCH_PROGRAM_DEFINITIONS,
} from '../../../src/engine/research/programCatalog';
import { TALENT_DOMAINS } from '../../../src/engine/talent/contracts';

function expectDeepFrozen(value: unknown): void {
  if (typeof value !== 'object' || value === null) return;
  expect(Object.isFrozen(value)).toBe(true);
  for (const child of Object.values(value as Record<string, unknown>)) {
    expectDeepFrozen(child);
  }
}

describe('v0.7 research program catalog', () => {
  it('publishes one immutable versioned DAG with useful opportunities in every talent domain', () => {
    const rows = V07_RESEARCH_PROGRAM_DEFINITIONS;
    const ids = rows.map(({ id }) => id);
    const keys = rows.map(({ id, version }) => `${id}@${version}`);
    const byId = new Map(rows.map((row) => [row.id, row]));

    expect(ids).toEqual(ids.toSorted());
    expect(new Set(keys).size).toBe(keys.length);
    expect(new Set(rows.map(({ domain }) => domain))).toEqual(
      new Set(TALENT_DOMAINS),
    );
    for (const row of rows) {
      expect(row.version).toBe(1);
      expect(row.requiredWork).toBeGreaterThan(0);
      expect(row.minimumCashPerDay).toBeLessThanOrEqual(row.usefulCashPerDay);
      expect(row.minimumComputePerDay).toBeLessThanOrEqual(
        row.usefulComputePerDay,
      );
      expect(row.talent.domain).toBe(row.domain);
      expect(row.talent.minimumCapacity).toBeLessThanOrEqual(
        row.talent.usefulCapacity,
      );
      expect(row.effects.length).toBeGreaterThan(0);
      for (const prerequisiteId of row.prerequisiteDefinitionIds) {
        expect(byId.has(prerequisiteId)).toBe(true);
        expect(prerequisiteId < row.id).toBe(true);
      }
    }
    expectDeepFrozen(rows);
  });

  it('resolves exact versions without leaking catalog references', () => {
    const source = V07_RESEARCH_PROGRAM_DEFINITIONS[0]!;
    const resolved = getResearchProgramDefinition(source.id, source.version);

    expect(resolved).toEqual(source);
    expect(resolved).not.toBe(source);
    expectDeepFrozen(resolved);
    expect(getResearchProgramDefinition(source.id, 2)).toBeUndefined();
    expect(getResearchProgramDefinition('unknown-program', 1)).toBeUndefined();
  });
});
