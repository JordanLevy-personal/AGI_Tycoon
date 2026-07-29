# Deeper & Replayable — findings and cycle plan (fable/deeper-replayable)

Branch base: `codex/agi-autonomous-rivals` @ e001f12 (4 codex commits reviewed).
Date: 2026-07-27. Owner: Fable 5 (design/integration), Opus 5 (implementation).

## Evidence base

- Full-diff code review of the codex branch (470 tests green, tsc clean).
- Codex's own telemetry (17 runs in its worktree runs.db): **every run that
  reached day 1080 ended in a losing state** (`alsoRan` ×2,
  `marketIrrelevance`), plus `operatingCollapse` at day 540.
- Interactive browser playtest on this branch (Q1→Q2, Frontier focus).

## What codex got right (keep, build on)

- **Action parity**: rivals execute through the same `_applyActions`
  executor as the player (`src/engine/simulation.ts:137-179`). Strongest
  piece of the branch.
- One shared serving allocator (`src/engine/_demand.ts:129`).
- Quarter Check-in with attribution ledgers (before → Σ → after), dual
  leaderboards, and The Wire rival feed. Legibility is genuinely good.
- Guidance focuses + guideposts with deep-link CTAs; auto-pause on
  model-ready / quarter close.
- Tick batching with a real differential test (`tests/ui/tick-batch.spec.ts`).

## Ranked problems

### P0 — the market is not real — FIXED in Cycle 1
1. ~~Player and rival demand are computed independently; share is a post-hoc
   ratio. Nothing is contested; the market is not zero-sum.~~ One contested
   pool per segment in `src/engine/_contest.ts`, TAM-capped and conserved.
2. ~~Leader/trust halos (1.75× / 1.35×) are **real cash for rivals,
   display-only for the player**.~~ One `competitiveHaloMultiplier`, real for
   every actor, applied to the split rather than the pool.
3. ~~Endings gate on share of **requested** demand: a permanently degraded
   rival inflates the denominator and denies every crown.~~ Market share is
   served/sum(served), computed once; requested share is a named diagnostic.

### P1 — rivals cannot lose, and their behavior is illegible — FIXED in Cycle 2
4. ~~No rival bankruptcy/exit; `_funding.ts:94-99` fires an offer
   unconditionally at cash ≤ 0 and dilution never ends. Financing has no
   stakes.~~ Investor patience + an announced wind-down and exit.
5. ~~Rival prices only ratchet up (`RivalServiceResponse.ts:180-188`; cheap lab
   compounds 1.15 per repair, nothing ever lowers price). "Adaptive pivots"
   never touch price — the one signal players actually read.~~ Bounded repair,
   mean reversion toward doctrine, and pivots that move the anchor.
6. Rubber-banding survived as a fixed offset (`RivalPolicy.ts:286-291`,
   `playerLead` −2/−5/−6/−12) — relocated, not removed.

### P2 — instrument gaps (block evidence-based balance work)
7. Ending policy split: "operatingCollapse only ends on quarter boundary"
   lives only in `src/ui/tickBatch.ts:42-46`, not the engine — any headless
   harness must duplicate it.
8. Fake tests: `tests/telemetry/plugin-source.spec.ts` and the five
   `tests/ui/cycle*-visibility.spec.ts` are source-greps with zero executed
   coverage.
9. Telemetry sessionStorage grows unbounded; `QuotaExceededError` swallowed
   (`store.ts:273-286,693-708`). Prod build POSTs whole run forever (no DEV
   gate on `/__telemetry`).
10. `CAPABILITY_DEMAND_EXPONENT` 0.5→2 landed silently inside a catch-all
    commit; price still dominates capability by orders of magnitude at
    unchanged elasticities.

### P3 — UX papercuts (browser playtest)
11. Auto-pause happens with no banner saying *why* the sim paused.
12. Auto-name reuses a deployed model's name (two "Model-2" rows in the
    portfolio table).
13. GPU vitals said "100 idle / 100 GPUs" while 50 were training.
14. Train-form GPU-day target doesn't rescale when params change.
15. Runway computed three different ways in the UI (quarterFinance.ts:59,
    CommandBrief.tsx:25-31, App.tsx:590-592).
16. Heavy re-render churn: six components subscribe to the whole store with
    no selector; a11y tree unstable between reads.

## Cycle plan

Each cycle: contract tests first → implementation → full validation →
harness comparison (once cycle 0 lands) → browser spot-check → commit.

- **Cycle 0 — the instrument. SHIPPED 2026-07-27.** Headless autoplay harness as a CLI
  (`scripts/autoplay.ts`): runs N seeds × M scripted policies through the
  real engine + the same ending policy as the UI (move the quarter-boundary
  ending rule into `src/engine/endings.ts` to kill the tickBatch fork),
  emits per-run telemetry JSON + an aggregate markdown comparison report
  (endings distribution, net/day, share, bench rank over time). This is the
  measuring stick every later cycle uses. Also: replace the two fake test
  files with executed coverage (in-memory better-sqlite3 for the plugin).
  Delivered: `resolveEndingForDay(state, {marketShare, quarterClosed})` +
  `resolveEndingForDayResult(result)` in the engine (tickBatch now calls it),
  `npm run autoplay -- --seeds N --policies all --days 1080 [--events]`,
  artifacts in `telemetry/autoplay/<runstamp>/` (gitignored), and
  `tests/telemetry/plugin-ingest.spec.ts` replacing the source-grep spec.
  The `cycle*-visibility.spec.ts` greps are still outstanding.
  Baseline finding: at seeds 1-3 with events off every scripted identity
  reaches its crown and both degenerate policies lose, so the *scripted*
  balance gate is green — codex's "every run loses" telemetry does not
  reproduce under scripted play. Second finding: `state.seed` only feeds the
  event deck, so seed sweeps with the deck out replay one identical game.
- **Cycle 1 — market truth. SHIPPED 2026-07-27.** One contested demand pool
  per segment, share measured on **served** tokens, halos symmetric (real for
  everyone), ending gates re-tuned on the new definition.
  Delivered: `src/engine/_contest.ts`. Every serving actor-model puts an offer
  in front of each segment carrying *organic appeal* (that actor's existing
  demand math — installed base, capability, price elasticity, hype, ecosystem,
  momentum, sentiment, bias) and *scale-free quality* (`modelSegmentDemand
  Utility`, 1.0 = capability 50 at $10). Per segment and day:
  `pool = min(sum appeal, TAM_daily(s) x adoption(s))`, split by
  `appeal^MARKET_CONTEST_SHARPNESS` pooled per lab (so a portfolio is neither
  a spam bonus nor a self-inflicted split) and handed back to a lab's offers
  pro rata. `adoption(s) = q/(q + SEGMENT_ADOPTION_HALF_QUALITY)` on the best
  quality anyone offers, ratcheted (instant up, 0.4%/day down). Conservation
  is exact; requested share survives as a named telemetry diagnostic.
  `competitiveHaloMultiplier` (= `benchmarkLeaderHalo` x `trustedLabHalo`) is
  the one halo, used by the player path and `RivalMarket` alike, and it
  multiplies the *split* rather than the pool — reputation moves customers, it
  does not conjure them. `runDay` became act -> contest -> serve: the rival day
  split into `_advanceRivalAgents` (decide/act/train) and `_settleRivalDay`
  (serve/book), and the player's ramps/switching moved ahead of the contest,
  so every lab brings the same day's portfolio to the same pool.
  `_marketShareStats` now computes served/sum(served) once, from the actor
  operating rows; `MarketShareEntry` gained `servedTokens`.
  Constants: `MARKET_CONTEST_SHARPNESS` 1.15 (the review proposed 1.2-1.6; the
  harness bankrupts the scripted frontier policy on day 449 at 1.2 and at
  every pool size at 1.3), `SEGMENT_ADOPTION_HALF_QUALITY` 1.6 (41% of TAM
  addressable on day one, 78% by day 1080),
  `SEGMENT_ADOPTION_RELEASE_PER_DAY` 0.004,
  `OPERATING_COLLAPSE_TRUST_THRESHOLD` 35 -> 40 (the old bar stopped
  discriminating: a starved lab now settles at trust 36 because the market
  leaves before the outage can finish the job).
  Also: a `mediocre` scripted policy (one competent model, then nothing) as
  the failure gradient, and `tests/harness/balance-gate.spec.ts` as the
  executable seven-way gate.
  Harness (seeds 1-3, events off, `telemetry/autoplay/cycle1-after`): frontier
  -> frontierLab, cheap -> efficientUtility, open -> openEcosystem, enterprise
  -> trustedEnterprise, mediocre -> alsoRan, starve-inference ->
  operatingCollapse (day 630), do-nothing -> marketIrrelevance.
  What the market now does that it did not: the total market is TAM-capped
  (the old engine had five labs asking for 111% of TAM by day 1080),
  saturation binds from Q2 onward so every token is contested, and share
  swings on merit — a passive player fades from 4.5% to 0.7%, while the
  frontier player climbs from 2.2% at Q4 to 29.6% at Q12 and pushes CheapMind
  from 66% down to 28%.
  Left open: price elasticity now dominates capability in a contested market
  (ranked problem 10 below), which is why the cheap identity takes ~46% of
  delivered tokens; and every identity's Q12 net/day is negative because the
  TAM cap ended the old unbounded demand compounding. Both want a deliberate
  economy pass rather than a Cycle 1 patch.
- **Cycle 2 — rivals can lose, and winning must pay. SHIPPED 2026-07-27.**
  Delivered:
  **Investor patience.** Every distressed raise a rival accepts burns one unit
  (`INVESTOR_PATIENCE_RAISES` 3); each burned unit re-marks the next round's
  valuation by `INVESTOR_PATIENCE_VALUATION_DECAY` 0.6, so the cheque shrinks
  while the 15% it costs does not. `investorsAreDone(distressedRaises,
  netBurn)` closes the door only while the books still bleed — patience is
  about bleeding, not history, so a lab that fixed its unit economics can raise
  again. Threaded through `settleQuarterFinance` as an *optional* input, so the
  player's financing is untouched (asymmetry noted in ideas.md).
  **Wind-down and exit.** A lab that is insolvent with no round on the table
  and no investor left announces on The Wire (`rivalWindDown`), keeps trading
  for `RIVAL_WIND_DOWN_DAYS` 30, then exits (`rivalExit`): fleet fire-sold at
  `RIVAL_FIRE_SALE_FRACTION` 0.35 through `_mutateCash`, portfolio closed, no
  actions, no offers into the contested pool. Redistribution needs no special
  case — it happens because the lab stopped bidding. Weights follow doctrine:
  open and cheap dump them, frontier and enterprise shelve them, and the
  difference is mechanical — a shelved model leaves the benchmark board
  (survivors move up a rank), open weights stay on it forever, and neither is
  ever on the price/perf board again.
  **Mean-reverting price.** `src/engine/ai/RivalPricing.ts` names each
  strategy's doctrine price (the same formulas the policies always deployed
  at). Repair still answers an unprofitable outage but never past
  `RIVAL_PRICE_REPAIR_CEILING` 1.6x the anchor; thirty clean serving days
  (`RIVAL_PRICE_REANCHOR_HEALTHY_DAYS`) walk price a quarter of the way back
  (`RIVAL_PRICE_REANCHOR_FRACTION` 0.25) in either direction; a pivot
  repositions immediately. `RIVAL_PRICE_PIVOT_FLOOR` 0.5 keeps a recovery
  program inside the lab's identity — without it FrontierMax's cheap-recovery
  listed a capability-91 model at $2.97 and halved every identity's share.
  **Crowns require sound books.** `evaluateEnding` gates every crown on
  `state.lastClosedFinance.realizedNet >= 0` — the number the Quarter Check-in
  shows every ninety days. A missing book is no evidence of bleeding; failure
  endings are untouched. The also-ran copy now separates "big but bleeding"
  from "small but solvent".
  **Policies made competent.** All four identities trained one Q1 model and
  coasted on a fleet they never used. Now: rentals released the moment no run
  needs them, a second generation from Q5 funded by a rental burst, a cheap
  base worth distilling (12,000 GPU-days, not 600) with the whole efficiency
  chain, and capacity sized on the previous day's served book instead of
  `demandBase` (which since Cycle 1 is uncontested appeal, not deliverable
  demand). `Policy` gained the previous `DayStats` — the player's own
  dashboard.
  Harness (seeds 1-3, events off, cycle2-before -> cycle2-after), median
  net/day and served share:
  frontier -$3.5k/29.6% -> +$21.7k/23.1%; cheap -$8.0k/45.7% -> +$4.5k/56.8%;
  open -$10.0k/11.2% -> +$14.6k/32.4%; enterprise -$5.5k/7.8% ->
  +$40.8k/27.2%. All four keep their own crown; mediocre still alsoRan at
  -$6.6k; starve-inference operatingCollapse D630; do-nothing
  marketIrrelevance. One conscious retune: the Q12 share ceiling in
  `cycle2-balance-contracts` 50% -> 60% (reasoning in-file).
  Left open: no rival exits inside the 12-quarter horizon on seeds 1-3 (the
  path is reachable — four rivals exit between D1898 and D2874 when a run
  continues past the horizon — but late-game consolidation is not yet a live
  pressure); the frontier identity still locks benchmark rank #1 from Q4 to
  Q12 unopposed; and ranked problem 10 (price elasticity outweighing
  capability) still explains why the cheap identity takes ~57% of tokens.
- **Cycle 3 — the world moves daily. SHIPPED 2026-07-27.** (ideas.md #0b)
  Two halves of one theme: the world state moves every day, and it differs run
  to run.
  **One shelf.** `GpuMarketState` left `Rival` and lives once on `GameState`.
  Before this, the player and each rival carried a private market with its own
  150-unit quarterly allowance, so no order any lab placed was ever visible to
  any other lab — compute was never contested. Now purchases take units off the
  one shelf permanently and rentals hold units off it until they are handed
  back (released manually, on a training run finishing, or when a dead lab's
  fleet is fire-sold). `_rivalShell` shares the object *by reference*, so a
  rival acting through the canonical executor draws exactly the shelf the
  player draws; orders and rentals clamp to what is left, with a warning.
  What is left is the one signal. `gpuMarketScarcity` (0 = full shelf, 1 = sold
  out, measured against a reference that grows 8%/quarter) feeds three curves
  in `src/engine/_market.ts`, all re-derived once a day as the last thing in
  the tick — so every lab transacts on the terms quoted at yesterday's close
  and nobody gets a better price for acting earlier in the day:
  the spot price eases `GPU_PRICE_ADJUST_PER_DAY` 0.06 of the gap per day (an
  ~11-day half-life) toward a band of 0.85x–1.9x the drifted base; the delivery
  lead time stretches `GPU_LEAD_TIME_DAYS` 15 → `GPU_LEAD_TIME_MAX_DAYS` 45;
  and the rental rate is re-quoted inside 0.9x–1.35x `GPU_RENT_PER_QUARTER`.
  All three read scarcity through `GPU_SCARCITY_CURVE` 1.5, so a half-empty
  shelf is a mild inconvenience and a nearly sold-out one is the story of the
  quarter.
  Supply became a flow rather than a reset. `GPU_MARKET_SUPPLY_BASE` 150
  *per lab* → 480 *shared*; `GPU_SUPPLY_GROWTH` 1.2 → 1.08 (equal to TAM
  growth: fabs scale with the market they feed, so compute stays a live
  constraint instead of going free by Q4); production is
  `GPU_SUPPLY_PRODUCTION_SHARE` 0.12 of the reference shelf per quarter (58
  units in Q1, 134 by Q12), half as a daily trickle and half as a quarterly
  batch carrying a seeded ±15%. That flow is deliberately the same order as the
  labs' net new appetite, which is *why* a big order stays visible for a
  quarter instead of refilling by Tuesday — the first shape tried (production
  sized to the whole shelf) refilled to the cap within days and the market
  never moved at all. `GPU_PRICE_SCARCITY` and the quarterly
  `_advanceGpuMarket` reset are gone. Rivals also decide against the live
  rate now: `RivalServiceResponse` measures "does one more rented GPU pay for
  itself" against today's quote, not a constant.
  **Seeded variance.** Cycle 0's finding was that `state.seed` reached exactly
  one consumer (the opt-in event deck), so a sweep with the deck out replayed
  one identical game. `src/engine/rng.ts` gains `streamDraw`/`streamJitter`:
  seeded *value noise* for one (seed, stream, coordinates) point. It is
  order-independent on purpose — a stateful generator would make every draw
  depend on how many draws every other subsystem happened to take first, so
  adding one call site anywhere would silently reshuffle the whole game — and
  domain-separated by a stream tag, while still routing through the one
  `createRng`. Every stochastic input the engine has is now named in that one
  file: rival cadence jitter (`RIVAL_CADENCE_JITTER_DAYS` 2), rival training
  (`RIVAL_TRAINING_NOISE` 0.05 on *effective compute*, which the log scaling
  law turns into ±0.4 capability points — the same ±5% applied to capability
  directly is ±3 points at the frontier, a quarter and a half of growth decided
  by a dice roll, and it duly flipped the frontier identity's crown), segment
  demand (`SEGMENT_DEMAND_WOBBLE` 0.03, mean-preserving, scaling the
  addressable side only so the pool is still bounded by requested demand and
  Cycle 1's conservation contract stays exact), and GPU restock
  (`GPU_RESTOCK_VARIANCE` 0.15).
  Harness (seeds 1-3, events off, cycle3-before → cycle3-after): all seven
  endings hold on every seed. Median net/day and final cash:
  frontier +$21.7k/$11.11M → +$20.4k/$9.40M; cheap +$4.5k/$12.91M →
  +$4.3k/$12.48M; open +$14.6k/$5.25M → +$13.4k/$7.18M; enterprise
  +$40.8k/$16.44M → +$36.8k/$16.89M. Compute costs everyone more, so margins
  compress slightly across the board.
  Seed spread of final cash, which was *identically zero* before this cycle:
  frontier 3.4%, cheap 13.2%, open 8.3%, enterprise 6.9%, mediocre 1.0%,
  starve-inference 18.5%, do-nothing 1.8%.
  Market shape, frontier identity (its 100-bought + 150-rented opening is what
  moves the market): spot price $60.0k start → $87.7k peak (Q3) → $68.4k end;
  max lead time 34 days; thinnest shelf 129 of 480; peak rental quote $17.7k.
  A passive player sees a gentler version of the same arc ($60.0k → $63.4k,
  lead 18 days) driven only by rival rentals ramping 104 → ~450. No order or
  rental was ever clamped short in any of the 21 runs, which is the
  player-not-starved gate.
  Two conscious policy/spec retunes, both with in-file reasoning: the
  enterprise identity's owned-capacity headroom 1.4x → 1.6x (a top-up ordered
  at quarter start now lands 22 days in, not 15, which put its trust at 69.985
  against a crown gate of 70 — a coin flip on the seed; at 1.6x it clears at
  71.2-71.6), and the cheap identity's Q12 share ceiling 60% → 70% (that
  reading is a 53.5-65.6% band across seeds now, so a single-seed ceiling has
  stopped measuring balance).
  Left open: a rental re-prices to the live quote every day, so a lab that
  rents 150 GPUs for a three-quarter run is fully exposed to the scarcity it
  created by renting them — this nearly bankrupted the scripted frontier
  identity at a wider rent band, and contracted rates are queued in ideas.md.
  Rival exits are still unreachable inside the 12-quarter horizon; compute
  scarcity did not change that, because rival rentals are bounded by doctrine
  caps rather than by what they can afford.
- **Compute market v2 — hyperscalers + true backorders + dynamic rent.
  SHIPPED 2026-07-28.** Spec and full delivery notes in
  `docs/design/compute-market-v2.md`. Cycle 3 gave the market one shelf and one
  scarcity number; v2 replaces both with the two institutions a compute market
  actually has.
  **The producer.** No stock, one shared FIFO order book. A purchase is a
  committed backorder against production that has not happened yet — nothing is
  clamped, nothing is refused, and the cost of ordering big is the wait. Lead
  time is never a curve: it is derived from queue position (everything ahead of
  you plus all of your own units, over today's rate, plus a 10-day shipping
  floor) and re-stamped daily, so it keeps moving after you sign. Fulfilment is
  atomic — output accrues against the head of the queue and that order ships
  whole — which is what makes order *sizing* a decision: one 300 is quoted 145
  days, three 100s are quoted 55/100/145. Capacity chases the order book from
  two quarters ago, closing 45% of the gap, capped at 1.25x growth a quarter.
  Spot price reads backlog depth in *quarters of production*.
  **Hyperscalers.** Three pools (Stratus 300 racks at 1.05x list, Meridian 250
  at 1.0x, Nimbus Spot 170 at 0.85x), each quoting off its own utilization on a
  convex curve: 0.85x below a 70% knee, squared to 2.0x at full. Renting fills
  cheapest-first and marks a named pool; releasing returns priciest-first; rent
  bills pool by pool. A pool past 72% trailing utilization orders 18% of its
  fleet into the same queue the labs stand in — so purchase prices and ETAs
  move in a quarter when no lab bought anything. Nimbus sells out first in every
  run while the market never runs out, which is the shape the spec wanted.
  **Auto-rent.** One canonical `setAutoRent` action and one daily engine pass,
  for the player and every rival: rent the shortfall between fleet and book,
  never above the rate cap, never past the unit cap, release only what it took.
  Sized off each lab's own demand curve, which is the forecast every actor has
  at its point in the tick — that is what makes the toggle and the rival rule
  one mechanism instead of two with the same name.
  **Rival allocation sanity** (Jordan's bug report). The defect was the policy
  side, not the fleet math: a rival sizes its training reservation once when it
  opens a run, `_planReservations` honours a manual hold in full, and a lab
  whose book grew afterwards drops paying requests with GPUs sat on a
  reservation the run finishes no sooner for holding.
  `_rebalanceRivalTrainingHolds` scales manual holds down daily against
  yesterday's settled book, never below 20% of the fleet and never upward — a
  valve on the policy's decision, not a second policy outbidding the first. A
  lab that opened the day at 100%-on-training is serving again within 3 days.
  Also: a wound-down lab's fire-sold racks are absorbed into the pools rather
  than evaporating, which makes market-wide fleet conservation an exact daily
  invariant; the new passes run *after* the day's actions so the instant-actions
  contract still holds; and `normalizeComputeMarket` loads a Cycle 3 save
  without granting or destroying anything.
  Harness (`computev2-before` -> `computev2-after`, seeds 1-3): all seven
  endings hold on all three seeds and both anomaly detectors stay silent on all
  21 runs. Median net/day and final cash: frontier $12.2k/$9.77M ->
  $15.1k/$11.65M; cheap $3.7k/$12.66M -> $3.4k/$12.95M; open $11.2k/$7.29M ->
  $13.4k/$8.10M; enterprise $34.3k/$17.27M -> $36.5k/$16.60M. Every identity is
  a little better off for one reason: the pools open at 0.85x their own list
  against Cycle 3's 0.9x of the reference, so early rent is ~20% cheaper and the
  labs renting hardest gain most.
  Player-not-starved gate, measured per order rather than asserted from a
  constant: worst wait from cash-out to racks-online was 54 days (frontier, all
  three seeds), 29-39 (enterprise), 35 (open). Nothing was ever clamped.
  Retunes, all with in-file reasoning: `compute-market.spec.ts` rewritten around
  what v2 supersedes (the shelf, the lead-time dial, the market-wide rent band)
  while keeping every Cycle 3 contract that survives; `gpu-market.spec.ts`'s
  "clamps to the shelf" becomes "never clamps"; `cycle11-financing-full-run`'s
  seed-7 shares re-pinned (OpenForge 41.7% -> 44.1% at CheapMind's expense, the
  passive player 0.653% -> 0.628%).
  Left open: compute contracts (the stretch item, cut as planned — it is the
  headline of the next compute cycle and also answers Cycle 3's note about a
  rental re-pricing daily); hyperscalers cannot fail; order cancellation and
  resale stay out of scope; and producer capacity *falls* toward its floor in
  runs where labs rent rather than buy, so a late-game buying spree meets a
  smaller fab than the one that opened the game — deliberate lag, worth a
  playtest look before calling it a feature.

- **Cycle 4 — training-run depth.** (ideas.md #3) Chinchilla explainer,
  capability RANGE projection, dataset selection per pretrain.
- **Cycle 5 — UX pass.** Pause-reason banner, auto-name fix, vitals fix,
  single runway selector, store selectors.
- **UI drill-down pass — SHIPPED 2026-07-27.** Spec and delivery notes in
  `docs/design/ui-drilldown-pass.md`. Every dashboard vital is clickable
  (demand, compute, revenue, cost, net, share, valuation), market share is a
  stacked area with segment tabs and a %/absolute-tokens toggle, the
  capability-per-dollar board is a live chart again, the Market tab gained a
  you-vs-the-field comparison table, and the Compute tab shows the shared
  shelf's supply/demand flows against the spot price. Valuation became a
  daily mark: `markValuationDaily` runs the same `computeValuation` the
  quarter close runs over the quarter's revenue run rate, so the live number
  lands exactly on the close's number on day 90 instead of jumping to meet
  it. Engine additions were three read-only `DayStats` fields
  (`costBreakdown`, `revenueQuarterToDate`, `valuation`); everything else is
  a pure view-model in `src/ui/` with executed tests. Ranked problem 16
  (no-selector re-renders) improved rather than regressed: MarketTab and
  ComputeTab moved onto selectors and every new component uses them. Ranked
  problem 8 shrank by one: the Cycle 7 share-chart source-grep is now an
  executed test against the `shareSeries` view-model.

- **GPU allocation fix batch — SHIPPED 2026-07-27.** Four defects in
  `_planReservations`, the one place a day's fleet splits between training
  reservations and serving headroom. Related to ranked problem 13 (GPU vitals
  lying about idle capacity): the vitals were reporting a plan that was itself
  wrong, so the numbers now agree because the plan does.
  1. *Phantom degradation (P0).* Headroom was sized from the **uncontested**
     `dailyDemandTokens` while `_serveDaily` settles against the **contested**
     `contest.playerRequests`. A lab carrying the competitive halo
     (1.75 leader x 1.35 trusted) is asked for well over its own demand curve
     — ~1.24x in the new fixture — and an AUTO run ate the gap. Measured:
     18.66% degradation on a fleet that could serve the whole book, violating
     the v2.3 contract "auto training never causes degradation". The quiet
     test fixture uses `rivals: []`, which is exactly why nothing caught it:
     uncontested, the two sizings agree by accident. `_planReservations` now
     takes the contested map and reads it the way `computeDailyServing` does.
  2. *Final-day reservation squat (P1).* A run one GPU-day from done still
     withheld its whole 90-GPU reservation. `_plannedManualHold` caps a hold
     at `_remainingGpuDays`, and the cap lands *before* `idle` is computed, so
     the freed 89 reach auto runs and serving the same day.
     `_shareIdleAcrossAutoRuns` applies the same cap to auto runs and
     re-shares what it frees.
  3. *Silent AUTO starvation (P1).* An auto run pinned at zero for days logged
     nothing. `_warnOnStarvedAutoRuns` now names both claimants.
  4. *Same-day rental ghost capacity (P2).* `_releaseRunRentals` runs inside
     `_advanceTraining`, after the plan fixed `freeGpus` from the pre-handback
     fleet, so serving ran on 250 GPUs of a 100-GPU fleet.
     `_servingGpusAfterTraining` re-checks headroom against the fleet still on
     the floor, for the player and for rivals, and `_chainPosttrain` clamps
     its inherited reservation the way `startPosttrain` already does.
  Harness (`gpufix-before` vs `gpufix-after`, seeds 1-3, 1080 days): the
  endings table is unchanged — all seven policies keep their ending on all
  three seeds — and outcome magnitudes move under 3% (open final cash
  $7.18M → $7.32M, frontier net/day $20.4k → $20.8k, enterprise cash
  $16.89M → $16.47M). The one real movement is `starve-inference`, whose
  seed spread collapsed from 18.5% to 0.0% (min cash $9.00M → $11.04M): the
  policy reserves its whole fleet on purpose, and the rental clamp made its
  collapse consistent across seeds instead of seed-dependent. Still
  `operatingCollapse` on all three.
  Left open: a chained post-train still inherits the pretrain's *number*, so
  a manual 90-GPU pretrain chained to a 100k GPU-day post-train keeps a
  concurrent AUTO run at zero indefinitely. That is the player's own
  reservation and `tests/engine/bench-split.spec.ts` locks the inheritance as
  a v2.6 contract, so this batch made it *audible* (the new warning) rather
  than silently changing it. If pre-allocated post-training should default to
  auto-reserve instead, that is a design change with its own contract test.
  DECIDED (Jordan 2026-07-27): keep inheriting the manual hold. The warning
  is the fix; the reservation is the player's own choice.

- **Bench-at-ready fix + harness anomaly scan — SHIPPED 2026-07-27.** One
  defect and the instrument that should have caught it.

  *The defect (playtest report, Jordan: "all the added demand goes to my
  old-gen model that i didn't change lol").* `_BENCHMARK_STATUSES` in
  `src/engine/_market.ts` counted `ready`, so a trained-but-undeployed model
  went straight onto the capability board. That seized `playerBenchmarkRank`
  #1, which switched on `benchmarkLeaderHalo` (`MARKET_LEADER_SHARE_MULTIPLIER`
  1.75) for the whole lab — a real multiplier on real contested demand,
  landing on whatever the lab happened to be *serving* that day, paid for a
  model no customer could reach. Measured in a fixture: the old serving
  model's book went 237 → 501 M tok/day the day after completion, with
  nothing deployed.

  *The rule now.* `isBoardEligible` — `serving` and `openWeights`, matching
  what price/perf already used — is the single predicate for every public
  board. `benchmarkLeaderboard`, `playerBenchmarkRank`, the knowledge and
  alignment boards, benchmark saturation (`_maxBenchmarkCapability`) and
  rival catch-up (`_bestPlayerCapability`) all read it, so the downstream
  consumers — endings, the quarter rank-hype bonus, the `Reach benchmark
  rank #1` guidepost, telemetry's `benchmarkRank` — cannot disagree, because
  they all key on the one rank. This also makes the two sides symmetric: a
  rival's published `capability` has always moved only on deploy
  (`_projectRivalActions`), and the player is now held to the same rule.
  Announcement buzz is deliberately kept — a completed pretrain still pays
  `HYPE_ON_MODEL_COMPLETE` and the momentum kick. What moved to deploy day is
  the *ranking* and the demand that rides on it.

  Harness (`benchfix-before` vs `benchfix-after`, seeds 1-3, 1080 days): the
  endings table is **unchanged** — all seven policies keep their ending on
  all three seeds. The bench-rank trajectory shifts by about a quarter (every
  policy now opens Q1 at rank 5, and the frontier lab reaches #1 in Q5 rather
  than Q4) because a model earns its ranking on deploy day. Frontier median
  net/day $20.8k → $12.2k — that gap *was* the unearned halo. Enterprise
  served share 23.1% → 27.7%; final cash moves under 6% for every identity.
  Retuned: `tests/engine/rivals.spec.ts` "grants the rank bonus only when the
  player rank improves" left its successor sitting `ready` at the quarter
  close and expected rank #1; it now deploys the model the day it lands,
  which is what a player chasing the rank does anyway. The contract it pins
  is unchanged.

  *The instrument (Jordan: "stuff like this should be getting caught in our
  telemetry/tools for playtesting").* `src/harness/anomalies.ts` is a small
  registry of detectors run over every settled day inside `runAutoplay`.
  Findings ride on `AutoplayRun.anomalies` into the per-run JSON and open
  `report.md` as an Anomalies section.
  1. *demand-jump.* A lab's requested demand moving >25% day over day with no
     market act behind it.
  2. *idle-fleet-degradation.* A lab dropping requests while
     `gpusServing / (1 - degradation)` fitted inside `freeGpus`.

  The load-bearing design is what does **not** count as an explanation.
  Deploys, reprices, open-weights releases, deprecations, rival exits and
  trust-bar crossings all re-divide a contested pool, so they excuse a move —
  market-wide for one tick, or a full `LAUNCH_RAMP_DAYS` for the lab that
  shipped. A model finishing training does not: that is buzz, it is bounded,
  and it cannot buy a quarter of a lab's book. An announcement next to a jump
  is filed as a *candidate cause* — a lead — never as a reason to stay quiet.
  Reading `modelReady` as an explanation would have made the detector
  complicit in the exact bug it exists for.

  Thresholds are measured, not guessed: across 7 policies x 3 seeds x 1080
  days the unexplained tail topped out at 42% (a trust-bar crossing, which is
  now an accepted explanation), and the idle-fleet check needed an absolute
  one-GPU floor so a lab with no fleet at all is not read as one with spare
  capacity. Post-fix both detectors are silent on all 21 balance-gate runs,
  which is the regression guard `tests/harness/anomaly.spec.ts` asserts.
  Replayed against the pre-fix engine, the scan reproduces the playtest
  report verbatim: `d277 You demand moved +113.2% (217 -> 464 M tok/day) with
  no market act behind it | leads: own modelReady (day -1); benchmark leader
  FrontierMax -> You (day -2)`.

  `slow-deployer` in `src/harness/policies.ts` is the probe that shapes that
  day on purpose — train a frontier model, hold it READY for ten days, then
  ship. It is a probe, not an identity: no ending is claimed for it and it
  stays out of `POLICY_IDS`, so the balance gate is untouched. Probes are
  registered as factories (they may keep per-run memory) and get a daily
  decision clock, since a ten-day hold cannot be timed on the identities'
  90-day cadence; the identity runs are bit-identical either way.

  Left open: `benchmarkLeaderHalo` and `trustedLabHalo` are step functions on
  continuous variables, so a lab creeping across a threshold moves every
  lab's book on one tick with nobody having acted. The detector now treats
  the trust crossing as an explanation, which is honest but is also the
  detector conceding a design wart. If those halos should ease in rather than
  snap, that is a market-truth change with its own contract test.

Ordering rationale: instrument before balance (evidence over vibes); market
truth before difficulty tuning (no point tuning a fake market); rival
failure states before compute contention (stakes first, then scarcity);
scarcity before training depth (a deeper training decision is only
interesting once the compute it spends is genuinely scarce).

---

## Rivals buy compute + serve-first (2026-07-28) — shipped

The compute market's missing demand side and the third report of the same
allocation defect, closed together. Full notes, numbers and gate tables:
docs/design/compute-market-v2.md, "Rivals buy compute, and serve their book
first". In one line each: a rival's serving forecast was structurally zero, so
an auto-reserved run took its whole cluster and CheapMind served nothing on 127
of 1080 days while holding $30M; `gpusRequested` gives every actor a forecast
that survives a day it served nothing; `RivalComputePlan` gives every doctrine a
rent-versus-own decision gated on cash *flow*; and a third anomaly detector,
`starved-serving`, guards the class permanently.

### Difficulty: the baseline, and what was deliberately not done

Items 3 and 4 of this cycle's brief — reactive rival releases, price wars keyed
to share erosion, a steepened scaling law — were **dropped on Jordan's
instruction** partway through: he wants a playthrough with the new rent and
compute mechanisms in his hands before choosing a difficulty direction. Nothing
in this cycle touches release cadence, price anchors or `SCALING_K`. What
follows is the measurement, so the conversation starts from numbers.

**The frontier crown is decided once and never contested.** Across seeds 1-3,
quarter closes only:

| identity | median quarters at #1 | median first quarter at #1 | quarter closes by leader |
| --- | ---: | ---: | --- |
| frontier | **8** | **Q5** | You 24, FrontierMax 12 |
| cheap | 0 | never | FrontierMax 36 |
| open | 0 | never | FrontierMax 36 |
| enterprise | 0 | never | FrontierMax 36 |
| mediocre | 0 | never | FrontierMax 36 |

Unchanged by this cycle (8 quarters at #1, first at Q5, both before and after).
**Three lead changes across all 21 runs** — one per frontier run, at the Q4/Q5
boundary, and never back. No rival has ever re-taken the benchmark lead in any
scripted run. That is the shape behind "I just always go frontier": the
identity does not merely win, it stops being contested in Q5 and the remaining
eight quarters are administration.

The harness now measures this directly — `AutoplayQuarterSample.benchLeaderLab`,
`AutoplayFinalSummary.quartersAtRank1`, and a "Who held the bench lead" report
section — so any future difficulty pass has a before to point at.

What a difficulty pass would most plausibly reach for, in the order the evidence
picks them, recorded here and *not* implemented:

1. **Rivals chase the player and only the player.** `TrainingProfile.playerLead`
   is negative for all four doctrines (frontier: -2), so FrontierMax explicitly
   targets two capability points *below* the player's best and stops. The
   benchmark leader is unopposed by construction, not by economics. Making the
   target `max(player, current bench leader) + lead` with a positive frontier
   lead is the smallest change with real teeth — and the one most likely to
   need a re-tune of everything else.
2. **Release cadence is a calendar, not a response.** `releaseIntervalQuarters`
   is 2 for every doctrine regardless of standing. A lab that has lost the lead
   should be shipping sooner; the Cycle 2 pivot machinery already detects share
   erosion and would carry the signal.
3. **The scaling law reprices every run for the player too.** `SCALING_K`
   changes are the one lever here that cannot be made rival-only, so it wants
   before/after projections on identical scripted runs before it is touched.

Also worth having on the table before that pass: rivals now serve essentially
100% of their books (see the compute note's "Left open"). A market where every
competitor is flawless has no failure to exploit, and `autoRentFleetMultiple` is
the dial.

## Distillation parked, and the portfolio table trimmed (2026-07-28) — shipped

Two playtest-driven changes, one balance-bearing.

**Distillation is OFF this build** (`constants.ts` `DISTILLATION_ENABLED = false`).
Jordan's verdict: a distilled student reaches ~90-95% of a much larger teacher
at a quarter of the serving cost once the RL upgrades are on it, for 10% of the
teacher's compute. That is not a strategy, it is a free seat on the
price/performance frontier — every identity's best move became "train a
teacher, then distill it", which makes the other three identities worse
versions of the cheap one. The rework it is waiting for is the espionage pass
in `docs/ideas.md` ("Distillation rework: espionage distillation").

Parked, not deleted. `src/engine/featureFlags.ts` holds the live read; the
action, the compute law, the bench inheritance and the research node all stay,
unreachable. One gate in the canonical `distill` case covers the player and
every rival (one executor, so parity is a single line). `canFocus` refuses the
research node, which is also the whole rival gate — both roadmap readers
already filter through it — and `advanceResearchBy` makes the unlock effect
inert so a stale save cannot resume its way back into the feature. The suite
exercises **both** flag states: the mechanics contracts (bench split, params
factor, canonical parity) flip it on and keep pinning the laws the rework will
inherit.

**The cheap identity had to be rebuilt around it.** The scripted `cheap` policy
was a distillation script: train a 12,000 GPU-day teacher, spend a tenth of it
on a quarter-sized student, sell the student at $1.75. It now buys the same
serving economics honestly — it *trains* small (2.5B, a quarter of
`REFERENCE_PARAMS_B`) on a bigger budget and runs the throughput chain
(quantization → speculative decoding → scaling recipes → MoE). The scaling law
charges `(paramsB/reference)^0.5` inside the log, so the parameter discount now
costs ~6 capability instead of being free, which is exactly the trade a value
lab should be making. Guidance was rewritten to say so: the unreachable "ship a
distilled model" milestone (nothing else in the engine lifts `stats.efficiency`
above 50) became "ship a right-sized model".

Harness (seeds 1-3, events off, `distoff-before` -> `distoff-after`), median
net/day and served share:

| policy | before | after |
| --- | --- | --- |
| frontier | +$15.1k / 14.5% | +$20.1k / 15.1% |
| cheap | +$654 / 45.2% | +$6.4k / 50.7% |
| open | +$4.6k / 17.8% | +$3.2k / 17.3% |
| enterprise | +$19.4k / 15.0% | +$21.9k / 16.1% |
| mediocre | -$6.6k / 11.9% | -$6.6k / 11.8% |

All seven endings hold on all three seeds; no anomaly in 21 runs. The cheap
identity's crown is *not* harder — it is a better business than it was
(+$654/day -> +$6.4k/day, $11.5M -> $15.1M final cash) because it stopped
selling volume at $1.75. What got harder is the setup: the cheap route now
costs a real 16,000 GPU-day run instead of 1,200 GPU-days of leftovers.

The Pareto/frontier chart loses its distilled points. Those were the corner of
the chart that made the picture uninteresting — a cluster of high-capability,
near-free models that dominated everything else by construction. What is left
is a frontier every point on which somebody paid full price for.

**A note on the rivals, and a follow-up.** CheapMind was the only rival program
that distilled, and taking it away made CheapMind *stronger*: on the Cycle 10
seed-seven snapshot its share goes 45.4% -> 48.1%. A rival holds one training
slot at a time, so the distill spent the slot its next pretrain wanted —
measured on that seed, the distilling CheapMind ends with an eight-model ladder
peaking at capability 39 and $14.4M, against a seven-model ladder peaking at 43
and $16.3M without. It also advertised the 2.5B student, and a contested pool
prices a lab on the model it is advertising. Distillation dominated in the
*player's* hands, where the teacher is a real frontier run, and was a trap in a
scripted cheap rival's.

Left open, deliberately: CheapMind no longer has a sub-reference-size model at
all, because `TrainingProfile` has no `paramsB` and `trainingTarget` does not
account for one. The player's cheap route is now small-parameter and the
rival's is not, which is a parity gap in the *doctrine* even though the action
gate is at parity. Giving rival training profiles a size — and teaching
`trainingTarget` to divide by the params factor — is the natural follow-up, and
it needs its own before/after because it moves every pinned market snapshot.

**Portfolio table: top five, with a way to see the rest.** Jordan: "the number
of models gets quite large... I'd rather we just show the top 5 or so models,
ranked at the top by capability, with a 'view more' button". `src/ui/modelPortfolio.ts`
owns the ranking (deprecated last, then capability descending — one comparator
for both views, so expanding never reshuffles what is already on screen) and
the two rows that are never hidden: anything with a run in progress, and the
selected model. The expand preference lives in `chartPrefs`' module-level
memory alongside the share chart's.

## Balance pass 2 (2026-07-29) — capability matters, rivals get ambitious — shipped

Jordan's 2026-07-28 playtest, in his words: CheapMind retrains the same 10B
model forever and caps around 62; FrontierMax sits on cash and idle GPUs and
under-invests in training; only 10B rival models are ever trained; FrontierMax
never prices to compete on capability per dollar; consumers overall are too
price-sensitive — enterprise and developers should pay up for the frontier;
margins should compress as competitors strengthen. "We all fight for spots on
the Pareto frontier."

Three fronts, one cycle. Every constant this pass touched is inside a marked
`=== BALANCE PASS 2 ===` block in `src/engine/constants.ts` or carries its
measurement in a comment beside it, so the queued **difficulty presets**
(ideas.md, "Difficulty levels") can overlay the block as a unit — the preset
shape is `Partial<Record<keyof Balance2Constants, number>>` merged over the
defaults at `createInitialState`, plus the four `TrainingProfile` fields the
same pass moved (`playerLead`, `capabilityStep`, `maximumBaseCapability`,
`minimumTrainingDays`), which is the whole rival-ambition axis in four numbers.

### A. Capability matters (ranked problem #10, closed)

`SEGMENTS` gained a per-segment `capabilityExponent`; `CAPABILITY_DEMAND_EXPONENT`
survives as the default and as massMarket's own value.

| segment | elasticity | capability exponent |
| --- | --- | --- |
| developers | 1.5 -> **0.9** | 2 -> **2.6** |
| enterprise | 0.7 -> **0.5** | 2 -> **2.8** |
| massMarket | 1.8 (unchanged) | 2 (unchanged) |

The acceptance fixtures (`tests/engine/balance2-capability-matters.spec.ts`)
price three offers a buyer could actually be choosing between — capability 70 at
$15, capability 50 at $8, capability 28 at $4 — and ask who wins:

| segment | before (winner) | after (winner) |
| --- | --- | --- |
| developers | 1.07 / 1.40 / 1.24 (**mid**) | 1.67 / 1.22 / 0.51 (**frontier**, 3.3x the budget model) |
| enterprise | 1.48 / 1.17 / 0.60 (**frontier**, 1.26x the mid one) | 2.10 / 1.12 / 0.31 (**frontier**, 1.87x the mid, 6.7x the budget) |
| massMarket | 0.94 / 1.49 / 1.63 (**budget**) | unchanged (**budget**) |

Player share by segment at the final quarter close, seeds 1-8, is the macro
read (new harness section):

| identity | developers | enterprise | massMarket |
| --- | --- | --- | --- |
| frontier | 19.6% -> **34.8%** | 23.6% -> **34.8%** | 7.5% -> 2.2% |
| open | 22.1% -> 25.4% | 27.6% -> 18.4% | 8.4% -> 5.6% |
| enterprise | 18.4% -> 17.6% | 31.4% -> 15.7% | 5.8% -> 1.9% |
| cheap | 63.0% -> 66.8% | 47.7% -> 44.2% | 45.0% -> **63.4%** |

The frontier identity is the one this front was for, and it doubles its share of
both professional segments while shedding the massMarket — which is the shape
the change is asking for. The `enterprise` identity's drop is a price decision,
not the elasticity: it now lists at $16 rather than $14 (see below).

**What did NOT move, and it is the honest headline.** The cheap identity's
served share went 51.4% -> 59.4%, not down into the 30s. The diagnosis is not
elasticity, it is the scaling law. `PARAMS_CAPABILITY_EXPONENT` is 0.5, so
shrinking a model 4x costs only 6 capability points: the scripted cheap identity
trains a 2.5B model to capability 83.5 and sells it at $2.10, which is not a
cheap weak model but a **frontier-class model at a quarter of the serving cost**
— genuinely Pareto-dominant, and therefore correctly winning every segment
including the two that now buy on capability. Fixing that means moving
`PARAMS_CAPABILITY_EXPONENT`, which is a player-facing law and deserves its own
cycle and its own before/after. Queued in ideas.md. The `efficientUtility`
crown's criteria were NOT weakened; the identity keeps it on merit at all eight
seeds, and it had to cut its price $2.50 -> $2.10 to hold it against a CheapMind
that now reaches 37 capability points per dollar.

### B. Rival training ambition and parameter variety

`TrainingProfile` gained `paramsB` / `minimumParamsB` / `maximumParamsB`, scaled
linearly with the lab's fleet against `RIVAL_PARAMS_FLEET_REFERENCE` (200), and
`trainingTarget` finally divides by `(paramsB/ref)^PARAMS_CAPABILITY_EXPONENT` —
the missing term that made every rival solve the scaling law as though it were
training a 10B model, which is exactly what it then trained.

The floor is applied in *reference-size* days, before that division. Applied
after, a doctrine's `minimumGpuDays` turned into free capability the moment it
trained big: FrontierMax's 1,200-day minimum landed a 44B model at capability 68
in Q1 instead of 61, and it held 83 by Q3 with the player still on its opening
model.

Model sizes actually trained, pooled across 56 runs:

| lab | before | after |
| --- | --- | --- |
| CheapMind | 1 distinct: 10B | **16 distinct: 2.75B - 4.25B** (median 3.74B) |
| EnterpriseAI | 1 distinct: 10B | **85 distinct: 12.8B - 28B** (median 23.2B) |
| OpenForge | 1 distinct: 10B | **86 distinct: 16.4B - 32B** (median 26.4B) |
| FrontierMax | 1 distinct: 10B | **21 distinct: 44B - 80B** (median 75.4B) |

(The 10B in each "after" range is the inherited launch model from
`createInitialState`, which nobody trained.)

Ambition, three changes and one guard:

- `FRONTIER_TRAINING.playerLead` −2 -> **+2**. The old number guaranteed that
  however hard a player pushed, FrontierMax's next run landed two points short.
- `maximumBaseCapability` 83 -> **85**. The second half of the politeness: a
  hard cap that realized at 91.4 against a competent player's 92 meant the lab
  could not take the frontier back however much compute it had. Each point of
  ceiling is worth ~1.14 realized points once its post-train lands; 88 was
  measured too (97.1 realized — FrontierMax then leads every quarter of every
  run and the frontier identity loses its crown outright).
- `capabilityStep` 6 -> **3** for frontier only. Not a softening: it moves the
  doctrine's growth off the metronome and onto the responsive term. At 6 the lab
  reached capability 86 by Q3 against a player still on its opening model and
  then had nothing left to answer the player's first real release with.
- `RIVAL_BENCH_PRESSURE_BONUS` (3): losing the bench to the player adds three
  points to the next run's target **and** shortens the doctrine's release
  cadence by a quarter. Every doctrine, not just frontier.
- Idle-fleet pressure (`RIVAL_IDLE_TRAINING_GPUS` 40, `..._MIN_CASH` $2M,
  `..._MIN_QUARTERS` 1): idle racks plus money plus headroom on the doctrine's
  ceiling pull the next run forward to the quarter after the last release.
  Bounded deliberately — without the clock FrontierMax finished a 1,140 GPU-day
  run every six days and held capability 85 by the end of Q1.
- `minimumTrainingDays` (frontier 45, open/enterprise 40, cheap 30) paces the
  *reservation* rather than throwing every free rack at a run. This is what made
  the difficulty numbers move: a competitor who always answers before the books
  close is a competitor you are never actually ahead of.

### C. Competitive pricing pressure

`dominatingOffer` reimplements the Models tab's Pareto dominance engine-side
(the engine may not import `src/ui`), `competitiveAnchorPrice` extends Cycle 2's
`programAnchorPrice` rather than forking it — a dominated lab aims at the lower
of matching the dominator's capability per dollar and simply pricing under it,
floored at the same `RIVAL_PRICE_PIVOT_FLOOR` (0.5) a strategic pivot stops at —
and `RivalServiceResponse` gained a `dominated-price-cut` rule that closes
`RIVAL_PRICE_UNDERCUT_FRACTION` (0.5) of the gap on the **next** decision,
without waiting out the 30 healthy days a reanchor needs.

Field-wide, this is the margin compression Jordan asked for, and it is caused by
the player being competitive rather than by a global dial. Flagship price at the
close, median across seeds 1-8:

| player identity | FrontierMax | EnterpriseAI |
| --- | --- | --- |
| frontier (Titan-2 cap 95 at $22) | $45.56 -> **$23.72** | $36.16 -> **$22.72** |
| open (Libre-2 at $11) | $45.50 -> **$24.14** | $36.18 -> **$18.67** |
| enterprise (Steady-2 at $16) | $45.49 -> **$24.00** | $36.20 -> **$24.46** |
| cheap (Base-2 cap 83.5 at $2.10) | $23.42 -> $46.28 | $36.23 -> **$23.53** |

The cheap column is the rule working, not failing: a capability-83.5 model does
not dominate a capability-93 one at any price, so FrontierMax is not dominated
and stays on doctrine. Its old $23.42 there was a *pivot* — Cycle 2's cheap
recovery program against a player taking half the market — and that path is
untouched. In a single instrumented frontier run the rule fires 125 times
against 65 healthy reanchors.

Rival **mean net/day over the whole run** moved the other way and it is worth
writing down: CheapMind -$27.7k -> -$20.6k, FrontierMax -$29.4k -> -$21.6k,
EnterpriseAI -$33.6k -> -$26.2k, OpenForge -$12.7k -> -$4.5k. The addressable
market grew, because segment adoption is sized off the best product on offer and
the new exponents raise what a strong model is worth. Prices compressed; the pie
grew more.

### Difficulty, measured

Seeds 1-8, events off, `balance2-before` -> `balance2-after`:

| metric | before | after |
| --- | --- | --- |
| frontier median quarters at bench rank 1 | 8.0 | **5.0** |
| frontier median first quarter at rank 1 | 5 | **4** |
| lead changes across all 56 runs | 8 | **53** |
| quarters a RIVAL took the lead off the player | **0** | **8** |

The frontier run now has an arc instead of a plateau: the player leads at Q4
(90.6 against FrontierMax's 90.2), FrontierMax takes it back in Q5 with a
post-trained 85-base model at 93.5, holds it through Q8, and Titan-2 answers at
95 in Q9. That is one lead-take per frontier seed, against a baseline in which
no rival ever took the lead off the player in any run.

All seven endings hold at every seed from 1 to 8: frontier -> frontierLab,
cheap -> efficientUtility, open -> openEcosystem, enterprise ->
trustedEnterprise, mediocre -> alsoRan, starve-inference -> operatingCollapse
(D540), do-nothing -> marketIrrelevance. Anomaly detectors silent across all 56
runs. Median net/day: frontier +$19.8k -> **+$72.6k**, cheap +$6.6k -> +$5.7k,
open +$3.3k -> **+$9.9k**, enterprise +$21.9k -> +$14.3k, mediocre -$6.6k ->
-$7.0k.

### Scripted identities retuned (competent play in the new market)

The identities are the spec of competent play, so where the new market punished
a habit, the habit changed. Every one of these carries its measurement in-file.

| identity | change | why |
| --- | --- | --- |
| frontier | Titan 40,000 -> **34,000** GPU-days | ships at the start of Q4 instead of Q5, for 1.4 capability points. Holding a finished model for a quarter to make it 1.4 points better misreads what the market pays for — and it is the quarter in which the lead actually changes hands. |
| frontier | build rentals 150 -> **110** | 40 racks of rent for three quarters against a book the lab does not have yet. Survivable while its opening model still sold to enterprises; not survivable now. |
| frontier | Nova-1 priced **$6** through the build | capability 30 has one remaining customer and it is the massMarket. |
| frontier | Titan/Titan-2 $15 -> **$22** | enterprise elasticity 0.5, and the model is nowhere near capacity-bound at either price. |
| cheap | $2.50 -> **$2.10** | CheapMind reaches 37 capability points per dollar now; $2.50 was 33 and second place on the price/perf board. |
| open | $8 -> **$11** | the API book runs 15% degraded, so price is pure margin. At $8 seed 3 closed Q12 at -$673/day and lost the crown on the sound-books gate with ecosystem 96 out of 40. |
| enterprise | $14 -> **$16** | the reliability fix. At $14 it shed ~5% of its book daily and seed 8 closed at trust 69.98 against a bar of 70. Measured: $14 = 22% share / $38k/day / one seed short; $16 = 10.4% / $14.3k / trust pinned at its ceiling on all eight; $20 = 6.2% / $5.3k, robust and no longer a business. Buying the racks instead ($60k each) bankrupted a seed. |

### Pinned tests re-pinned, with reasons in-file

`cycle11-financing-full-run` (eighth re-pin; the passive-player snapshot moves
FrontierMax 12.4% -> 15.5% and EnterpriseAI 4.3% -> 8.7% at CheapMind's and
OpenForge's expense — the elasticity rebalance read on the one seed where nobody
is playing); `compute-market` player-wait bound 2 -> 2.5 quarters and its spread
70 -> 140 days (bigger market, bigger rival fleets, more of somebody else's
datacentre in front of you; the frontier identity still takes its crown on the
212-day seed); `rival-rent-vs-buy` fleet rail 600 -> 800 racks; `gpu-allocation`
fixture fleet 100 -> 160 (its own precondition, not its contract);
`cycle10-rival-service-integration` restated from "no accepted price above the
ceiling" to "no accepted price RAISES a price above the ceiling" (CheapMind now
walks its inherited $4 launch model DOWN through the ceiling) and its rental
high-water from `>` to `>=` its program level (a 3B model carries ~3.5x the
tokens per rack, so the book fits); `autonomous-rivals` re-pointed the cheap
lab's strategy signature from "visibly reprices" — which was the inherited model
drifting to its anchor, an artifact of never shipping — to "visibly trains a
sub-reference-size model", which is the stronger signature and the one this
cycle is about.

### Deferred

- **`PARAMS_CAPABILITY_EXPONENT` and the small-model dominance** above. The
  single highest-value follow-up: it is why the cheap identity still takes 59%
  of delivered tokens.
- **The cheap doctrine does not cut margins over time.** `CHEAP_RIVAL_PRICE_CUT`
  (0.95/quarter) still only moves the vestigial `rival.price` scalar, not the
  model prices its customers see. CheapMind is rarely dominated (it is the
  cheapest thing on sale), so front C never fires for it, and its only price
  campaign is the doctrine anchor rising with capability.
- **`advanceRivalsDaily` still adds `RIVAL_GROWTH` to `rival.capability` every
  day**, on top of everything a rival's training actually earns. It is the last
  piece of the pre-autonomous scalar model and it makes the doctrines' own
  `capabilityStep` numbers read wrong.
