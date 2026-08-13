import {
  GPU_RESTOCK_VARIANCE,
  RIVAL_CADENCE_JITTER_DAYS,
  RIVAL_TRAINING_NOISE,
  SEGMENT_DEMAND_WOBBLE,
} from './constants.js';
import type { Rng, Segment } from './types.js';

/** Deterministic mulberry32 PRNG so entire runs replay from a seed. */
export function createRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Seeded value noise: one draw in [0, 1) for one (seed, stream, coordinates)
 * point, with no generator state to thread anywhere.
 *
 * A stateful generator would make every draw depend on how many draws every
 * other subsystem happened to take first, so adding one call site anywhere
 * would silently reshuffle the whole game. This is order-independent instead:
 * ask for `('rivalCadence', [rival, day])` whenever you like and you get the
 * same number. The `stream` tag is the domain separator — two subsystems
 * drawing at the same coordinates get uncorrelated values — and every draw
 * still comes out of `createRng`, so there is exactly one PRNG in the engine.
 */
export function streamDraw(
  seed: number,
  stream: string,
  coords: readonly number[] = [],
): number {
  let hash = _mix(seed >>> 0, _hashString(stream));
  for (const coord of coords) {
    hash = _mix(hash, Math.trunc(coord) | 0);
  }
  return createRng(hash)();
}

/** A symmetric draw in [-magnitude, +magnitude]. */
export function streamJitter(
  seed: number,
  stream: string,
  coords: readonly number[],
  magnitude: number,
): number {
  return (streamDraw(seed, stream, coords) * 2 - 1) * magnitude;
}

/** One actor-neutral draw for a startup round's deterministic offer book. */
export function fundingPolicyDraw(
  seed: number,
  day: number,
  roundSequence: number,
  drawIndex: number,
): number {
  return streamDraw(seed, 'fundingPolicy', [day, roundSequence, drawIndex]);
}

// --- The engine's stochastic inputs, in one place ---------------------------
//
// Every seeded draw the simulation makes is named here, so "what actually
// differs between two seeds?" has a single answer you can read.

/** Days to slip one rival's next review, in {-2..+2}. */
export function rivalCadenceJitterDays(
  seed: number,
  rivalId: string,
  day: number,
): number {
  return Math.round(
    streamJitter(
      seed,
      'rivalCadence',
      [_hashString(rivalId), day],
      RIVAL_CADENCE_JITTER_DAYS,
    ),
  );
}

/** Multiplier on the *effective compute* a rival's completed run got out of
 * its cluster. Capability follows through the log scaling law, so this is a
 * fraction of a point, not a coin flip on a close benchmark race. */
export function rivalTrainingCompute(
  seed: number,
  rivalId: string,
  day: number,
): number {
  return (
    1 +
    streamJitter(
      seed,
      'rivalTraining',
      [_hashString(rivalId), day],
      RIVAL_TRAINING_NOISE,
    )
  );
}

/** Mean-preserving multiplier on one segment's addressable pool for one day. */
export function segmentDemandWobble(
  seed: number,
  day: number,
  segment: Segment,
): number {
  return (
    1 +
    streamJitter(
      seed,
      'segmentDemand',
      [_hashString(segment), day],
      SEGMENT_DEMAND_WOBBLE,
    )
  );
}

/** Multiplier on one quarter's GPU restock batch. */
export function gpuRestockVariance(seed: number, quarter: number): number {
  return 1 + streamJitter(seed, 'gpuRestock', [quarter], GPU_RESTOCK_VARIANCE);
}

/** FNV-1a over the tag, so a stream is named rather than numbered. */
function _hashString(value: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** One avalanche round, so adjacent coordinates land far apart. */
function _mix(left: number, right: number): number {
  let hash = (left ^ Math.imul(right ^ (right >>> 16), 0x45d9f3b)) >>> 0;
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b) >>> 0;
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b) >>> 0;
  return (hash ^ (hash >>> 16)) >>> 0;
}
