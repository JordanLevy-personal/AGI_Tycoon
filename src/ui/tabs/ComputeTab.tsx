import { useState } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { DAYS_PER_QUARTER, GPU_OPEX_PER_QUARTER } from '../../engine/constants';
import { TECH_TREE } from '../../engine/data/techTree';
import type { PlayerAction } from '../../engine/types';
import { money, num, pct, tokens } from '../format';
import { GpuMarketChart } from '../components/GpuMarketChart';
import { LabLink } from '../components/LabProfile';
import { buildAutoRentPanel } from '../autoRentPanel';
import { buildHyperscalerCards } from '../hyperscalerCards';
import { buildGpuOrderControl, buildOrderQueue } from '../orderQueue';
import { applyRentInput, editRentInput, reconcileRentInput, seedRentInput } from '../rentInput';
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
  const [rentInput, setRentInput] = useState(() => seedRentInput(state.company.rentedGpus));
  // Auto-rent moves rentedGpus without the player touching this box; follow
  // the engine unless they have an edit in flight. Render-time state adjust,
  // no-op guarded by reference equality.
  const reconciledRentInput = reconcileRentInput(rentInput, state.company.rentedGpus);
  if (reconciledRentInput !== rentInput) {
    setRentInput(reconciledRentInput);
  }
  const rentCount = reconciledRentInput.draft;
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
  const orderQueue = buildOrderQueue(state, currentAbsoluteDay);
  const orderControl = buildGpuOrderControl(
    state,
    Number.isFinite(parsedGpuCount) ? Math.max(0, parsedGpuCount) : 0,
  );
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
          <span className="num">RENTABLE NOW: {num(Math.floor(gpuMarket.availableSupply))}</span>
          <span className="num dim">QUEUE WAIT: {gpuMarket.leadTimeDays} DAYS</span>
          <span className="num dim">FABS: {num(Math.round(orderQueue.productionPerQuarter))}/QTR</span>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'end', marginTop: 12 }}>
          <label>
            <div className="dim">Count</div>
            <input
              value={gpuCount}
              onChange={(event) => setGpuCount(event.target.value)}
              type="number"
              min="0"
              disabled={!orderControl.canOrder}
            />
          </label>
          <span className="num">= {Number.isFinite(parsedGpuCount) ? money(orderCost) : '--'}</span>
          <span className="num dim">
            opex +{Number.isFinite(parsedGpuCount) ? money(Math.max(0, parsedGpuCount) * GPU_OPEX_PER_QUARTER) : '--'}/qtr
          </span>
          <span className="num" style={{ color: COLORS.amber }}>
            {orderControl.canOrder && Number.isFinite(parsedGpuCount) && parsedGpuCount > 0
              ? `~${orderControl.quotedEtaDays}d out`
              : ''}
          </span>
          <button
            className="btn-primary"
            disabled={
              !orderControl.canOrder || !Number.isFinite(parsedGpuCount) || parsedGpuCount <= 0
            }
            title={orderControl.reason}
            onClick={() => act({ type: 'buyGpus', count: Math.max(0, parsedGpuCount) })}
          >
            ORDER GPUS
          </button>
        </div>
        {orderControl.reason ? (
          <div className="warn" style={{ marginTop: 8 }}>
            {orderControl.reason}
          </div>
        ) : (
          <div className="dim" style={{ marginTop: 8 }}>
            Paid on order · you join the back of the producer&apos;s queue · one
            open order per lab, so the size is the decision
          </div>
        )}
        <div className="panel-title" style={{ marginTop: 16 }}>
          ORDER QUEUE
        </div>
        <div className="dim" style={{ marginBottom: 8 }}>
          one manufacturer, one line. Every lab and every hyperscaler is in it,
          in the order they signed — what is ahead of you is your wait
        </div>
        <OrderQueue today={currentAbsoluteDay} />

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
        <div className="panel-title">HYPERSCALERS</div>
        <div className="dim" style={{ marginBottom: 8 }}>
          the three pools every lab rents from — they own racks, quote off their
          own utilization, and stand in the same production queue you do
        </div>
        <HyperscalerCards />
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
            <input
              value={rentCount}
              onChange={(event) => setRentInput(editRentInput(event.target.value))}
              type="number"
              min="0"
            />
          </label>
          <span className="num dim">
            = {Number.isFinite(parsedRentCount) ? money(Math.max(0, parsedRentCount) * gpuMarket.rentPerQuarter) : '--'}/qtr
          </span>
          <button
            className="btn-primary"
            disabled={!Number.isFinite(parsedRentCount) || parsedRentCount < 0}
            onClick={() => {
              act({ type: 'setRentedGpus', count: Math.max(0, parsedRentCount) });
              setRentInput(applyRentInput(reconciledRentInput));
            }}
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

        <div className="panel-title" style={{ marginTop: 16 }}>
          AUTO-RENT
        </div>
        <AutoRent />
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
 * The producer's whole order book, in order, plus the tail of it that has
 * already shipped.
 *
 * The empty states are lines rather than hidden sections on purpose: a player
 * who has never ordered GPUs has to be able to learn that this is the line
 * they would be standing in.
 */
function OrderQueue({ today }: { today: number }) {
  const state = useGame((store) => store.state);
  const model = buildOrderQueue(state, today);

  return (
    <div style={{ display: 'grid', gap: 10 }}>
      {model.rows.length === 0 ? (
        <div className="dim num">the fabs have an empty book — nobody is waiting</div>
      ) : (
        <>
          <ul className="order-strip">
            {model.rows.map((row) => (
              <li
                className={`order-row order-queue-row ${row.isPlayer ? 'order-row-you' : ''}`}
                key={row.key}
              >
                <span className="num dim">#{row.position}</span>
                <span className="lab-swatch" style={{ background: row.color }} aria-hidden="true" />
                {row.hasProfile ? (
                  <LabLink actorId={row.buyerId} label={row.buyerName} />
                ) : (
                  <span title={row.buyerName}>{row.buyerName}</span>
                )}
                <span className="num">{num(row.units)} GPUs</span>
                <span className="num dim">{row.orderedLabel}</span>
                <span className="num dim">{money(row.pricePerUnit)}</span>
                <span className={`num ${row.isPlayer ? 'pos' : ''}`}>{row.etaLabel}</span>
              </li>
            ))}
          </ul>
          <div className="dim">
            {num(model.totalUnits)} GPUs committed and unbuilt
            {model.playerOrder
              ? ` · yours is #${model.playerOrder.position}, behind ${num(
                  model.playerOrder.unitsAhead,
                )} GPUs of other people's orders`
              : ' · you have nothing in the queue'}
          </div>
        </>
      )}

      <div className="panel-title">IN TRANSIT</div>
      {model.inTransit.length === 0 ? (
        <div className="dim num">nothing on the road</div>
      ) : (
        <ul className="order-strip">
          {model.inTransit.map((row) => (
            <li className={`order-row ${row.isPlayer ? 'order-row-you' : ''}`} key={row.key}>
              <span className="lab-swatch" style={{ background: row.color }} aria-hidden="true" />
              <span>{row.buyerName}</span>
              <span className="num">{num(row.units)} GPUs</span>
              <span className="num dim">ordered {row.orderedLabel}</span>
              <span className={`num ${row.daysRemaining <= 2 ? 'pos' : ''}`}>{row.etaLabel}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** One compact row per pool: who they are, how full they are, what they charge
 * today, and what they have on order in the same queue the player is in. */
function HyperscalerCards() {
  const state = useGame((store) => store.state);
  const cards = buildHyperscalerCards(state);

  return (
    <div style={{ display: 'grid', gap: 8 }}>
      {cards.map((card) => (
        <div className="hyperscaler-card" key={card.id}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'baseline' }}>
            <span style={{ fontWeight: 700 }}>{card.name}</span>
            {card.isCheapestAvailable ? <span className="chip pos">CHEAPEST</span> : null}
            {card.yourRentals > 0 ? (
              <span className="chip" style={{ color: COLORS.rented }}>
                {num(card.yourRentals)} YOURS
              </span>
            ) : null}
            <span className="num" style={{ marginLeft: 'auto' }}>
              {money(card.quotePerQuarter)}/GPU/qtr
            </span>
          </div>
          <div className="dim" style={{ fontSize: 12 }}>
            {card.flavor}
          </div>
          <div className="bar">
            <div
              className="bar-fill"
              style={{
                width: `${Math.min(100, card.utilization * 100)}%`,
                background: card.utilization > 0.85 ? COLORS.red : COLORS.cyan,
              }}
            />
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
            <span className="num dim">fleet {num(card.fleet)}</span>
            <span className="num">{pct(card.utilization)} rented</span>
            <span className="num dim">{num(card.freeRacks)} free</span>
            <span className="num dim">
              {card.standingOrders > 0
                ? `${num(card.standingOrders)} on order`
                : 'not building'}
            </span>
            {card.inTransit > 0 ? (
              <span className="num dim">{num(card.inTransit)} in transit</span>
            ) : null}
          </div>
        </div>
      ))}
    </div>
  );
}

/** The switch for the engine pass that has run daily since compute market v2
 * and had no surface: rent the shortfall, never above a rate you named. */
function AutoRent() {
  const state = useGame((store) => store.state);
  const act = useGame((store) => store.act);
  const panel = buildAutoRentPanel(state);
  const [maxRate, setMaxRate] = useState(() => String(panel.maxRatePerQuarter));
  const [maxGpus, setMaxGpus] = useState(() => String(panel.maxGpus));
  const parsedRate = Number(maxRate);
  const parsedGpus = Number(maxGpus);
  const valid =
    Number.isFinite(parsedRate) && parsedRate >= 0 && Number.isFinite(parsedGpus) && parsedGpus >= 0;

  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'end' }}>
        <button
          className={`chip ${panel.enabled ? 'pos' : 'dim'}`}
          type="button"
          onClick={() => act({ type: 'setAutoRent', enabled: !panel.enabled })}
        >
          {panel.enabled ? 'ON' : 'OFF'}
        </button>
        <label>
          <div className="dim">Max $/GPU/qtr</div>
          <input value={maxRate} onChange={(event) => setMaxRate(event.target.value)} type="number" min="0" />
        </label>
        <label>
          <div className="dim">Max GPUs</div>
          <input value={maxGpus} onChange={(event) => setMaxGpus(event.target.value)} type="number" min="0" />
        </label>
        <button
          className="btn"
          disabled={!valid}
          onClick={() =>
            act({
              type: 'setAutoRent',
              enabled: panel.enabled,
              maxRatePerQuarter: Math.max(0, parsedRate),
              maxGpus: Math.max(0, parsedGpus),
            })
          }
        >
          Apply
        </button>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
        <span className="num" style={{ color: panel.autoRentedGpus > 0 ? COLORS.rented : undefined }}>
          holding {num(panel.autoRentedGpus)}
        </span>
        <span className="num dim">
          {panel.poolsInReach} of {panel.poolsTotal} pools within your cap
        </span>
        <span className="num dim">cheapest today {money(panel.cheapestQuotePerQuarter)}</span>
      </div>
      <div className="dim">
        {panel.poolsInReach === 0
          ? `No pool quotes at or under ${money(panel.maxRatePerQuarter)} today — auto-rent will not fire until one does.`
          : 'Rents the gap between your fleet and the book you are being handed, and hands it back when demand fades.'}
      </div>
    </div>
  );
}
