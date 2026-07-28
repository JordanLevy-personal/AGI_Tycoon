import { describe, expect, it } from 'vitest';
import { runDay } from '../../src/engine/simulation';
import { makeModel, makeRival, makeState } from './fixtures';

/**
 * A completed post-train is an event.
 *
 * It is the second most consequential thing a lab does — it is where alignment
 * comes from, and alignment is what enterprise pays for — and it reached the
 * player only as a generic "model ready" with no numbers, while a rival's
 * reached them not at all.
 */
describe('post-training completion events', () => {
  function posttrainingWorld() {
    return makeState({
      models: [
        makeModel({
          id: 'm1',
          name: 'Nova-1',
          status: 'serving',
          stats: {
            capability: 50,
            knowledge: 50,
            alignment: 50,
            efficiency: 50,
            safety: 50,
          },
        }),
      ],
      trainingRuns: [
        {
          id: 'run-1',
          kind: 'posttrain',
          modelId: 'm1',
          reservedGpus: 60,
          targetGpuDays: 50,
          investedGpuDays: 0,
        },
      ],
    });
  }

  it('announces the completion as its own kind, carrying what it bought', () => {
    const result = runDay(posttrainingWorld(), []);

    const event = result.events.find((entry) => entry.kind === 'posttrainComplete');
    expect(event).toBeDefined();
    expect(event?.modelId).toBe('m1');
    expect(event?.actorId).toBe('player');
    expect(event?.message).toContain('Nova-1');
    expect(event?.message.toLowerCase()).toContain('alignment');
  });

  it('no longer interrupts the run for a model that is already serving', () => {
    // `modelReady` stops the clock and asks the player to go deploy. A
    // post-train on a live model has nothing to deploy.
    const result = runDay(posttrainingWorld(), []);

    expect(result.events.some((entry) => entry.kind === 'modelReady')).toBe(false);
  });

  it('puts a rival’s post-train on the wire, attributed to the rival', () => {
    const state = makeState({
      rivals: [
        makeRival({
          id: 'cheapmind',
          strategy: 'cheap',
          models: [makeModel({ id: 'cm-1', name: 'CM-1', status: 'serving' })],
          trainingRuns: [
            {
              id: 'cm-run',
              kind: 'posttrain',
              modelId: 'cm-1',
              reservedGpus: 60,
              targetGpuDays: 50,
              investedGpuDays: 0,
            },
          ],
        }),
      ],
    });

    const result = runDay(state, []);

    const event = result.events.find((entry) => entry.kind === 'posttrainComplete');
    expect(event?.actorId).toBe('cheapmind');
    expect(event?.message).toContain('CM-1');
  });

  it('keeps a rival’s routine training noise off the player’s wire', () => {
    const state = makeState({
      rivals: [
        makeRival({
          id: 'cheapmind',
          strategy: 'cheap',
          models: [makeModel({ id: 'cm-2', name: 'CM-2', status: 'training' })],
          trainingRuns: [
            {
              id: 'cm-run',
              kind: 'pretrain',
              modelId: 'cm-2',
              reservedGpus: 60,
              targetGpuDays: 50,
              investedGpuDays: 0,
            },
          ],
        }),
      ],
    });

    const result = runDay(state, []);

    expect(result.events.some((entry) => entry.kind === 'modelReady')).toBe(false);
  });
});
