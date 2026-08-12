import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const appSource = readFileSync(
  new URL('../../src/App.tsx', import.meta.url),
  'utf8',
);
const briefSource = readFileSync(
  new URL('../../src/ui/components/CommandBrief.tsx', import.meta.url),
  'utf8',
);
const modelSource = readFileSync(
  new URL('../../src/ui/guidanceBriefModel.ts', import.meta.url),
  'utf8',
);
const hookSource = readFileSync(
  new URL('../../src/ui/guidanceBrief.ts', import.meta.url),
  'utf8',
);
const dashboardSource = readFileSync(
  new URL('../../src/ui/tabs/DashboardTab.tsx', import.meta.url),
  'utf8',
);
const checkinSource = readFileSync(
  new URL('../../src/ui/components/QuarterCheckin.tsx', import.meta.url),
  'utf8',
);
const cssSource = readFileSync(
  new URL('../../src/index.css', import.meta.url),
  'utf8',
);

describe('Cycle 12 command-center layout', () => {
  it('moves optional guidance into a dedicated tab while retaining one compact global next move', () => {
    const dashboardTab = appSource.indexOf(
      "{ id: 'dashboard', label: 'Dashboard', Component: DashboardTab }",
    );
    const briefTab = appSource.indexOf(
      "{ id: 'brief', label: 'Command Brief', Component: CommandBrief }",
    );
    const modelsTab = appSource.indexOf(
      "{ id: 'models', label: 'Models & API', Component: ModelsTab }",
    );

    expect(dashboardTab).toBeGreaterThan(-1);
    expect(briefTab).toBeGreaterThan(dashboardTab);
    expect(modelsTab).toBeGreaterThan(briefTab);
    expect(appSource).toContain('<CurrentNextMove onNavigate={navigateTo} />');
    expect(
      appSource.indexOf('<CurrentNextMove onNavigate={navigateTo} />'),
    ).toBeLessThan(
      appSource.indexOf('<nav className="tab-bar" aria-label="Game sections">'),
    );
    expect(briefSource).toContain('aria-label="Current next move"');
    expect(briefSource).toContain('aria-label="Command brief"');
    expect(briefSource).toContain('GUIDANCE_FOCUS_OPTIONS.map');

    const fullBrief = briefSource.slice(
      briefSource.indexOf('export function CommandBrief()'),
    );
    expect(fullBrief).not.toContain('decision-signals');
    expect(fullBrief).not.toContain('onNavigate');
    expect(dashboardSource).not.toContain('command brief above');
  });

  it('derives both surfaces from one guidance adapter without changing engine tab targets', () => {
    expect(
      briefSource.match(/useGuidanceBrief\(\)/g),
    ).toHaveLength(2);
    expect(modelSource).toContain('buildOpeningDecision');
    expect(modelSource).toContain('buildQuarterDecision');
    expect(modelSource).toContain('buildFocusGuide');
    expect(hookSource).toContain('buildGuidanceBriefModel');
    expect(appSource).toContain("type TabId = GuidanceTab | 'brief'");
    expect(appSource).toContain(
      "aria-current={tab.id === activeTab ? 'page' : undefined}",
    );
  });

  it('keeps the sticky playhead outside the KPI grid and below modal layers', () => {
    const appShell = appSource.slice(
      appSource.indexOf('<main className="app-shell"'),
    );
    const dock = appShell.indexOf(
      '<ActionDock onRequestNewGame={() => setNewGameOpen(true)} />',
    );
    const kpis = appShell.indexOf(
      '<section className="top-kpis" aria-label="Company KPIs">',
    );
    const kpiEnd = appShell.indexOf('</section>', kpis);

    expect(dock).toBeGreaterThan(-1);
    expect(kpis).toBeGreaterThan(dock);
    expect(appShell.slice(kpis, kpiEnd)).not.toContain('<ActionDock');
    expect(appSource).toContain(
      '<header className="time-dock" aria-label="Simulation playhead">',
    );
    expect(appSource).toContain(
      'className="playhead-speed" role="group" aria-label="Simulation speed"',
    );
    expect(appSource).toContain(
      'className="playhead-run-actions" role="group" aria-label="Run controls"',
    );
    expect(appSource.match(/aria-pressed=\{speed ===/g)).toHaveLength(4);

    const dockCss = cssSource.slice(
      cssSource.indexOf('.time-dock {'),
      cssSource.indexOf('.time-dock-main {'),
    );
    expect(dockCss).toContain('position: sticky');
    expect(dockCss).not.toContain('position: fixed');
    expect(dockCss).toContain('z-index: 40');
    expect(dockCss).toContain('top: max(0px, env(safe-area-inset-top))');
    expect(cssSource).toContain(
      'scroll-padding-top: calc(72px + env(safe-area-inset-top))',
    );
    expect(cssSource).toContain(
      'scroll-padding-top: calc(200px + env(safe-area-inset-top))',
    );
    expect(cssSource).toContain('min-width: 44px');
    expect(cssSource).toContain(
      'grid-template-columns: repeat(2, minmax(0, 1fr))',
    );
    expect(cssSource).toContain('@media (max-width: 900px)');
  });

  it('keeps repeated operational headlines uniquely keyed in long runs', () => {
    expect(dashboardSource).toContain(
      'key={`${latestReport.quarter}-${index}-${headline}`}',
    );
    expect(checkinSource).toContain(
      'key={`${report.quarter}-${index}-${headline}`}',
    );
    expect(dashboardSource).toContain(
      'key={`${latestReport.quarter}-${index}-${warning}`}',
    );
    expect(checkinSource).toContain(
      'key={`${report.quarter}-${index}-${warning}`}',
    );
    expect(dashboardSource).not.toContain('key={headline}');
    expect(checkinSource).not.toContain('key={headline}');
    expect(dashboardSource).not.toContain('key={warning}');
    expect(checkinSource).not.toContain('key={warning}');
  });
});
