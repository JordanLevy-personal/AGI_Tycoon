import { useMemo, useState } from 'react';
import {
  DAYS_PER_QUARTER,
  DISTILL_CAPABILITY_FACTOR,
  DISTILL_COMPUTE_FRACTION,
  ECOSYSTEM_ON_OPEN_RELEASE,
  HYPE_ON_OPEN_RELEASE,
  OPEN_WEIGHTS_DEMAND_RETENTION,
  REFERENCE_PARAMS_B,
  SCALING_K,
  SEGMENTS,
  TOKENS_PER_GPU_QUARTER,
} from '../../engine/constants';
import { capabilityFromCompute, posttrainCeiling } from '../../engine/_scaling';
import { resolveRuleset } from '../../engine/core/rules';
import { DATA_SOURCES } from '../../engine/data/dataSources';
import {
  MODEL_LAB_ARCHITECTURE_DEFINITIONS,
  resolveModelLabCorpusAccess,
} from '../../engine/modelLab/catalogs';
import { reservedResearchGpus } from '../../engine/research/ResearchComputeReservation';
import { computeOptimalGuidance } from '../../engine/training/CapabilityEstimator';
import { createTrainingPlanValidator } from '../../engine/training/TrainingPlanValidator';
import type { TrainingPlan } from '../../engine/training/contracts';
import type {
  DayStats,
  GameState,
  ModelEntity,
  ModelStatus,
  Segment,
} from '../../engine/types';
import { money, num, tokens } from '../format';
import { ModelDemandPopup } from '../components/ModelDemandPopup';
import { ModelIdentityCard } from '../components/ModelIdentityCard';
import { TrainingAllocationPanel } from '../components/TrainingAllocationPanel';
import { TrainingCurve } from '../components/TrainingCurve';
import {
  TrainingPlanForm,
  type TrainingPlanFormChange,
} from '../components/TrainingPlanForm';
import { getPortfolioPrefs, rememberPortfolioPrefs } from '../chartPrefs';
import { distillPanelView } from '../distillPanel';
import {
  isPlayerFundedDistillationUnlocked,
  preparePlayerModelLabPreview,
} from '../modelLaboratoryPreparation';
import { portfolioView } from '../modelPortfolio';
import { useGame } from '../store';
import { trainingEta } from '../trainingEta';
import {
  assignableTrainingGpus,
  buildTrainingSharePlan,
} from '../trainingSharePlan';
import {
  buildActiveTrainingView,
  buildCompletedModelIdentityView,
  buildTrainingCostQuoteView,
  buildTrainingPlanFormView,
  type ActiveTrainingRunInput,
  type ModelLaboratoryDraft,
} from '../modelLaboratoryView';

const STATUS_CLASS: Record<ModelStatus, string> = {
  training: 'warn',
  serving: 'pos',
  openWeights: 'pos',
  ready: 'dim',
  deprecated: 'neg',
};

const SEGMENT_COLORS: Record<Segment, string> = {
  developers: '#5ccfe6',
  enterprise: '#ffb454',
  massMarket: '#d975d0',
};

const SEGMENT_KEYS = Object.keys(SEGMENTS) as Segment[];

const rememberedTrainForm = {
  name: '',
  targetGpuDays: '1000',
  reservedGpus: '50',
  paramsB: REFERENCE_PARAMS_B as number,
  autoReserve: false,
  posttrainGpuDays: '0',
  rentForRun: '0',
};

const rememberedPostTrainForm = {
  targetGpuDays: '100',
  reservedGpus: '10',
  autoReserve: false,
  rentForRun: '0',
};

const RENT_RELEASE_NOTE = 'rented GPUs release automatically when the run completes';
const PARAM_MIN_B = 1;
const PARAM_MAX_B = 200;

const MODEL_LAB_OBJECTIVE_PRESETS: Readonly<
  Record<string, TrainingPlan['objectiveWeights']>
> = Object.freeze({
  'balanced-dense': Object.freeze({
    knowledge: 0.25,
    reasoning: 0.25,
    coding: 0.25,
    alignment: 0.25,
  }),
  'developer-transformer': Object.freeze({
    knowledge: 0.2,
    reasoning: 0.25,
    coding: 0.45,
    alignment: 0.1,
  }),
  'audited-dense': Object.freeze({
    knowledge: 0.25,
    reasoning: 0.2,
    coding: 0.1,
    alignment: 0.45,
  }),
  'efficient-moe': Object.freeze({
    knowledge: 0.25,
    reasoning: 0.25,
    coding: 0.2,
    alignment: 0.3,
  }),
});

function _defaultModelLabPlan(): TrainingPlan {
  return {
    id: 'plan-balanced-dense',
    architectureId: 'balanced-dense',
    parameterCountB: 10,
    tokenBudgetB: 200,
    computeBudgetGpuDays: 1_000,
    dataset: {
      slices: [{ corpusId: 'public-web', tokensB: 200 }],
      totalTokensB: 200,
      syntheticShare: 0,
    },
    objectiveWeights: { ...MODEL_LAB_OBJECTIVE_PRESETS['balanced-dense'] },
    allocationPolicyId: 'weighted-idle',
  };
}

function _modelLabCorpusLabel(id: string): string {
  return id
    .split('-')
    .map((part) => `${part.slice(0, 1).toUpperCase()}${part.slice(1)}`)
    .join(' ');
}

function _withEvenCorpusAllocation(
  plan: TrainingPlan,
  corpusIds: readonly string[],
  totalTokensB: number,
): TrainingPlan {
  const safeTotal = Number.isFinite(totalTokensB) ? Math.max(0, totalTokensB) : 0;
  const share = corpusIds.length > 0 ? safeTotal / corpusIds.length : 0;
  return {
    ...plan,
    tokenBudgetB: safeTotal,
    dataset: {
      ...plan.dataset,
      slices: corpusIds.map((corpusId) => ({ corpusId, tokensB: share })),
      totalTokensB: safeTotal,
    },
  };
}

type EditedModelLabDraft = Omit<
  ModelLaboratoryDraft,
  'initialAllocationSharePercent'
>;

function _activeLaboratoryRuns(
  state: GameState,
): readonly ActiveTrainingRunInput[] {
  return state.trainingRuns.flatMap((run) =>
    run.plan && run.allocation && run.checkpointRecord
      ? [
          {
            runId: run.id,
            modelName:
              state.models.find((model) => model.id === run.modelId)?.name ??
              run.modelId,
            sharePercent: run.allocation.sharePercent,
            assignedGpus: run.lastInvestedGpus ?? 0,
            checkpointRecord: run.checkpointRecord,
          },
        ]
      : [],
  );
}

function _updateModelLabDraft(
  draft: EditedModelLabDraft,
  change: TrainingPlanFormChange,
): EditedModelLabDraft {
  if (change.field === 'modelName') {
    return { ...draft, modelName: change.value };
  }
  if (change.field === 'architectureId') {
    const objectiveWeights =
      MODEL_LAB_OBJECTIVE_PRESETS[change.value] ?? draft.plan.objectiveWeights;
    return {
      ...draft,
      plan: {
        ...draft.plan,
        id: `plan-${change.value}`,
        architectureId: change.value,
        objectiveWeights: { ...objectiveWeights },
      },
    };
  }
  if (change.field === 'corpusIds') {
    return {
      ...draft,
      plan: _withEvenCorpusAllocation(
        draft.plan,
        change.value,
        draft.plan.tokenBudgetB,
      ),
    };
  }
  if (change.field === 'corpusTokensB') {
    const value = Number.isFinite(change.value) ? Math.max(0, change.value) : 0;
    const slices = draft.plan.dataset.slices.map((slice) =>
      slice.corpusId === change.corpusId ? { ...slice, tokensB: value } : slice,
    );
    const totalTokensB = slices.reduce((sum, slice) => sum + slice.tokensB, 0);
    return {
      ...draft,
      plan: {
        ...draft.plan,
        tokenBudgetB: totalTokensB,
        dataset: { ...draft.plan.dataset, slices, totalTokensB },
      },
    };
  }

  const value = Number.isFinite(change.value) ? Math.max(0, change.value) : 0;
  if (change.field === 'tokenBudgetB') {
    return {
      ...draft,
      plan: _withEvenCorpusAllocation(
        draft.plan,
        draft.plan.dataset.slices.map((slice) => slice.corpusId),
        value,
      ),
    };
  }
  return {
    ...draft,
    plan: {
      ...draft.plan,
      [change.field]: value,
    },
  };
}

function _paramsFromSlider(value: number): number {
  return Math.round(10 ** (Math.log10(PARAM_MIN_B) + (value / 100) * (Math.log10(PARAM_MAX_B) - Math.log10(PARAM_MIN_B))));
}

function _sliderFromParams(paramsB: number): number {
  return Math.max(
    0,
    Math.min(
      100,
      ((Math.log10(Math.max(PARAM_MIN_B, paramsB)) - Math.log10(PARAM_MIN_B)) /
        (Math.log10(PARAM_MAX_B) - Math.log10(PARAM_MIN_B))) *
        100,
    ),
  );
}

function _ownedSegmentBiasLabels(sourceIds: string[]): string[] {
  const factors = new Map<Segment, number>();
  for (const source of DATA_SOURCES) {
    if (!sourceIds.includes(source.id)) continue;
    for (const segment of SEGMENT_KEYS) {
      const factor = source.segmentBias?.[segment];
      if (factor !== undefined) factors.set(segment, (factors.get(segment) ?? 1) * factor);
    }
  }
  return SEGMENT_KEYS.flatMap((segment) => {
    const factor = factors.get(segment) ?? 1;
    return Math.abs(factor - 1) > 0.001 ? [`${segment} +${Math.round((factor - 1) * 100)}%`] : [];
  });
}

export function ModelsTab() {
  const { state, lastDay } = useGame();
  const rules = resolveRuleset(state);
  const visibleModels = state.models;
  const [selectedId, setSelectedId] = useState<string | undefined>();
  const [expanded, setExpandedState] = useState(() => getPortfolioPrefs().expanded);
  // The row selects (repricing, post-training); the NAME opens the curve. Two
  // affordances, because reading a model and operating one are different jobs.
  const [demandModelId, setDemandModelId] = useState<string | undefined>();
  const selected = visibleModels.find((model) => model.id === selectedId);
  const portfolio = portfolioView({
    models: visibleModels,
    trainingRuns: state.trainingRuns,
    selectedId,
    expanded,
  });
  const setExpanded = (value: boolean) => {
    rememberPortfolioPrefs({ expanded: value });
    setExpandedState(value);
  };
  const nextName = `Model-${state.models.length + state.trainingRuns.length + 1}`;
  const fallbackReserved = state.trainingRuns.reduce((sum, run) => sum + run.reservedGpus, 0);
  const idleNow = lastDay
    ? Math.max(0, Math.round(lastDay.freeGpus - lastDay.gpusServing))
    : Math.max(0, state.company.gpus + state.company.rentedGpus - fallbackReserved);
  const dailyByModel = new Map((lastDay?.models ?? []).map((modelStats) => [modelStats.modelId, modelStats]));

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <section className="panel">
        <div className="panel-title">PORTFOLIO</div>
        {portfolio.empty ? (
          <div className="dim num">no models</div>
        ) : (
          <div
            className="model-portfolio-scroll"
            role="region"
            aria-label="Model portfolio"
            tabIndex={0}
          >
            <table className="data-table">
            <thead>
              <tr>
                <th>NAME</th>
                <th>STATUS</th>
                <th className="num">PARAMS</th>
                <th className="num">CAPABILITY</th>
                <th className="num">KNOW</th>
                <th className="num">ALIGN</th>
                <th className="num">EFF</th>
                <th className="num">PRICE $/1M</th>
                <th className="num">DEMAND/DAY</th>
                <th className="num">REV/DAY</th>
                <th className="num">COST/DAY</th>
                <th className="num">GPUS/DAY</th>
                <th className="num">PROFIT/DAY</th>
                <th className="num">LIFETIME REV</th>
              </tr>
            </thead>
            <tbody>
              {portfolio.rows.map((model) => {
                const daily = dailyByModel.get(model.id);
                const trainingRun = state.trainingRuns.find((run) => run.modelId === model.id);
                const postTraining = state.trainingRuns.some(
                  (run) => run.kind === 'posttrain' && run.modelId === model.id,
                );
                const margin = daily ? daily.revenue - daily.cost : undefined;
                const selectedStyle =
                  model.id === selectedId
                    ? { outline: '1px solid #5ccfe6', background: 'rgba(92,207,230,0.08)', cursor: 'pointer' }
                    : { cursor: 'pointer' };

                return (
                  <tr
                    key={model.id}
                    onClick={() => setSelectedId(model.id)}
                    style={selectedStyle}
                    tabIndex={0}
                    data-guidance-control={model.id}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        setSelectedId(model.id);
                      }
                    }}
                  >
                    <td>
                      <button
                        className="lab-link"
                        type="button"
                        data-timecontrol="1"
                        title={`Open ${model.name}'s demand chart`}
                        onClick={(event) => {
                          event.stopPropagation();
                          setDemandModelId(model.id);
                        }}
                      >
                        {model.name}
                      </button>
                    </td>
                    <td>
                      <span className={`chip ${STATUS_CLASS[model.status]}`}>{model.status}</span>
                      {postTraining ? (
                        <span className="chip warn" style={{ marginLeft: 4 }}>
                          post-training
                        </span>
                      ) : null}
                    </td>
                    <td className="num">{num(model.paramsB)}B</td>
                    <td className="num">{model.status === 'training' ? '--' : num(model.stats.capability)}</td>
                    <td className="num">{model.status === 'training' ? '--' : num(model.stats.knowledge)}</td>
                    <td className="num">{model.status === 'training' ? '--' : num(model.stats.alignment)}</td>
                    <td className="num">{model.status === 'training' ? '--' : num(model.stats.efficiency)}</td>
                    <td className="num">{model.status === 'training' ? '--' : money(model.price)}</td>
                    <td className="num">
                      {model.status === 'training' && trainingRun ? (
                        <>
                          {`${Math.round(trainingRun.investedGpuDays).toLocaleString()} / ${trainingRun.targetGpuDays.toLocaleString()} GPU-days`}
                          <span
                            className={`dim training-eta ${trainingEta(trainingRun).stalled ? 'warn' : ''}`}
                          >
                            {trainingEta(trainingRun).label}
                          </span>
                        </>
                      ) : (
                        `${tokens(daily?.demandTokens ?? model.demandBase / DAYS_PER_QUARTER)}/day`
                      )}
                    </td>
                    <td className="num">{model.status === 'training' ? '--' : daily ? money(daily.revenue) : '--'}</td>
                    <td className="num">{model.status === 'training' ? '--' : daily ? money(daily.cost) : '--'}</td>
                    <td className="num">
                      {(model.status === 'serving' || model.status === 'openWeights') && daily ? daily.gpusUsed.toFixed(1) : '—'}
                    </td>
                    <td className={`num ${margin === undefined ? 'dim' : margin >= 0 ? 'pos' : 'neg'}`}>
                      {model.status === 'training' || margin === undefined || !daily
                        ? '--'
                        : `${money(margin)}${daily.revenue > 0 ? ` (${Math.round((margin / daily.revenue) * 100)}%)` : ''}`}
                    </td>
                    <td className="num">{model.status === 'training' ? '--' : money(model.lifetime.revenue)}</td>
                  </tr>
                );
              })}
            </tbody>
            </table>
          </div>
        )}
        {portfolio.canExpand ? (
          <div style={{ marginTop: 8 }}>
            <button className="btn" type="button" onClick={() => setExpanded(!portfolio.expanded)}>
              {portfolio.toggleLabel}
            </button>
            {portfolio.hiddenCount > 0 ? (
              <span className="dim" style={{ marginLeft: 8 }}>
                {portfolio.hiddenCount} more not shown
              </span>
            ) : null}
          </div>
        ) : null}
      </section>

      <ModelDemandPopup
        modelId={demandModelId}
        onClose={() => setDemandModelId(undefined)}
      />

      <ModelControls model={selected} />

      {rules.modelLab.enabled ? (
        <ModelLaboratorySection defaultName={nextName} />
      ) : (
        <TrainNewModel defaultName={nextName} idleNow={idleNow} />
      )}

      <DistillPanel />
    </div>
  );
}

function ModelLaboratorySection({ defaultName }: { defaultName: string }) {
  const { state, lastDay, act } = useGame();
  const [editedDraft, setEditedDraft] = useState<EditedModelLabDraft>(() => ({
    modelName: defaultName,
    plan: _defaultModelLabPlan(),
  }));
  // Left unset, the share follows an even split as runs start and finish.
  const [requestedSharePercent, setRequestedSharePercent] = useState<number>();
  const activeRuns = _activeLaboratoryRuns(state);
  const sharePlan = buildTrainingSharePlan({
    activeRuns,
    requestedSharePercent:
      activeRuns.length > 0 ? requestedSharePercent : undefined,
  });
  const draft: ModelLaboratoryDraft = {
    ...editedDraft,
    initialAllocationSharePercent: sharePlan.sharePercent,
  };
  const rules = resolveRuleset(state);
  const actorData =
    rules.users.enabled && rules.dataEconomy.enabled
      ? state.dataEconomy.actors.find((actor) => actor.actorId === 'player')
      : undefined;
  const corpusAccess = resolveModelLabCorpusAccess(
    state.dataSources,
    actorData,
    rules.dataEconomy.acquiredSourceModelLabCorpusIds,
  );
  const validator = createTrainingPlanValidator();
  const baseValidation = validator.validate(draft.plan, {
    actorId: 'player',
    availableArchitectureIds: MODEL_LAB_ARCHITECTURE_DEFINITIONS.map(
      (architecture) => architecture.id,
    ),
    ownedCorpusIds: corpusAccess.ownedCorpusIds,
    availableAllocationPolicyIds: rules.modelLab.allocationPolicyIds,
  });
  const preparation = preparePlayerModelLabPreview(state, draft.plan);
  const fallbackPreparation = preparation.ok
    ? preparation
    : preparePlayerModelLabPreview(state, _defaultModelLabPlan());
  if (!fallbackPreparation.ok) {
    throw new Error('The current model-laboratory rules rejected the baseline plan.');
  }
  const validation =
    baseValidation.valid && !preparation.ok
      ? {
          valid: false as const,
          issues: preparation.messages.map((message, index) => ({
            code: 'invalid-corpus-allocation' as const,
            path: `dataset.slices.${index}`,
            message,
          })),
        }
      : baseValidation;
  const costQuote = buildTrainingCostQuoteView({
    plan: draft.plan,
    market: {
      rentPerGpuQuarterUsd: state.gpuMarket.rentPerQuarter,
      daysPerQuarter: DAYS_PER_QUARTER,
      servingModels: (lastDay?.models ?? []).map((model) => ({
        revenueUsdPerDay: model.revenue,
        costUsdPerDay: model.cost,
        gpusUsed: model.gpusUsed,
      })),
    },
  });
  const view = buildTrainingPlanFormView({
    draft,
    architectures: MODEL_LAB_ARCHITECTURE_DEFINITIONS.map((architecture) => ({
      id: architecture.id,
      label: architecture.label,
      description: architecture.description,
      available: true,
    })),
    corpora: corpusAccess.corpusCatalog.map((corpus) => ({
      id: corpus.id,
      label: _modelLabCorpusLabel(corpus.id),
      availableTokensB: corpus.availableTokensB,
      owned: corpusAccess.ownedCorpusIds.includes(corpus.id),
    })),
    validation,
    projection: preparation.ok
      ? preparation.projection
      : fallbackPreparation.projection,
    guidance: computeOptimalGuidance(
      draft.plan,
      rules.modelLab.estimator.computeOptimal,
    ),
    costQuote,
  });
  const activeView = buildActiveTrainingView({
    assignableGpus: assignableTrainingGpus({
      ownedGpus: state.company.gpus,
      rentedGpus: state.company.rentedGpus,
      servingGpus: lastDay?.gpusServing ?? 0,
      researchGpus: reservedResearchGpus(state.research.portfolio),
    }),
    runs: activeRuns,
  });
  const completedIdentityViews = state.models.flatMap((model) =>
    model.identity
      ? [buildCompletedModelIdentityView({ model, identity: model.identity })]
      : [],
  );

  return (
    <section data-guidance-section="train-new-model" tabIndex={-1}>
      <div className="model-laboratory-grid">
        <TrainingPlanForm
          draft={draft}
          validation={validation}
          view={view}
          sharePlan={sharePlan}
          onChange={(change) =>
            setEditedDraft((current) => _updateModelLabDraft(current, change))
          }
          onShareChange={setRequestedSharePercent}
          onStart={(action) => {
            const warnings = act(action);
            if (warnings.length === 0) {
              setRequestedSharePercent(undefined);
              setEditedDraft((current) => ({
                ...current,
                modelName: `Model-${state.models.length + state.trainingRuns.length + 2}`,
              }));
            }
          }}
        />
        <div style={{ display: 'grid', gap: 16, minWidth: 0 }}>
          {activeView.rows.length > 0 ? (
            <>
              <TrainingAllocationPanel view={activeView} onAction={act} />
              {activeView.rows.map((run) => (
                <TrainingCurve key={run.runId} run={run} />
              ))}
            </>
          ) : (
            <section className="panel">
              <div className="panel-title">TRAINING ALLOCATION</div>
              <div className="dim">No rich training run is active.</div>
            </section>
          )}
        </div>
      </div>
      {completedIdentityViews.length > 0 ? (
        <div style={{ display: 'grid', gap: 16, marginTop: 16 }}>
          {completedIdentityViews.map((identityView) => (
            <ModelIdentityCard key={identityView.modelId} view={identityView} />
          ))}
        </div>
      ) : null}
    </section>
  );
}

function ModelControls({ model }: { model?: ModelEntity }) {
  const { state, lastDay, act } = useGame();
  const [price, setPrice] = useState(String(model?.price ?? 10));
  const [postReservedGpusState, setPostReservedGpusState] = useState(rememberedPostTrainForm.reservedGpus);
  const [postTargetGpuDaysState, setPostTargetGpuDaysState] = useState(rememberedPostTrainForm.targetGpuDays);
  const [postAutoReserveState, setPostAutoReserveState] = useState(rememberedPostTrainForm.autoReserve);
  const [postRentForRunState, setPostRentForRunState] = useState(rememberedPostTrainForm.rentForRun);
  const [deployPrice, setDeployPrice] = useState(String(model?.price || 10));
  const [trainingReservation, setTrainingReservation] = useState('');
  const [confirmDeprecate, setConfirmDeprecate] = useState(false);

  const parsedPrice = Number(price);
  const postReservedGpus = postReservedGpusState;
  const postTargetGpuDays = postTargetGpuDaysState;
  const postAutoReserve = postAutoReserveState;
  const parsedPostReservedGpus = Number(postReservedGpus);
  const parsedPostTargetGpuDays = Number(postTargetGpuDays);
  const parsedPostRentForRun = Number(postRentForRunState);
  const parsedDeployPrice = Number(deployPrice);
  const parsedTrainingReservation = Number(trainingReservation);
  const disabled = !model;
  const canOperate = !!model && model.status !== 'deprecated' && model.status !== 'training';
  const trainingRun = model ? state.trainingRuns.find((run) => run.modelId === model.id) : undefined;
  const postTrainRun = model
    ? state.trainingRuns.find((run) => run.kind === 'posttrain' && run.modelId === model.id)
    : undefined;
  const trainingProgress = trainingRun && trainingRun.targetGpuDays > 0 ? trainingRun.investedGpuDays / trainingRun.targetGpuDays : 0;
  const effectiveTrainingReservation = trainingReservation === '' ? trainingRun?.reservedGpus ?? 0 : parsedTrainingReservation;
  const ceiling = model ? posttrainCeiling(model.baseCapability, state.research.multipliers.postTrainHeadroom) : 0;
  const postDays =
    Number.isFinite(parsedPostTargetGpuDays) && Number.isFinite(parsedPostReservedGpus) && parsedPostReservedGpus > 0
      ? Math.ceil(Math.max(0, parsedPostTargetGpuDays) / parsedPostReservedGpus)
      : Infinity;
  const setPostReservedGpus = (value: string) => {
    rememberedPostTrainForm.reservedGpus = value;
    setPostReservedGpusState(value);
  };
  const setPostTargetGpuDays = (value: string) => {
    rememberedPostTrainForm.targetGpuDays = value;
    setPostTargetGpuDaysState(value);
  };
  const setPostAutoReserve = (value: boolean) => {
    rememberedPostTrainForm.autoReserve = value;
    setPostAutoReserveState(value);
  };
  const setPostRentForRun = (value: string) => {
    rememberedPostTrainForm.rentForRun = value;
    setPostRentForRunState(value);
  };

  return (
    <section className="panel">
      <div className="panel-title">
        {model
          ? `${model.name} · ${num(model.paramsB)}B · CAP ${num(model.stats.capability)} (K ${num(model.stats.knowledge)} / A ${num(model.stats.alignment)})`
          : 'SELECT A MODEL'}
      </div>
      <div style={{ display: 'grid', gap: 12 }}>
        <div className="dim">
          {model
            ? `CAP ${num(model.stats.capability)} -> ceiling ${ceiling.toFixed(1)} · ≈ ${
                Number.isFinite(postDays) ? postDays : '∞'
              } days at ${Number.isFinite(parsedPostReservedGpus) ? num(Math.max(0, parsedPostReservedGpus)) : '--'} GPUs`
            : 'Select a model row to reprice, post-train, deploy, deprecate, or release weights.'}
        </div>

        {model?.status === 'ready' ? (
          <DeployControls
            deployPrice={deployPrice}
            setDeployPrice={setDeployPrice}
            parsedDeployPrice={parsedDeployPrice}
            onDeploy={() =>
              act({
                type: 'deploy',
                modelId: model.id,
                price: Math.max(0, parsedDeployPrice),
              })
            }
          />
        ) : null}

        {model ? <ModelDemandMix model={model} /> : null}

        {model?.status === 'serving' ? <MarketPulse modelId={model.id} lastDay={lastDay} /> : null}

        {model && (model.status === 'serving' || model.status === 'openWeights') ? (
          <ServingFootprint model={model} lastDay={lastDay} inferenceThroughput={state.research.multipliers.inferenceThroughput} />
        ) : null}

        {/* Open weights are still a paid API: publishing the weights gives up
            exclusivity, not the listing. The engine's setPrice has always
            accepted both statuses; only this control disagreed. */}
        {model && (model.status === 'serving' || model.status === 'openWeights') ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'end' }}>
            <label>
              <div className="dim">Price</div>
              <input disabled={disabled} value={price} onChange={(event) => setPrice(event.target.value)} type="number" min="0" />
            </label>
            <button
              className="btn"
              disabled={disabled || !Number.isFinite(parsedPrice) || parsedPrice < 0}
              onClick={() => model && act({ type: 'setPrice', modelId: model.id, price: Math.max(0, parsedPrice) })}
            >
              Reprice
            </button>
          </div>
        ) : null}

        {model?.status === 'serving' ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            <button
              className="btn"
              data-guidance-control="release-open-weights"
              onClick={() => {
                const daily = lastDay?.models.find((m) => m.modelId === model.id);
                const revLoss = daily
                  ? ` (≈ -${money(daily.revenue * (1 - OPEN_WEIGHTS_DEMAND_RETENTION))}/day revenue)`
                  : '';
                const ecoGain = Math.round((ECOSYSTEM_ON_OPEN_RELEASE * model.stats.capability) / 50);
                const ok = window.confirm(
                  `Release ${model.name}'s weights?\n\n` +
                    `API demand drops to ${Math.round(OPEN_WEIGHTS_DEMAND_RETENTION * 100)}%${revLoss}.\n` +
                    `In exchange: +${ecoGain} ecosystem (lifts ALL model demand) and +${HYPE_ON_OPEN_RELEASE} hype.\n` +
                    `This cannot be undone.`,
                );
                if (ok) act({ type: 'releaseOpenWeights', modelId: model.id });
              }}
            >
              Release open weights
            </button>
            {confirmDeprecate ? (
              <>
                <span className="warn">Deprecating reduces trust and migrates only part of demand.</span>
                <button className="btn-danger" onClick={() => act({ type: 'deprecate', modelId: model.id })}>
                  Confirm deprecate
                </button>
              </>
            ) : (
              <button className="btn-danger" onClick={() => setConfirmDeprecate(true)}>
                Deprecate
              </button>
            )}
          </div>
        ) : null}

        {canOperate && postTrainRun ? (
          <div style={{ display: 'grid', gap: 8 }}>
            <div className="warn">POST-TRAINING IN PROGRESS</div>
            <div className="bar">
              <div
                className="bar-fill"
                style={{
                  width: `${Math.min(100, (postTrainRun.investedGpuDays / Math.max(1, postTrainRun.targetGpuDays)) * 100)}%`,
                }}
              />
            </div>
            <div className="num dim">
              {Math.round(postTrainRun.investedGpuDays).toLocaleString()} / {postTrainRun.targetGpuDays.toLocaleString()} GPU-days ·{' '}
              {postTrainRun.autoReserve ? 'AUTO · ' : ''}
              {trainingEta(postTrainRun).label}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'end' }}>
              <button
                className={`chip ${postTrainRun.autoReserve ? 'pos' : 'dim'}`}
                type="button"
                onClick={() =>
                  act({ type: 'setTrainingAutoReserve', runId: postTrainRun.id, autoReserve: !postTrainRun.autoReserve })
                }
              >
                AUTO
              </button>
              <label>
                <div className="dim">Reservation</div>
                <input
                  value={trainingReservation === '' ? String(postTrainRun.reservedGpus) : trainingReservation}
                  onChange={(event) => setTrainingReservation(event.target.value)}
                  type="number"
                  min="0"
                  disabled={!!postTrainRun.autoReserve}
                />
              </label>
              <button
                className="btn"
                disabled={!!postTrainRun.autoReserve || !Number.isFinite(effectiveTrainingReservation) || effectiveTrainingReservation < 0}
                onClick={() =>
                  act({
                    type: 'setTrainingReservation',
                    runId: postTrainRun.id,
                    reservedGpus: Math.max(0, effectiveTrainingReservation),
                  })
                }
              >
                Apply
              </button>
            </div>
          </div>
        ) : null}

        {canOperate && !postTrainRun ? (
          <div style={{ display: 'grid', gap: 8 }}>
            <div className="dim">
              RL post-training mostly buys ALIGNMENT — users trust it, benchmarks barely move.
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'end' }}>
              <button
                className={`chip ${postAutoReserve ? 'pos' : 'dim'}`}
                type="button"
                onClick={() => setPostAutoReserve(!postAutoReserve)}
              >
                AUTO
              </button>
              <label>
                <div className="dim">Reserved GPUs</div>
                <input
                  value={postReservedGpus}
                  onChange={(event) => setPostReservedGpus(event.target.value)}
                  type="number"
                  min="0"
                  disabled={postAutoReserve}
                />
              </label>
              {postAutoReserve ? <span className="dim">soaking idle GPUs</span> : null}
              <label>
                <div className="dim">Target GPU-days</div>
                <input
                  value={postTargetGpuDays}
                  onChange={(event) => setPostTargetGpuDays(event.target.value)}
                  type="number"
                  min="0"
                />
              </label>
              <label>
                <div className="dim">Rent for run</div>
                <input
                  value={postRentForRunState}
                  onChange={(event) => setPostRentForRun(event.target.value)}
                  type="number"
                  min="0"
                />
              </label>
              {Number.isFinite(parsedPostRentForRun) && parsedPostRentForRun > 0 ? (
                <span className="dim">{RENT_RELEASE_NOTE}</span>
              ) : null}
              <button
                className="btn"
                disabled={
                  !Number.isFinite(parsedPostReservedGpus) ||
                  !Number.isFinite(parsedPostTargetGpuDays) ||
                  !Number.isFinite(parsedPostRentForRun) ||
                  parsedPostReservedGpus < 0 ||
                  parsedPostRentForRun < 0 ||
                  (!postAutoReserve && parsedPostReservedGpus <= 0) ||
                  parsedPostTargetGpuDays <= 0
                }
                onClick={() =>
                  model &&
                  act({
                    type: 'startPosttrain',
                    modelId: model.id,
                    reservedGpus: Math.max(0, parsedPostReservedGpus),
                    targetGpuDays: Math.max(0, parsedPostTargetGpuDays),
                    autoReserve: postAutoReserve,
                    ...(parsedPostRentForRun > 0 ? { rentGpusForRun: parsedPostRentForRun } : {}),
                  })
                }
              >
                Post-train
              </button>
            </div>
          </div>
        ) : null}

        {model?.status === 'training' && trainingRun && !trainingRun.plan ? (
          <div style={{ display: 'grid', gap: 8 }}>
            <div className="bar">
              <div className="bar-fill" style={{ width: `${Math.min(100, Math.max(0, trainingProgress) * 100)}%` }} />
            </div>
            <div className="num dim">
              {num(trainingRun.investedGpuDays)} / {num(trainingRun.targetGpuDays)} GPU-days ·{' '}
              <span className={trainingEta(trainingRun).stalled ? 'warn' : ''}>
                {trainingEta(trainingRun).label}
              </span>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'end' }}>
              <button
                className={`chip ${trainingRun.autoReserve ? 'pos' : 'dim'}`}
                type="button"
                onClick={() =>
                  act({
                    type: 'setTrainingAutoReserve',
                    runId: trainingRun.id,
                    autoReserve: !trainingRun.autoReserve,
                  })
                }
              >
                AUTO
              </button>
              <label>
                <div className="dim">Reservation</div>
                <input
                  value={trainingReservation === '' ? String(trainingRun.reservedGpus) : trainingReservation}
                  onChange={(event) => setTrainingReservation(event.target.value)}
                  type="number"
                  min="0"
                  disabled={!!trainingRun.autoReserve}
                />
              </label>
              {trainingRun.autoReserve ? <span className="dim">soaking idle GPUs</span> : null}
              <button
                className="btn"
                disabled={!!trainingRun.autoReserve || !Number.isFinite(effectiveTrainingReservation) || effectiveTrainingReservation < 0}
                onClick={() =>
                  act({
                    type: 'setTrainingReservation',
                    runId: trainingRun.id,
                    reservedGpus: Math.max(0, effectiveTrainingReservation),
                  })
                }
              >
                Apply
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function ServingFootprint({
  model,
  lastDay,
  inferenceThroughput,
}: {
  model: ModelEntity;
  lastDay?: DayStats | null;
  inferenceThroughput: number;
}) {
  const daily = lastDay?.models.find((modelStats) => modelStats.modelId === model.id);
  const base = TOKENS_PER_GPU_QUARTER / DAYS_PER_QUARTER;
  const eff = model.stats.efficiency / 50;
  const research = inferenceThroughput;
  const params = REFERENCE_PARAMS_B / model.paramsB;
  const perGpu = base * eff * research * params;

  return (
    <div className="dim num" style={{ display: 'grid', gap: 2, fontSize: 12 }}>
      <div>SERVING FOOTPRINT</div>
      <div>
        {daily ? tokens(daily.demandTokens) : '—'}/day → {daily ? daily.gpusUsed.toFixed(1) : '—'} GPUs
      </div>
      <div>
        per GPU: {base.toFixed(1)} Mtok × {eff.toFixed(2)} eff × {research.toFixed(2)} research × {params.toFixed(2)} params (
        {num(model.paramsB)}B) = {perGpu.toFixed(1)} Mtok/day
      </div>
    </div>
  );
}

function DeployControls({
  deployPrice,
  setDeployPrice,
  parsedDeployPrice,
  onDeploy,
}: {
  deployPrice: string;
  setDeployPrice: (value: string) => void;
  parsedDeployPrice: number;
  onDeploy: () => void;
}) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'end' }}>
      <label>
        <div className="dim">Deploy price</div>
        <input value={deployPrice} onChange={(event) => setDeployPrice(event.target.value)} type="number" min="0" />
      </label>
      <button className="btn-primary" disabled={!Number.isFinite(parsedDeployPrice) || parsedDeployPrice <= 0} onClick={onDeploy}>
        Deploy
      </button>
    </div>
  );
}

function MarketPulse({ modelId, lastDay }: { modelId: string; lastDay?: DayStats | null }) {
  const daily = lastDay?.models.find((model) => model.modelId === modelId);
  const factors = daily?.demandFactors;
  const epsilon = 1e-9;
  const chips: Array<{ label: string; className: string }> = [];

  if (factors) {
    if (factors.churn < 1 - epsilon) chips.push({ label: 'LOSING USERS — unmet demand', className: 'neg' });
    if (factors.capability > 1 + epsilon) chips.push({ label: 'CAPABILITY PULL', className: 'pos' });
    if (factors.capability < 1 - epsilon) chips.push({ label: 'BELOW THE BAR', className: 'neg' });
    if (factors.trust > 1 + epsilon) chips.push({ label: 'TRUST COMPOUNDING', className: 'pos' });
    if (factors.trust < 1 - epsilon) chips.push({ label: 'TRUST DRAG', className: 'neg' });
    if (factors.adoption !== undefined && factors.adoption > 1 + epsilon) chips.push({ label: 'RIDING ADOPTION', className: 'pos' });
  }

  if (daily) {
    const total = SEGMENT_KEYS.reduce((sum, segment) => sum + daily.demandBySegment[segment], 0);
    const favorite = SEGMENT_KEYS.find((segment) => total > 0 && daily.demandBySegment[segment] / total > 0.5);
    if (favorite) chips.push({ label: `${favorite.toUpperCase()} FAVORITE`, className: 'dim' });
  }

  if (chips.length === 0) chips.push({ label: 'STEADY', className: 'dim' });

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
      {chips.map((chip) => (
        <span key={chip.label} className={`chip ${chip.className}`}>
          {chip.label}
        </span>
      ))}
    </div>
  );
}

function ModelDemandMix({ model }: { model: ModelEntity }) {
  const topSegment = SEGMENT_KEYS.reduce((best, segment) =>
    (model.demandMix[segment] ?? 0) > (model.demandMix[best] ?? 0) ? segment : best,
  );
  const topShare = model.demandMix[topSegment] ?? 0;

  return (
    <div style={{ display: 'grid', gap: 6 }}>
      <div className="dim">MIX</div>
      <div className="bar" style={{ display: 'flex' }}>
        {SEGMENT_KEYS.map((segment) => {
          const share = Math.max(0, model.demandMix[segment] ?? 0);
          return (
            <div
              key={segment}
              title={`${segment}: ${(share * 100).toFixed(1)}%`}
              style={{ width: `${share * 100}%`, background: SEGMENT_COLORS[segment], height: '100%' }}
            />
          );
        })}
      </div>
      <div className="dim">strongest with {topSegment} ({(topShare * 100).toFixed(0)}%)</div>
      {model.segmentBias ? (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {SEGMENT_KEYS.flatMap((segment) => {
            const bias = model.segmentBias?.[segment];
            return bias && bias !== 1 ? (
              <span key={segment} className="chip pos">
                {segment} +{Math.round((bias - 1) * 100)}% (data)
              </span>
            ) : (
              []
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function TrainNewModel({ defaultName, idleNow }: { defaultName: string; idleNow: number }) {
  const { state, act } = useGame();
  const [name, setNameState] = useState(rememberedTrainForm.name || defaultName);
  const [targetGpuDays, setTargetGpuDaysState] = useState(rememberedTrainForm.targetGpuDays);
  const [reservedGpus, setReservedGpusState] = useState(rememberedTrainForm.reservedGpus);
  const [paramsB, setParamsBState] = useState<number>(rememberedTrainForm.paramsB);
  const [paramsSlider, setParamsSliderState] = useState(() => _sliderFromParams(rememberedTrainForm.paramsB));
  const [autoReserve, setAutoReserveState] = useState(rememberedTrainForm.autoReserve);
  const [posttrainGpuDays, setPosttrainGpuDaysState] = useState(rememberedTrainForm.posttrainGpuDays);
  const [rentForRun, setRentForRunState] = useState(rememberedTrainForm.rentForRun);
  const target = Number(targetGpuDays);
  const reserved = Number(reservedGpus);
  const posttrainBudget = Number(posttrainGpuDays);
  const parsedRentForRun = Number(rentForRun);
  const trainingRules = resolveRuleset(state).training;
  const paramsCapabilityDelta =
    SCALING_K *
    trainingRules.paramsCapabilityExponent *
    Math.log10(paramsB / trainingRules.referenceParamsB);
  const gpuCostMultiplier = paramsB / trainingRules.referenceParamsB;
  const trainingDataBiases = useMemo(() => _ownedSegmentBiasLabels(state.dataSources), [state.dataSources]);
  const projectedCapability = useMemo(
    () =>
      Number.isFinite(target)
        ? capabilityFromCompute(
            Math.max(0, target),
            state.research.multipliers.algoEfficiency,
            state.research.multipliers.dataQuality,
            paramsB,
            trainingRules,
          )
        : 0,
    [
      state.research.multipliers.algoEfficiency,
      state.research.multipliers.dataQuality,
      target,
      paramsB,
      trainingRules,
    ],
  );
  const duration =
    Number.isFinite(target) && Number.isFinite(reserved) && reserved > 0 ? Math.ceil(Math.max(0, target) / reserved) : Infinity;
  const setName = (value: string) => {
    rememberedTrainForm.name = value;
    setNameState(value);
  };
  const setTargetGpuDays = (value: string) => {
    rememberedTrainForm.targetGpuDays = value;
    setTargetGpuDaysState(value);
  };
  const setReservedGpus = (value: string) => {
    rememberedTrainForm.reservedGpus = value;
    setReservedGpusState(value);
  };
  const setRentForRun = (value: string) => {
    rememberedTrainForm.rentForRun = value;
    setRentForRunState(value);
  };
  const setParamsSlider = (value: number) => {
    setParamsSliderState(value);
    const nextParamsB = _paramsFromSlider(value);
    rememberedTrainForm.paramsB = nextParamsB;
    setParamsBState(nextParamsB);
  };
  const setAutoReserve = (value: boolean) => {
    rememberedTrainForm.autoReserve = value;
    setAutoReserveState(value);
  };
  const setPosttrainGpuDays = (value: string) => {
    rememberedTrainForm.posttrainGpuDays = value;
    setPosttrainGpuDaysState(value);
  };

  return (
    <section className="panel" data-guidance-section="train-new-model" tabIndex={-1}>
      <div className="panel-title">TRAIN NEW MODEL</div>
      <div style={{ display: 'grid', gap: 12 }}>
        <div className="params-slider-wrap">
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'baseline' }}>
            <span className="dim">Parameters</span>
            <span className="num">{paramsB}B</span>
          </div>
          <input
            className="params-slider"
            type="range"
            min={0}
            max={100}
            value={paramsSlider}
            onChange={(event) => setParamsSlider(Number(event.target.value))}
          />
          <div className="params-slider-ticks dim">
            <span>1B</span>
            <span>10B</span>
            <span>40B</span>
            <span>120B</span>
          </div>
        </div>
        <div className="dim">
          {num(paramsB)}B · {paramsCapabilityDelta >= 0 ? '+' : ''}
          {paramsCapabilityDelta.toFixed(1)} cap from the same compute · {gpuCostMultiplier.toFixed(1)}× GPUs per token served
        </div>
        {trainingDataBiases.length > 0 ? <div className="dim">training data favors: {trainingDataBiases.join(' · ')}</div> : null}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'end' }}>
          <label>
            <div className="dim">Name</div>
            <input value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <label>
            <div className="dim">Target GPU-days</div>
            <input value={targetGpuDays} onChange={(event) => setTargetGpuDays(event.target.value)} type="number" min="0" />
          </label>
          <button className={`chip ${autoReserve ? 'pos' : 'dim'}`} type="button" onClick={() => setAutoReserve(!autoReserve)}>
            AUTO
          </button>
          <label>
            <div className="dim">Reserved GPUs</div>
            <input
              value={reservedGpus}
              onChange={(event) => setReservedGpus(event.target.value)}
              type="number"
              min="0"
              disabled={autoReserve}
            />
          </label>
          {autoReserve ? <span className="dim">soaking idle GPUs</span> : null}
          <label>
            <div className="dim">Post-train budget (GPU-days)</div>
            <input
              value={posttrainGpuDays}
              onChange={(event) => setPosttrainGpuDays(event.target.value)}
              type="number"
              min="0"
            />
          </label>
          <span className="dim">chains automatically after pretraining</span>
          <label>
            <div className="dim">Rent for run</div>
            <input value={rentForRun} onChange={(event) => setRentForRun(event.target.value)} type="number" min="0" />
          </label>
          {Number.isFinite(parsedRentForRun) && parsedRentForRun > 0 ? (
            <span className="dim">{RENT_RELEASE_NOTE}</span>
          ) : null}
          <button
            className="btn-primary"
            data-guidance-control="start-pretrain"
            disabled={
              !name.trim() ||
              !Number.isFinite(target) ||
              !Number.isFinite(reserved) ||
              !Number.isFinite(parsedRentForRun) ||
              target <= 0 ||
              reserved < 0 ||
              parsedRentForRun < 0 ||
              (!autoReserve && reserved <= 0) ||
              !Number.isFinite(posttrainBudget) ||
              posttrainBudget < 0
            }
            onClick={() =>
              act({
                type: 'startPretrain',
                name: name.trim(),
                targetGpuDays: Math.max(0, target),
                reservedGpus: Math.max(0, reserved),
                paramsB,
                autoReserve,
                posttrainGpuDays: posttrainBudget > 0 ? posttrainBudget : undefined,
                ...(parsedRentForRun > 0 ? { rentGpusForRun: parsedRentForRun } : {}),
              })
            }
          >
            Start pretrain
          </button>
        </div>
        <div className="num" style={{ fontSize: 32 }}>
          {num(projectedCapability)}
        </div>
        <div className="dim">
          ≈ <span className="num">{Number.isFinite(duration) ? duration : '∞'}</span> days at{' '}
          <span className="num">{Number.isFinite(reserved) ? num(Math.max(0, reserved)) : '--'}</span> GPUs
        </div>
        <div className="dim">
          idle now <span className={`num ${Number.isFinite(reserved) && reserved > idleNow ? 'warn' : 'pos'}`}>{num(idleNow)}</span>
        </div>
      </div>
    </section>
  );
}

function DistillPanel() {
  const { state, act } = useGame();
  const view = distillPanelView({
    models: state.models,
    unlocked: state.research.unlocked,
    fundedDistillationUnlocked: isPlayerFundedDistillationUnlocked(state),
  });
  const sources = view.sources;
  const [sourceId, setSourceId] = useState(sources[0]?.id ?? '');
  const [name, setName] = useState('Distill-1');
  const source = sources.find((model) => model.id === sourceId);
  const projectedCapability = (source?.stats.capability ?? 0) * DISTILL_CAPABILITY_FACTOR;
  const targetGpuDays = (source?.investedPretrainCompute ?? 0) * DISTILL_COMPUTE_FRACTION;

  if (view.mode === 'hidden') return null;

  // Parked, not gone: the panel says so in one line and renders nothing the
  // player can operate. See constants.ts DISTILLATION_ENABLED.
  if (view.mode === 'disabled') {
    return (
      <section className="panel">
        <div className="panel-title">DISTILL</div>
        <div className="dim">{view.note}</div>
      </section>
    );
  }

  return (
    <section className="panel">
      <div className="panel-title">DISTILL</div>
      {view.empty ? (
        <div className="dim num">no source models available</div>
      ) : (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'end' }}>
          <label>
            <div className="dim">Source</div>
            <select value={sourceId} onChange={(event) => setSourceId(event.target.value)}>
              {sources.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <div className="dim">Name</div>
            <input value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <div className="num">cap {num(projectedCapability)}</div>
          <div className="num dim">target {num(targetGpuDays)} GPU-days</div>
          <div className="dim">student keeps 75% capability at ¼ the parameters — ¼ the serving cost</div>
          <button
            className="btn-primary"
            data-guidance-control="distill"
            disabled={!source || !name.trim()}
            onClick={() => source && act({ type: 'distill', sourceModelId: source.id, name: name.trim() })}
          >
            Distill
          </button>
        </div>
      )}
    </section>
  );
}
