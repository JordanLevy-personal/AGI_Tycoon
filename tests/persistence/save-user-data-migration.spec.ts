import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LEGACY_V06_RULESET_ID } from '../../src/engine/core/rules';
import { runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type { GameState } from '../../src/engine/types';
import {
  canonicalStateHash,
  createSaveEnvelope,
  migrateSave,
} from '../../src/persistence/saveEnvelope';
import { GAME_VERSION, SAVE_SCHEMA_VERSION } from '../../src/version';

const V05_FIXTURE_URL = new URL(
  '../fixtures/saves/v0.5.0-alpha.1.json',
  import.meta.url,
);

type MutableEnvelope = {
  schemaVersion: number;
  gameVersion: string;
  state: Record<string, unknown>;
  presentation: Record<string, unknown>;
};

function v05Fixture(): unknown {
  return JSON.parse(readFileSync(V05_FIXTURE_URL, 'utf8')) as unknown;
}

function advance(state: GameState, days: number): GameState {
  let next = state;
  for (let day = 0; day < days; day += 1) {
    next = runDay(next, []).state;
  }
  return next;
}

function expectInertV05UserData(state: GameState): void {
  expect(state.rulesetId).toBe('v0.5.0');
  expect(state.userMarket.segmentPopulations).toEqual([]);
  expect(state.userMarket.cohorts).toEqual([]);
  expect(state.dataEconomy.actors).toEqual([]);
}

function nativeV06Envelope(): MutableEnvelope {
  return JSON.parse(
    JSON.stringify(
      createSaveEnvelope(
        createInitialState(64_001, {
          rulesetId: LEGACY_V06_RULESET_ID,
        }),
        { activeTab: 'users-data' },
        '2026-08-12T14:00:00.000Z',
      ),
    ),
  ) as MutableEnvelope;
}

function nestedRecord(
  record: Record<string, unknown>,
  key: string,
): Record<string, unknown> {
  const value = record[key];
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`Expected ${key} to be a record.`);
  }
  return value as Record<string, unknown>;
}

describe('current save user and data-economy state', () => {
  it('immutably migrates the checked-in v0.5 fixture to inert records without fabricating users', () => {
    const source = v05Fixture();
    const before = structuredClone(source);

    const migrated = migrateSave(source);

    expect(source).toEqual(before);
    expect(migrated).toMatchObject({
      schemaVersion: SAVE_SCHEMA_VERSION,
      gameVersion: '0.5.0-alpha.1',
      state: {
        rulesetId: 'v0.5.0',
        userMarket: {
          segmentPopulations: [],
          cohorts: [],
          nextCohortSequence: 1,
          maximumCohorts: 256,
        },
        dataEconomy: { actors: [] },
      },
    });
    expect(migrated.state.userMarket.cohorts).toHaveLength(0);
    expect(
      migrated.state.userMarket.segmentPopulations.reduce(
        (total, segment) => total + segment.totalUsers,
        0,
      ),
    ).toBe(0);
    expect(migrated.state.userMarket).not.toBe(
      (source as { state: Record<string, unknown> }).state.userMarket,
    );
  });

  it('advances the migrated v0.5 save for 30 days and resumes deterministically with inert v0.6 records', () => {
    const source = v05Fixture();
    const sourceSnapshot = structuredClone(source);
    const migrated = migrateSave(source);
    const initial = structuredClone(migrated.state);

    const uninterrupted = advance(initial, 60);
    const checkpoint = advance(initial, 30);
    expectInertV05UserData(checkpoint);

    const serialized = JSON.stringify(
      createSaveEnvelope(
        checkpoint,
        migrated.presentation,
        '2026-08-12T14:00:00.000Z',
      ),
    );
    const loaded = migrateSave(JSON.parse(serialized));
    expect(loaded).toMatchObject({
      schemaVersion: SAVE_SCHEMA_VERSION,
      gameVersion: GAME_VERSION,
      state: { rulesetId: 'v0.5.0' },
    });
    expectInertV05UserData(loaded.state);

    const resumed = advance(loaded.state, 30);

    expectInertV05UserData(resumed);
    expectInertV05UserData(uninterrupted);
    expect(canonicalStateHash(resumed)).toBe(canonicalStateHash(uninterrupted));
    expect(source).toEqual(sourceSnapshot);
  });

  it.each([
    {
      name: 'missing user market',
      corrupt(envelope: MutableEnvelope) {
        delete envelope.state.userMarket;
      },
      message: /user market.*(?:missing|record)|missing.*user market/i,
    },
    {
      name: 'invalid cohort sequence',
      corrupt(envelope: MutableEnvelope) {
        nestedRecord(envelope.state, 'userMarket').nextCohortSequence = 0;
      },
      message: /cohort.*sequence/i,
    },
    {
      name: 'non-array segment populations',
      corrupt(envelope: MutableEnvelope) {
        nestedRecord(envelope.state, 'userMarket').segmentPopulations = {};
      },
      message: /segment.*populations.*array|user market/i,
    },
    {
      name: 'negative segment population counter',
      corrupt(envelope: MutableEnvelope) {
        const segments = nestedRecord(
          envelope.state,
          'userMarket',
        ).segmentPopulations;
        if (!Array.isArray(segments) || segments.length === 0) {
          throw new Error('Expected a native v0.6 segment population.');
        }
        (segments[0] as Record<string, unknown>).unallocatedUsers = -1;
      },
      message: /segment.*population|unallocated/i,
    },
    {
      name: 'non-array cohorts',
      corrupt(envelope: MutableEnvelope) {
        nestedRecord(envelope.state, 'userMarket').cohorts = {};
      },
      message: /cohorts.*array|user market/i,
    },
    {
      name: 'invalid maximum cohort count',
      corrupt(envelope: MutableEnvelope) {
        nestedRecord(envelope.state, 'userMarket').maximumCohorts = 0;
      },
      message: /maximum.*cohort|cohort.*maximum/i,
    },
    {
      name: 'missing data economy',
      corrupt(envelope: MutableEnvelope) {
        delete envelope.state.dataEconomy;
      },
      message: /data economy.*(?:missing|record)|missing.*data economy/i,
    },
    {
      name: 'non-array data actors',
      corrupt(envelope: MutableEnvelope) {
        nestedRecord(envelope.state, 'dataEconomy').actors = {};
      },
      message: /data.*actors.*array|data economy/i,
    },
  ])('rejects a native v0.6 save with $name', ({ corrupt, message }) => {
    const source = nativeV06Envelope();
    expect(source).toMatchObject({
      schemaVersion: SAVE_SCHEMA_VERSION,
      gameVersion: GAME_VERSION,
      state: { rulesetId: LEGACY_V06_RULESET_ID },
    });
    corrupt(source);

    expect(() => migrateSave(source)).toThrow(message);
  });
});
