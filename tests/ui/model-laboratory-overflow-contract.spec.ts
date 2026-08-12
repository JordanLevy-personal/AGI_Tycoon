import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const modelsTabSource = readFileSync('src/ui/tabs/ModelsTab.tsx', 'utf8');
const planFormSource = readFileSync(
  'src/ui/components/TrainingPlanForm.tsx',
  'utf8',
);
const css = readFileSync('src/index.css', 'utf8');

function declarations(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`));
  expect(match, `missing CSS rule for ${selector}`).toBeTruthy();
  return match![1]!;
}

function expectContained(rule: string): void {
  expect(rule).toMatch(/min-width\s*:\s*0/);
  expect(rule).toMatch(/max-width\s*:\s*100%/);
}

describe('Model laboratory document overflow contract', () => {
  it('contains the wide portfolio table in a named internal scroller', () => {
    expect(modelsTabSource).toMatch(
      /className=["']model-portfolio-scroll["'][\s\S]*?<table className=["']data-table["']>/,
    );

    const scroller = declarations('.model-portfolio-scroll');
    expectContained(scroller);
    expect(scroller).toMatch(/overflow-x\s*:\s*auto/);
  });

  it('lets the training-plan grid and its native controls shrink to the panel', () => {
    expect(planFormSource).toMatch(
      /<div className=["']model-laboratory-form["']>/,
    );

    expectContained(declarations('.model-laboratory-form'));
    expectContained(declarations('.model-laboratory-form > *'));

    const controls = declarations(
      '.model-laboratory-form :is(input, select)',
    );
    expectContained(controls);
    expect(controls).toMatch(/width\s*:\s*100%/);
  });
});
