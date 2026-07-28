import { describe, expect, it } from 'vitest';
import { resolveFeedLab } from '../../src/ui/labEvents';
import { runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import { makeModel, makeRival, makeState } from '../engine/fixtures';
import type { GameState } from '../../src/engine/types';

/**
 * Wire rows resolved to the wrong lab in play: every one of them opened the
 * player's profile.
 *
 * The cause is in these fixtures, captured verbatim from a running game —
 * `_nextModelId` numbers models per LAB, so a rival's second model and the
 * player's second model are both `model-2`. Matching a feed row to a lab by
 * model id therefore matched the player's portfolio first and always won.
 *
 * The fix is attribution at the source: the engine knows exactly whose event it
 * is when it pushes one. Text is a fallback for rows saved before that, and an
 * unresolvable row is rendered as plain text — never as the player.
 */

/** A world where the player and a rival BOTH own a model called `model-2`. */
function collidingWorld(): GameState {
  return makeState({
    models: [
      makeModel({ id: 'model-1', name: 'Nova-1' }),
      makeModel({ id: 'model-2', name: 'Libre' }),
    ],
    rivals: [
      makeRival({
        id: 'cheapmind',
        strategy: 'cheap',
        models: [
          makeModel({ id: 'cheapmind-model-1', name: 'CM-1' }),
          makeModel({ id: 'model-2', name: 'CM-2' }),
        ],
      }),
      makeRival({ id: 'frontiermax', strategy: 'frontier', models: [] }),
    ],
  });
}

describe('resolveFeedLab against real feed rows', () => {
  it('sends a rival release to the rival, not to the player who shares the model id', () => {
    expect(
      resolveFeedLab(collidingWorld(), {
        kind: 'rivalRelease',
        message: 'CheapMind deployed CM-2 — capability 32',
        modelId: 'model-2',
        actorId: 'cheapmind',
      }),
    ).toBe('cheapmind');
  });

  it('sends the player’s own model-ready row to the player', () => {
    expect(
      resolveFeedLab(collidingWorld(), {
        kind: 'modelReady',
        message: 'Libre finished training - ready to deploy',
        modelId: 'model-2',
        actorId: 'player',
      }),
    ).toBe('player');
  });

  it('sends a wind-down and an exit to the lab they are about', () => {
    const world = collidingWorld();

    expect(
      resolveFeedLab(world, {
        kind: 'rivalWindDown',
        message:
          'FrontierMax is insolvent and has begun winding down — its investors declined another round.',
        actorId: 'frontiermax',
      }),
    ).toBe('frontiermax');

    expect(
      resolveFeedLab(world, {
        kind: 'rivalExit',
        message: "FrontierMax has shut down and released FM-3's weights on the way out.",
        actorId: 'frontiermax',
      }),
    ).toBe('frontiermax');
  });

  it('leaves an unattributable system row unlinked rather than blaming the player', () => {
    expect(
      resolveFeedLab(collidingWorld(), {
        kind: 'gpusOnline',
        message: '25 GPUs came online',
      }),
    ).toBeUndefined();

    expect(
      resolveFeedLab(collidingWorld(), {
        kind: 'researchComplete',
        message: 'Scaling Recipes research complete',
      }),
    ).toBeUndefined();
  });

  it('falls back to the lab named in the copy for a row saved before attribution', () => {
    expect(
      resolveFeedLab(collidingWorld(), {
        kind: 'rivalRelease',
        message: 'CheapMind deployed CM-2 — capability 32',
        modelId: 'model-2',
      }),
    ).toBe('cheapmind');
  });

  it('never falls back to the player on a bare model id', () => {
    // Ambiguous by construction: both labs own `model-2` and nothing else in
    // the row says which. Guessing the player is how the bug shipped.
    expect(
      resolveFeedLab(collidingWorld(), {
        kind: 'modelReady',
        message: 'Something finished training',
        modelId: 'model-2',
      }),
    ).toBeUndefined();
  });

  it('resolves an unambiguous player model id when nothing else can', () => {
    expect(
      resolveFeedLab(collidingWorld(), {
        kind: 'modelReady',
        message: 'Nova-1 finished training - ready to deploy',
        modelId: 'model-1',
      }),
    ).toBe('player');
  });
});

describe('the engine attributes every event it emits', () => {
  it('stamps the acting lab on a rival release, and the player on its own', () => {
    let state = createInitialState(3, { labName: 'Aurora Labs' });
    const kinds = new Map<string, string | undefined>();

    for (let index = 0; index < 400; index += 1) {
      const result = runDay(state, []);
      for (const event of result.events) {
        if (!kinds.has(event.kind)) kinds.set(event.kind, event.actorId);
      }
      state = result.state;
    }

    expect(kinds.size).toBeGreaterThan(0);
    // Nothing reaches the player's feed unattributed.
    for (const [, actorId] of kinds) {
      expect(actorId).toBeDefined();
    }
    expect(kinds.get('rivalRelease')).not.toBe('player');
  });
});
