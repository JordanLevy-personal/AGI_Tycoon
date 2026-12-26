import { describe, expect, it, vi } from 'vitest';
import {
  PORTFOLIO_COLLAPSED_ROWS,
  portfolioView,
} from '../../src/ui/modelPortfolio';
import {
  getPortfolioPrefs,
  rememberPortfolioPrefs,
} from '../../src/ui/chartPrefs';
import type { ModelEntity, TrainingRun } from '../../src/engine/types';
import { makeModel } from '../engine/fixtures';

// Jordan, playtest 2026-07-28: "the number of models gets quite large... I'd
// rather we just show the top 5 or so models, ranked at the top by capability,
// with a 'view more' button". Ranking, the always-visible rows, and the count
// label are the whole decision; the table is a dumb renderer of this list.

function model(
  id: string,
  capability: number,
  overrides: Partial<ModelEntity> = {},
): ModelEntity {
  return makeModel({
    id,
    name: id.toUpperCase(),
    stats: {
      capability,
      knowledge: capability,
      alignment: capability,
      efficiency: 50,
      safety: 50,
    },
    ...overrides,
  });
}

/** Eight serving models, capability 80 down to 10. */
function eightModels(): ModelEntity[] {
  return [10, 20, 30, 40, 50, 60, 70, 80].map((capability, index) =>
    model(`m${index + 1}`, capability),
  );
}

function run(modelId: string): TrainingRun {
  return {
    id: `run-${modelId}`,
    kind: 'pretrain',
    modelId,
    reservedGpus: 10,
    autoReserve: false,
    targetGpuDays: 1_000,
    investedGpuDays: 100,
  };
}

const ids = (models: ModelEntity[]) => models.map((entry) => entry.id);

describe('portfolio ranking', () => {
  it('collapses to the strongest five, capability descending', () => {
    const view = portfolioView({ models: eightModels(), expanded: false });

    expect(view.rows).toHaveLength(PORTFOLIO_COLLAPSED_ROWS);
    expect(ids(view.rows)).toEqual(['m8', 'm7', 'm6', 'm5', 'm4']);
  });

  it('shows every model when expanded, deprecated last', () => {
    const models = eightModels();
    models[7]!.status = 'deprecated'; // the capability-80 model
    const view = portfolioView({ models, expanded: true });

    expect(ids(view.rows)).toEqual([
      'm7',
      'm6',
      'm5',
      'm4',
      'm3',
      'm2',
      'm1',
      'm8',
    ]);
  });

  it('keeps a deprecated model out of the top five while better ones trade', () => {
    const models = eightModels();
    models[7]!.status = 'deprecated';
    const view = portfolioView({ models, expanded: false });

    expect(ids(view.rows)).toEqual(['m7', 'm6', 'm5', 'm4', 'm3']);
  });

  it('never hides a run in progress, however weak the model looks', () => {
    const models = eightModels();
    const wip = model('wip', 0, { status: 'training' });
    const view = portfolioView({
      models: [...models, wip],
      trainingRuns: [run('wip')],
      expanded: false,
    });

    expect(ids(view.rows)).toContain('wip');
    expect(view.rows).toHaveLength(PORTFOLIO_COLLAPSED_ROWS + 1);
  });

  it('never hides the selected model', () => {
    const view = portfolioView({
      models: eightModels(),
      selectedId: 'm1',
      expanded: false,
    });

    expect(ids(view.rows)).toEqual(['m8', 'm7', 'm6', 'm5', 'm4', 'm1']);
  });

  it('counts a selected training model once', () => {
    const wip = model('wip', 0, { status: 'training' });
    const view = portfolioView({
      models: [...eightModels(), wip],
      trainingRuns: [run('wip')],
      selectedId: 'wip',
      expanded: false,
    });

    expect(ids(view.rows).filter((id) => id === 'wip')).toHaveLength(1);
  });
});

describe('the expand control', () => {
  it('offers the full list with the total in the label', () => {
    const view = portfolioView({ models: eightModels(), expanded: false });

    expect(view.canExpand).toBe(true);
    expect(view.hiddenCount).toBe(3);
    expect(view.toggleLabel).toBe('VIEW ALL (8)');
  });

  it('offers the way back once expanded', () => {
    const view = portfolioView({ models: eightModels(), expanded: true });

    expect(view.hiddenCount).toBe(0);
    expect(view.toggleLabel).toBe('SHOW TOP 5');
  });

  it('stays out of the way when nothing is hidden', () => {
    const models = eightModels().slice(0, 4);
    const view = portfolioView({ models, expanded: false });

    expect(view.canExpand).toBe(false);
    expect(view.rows).toHaveLength(4);
  });

  it('stays out of the way when the always-included rows are the whole list', () => {
    // Six models, but the sixth is training: collapsed already shows all six,
    // so a control that claims to reveal something would be lying.
    const models = [1, 2, 3, 4, 5].map((n) => model(`m${n}`, n * 10));
    const wip = model('wip', 0, { status: 'training' });
    const view = portfolioView({
      models: [...models, wip],
      trainingRuns: [run('wip')],
      expanded: false,
    });

    expect(view.rows).toHaveLength(6);
    expect(view.canExpand).toBe(false);
  });

  it('reports an empty portfolio without offering a control', () => {
    const view = portfolioView({ models: [], expanded: false });

    expect(view.empty).toBe(true);
    expect(view.rows).toEqual([]);
    expect(view.canExpand).toBe(false);
  });
});

describe('portfolio preferences survive a tab switch', () => {
  it('defaults to collapsed', async () => {
    vi.resetModules();
    const fresh = await import('../../src/ui/chartPrefs');
    expect(fresh.getPortfolioPrefs()).toEqual({ expanded: false });
  });

  it('remembers an expansion', () => {
    rememberPortfolioPrefs({ expanded: true });
    expect(getPortfolioPrefs().expanded).toBe(true);
  });
});
