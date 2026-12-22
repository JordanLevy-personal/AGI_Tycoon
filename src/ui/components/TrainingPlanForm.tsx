import type { TrainingPlanValidationResult } from '../../engine/training/contracts';
import { money } from '../format';
import {
  createStartPretrainAction,
  type ModelLaboratoryDraft,
  type ModelLaboratoryStartAction,
  type TrainingPlanFormView,
} from '../modelLaboratoryView';
import type { TrainingSharePlan } from '../trainingSharePlan';
import { TrainingShareField } from './TrainingShareField';

export type TrainingPlanFormChange =
  | { readonly field: 'modelName'; readonly value: string }
  | { readonly field: 'architectureId'; readonly value: string }
  | { readonly field: 'parameterCountB'; readonly value: number }
  | { readonly field: 'tokenBudgetB'; readonly value: number }
  | { readonly field: 'computeBudgetGpuDays'; readonly value: number }
  | { readonly field: 'corpusIds'; readonly value: readonly string[] }
  | {
      readonly field: 'corpusTokensB';
      readonly corpusId: string;
      readonly value: number;
    };

export interface TrainingPlanFormProps {
  readonly draft: ModelLaboratoryDraft;
  readonly validation: TrainingPlanValidationResult;
  readonly view: TrainingPlanFormView;
  readonly sharePlan: TrainingSharePlan;
  readonly onChange: (change: TrainingPlanFormChange) => void;
  readonly onShareChange: (sharePercent: number) => void;
  readonly onStart: (action: ModelLaboratoryStartAction) => void;
}

function numberValue(value: string): number {
  return value.trim() === '' ? Number.NaN : Number(value);
}

export function TrainingPlanForm({
  draft,
  validation,
  view,
  sharePlan,
  onChange,
  onShareChange,
  onStart,
}: TrainingPlanFormProps) {
  const selectedCorpusIds = view.dataset.slices.map((slice) => slice.corpusId);
  const feedbackId = 'model-lab-plan-feedback';
  const costQuote = view.costQuote;

  const start = () => {
    const action = createStartPretrainAction({ draft, validation });
    if (action) onStart(action);
  };

  return (
    <fieldset className="panel" aria-describedby={feedbackId}>
      <legend className="panel-title">TRAINING PLAN</legend>
      <div className="model-laboratory-form">
        <label htmlFor="model-lab-name">Model name</label>
        <input
          id="model-lab-name"
          value={view.modelName}
          aria-describedby={feedbackId}
          onChange={(event) =>
            onChange({ field: 'modelName', value: event.target.value })
          }
        />

        <label htmlFor="model-lab-architecture">Architecture</label>
        <select
          id="model-lab-architecture"
          value={view.selectedArchitectureId}
          aria-describedby={feedbackId}
          onChange={(event) =>
            onChange({ field: 'architectureId', value: event.target.value })
          }
        >
          {view.architectureOptions.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label} — {option.description}
            </option>
          ))}
        </select>

        <label htmlFor="model-lab-parameter-count">Parameters (billions)</label>
        <input
          id="model-lab-parameter-count"
          type="number"
          min={0}
          value={view.parameterCountB}
          aria-describedby={feedbackId}
          onChange={(event) =>
            onChange({
              field: 'parameterCountB',
              value: numberValue(event.target.value),
            })
          }
        />

        <label htmlFor="model-lab-token-budget">Training tokens (billions)</label>
        <input
          id="model-lab-token-budget"
          type="number"
          min={0}
          value={view.tokenBudgetB}
          aria-describedby={feedbackId}
          onChange={(event) =>
            onChange({
              field: 'tokenBudgetB',
              value: numberValue(event.target.value),
            })
          }
        />

        <label htmlFor="model-lab-compute-budget">Compute budget (GPU-days)</label>
        <input
          id="model-lab-compute-budget"
          type="number"
          min={0}
          value={view.computeBudgetGpuDays}
          aria-describedby={feedbackId}
          onChange={(event) =>
            onChange({
              field: 'computeBudgetGpuDays',
              value: numberValue(event.target.value),
            })
          }
        />

        <TrainingShareField sharePlan={sharePlan} onChange={onShareChange} />

        <section aria-label="Training cost quote">
          <div className="panel-title">ECONOMIC COST QUOTE</div>
          <div>
            Total economic cost:{' '}
            <span className="num warn">
              {money(costQuote.quote.totalEconomicCostUsd)}
            </span>
          </div>
          <div className="dim">
            Opportunity cost:{' '}
            <span className="num">
              {money(costQuote.quote.opportunityCostUsd)}
            </span>{' '}
            · replacement cost:{' '}
            <span className="num">
              {money(costQuote.quote.replacementCostUsd)}
            </span>
          </div>
          <div className="dim">
            Live rates: {money(
              costQuote.marketSnapshot.opportunityCostPerGpuDayUsd,
            )}
            /GPU-day of serving margin + {money(
              costQuote.marketSnapshot.replacementCostPerGpuDayUsd,
            )}
            /GPU-day to rent replacement compute.
          </div>
          <div className="dim">
            This decision quote does not book cash or reserve compute.
          </div>
        </section>

        <label htmlFor="model-lab-dataset">Dataset (owned corpora)</label>
        <select
          id="model-lab-dataset"
          multiple
          value={selectedCorpusIds}
          aria-describedby={feedbackId}
          onChange={(event) =>
            onChange({
              field: 'corpusIds',
              value: Array.from(event.currentTarget.selectedOptions, (option) =>
                option.value,
              ),
            })
          }
        >
          {view.ownedCorpusOptions.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label} — up to {option.availableTokensB}B tokens
            </option>
          ))}
        </select>

        {view.dataset.slices.map((slice) => {
          const inputId = `model-lab-dataset-${slice.corpusId}`;
          const option = view.ownedCorpusOptions.find(
            (candidate) => candidate.id === slice.corpusId,
          );
          return (
            <div key={slice.corpusId}>
              <label htmlFor={inputId}>
                {option?.label ?? slice.corpusId} tokens (billions)
              </label>
              <input
                id={inputId}
                type="number"
                min={0}
                max={option?.availableTokensB}
                value={slice.tokensB}
                aria-describedby={feedbackId}
                onChange={(event) =>
                  onChange({
                    field: 'corpusTokensB',
                    corpusId: slice.corpusId,
                    value: numberValue(event.target.value),
                  })
                }
              />
            </div>
          );
        })}

        <div className="model-laboratory-scroll">
          <table className="data-table">
            <caption>PROJECTED BENCHMARK RANGE</caption>
            <thead>
              <tr>
                <th>BENCHMARK</th>
                <th className="num">P10</th>
                <th className="num">P50</th>
                <th className="num">P90</th>
              </tr>
            </thead>
            <tbody>
              {view.projection.benchmarks.map((benchmark) => (
                <tr key={benchmark.id}>
                  <th scope="row">{benchmark.id}</th>
                  <td className="num">{benchmark.p10}</td>
                  <td className="num">{benchmark.p50}</td>
                  <td className="num">{benchmark.p90}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="dim">
          Confidence: {Math.round(view.projection.confidence * 100)}%
        </div>
        <ul>
          {view.projection.reasons.map((reason) => (
            <li key={reason.code}>{reason.message}</li>
          ))}
        </ul>

        <section aria-label="Compute-optimal guidance">
          <div>
            Recommended parameters:{' '}
            <span className="num">
              {view.guidance.recommendedParameterCountB}B
            </span>{' '}
            ({view.guidance.parameterStatus})
          </div>
          <div>
            Recommended tokens:{' '}
            <span className="num">
              {view.guidance.recommendedTokenBudgetB}B
            </span>{' '}
            ({view.guidance.tokenStatus})
          </div>
          <ul>
            {view.guidance.reasons.map((reason) => (
              <li key={reason.code}>{reason.message}</li>
            ))}
          </ul>
        </section>

        <div id={feedbackId} aria-live="polite">
          {view.validationReasons.map((reason) => (
            <div className="warn" key={`${reason.code}:${reason.path}`}>
              {reason.message}
            </div>
          ))}
        </div>

        <button
          className="btn-primary"
          type="button"
          disabled={!view.canStart}
          aria-describedby={feedbackId}
          onClick={start}
        >
          Start pretrain
        </button>
      </div>
    </fieldset>
  );
}
