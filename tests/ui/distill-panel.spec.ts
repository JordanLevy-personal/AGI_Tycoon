import { afterEach, describe, expect, it } from 'vitest';
import {
  __resetFeatureFlags,
  __setDistillationEnabled,
} from '../../src/engine/featureFlags';
import { distillPanelView } from '../../src/ui/distillPanel';
import { makeModel } from '../engine/fixtures';

// Distillation is parked this build (constants.ts DISTILLATION_ENABLED). The
// panel does not vanish — a mechanic that silently disappears reads as a bug —
// it states the situation and offers no controls, because a disabled form the
// player can fill in and not submit is worse than no form.

const MODELS = [
  makeModel({ id: 'm1', name: 'Teacher', status: 'serving' }),
  makeModel({ id: 'm2', name: 'Shelved', status: 'ready' }),
  makeModel({ id: 'm3', name: 'Retired', status: 'deprecated' }),
  makeModel({ id: 'm4', name: 'WIP', status: 'training' }),
];

afterEach(() => {
  __resetFeatureFlags();
});

describe('the distill panel while the mechanic is parked', () => {
  it('explains itself instead of rendering a form', () => {
    const view = distillPanelView({ models: MODELS, unlocked: ['distillation'] });

    expect(view.mode).toBe('disabled');
    expect(view.note).toBe('Distillation is being reworked — disabled this build');
    expect(view.sources).toEqual([]);
  });

  it('says the same thing to a lab that never unlocked it', () => {
    const view = distillPanelView({ models: MODELS, unlocked: [] });

    expect(view.mode).toBe('disabled');
  });

  it('opens for the completed v0.7 funded distillation program', () => {
    const view = distillPanelView({
      models: MODELS,
      unlocked: [],
      fundedDistillationUnlocked: true,
    });

    expect(view.mode).toBe('form');
    expect(view.sources.map((model) => model.id)).toEqual(['m1', 'm2']);
    expect(view.note).toBeUndefined();
  });
});

describe('the distill panel when the mechanic is live', () => {
  it('stays out of the way until the research lands', () => {
    __setDistillationEnabled(true);
    const view = distillPanelView({ models: MODELS, unlocked: [] });

    expect(view.mode).toBe('hidden');
  });

  it('offers every model a teacher can be, and no others', () => {
    __setDistillationEnabled(true);
    const view = distillPanelView({ models: MODELS, unlocked: ['distillation'] });

    expect(view.mode).toBe('form');
    expect(view.sources.map((model) => model.id)).toEqual(['m1', 'm2']);
    expect(view.note).toBeUndefined();
  });

  it('reports an empty bench rather than an empty dropdown', () => {
    __setDistillationEnabled(true);
    const view = distillPanelView({
      models: [makeModel({ id: 'm4', status: 'training' })],
      unlocked: ['distillation'],
    });

    expect(view.mode).toBe('form');
    expect(view.sources).toEqual([]);
    expect(view.empty).toBe(true);
  });
});
