import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function source(relativePath: string): string {
  const url = new URL(relativePath, import.meta.url);
  return existsSync(url) ? readFileSync(url, 'utf8') : '';
}

const modelsTabSource = source('../../src/ui/tabs/ModelsTab.tsx');
const planFormSource = source(
  '../../src/ui/components/TrainingPlanForm.tsx',
);
const allocationSource = source(
  '../../src/ui/components/TrainingAllocationPanel.tsx',
);
const curveSource = source('../../src/ui/components/TrainingCurve.tsx');
const identitySource = source(
  '../../src/ui/components/ModelIdentityCard.tsx',
);
const demandPopupSource = source(
  '../../src/ui/components/ModelDemandPopup.tsx',
);
const cssSource = source('../../src/index.css');

function declarations(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return cssSource.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`))?.[1] ?? '';
}

describe('v0.5 model-laboratory component contract', () => {
  it('keeps ModelsTab as a composition shell for focused components', () => {
    expect(modelsTabSource).toContain('TrainingPlanForm');
    expect(modelsTabSource).toContain('TrainingAllocationPanel');
    expect(modelsTabSource).toContain('TrainingCurve');
    expect(modelsTabSource).toContain('ModelIdentityCard');
  });

  it('labels every plan control and announces engine validation reasons', () => {
    expect(planFormSource).toMatch(/<fieldset[\s>]/);
    expect(planFormSource).toMatch(/<legend[^>]*>[^<]*TRAINING PLAN/i);
    expect(planFormSource).toMatch(/<label[^>]+htmlFor=["'][^"']*architecture/i);
    expect(planFormSource).toMatch(/<label[^>]+htmlFor=["'][^"']*parameter/i);
    expect(planFormSource).toMatch(/<label[^>]+htmlFor=["'][^"']*token/i);
    expect(planFormSource).toMatch(/<label[^>]+htmlFor=["'][^"']*dataset/i);
    expect(planFormSource).toContain('aria-describedby');
    expect(planFormSource).toMatch(/aria-live=["']polite["']|role=["']alert["']/);
    expect(planFormSource).toContain('validationReasons');
    expect(planFormSource).toContain('createStartPretrainAction');
  });

  it('presents uncertainty as a labelled benchmark range, not one exact score', () => {
    expect(planFormSource).toMatch(/<table[\s>]/);
    expect(planFormSource).toMatch(/<caption[^>]*>[^<]*PROJECTED BENCHMARK RANGE/i);
    expect(planFormSource).toMatch(/>P10</i);
    expect(planFormSource).toMatch(/>P50</i);
    expect(planFormSource).toMatch(/>P90</i);
    expect(planFormSource).toContain('guidance.reasons');
    expect(planFormSource).toContain('recommendedParameterCountB');
    expect(planFormSource).toContain('recommendedTokenBudgetB');
  });

  it('shows the delegated economic quote beside the compute budget', () => {
    expect(planFormSource).toContain('costQuote.quote.totalEconomicCostUsd');
    expect(planFormSource).toContain('costQuote.quote.opportunityCostUsd');
    expect(planFormSource).toContain('costQuote.quote.replacementCostUsd');
    expect(planFormSource).toContain('costQuote.marketSnapshot');
    expect(planFormSource).toContain('does not book cash');
  });

  it('renders stored demand strengths and named terms without engine recomputation', () => {
    expect(demandPopupSource).toContain('buildModelDemandExplanationView');
    expect(demandPopupSource).toContain('model.demandExplanation');
    expect(demandPopupSource).toContain('segment.strength');
    expect(demandPopupSource).toContain('term.sourceKind');
    expect(demandPopupSource).toContain('term.sourceId');
    expect(demandPopupSource).toContain('term.multiplier');
    expect(demandPopupSource).toContain('term.message');
    expect(demandPopupSource).not.toContain('explainRichModelDemand');
  });

  it('uses a native keyboard-adjustable range and a live total for allocation', () => {
    expect(allocationSource).toMatch(/<fieldset[\s>]/);
    expect(allocationSource).toMatch(/type=["']range["']/);
    expect(allocationSource).toMatch(/min=\{?0\}?/);
    expect(allocationSource).toMatch(/max=\{?100\}?/);
    expect(allocationSource).toContain('aria-valuetext');
    expect(allocationSource).toContain('aria-describedby');
    expect(allocationSource).toContain('aria-live="polite"');
    expect(allocationSource).toContain('totalSharePercent');
    expect(allocationSource).toContain('createSetTrainingAllocationAction');
  });

  it('gives the loss curve an accessible name and checkpoint text fallback', () => {
    expect(curveSource).toMatch(/role=["']img["']/);
    expect(curveSource).toContain('aria-label');
    expect(curveSource).toMatch(/checkpoint/i);
    expect(curveSource).toMatch(/loss/i);
    expect(curveSource).toContain('progressPercent');
  });

  it('renders benchmark identity and durable provenance without recomputing capability', () => {
    expect(identitySource).toMatch(/aria-label=["'][^"']*model identity/i);
    expect(identitySource).toContain('benchmarks');
    expect(identitySource).toContain('provenance');
    expect(identitySource).toContain('compatibilityCapability');
    expect(identitySource).not.toContain('deriveCompatibilityCapability');
    expect(identitySource).not.toMatch(/benchmarks[^;]*reduce\(/s);
  });

  it('contains wide evidence inside the panel and collapses the layout on narrow screens', () => {
    expect(planFormSource).toContain('model-laboratory-scroll');
    expect(modelsTabSource).toContain('model-laboratory-grid');

    const grid = declarations('.model-laboratory-grid');
    expect(grid).toMatch(/minmax\(0,\s*1fr\)/);

    const scroller = declarations('.model-laboratory-scroll');
    expect(scroller).toMatch(/max-width\s*:\s*100%/);
    expect(scroller).toMatch(/min-width\s*:\s*0/);
    expect(scroller).toMatch(/overflow-x\s*:\s*auto/);

    expect(cssSource).toMatch(
      /@media\s*\(max-width:\s*(?:700|768|900)px\)[\s\S]*?\.model-laboratory-grid\s*\{[^}]*grid-template-columns\s*:\s*1fr/s,
    );
  });
});
