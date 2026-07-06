import { useMemo, useState } from 'react';
import {
  DISTILL_CAPABILITY_FACTOR,
  DISTILL_COMPUTE_FRACTION,
  PARAMS_CAPABILITY_EXPONENT,
  REFERENCE_PARAMS_B,
  SCALING_K,
} from '../../engine/constants';
import { capabilityFromCompute, posttrainCeiling } from '../../engine/_scaling';
import type { ModelEntity, ModelStatus } from '../../engine/types';
import { money, num, tokens } from '../format';
import { useGame } from '../store';

const STATUS_CLASS: Record<ModelStatus, string> = {
  training: 'warn',
  serving: 'pos',
  openWeights: 'pos',
  ready: 'dim',
  deprecated: 'neg',
};

const PARAM_OPTIONS = [3, 10, 40, 120] as const;

export function ModelsTab() {
  const { state, lastDay } = useGame();
  const visibleModels = state.models.filter((model) => model.status !== 'training');
  const [selectedId, setSelectedId] = useState<string | undefined>();
  const selected = visibleModels.find((model) => model.id === selectedId);
  const nextName = `Model-${state.models.length + state.trainingRuns.length + 1}`;
  const fallbackReserved = state.trainingRuns.reduce((sum, run) => sum + run.reservedGpus, 0);
  const freeGpus = lastDay?.freeGpus ?? Math.max(0, state.company.gpus - fallbackReserved);
  const dailyByModel = new Map((lastDay?.models ?? []).map((modelStats) => [modelStats.modelId, modelStats]));

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <section className="panel">
        <div className="panel-title">PORTFOLIO</div>
        {visibleModels.length === 0 ? (
          <div className="dim num">no deployed or ready models</div>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th>NAME</th>
                <th>STATUS</th>
                <th className="num">PARAMS</th>
                <th className="num">CAPABILITY</th>
                <th className="num">EFF</th>
                <th className="num">PRICE $/1M</th>
                <th className="num">DEMAND BASE</th>
                <th className="num">REV/D</th>
                <th className="num">COST/D</th>
                <th className="num">MARGIN/D</th>
                <th className="num">LIFETIME REV</th>
              </tr>
            </thead>
            <tbody>
              {visibleModels.map((model) => {
                const daily = dailyByModel.get(model.id);
                const margin = daily ? daily.revenue - daily.cost : undefined;
                const selectedStyle =
                  model.id === selectedId
                    ? { outline: '1px solid #5ccfe6', background: 'rgba(92,207,230,0.08)', cursor: 'pointer' }
                    : { cursor: 'pointer' };

                return (
                  <tr key={model.id} onClick={() => setSelectedId(model.id)} style={selectedStyle}>
                    <td>{model.name}</td>
                    <td>
                      <span className={`chip ${STATUS_CLASS[model.status]}`}>{model.status}</span>
                    </td>
                    <td className="num">{num(model.paramsB)}B</td>
                    <td className="num">{num(model.stats.capability)}</td>
                    <td className="num">{num(model.stats.efficiency)}</td>
                    <td className="num">{money(model.price)}</td>
                    <td className="num">{tokens(model.demandBase)}</td>
                    <td className="num">{daily ? money(daily.revenue) : '--'}</td>
                    <td className="num">{daily ? money(daily.cost) : '--'}</td>
                    <td className={`num ${margin === undefined ? 'dim' : margin >= 0 ? 'pos' : 'neg'}`}>
                      {margin === undefined ? '--' : money(margin)}
                    </td>
                    <td className="num">{money(model.lifetime.revenue)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      <ModelControls model={selected} />

      <TrainNewModel defaultName={nextName} freeGpus={freeGpus} />

      {state.research.unlocked.includes('distillation') ? <DistillPanel /> : null}
    </div>
  );
}

function ModelControls({ model }: { model?: ModelEntity }) {
  const { state, act } = useGame();
  const [price, setPrice] = useState(String(model?.price ?? 10));
  const [postReservedGpus, setPostReservedGpus] = useState('10');
  const [postTargetGpuDays, setPostTargetGpuDays] = useState('100');
  const [deployPrice, setDeployPrice] = useState(String(model?.price || 10));
  const [confirmDeprecate, setConfirmDeprecate] = useState(false);

  const parsedPrice = Number(price);
  const parsedPostReservedGpus = Number(postReservedGpus);
  const parsedPostTargetGpuDays = Number(postTargetGpuDays);
  const parsedDeployPrice = Number(deployPrice);
  const disabled = !model;
  const canOperate = !!model && model.status !== 'deprecated' && model.status !== 'training';
  const ceiling = model ? posttrainCeiling(model.baseCapability, state.research.multipliers.postTrainHeadroom) : 0;
  const postDays =
    Number.isFinite(parsedPostTargetGpuDays) && Number.isFinite(parsedPostReservedGpus) && parsedPostReservedGpus > 0
      ? Math.ceil(Math.max(0, parsedPostTargetGpuDays) / parsedPostReservedGpus)
      : Infinity;

  return (
    <section className="panel">
      <div className="panel-title">
        {model ? `${model.name} · ${num(model.paramsB)}B · CAP ${num(model.stats.capability)}` : 'SELECT A MODEL'}
      </div>
      <div style={{ display: 'grid', gap: 12 }}>
        <div className="dim">
          {model
            ? `CAP ${num(model.stats.capability)} -> ceiling ${ceiling.toFixed(1)} · ≈ ${
                Number.isFinite(postDays) ? postDays : '∞'
              } days at ${Number.isFinite(parsedPostReservedGpus) ? num(Math.max(0, parsedPostReservedGpus)) : '--'} GPUs`
            : 'Select a model row to reprice, post-train, deploy, deprecate, or release weights.'}
        </div>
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

        {model?.status === 'serving' ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            <button className="btn" onClick={() => act({ type: 'releaseOpenWeights', modelId: model.id })}>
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

        {canOperate ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'end' }}>
            <label>
              <div className="dim">Reserved GPUs</div>
              <input
                value={postReservedGpus}
                onChange={(event) => setPostReservedGpus(event.target.value)}
                type="number"
                min="0"
              />
            </label>
            <label>
              <div className="dim">Target GPU-days</div>
              <input
                value={postTargetGpuDays}
                onChange={(event) => setPostTargetGpuDays(event.target.value)}
                type="number"
                min="0"
              />
            </label>
            <button
              className="btn"
              disabled={
                !Number.isFinite(parsedPostReservedGpus) ||
                !Number.isFinite(parsedPostTargetGpuDays) ||
                parsedPostReservedGpus <= 0 ||
                parsedPostTargetGpuDays <= 0
              }
              onClick={() =>
                model &&
                act({
                  type: 'startPosttrain',
                  modelId: model.id,
                  reservedGpus: Math.max(0, parsedPostReservedGpus),
                  targetGpuDays: Math.max(0, parsedPostTargetGpuDays),
                })
              }
            >
              Post-train
            </button>
          </div>
        ) : null}

        {model?.status === 'ready' ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'end' }}>
            <label>
              <div className="dim">Deploy price</div>
              <input value={deployPrice} onChange={(event) => setDeployPrice(event.target.value)} type="number" min="0" />
            </label>
            <button
              className="btn-primary"
              disabled={!Number.isFinite(parsedDeployPrice) || parsedDeployPrice <= 0}
              onClick={() =>
                act({
                  type: 'deploy',
                  modelId: model.id,
                  price: Math.max(0, parsedDeployPrice),
                })
              }
            >
              Deploy
            </button>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function TrainNewModel({ defaultName, freeGpus }: { defaultName: string; freeGpus: number }) {
  const { state, act } = useGame();
  const [name, setName] = useState(defaultName);
  const [targetGpuDays, setTargetGpuDays] = useState('1000');
  const [reservedGpus, setReservedGpus] = useState('50');
  const [paramsB, setParamsB] = useState<number>(REFERENCE_PARAMS_B);
  const target = Number(targetGpuDays);
  const reserved = Number(reservedGpus);
  const paramsCapabilityDelta = SCALING_K * PARAMS_CAPABILITY_EXPONENT * Math.log10(paramsB / REFERENCE_PARAMS_B);
  const gpuCostMultiplier = paramsB / REFERENCE_PARAMS_B;
  const projectedCapability = useMemo(
    () =>
      Number.isFinite(target)
        ? capabilityFromCompute(
            Math.max(0, target),
            state.research.multipliers.algoEfficiency,
            state.research.multipliers.dataQuality,
            paramsB,
          )
        : 0,
    [state.research.multipliers.algoEfficiency, state.research.multipliers.dataQuality, target, paramsB],
  );
  const duration =
    Number.isFinite(target) && Number.isFinite(reserved) && reserved > 0 ? Math.ceil(Math.max(0, target) / reserved) : Infinity;

  return (
    <section className="panel">
      <div className="panel-title">TRAIN NEW MODEL</div>
      <div style={{ display: 'grid', gap: 12 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {PARAM_OPTIONS.map((option) => (
            <button
              key={option}
              className={`chip ${paramsB === option ? 'pos' : ''}`}
              type="button"
              onClick={() => setParamsB(option)}
            >
              {option}B
            </button>
          ))}
        </div>
        <div className="dim">
          {num(paramsB)}B · {paramsCapabilityDelta >= 0 ? '+' : ''}
          {paramsCapabilityDelta.toFixed(1)} cap from the same compute · {gpuCostMultiplier.toFixed(1)}× GPUs per token served
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'end' }}>
          <label>
            <div className="dim">Name</div>
            <input value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <label>
            <div className="dim">Target GPU-days</div>
            <input value={targetGpuDays} onChange={(event) => setTargetGpuDays(event.target.value)} type="number" min="0" />
          </label>
          <label>
            <div className="dim">Reserved GPUs</div>
            <input value={reservedGpus} onChange={(event) => setReservedGpus(event.target.value)} type="number" min="0" />
          </label>
          <button
            className="btn-primary"
            disabled={!name.trim() || !Number.isFinite(target) || !Number.isFinite(reserved) || target <= 0 || reserved <= 0}
            onClick={() =>
              act({
                type: 'startPretrain',
                name: name.trim(),
                targetGpuDays: Math.max(0, target),
                reservedGpus: Math.max(0, reserved),
                paramsB,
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
          free GPUs now <span className={`num ${Number.isFinite(reserved) && reserved > freeGpus ? 'warn' : 'pos'}`}>{num(freeGpus)}</span>
        </div>
      </div>
    </section>
  );
}

function DistillPanel() {
  const { state, act } = useGame();
  const sources = state.models.filter((model) => ['serving', 'openWeights', 'ready'].includes(model.status));
  const [sourceId, setSourceId] = useState(sources[0]?.id ?? '');
  const [name, setName] = useState('Distill-1');
  const source = sources.find((model) => model.id === sourceId);
  const projectedCapability = (source?.stats.capability ?? 0) * DISTILL_CAPABILITY_FACTOR;
  const targetGpuDays = (source?.investedPretrainCompute ?? 0) * DISTILL_COMPUTE_FRACTION;

  return (
    <section className="panel">
      <div className="panel-title">DISTILL</div>
      {sources.length === 0 ? (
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
          <button className="btn-primary" disabled={!source || !name.trim()} onClick={() => source && act({ type: 'distill', sourceModelId: source.id, name: name.trim() })}>
            Distill
          </button>
        </div>
      )}
    </section>
  );
}
