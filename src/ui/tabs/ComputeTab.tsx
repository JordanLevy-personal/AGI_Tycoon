import { useState } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { DAYS_PER_QUARTER, GPU_OPEX_PER_QUARTER } from '../../engine/constants';
import { TECH_TREE } from '../../engine/data/techTree';
import type { PlayerAction } from '../../engine/types';
import { money, num, pct, tokens } from '../format';
import { GpuMarketChart } from '../components/GpuMarketChart';
import { LabLink } from '../components/LabProfile';
import { buildPendingOrders } from '../fleetOrders';
import { useGame } from '../store';

const COLORS = {
  green: '#3ddc84',
  red: '#ff5c5c',
  amber: '#ffb454',
  cyan: '#5ccfe6',
  grid: '#1d2635',
  dim: '#6b7a90',
  rented: '#d975d0',
};

export function ComputeTab() {
  const state = useGame((store) => store.state);
  const lastDay = useGame((store) => store.lastDay);
  const dailySeries = useGame((store) => store.dailySeries);
  const act = useGame((store) => store.act);
  const [gpuCount, setGpuCount] = useState('10');
  const [rentCount, setRentCount] = useState(() => String(state.company.rentedGpus));
  const parsedGpuCount = Number(gpuCount);
  const parsedRentCount = Number(rentCount);
  const fallbackReserved = state.trainingRuns.reduce((sum, run) => sum + Math.max(0, run.reservedGpus), 0);
  const reserved = lastDay?.reservedGpus ?? fallbackReserved;
  const serving = lastDay?.gpusServing ?? 0;
  const rented = state.company.rentedGpus;
  const fleet = state.company.gpus + rented;
  const idle = Math.max(0, fleet - reserved - serving);
  const totalForBar = Math.max(fleet, reserved + serving + idle, 1);
  const degradation = lastDay?.degradation ?? 0;
  const currentAbsoluteDay = (state.quarter - 1) * DAYS_PER_QUARTER + state.dayOfQuarter;
  // Every number in this panel comes off the one shared compute market, so it
  // moves every day as the other four labs buy and rent against the same shelf.
  const gpuMarket = state.gpuMarket;
  const orderCost = Number.isFinite(parsedGpuCount) ? Math.max(0, parsedGpuCount) * gpuMarket.pricePerGpu : 0;
  const throughputMultiplier = state.research.multipliers.inferenceThroughput;
  const throughputNodes = TECH_TREE.filter(
    (node) =>
      state.research.unlocked.includes(node.id) &&
      node.effects.some((effect) => effect.kind !== 'unlock' && effect.target === 'inferenceThroughput'),
  ).map((node) => node.name);

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <section className="panel">
        <div className="panel-title">GPU POOL</div>
        <div className="num" style={{ fontSize: 44 }}>
          {num(fleet)} GPUs
        </div>
        <div className="bar" style={{ display: 'flex' }}>
          <div style={{ width: `${(reserved / totalForBar) * 100}%`, background: COLORS.amber, height: '100%' }} />
          <div style={{ width: `${(serving / totalForBar) * 100}%`, background: COLORS.green, height: '100%' }} />
          <div style={{ width: `${(idle / totalForBar) * 100}%`, background: COLORS.dim, height: '100%' }} />
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
          <span className="num" style={{ color: COLORS.amber }}>
            training {num(Math.round(reserved))}
          </span>
          <span className="num" style={{ color: COLORS.green }}>
            serving {num(Math.round(serving))}
          </span>
          <span className="num dim">idle {num(Math.round(idle))}</span>
          {rented > 0 ? (
            <span className="num" style={{ color: COLORS.rented }}>
              (+{num(rented)} rented)
            </span>
          ) : null}
        </div>
        <div className="dim">
          {throughputMultiplier.toFixed(2)}× tokens per GPU from research
          {throughputMultiplier > 1 && throughputNodes.length > 0 ? ` (${throughputNodes.join(', ')})` : ''}
        </div>
      </section>

      <section className="panel">
        <div className="panel-title">TRAINING RUNS</div>
        {state.trainingRuns.length === 0 ? (
          <div className="dim num">no active training runs</div>
        ) : (
          <div style={{ display: 'grid', gap: 12 }}>
            {state.trainingRuns.map((run) => {
              const model = state.models.find((candidate) => candidate.id === run.modelId);
              const progress = run.targetGpuDays > 0 ? run.investedGpuDays / run.targetGpuDays : 0;
              const remaining = Math.max(0, run.targetGpuDays - run.investedGpuDays);
              const eta = run.reservedGpus > 0 ? Math.ceil(remaining / run.reservedGpus) : Infinity;

              return (
                <TrainingRunRow
                  key={run.id}
                  runId={run.id}
                  modelName={model?.name ?? run.modelId}
                  kind={run.kind}
                  progress={progress}
                  invested={run.investedGpuDays}
                  target={run.targetGpuDays}
                  reservedGpus={run.reservedGpus}
                  autoReserve={!!run.autoReserve}
                  eta={eta}
                  act={act}
                />
              );
            })}
          </div>
        )}
      </section>

      <section className="panel">
        <div className="panel-title">GPU MARKET</div>
        <div className="num" style={{ fontSize: 36 }}>
          {money(gpuMarket.pricePerGpu)} /GPU
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
          <span className="num">ON THE SHELF: {num(Math.floor(gpuMarket.availableSupply))}</span>
          <span className="num dim">LEAD TIME: {gpuMarket.leadTimeDays} DAYS</span>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'end', marginTop: 12 }}>
          <label>
            <div className="dim">Count</div>
            <input value={gpuCount} onChange={(event) => setGpuCount(event.target.value)} type="number" min="0" />
          </label>
          <span className="num">= {Number.isFinite(parsedGpuCount) ? money(orderCost) : '--'}</span>
          <span className="num dim">
            opex +{Number.isFinite(parsedGpuCount) ? money(Math.max(0, parsedGpuCount) * GPU_OPEX_PER_QUARTER) : '--'}/qtr
          </span>
          <button
            className="btn-primary"
            disabled={!Number.isFinite(parsedGpuCount) || parsedGpuCount <= 0}
            onClick={() => act({ type: 'buyGpus', count: Math.max(0, parsedGpuCount) })}
          >
            ORDER GPUS
          </button>
        </div>
        <div className="dim" style={{ marginTop: 8 }}>
          Paid on order · online in {gpuMarket.leadTimeDays} days · every lab
          buys and rents off this shelf
        </div>
        <div className="panel-title" style={{ marginTop: 16 }}>
          COMPUTE IN TRANSIT
        </div>
        <div className="dim" style={{ marginBottom: 8 }}>
          every lab&apos;s open orders and when they land — who is expanding,
          and when their capacity arrives
        </div>
        <PendingOrders today={currentAbsoluteDay} />

        <div className="panel-title" style={{ marginTop: 16 }}>
          SUPPLY VS DEMAND
        </div>
        <div className="dim" style={{ marginBottom: 8 }}>
          what all five labs took off the shelf against what the fabs put on
          it — the pressure behind the price
        </div>
        <GpuMarketChart height={260} />
      </section>

      <section className="panel">
        <div className="panel-title">RENT COMPUTE</div>
        <div className="num" style={{ fontSize: 36, color: rented > 0 ? COLORS.rented : undefined }}>
          {num(rented)} rented
        </div>
        <div className="dim">{money(gpuMarket.rentPerQuarter)} /GPU/qtr · online instantly</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'end', marginTop: 12 }}>
          <label>
            <div className="dim">Rented GPUs</div>
            <input value={rentCount} onChange={(event) => setRentCount(event.target.value)} type="number" min="0" />
          </label>
          <span className="num dim">
            = {Number.isFinite(parsedRentCount) ? money(Math.max(0, parsedRentCount) * gpuMarket.rentPerQuarter) : '--'}/qtr
          </span>
          <button
            className="btn-primary"
            disabled={!Number.isFinite(parsedRentCount) || parsedRentCount < 0}
            onClick={() => act({ type: 'setRentedGpus', count: Math.max(0, parsedRentCount) })}
          >
            APPLY
          </button>
        </div>
        <div className="dim" style={{ marginTop: 8 }}>
          own: {money(gpuMarket.pricePerGpu)} once + {money(GPU_OPEX_PER_QUARTER)}/qtr · rent:{' '}
          {money(gpuMarket.rentPerQuarter)}/qtr — owning wins past ~
          {Math.max(
            1,
            Math.round(
              gpuMarket.pricePerGpu /
                Math.max(1, gpuMarket.rentPerQuarter - GPU_OPEX_PER_QUARTER),
            ),
          )}{' '}
          quarters
        </div>
      </section>

      <section className="panel">
        <div className="panel-title">SERVICE</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
          <span className="num">demand {lastDay ? `${tokens(lastDay.demandTokens)}/day` : '--'}</span>
          <span className="num pos">served {lastDay ? `${tokens(lastDay.servedTokens)}/day` : '--'}</span>
          <span className={`num ${degradation === 0 ? 'pos' : degradation < 0.3 ? 'warn' : 'neg'}`}>
            degradation {pct(degradation)}
          </span>
        </div>
        {dailySeries.length === 0 ? (
          <div className="dim num">no daily service data yet</div>
        ) : (
          <div style={{ height: 280 }}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={dailySeries} margin={{ left: 8, right: 20, top: 12, bottom: 8 }}>
                <CartesianGrid stroke={COLORS.grid} />
                <XAxis dataKey="day" stroke={COLORS.dim} tick={{ fill: COLORS.dim }} />
                <YAxis stroke={COLORS.dim} tick={{ fill: COLORS.dim }} tickFormatter={(value) => tokens(Number(value))} />
                <Tooltip formatter={(value) => tokens(Number(value))} />
                <Area type="monotone" dataKey="servedTokens" stroke={COLORS.green} fill={COLORS.green} fillOpacity={0.15} />
                <Area type="monotone" dataKey="demandTokens" stroke={COLORS.cyan} fill={COLORS.cyan} fillOpacity={0} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>
    </div>
  );
}

function TrainingRunRow({
  runId,
  modelName,
  kind,
  progress,
  invested,
  target,
  reservedGpus,
  autoReserve,
  eta,
  act,
}: {
  runId: string;
  modelName: string;
  kind: string;
  progress: number;
  invested: number;
  target: number;
  reservedGpus: number;
  autoReserve: boolean;
  eta: number;
  act: (action: PlayerAction) => string[];
}) {
  const [reservation, setReservation] = useState(String(reservedGpus));
  const parsedReservation = Number(reservation);

  return (
    <div style={{ display: 'grid', gap: 6 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}>
        <span>
          {modelName} <span className="chip warn">{kind}</span>
        </span>
        <span className="num dim">ETA {Number.isFinite(eta) ? `${eta}d` : '∞'}</span>
      </div>
      <div className="bar">
        <div className="bar-fill" style={{ width: `${Math.min(100, Math.max(0, progress) * 100)}%` }} />
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'end' }}>
        <span className="num dim">
          {num(invested)} / {num(target)} GPU-days
        </span>
        <button
          className={`chip ${autoReserve ? 'pos' : 'dim'}`}
          type="button"
          onClick={() => act({ type: 'setTrainingAutoReserve', runId, autoReserve: !autoReserve })}
        >
          AUTO
        </button>
        <label>
          <div className="dim">Reservation</div>
          <input
            value={reservation}
            onChange={(event) => setReservation(event.target.value)}
            type="number"
            min="0"
            disabled={autoReserve}
          />
        </label>
        {autoReserve ? <span className="dim">soaking idle GPUs</span> : null}
        <button
          className="btn"
          disabled={autoReserve || !Number.isFinite(parsedReservation) || parsedReservation < 0}
          onClick={() => act({ type: 'setTrainingReservation', runId, reservedGpus: Math.max(0, parsedReservation) })}
        >
          Apply
        </button>
      </div>
    </div>
  );
}

/**
 * Compute on its way to the whole market, soonest first.
 *
 * The empty state is a line rather than a hidden section on purpose: a player
 * who has never ordered GPUs has to be able to learn that this is where they
 * would watch them arrive.
 */
function PendingOrders({ today }: { today: number }) {
  const state = useGame((store) => store.state);
  const rows = buildPendingOrders(state, today);

  if (rows.length === 0) {
    return <div className="dim num">no orders in transit</div>;
  }

  return (
    <ul className="order-strip">
      {rows.map((row) => (
        <li className={`order-row ${row.isPlayer ? 'order-row-you' : ''}`} key={row.key}>
          <span className="lab-swatch" style={{ background: row.color }} aria-hidden="true" />
          <LabLink actorId={row.actorId} label={row.lab} />
          <span className="num">{num(row.count)} GPUs</span>
          <span className="num dim">ordered {row.orderedLabel}</span>
          <span className={`num ${row.daysRemaining <= 2 ? 'pos' : ''}`}>{row.etaLabel}</span>
        </li>
      ))}
    </ul>
  );
}
