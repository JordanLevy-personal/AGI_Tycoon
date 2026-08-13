import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function source(relativePath: string): string {
  const url = new URL(relativePath, import.meta.url);
  return existsSync(url) ? readFileSync(url, 'utf8') : '';
}

const appSource = source('../../src/App.tsx');
const usersDataViewSource = source('../../src/ui/usersDataView.ts');
const usersDataTabSource = source('../../src/ui/tabs/UsersDataTab.tsx');
const cohortLedgerSource = source(
  '../../src/ui/components/UserCohortLedger.tsx',
);
const offerFormSource = source(
  '../../src/ui/components/SubscriptionOfferForm.tsx',
);
const policyControlSource = source(
  '../../src/ui/components/DataPolicyControl.tsx',
);
const corpusInventorySource = source(
  '../../src/ui/components/CorpusInventory.tsx',
);
const syntheticFormSource = source(
  '../../src/ui/components/SyntheticProgramForm.tsx',
);
const marketTabSource = source('../../src/ui/tabs/MarketTab.tsx');
const storeSource = source('../../src/ui/store.ts');
const cssSource = source('../../src/index.css');

function declarations(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return cssSource.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`))?.[1] ?? '';
}

function expectContained(rule: string): void {
  expect(rule).toMatch(/min-width\s*:\s*0/);
  expect(rule).toMatch(/max-width\s*:\s*100%/);
}

describe('v0.6 Users & Data component contract', () => {
  it('registers one clear Users & Data destination after Models', () => {
    expect(appSource).toContain(
      "import { UsersDataTab } from './ui/tabs/UsersDataTab';",
    );
    expect(appSource).toContain("'users-data'");
    const models = appSource.indexOf(
      "{ id: 'models', label: 'Models & API', Component: ModelsTab }",
    );
    const users = appSource.indexOf(
      "{ id: 'users-data', label: 'Users & Data', Component: UsersDataTab }",
    );
    const research = appSource.indexOf(
      "{ id: 'research', label: 'Research', Component: ResearchTab }",
    );
    expect(models).toBeGreaterThan(-1);
    expect(users).toBeGreaterThan(models);
    expect(research).toBeGreaterThan(users);
  });

  it('keeps the tab as a composition shell for focused views and controls', () => {
    expect(usersDataTabSource).toContain('buildUsersDataView');
    expect(usersDataTabSource).toContain('UserCohortLedger');
    expect(usersDataTabSource).toContain('SubscriptionOfferForm');
    expect(usersDataTabSource).toContain('DataPolicyControl');
    expect(usersDataTabSource).toContain('CorpusInventory');
    expect(usersDataTabSource).toContain('SyntheticProgramForm');
    expect(usersDataTabSource).toContain('useGame');
    expect(usersDataTabSource).toContain('lastUserEconomy');
    expect(usersDataTabSource).toMatch(
      /aria-label=["']Users and data["']/i,
    );
  });

  it('keeps the latest exact user settlement in the saveable UI presentation', () => {
    expect(storeSource).toContain('lastUserEconomy?: UserEconomyDay');
    expect(storeSource).toContain('lastUserEconomy: result.userEconomy');
    expect(storeSource).toContain("| 'lastUserEconomy'");
    expect(storeSource).not.toContain('tokensToUsers');
  });

  it('renders the full cohort ledger and stored reason terms with native table semantics', () => {
    expect(cohortLedgerSource).toMatch(/<table[\s>]/);
    expect(cohortLedgerSource).toMatch(
      /<caption[^>]*>[^<]*USER COHORT LEDGER/i,
    );
    for (const field of [
      'users',
      'activeToday',
      'wau',
      'mau',
      'acquired',
      'switchedIn',
      'switchedOut',
      'churned',
      'loyalty',
      'satisfaction',
      'awareness',
      'switchingFriction',
      'reasonTerms',
    ]) {
      expect(cohortLedgerSource).toContain(field);
    }
    expect(cohortLedgerSource).toMatch(/<details[\s>]/);
    expect(cohortLedgerSource).toMatch(/<summary[\s>]/);
    expect(cohortLedgerSource).toContain('reason.message');
    expect(cohortLedgerSource).toContain('reason.effects');
    expect(cohortLedgerSource).toContain('users-data-scroll');
    expect(cohortLedgerSource).not.toContain('createRetentionModel');
    expect(cohortLedgerSource).not.toContain('createLoyaltyModel');
  });

  it('labels offer fields and sends publish or reprice actions through the store', () => {
    expect(offerFormSource).toMatch(/<fieldset[\s>]/);
    expect(offerFormSource).toMatch(
      /<legend[^>]*>[^<]*SUBSCRIPTION OFFER/i,
    );
    for (const control of [
      'model',
      'segment',
      'kind',
      'monthly',
      'included',
      'overage',
      'duration',
      'data-policy',
    ]) {
      expect(offerFormSource).toMatch(
        new RegExp(`<label[^>]+htmlFor=["'][^"']*${control}`, 'i'),
      );
    }
    expect(offerFormSource).toContain(
      'createPublishSubscriptionOfferAction',
    );
    expect(offerFormSource).toContain(
      'createRepriceSubscriptionOfferAction',
    );
    expect(offerFormSource).toMatch(
      /aria-live=["']polite["']|role=["']alert["']/,
    );
    expect(offerFormSource).toContain('act(action)');
  });

  it('makes the consent tradeoff explicit and emits one typed policy action', () => {
    expect(policyControlSource).toMatch(/<fieldset[\s>]/);
    expect(policyControlSource).toMatch(
      /<legend[^>]*>[^<]*DATA POLICY/i,
    );
    expect(policyControlSource).toMatch(/type=["']radio["']/);
    expect(policyControlSource).toContain('zero-retention');
    expect(policyControlSource).toContain('opt-in-retention');
    expect(policyControlSource).toContain('standard-retention');
    expect(policyControlSource).toContain('option.description');
    expect(policyControlSource).toContain('createSetDataPolicyAction');
    expect(policyControlSource).toContain('act(action)');
  });

  it('shows corpus provenance, consent, collapse risk, and stored quality reasons', () => {
    expect(corpusInventorySource).toMatch(/<table[\s>]/);
    expect(corpusInventorySource).toMatch(
      /<caption[^>]*>[^<]*CORPUS INVENTORY/i,
    );
    for (const field of [
      'provenance',
      'domain',
      'tokensB',
      'quality',
      'freshness',
      'consentQuality',
      'usableTokensB',
      'usableQuality',
      'collapseRisk',
      'reasons',
    ]) {
      expect(corpusInventorySource).toContain(field);
    }
    expect(corpusInventorySource).toContain('createSetCorpusSelectionAction');
    expect(corpusInventorySource).toContain('users-data-scroll');
    expect(corpusInventorySource).not.toContain('createCorpusQualityModel');
  });

  it('labels synthetic inputs and supports start, adjust, and stop commands', () => {
    expect(syntheticFormSource).toMatch(/<fieldset[\s>]/);
    expect(syntheticFormSource).toMatch(
      /<legend[^>]*>[^<]*SYNTHETIC DATA/i,
    );
    for (const control of ['generator', 'compute', 'cash', 'curation']) {
      expect(syntheticFormSource).toMatch(
        new RegExp(`<label[^>]+htmlFor=["'][^"']*${control}`, 'i'),
      );
    }
    expect(syntheticFormSource).toContain(
      'createStartSyntheticDataProgramAction',
    );
    expect(syntheticFormSource).toContain(
      'createAdjustSyntheticDataProgramAction',
    );
    expect(syntheticFormSource).toContain(
      'createStopSyntheticDataProgramAction',
    );
    expect(syntheticFormSource).toMatch(
      /aria-live=["']polite["']|role=["']alert["']/,
    );
    expect(syntheticFormSource).not.toContain('createSyntheticDataModel');
  });

  it('adds compact user, WAU, and MAU totals to Market without a second user law', () => {
    expect(marketTabSource).toContain('buildMarketUserTotalsView');
    expect(marketTabSource).toMatch(
      /aria-label=["']Market user totals["']/i,
    );
    expect(marketTabSource).toContain('row.users');
    expect(marketTabSource).toContain('row.wau');
    expect(marketTabSource).toContain('row.mau');
    expect(marketTabSource).not.toContain('CohortDemandModel');
    expect(marketTabSource).not.toContain('createRetentionModel');
    expect(usersDataViewSource).toContain(
      'export function buildMarketUserTotalsView',
    );
  });

  it('contains wide ledgers and collapses the control layout on small screens', () => {
    const grid = declarations('.users-data-grid');
    expect(grid).toMatch(/minmax\(0,\s*1fr\)/);

    const scroller = declarations('.users-data-scroll');
    expectContained(scroller);
    expect(scroller).toMatch(/overflow-x\s*:\s*auto/);

    const controls = declarations(
      '.users-data-controls :is(input, select)',
    );
    expectContained(controls);
    expect(controls).toMatch(/width\s*:\s*100%/);

    expect(cssSource).toMatch(
      /@media\s*\(max-width:\s*(?:700|768|900)px\)[\s\S]*?\.users-data-grid\s*\{[^}]*grid-template-columns\s*:\s*1fr/s,
    );
  });
});
