import { useMemo, useState } from 'react';
import { DISTILL_CAPABILITY_FACTOR, DISTILL_COMPUTE_FRACTION } from '../../engine/constants';
import { capabilityFromCompute } from '../../engine/_scaling';
import type { ModelEntity, ModelStatus, PlayerAction } from '../../engine/types';
import { money, num, tokens } from '../format';
import { useGame } from '../store';

const STATUS_CLASS: Record<ModelStatus, string> = {
  training: 'warn',
  serving: 'pos',
  openWeights: 'pos',
  ready: 'dim',
  deprecated: 'neg',
};

export function ModelsTab() {
  const { state, lastDay } = useGame();
  const visibleModels = state.models.filter((model) => model.status !== 'training');
  const [selectedId, setSelectedId] = useState<string | undefined>(visibleModels[0]?.id);
  const selected = visibleModels.find((model) => model.id === selectedId) ?? visibleModels[0];
  const nextName = `Model-${state.models.length + state.trainingRuns.length + 1}`;
  const fallbackReserved = state.trainingRuns.reduce((sum, run) => sum + run.reservedGpus, 0);
  const freeGpus = lastDay?.freeGpus ?? Math.max(0, state.company.gpus - fallbackReserved);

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
                <th className="num">CAPABILITY</th>
                <th className="num">EFF</th>
                <th className="num">PRICE $/1M</th>
                <th className="num">DEMAND BASE</th>
                <th className="num">LIFETIME REV</th>
              </tr>
            </thead>
            <tbody>
              {visibleModels.map((model) => (
                <tr key={model.id} onClick={() => setSelectedId(model.id)} style={{ cursor: 'pointer' }}>
                  <td>{model.name}</td>
                  <td>
                    <span className={`chip ${STATUS_CLASS[model.status]}`}>{model.status}</span>
                  </td>
                  <td className="num">{num(model.stats.capability)}</td>
                  <td className="num">{num(model.stats.efficiency)}</td>
                  <td className="num">{money(model.price)}</td>
                  <td className="num">{tokens(model.demandBase)}</td>
                  <td className="num">{money(model.lifetime.revenue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {selected ? <ModelControls model={selected} /> : null}

      <TrainNewModel defaultName={nextName} freeGpus={freeGpus} />

      {state.research.unlocked.includes('distillation') ? <DistillPanel /> : null}
    </div>
  );
}

function ModelControls({ model }: { model: ModelEntity }) {
  const { pendingActions, queueAction } = useGame();
  const [price, setPrice] = useState(String(model.price));
  const [postReservedGpus, setPostReservedGpus] = useState('10');
  const [postTargetGpuDays, setPostTargetGpuDays] = useState('100');
  const [deployPrice, setDeployPrice] = useState(String(model.price || 10));
  const [confirmDeprecate, setConfirmDeprecate] = useState(false);

  const hasQueued = pendingActions.some((action: PlayerAction) => 'modelId' in action && action.modelId === model.id);
  const parsedPrice = Number(price);
  const parsedPostReservedGpus = Number(postReservedGpus);
  const parsedPostTargetGpuDays = Number(postTargetGpuDays);
  const parsedDeployPrice = Number(deployPrice);
  const canOperate = model.status !== 'deprecated' && model.status !== 'training';

  return (
    <section className="panel">
      <div className="panel-title">
        MODEL CONTROL {hasQueued ? <span className="chip dim">queued — applies next day</span> : null}
      </div>
      <div style={{ display: 'grid', gap: 12 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'end' }}>
          <label>
            <div className="dim">Price</div>
            <input value={price} onChange={(event) => setPrice(event.target.value)} type="number" min="0" />
          </label>
          <button
            className="btn"
            disabled={!Number.isFinite(parsedPrice) || parsedPrice < 0}
            onClick={() => queueAction({ type: 'setPrice', modelId: model.id, price: Math.max(0, parsedPrice) })}
          >
            Reprice
          </button>
        </div>

        {model.status === 'serving' ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            <button className="btn" onClick={() => queueAction({ type: 'releaseOpenWeights', modelId: model.id })}>
              Release open weights
            </button>
            {confirmDeprecate ? (
              <>
                <span className="warn">Deprecation queues for next day.</span>
                <button className="btn-danger" onClick={() => queueAction({ type: 'deprecate', modelId: model.id })}>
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
                queueAction({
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

        {model.status === 'ready' ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'end' }}>
            <label>
              <div className="dim">Deploy price</div>
              <input value={deployPrice} onChange={(event) => setDeployPrice(event.target.value)} type="number" min="0" />
            </label>
            <button
              className="btn-primary"
              disabled={!Number.isFinite(parsedDeployPrice) || parsedDeployPrice <= 0}
              onClick={() =>
                queueAction({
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
  const { state, pendingActions, queueAction } = useGame();
  const [name, setName] = useState(defaultName);
  const [targetGpuDays, setTargetGpuDays] = useState('1000');
  const [reservedGpus, setReservedGpus] = useState('50');
  const target = Number(targetGpuDays);
  const reserved = Number(reservedGpus);
  const queuedPretrain = pendingActions.some((action: PlayerAction) => action.type === 'startPretrain');
  const projectedCapability = useMemo(
    () =>
      Number.isFinite(target)
        ? capabilityFromCompute(
            Math.max(0, target),
            state.research.multipliers.algoEfficiency,
            state.research.multipliers.dataQuality,
          )
        : 0,
    [state.research.multipliers.algoEfficiency, state.research.multipliers.dataQuality, target],
  );
  const duration = Number.isFinite(target) && Number.isFinite(reserved) && reserved > 0 ? Math.ceil(Math.max(0, target) / reserved) : Infinity;

  return (
    <section className="panel">
      <div className="panel-title">TRAIN NEW MODEL</div>
      <div style={{ display: 'grid', gap: 12 }}>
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
              queueAction({
                type: 'startPretrain',
                name: name.trim(),
                targetGpuDays: Math.max(0, target),
                reservedGpus: Math.max(0, reserved),
              })
            }
          >
            Queue pretrain
          </button>
          {queuedPretrain ? <span className="chip dim">queued — applies next day</span> : null}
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
  const { state, pendingActions, queueAction } = useGame();
  const sources = state.models.filter((model) => ['serving', 'openWeights', 'ready'].includes(model.status));
  const [sourceId, setSourceId] = useState(sources[0]?.id ?? '');
  const [name, setName] = useState('Distill-1');
  const source = sources.find((model) => model.id === sourceId);
  const projectedCapability = (source?.stats.capability ?? 0) * DISTILL_CAPABILITY_FACTOR;
  const targetGpuDays = (source?.investedPretrainCompute ?? 0) * DISTILL_COMPUTE_FRACTION;
  const queuedDistill = pendingActions.some((action: PlayerAction) => action.type === 'distill');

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
          <button
            className="btn-primary"
            disabled={!source || !name.trim()}
            onClick={() => source && queueAction({ type: 'distill', sourceModelId: source.id, name: name.trim() })}
          >
            Distill
          </button>
          {queuedDistill ? <span className="chip dim">queued — applies next day</span> : null}
        </div>
      )}
    </section>
  );
}
