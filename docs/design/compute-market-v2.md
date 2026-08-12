# Compute market v2 — hyperscalers + dynamic rent

**SHIPPED 2026-07-28** on fable/deeper-replayable. Delivery notes, measured
numbers and the one cut item are at the bottom under "As shipped".

Jordan approved the direction
2026-07-27 ("first i think we want hyperscalers as a separate entity from
the frontier labs" + "lets plan the next engine cycle with hyperscalers
added and dynamic rent"). Builds on Cycle 3's single shared market and
absorbs three queued ideas: "Hyperscalers as market actors", "GPU order
backlog + production ramp", "Dynamic rent autoscale", plus the
"Rival GPU allocation sanity" bug-flavored item (rivals sizing compute is
core to this cycle).

## Entities

**The producer** (NVIDIA-like, one). Owns manufacturing:
- `productionPerQuarter` chases trailing total demand (labs + hyperscalers)
  with a ≥2-quarter lag; daily trickle delivery (Cycle 3's flow survives).
- **True backorders** (Jordan 2026-07-27, supersedes Cycle 3's lead-time
  curve entirely): all purchases join a FIFO order queue, and you can order
  GPUs that are NOT in stock — the order is a committed purchase placed in
  line against future production, real-life "backordered for years" style.
  Lead time is never a curve or a dial: it is DERIVED — units queued ahead
  of you ÷ current production rate (+ fixed shipping floor). It therefore
  *continues to move after you order*: production ramping up pulls your ETA
  in, a hyperscaler placing a giant order behind you doesn't touch you, but
  a backlog that grew before you ordered means you waited longer from the
  start. The displayed ETA per order is exactly this estimate, recomputed
  daily. **Atomic fulfillment** (Jordan 2026-07-27): an order ships only
  when ALL its units are covered by accumulated production — never
  partially. Production accrues daily against the queue head; when it
  covers the whole head order, it ships as a lump and the queue advances.
  **One open order per lab** (Jordan 2026-07-28, amending the sizing
  example below): a lab may hold exactly one queue position at a time, so
  3×100 is a *sequence*, not a burst — you order a hundred, wait for it to
  ship, and only then order the next hundred, into whatever the market has
  done to the price and the backlog while you waited. Sequential staging
  still puts the first third of your capacity on the floor about ninety days
  earlier than one 300-unit lump would, which is the trade; what you pay for
  it is three trips through a price you cannot see in advance, and a market
  that has been ordering into the queue in front of you the whole time.
  Spot price from a supply/demand curve on backlog depth (replaces
  the Cycle 3 scarcity band as the *purchase* price driver). Cash is
  committed at order time (that is what "committed to purchase" means);
  cancellation, deposits, and secondary-market resale are explicitly
  out of scope for v2 (queued ideas if wanted).

**Hyperscalers** (2-3, simple state machines — NOT full agents):
- State: `fleet`, `rentedOut`, `standingOrders`, `pricingRule`.
- Rent quote = base × convex utilization curve (cheap below ~70%
  utilization, steep above). Each hyperscaler quotes independently; labs
  rent from the cheapest with capacity (one "pool" per hyperscaler).
- Expansion rule: trailing utilization above threshold → place producer
  orders sized to demand growth (they compete with labs for the same
  backlog — purchase prices move even when no lab buys).
- v1 keeps them unkillable (no bankruptcy); light flavor differentiation
  at most (e.g. one premium-reliable, one cheap-spotty) — optional, cut if
  it complicates balance.

**Labs** (player + rivals, unchanged agency): buy via backlog or rent from
hyperscaler pools through the same canonical actions. Rival parity is a
hard requirement.

## Mechanics

1. **Dynamic rent**: rate re-derives daily from utilization (replaces the
   Cycle 3 scarcity-band rental quote). Renting draws down a specific
   hyperscaler's capacity; releasing returns it.
2. **Auto-rent toggle (player)**: rent automatically when serving needs
   exceed owned+rented fleet, bounded by a player-set max rate ($/GPU/qtr
   cap). Rivals get the same mechanism through their service-recovery
   rules (replacing bespoke rental ramp logic where it conflicts).
3. **Rival GPU allocation sanity**: rivals rebalance train/serve splits
   like competent operators (no idle-fleet-while-training, no
   100%-training-zero-serving), and rent when the marginal token pays for
   it. Verify against actor_days telemetry.
4. **Stretch (cut first if the cycle runs long): compute contracts** —
   lock rate + reserved capacity for N quarters, take-or-pay. If cut, it
   is the headline of the following cycle (Jordan wants it; realism is
   well-established).

## Contract tests (Red first)

- Backlog: FIFO ETA math; ETA lengthens with queue depth; production lag
  (capacity responds to demand from ≥2 quarters ago, not today's).
- Pricing: purchase price monotone in backlog depth; rent monotone in
  utilization; both bounded; recovery when demand fades.
- Conservation: every GPU is in exactly one place (producer inventory,
  backlog-in-transit, hyperscaler fleet, lab fleet) every day — trace
  invariant on all transfers.
- Auto-rent: triggers only when serving exceeds fleet; respects the price
  cap; releases when demand fades; parity between player toggle and rival
  behavior.
- Rival allocation sanity: constructed states where a rival has demand +
  idle fleet while training → it serves; all-training states rebalance
  within a bounded number of days.
- Seeded variance: restock/production noise still flows from state.seed;
  same-seed determinism; cross-seed divergence tests stay green.
- Balance gate: seven-way pattern holds across seeds 1-3 (retunes need
  harness evidence); player-not-starved gate extends to backlog ETAs
  (frontier's Q5 second generation arrives within a bounded delay).

## UI (mechanical surfacing only — no redesign)

Compute tab: hyperscaler cards (fleet, utilization, today's quote), order
list with ETAs, auto-rent toggle + rate cap. The supply-vs-demand chart
gains backlog depth. Big Compute tab UX work stays out of scope.

## Validation

Harness before/after (computev2-before/-after), including per-seed spread;
report GPU purchase price + rent + backlog ETA trajectories for a frontier
run; browser check that Compute tab numbers move daily and ETAs count down.

---

## As shipped (2026-07-28)

Three commits: contract tests (Red), engine (Green), harness. Everything in
"Entities" and "Mechanics" 1-3 landed; the stretch item (compute contracts) was
cut as planned and stays queued as the headline of a later cycle.

### The producer — `src/engine/_producer.ts`

No stock, one FIFO order book. `buyGpus` places a committed backorder and the
cash leaves the same day; nothing is ever clamped or refused, because an order
against production that has not happened yet is exactly what a backorder is.
`orderEtaDays` divides everything ahead of you *plus all of your own units* by
today's production rate and adds `GPU_SHIPPING_FLOOR_DAYS` (10). Every live
order is re-stamped daily, so the ETA keeps moving after you sign: production
ramping pulls it in, an order placed behind you never touches it, and a backlog
that grew before you ordered means you waited longer from the moment you paid.

**Atomic fulfilment** (Jordan, 2026-07-28, superseding an earlier partial-fill
reading of this spec): daily output accrues against the *head* of the queue and
that order ships whole or not at all. This is the rule that makes order
*sizing* a decision. Measured on the opening 200/quarter line: one 300-unit
order is quoted 145 days; the same 300 split into three 100s is quoted 55 / 100
/ 145, so the first third lands roughly ninety days earlier — at the cost of
three queue positions and three backlog-depth prices. An idle line builds
nothing (`buildProgress` resets on an empty queue), because letting it
accumulate would quietly re-create the stock v2 exists to remove.

Capacity chases the order book from `GPU_PRODUCTION_LAG_QUARTERS` (2) quarters
ago, closing `GPU_PRODUCTION_CHASE` (0.45) of the gap, capped at
`GPU_PRODUCTION_MAX_GROWTH` (1.25) per quarter, times the existing seeded
`gpuRestockVariance` (0.15). Spot price reads backlog depth *in quarters of
production* — 500 units is nothing to a fab making 2,000 a quarter and a
catastrophe to one making 200 — through the Cycle 3 curve and band
(`GPU_BACKLOG_PRESSURE_QUARTERS` 1.5, band 0.85x-1.9x, easing 0.06/day).

### Hyperscalers — `src/engine/_hyperscalers.ts`

Three pools with real postures: Stratus Cloud (300 racks, lists 1.05x the
reference), Meridian Compute (250, 1.0x), Nimbus Spot (170, 0.85x). Each quotes
off its own utilization on a convex curve — `HYPERSCALER_RATE_FLOOR` 0.85x below
the knee at 70%, rising squared to `HYPERSCALER_RATE_CEILING` 2.0x at full — so
the last tenth of a pool costs many times the first, and shopping between pools
matters. Renting fills cheapest-first and marks a *named* pool
(`company.rentals`); releasing returns priciest-first; rent is billed pool by
pool, so `gpuMarket.rentPerQuarter` is the cheapest *quote*, not what anyone is
paying. A pool past `HYPERSCALER_EXPANSION_UTILIZATION` (0.72) trailing orders
18% of its fleet into the same producer queue the labs stand in.

The emergent behaviour is the one the spec hoped for: Nimbus sells out first in
every run (peak per-pool utilization 100% on the frontier identity, 80-90%
elsewhere) while the market as a whole never runs out — no rental was clamped
in any of the 21 balance-gate runs.

### Dynamic rent + auto-rent

A new canonical `setAutoRent` action (enabled, `maxRatePerQuarter`, `maxGpus`)
and one engine pass run daily for the player and every rival: rent the shortfall
between the fleet and the serving book plus manual training holds, times
`AUTO_RENT_HEADROOM` (1.05); never from a pool quoting above the cap; never past
the unit cap; release only what auto-rent itself took and only past
`AUTO_RENT_RELEASE_SLACK` (1.25). Sizing off each lab's *own* demand curve
rather than the contested book is deliberate — that is the forecast every actor
has at its point in the tick, and it is what makes the player toggle and the
rival rule one mechanism rather than two with the same name.

### Rival GPU allocation sanity

The defect was not in `RivalOperations` fleet math. A rival policy sizes its
training reservation as a fraction of the fleet when it opens a run
(`reserveFraction`, up to 0.78 for the frontier doctrine) and never revisits
it, while `_planReservations` honours a *manual* hold in full and gives serving
whatever is left — so a lab whose book grew after the run started drops paying
requests with GPUs sat on a reservation the run finishes no sooner for holding.
`_rebalanceRivalTrainingHolds` scales manual holds down, daily, against
yesterday's settled book, never below `RIVAL_TRAINING_HOLD_FLOOR_FRACTION` (0.2)
of the fleet and never upward: a safety valve on the policy's decision, not a
second policy quietly outbidding the first. A lab that opened the day with 100%
of its cluster on a run is serving customers again within three days.

### Also

- A wound-down lab's fire-sold racks are absorbed into the pools instead of
  evaporating, which makes market-wide fleet conservation an *exact* invariant
  (`rival-allocation-sanity.spec.ts` walks it every day for six quarters).
- The producer/hyperscaler/auto-rent passes run *after* the day's actions.
  Load-bearing: `applyActions(s, a)` then `runDay(_, [])` must equal
  `runDay(s, a)`, and a producer that ran first gave the two paths different
  queues to build against.
- `normalizeComputeMarket` migrates a Cycle 3 save: producer and pools start
  empty/idle (they cannot be reconstructed), in-transit deliveries are honoured
  exactly as written, and existing `rentedGpus` are re-attributed onto real
  pools cheapest-first so both sides of every loan agree.
- `GpuMarketState.availableSupply` and `.leadTimeDays` survive with honest new
  meanings — free racks across the pools, and the queue wait a *new* order
  would be quoted.

### Harness (seeds 1-3, events off, `computev2-before` -> `computev2-after`)

All seven scripted endings hold on all three seeds, and both anomaly detectors
stay silent on all 21 runs. Median net/day, served share, final cash:

| identity | net/day | share (served) | final cash |
| --- | --- | --- | --- |
| frontier | $12.2k -> $15.1k | 17.1% -> 17.8% | $9.77M -> $11.65M |
| cheap | $3.7k -> $3.4k | 54.6% -> 56.2% | $12.66M -> $12.95M |
| open | $11.2k -> $13.4k | 29.4% -> 34.4% | $7.29M -> $8.10M |
| enterprise | $34.3k -> $36.5k | 27.7% -> 32.1% | $17.27M -> $16.60M |

Every identity is slightly better off, for one reason: the pools open at 0.85x
their own list rate against Cycle 3's 0.9x of the reference, so early rent is
about 20% cheaper, and the labs that were renting hardest gain most. Rival
exits stay unreachable inside the twelve-quarter horizon — hyperscaler-era
costs did not change that, and were not forced to.

Frontier identity, market shape: spot $60.0k -> $66.8k peak (seed 1) -> $63.4k
end; deepest queue quote 76 days; deepest backlog 123 units; peak rent quote
$13.5k; producer 200 -> 209-244 units/quarter; the pools grow 720 -> 992 racks.

**Player-not-starved gate, as reported rather than asserted:** the worst wait
any player order took, from the day the cash left to the day the racks came
online, was 54 days (frontier, identical on all three seeds), 29-39 days
(enterprise, 4-5 orders), 35 days (open). No order and no rental was clamped in
any run.

### Left open

- **Compute contracts** (the stretch item, cut as planned): lock rate and
  reserved capacity for N quarters, take-or-pay. Jordan wants it and the
  realism is well established; it is the headline of the next compute cycle,
  and it also answers Cycle 3's open note about a rental re-pricing daily.
- Hyperscalers cannot fail. A pool with no customers gets cheap and stays.
- Cancellation, deposits and secondary-market resale of a queued order remain
  explicitly out of scope, as the spec said.
- Producer capacity *falls* toward `GPU_PRODUCTION_MIN_PER_QUARTER` in runs
  where the labs rent rather than buy (open/enterprise end at 152-168/quarter
  against a 200 start). That is the lagged chase working as designed, but it
  means a late-game buying spree meets a smaller fab than the one that opened
  the game — worth a playtest look before deciding it is a feature.

---

## Pre-batch-3 fix cycle (2026-07-28)

Jordan's morning playtest of the shipped v2, and the four things it found.

### 1. One open order per lab

> "you shouldn't be able to have 2 queued orders at a time, it defeats the
> purpose of having to think of how many to order. you do one order, then
> others can order while yours is fulfilled, meaning the price can rise in the
> meantime."

He is right, and it is the hole in the atomic-fulfilment rule. v2 let a lab
hold as many positions as it could pay for, so the sizing decision was
optional: order little and often, never wait, never eat a price move.

`openOrderFor(producer, buyerId)` is the whole rule, and the gate sits on the
canonical `buyGpus` action so the player and every rival hit it identically.
The rejection names the order in the way, its live ETA and its queue position —
"rejected" without a date is not something anybody can act on — and the Compute
tab says the same sentence *before* the click, with the control disabled.

Shipped counts as fulfilled. What is scarce is the position, not the lorry, so
racks already in transit never block the next commitment.

The pools stand in the same single-file line: `hyperscalerExpansionOrder` now
refuses on any open standing order rather than on a fraction of the fleet,
which retired `HYPERSCALER_MAX_ORDER_BOOK_FRACTION`. That constraint turned out
to matter for balance as well as symmetry — see below.

### 2. The pools were missing from a loaded save

> "i don't see the hyperscalers in my new save?"

Half UI (no surface — item 4) and half a real bug. `normalizeComputeMarket`
existed, was tested, and was called by nobody outside the engine's own spec:
the store's `_migrateSave` never ran it. A save written before v2 therefore
loaded with `state.hyperscalers` undefined and crashed on the first tick.

It now runs last in `_migrateSave`, after the rivals are normalized, because it
re-books every lab's rentals onto real pools. `tests/ui/compute-market-save.spec.ts`
walks all three doors: fresh game, autosave and named-slot round-trips, and a
Cycle-3-shaped save migrated on load without granting or destroying a GPU or a
dollar.

### 3. Scarcity was not biting

> "compute seems very abundant... there never got to be a waitlist based on the
> amount available."

**Diagnosis first.** The harness gained a per-quarter read of the producer's
queue — days with anybody in it, backlog depth, the ETA a fresh 100-unit order
would be quoted, and how many orders were in line — plus a `compute-hungry`
probe that keeps one maximal order standing for a whole run. The answer was
blunt: *there was a queue and nobody was in it.* Median queue length on the
frontier identity was 1.0 in Q1 and 0.0 in Q2-Q4 — the player's own order and
nothing else — so the 55-day quote for a hundred units was entirely the
player's own build time. Rivals rent rather than buy, and the pools only built
after trailing utilization passed 0.72, which took most of a year.

**Three levers, in the order the evidence picked them.**

1. *The pools are capacity planners, not panic buyers.* They build toward
   `HYPERSCALER_TARGET_UTILIZATION` (0.62) continuously, counting racks already
   on a lorry so they do not order the same datacentre twice, and commit at most
   `HYPERSCALER_BUILD_MAX_FRACTION` (0.10) of themselves per order. That cap is
   load-bearing: one place in the line means a big order is a long silence, and
   at a third of fleet per order the measured result was 2.5x pool growth with
   an empty queue through Q2-Q4.
2. *The game does not open on an idle line.* Pools open holding
   `HYPERSCALER_OPENING_UTILIZATION` (0.8) of trailing demand, and their opening
   build-out is seeded into the queue at `createInitialState`, through the same
   rule that governs every later one. The opening price and the opening wait are
   then read off that book like any other day's, which is why a fresh run now
   opens at $56.4k rather than a decorative $60.0k.
3. *The fabs are smaller against that appetite.*
   `GPU_PRODUCTION_BASE_PER_QUARTER` 200 -> 110, `GPU_PRODUCTION_MIN_PER_QUARTER`
   120 -> 80. Pool fleets shrank with them: 300/250/170 -> 130/110/80.

**Measured** (seeds 1-3, events off, `prebatch3-before` -> `prebatch3-after`):

| frontier identity, by quarter | Q1 | Q2 | Q3 | Q4 |
| --- | ---: | ---: | ---: | ---: |
| quote for 100 units, before | 68 | 55 | 52 | 60 |
| quote for 100 units, after | **171** | **106** | **95** | **86** |
| days with anybody in the queue, before | 100% | 42% | 0% | 0% |
| days with anybody in the queue, after | **100%** | **100%** | **100%** | **29%** |
| orders standing in the queue, before | 1.0 | 0.0 | 0.0 | 0.0 |
| orders standing in the queue, after | **3.0** | **2.0** | **2.0** | **0.0** |

Every other identity's quote for a hundred units moved from ~55 days flat to
91-104 days flat, because the fabs alone are now most of the wait.

| gate | before | after |
| --- | --- | --- |
| seven endings x three seeds | all hold | all hold |
| anomaly detectors | silent (21 runs) | silent (24 runs) |
| rentals clamped | never | never |
| worst player wait (frontier) | 54d | **121d** |
| worst player wait (open / enterprise) | 35d / 39d | **50d / 65d** |
| pool fleet over the run | 720 -> 992-1148 | 320 -> **696-903** |
| median final cash, frontier / cheap / open / enterprise | $11.65M / $12.95M / $8.10M / $16.60M | $11.01M / $12.73M / $7.45M / $15.70M |

Compute costs more now, so every identity is 2-8% poorer. That is the point,
and it is nowhere near a crown.

**A physics note, for whoever picks this up next.** A *permanently* occupied
queue is incompatible with bounded pool growth: in steady state the pools can
only stay in the line by absorbing the fab's entire output, which means growing
at 25-35% a quarter forever. They stop because they reach their target
utilization, and rental demand plateaus around 330 racks. The missing demand is
the labs: **no rival ever buys a GPU** — they only rent — which is both
unrealistic for frontier labs and the reason the queue thins after Q2 on the
identities that rent lightly. Making rivals own compute is the next lever, and
it was deliberately not taken in this batch because it is a rival-policy change
with its own solvency risk.

### 4. The Compute tab now shows the market

Three panels, pulled forward from UI batch 3.

- **ORDER QUEUE** replaces the old COMPUTE IN TRANSIT strip, which read
  `pendingGpuDeliveries` — the shipped tail — and called it the market. This is
  the producer's whole FIFO: position, buyer, units, the day it was signed, the
  spot price it locked, and today's derived ETA, with the player's row
  emphasised and a summary that says what is worth knowing ("yours is #4,
  behind 32 GPUs of other people's orders"). Shipped racks keep their own list
  underneath. Lab names are doors; pool names are not, because there is no
  hyperscaler profile to open.
- **HYPERSCALERS** is one compact row per pool: fleet, a utilization bar,
  today's quote, its standing order in the same queue you are in, and a chip on
  the racks that are yours. `isCheapestAvailable` marks the pool the next rack
  you rent actually comes from.
- **AUTO-RENT** finally has a switch, with the engine's own defaults, the count
  it is holding, and an honest read on the rate cap — a cap under every live
  quote is a switch that will never fire.

View models are `src/ui/orderQueue.ts`, `src/ui/hyperscalerCards.ts` and
`src/ui/autoRentPanel.ts`; `src/ui/fleetOrders.ts` is gone.

Browser-verified on a fresh run: opening queue Stratus 13 / Meridian 11 /
Nimbus 8 units at 21/30/37 days, $60k locked; a 150-GPU order joined at #4
quoted 159 days, took $8.5M the same day, closed the control, shipped on D156;
pool fleets grew 130/110/80 -> 143/121/105 behind it, and Nimbus's quote rose
from $11k to $19k as it filled, moving the CHEAPEST chip to Stratus. With a
248-GPU training hold on a 250-GPU fleet, auto-rent took 16 racks from Stratus
inside a day and the pool card said so.

### Still open after this cycle

- ~~Rivals do not buy GPUs (above). The single highest-value compute change
  left.~~ Closed by the next section.
- Compute contracts, still the headline of the next compute cycle.
- The Compute tab's rental count input goes stale when auto-rent moves
  `rentedGpus` underneath it — pressing APPLY then releases everything
  auto-rent took. Flagged separately.

---

## Rivals buy compute, and serve their book first (2026-07-28)

The cycle the last two notes both pointed at: "no rival ever buys a GPU" was
flagged as the single highest-value compute change left, and Jordan reported the
same allocation defect for a third time. Both are closed here. Runstamps
`rivalcompute-before` -> `rivalcompute-after`, seeds 1-3, events off.

### 1. Why CheapMind was still serving nobody

The pre-batch-3 cycle shipped `_rebalanceRivalTrainingHolds` and the report kept
coming back, so this time the measurement came first. On the shipped HEAD,
frontier identity, seed 1: **CheapMind delivered under 5% of its book on 127 of
1080 days** while holding $27-30M in cash, and its quarterly mean served share
sat at 42-58% from Q5 onward. It was not fixed.

The half the last fix could not see: **a rival's serving forecast is
structurally zero.** Rival models carry no `demandBase` — a rival's book is
estimated by `estimateRivalDemand` and divided by `_contest`, and never written
back onto the model — so `_servingHeadroomGpus` returns 0 for every rival on
every day. `_planReservations` therefore concludes the whole cluster is idle.

That was harmless while rival runs were all manual. It stopped being harmless in
Cycle 10: `selectRivalServiceResponse` sets `setTrainingAutoReserve` on every
run when serving is unprofitable, and unprofitable serving is the cheap
doctrine's ordinary weather. Auto-reserve means "take only the idle capacity",
which is the *protective* reading — and with a zero forecast it handed the run
the entire cluster. The lab then served nothing, which made its
revenue-per-serving-GPU exactly zero, which is unprofitable by construction,
which kept the rule firing. A closed loop.

`_rebalanceRivalTrainingHolds` could not catch it twice over: it filters auto
runs out by construction, and its `gpusServing / (1 - degradation)` estimate of
the book collapses to zero on precisely the days serving collapsed to zero.

The tripwire in `gpu-allocation.spec.ts` that asserted rivals never open auto
runs had been false since Cycle 10; it only ran thirty days, and the first
auto-reserve lands around D480.

**The fix is a number that exists.** `gpusRequested` — the fleet the day's
*requested* book needed at full service — is computed where the waterfill
already had it (`allocateServingCapacity`) and carried onto every actor's
settled day, player and rival alike. It is the one reading that survives a day a
lab served nothing. `_planReservations` and the auto-rent pass now take the
serving forecast as an argument, because where it comes from differs by actor:
the player's is the contested allocation `_serveDaily` is about to settle
against, a rival's is the larger of its own curve and what the market actually
asked it for yesterday. `_rebalanceRivalTrainingHolds` becomes
`_enforceRivalServeFirst`, unchanged in shape and reading the honest forecast;
auto runs need no valve once "idle" means idle.

**The serve-first contract**, now instrument-guarded forever: a third anomaly
detector, `starved-serving`, asks the question the other two cannot — a solvent
lab, a real book, almost none of it delivered, and GPUs on a training
reservation while that happened. Runway decides solvency rather than cash,
because a lab can be sitting on millions and still be dying; a lab holding
nothing back was simply too small for its book, which is the market working, not
a defect. `RIVAL_SERVE_FLOOR_SHARE` is 0.40, set off measurement: across the
21-run sweep (90,720 lab-days) the worst single day any solvent rival posts is
**50.1%** of its book and the 0.1st percentile is 56%. Before the fix the same
sweep produced days at 0%.

| lab | mean served | zero-served days | starved days | days auto-renting | peak auto-rented | owned start -> end |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| CheapMind | 77.9% -> **99.6%** | 44 -> **0** | 59 -> **0** | 0 -> **972** | 0 -> **146** | 110 -> **195** |
| OpenForge | 100% -> 100% | 0 | 0 | 0 -> 21 | 0 -> 12 | 140 -> **191** |
| EnterpriseAI | 100% -> 100% | 0 | 0 | 0 | 0 | 160 -> **184** |
| FrontierMax | 100% -> 100% | 0 | 0 | 0 | 0 | 220 -> **240** |

### 2. Rent, or own — `src/engine/ai/RivalComputePlan.ts`

A fifth rival responder beside funding, service, response and program,
answering one question a day.

**Renting is unconditional.** No state of a balance sheet makes serving
customers the wrong thing to do, so every doctrine turns `setAutoRent` on with
caps of its own — a rate cap as a multiple of the reference rent, a unit cap
sized off its serving book — and cuts both by `RIVAL_DISTRESS_RENT_CAP_FACTOR`
(0.7) while its last closed quarter says it is running out of road. A 15%
tolerance keeps a standing instruction from re-announcing itself every time the
book moves by a rack: 173 emitted actions in a passive run became 7.

**Owning is gated four times**, in this order:

1. *One lab, one place in the line.* The same rule the player plays under.
2. *Cash flow, not cash on hand.* A lab whose runway is already thinner than the
   runway it insists on keeping after a purchase has answered before the
   arithmetic starts, whatever the balance says. The bar is the doctrine's own
   rather than financing's three-quarter survival line, because committing
   capital is a more conservative act than accepting money.
3. *The arithmetic.* `spot / ownershipHorizonQuarters + GPU_OPEX_PER_QUARTER`
   against today's cheapest live quote. The horizon is doctrine and it is where
   the flavour lives: FrontierMax expects to keep a rack for the rest of the
   game (12 quarters) and owns at almost any quote; CheapMind wants its capital
   back inside 7 and only buys once renting has become genuinely dear — the
   volume math winning rather than a conviction; EnterpriseAI (10) buys steadily
   in the smallest lumps, because a queue position is a long silence; OpenForge
   (9) sits between.
4. *Affordability*, which shrinks an order rather than refusing it.

**The rule that keeps this a compute change and not a difficulty change:** a lab
never targets owning more than it already operates. Buying converts racks it is
already paying rent on into racks it owns and cannot ratchet the fleet upward on
its own. Sized off doctrine ambition alone it compounds — every rack bought
raises the fleet, which raises the ambition — and the first measured build of
this cycle did exactly that: rival fleets 2.4x inside twelve quarters and the
player's cheap identity losing its crown to it.

### 3. What the queue looks like now

138 rival orders across the 21 runs, median 24 units, range 15-60, first at
**D92** and last at D915.

| lab | orders (21 runs) | median units | largest | median day | first |
| --- | ---: | ---: | ---: | ---: | ---: |
| CheapMind | 53 | 25 | 60 | 192 | 93 |
| OpenForge | 52 | 21 | 43 | 538 | 92 |
| EnterpriseAI | 21 | 24 | 24 | 98 | 95 |
| FrontierMax | 12 | 21 | 22 | 128 | 114 |

Days with anybody standing in the producer's queue, by quarter (median of
seeds 1-3) — the number the pre-batch-3 note said could not be held up without
unbounded pool growth, because the labs were missing:

| identity | Q1 | Q2 | Q3 | Q4 | Q5 | Q6 | Q7 | Q8 | Q9 | Q10 | Q11 | Q12 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| frontier before | 100% | 100% | 100% | 29% | 0% | 0% | 0% | 22% | 51% | 0% | 48% | 40% |
| frontier **after** | 100% | 100% | 100% | **100%** | **84%** | **91%** | **40%** | **52%** | **98%** | **92%** | **80%** | 37% |
| open before | 76% | 0% | 0% | 39% | 98% | 96% | 0% | 23% | 0% | 12% | 77% | 73% |
| open **after** | 81% | **91%** | **64%** | 16% | 94% | 90% | **63%** | **89%** | **87%** | **81%** | 57% | **89%** |
| enterprise before | 62% | 0% | 18% | 33% | 96% | 81% | 0% | 16% | 32% | 54% | 93% | 89% |
| enterprise **after** | 80% | **92%** | 33% | 37% | 99% | 80% | **61%** | **92%** | **94%** | **89%** | 90% | 77% |
| cheap before | 100% | 12% | 0% | 0% | 49% | 3% | 93% | 46% | 7% | 46% | 58% | 31% |
| cheap **after** | 100% | **94%** | **69%** | **97%** | **79%** | **96%** | 89% | 14% | 0% | 0% | 0% | 0% |

The cheap identity's queue empties late for an honest reason: it is the one
identity that never buys, so once the rivals near their ownership targets and
the pools near theirs, nobody is ordering.

### 4. Gates

| gate | before | after |
| --- | --- | --- |
| seven endings x three seeds | all hold | **all hold** |
| anomaly detectors (now three) | silent, 21 runs | **silent, 21 runs** |
| rentals clamped | never | **never** |
| worst player wait, frontier | 121d | **121d** |
| worst player wait, open / enterprise | 50d / 65d | **66d / 62d** |
| Q5 probe, worst wait across seeds 1-8 | — | **151d** (bound 180) |
| rival exits | none | **none** |

| identity | net/day | share (served) | final cash |
| --- | --- | --- | --- |
| frontier | $15.1k -> $15.1k | 17.8% -> 14.5% | $11.01M -> $7.80M |
| cheap | $3.4k -> $0.7k | 56.1% -> 45.2% | $12.73M -> $11.47M |
| open | $12.4k -> $4.6k | 34.1% -> 17.8% | $7.45M -> $7.27M |
| enterprise | $34.0k -> $19.4k | 31.9% -> 15.0% | $15.70M -> $12.18M |

**Read this table as a difficulty reading, not a compute one.** Every crown
still lands and every identity still finishes solvent, but the market got
harder, and the cause is not that rivals bought compute — it is that they stopped
giving their books away. A contested pool is zero-sum: the ~10 points of share
CheapMind was dropping every training week were being collected by whoever else
was trading, and the player was often that lab. This is the same bug fix seen
from the player's side of the table, and it is the number to look at before any
deliberate difficulty pass. The open and enterprise identities lost the most
because they were the biggest beneficiaries.

Two harness retunes were forced by rivals that now operate competently, both of
the sanctioned kind — the scripted identity has to be competent enough to clear
the bar it always cleared:

- **The cheap identity ships a second generation** (`Base-2` -> `Mini-2`, Q6) on
  the same clock the other three already use. One Q1 model and eleven quarters
  of coasting was survivable while CheapMind was giving half its book away.
- **The enterprise identity's capacity headroom goes 1.6 -> 1.8.** It used to
  crown on 69.98 trust against a bar of 70.
- **`starve-inference` reserves the whole fleet**, not 95 of 100 racks. That
  remainder used to be a rounding detail; against rivals who serve their books
  the starving lab's demand shrank until five GPUs covered all of it,
  degradation went to zero and trust settled at 42 against a collapse bar of 40.
  A policy called "starve inference" that quietly runs a small profitable
  service is not the control this gradient needs.

### Left open

- **No rival exits yet.** The brief allowed for capex mistakes producing the
  first live exits inside the horizon; none occurred, and none were forced. The
  cash-flow gate is doing its job — no lab ever writes a cheque that breaks its
  own runway — so exits remain what they were: reachable past D1898, not inside
  twelve quarters.
- **Rivals now serve ~100% of their books.** That is the fix working, but it
  also means rival outages have effectively stopped, and with them the Cycle 10
  `unprofitable-service-repair` path in live runs (its rule is unchanged and
  still covered by constructed states). A market where every competitor is
  perfect is not obviously the market we want; the lever is
  `autoRentFleetMultiple`, and it should be pulled deliberately as part of a
  difficulty pass rather than by accident here.
- **Compute contracts**, still the headline of the next compute cycle.
