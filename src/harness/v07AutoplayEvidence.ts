import { V07_RULESET_ID } from '../engine/core/rules.js';
import {
  TALENT_DOMAINS,
  type AggregateTalentState,
  type TalentDomain,
} from '../engine/talent/contracts.js';
import type {
  ActorActionOutcome,
  ActorQuarterFinanceStats,
  DayResult,
  GameState,
  PlayerAction,
} from '../engine/types.js';

export interface V07AutoplayActionTypeCounts {
  readonly total: number;
  readonly accepted: number;
  readonly rejected: number;
  readonly byType: Readonly<Record<string, number>>;
  readonly rejectedByType: Readonly<Record<string, number>>;
}

export type V07AutoplayActionRejection = Omit<
  ActorActionOutcome,
  'outcome'
> & {
  readonly day: number;
  readonly outcome: 'rejected';
};

export interface V07AutoplayActionEvidence
  extends V07AutoplayActionTypeCounts {
  /** Every actor action is both the canonical request and its receipt. */
  readonly byActor: Readonly<
    Record<string, Readonly<V07AutoplayActionTypeCounts>>
  >;
  /** Complete rejected receipts in causal order. */
  readonly rejections: readonly Readonly<V07AutoplayActionRejection>[];
}

export interface V07AutoplayResearchEvidence {
  readonly programsStarted: number;
  readonly programsCompleted: number;
  readonly completionEffects: number;
  readonly cashRequested: number;
  readonly cashAllocated: number;
  readonly cashConsumed: number;
  readonly computeRequested: number;
  readonly computeAssigned: number;
  readonly computeConsumed: number;
  readonly talentRequested: number;
  readonly talentAssigned: number;
  readonly salaryCash: number;
  readonly limitingDays: Readonly<Record<string, number>>;
  readonly cashProtectionReasons: Readonly<Record<string, number>>;
}

export interface V07AutoplayTalentDomainEvidence {
  readonly openingHeadcount: number;
  readonly finalHeadcount: number;
  /** Accepted requisition headcount, not a count of action rows. */
  readonly hiresStarted: number;
  /** Final minus opening headcount; the v0.7 talent law has no departures. */
  readonly hiresArrived: number;
}

export interface V07AutoplayTalentEvidence {
  readonly openingHeadcount: number;
  readonly finalHeadcount: number;
  readonly hiresStarted: number;
  readonly hiresArrived: number;
  readonly recruitingCash: number;
  readonly salaryCash: number;
  /** Exact daily capacity totals from the player settlement rows. */
  readonly assignedCapacity: number;
  readonly idleCapacity: number;
  readonly overcommittedCapacity: number;
  readonly byDomain: Readonly<
    Record<TalentDomain, Readonly<V07AutoplayTalentDomainEvidence>>
  >;
}

export interface V07AutoplayStartupFinanceEvidence {
  readonly roundsStarted: number;
  readonly offersAccepted: number;
  readonly tranchesFunded: number;
  readonly tranchesCancelled: number;
  readonly cashProceeds: number;
  readonly finalStage?: string;
  readonly founderOwnership?: number;
}

export interface V07AutoplayIncumbentFinanceEvidence {
  readonly budgetRequests: number;
  readonly budgetApprovals: number;
  readonly commitmentsAccepted: number;
  readonly commitmentsRejected: number;
  readonly obligationsSettled: number;
  readonly operatingCash: number;
  readonly obligationCash: number;
}

export interface V07AutoplayFinanceEvidence {
  /** Player startup evidence only. */
  readonly startup: Readonly<V07AutoplayStartupFinanceEvidence>;
  /** Aggregate evidence for public-incumbent actors (Enterprise in v0.7). */
  readonly incumbent: Readonly<V07AutoplayIncumbentFinanceEvidence>;
  /** The last exact closed book emitted for each actor. */
  readonly lastClosedByActor: Readonly<
    Record<string, Readonly<ActorQuarterFinanceStats>>
  >;
}

export interface V07AutoplayIntegrityEvidence {
  readonly rejectedActions: number;
  readonly traceMismatches: number;
  /** Present only when a trace exceeds the bounded floating-point tolerance. */
  readonly traceMismatchDetails?: readonly Readonly<
    V07AutoplayTraceMismatchDetail
  >[];
  readonly nonFiniteValues: number;
  readonly duplicateLifecycleEvents: number;
}

export interface V07AutoplayTraceMismatchDetail {
  readonly day: number;
  readonly actorId: string;
  /** Stable collector-local identity for the failed trace. */
  readonly traceId: string;
  readonly metric?: string;
  readonly before: number;
  readonly contributionTotal: number;
  readonly after: number;
  readonly residual: number;
  readonly allowed: number;
}

export interface V07AutoplayReleaseEvidence {
  readonly schemaVersion: 1;
  readonly rulesetId: typeof V07_RULESET_ID;
  readonly actions: Readonly<V07AutoplayActionEvidence>;
  /** Player research evidence only. */
  readonly research: Readonly<V07AutoplayResearchEvidence>;
  /** Player talent evidence only. */
  readonly talent: Readonly<V07AutoplayTalentEvidence>;
  readonly finance: Readonly<V07AutoplayFinanceEvidence>;
  readonly integrity: Readonly<V07AutoplayIntegrityEvidence>;
}

/** Small autoplay integration boundary. It accepts settled engine evidence
 * and returns one detached immutable release record. */
export interface V07AutoplayEvidenceCollector {
  recordDay(result: Readonly<DayResult>): void;
  finish(last: Readonly<DayResult>): V07AutoplayReleaseEvidence;
}

interface MutableActionTypeCounts {
  total: number;
  accepted: number;
  rejected: number;
  byType: Map<string, number>;
  rejectedByType: Map<string, number>;
}

interface MutableResearchEvidence {
  programsStarted: number;
  programsCompleted: number;
  completionEffects: number;
  cashRequested: number;
  cashAllocated: number;
  cashConsumed: number;
  computeRequested: number;
  computeAssigned: number;
  computeConsumed: number;
  talentRequested: number;
  talentAssigned: number;
  salaryCash: number;
  limitingDays: Map<string, number>;
  cashProtectionReasons: Map<string, number>;
}

interface MutableTalentDomainEvidence {
  openingHeadcount: number;
  hiresStarted: number;
}

interface NumericTrace {
  readonly metric?: string;
  readonly before: number;
  readonly contributions: readonly { readonly amount: number }[];
  readonly after: number;
}

interface TraceContext {
  readonly day: number;
  readonly actorId: string;
  readonly traceId: string;
}

const ATOMIC_TRACE_RELATIVE_TOLERANCE = Number.EPSILON * 32;
/** Quarter traces aggregate many daily additions by source. The state applies
 * those same additions in chronological order, so the two legal evaluation
 * orders need a slightly wider bound than an atomic engine trace. */
const QUARTER_TRACE_RELATIVE_TOLERANCE = Number.EPSILON * 64;

function emptyActionCounts(): MutableActionTypeCounts {
  return {
    total: 0,
    accepted: 0,
    rejected: 0,
    byType: new Map(),
    rejectedByType: new Map(),
  };
}

function increment(counts: Map<string, number>, key: string): void {
  counts.set(key, (counts.get(key) ?? 0) + 1);
}

function sumHeadcount(talent: Readonly<AggregateTalentState>): number {
  return talent.domains.reduce((sum, row) => sum + row.headcount, 0);
}

function sortedRecord<T>(entries: Iterable<readonly [string, T]>): Record<string, T> {
  return Object.fromEntries(
    [...entries].toSorted(([left], [right]) =>
      left < right ? -1 : left > right ? 1 : 0,
    ),
  );
}

function frozenClone<T>(value: T): T {
  const clone = structuredClone(value);
  deepFreeze(clone);
  return clone;
}

function deepFreeze(value: unknown): void {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value)) {
    return;
  }
  for (const child of Object.values(value as Record<string, unknown>)) {
    deepFreeze(child);
  }
  Object.freeze(value);
}

function countNonFiniteValues(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? 0 : 1;
  if (typeof value !== 'object' || value === null) return 0;
  return Object.values(value as Record<string, unknown>).reduce<number>(
    (total, child) => total + countNonFiniteValues(child),
    0,
  );
}

class DayResultV07AutoplayEvidenceCollector
  implements V07AutoplayEvidenceCollector
{
  readonly #openingTalent: AggregateTalentState;
  readonly #actions = emptyActionCounts();
  readonly #actionsByActor = new Map<string, MutableActionTypeCounts>();
  readonly #rejections: V07AutoplayActionRejection[] = [];
  readonly #research: MutableResearchEvidence = {
    programsStarted: 0,
    programsCompleted: 0,
    completionEffects: 0,
    cashRequested: 0,
    cashAllocated: 0,
    cashConsumed: 0,
    computeRequested: 0,
    computeAssigned: 0,
    computeConsumed: 0,
    talentRequested: 0,
    talentAssigned: 0,
    salaryCash: 0,
    limitingDays: new Map(),
    cashProtectionReasons: new Map(),
  };
  readonly #talentByDomain = new Map<
    TalentDomain,
    MutableTalentDomainEvidence
  >();
  #hiresStarted = 0;
  #recruitingCash = 0;
  #assignedCapacity = 0;
  #idleCapacity = 0;
  #overcommittedCapacity = 0;
  #roundsStarted = 0;
  #offersAccepted = 0;
  #tranchesFunded = 0;
  #tranchesCancelled = 0;
  #cashProceeds = 0;
  #budgetRequests = 0;
  #budgetApprovals = 0;
  #commitmentsAccepted = 0;
  #commitmentsRejected = 0;
  #obligationsSettled = 0;
  #operatingCash = 0;
  #obligationCash = 0;
  readonly #lastClosedByActor = new Map<string, ActorQuarterFinanceStats>();
  readonly #lifecycleKeys = new Set<string>();
  readonly #traceMismatchDetails: V07AutoplayTraceMismatchDetail[] = [];
  #traceMismatches = 0;
  #nonFiniteValues = 0;
  #duplicateLifecycleEvents = 0;
  #lastRecordedDay = 0;
  #finished = false;

  constructor(opening: Readonly<GameState>) {
    if (opening.rulesetId !== V07_RULESET_ID) {
      throw new Error(
        `v0.7 autoplay evidence requires ruleset ${V07_RULESET_ID}.`,
      );
    }
    if (!opening.company.talent) {
      throw new Error('v0.7 autoplay evidence requires aggregate player talent.');
    }
    this.#openingTalent = structuredClone(opening.company.talent);
    this.#nonFiniteValues += countNonFiniteValues(this.#openingTalent);
    for (const domain of TALENT_DOMAINS) {
      const row = this.#openingTalent.domains.find(
        (candidate) => candidate.domain === domain,
      );
      if (!row) {
        throw new Error(`v0.7 autoplay evidence is missing ${domain} talent.`);
      }
      this.#talentByDomain.set(domain, {
        openingHeadcount: row.headcount,
        hiresStarted: 0,
      });
    }
  }

  recordDay(result: Readonly<DayResult>): void {
    if (this.#finished) {
      throw new Error('Cannot record a day after autoplay evidence is finished.');
    }
    if (result.state.rulesetId !== V07_RULESET_ID) {
      throw new Error('v0.7 autoplay evidence received a different ruleset.');
    }
    if (result.dayStats.day <= this.#lastRecordedDay) {
      throw new Error('Autoplay evidence days must strictly increase.');
    }
    const expectedDay = this.#lastRecordedDay + 1;
    if (result.dayStats.day !== expectedDay) {
      throw new Error(
        `Autoplay evidence expected day ${expectedDay}; received day ${result.dayStats.day}.`,
      );
    }
    this.#lastRecordedDay = result.dayStats.day;
    this.#nonFiniteValues += countNonFiniteValues(result.actorActions);
    this.#nonFiniteValues += countNonFiniteValues(
      result.researchTalentFinance ?? [],
    );
    this.#nonFiniteValues += countNonFiniteValues(result.quarterReport ?? {});
    this.#recordActions(result);
    this.#recordResearchAndFinance(result);
    this.#recordQuarter(result);
  }

  finish(last: Readonly<DayResult>): V07AutoplayReleaseEvidence {
    if (this.#finished) {
      throw new Error('Autoplay evidence can be finished only once.');
    }
    this.#finished = true;
    if (last.state.rulesetId !== V07_RULESET_ID) {
      throw new Error('v0.7 autoplay evidence ended under a different ruleset.');
    }
    if (last.dayStats.day !== this.#lastRecordedDay) {
      throw new Error(
        `Autoplay evidence final day ${last.dayStats.day} is not the last recorded day ${this.#lastRecordedDay}.`,
      );
    }
    const finalTalent = last.state.company.talent;
    if (!finalTalent) {
      throw new Error('v0.7 autoplay evidence ended without player talent.');
    }
    this.#nonFiniteValues += countNonFiniteValues(finalTalent);
    this.#nonFiniteValues += countNonFiniteValues(
      last.state.company.capital ?? {},
    );

    const byActor = sortedRecord(
      [...this.#actionsByActor].map(([actorId, counts]) => [
        actorId,
        this.#finishActionCounts(counts),
      ] as const),
    );
    const byDomain = Object.fromEntries(
      TALENT_DOMAINS.map((domain) => {
        const opening = this.#talentByDomain.get(domain)!;
        const final = finalTalent.domains.find((row) => row.domain === domain);
        if (!final) {
          throw new Error(
            `v0.7 autoplay evidence ended without ${domain} talent.`,
          );
        }
        return [
          domain,
          {
            openingHeadcount: opening.openingHeadcount,
            finalHeadcount: final.headcount,
            hiresStarted: opening.hiresStarted,
            hiresArrived: Math.max(0, final.headcount - opening.openingHeadcount),
          },
        ];
      }),
    ) as Record<TalentDomain, V07AutoplayTalentDomainEvidence>;
    const finalHeadcount = sumHeadcount(finalTalent);
    const openingHeadcount = sumHeadcount(this.#openingTalent);
    const capital = last.state.company.capital;
    const startup: V07AutoplayStartupFinanceEvidence = {
      roundsStarted: this.#roundsStarted,
      offersAccepted: this.#offersAccepted,
      tranchesFunded: this.#tranchesFunded,
      tranchesCancelled: this.#tranchesCancelled,
      cashProceeds: this.#cashProceeds,
      ...(capital
        ? {
            finalStage: capital.stage,
            founderOwnership: last.state.company.ownershipFraction,
          }
        : {}),
    };
    const result: V07AutoplayReleaseEvidence = {
      schemaVersion: 1,
      rulesetId: V07_RULESET_ID,
      actions: {
        ...this.#finishActionCounts(this.#actions),
        byActor,
        rejections: this.#rejections.map((row) => structuredClone(row)),
      },
      research: {
        programsStarted: this.#research.programsStarted,
        programsCompleted: this.#research.programsCompleted,
        completionEffects: this.#research.completionEffects,
        cashRequested: this.#research.cashRequested,
        cashAllocated: this.#research.cashAllocated,
        cashConsumed: this.#research.cashConsumed,
        computeRequested: this.#research.computeRequested,
        computeAssigned: this.#research.computeAssigned,
        computeConsumed: this.#research.computeConsumed,
        talentRequested: this.#research.talentRequested,
        talentAssigned: this.#research.talentAssigned,
        salaryCash: this.#research.salaryCash,
        limitingDays: sortedRecord(this.#research.limitingDays),
        cashProtectionReasons: sortedRecord(
          this.#research.cashProtectionReasons,
        ),
      },
      talent: {
        openingHeadcount,
        finalHeadcount,
        hiresStarted: this.#hiresStarted,
        hiresArrived: Math.max(0, finalHeadcount - openingHeadcount),
        recruitingCash: this.#recruitingCash,
        salaryCash: this.#research.salaryCash,
        assignedCapacity: this.#assignedCapacity,
        idleCapacity: this.#idleCapacity,
        overcommittedCapacity: this.#overcommittedCapacity,
        byDomain,
      },
      finance: {
        startup,
        incumbent: {
          budgetRequests: this.#budgetRequests,
          budgetApprovals: this.#budgetApprovals,
          commitmentsAccepted: this.#commitmentsAccepted,
          commitmentsRejected: this.#commitmentsRejected,
          obligationsSettled: this.#obligationsSettled,
          operatingCash: this.#operatingCash,
          obligationCash: this.#obligationCash,
        },
        lastClosedByActor: sortedRecord(this.#lastClosedByActor),
      },
      integrity: {
        rejectedActions: this.#actions.rejected,
        traceMismatches: this.#traceMismatches,
        ...(this.#traceMismatchDetails.length > 0
          ? {
              traceMismatchDetails: this.#traceMismatchDetails.map((detail) =>
                structuredClone(detail),
              ),
            }
          : {}),
        nonFiniteValues: this.#nonFiniteValues,
        duplicateLifecycleEvents: this.#duplicateLifecycleEvents,
      },
    };
    return frozenClone(result);
  }

  #finishActionCounts(
    counts: Readonly<MutableActionTypeCounts>,
  ): V07AutoplayActionTypeCounts {
    return {
      total: counts.total,
      accepted: counts.accepted,
      rejected: counts.rejected,
      byType: sortedRecord(counts.byType),
      rejectedByType: sortedRecord(counts.rejectedByType),
    };
  }

  #recordActions(result: Readonly<DayResult>): void {
    for (const receipt of result.actorActions) {
      const actor = this.#actionsByActor.get(receipt.actorId) ??
        emptyActionCounts();
      this.#recordActionCount(this.#actions, receipt);
      this.#recordActionCount(actor, receipt);
      this.#actionsByActor.set(receipt.actorId, actor);
      if (receipt.outcome === 'rejected') {
        this.#rejections.push({
          day: result.dayStats.day,
          actorId: receipt.actorId,
          origin: receipt.origin,
          action: structuredClone(receipt.action),
          outcome: 'rejected',
          warnings: [...receipt.warnings],
          ...(receipt.reason !== undefined ? { reason: receipt.reason } : {}),
        });
      } else {
        this.#recordAcceptedPlayerAction(receipt);
      }
    }
  }

  #recordActionCount(
    counts: MutableActionTypeCounts,
    receipt: Readonly<ActorActionOutcome>,
  ): void {
    counts.total += 1;
    counts[receipt.outcome] += 1;
    increment(counts.byType, receipt.action.type);
    if (receipt.outcome === 'rejected') {
      increment(counts.rejectedByType, receipt.action.type);
    }
  }

  #recordAcceptedPlayerAction(receipt: Readonly<ActorActionOutcome>): void {
    if (receipt.actorId !== 'player') return;
    const action: Readonly<PlayerAction> = receipt.action;
    if (action.type === 'startResearchProgram') {
      this.#research.programsStarted += 1;
    } else if (action.type === 'hireAggregateTalent') {
      this.#hiresStarted += action.headcount;
      this.#talentByDomain.get(action.domain)!.hiresStarted += action.headcount;
    } else if (action.type === 'startFundingRound') {
      this.#roundsStarted += 1;
    }
  }

  #recordResearchAndFinance(result: Readonly<DayResult>): void {
    for (const row of result.researchTalentFinance ?? []) {
      if (row.research) {
        this.#recordTrace(row.research.researchDay.cashTrace, {
          day: result.dayStats.day,
          actorId: row.actorId,
          traceId: 'research:cash',
        });
        for (const settlement of row.research.researchDay.settlements) {
          this.#recordTrace(settlement.progressTrace, {
            day: result.dayStats.day,
            actorId: row.actorId,
            traceId: `research:progress:${settlement.programId}`,
          });
        }
      }
      if (row.funding) {
        for (const event of row.funding.events) {
          if (event.cashTrace) {
            this.#recordTrace(event.cashTrace, {
              day: result.dayStats.day,
              actorId: row.actorId,
              traceId:
                `funding:cash:${event.kind}:${event.roundId}:` +
                `${event.offerId ?? ''}:${event.trancheId ?? ''}`,
            });
          }
          const isNew = this.#recordLifecycle(
            `${row.actorId}\0funding\0${event.kind}\0` +
              `${event.roundId}\0${event.offerId ?? ''}\0${event.trancheId ?? ''}`,
          );
          if (isNew && row.actorId === 'player') {
            if (event.kind === 'offer-accepted') this.#offersAccepted += 1;
            if (event.kind === 'tranche-funded') this.#tranchesFunded += 1;
            if (event.kind === 'tranche-cancelled') {
              this.#tranchesCancelled += 1;
            }
            this.#cashProceeds += event.cashProceeds;
          }
        }
      }
      if (row.incumbentFinance) {
        for (const event of row.incumbentFinance.events) {
          const isNew = this.#recordLifecycle(
            `${row.actorId}\0${event.day}\0incumbent\0${event.kind}\0` +
              `${'requestId' in event ? event.requestId : ''}\0` +
              `${'programId' in event ? event.programId : ''}`,
          );
          if (!isNew) continue;
          if ('operatingCashTrace' in event && event.operatingCashTrace) {
            this.#recordTrace(event.operatingCashTrace, {
              day: result.dayStats.day,
              actorId: row.actorId,
              traceId: `incumbent:${event.kind}:operating-cash`,
            });
          }
          if ('capitalBudgetTrace' in event && event.capitalBudgetTrace) {
            this.#recordTrace(event.capitalBudgetTrace, {
              day: result.dayStats.day,
              actorId: row.actorId,
              traceId: `incumbent:${event.kind}:capital-budget`,
            });
          }
          if ('committedCapitalTrace' in event && event.committedCapitalTrace) {
            this.#recordTrace(event.committedCapitalTrace, {
              day: result.dayStats.day,
              actorId: row.actorId,
              traceId: `incumbent:${event.kind}:committed-capital`,
            });
          }
          switch (event.kind) {
            case 'budget-requested':
              this.#budgetRequests += 1;
              break;
            case 'budget-approved':
              this.#budgetApprovals += 1;
              break;
            case 'program-commitment-accepted':
              this.#commitmentsAccepted += 1;
              break;
            case 'program-commitment-rejected':
              this.#commitmentsRejected += 1;
              break;
            case 'obligations-settled':
              this.#obligationsSettled += 1;
              for (const contribution of event.operatingCashTrace.contributions) {
                if (contribution.amount >= 0) {
                  this.#operatingCash += contribution.amount;
                } else {
                  this.#obligationCash += -contribution.amount;
                }
              }
              break;
          }
        }
      }
      if (row.actorId === 'player' && row.research) {
        this.#recordPlayerResearch(row.research);
      }
    }
  }

  #recordPlayerResearch(
    research: NonNullable<
      NonNullable<DayResult['researchTalentFinance']>[number]['research']
    >,
  ): void {
    const limitingToday = new Set<string>();
    for (const settlement of research.researchDay.settlements) {
      this.#research.cashRequested += settlement.cash.requested;
      this.#research.cashAllocated += settlement.cash.available;
      this.#research.cashConsumed += settlement.cash.consumed;
      this.#research.computeRequested += settlement.compute.requested;
      this.#research.computeAssigned += settlement.compute.available;
      this.#research.computeConsumed += settlement.compute.consumed;
      this.#research.talentRequested += settlement.talent.requested;
      this.#research.talentAssigned += settlement.talent.available;
      if (settlement.completedThisDay) {
        this.#research.programsCompleted += 1;
      }
      for (const limiter of settlement.limiting) limitingToday.add(limiter);
      if (settlement.cash.allocationReason) {
        increment(
          this.#research.cashProtectionReasons,
          settlement.cash.allocationReason,
        );
      }
    }
    for (const limiter of limitingToday) {
      increment(this.#research.limitingDays, limiter);
    }
    this.#research.completionEffects +=
      research.researchDay.emittedEffectFacts.length;
    this.#research.salaryCash += Math.max(
      0,
      -research.salaryCashContribution,
    );
    for (const domain of research.talentAllocation.domains) {
      this.#assignedCapacity += domain.assignedCapacity;
      this.#idleCapacity += domain.idleCapacity;
      this.#overcommittedCapacity += domain.overcommittedCapacity;
    }
  }

  #recordQuarter(result: Readonly<DayResult>): void {
    const report = result.quarterReport;
    if (!report) return;
    for (const trace of report.traces) {
      this.#recordTrace(
        trace,
        {
          day: result.dayStats.day,
          actorId: 'player',
          traceId: `quarter:${trace.metric}`,
        },
        QUARTER_TRACE_RELATIVE_TOLERANCE,
      );
    }
    for (const contribution of
      report.traces.find((trace) => trace.metric === 'cash')?.contributions ??
      []) {
      if (contribution.source === 'talent:recruiting') {
        this.#recruitingCash += Math.max(0, -contribution.amount);
      }
    }
    for (const row of report.actorFinance) {
      this.#lastClosedByActor.set(row.actorId, structuredClone(row));
    }
  }

  #recordTrace(
    trace: Readonly<NumericTrace>,
    context: Readonly<TraceContext>,
    relativeTolerance = ATOMIC_TRACE_RELATIVE_TOLERANCE,
  ): void {
    let contributionMagnitude = 0;
    const contributionTotal = trace.contributions.reduce(
      (value, contribution) => {
        contributionMagnitude += Math.abs(contribution.amount);
        return value + contribution.amount;
      },
      0,
    );
    const expected = trace.before + contributionTotal;
    const residual = Math.abs(expected - trace.after);
    const scale = Math.max(
      1,
      Math.abs(trace.before),
      Math.abs(contributionTotal),
      contributionMagnitude,
      Math.abs(expected),
      Math.abs(trace.after),
    );
    const allowed = Math.max(1e-9, relativeTolerance * scale);
    if (residual > allowed) {
      this.#traceMismatches += 1;
      this.#traceMismatchDetails.push({
        ...context,
        ...(trace.metric !== undefined ? { metric: trace.metric } : {}),
        before: trace.before,
        contributionTotal,
        after: trace.after,
        residual,
        allowed,
      });
    }
  }

  #recordLifecycle(key: string): boolean {
    if (this.#lifecycleKeys.has(key)) {
      this.#duplicateLifecycleEvents += 1;
      return false;
    }
    this.#lifecycleKeys.add(key);
    return true;
  }
}

export function createV07AutoplayEvidenceCollector(
  opening: Readonly<GameState>,
): V07AutoplayEvidenceCollector {
  return new DayResultV07AutoplayEvidenceCollector(opening);
}
