import { useState, type FormEvent } from 'react';
import {
  DAYS_PER_QUARTER,
  RESEARCH_DOLLARS_PER_POINT,
} from '../../engine/constants';
import { resolveRuleset } from '../../engine/core/rules';
import { DATA_SOURCES } from '../../engine/data/dataSources';
import { TECH_TREE, isTechNodeEnabled } from '../../engine/data/techTree';
import { V07_RESEARCH_PROGRAM_DEFINITIONS } from '../../engine/research/programCatalog';
import type {
  ResearchEffect,
  ResearchProgramDefinition,
} from '../../engine/research/contracts';
import {
  TALENT_DOMAINS,
  type TalentDomain,
  type TalentHiringRules,
} from '../../engine/talent/contracts';
import { DISTILL_DISABLED_NOTE } from '../distillPanel';
import type {
  EconomyMultipliers,
  GameState,
  PlayerAction,
  Segment,
  TechEffect,
  TechNode,
} from '../../engine/types';
import { money, num } from '../format';
import {
  buildResearchPortfolioView,
  type AggregateTalentView,
  type ResearchOpportunityView,
  type ResearchProgramView,
  type ResearchViewLimits,
  type TalentDomainView,
} from '../researchPortfolioView';
import {
  buildResearchStaffedBudget,
  researchBudgetAdvice,
  type ResearchStaffedBudget,
} from '../researchStaffedBudget';
import { researchWaitingOnTraining } from '../researchTrainingConflict';
import { ResearchBudgetAdviceNote } from '../components/ResearchBudgetAdviceNote';
import { useGame } from '../store';

const COLORS = {
  green: '#3ddc84',
  amber: '#ffb454',
  cyan: '#5ccfe6',
  grid: '#1d2635',
  dim: '#6b7a90',
};

const SEGMENT_COLORS: Record<Segment, string> = {
  developers: '#5ccfe6',
  enterprise: '#ffb454',
  massMarket: '#d975d0',
};

const SEGMENT_KEYS = Object.keys(SEGMENT_COLORS) as Segment[];

const DEFAULT_HIRE_HEADCOUNTS = Object.freeze(
  Object.fromEntries(TALENT_DOMAINS.map((domain) => [domain, 1])),
) as Readonly<Record<TalentDomain, number>>;

const EXACT_USD_FORMATTER = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  currencyDisplay: 'narrowSymbol',
  minimumFractionDigits: 0,
  maximumFractionDigits: 20,
});

export function ResearchTab() {
  const state = useGame((store) => store.state);
  const act = useGame((store) => store.act);
  const lastResearchTalentFinance = useGame(
    (store) => store.lastResearchTalentFinance,
  );
  return (
    <ResearchTabContent
      state={state}
      act={act}
      lastResearchTalentFinance={lastResearchTalentFinance}
    />
  );
}

interface ResearchTabContentProps {
  readonly state: ReturnType<typeof useGame.getState>['state'];
  readonly act: ResearchAct;
  readonly lastResearchTalentFinance?: ReturnType<
    typeof useGame.getState
  >['lastResearchTalentFinance'];
}

export function ResearchTabContent({
  state,
  act,
  lastResearchTalentFinance,
}: ResearchTabContentProps) {
  const rules = resolveRuleset(state.rulesetId, state.difficultyId);
  return rules.research.mode === 'funded-programs' ? (
    <FundedResearchTab
      state={state}
      act={act}
      lastResearchTalentFinance={lastResearchTalentFinance}
      limits={rules.research.fundedPrograms.limits}
      hiringRules={rules.talent.hiring}
    />
  ) : (
    <LegacyResearchTab />
  );
}

function LegacyResearchTab() {
  const { state, act } = useGame();
  const [budget, setBudget] = useState(String(state.research.budgetPerQuarter));
  const parsedBudget = Number(budget);
  const pointsPerQuarter = Math.max(0, state.research.budgetPerQuarter) / RESEARCH_DOLLARS_PER_POINT;
  const previewPoints = Number.isFinite(parsedBudget) ? Math.max(0, parsedBudget) / RESEARCH_DOLLARS_PER_POINT : 0;
  const idleWithBudget =
    state.research.budgetPerQuarter > 0 && !state.research.focusNodeId && state.research.queue.length === 0;

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <section className="panel" data-guidance-section="research-budget" tabIndex={-1}>
        <div className="panel-title">R&amp;D BUDGET</div>
        {idleWithBudget ? (
          <div className="warn" style={{ marginBottom: 8 }}>
            R&amp;D BUDGET PARKED — {money(state.research.budgetPerQuarter)}/qtr allocated, nothing focused. Money is NOT being spent.
          </div>
        ) : null}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'end' }}>
          <label>
            <div className="dim">$/quarter</div>
            <input value={budget} onChange={(event) => setBudget(event.target.value)} type="number" min="0" />
          </label>
          <button
            className="btn-primary"
            disabled={!Number.isFinite(parsedBudget) || parsedBudget < 0}
            onClick={() => act({ type: 'setResearchBudget', dollarsPerQuarter: Math.max(0, parsedBudget) })}
          >
            Set budget
          </button>
          <span className="num">≈ {num(previewPoints)} points/quarter</span>
          <span className="num dim">cash cost {Number.isFinite(parsedBudget) ? money(Math.max(0, parsedBudget)) : '--'}/qtr</span>
        </div>
      </section>

      <ResearchQueuePanel />

      <section className="panel" data-guidance-section="tech-tree" tabIndex={-1}>
        <div className="panel-title">TECH TREE</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
          {TECH_TREE.map((node) => (
            <TechCard key={node.id} node={node} pointsPerQuarter={pointsPerQuarter} />
          ))}
        </div>
      </section>

      <DataSourcesPanel stateOverride={state} actOverride={act} />
    </div>
  );
}

type ResearchAct = (action: PlayerAction) => string[];

const V07_RESEARCH_DEFINITIONS_BY_ID: ReadonlyMap<
  string,
  ResearchProgramDefinition
> = new Map(
  V07_RESEARCH_PROGRAM_DEFINITIONS.map((definition) => [
    definition.id,
    definition,
  ]),
);

function currentDay(state: ReturnType<typeof useGame.getState>['state']): number {
  return (state.quarter - 1) * DAYS_PER_QUARTER + state.dayOfQuarter;
}

function formNumber(form: HTMLFormElement, name: string): number {
  const field = form.elements.namedItem(name);
  if (!field || !('value' in field)) return 0;
  const value = Number(field.value);
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

function FundedResearchTab({
  state,
  act,
  lastResearchTalentFinance,
  limits,
  hiringRules,
}: ResearchTabContentProps & {
  readonly limits: ResearchViewLimits;
  readonly hiringRules: TalentHiringRules;
}) {
  const [requestedHireHeadcounts, setRequestedHireHeadcounts] = useState(
    DEFAULT_HIRE_HEADCOUNTS,
  );
  const portfolio = state.research.portfolio;
  const talent = state.company.talent;
  if (!portfolio || !talent) {
    return (
      <section className="panel" role="alert">
        <div className="panel-title">FUNDED RESEARCH UNAVAILABLE</div>
        <div className="warn">
          This run does not contain a research portfolio and aggregate talent
          state.
        </div>
      </section>
    );
  }

  const latestSettlement =
    lastResearchTalentFinance?.actorId === 'player'
      ? lastResearchTalentFinance.research
      : undefined;
  const day = latestSettlement ? lastResearchTalentFinance!.day : currentDay(state);
  const view = buildResearchPortfolioView({
    actorId: 'player',
    day,
    hiringDay: currentDay(state),
    definitions: V07_RESEARCH_PROGRAM_DEFINITIONS,
    portfolio,
    talent,
    settlement: latestSettlement,
    limits,
    hiringRules,
    requestedHireHeadcounts,
  });
  const programsByDefinition = new Map(
    view.programs.map((program) => [program.definitionId, program]),
  );

  return (
    <div
      aria-label="Funded research and aggregate talent"
      style={{ display: 'grid', gap: 16 }}
    >
      <section
        className="panel"
        data-guidance-section="tech-tree"
        tabIndex={-1}
      >
        <div className="panel-title">FUNDED RESEARCH PROGRAMS</div>
        <p className="dim" aria-live="polite" style={{ marginTop: 0 }}>
          {view.hasSettlement
            ? `Exact resource delivery from D${view.day}. Configure current plans below.`
            : 'No settled resource day yet. Current plans come from durable state; daily delivery and bottlenecks are not available.'}
        </p>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
            gap: 12,
          }}
        >
          {view.opportunities.map((opportunity) => {
            const definition = V07_RESEARCH_DEFINITIONS_BY_ID.get(
              opportunity.definitionId,
            );
            if (!definition) {
              throw new Error(
                `Research tab cannot find definition ${opportunity.definitionId}.`,
              );
            }
            const program = programsByDefinition.get(definition.id);
            return (
              <FundedResearchProgramCard
                key={definition.id}
                definition={definition}
                program={program}
                opportunity={opportunity}
                hasSettlement={program?.bottlenecks !== undefined}
                staffedBudget={buildResearchStaffedBudget({
                  definition,
                  talent,
                  programs: portfolio.programs,
                })}
                waitingOnTraining={
                  program
                    ? researchWaitingOnTraining({
                        active: opportunity.action.kind === 'pause',
                        configuredCompute: program.compute.configuredPerDay,
                        minimumCompute: definition.minimumComputePerDay,
                        assignedCompute: program.compute.assignedToday,
                        trainingGpus: state.trainingRuns.map(
                          (run) => run.lastInvestedGpus ?? 0,
                        ),
                      })
                    : undefined
                }
                act={act}
              />
            );
          })}
        </div>
      </section>

      <ResearchTalentPanel
        talent={view.talent}
        hasSettlement={view.hasSettlement}
        act={act}
        onHireHeadcountChange={(domain, headcount) => {
          setRequestedHireHeadcounts((current) =>
            current[domain] === headcount
              ? current
              : { ...current, [domain]: headcount },
          );
        }}
      />

      <DataSourcesPanel />
    </div>
  );
}

interface FundedResearchProgramCardProps {
  readonly definition: ResearchProgramDefinition;
  readonly program?: ResearchProgramView;
  readonly opportunity: ResearchOpportunityView;
  readonly hasSettlement: boolean;
  /** Without it the card suggests the program's full catalog budget. */
  readonly staffedBudget?: ResearchStaffedBudget;
  readonly waitingOnTraining?: string;
  readonly act: ResearchAct;
}

export function FundedResearchProgramCard({
  definition,
  program,
  opportunity,
  hasSettlement,
  staffedBudget,
  waitingOnTraining,
  act,
}: FundedResearchProgramCardProps) {
  const complete = program?.status === 'complete';
  const status =
    opportunity.status === 'not-started'
      ? opportunity.action.enabled
        ? 'AVAILABLE'
        : 'LOCKED'
      : opportunity.status.replaceAll('-', ' ').toUpperCase();
  const prerequisiteNames = opportunity.prerequisites.map(({ name }) => name);
  const progress = program?.progress.completed ?? 0;
  const startCash = staffedBudget?.cashPerDay ?? definition.usefulCashPerDay;
  const startCompute =
    staffedBudget?.computePerDay ?? definition.usefulComputePerDay;
  const staffShortage =
    opportunity.action.enabled && staffedBudget && !staffedBudget.canProgress
      ? researchBudgetAdvice({
          budget: staffedBudget,
          cashPerDay: startCash,
          computePerDay: startCompute,
        })
      : undefined;
  const progressPercent = Math.min(
    100,
    (progress / Math.max(1, definition.requiredWork)) * 100,
  );

  function submitExistingResources(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!program) return;
    const cashBudgetPerDay = formNumber(
      event.currentTarget,
      'cashBudgetPerDay',
    );
    const computeBudgetPerDay = formNumber(
      event.currentTarget,
      'computeBudgetPerDay',
    );
    const requestedTalentCapacity = formNumber(
      event.currentTarget,
      'requestedTalentCapacity',
    );
    act({
      type: 'setResearchProgramBudgets',
      programId: program.programId,
      cashBudgetPerDay,
      computeBudgetPerDay,
    });
    act({
      type: 'setResearchTalentAllocation',
      programId: program.programId,
      requestedTalentCapacity,
    });
  }

  function submitNewProgram(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      opportunity.action.kind !== 'start' ||
      !opportunity.action.enabled
    ) {
      return;
    }
    act({
      type: 'startResearchProgram',
      definitionId: definition.id,
      cashBudgetPerDay: formNumber(event.currentTarget, 'cashBudgetPerDay'),
      computeBudgetPerDay: formNumber(
        event.currentTarget,
        'computeBudgetPerDay',
      ),
      requestedTalentCapacity: formNumber(
        event.currentTarget,
        'requestedTalentCapacity',
      ),
    });
  }

  return (
    <article
      aria-label={definition.name}
      style={{
        border: `1px solid ${complete ? COLORS.green : program ? COLORS.cyan : opportunity.action.enabled ? COLORS.amber : COLORS.grid}`,
        borderRadius: 8,
        padding: 12,
        background: '#101623',
        display: 'grid',
        gap: 10,
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          gap: 8,
          alignItems: 'start',
        }}
      >
        <div>
          <strong>{definition.name}</strong>
          <div className="dim">{definition.domain} research</div>
        </div>
        <span className={`chip ${complete ? 'pos' : program ? 'warn' : 'dim'}`}>
          {status}
        </span>
      </div>

      <div className="dim">
        {prerequisiteNames.length === 0
          ? 'Prerequisites: none'
          : `requires ${prerequisiteNames.join(', ')}`}
      </div>
      <div>
        {definition.effects.map(researchEffectLabel).join(' · ')}
      </div>
      <progress
        aria-label={`${definition.name} progress`}
        max={definition.requiredWork}
        value={progress}
        style={{ width: '100%' }}
      />
      <div className="num dim">
        {num(progress)} / {num(definition.requiredWork)} work ({progressPercent.toFixed(0)}%)
      </div>

      {program ? (
        <>
          <div style={{ display: 'grid', gap: 4 }}>
            <div>
              Cash: <span className="num">configured {money(program.cash.configuredPerDay)}/day</span>
              {program.cash.usefulPerDay === undefined ? null : (
                <span className="num dim">
                  {' '}· useful {money(program.cash.usefulPerDay)}/day · consumed{' '}
                  {money(program.cash.consumedToday ?? 0)} today
                </span>
              )}
            </div>
            <div>
              Compute: <span className="num">configured {num(program.compute.configuredPerDay)} GPU/day</span>
              {program.compute.usefulPerDay === undefined ? null : (
                <span className="num dim">
                  {' '}· useful {num(program.compute.usefulPerDay)} GPU/day · assigned{' '}
                  {num(program.compute.assignedToday ?? 0)} GPU today
                </span>
              )}
            </div>
            <div>
              Talent: <span className="num">requested {num(program.talent.requestedCapacity)}</span>
              {program.talent.assignedCapacity === undefined ? null : (
                <span className="num dim">
                  {' '}· assigned {num(program.talent.assignedCapacity)} · useful{' '}
                  {num(program.talent.usefulCapacity)}
                </span>
              )}
            </div>
          </div>
          {!hasSettlement ? (
            <div className="dim">No settled resource day yet for this program.</div>
          ) : program.bottlenecks && program.bottlenecks.length > 0 ? (
            <div aria-label={`${definition.name} bottlenecks`}>
              {program.bottlenecks.map((bottleneck) => (
                <span className="chip warn" key={bottleneck}>
                  {bottleneck.toUpperCase()} BOTTLENECK
                </span>
              ))}
            </div>
          ) : (
            <div className="chip pos">NO RESOURCE BOTTLENECK</div>
          )}
          {!complete ? (
            <>
              {waitingOnTraining ? (
                <div className="warn" role="status">
                  {waitingOnTraining}
                </div>
              ) : null}
              {staffedBudget ? (
                <ResearchBudgetAdviceNote
                  programId={program.programId}
                  budget={staffedBudget}
                  cashPerDay={program.cash.configuredPerDay}
                  computePerDay={program.compute.configuredPerDay}
                  act={act}
                />
              ) : null}
              <ResearchResourceForm
                key={`${program.programId}-${program.cash.configuredPerDay}-${program.compute.configuredPerDay}-${program.talent.requestedCapacity}`}
                ariaLabel={`${definition.name} resources`}
                cash={program.cash.configuredPerDay}
                compute={program.compute.configuredPerDay}
                talent={program.talent.requestedCapacity}
                submitLabel="SAVE RESOURCE PLAN"
                onSubmit={submitExistingResources}
              />
              <button
                className="btn"
                type="button"
                disabled={!opportunity.action.enabled}
                aria-describedby={
                  opportunity.action.reason
                    ? `${program.programId}-action-reason`
                    : undefined
                }
                onClick={() => {
                  if (
                    !opportunity.action.enabled ||
                    (opportunity.action.kind !== 'resume' &&
                      opportunity.action.kind !== 'pause')
                  ) {
                    return;
                  }
                  act({
                    type: 'setResearchProgramActive',
                    programId: program.programId,
                    active: opportunity.action.kind === 'resume',
                  });
                }}
              >
                {opportunity.action.kind === 'resume' ? 'RESUME' : 'PAUSE'}
              </button>
              {opportunity.action.reason ? (
                <div
                  className="warn"
                  id={`${program.programId}-action-reason`}
                  role="status"
                >
                  {opportunity.action.reason}
                </div>
              ) : null}
            </>
          ) : null}
        </>
      ) : (
        <>
          <ResearchResourceForm
            key={`${startCash}-${startCompute}`}
            ariaLabel={`${definition.name} start plan`}
            cash={startCash}
            compute={startCompute}
            talent={definition.talent.usefulCapacity}
            disabled={!opportunity.action.enabled}
            submitLabel="START PROGRAM"
            onSubmit={submitNewProgram}
          />
          {staffShortage ? (
            <div className="warn" role="status">
              {staffShortage.message}
            </div>
          ) : null}
          {opportunity.action.reason ? (
            <div className="warn" role="status">
              {opportunity.action.reason}
            </div>
          ) : null}
        </>
      )}
    </article>
  );
}

interface ResearchResourceFormProps {
  readonly ariaLabel: string;
  readonly cash: number;
  readonly compute: number;
  readonly talent: number;
  readonly disabled?: boolean;
  readonly submitLabel: string;
  readonly onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

export function ResearchResourceForm({
  ariaLabel,
  cash,
  compute,
  talent,
  disabled = false,
  submitLabel,
  onSubmit,
}: ResearchResourceFormProps) {
  const id = ariaLabel.toLowerCase().replaceAll(/[^a-z0-9]+/gu, '-');
  return (
    <form aria-label={ariaLabel} onSubmit={onSubmit}>
      <fieldset disabled={disabled} style={{ display: 'grid', gap: 8 }}>
        <legend>Daily resource plan</legend>
        <label htmlFor={`${id}-cash`}>
          Cash budget per day
          <input
            id={`${id}-cash`}
            name="cashBudgetPerDay"
            type="number"
            min="0"
            step="1000"
            defaultValue={cash}
          />
        </label>
        <label htmlFor={`${id}-compute`}>
          Compute budget (GPU/day)
          <input
            id={`${id}-compute`}
            name="computeBudgetPerDay"
            type="number"
            min="0"
            step="1"
            defaultValue={compute}
          />
        </label>
        <label htmlFor={`${id}-talent`}>
          Requested talent capacity
          <input
            id={`${id}-talent`}
            name="requestedTalentCapacity"
            type="number"
            min="0"
            step="1"
            defaultValue={talent}
          />
        </label>
        <button className="btn-primary" type="submit">
          {submitLabel}
        </button>
      </fieldset>
    </form>
  );
}

interface ResearchTalentPanelProps {
  readonly talent: AggregateTalentView;
  readonly hasSettlement: boolean;
  readonly act: ResearchAct;
  readonly onHireHeadcountChange: (
    domain: TalentDomain,
    headcount: number,
  ) => void;
}

export function ResearchTalentPanel({
  talent,
  hasSettlement,
  act,
  onHireHeadcountChange,
}: ResearchTalentPanelProps) {
  return (
    <section className="panel" aria-label="Aggregate talent">
      <div className="panel-title">
        AGGREGATE TALENT
        <span className="num">salary {money(talent.salaryPerDay)}/day</span>
      </div>
      {!hasSettlement ? (
        <p className="dim">
          No settled resource day yet. The roster and pending hires are current;
          assignment, idle, and overcommitment are not available.
        </p>
      ) : null}
      <div className="users-data-scroll" aria-label="Aggregate talent domains">
        <table>
          <caption>Talent supply and daily allocation by domain</caption>
          <thead>
            <tr>
              <th scope="col">Domain</th>
              <th scope="col">Headcount</th>
              <th scope="col">Quality</th>
              <th scope="col">Supply</th>
              <th scope="col">Requested</th>
              <th scope="col">Assigned</th>
              <th scope="col">Idle</th>
              <th scope="col">Overcommit</th>
              <th scope="col">Salary</th>
              <th scope="col">Recruit</th>
            </tr>
          </thead>
          <tbody>
            {talent.domains.map((domain) => (
              <tr key={domain.domain}>
                <th scope="row">{domain.domain}</th>
                <td className="num">{num(domain.headcount)}</td>
                <td className="num">×{domain.quality.toFixed(2)}</td>
                <td className="num">
                  {domain.availableCapacity === undefined
                    ? `${num(domain.headcount)} × ${num(domain.capacityPerHead)}/head`
                    : num(domain.availableCapacity)}
                </td>
                <td className="num">{allocationValue(domain.requestedCapacity)}</td>
                <td className="num">{allocationValue(domain.assignedCapacity)}</td>
                <td className="num">{allocationValue(domain.idleCapacity)}</td>
                <td className="num">
                  {allocationValue(domain.overcommittedCapacity)}
                </td>
                <td className="num">{money(domain.salaryPerHeadPerDay)}/head/day</td>
                <td>
                  <TalentHireForm
                    talent={domain}
                    act={act}
                    onHeadcountChange={(headcount) =>
                      onHireHeadcountChange(domain.domain, headcount)
                    }
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ marginTop: 12 }}>
        <strong>Pending hires</strong>
        {talent.pendingHires.length === 0 ? (
          <div className="dim">None.</div>
        ) : (
          <ul aria-label="Pending aggregate hires">
            {talent.pendingHires.map((hire) => (
              <li key={hire.id}>
                <span className="num">
                  {hire.headcount} {hire.domain} arrive D{hire.arrivesDay}
                </span>
                <span className="num dim"> · recruiting {money(hire.recruitingCost)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

export function TalentHireForm({
  talent,
  act,
  onHeadcountChange,
}: {
  readonly talent: TalentDomainView;
  readonly act: ResearchAct;
  readonly onHeadcountChange: (headcount: number) => void;
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submittedHeadcount = formNumber(event.currentTarget, 'headcount');
    if (
      !talent.hire.action.enabled ||
      !Number.isSafeInteger(submittedHeadcount) ||
      submittedHeadcount !== talent.hire.requestedHeadcount
    ) {
      return;
    }
    act({
      type: 'hireAggregateTalent',
      domain: talent.domain,
      headcount: submittedHeadcount,
    });
  }

  const reasonId = `hire-${talent.domain}-reason`;
  const enabledHire =
    'recruitingCost' in talent.hire ? talent.hire : undefined;

  return (
    <form aria-label={`Hire ${talent.domain} talent`} onSubmit={submit}>
      <input
        id={`hire-${talent.domain}`}
        aria-label={`${talent.domain} headcount to hire`}
        aria-describedby={reasonId}
        name="headcount"
        type="number"
        min="1"
        step="1"
        value={talent.hire.requestedHeadcount}
        onChange={(event) => {
          const headcount = event.currentTarget.valueAsNumber;
          onHeadcountChange(Number.isFinite(headcount) ? headcount : 0);
        }}
        style={{ width: 64 }}
      />
      <button
        className="btn"
        type="submit"
        disabled={!enabledHire}
      >
        HIRE
      </button>
      {enabledHire ? (
        <output
          id={reasonId}
          className="num dim"
          aria-label={`${talent.domain} hire preview`}
        >
          {EXACT_USD_FORMATTER.format(enabledHire.recruitingCost)} recruiting now
          {' · '}arrives in {enabledHire.recruitingDelayDays} days on D
          {enabledHire.arrivesDay}
          {' · '}adds {EXACT_USD_FORMATTER.format(
            enabledHire.addedSalaryPerDay,
          )}/day salary
        </output>
      ) : (
        <span className="warn" id={reasonId} role="status">
          {talent.hire.action.reason}
        </span>
      )}
    </form>
  );
}

function allocationValue(value: number | undefined): string {
  return value === undefined ? 'not settled' : num(value);
}

function researchEffectLabel(effect: ResearchEffect): string {
  if (effect.operation === 'unlock') {
    return `Unlock ${effect.id}`;
  }
  const operator = effect.operation === 'multiply' ? '×' : '+';
  return `${effect.id} ${operator}${effect.value}`;
}

function DataSourcesPanel({
  stateOverride,
  actOverride,
}: {
  readonly stateOverride?: GameState;
  readonly actOverride?: ResearchAct;
} = {}) {
  const storeState = useGame((store) => store.state);
  const storeAct = useGame((store) => store.act);
  const state = stateOverride ?? storeState;
  const act = actOverride ?? storeAct;
  const ownedSources = new Set(state.dataSources);
  const quarterlyFees = DATA_SOURCES.reduce(
    (total, source) => (ownedSources.has(source.id) ? total + source.feePerQuarter : total),
    0,
  );

  return (
    <section
      className="panel"
      data-guidance-section="data-sources"
      tabIndex={-1}
    >
      <div className="panel-title">
        DATA SOURCES
        <span className="num">data quality ×{state.research.multipliers.dataQuality.toFixed(2)}</span>
        {quarterlyFees > 0 ? <span className="num">licenses {money(quarterlyFees)}/qtr</span> : null}
      </div>
      <div style={{ display: 'grid', gap: 10 }}>
        {DATA_SOURCES.map((source) => {
          const owned = ownedSources.has(source.id);
          const canAfford = state.company.cash >= source.cost;

          return (
            <div
              key={source.id}
              style={{ border: `1px solid ${owned ? COLORS.green : COLORS.grid}`, borderRadius: 8, padding: 12, background: '#101623', display: 'grid', gap: 8 }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'start' }}>
                <div>
                  <strong>{source.name}</strong>
                  <p className="dim" style={{ margin: '4px 0 0', fontSize: 12 }}>
                    {source.description}
                  </p>
                </div>
                <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                  <span className="chip pos">+{Math.round((source.dataQualityFactor - 1) * 100)}% data quality</span>
                  {source.trustOnAcquire ? (
                    <span className="chip pos">
                      +{source.trustOnAcquire} trust now
                    </span>
                  ) : null}
                  {SEGMENT_KEYS.flatMap((segment) => {
                    const factor = source.segmentBias?.[segment];
                    return factor === undefined || Math.abs(factor - 1) < 0.001
                      ? []
                      : [
                          <span
                            className="chip"
                            key={segment}
                            style={{ color: SEGMENT_COLORS[segment], borderColor: SEGMENT_COLORS[segment] }}
                          >
                            {segment} +{Math.round((factor - 1) * 100)}%
                          </span>,
                        ];
                  })}
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <span>
                  <span className="num">{money(source.cost)}</span>{' '}
                  {source.feePerQuarter > 0 ? (
                    <span className="num dim">+ {money(source.feePerQuarter)}/qtr</span>
                  ) : (
                    <span className="dim">owned outright</span>
                  )}
                </span>
                {owned ? (
                  <span className="chip pos">OWNED</span>
                ) : (
                  <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    {!canAfford ? <span className="dim">insufficient cash</span> : null}
                    <button
                      className="btn-primary"
                      data-guidance-control={source.id}
                      type="button"
                      disabled={!canAfford}
                      onClick={() => act({ type: 'acquireDataSource', sourceId: source.id })}
                    >
                      ACQUIRE
                    </button>
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <div className="dim" style={{ marginTop: 10 }}>
        Data quality and segment fit affect future pretrains; immediate
        provenance trust is called out separately.
      </div>
    </section>
  );
}

function ResearchQueuePanel() {
  const { state, act } = useGame();
  const nodeById = new Map(TECH_TREE.map((node) => [node.id, node]));

  return (
    <section className="panel">
      <div className="panel-title">QUEUE</div>
      {state.research.queue.length === 0 ? (
        <div className="dim">Queue empty — research stops after the current node.</div>
      ) : (
        <div style={{ display: 'grid', gap: 8 }}>
          {state.research.queue.map((nodeId, index) => {
            const node = nodeById.get(nodeId);
            return (
              <div key={`${nodeId}-${index}`} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}>
                <span>
                  <span className="num dim">{index + 1}.</span> {node?.name ?? nodeId}
                </span>
                <button
                  className="btn"
                  type="button"
                  onClick={() =>
                    act({
                      type: 'setResearchQueue',
                      nodeIds: state.research.queue.filter((_, itemIndex) => itemIndex !== index),
                    })
                  }
                >
                  ✕
                </button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function TechCard({ node, pointsPerQuarter }: { node: TechNode; pointsPerQuarter: number }) {
  const { state, act } = useGame();
  const unlocked = state.research.unlocked.includes(node.id);
  const focused = state.research.focusNodeId === node.id;
  // A node whose only effect unlocks a parked mechanic stays on the board — the
  // shape of the tree is information — but it cannot be bought, so it offers no
  // buttons and says why. See constants.ts DISTILLATION_ENABLED.
  const parked = !isTechNodeEnabled(node.id);
  const available =
    !parked && node.requires.every((id) => state.research.unlocked.includes(id));
  const queued = state.research.queue.includes(node.id);
  const progress = state.research.progress[node.id] ?? 0;
  const remaining = Math.max(0, node.cost - progress);
  const eta = pointsPerQuarter > 0 ? Math.ceil(remaining / pointsPerQuarter) : Infinity;
  const status = parked
    ? 'REWORKING'
    : unlocked ? 'UNLOCKED' : focused ? 'FOCUS' : queued ? 'QUEUED' : available ? 'AVAILABLE' : 'LOCKED';
  const statusClass = parked ? 'dim' : unlocked ? 'pos' : focused ? 'pos' : queued ? 'warn' : available ? 'warn' : 'dim';
  const borderColor = unlocked && !parked ? COLORS.green : focused && !parked ? COLORS.cyan : available ? COLORS.amber : COLORS.grid;
  const queueNext = queued ? state.research.queue : [...state.research.queue, node.id];

  if (parked) {
    return (
      <div style={{ border: `1px solid ${COLORS.grid}`, borderRadius: 8, padding: 12, background: '#101623', display: 'grid', gap: 8, opacity: 0.6 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
          <strong>{node.name}</strong>
          <span className="chip dim">{status}</span>
        </div>
        <p className="dim" style={{ margin: 0 }}>{node.description}</p>
        <div className="dim">{DISTILL_DISABLED_NOTE}</div>
      </div>
    );
  }

  return (
    <div style={{ border: `1px solid ${borderColor}`, borderRadius: 8, padding: 12, background: '#101623', display: 'grid', gap: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
        <strong>{node.name}</strong>
        <span className={`chip ${statusClass}`}>{status}</span>
      </div>
      <div>{node.effects.map((effect) => _effectLine(effect, state.research.multipliers)).join(' ')}</div>
      <p className="dim" style={{ margin: 0 }}>
        {node.description}
      </p>
      <div className="num">cost {num(node.cost)}</div>
      {!unlocked ? (
        <>
          <div className="bar">
            <div className="bar-fill" style={{ width: `${Math.min(100, (progress / Math.max(1, node.cost)) * 100)}%` }} />
          </div>
          <div className="num dim">
            {num(progress)} / {num(node.cost)}
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
            <span className="num dim">ETA {Number.isFinite(eta) ? `${eta}Q` : '∞'}</span>
            <span style={{ display: 'flex', gap: 8 }}>
              {available ? (
                <button
                  className="btn"
                  data-guidance-control={node.id}
                  onClick={() => act({ type: 'setResearchFocus', nodeId: node.id })}
                >
                  FOCUS
                </button>
              ) : null}
              <button className="btn" disabled={queued || focused} onClick={() => act({ type: 'setResearchQueue', nodeIds: queueNext })}>
                QUEUE
              </button>
            </span>
          </div>
        </>
      ) : null}
      {!unlocked && !available ? <div className="dim">requires: {node.requires.join(', ')}</div> : null}
    </div>
  );
}

function _effectLine(effect: TechEffect, multipliers: EconomyMultipliers): string {
  if (effect.kind === 'unlock') {
    return 'Unlocks Distill: spawn cheap models from big ones at 10% of the compute.';
  }

  const current = multipliers[effect.target];
  if (effect.kind === 'multiply') {
    const next = current * effect.factor;
    if (effect.target === 'algoEfficiency') {
      return `Training compute goes ${((effect.factor - 1) * 100).toFixed(0)}% further (×${current.toFixed(2)} → ×${next.toFixed(2)}).`;
    }
    if (effect.target === 'inferenceThroughput') {
      return `Serve ${((effect.factor - 1) * 100).toFixed(0)}% more tokens per GPU (×${current.toFixed(2)} → ×${next.toFixed(2)}).`;
    }
    if (effect.target === 'dataQuality') {
      return `Data quality ×${effect.factor.toFixed(1)}: every training run learns more per GPU-day.`;
    }
  }

  if (effect.kind === 'add') {
    const next = current + effect.amount;
    if (effect.target === 'postTrainHeadroom') {
      return `Post-training ceiling: ${(current * 100).toFixed(0)}% → ${(next * 100).toFixed(0)}% above base.`;
    }
    return `${effect.target}: ${num(current)} → ${num(next)}.`;
  }

  return `${effect.target}: ${num(current)}.`;
}
