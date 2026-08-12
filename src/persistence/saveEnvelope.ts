import type { GameState } from '../engine/types';
import {
  DEFAULT_DIFFICULTY_ID,
  LEGACY_V031_RULESET_ID,
  resolveRuleset,
  type DifficultyId,
  type RulesetId,
} from '../engine/core/rules';
import { GAME_VERSION, SAVE_SCHEMA_VERSION } from '../version';

export const LEGACY_V030_GAME_VERSION = '0.3.0' as const;

/**
 * A raw v0.3.0 save did not record a creation time. Use a stable ISO sentinel
 * instead of inventing a wall-clock value during replay or migration.
 */
export const LEGACY_SAVE_CREATED_AT_ISO = '1970-01-01T00:00:00.000Z' as const;

export type SavePresentation = Record<string, unknown>;

export interface SaveEnvelope<
  TPresentation extends SavePresentation = SavePresentation,
> {
  readonly schemaVersion: number;
  readonly gameVersion: string;
  readonly createdAtIso: string;
  readonly state: GameState;
  readonly presentation: TPresentation;
}

export interface SaveMigration {
  readonly from: number;
  readonly to: number;
  migrate(input: unknown): unknown;
}

export class SaveMigrationError extends Error {
  readonly fromSchemaVersion: number;
  readonly toSchemaVersion: number;

  constructor(from: number, to: number, detail: string, options?: ErrorOptions) {
    super(
      `Could not migrate save from schema ${from} to schema ${to}: ${detail}`,
      options,
    );
    this.name = 'SaveMigrationError';
    this.fromSchemaVersion = from;
    this.toSchemaVersion = to;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function requireValidStateIdentity(state: Record<string, unknown>): void {
  if (
    typeof state.rulesetId !== 'string' ||
    typeof state.difficultyId !== 'string'
  ) {
    throw new SaveMigrationError(
      SAVE_SCHEMA_VERSION,
      SAVE_SCHEMA_VERSION,
      `schema ${SAVE_SCHEMA_VERSION} state is missing ruleset or difficulty identity`,
    );
  }
  try {
    resolveRuleset(
      state.rulesetId as RulesetId,
      state.difficultyId as DifficultyId,
    );
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    throw new SaveMigrationError(
      SAVE_SCHEMA_VERSION,
      SAVE_SCHEMA_VERSION,
      `invalid ruleset identity: ${detail}`,
      { cause },
    );
  }
}

function isPositiveSequence(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 1;
}

function requireModelLabSequences(state: Record<string, unknown>): void {
  if (!isPositiveSequence(state.nextTrainingRunSequence)) {
    throw new SaveMigrationError(
      SAVE_SCHEMA_VERSION,
      SAVE_SCHEMA_VERSION,
      'schema 3 state is missing a valid next training sequence',
    );
  }
  if (
    !Array.isArray(state.rivals) ||
    state.rivals.some(
      (rival) =>
        !isRecord(rival) ||
        !isPositiveSequence(rival.nextTrainingRunSequence),
    )
  ) {
    throw new SaveMigrationError(
      SAVE_SCHEMA_VERSION,
      SAVE_SCHEMA_VERSION,
      'schema 3 rival is missing a valid next training sequence',
    );
  }
}

function inferredNextTrainingRunSequence(actor: Record<string, unknown>): number {
  const sequences: number[] = [];
  if (Array.isArray(actor.trainingRuns)) {
    for (const run of actor.trainingRuns) {
      if (isRecord(run) && isPositiveSequence(run.runSequence)) {
        sequences.push(run.runSequence);
      }
    }
  }
  if (Array.isArray(actor.models)) {
    for (const model of actor.models) {
      if (!isRecord(model) || !isRecord(model.identity)) continue;
      const provenance = model.identity.provenance;
      if (isRecord(provenance) && isPositiveSequence(provenance.runSequence)) {
        sequences.push(provenance.runSequence);
      }
    }
  }
  return Math.max(1, ...sequences.map((sequence) => sequence + 1));
}

function schemaVersionOf(input: unknown): number {
  if (!isRecord(input) || !Object.hasOwn(input, 'schemaVersion')) return 0;
  const version = input.schemaVersion;
  if (!Number.isSafeInteger(version) || (version as number) < 0) {
    throw new SaveMigrationError(
      0,
      SAVE_SCHEMA_VERSION,
      `invalid schema version ${String(version)}`,
    );
  }
  return version as number;
}

/**
 * Run a linear save-migration chain against a private clone. A migration can
 * mutate its working value, but it cannot mutate the caller's source value.
 */
export class SaveMigrationRegistry {
  readonly #targetSchemaVersion: number;
  readonly #migrations: ReadonlyMap<number, SaveMigration>;

  constructor(targetSchemaVersion: number, migrations: readonly SaveMigration[]) {
    if (!Number.isSafeInteger(targetSchemaVersion) || targetSchemaVersion < 0) {
      throw new Error(`Invalid target save schema ${targetSchemaVersion}.`);
    }

    const bySource = new Map<number, SaveMigration>();
    for (const migration of migrations) {
      if (bySource.has(migration.from)) {
        throw new Error(`Duplicate save migration from schema ${migration.from}.`);
      }
      if (migration.to !== migration.from + 1) {
        throw new Error(
          `Save migration must advance one schema: ${migration.from} -> ${migration.to}.`,
        );
      }
      bySource.set(migration.from, migration);
    }

    this.#targetSchemaVersion = targetSchemaVersion;
    this.#migrations = bySource;
  }

  migrate(source: unknown): unknown {
    const sourceVersion = schemaVersionOf(source);
    if (sourceVersion > this.#targetSchemaVersion) {
      throw new SaveMigrationError(
        sourceVersion,
        this.#targetSchemaVersion,
        `newer save schema ${sourceVersion} is not supported`,
      );
    }

    let working: unknown;
    try {
      working = clone(source);
    } catch (cause) {
      throw new SaveMigrationError(
        sourceVersion,
        this.#targetSchemaVersion,
        'source value could not be cloned',
        { cause },
      );
    }

    let version = sourceVersion;
    while (version < this.#targetSchemaVersion) {
      const migration = this.#migrations.get(version);
      if (!migration) {
        throw new SaveMigrationError(
          version,
          this.#targetSchemaVersion,
          `missing migration from schema ${version}`,
        );
      }

      try {
        working = migration.migrate(working);
      } catch (cause) {
        const detail = cause instanceof Error ? cause.message : String(cause);
        throw new SaveMigrationError(version, migration.to, detail, { cause });
      }

      const migratedVersion = schemaVersionOf(working);
      if (migratedVersion !== migration.to) {
        throw new SaveMigrationError(
          version,
          migration.to,
          `migration returned schema ${migratedVersion}`,
        );
      }
      version = migration.to;
    }

    return working;
  }
}

const V030_TO_SCHEMA_ONE: SaveMigration = {
  from: 0,
  to: 1,
  migrate(input) {
    if (!isRecord(input) || !isRecord(input.state)) {
      throw new Error('legacy v0.3.0 save is missing its game state');
    }

    const { state, ...presentation } = input;
    return {
      schemaVersion: 1,
      gameVersion: LEGACY_V030_GAME_VERSION,
      createdAtIso: LEGACY_SAVE_CREATED_AT_ISO,
      state,
      presentation,
    };
  },
};

const SCHEMA_ONE_TO_TWO: SaveMigration = {
  from: 1,
  to: 2,
  migrate(input) {
    if (!isRecord(input) || !isRecord(input.state)) {
      throw new Error('schema 1 save is missing its game state');
    }
    return {
      ...input,
      schemaVersion: 2,
      state: {
        ...input.state,
        rulesetId: LEGACY_V031_RULESET_ID,
        difficultyId: DEFAULT_DIFFICULTY_ID,
      },
    };
  },
};

const SCHEMA_TWO_TO_THREE: SaveMigration = {
  from: 2,
  to: 3,
  migrate(input) {
    if (!isRecord(input) || !isRecord(input.state)) {
      throw new Error('schema 2 save is missing its game state');
    }
    const state = input.state;
    const rivals = Array.isArray(state.rivals)
      ? state.rivals.map((rival) => {
          if (!isRecord(rival)) return rival;
          return {
            ...rival,
            nextTrainingRunSequence: inferredNextTrainingRunSequence(rival),
          };
        })
      : state.rivals;
    return {
      ...input,
      schemaVersion: 3,
      state: {
        ...state,
        nextTrainingRunSequence: inferredNextTrainingRunSequence(state),
        rivals,
      },
    };
  },
};

const DEFAULT_SAVE_MIGRATIONS = new SaveMigrationRegistry(
  SAVE_SCHEMA_VERSION,
  [V030_TO_SCHEMA_ONE, SCHEMA_ONE_TO_TWO, SCHEMA_TWO_TO_THREE],
);

function currentEnvelope(input: unknown): SaveEnvelope {
  if (!isRecord(input)) {
    throw new SaveMigrationError(0, SAVE_SCHEMA_VERSION, 'save must be an object');
  }
  if (input.schemaVersion !== SAVE_SCHEMA_VERSION) {
    throw new SaveMigrationError(
      Number(input.schemaVersion) || 0,
      SAVE_SCHEMA_VERSION,
      `expected schema ${SAVE_SCHEMA_VERSION}`,
    );
  }
  if (
    typeof input.gameVersion !== 'string' ||
    typeof input.createdAtIso !== 'string' ||
    !isRecord(input.state) ||
    !isRecord(input.presentation)
  ) {
    throw new SaveMigrationError(
      SAVE_SCHEMA_VERSION,
      SAVE_SCHEMA_VERSION,
      `schema ${SAVE_SCHEMA_VERSION} envelope is missing version, creation time, state, or presentation`,
    );
  }
  requireValidStateIdentity(input.state);
  requireModelLabSequences(input.state);
  return input as unknown as SaveEnvelope;
}

/** Create a new save. The UI adapter supplies the clock value explicitly. */
export function createSaveEnvelope<TPresentation extends SavePresentation>(
  state: GameState,
  presentation: TPresentation,
  createdAtIso: string,
): SaveEnvelope<TPresentation> {
  requireValidStateIdentity(state as unknown as Record<string, unknown>);
  requireModelLabSequences(state as unknown as Record<string, unknown>);
  return {
    schemaVersion: SAVE_SCHEMA_VERSION,
    gameVersion: GAME_VERSION,
    createdAtIso,
    state: clone(state),
    presentation: clone(presentation),
  };
}

/** Decode a current envelope or migrate an unversioned v0.3.0 store value. */
export function migrateSave(input: unknown): SaveEnvelope {
  return currentEnvelope(DEFAULT_SAVE_MIGRATIONS.migrate(input));
}

function canonicalValue(value: unknown, seen: WeakSet<object>): unknown {
  if (Array.isArray(value)) {
    if (seen.has(value)) throw new TypeError('Cannot hash a cyclic state.');
    seen.add(value);
    const result = value.map((item) => canonicalValue(item, seen));
    seen.delete(value);
    return result;
  }
  if (!isRecord(value)) return value;
  if (seen.has(value)) throw new TypeError('Cannot hash a cyclic state.');

  seen.add(value);
  const result: Record<string, unknown> = {};
  for (const key of Object.keys(value).sort()) {
    const item = value[key];
    if (item !== undefined) result[key] = canonicalValue(item, seen);
  }
  seen.delete(value);
  return result;
}

/** Stable, key-order-independent FNV-1a hash of the canonical JSON state. */
export function canonicalStateHash(state: GameState): string {
  const canonical = JSON.stringify(canonicalValue(state, new WeakSet()));
  let hash = 0xcbf29ce484222325n;
  for (let index = 0; index < canonical.length; index += 1) {
    hash ^= BigInt(canonical.charCodeAt(index));
    hash = BigInt.asUintN(64, hash * 0x100000001b3n);
  }
  return `fnv1a64:${hash.toString(16).padStart(16, '0')}`;
}
