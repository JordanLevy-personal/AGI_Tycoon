import { describe, expect, it } from 'vitest';
import {
  LEGACY_V06_RULESET_ID,
  V07_RULESET_ID,
  type RulesetId,
} from '../../src/engine/core/rules';
import { createInitialState } from '../../src/engine/state';
import type { GameState, PlayerAction } from '../../src/engine/types';
import { policyById } from '../../src/harness/policies';

type PublishedContract = Extract<
  PlayerAction,
  { type: 'publishSubscriptionOffer' }
>;
type RepricedPackage = Extract<
  PlayerAction,
  { type: 'repriceSubscriptionOffer' }
>;

function contractAction(
  policyId: 'open' | 'enterprise',
  rulesetId: RulesetId,
): PublishedContract {
  const opening = createInitialState(70_721, {
    rulesetId,
    experimentalEvents: false,
  });
  const targetName = policyId === 'open' ? 'Libre' : 'Steady';
  const state: GameState = {
    ...opening,
    quarter: 2,
    dayOfQuarter: 1,
    models: opening.models.map((model, index) =>
      index === 0 ? { ...model, name: targetName, status: 'ready' } : model,
    ),
  };
  const snapshot = structuredClone(state);
  const contracts = policyById(policyId)(state, 2).filter(
    (action): action is PublishedContract =>
      action.type === 'publishSubscriptionOffer' &&
      action.kind === 'enterprise-contract',
  );

  expect(state).toEqual(snapshot);
  expect(contracts).toHaveLength(1);
  return contracts[0]!;
}

function effectivePricePerMillion(action: PublishedContract): number {
  return (
    action.pricePerMonth / (action.includedTokens / 1_000_000) +
    action.overagePrice
  );
}

function cheapPackageAction(rulesetId: RulesetId): RepricedPackage {
  const state = createInitialState(70_722, {
    rulesetId,
    experimentalEvents: false,
  });
  const snapshot = structuredClone(state);
  const reprices = policyById('cheap')(state, 1).filter(
    (action): action is RepricedPackage =>
      action.type === 'repriceSubscriptionOffer',
  );

  expect(state).toEqual(snapshot);
  expect(reprices).toHaveLength(1);
  return reprices[0]!;
}

function packageEffectivePricePerMillion(action: RepricedPackage): number {
  return (
    action.pricePerMonth / (action.includedTokens / 1_000_000) +
    action.overagePrice
  );
}

describe('v0.7 identity-specific commercial terms', () => {
  it('keeps the frozen v0.6 Open and Enterprise contracts exact', () => {
    expect(cheapPackageAction(LEGACY_V06_RULESET_ID)).toMatchObject({
      pricePerMonth: 140,
      includedTokens: 75_384_615,
      overagePrice: 0,
      dataPolicyId: 'player-opt-in-retention',
    });
    expect(contractAction('open', LEGACY_V06_RULESET_ID)).toMatchObject({
      pricePerMonth: 300_000,
      includedTokens: 27_272_727_273,
      overagePrice: 0,
      durationDays: 540,
      dataPolicyId: 'player-opt-in-retention',
    });
    expect(contractAction('enterprise', LEGACY_V06_RULESET_ID)).toMatchObject({
      pricePerMonth: 600_000,
      includedTokens: 74_832_962_138,
      overagePrice: 8,
      durationDays: 540,
      dataPolicyId: 'player-zero-retention',
    });
  });

  it('uses larger v0.7 Open support contracts at the same public effective rate', () => {
    const legacy = contractAction('open', LEGACY_V06_RULESET_ID);
    const current = contractAction('open', V07_RULESET_ID);

    expect(current).toMatchObject({
      pricePerMonth: 900_000,
      includedTokens: 81_818_181_819,
      overagePrice: 0,
      durationDays: 540,
      dataPolicyId: 'player-opt-in-retention',
    });
    expect(effectivePricePerMillion(current)).toBeCloseTo(
      effectivePricePerMillion(legacy),
      10,
    );
  });

  it('uses a larger v0.7 utility package at the same public effective rate', () => {
    const legacy = cheapPackageAction(LEGACY_V06_RULESET_ID);
    const current = cheapPackageAction(V07_RULESET_ID);

    expect(current).toMatchObject({
      pricePerMonth: 300,
      includedTokens: 161_538_461,
      overagePrice: 0,
      dataPolicyId: 'player-opt-in-retention',
    });
    expect(packageEffectivePricePerMillion(current)).toBeCloseTo(
      packageEffectivePricePerMillion(legacy),
      8,
    );
  });

  it('uses larger v0.7 reliability contracts at the same public effective rate', () => {
    const legacy = contractAction('enterprise', LEGACY_V06_RULESET_ID);
    const current = contractAction('enterprise', V07_RULESET_ID);

    expect(current).toMatchObject({
      pricePerMonth: 900_000,
      includedTokens: 112_249_443_207,
      overagePrice: 8,
      durationDays: 540,
      dataPolicyId: 'player-zero-retention',
    });
    expect(effectivePricePerMillion(current)).toBeCloseTo(
      effectivePricePerMillion(legacy),
      10,
    );
  });
});
