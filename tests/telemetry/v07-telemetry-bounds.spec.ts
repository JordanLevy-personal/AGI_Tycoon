import { describe, expect, it } from 'vitest';
import {
  V07_RULESET_ID,
  DEFAULT_DIFFICULTY_ID,
} from '../../src/engine/core/rules';
import { V07_RESEARCH_PROGRAM_DEFINITIONS } from '../../src/engine/research/programCatalog';
import {
  applyActions,
  applyRivalActions,
  runDay,
} from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type { PlayerAction } from '../../src/engine/types';
import { createTelemetryEnvelope } from '../../src/telemetry/envelope';
import {
  buildTelemetryDelta,
  type TelemetryCursor,
  type TelemetrySessionInput,
} from '../../src/telemetry/payload';
import {
  createResearchTalentFinanceTelemetry,
  mapActorResearchTalentFinanceDayToTelemetry,
  type ResearchTalentFinanceTelemetry,
} from '../../src/telemetry/researchTalentFinance';
import { encodeTelemetryStorage } from '../../src/telemetry/storageCodec';

const RUN_DAYS = 1_080;
const OFFLINE_DAYS = 90;
const SEED = 70_713;
// Measured Green: 16,507,956 bytes. Keep bounded headroom for small additive
// evidence fields without allowing a new repeated-row family to pass silently.
const FULL_RUN_BYTE_CEILING = 18_000_000;
// Measured Green: 46,026 bytes after the production recovery codec.
const OFFLINE_RECOVERY_BYTE_CEILING = 64 * 1_024;

const STREAMS = [
  'researchProgramDays',
  'researchEffectApplications',
  'talentDomainStates',
  'fundingEvents',
  'capitalSnapshots',
  'incumbentFinanceEvents',
  'incumbentFinanceSnapshots',
] as const satisfies readonly (keyof ResearchTalentFinanceTelemetry)[];

type Stream = (typeof STREAMS)[number];
type StreamCounts = Record<Stream, number>;

const EMPTY_CURSOR: TelemetryCursor = {
  days: 0,
  actions: 0,
  events: 0,
  reports: 0,
  rivalDecisions: 0,
  modelLabEvents: 0,
  modelPerceptionUpdates: 0,
  cohortDailyStates: 0,
  userFlows: 0,
  dataPolicyOutcomes: 0,
  corpusSliceStates: 0,
  syntheticSettlements: 0,
  researchProgramDays: 0,
  researchEffectApplications: 0,
  talentDomainStates: 0,
  fundingEvents: 0,
  capitalSnapshots: 0,
  incumbentFinanceEvents: 0,
  incumbentFinanceSnapshots: 0,
};

function byteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

function appendTelemetry(
  target: ResearchTalentFinanceTelemetry,
  source: ResearchTalentFinanceTelemetry,
): void {
  for (const stream of STREAMS) {
    target[stream].push(...source[stream] as never[]);
  }
}

function counts(
  telemetry: ResearchTalentFinanceTelemetry,
): StreamCounts {
  return Object.fromEntries(
    STREAMS.map((stream) => [stream, telemetry[stream].length]),
  ) as StreamCounts;
}

function firstDays(
  telemetry: ResearchTalentFinanceTelemetry,
  throughDay: number,
): ResearchTalentFinanceTelemetry {
  return Object.fromEntries(
    STREAMS.map((stream) => [
      stream,
      telemetry[stream].filter((row) => row.day <= throughDay),
    ]),
  ) as unknown as ResearchTalentFinanceTelemetry;
}

describe('v0.7 research, talent, and finance telemetry bounds', () => {
  it(
    'bounds one canonical funded program per live actor for 1,080 direct days',
    { timeout: 60_000 },
    () => {
      const definition = V07_RESEARCH_PROGRAM_DEFINITIONS.find(
        ({ id }) => id === 'alignment-control',
      );
      if (!definition) throw new Error('Missing bounded research definition');
      const startProgram = {
        type: 'startResearchProgram',
        definitionId: definition.id,
        cashBudgetPerDay: definition.minimumCashPerDay,
        computeBudgetPerDay: definition.minimumComputePerDay,
        requestedTalentCapacity: definition.talent.minimumCapacity,
      } as const satisfies PlayerAction;

      let state = createInitialState(SEED, {
        rulesetId: V07_RULESET_ID,
        difficultyId: DEFAULT_DIFFICULTY_ID,
        experimentalEvents: false,
      });
      // This is a row-volume fixture. Keep every actor solvent and suppress
      // autonomous program starts so the high-water source stays exact.
      state.company.cash = 1_000_000_000;
      for (const rival of state.rivals) {
        rival.company.cash = 1_000_000_000;
        rival.decision.nextDecisionDay = RUN_DAYS + 1;
      }
      const actorIds = ['player', ...state.rivals.map(({ id }) => id)];

      const playerStart = applyActions(state, [startProgram]);
      expect(playerStart.actorActions).toMatchObject([
        { actorId: 'player', outcome: 'accepted' },
      ]);
      state = playerStart.state;
      for (const rivalId of actorIds.slice(1)) {
        const rivalStart = applyRivalActions(state, rivalId, [startProgram]);
        expect(rivalStart.actorActions).toMatchObject([
          { actorId: rivalId, outcome: 'accepted' },
        ]);
        state = rivalStart.state;
      }

      const telemetry = createResearchTalentFinanceTelemetry();
      let mappedActorDays = 0;
      let lastSettledDay = 0;
      for (let index = 0; index < RUN_DAYS; index += 1) {
        const result = runDay(state, []);
        const rows = result.researchTalentFinance ?? [];
        expect(rows).toHaveLength(actorIds.length);
        for (const row of rows) {
          appendTelemetry(
            telemetry,
            mapActorResearchTalentFinanceDayToTelemetry(row),
          );
          mappedActorDays += 1;
        }
        state = result.state;
        lastSettledDay = result.dayStats.day;
      }

      const measuredCounts = counts(telemetry);
      const serializedBytes = byteLength(JSON.stringify(telemetry));
      expect(lastSettledDay).toBe(RUN_DAYS);
      expect(mappedActorDays).toBe(RUN_DAYS * actorIds.length);
      expect(measuredCounts).toMatchObject({
        researchProgramDays: 5_400,
        researchEffectApplications: 10,
        talentDomainStates: 32_400,
        fundingEvents: 0,
        capitalSnapshots: 4,
      });
      expect(
        telemetry.incumbentFinanceEvents.filter(
          ({ kind }) => kind === 'obligations-settled',
        ),
      ).toHaveLength(RUN_DAYS);
      expect(measuredCounts.incumbentFinanceEvents).toBe(1_560);
      expect(measuredCounts.incumbentFinanceSnapshots).toBe(1);
      expect(
        Object.values(measuredCounts).reduce((sum, count) => sum + count, 0),
      ).toBe(39_375);
      expect(serializedBytes).toBeLessThanOrEqual(FULL_RUN_BYTE_CEILING);

      const offline = firstDays(telemetry, OFFLINE_DAYS);
      const offlineSession: TelemetrySessionInput = {
        runId: 'v07-telemetry-bounds',
        startedAt: '2026-08-13T00:00:00.000Z',
        seed: SEED,
        rulesetId: V07_RULESET_ID,
        difficultyId: DEFAULT_DIFFICULTY_ID,
        eventMode: 'off',
        guidanceFocusHistory: [],
        days: [],
        actions: [],
        events: [],
        reports: [],
        rivalDecisions: [],
        modelLabEvents: [],
        modelPerceptionUpdates: [],
        cohortDailyStates: [],
        userFlows: [],
        dataPolicyOutcomes: [],
        corpusSliceStates: [],
        syntheticSettlements: [],
        ...offline,
      };
      const delta = buildTelemetryDelta(offlineSession, EMPTY_CURSOR);
      const recoveryEnvelope = createTelemetryEnvelope({
        ...delta.payload,
        recoveryBaseCursor: EMPTY_CURSOR,
        recoveryLatestDay: OFFLINE_DAYS,
      });
      const plainRecoveryBytes = byteLength(JSON.stringify(recoveryEnvelope));
      const storedRecoveryBytes = byteLength(
        encodeTelemetryStorage(recoveryEnvelope),
      );

      const offlineCounts = counts(offline);
      expect(offlineCounts).toMatchObject({
        researchProgramDays: 450,
        researchEffectApplications: 0,
        talentDomainStates: 2_700,
        fundingEvents: 0,
        capitalSnapshots: 4,
      });
      expect(
        offline.incumbentFinanceEvents.filter(
          ({ kind }) => kind === 'obligations-settled',
        ),
      ).toHaveLength(OFFLINE_DAYS);
      expect(offlineCounts.incumbentFinanceEvents).toBe(180);
      expect(offlineCounts.incumbentFinanceSnapshots).toBe(1);
      // The plain 90-day tail crosses the store compression threshold, so
      // this codec result is the stable, timing-free offline storage path.
      expect(plainRecoveryBytes).toBeGreaterThanOrEqual(256 * 1_024);
      expect(storedRecoveryBytes).toBeLessThan(plainRecoveryBytes);
      expect(storedRecoveryBytes).toBeLessThanOrEqual(
        OFFLINE_RECOVERY_BYTE_CEILING,
      );
    },
  );
});
