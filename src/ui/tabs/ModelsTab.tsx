import { useMemo, useState } from 'react';
import { DISTILL_CAPABILITY_FACTOR, DISTILL_COMPUTE_FRACTION } from '../../engine/constants';
import { capabilityFromCompute } from '../../engine/_scaling';
import type { ModelEntity, ModelStatus } from '../../engine/types';
import { money, num, tokens } from '../format';
import { committedCompute, useGame } from '../store';

const STATUS_CLASS: Record<ModelStatus, string> = {
  training: 'warn',
  serving: 'pos',
  openWeights: 'pos',
  ready: 'dim',
  deprecated: 'neg',
};

export function ModelsTab() {
  const { state, pendingActions } = useGame();
  const visibleModels = state.models.filter((model) => model.status !== 'training');
  const [selectedId, setSelectedId] = useState<string | undefined>(visibleModels[0]?.id);
  const selected = visibleModels.find((model) => model.id === selectedId) ?? visibleModels[0];
  const nextName = `Model-${state.models.length + state.trainingRuns.length + 1}`;
  const committed = committedCompute(state, pendingActions);
  const used = committed.serving + committed.training + committed.research + committed.queued;
  const freeCapacity = Math.max(0, committed.capacity - used);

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
                <th className="num">ALLOC</th>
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
                  <td className="num">{num(model.allocatedCompute)}</td>
                  <td className="num">{tokens(model.demandBase)}</td>
                  <td className="num">{money(model.lifetime.revenue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {selected ? <ModelControls model={selected} /> : null}

      <TrainNewModel defaultName={nextName} freeCapacity={freeCapacity} />

      {state.research.unlocked.includes('distillation') ? <DistillPanel /> : null}

      <section className="panel">
        <div className="panel-title">TRAINING RUNS</div>
        {state.trainingRuns.length === 0 ? (
          <div className="dim num">no active training runs</div>
        ) : (
          <div style={{ display: 'grid', gap: 12 }}>
            {state.trainingRuns.map((run) => {
              const progress = run.targetCompute > 0 ? run.investedCompute / run.targetCompute : 0;
              const remaining = Math.max(0, run.targetCompute - run.investedCompute);
              const eta = run.computePerQuarter > 0 ? Math.ceil(remaining / run.computePerQuarter) : Infinity;
              const model = state.models.find((candidate) => candidate.id === run.modelId);
              return (
                <div key={run.id}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                    <span>
                      {model?.name ?? run.modelId} <span className="chip warn">{run.kind}</span>
                    </span>
                    <span className="num dim">ETA {Number.isFinite(eta) ? eta : '--'}Q</span>
                  </div>
                  <div className="bar">
                    <div className="bar-fill" style={{ width: `${Math.min(100, progress * 100)}%` }} />
                  </div>
                  <div className="num dim">
                    {num(run.investedCompute)} / {num(run.targetCompute)}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

function ModelControls({ model }: { model: ModelEntity }) {
  const { pendingActions, queueAction } = useGame();
  const [price, setPrice] = useState(String(model.price));
  const [allocation, setAllocation] = useState(String(model.allocatedCompute));
  const [postCompute, setPostCompute] = useState('10');
  const [postTarget, setPostTarget] = useState('100');
  const [deployPrice, setDeployPrice] = useState(String(model.price || 10));
  const [deployAllocation, setDeployAllocation] = useState(String(model.allocatedCompute || 10));
  const [confirmDeprecate, setConfirmDeprecate] = useState(false);

  const hasQueued = pendingActions.some((action) => 'modelId' in action && action.modelId === model.id);
  const parsedPrice = Number(price);
  const parsedAllocation = Number(allocation);
  const parsedPostCompute = Number(postCompute);
  const parsedPostTarget = Number(postTarget);
  const parsedDeployPrice = Number(deployPrice);
  const parsedDeployAllocation = Number(deployAllocation);
  const canOperate = model.status !== 'deprecated' && model.status !== 'training';

  return (
    <section className="panel">
      <div className="panel-title">
        MODEL CONTROL {hasQueued ? <span className="chip dim">queued</span> : null}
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
          <label>
            <div className="dim">Allocation</div>
            <input value={allocation} onChange={(event) => setAllocation(event.target.value)} type="number" min="0" />
          </label>
          <button
            className="btn"
            disabled={!Number.isFinite(parsedAllocation) || parsedAllocation < 0}
            onClick={() =>
              queueAction({ type: 'setAllocation', modelId: model.id, allocatedCompute: Math.max(0, parsedAllocation) })
            }
          >
            Reallocate
          </button>
        </div>

        {model.status === 'serving' ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            <button className="btn" onClick={() => queueAction({ type: 'releaseOpenWeights', modelId: model.id })}>
              Release open weights
            </button>
            {confirmDeprecate ? (
              <>
                <span className="warn">Deprecation queues for quarter end.</span>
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
              <div className="dim">Post-train compute/Q</div>
              <input value={postCompute} onChange={(event) => setPostCompute(event.target.value)} type="number" min="0" />
            </label>
            <label>
              <div className="dim">Target compute</div>
              <input value={postTarget} onChange={(event) => setPostTarget(event.target.value)} type="number" min="0" />
            </label>
            <button
              className="btn"
              disabled={
                !Number.isFinite(parsedPostCompute) ||
                !Number.isFinite(parsedPostTarget) ||
                parsedPostCompute <= 0 ||
                parsedPostTarget <= 0
              }
              onClick={() =>
                queueAction({
                  type: 'startPosttrain',
                  modelId: model.id,
                  computePerQuarter: Math.max(0, parsedPostCompute),
                  targetCompute: Math.max(0, parsedPostTarget),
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
            <label>
              <div className="dim">Deploy allocation</div>
              <input
                value={deployAllocation}
                onChange={(event) => setDeployAllocation(event.target.value)}
                type="number"
                min="0"
              />
            </label>
            <button
              className="btn-primary"
              disabled={
                !Number.isFinite(parsedDeployPrice) ||
                !Number.isFinite(parsedDeployAllocation) ||
                parsedDeployPrice <= 0 ||
                parsedDeployAllocation <= 0
              }
              onClick={() =>
                queueAction({
                  type: 'deploy',
                  modelId: model.id,
                  price: Math.max(0, parsedDeployPrice),
                  allocatedCompute: Math.max(0, parsedDeployAllocation),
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

function TrainNewModel({ defaultName, freeCapacity }: { defaultName: string; freeCapacity: number }) {
  const { state, queueAction } = useGame();
  const [name, setName] = useState(defaultName);
  const [targetCompute, setTargetCompute] = useState('1000');
  const [computePerQuarter, setComputePerQuarter] = useState('50');
  const target = Number(targetCompute);
  const perQuarter = Number(computePerQuarter);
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
            <div className="dim">Target compute</div>
            <input value={targetCompute} onChange={(event) => setTargetCompute(event.target.value)} type="number" min="0" />
          </label>
          <label>
            <div className="dim">Compute/Q</div>
            <input
              value={computePerQuarter}
              onChange={(event) => setComputePerQuarter(event.target.value)}
              type="number"
              min="0"
            />
          </label>
          <button
            className="btn-primary"
            disabled={!name.trim() || !Number.isFinite(target) || !Number.isFinite(perQuarter) || target <= 0 || perQuarter <= 0}
            onClick={() =>
              queueAction({
                type: 'startPretrain',
                name: name.trim(),
                targetCompute: Math.max(0, target),
                computePerQuarter: Math.max(0, perQuarter),
              })
            }
          >
            Queue pretrain
          </button>
        </div>
        <div className="num" style={{ fontSize: 32 }}>
          {num(projectedCapability)}
        </div>
        <div className="dim">
          compute/qtr <span className="num">{Number.isFinite(perQuarter) ? num(perQuarter) : '--'}</span> vs free capacity{' '}
          <span className={`num ${perQuarter > freeCapacity ? 'warn' : 'pos'}`}>{num(freeCapacity)}</span>
        </div>
      </div>
    </section>
  );
}

function DistillPanel() {
  const { state, queueAction } = useGame();
  const sources = state.models.filter((model) => ['serving', 'openWeights', 'ready'].includes(model.status));
  const [sourceId, setSourceId] = useState(sources[0]?.id ?? '');
  const [name, setName] = useState('Distill-1');
  const source = sources.find((model) => model.id === sourceId);
  const projectedCapability = (source?.stats.capability ?? 0) * DISTILL_CAPABILITY_FACTOR;
  const targetCompute = (source?.investedPretrainCompute ?? 0) * DISTILL_COMPUTE_FRACTION;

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
          <div className="num dim">target {num(targetCompute)}</div>
          <button
            className="btn-primary"
            disabled={!source || !name.trim()}
            onClick={() => source && queueAction({ type: 'distill', sourceModelId: source.id, name: name.trim() })}
          >
            Distill
          </button>
        </div>
      )}
    </section>
  );
}
