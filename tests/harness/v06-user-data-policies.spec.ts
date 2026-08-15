import { describe, expect, it } from 'vitest';
import {
  LEGACY_V05_RULESET_ID,
  LEGACY_V06_RULESET_ID,
} from '../../src/engine/core/rules';
import { runDay } from '../../src/engine/simulation';
import { createInitialState, currentDay } from '../../src/engine/state';
import type {
  ActorActionOutcome,
  GameState,
  PlayerAction,
} from '../../src/engine/types';
import {
  renderAutoplayReport,
  runAutoplay,
} from '../../src/harness/autoplay';
import { policyById } from '../../src/harness/policies';

const USER_DATA_ACTIONS = new Set<PlayerAction['type']>([
  'publishSubscriptionOffer',
  'setDataPolicy',
  'startSyntheticDataProgram',
  'adjustSyntheticDataProgram',
  'stopSyntheticDataProgram',
  'setCorpusSelection',
]);

function playerData(state: GameState) {
  const actor = state.dataEconomy.actors.find(
    (candidate) => candidate.actorId === 'player',
  );
  if (!actor) throw new Error('expected the player data-economy actor');
  return actor;
}

function simulateOpening(policyId: string, days = 30) {
  const policy = policyById(policyId);
  let state = createInitialState(60_680, {
    experimentalEvents: false,
    rulesetId: LEGACY_V06_RULESET_ID,
  });
  const attempted: PlayerAction[] = [];
  const accepted: PlayerAction[] = [];
  const outcomes: ActorActionOutcome[] = [];
  for (let elapsed = 0; elapsed < days; elapsed += 1) {
    const actions = elapsed === 0 ? policy(state, state.quarter) : [];
    attempted.push(...actions);
    const result = runDay(state, actions);
    const playerOutcomes = result.actorActions.filter(
      (outcome) => outcome.actorId === 'player',
    );
    outcomes.push(...playerOutcomes);
    accepted.push(
      ...playerOutcomes
        .filter((outcome) => outcome.outcome === 'accepted')
        .map((outcome) => outcome.action),
    );
    state = result.state;
  }
  return { state, attempted, accepted, outcomes };
}

describe('v0.6 maintained user and data comparison policies', () => {
  it('configures a privacy-first enterprise offer through canonical actions', () => {
    const source = createInitialState(60_681, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    const snapshot = structuredClone(source);
    const actions = policyById('privacy-enterprise')(source, 1);
    const inheritedNonPriceActions = policyById('enterprise')(source, 1).filter(
      (action) =>
        action.type !== 'setPrice' || action.modelId !== 'nova-1',
    );

    expect(actions).toContainEqual({
      type: 'setDataPolicy',
      retention: 'zero-retention',
    });
    expect(actions).toContainEqual(
      expect.objectContaining({
        type: 'publishSubscriptionOffer',
        modelId: 'nova-1',
        segmentId: 'enterprise',
        kind: 'enterprise-contract',
        dataPolicyId: 'player-zero-retention',
      }),
    );
    expect(actions).not.toContainEqual({
      type: 'setPrice',
      modelId: 'nova-1',
      price: 20,
    });
    expect(actions.slice(-inheritedNonPriceActions.length)).toEqual(
      inheritedNonPriceActions,
    );
    expect(source).toEqual(snapshot);

    const opening = simulateOpening('privacy-enterprise', 1);
    expect(
      opening.outcomes.filter((outcome) => outcome.outcome === 'rejected'),
    ).toEqual([]);
    expect(
      opening.accepted.filter((action) => USER_DATA_ACTIONS.has(action.type)),
    ).toEqual(
      opening.attempted.filter((action) => USER_DATA_ACTIONS.has(action.type)),
    );
    expect(playerData(opening.state).corpus.policy.retention).toBe(
      'zero-retention',
    );
    const data = playerData(opening.state);
    const day = currentDay(opening.state);
    const superseded = new Set(
      data.subscriptionPriceChanges.map(
        (fact) => fact.previousSubscriptionPlanId,
      ),
    );
    const activeNovaPaidApiPlans = data.subscriptionPlans.filter(
      (plan) =>
        plan.modelId === 'nova-1' &&
        plan.kind === 'paid-api' &&
        !superseded.has(plan.id) &&
        plan.startsDay <= day &&
        plan.expiresDay >= day,
    );
    expect(activeNovaPaidApiPlans).toHaveLength(3);
    for (const plan of activeNovaPaidApiPlans) {
      expect(plan).toMatchObject({
        overagePrice: 20,
        dataPolicyId: 'player-zero-retention',
      });
    }
    const q2State = {
      ...opening.state,
      quarter: 2,
      dayOfQuarter: 1,
    };
    expect(policyById('privacy-enterprise')(q2State, 2)).toEqual(
      policyById('enterprise')(q2State, 2),
    );
  });

  it('configures a free consumer flywheel and a real synthetic program', () => {
    const opening = simulateOpening('consumer-flywheel', 1);
    expect(opening.attempted).toContainEqual({
      type: 'setDataPolicy',
      retention: 'standard-retention',
    });
    expect(opening.attempted).toContainEqual(
      expect.objectContaining({
        type: 'publishSubscriptionOffer',
        modelId: 'nova-1',
        segmentId: 'massMarket',
        kind: 'free-tier',
        pricePerMonth: 0,
        overagePrice: 0,
        dataPolicyId: 'player-standard-retention',
      }),
    );
    expect(opening.attempted).toContainEqual(
      expect.objectContaining({
        type: 'startSyntheticDataProgram',
        generatorModelId: 'nova-1',
      }),
    );
    expect(
      opening.accepted.filter((action) => USER_DATA_ACTIONS.has(action.type)),
    ).toEqual(
      opening.attempted.filter((action) => USER_DATA_ACTIONS.has(action.type)),
    );
    expect(playerData(opening.state).corpus.policy.retention).toBe(
      'standard-retention',
    );
    expect(playerData(opening.state).syntheticPrograms).toHaveLength(1);
  });

  it('produces an observable privacy-versus-data tradeoff without forcing a winner', () => {
    const privacy = simulateOpening('privacy-enterprise');
    const flywheel = simulateOpening('consumer-flywheel');
    const privacyData = playerData(privacy.state);
    const flywheelData = playerData(flywheel.state);
    const totalTokens = (state: ReturnType<typeof playerData>) =>
      state.corpus.slices.reduce((total, slice) => total + slice.tokensB, 0);

    expect(totalTokens(flywheelData)).toBeGreaterThan(totalTokens(privacyData));
    expect(privacy.state.company.trust).toBeGreaterThan(
      flywheel.state.company.trust,
    );
    expect(flywheelData.corpus.slices.some((slice) => slice.provenance === 'user')).toBe(
      true,
    );
    expect(
      flywheelData.corpus.slices.some((slice) => slice.provenance === 'synthetic'),
    ).toBe(true);
  });

  it('keeps v0.5 exact by omitting every v0.6-only action', () => {
    const legacy = createInitialState(60_682, {
      rulesetId: LEGACY_V05_RULESET_ID,
    });

    for (const policyId of ['privacy-enterprise', 'consumer-flywheel']) {
      const actions = policyById(policyId)(legacy, 1);
      expect(
        actions.filter((action) => USER_DATA_ACTIONS.has(action.type)),
        policyId,
      ).toEqual([]);
    }
    expect(policyById('privacy-enterprise')(legacy, 1)).toEqual(
      policyById('enterprise')(legacy, 1),
    );
  });

  it('records the settled comparison in each run and in the autoplay report', () => {
    const privacy = runAutoplay({
      seed: 60_683,
      policyId: 'privacy-enterprise',
      days: 30,
    });
    const flywheel = runAutoplay({
      seed: 60_683,
      policyId: 'consumer-flywheel',
      days: 30,
    });

    expect(privacy.userData.retention).toBe('zero-retention');
    expect(flywheel.userData.retention).toBe('standard-retention');
    expect(privacy.userData.active30d).toBeGreaterThan(0);
    expect(flywheel.userData.active30d).toBeGreaterThan(0);
    expect(flywheel.userData.syntheticOutputTokensB).toBeGreaterThan(0);
    // Existing cohorts retain their immutable opt-in contract. The day-one
    // policy creates $20/M zero-retention successors for new users, so the
    // measured leakage falls below the standard-retention flywheel without
    // rewriting historical terms.
    expect(privacy.userData.retainedUserTokensB).toBeLessThan(
      flywheel.userData.retainedUserTokensB,
    );
    expect(flywheel.userData.corpusTokensB).toBeGreaterThan(
      privacy.userData.corpusTokensB,
    );

    const report = renderAutoplayReport([privacy, flywheel], {
      runstamp: 'v0.6-user-data-contract',
    });
    expect(report).toContain('## Users and data');
    expect(report).toContain('median MAU');
    expect(report).toContain('median corpus tokens (B)');
    expect(report).toContain('median retained user tokens (B)');
    expect(report).toContain('| privacy-enterprise | zero-retention |');
    expect(report).toContain('| consumer-flywheel | standard-retention |');
  });
});
