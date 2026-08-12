# AGI Tycoon — Ideas Queue

Living backlog. Consult at the start of every working session; move items to
"In flight" when started and delete when shipped. Add new ideas here the
moment they come up so nothing is lost between sessions.

## The organizing bet (2026-07-06, Jordan + Fable)
**Market segmentation is the base everything branches from.** Core demand and
competitive share now run per segment (developers / enterprise / massMarket),
each weighting knowledge, alignment, price, trust, ecosystem, and model bias
differently. The next depth comes from:
- post-training becomes an interesting decision (aim a model at a market,
  not "click for more number"), with the **alignment tax** (RL bleeds a
  little knowledge — approved: "anything that captures real-life phenomena");
- **data sources** bias models toward segments (cards already carry hooks);
- **momentum & sentiment** attach naturally as per-lab adoption dynamics;
- **marketing budgets** later buy segment awareness;
- **GPU generations/latency** later matter because segments price latency
  differently.

## In flight
0. **Finish-game completion program** (Jordan 2026-08-11; design branch
   `codex/finish-game-experiment`) — turn the integrated `v0.3.0` game into a
   feature-complete `v0.9.x` candidate without changing `main` until Jordan
   approves a tested milestone. The program puts model development first,
   then users/data/loyalty, aggregate-talent research, startup finance and
   company strategy, deeper operations, and the AGI takeoff. Named employees,
   employee loyalty, and poaching use the same talent contract later and do
   not block the first complete AGI arc. The detailed architecture, milestone
   gates, backlog map, and parallel-worktree rules are in
   `docs/design/finish-game-program.md`. The paste-ready persistent goal is in
   `docs/goals/finish-game-goal.md`. **The v0.3.1 stability floor is complete
   on the experiment branch.** It added the save and telemetry boundaries,
   rules and kernel contracts, invariant helpers, the first extracted daily
   system, and the browser smoke path without changing balance. Next is the
   v0.4 economic-laws and difficulty slice: remove free rival capability,
   retune the scaling law with evidence, make CheapMind change real margins,
   smooth market halos, and ship the three measured preset openings.

0. **Adaptive rival agency** (Jordan 2026-07-07; Codex worktree
   `codex/agi-autonomous-rivals`, 2026-07-26) — competitors become autonomous
   actors with the same action contracts available to the player. Canonical
   action parity, actor-attributed telemetry, four strategy programs, and actual
   portfolio-based market competition are shipped. Dated market memory and
   temporary, evidence-backed cross-strategy responses are now implemented:
   core identity stays stable, active programs can react to completed share
   erosion for a bounded window, and every response is visible and
   actor-attributed. Shared serving settlement and normalized actor-day
   operating books are also shipped: competitors now earn only realized
   revenue, face compute shortfalls, and take the same outage/trust and daily
   cost consequences as the player. Strategy-specific service recovery is now
   shipped too: profitable unmet demand adds bounded rental capacity, while
   uneconomic outages protect serving, repair price, and prefer inference
   efficiency through canonical actions. Quarter-backed valuation, runway,
   offers, founder dilution, and distressed autonomous funding acceptance are
   now shipped through the same canonical action path as the player. Remaining
   agency work is longer-horizon rent-versus-buy planning and a genuinely
   shared compute market, without turning strategies into scripted success
   paths.

## In flight (fable/deeper-replayable, 2026-07-27)
- **Cycle roadmap for deeper/replayable** — see
  docs/design/deeper-replayable-plan.md. Cycle 0 (the instrument) is shipped:
  the run-over policy now lives in `src/engine/endings.ts`
  (`resolveEndingForDay`), `npm run autoplay` plays N seeds x M scripted
  policies headlessly through the real engine and writes per-run JSON plus a
  diffable report, and the telemetry sink has executed in-memory SQLite
  coverage instead of a source grep. Cycle 1 (market truth) is shipped too:
  `src/engine/_contest.ts` divides one contested pool per segment across every
  serving lab, the pool is TAM-capped and grows with the frontier's product
  quality, the leader/trust halos are real demand for everyone, and market
  share is served tokens over all served tokens. A `mediocre` scripted policy
  joins the harness as the failure gradient.
  Cycle 2 is shipped: investor patience gives rival financing a memory,
  an insolvent lab with no round left announces a wind-down on The Wire and
  exits thirty days later (fleet fire-sold, weights opened or shelved per
  doctrine, contested share redistributing to whoever is still trading),
  rival price repair is bounded and mean-reverting toward doctrine, pivots
  finally move the price tag, and a crown now requires the last closed
  quarter to have been net non-negative. All four scripted identities crown
  *and* pay for themselves (net/day +$4.5k to +$40.8k on seeds 1-3).
  Cycle 3 is shipped: there is now ONE compute market on `GameState` — the
  player and all four rivals buy and rent off the same shelf, the spot price,
  the delivery lead time and the rental quote are all re-derived from what is
  left of it every single day, and `state.seed` finally reaches four bounded
  stochastic inputs so two runs of the same strategy are different games.
  Compute market v2 is shipped: the shelf is gone, replaced by a producer with
  one shared FIFO order book you place true backorders against (no stock, no
  clamping, atomic fulfilment, ETAs derived from queue position and re-stamped
  daily) and three hyperscaler pools that quote rent off their own utilization
  and compete with the labs for the same production queue. Auto-rent is one
  canonical action honoured daily for the player and every rival, and rivals no
  longer park their whole cluster on a training run while dropping paying
  requests. Notes: docs/design/compute-market-v2.md.
  Next: Cycle 4, training-run depth; then compute contracts.
  Builds on codex/agi-autonomous-rivals (rival agency via action parity —
  ideas item "Rival agency" is now substantially shipped there, with gaps
  documented in the plan).
- **UI batch 2 — SHIPPED 2026-07-27.** The lab event spine, clickable lab
  profiles, event markers on every day-indexed chart, day-0 dashboard
  prefill, the served drill-down wiring, the market-wide compute-in-transit
  strip and live training-run ETAs. Notes in
  docs/design/ui-drilldown-pass.md ("Batch 2").
- **UI batch 3 — SHIPPED 2026-07-28.** The Events tab (the searchable
  record, with GPU orders and deliveries now on the spine), the per-model
  demand popup, and the Pareto frontier chart. Notes in
  docs/design/ui-drilldown-pass.md ("Batch 3").
- **Distillation disabled + portfolio top-5 — SHIPPED 2026-07-28.**
  Distillation is parked behind `DISTILLATION_ENABLED = false` pending the
  espionage rework (see Queued), the scripted cheap identity was rebuilt
  around small-parameter pretrains plus the throughput chain, and the
  Models portfolio table shows the top five by capability with a VIEW ALL
  control. Notes and harness before/after in
  docs/design/deeper-replayable-plan.md ("Distillation parked").

## Next up (in order)
1. **Deeper market segments** — the per-segment demand/share foundation, the
   Market UI, and (Cycle 1) the contested per-segment pool with quality-driven
   adoption are shipped. Add segment-specific retention, latency sensitivity,
   contracts, awareness, and switching costs. Design doc:
   docs/design/segments.md. Ranked problem #10 (price elasticity dominating
   capability) is CLOSED by balance pass 2, 2026-07-29: `SEGMENTS` carries a
   per-segment `capabilityExponent` and enterprise/developers now pay up for
   the frontier, while massMarket stays price-hungry on purpose. What is left
   of that thread is the scaling law, not the demand curve — see "Small models
   are too good" below.
2. **Demand dynamics: momentum + sentiment** (Jordan: "should be
   implemented sooner")
   - Launch demand ramps in gradually (gaussian-ish S-curve over ~2-3 weeks),
     no more day-one demand cliffs in either direction.
   - Per-lab **momentum**: a velocity term on demand growth that snowballs
     with wins (releases, rank gains, degradation-free streaks) and decays;
     labs can gain/lose momentum semi-independently of capability; a capable
     model from an unknown lab takes time to catch on (marketing will later
     accelerate this).
   - **Sentiment score** (broader than ecosystem): most actions move it —
     price hikes after deployment hurt, price cuts help, effective serving
     helps, bad price-to-performance at release hurts, open releases help.
     Sentiment feeds demand growth and momentum.
3. **Training-run depth + teach the scaling laws**
   - **Training allocation sliders** (Jordan 2026-07-27): a training sub-tab
     showing every active run with a per-run percentage slider over idle
     GPUs, constrained to sum to 100% (raising one lowers the others
     proportionally). Fixes the workflow around the concurrent-training
     stall bug (first run finishes → second must auto-absorb freed GPUs;
     bug under investigation separately) and makes multi-run compute
     strategy a first-class decision.
   - Chinchilla in the UI: show the actual math (compute-optimal
     params/tokens ratios) as an in-game explainer; the projection becomes a
     **capability RANGE, not an exact number** (predictable from data,
     architecture, params — vaguely, like real life).
   - Dataset selection per pretrain (which owned data sources feed this run,
     affecting capability mix and segment bias).
   - Later: live loss curves during training runs.
4. **Difficulty overhaul** — compute constrained EARLY (fewer starting GPUs,
   tighter supply, pricier), scaling law steepened so frontier costs real
   compute, rival rubber-banding / reactive releases and price wars,
   archetype-specific pressures. Evidence: "I just always go frontier."
   *Compute supply is done (2026-07-28):* the pools build continuously and
   were already in the producer's queue before the player's lab existed, the
   fabs opened smaller (200 -> 110/quarter), and a lab may hold only one queue
   position at a time — a hundred units is quoted 86-171 days in the opening
   year against 55 flat before. Still open here: fewer starting GPUs, the
   scaling law, and the archetype pressures.
   *Rivals buying is done (2026-07-28):* every doctrine now makes a
   rent-versus-own decision gated on cash flow, and 138 rival orders across the
   21-run sweep (median 24 units, first on D92) keep somebody standing in the
   producer's queue 60-99% of the days in Q7-Q12, against 0-50% before. The
   queue no longer empties after Q2.
   *Deliberately NOT done, on Jordan's instruction 2026-07-28:* reactive rival
   releases, price wars keyed to share erosion, and the scaling-law steepening.
   He wants a playthrough with the new rent/compute mechanics before choosing a
   difficulty direction. The baseline is now measured rather than felt — the
   frontier identity spends a median **8 quarters at benchmark rank 1, first
   reached in Q5**, and there have been **three lead changes across all 21
   runs**, every one of them the player taking it and none of them a rival
   taking it back. The three levers evidence would pick, with the reasoning,
   are written up in docs/design/deeper-replayable-plan.md ("Difficulty: the
   baseline, and what was deliberately not done"). The most damning of them:
   `TrainingProfile.playerLead` is negative for all four doctrines, so
   FrontierMax explicitly targets two capability points *below* the player and
   stops. The leader is unopposed by construction, not by economics.
   *Also new (2026-07-28):* rivals now serve ~100% of their books, so rival
   outages have effectively stopped. A market where every competitor is
   flawless has no failure to exploit; `autoRentFleetMultiple` is the dial, and
   it belongs to the difficulty pass rather than to the compute one.
5. **Claude playtest** — Fable plays a full run and files mechanical/UI
   findings before the next balance pass.

## Queued
- **Difficulty levels** (Jordan 2026-07-28) — selectable presets at new
  game that tune the numbers driving gameplay and AI decisions: rival
  ambition (playerLead targets), rival decision quality/cadence, market
  contest sharpness, compute scarcity, starting cash/fleet. "The mode I
  want to play" = rivals that fully use their resources and punish idle
  play; easier modes keep today's politer rivals. Implement as a preset →
  constants-overlay so the balance harness can gate each preset.
  **Overlay shape is now prepared** (balance pass 2, 2026-07-29): everything
  that pass moved lives inside a marked `=== BALANCE PASS 2 ===` block in
  `src/engine/constants.ts`, and the rival-ambition axis is four fields on
  `TrainingProfile` (`playerLead`, `capabilityStep`, `maximumBaseCapability`,
  `minimumTrainingDays`). A preset is a partial record merged over the defaults
  at `createInitialState`. The current numbers ARE "the mode Jordan wants" —
  easier presets restore the politer values, which are recorded old→new in the
  plan doc and in the constants' own comments.
- **~~Balance pass 2 evidence (Jordan playtest 2026-07-28)~~ — ADDRESSED
  2026-07-29.** All six observations answered in one cycle; full before/after
  in docs/design/deeper-replayable-plan.md, "Balance pass 2". Headlines:
  per-segment capability exponents (enterprise 2.8/elasticity 0.5, developers
  2.6/0.9, massMarket untouched) so the professional segments pay for the
  frontier; rival `TrainingProfile` gained a params dimension, so model sizes
  now run 2.75B (CheapMind) to 80B (FrontierMax) instead of 10B everywhere;
  FrontierMax aims AT the player instead of two points under; and a dominated
  lab cuts price toward competitiveness, which halves FrontierMax's and
  EnterpriseAI's flagship prices against a competitive player. Difficulty:
  frontier median quarters at bench rank 1 8 → 5, and rivals take the lead off
  the player 8 times across seeds 1-8 where the baseline recorded zero.
  Future tie-in still open: richer model metrics (vibes/identity) later justify
  premium prices.
- **Distillation rework: espionage distillation** (Jordan 2026-07-28,
  after temporary disable) — **DISTILLATION IS DISABLED AS OF THIS BUILD
  (2026-07-28):** `DISTILLATION_ENABLED = false` in
  `src/engine/constants.ts`. The action is refused for the player and every
  rival, the research node is unfocusable and its unlock is inert, and the
  Models tab shows a one-line disabled panel. Nothing was deleted — flip the
  constant and the whole mechanic comes back; contract tests exercise both
  states. Notes and the harness before/after in
  docs/design/deeper-replayable-plan.md ("Distillation parked").
  The rework itself: distill from YOUR models (safe, known
  qualities) or risk distilling from RIVAL models via their APIs, picking
  up their unique qualities. Risk = getting caught (real world: ToS bans,
  canary/watermark detection); mitigation is an ongoing cost (proxies,
  VPNs, server farms) that scales with how much you pull. Getting caught:
  trust/sentiment hit, maybe API cutoff event. Depends on models having
  distinct identity (below) — parked until then.
- **~~Rival training profiles have no parameter size~~ — SHIPPED 2026-07-29**
  in balance pass 2. `TrainingProfile` carries `paramsB` / `minimumParamsB` /
  `maximumParamsB`, scaled by fleet against `RIVAL_PARAMS_FLEET_REFERENCE`, and
  `trainingTarget` divides by the params factor with the doctrine's
  `minimumGpuDays` floor applied in reference-size days (applied after, the
  floor became free capability). Measured distribution and the re-pinned
  snapshots are in the plan doc.
- **Small models are too good: `PARAMS_CAPABILITY_EXPONENT`** (Fable
  2026-07-29, surfaced by balance pass 2 — the highest-value balance follow-up)
  — at 0.5, shrinking a model 4x costs only ~6 capability points while
  quadrupling serving throughput, so the scripted cheap identity trains a 2.5B
  model to capability 83.5, sells it at $2.10, and is genuinely Pareto-dominant:
  it holds 59% of delivered tokens and wins the two segments that now buy on
  capability. The elasticity rebalance could not fix this because it is not an
  elasticity problem. Raising the exponent (0.8-1.0) makes small mean *small*
  and gives big models a reason to exist; it is a player-facing law, so it needs
  its own cycle and its own before/after.
- **The cheap doctrine never cuts margins** (Fable 2026-07-29) —
  `CHEAP_RIVAL_PRICE_CUT` (0.95/quarter) still only moves the vestigial
  `rival.price` scalar, not the model prices customers see, and CheapMind is
  rarely *dominated* (it is the cheapest thing on sale) so balance pass 2's
  dominance cut never fires for it. Jordan's "cut margins harder" is only half
  answered.
- **`advanceRivalsDaily` still hands out free capability** (Fable 2026-07-29) —
  `RIVAL_GROWTH[strategy]/90` is added to `rival.capability` every single day on
  top of everything the lab's real training earns. Last piece of the
  pre-autonomous scalar model; it makes each doctrine's `capabilityStep` read
  wrong (frontier's 3 realizes as ~7/quarter).
- **Model identity beyond three numbers** (Jordan 2026-07-28, deserves a
  deep dive) — more benchmarks, plus qualitative "vibes": accumulated user
  perceptions like personality, steerability, reliability-under-pressure —
  ultimately expressible as numbers but EARNED through usage history, not
  set at training. Prereq for espionage distillation ("their unique
  qualities"), richer segments, and marketing. Design doc before any
  cycle.
- **AGI endgame: the intelligence explosion** (Jordan 2026-07-28, the
  title's promise) — a capability threshold where models improve
  themselves and iteration accelerates toward superintelligence. Paths in:
  user-data flywheel (free tokens for data sharing / free tier as data
  mining / API data-retention toggle that erodes trust), and SYNTHETIC
  DATA AT SCALE as a first-class budget pool, not a research checkbox.
  Full design thinking in docs/design/agi-endgame.md (drafted 2026-07-28)
  including the reality-grounding Jordan asked for.
- **Research programs gated by talent** (Jordan 2026-08-06) — replace
  research-as-a-flat-upgrade with funded programs that improve data quality,
  synthetic-data curation, token efficiency, architectures, and research
  methods over time. Money and compute are necessary but not sufficient:
  each program needs enough relevant talent. Ship the first version with
  aggregate talent domains/capacity so the model-development and AGI loops do
  not wait for the much larger individual-employee game. Individual
  researchers, hiring, loyalty, and poaching can later implement the same
  talent interface without rewriting research.
- **Customer loyalty and switching costs** (Jordan 2026-08-06) — once the
  user-count demand model exists, track earned loyalty by segment and possibly
  by model/lab. Reliability, satisfaction, price history, model identity, and
  trust build retention; outages, exploitative data retention, and abrupt
  price changes spend it. This is the player-facing form of the deeper-segment
  retention/switching-cost item, not a generic permanent demand bonus.
- **Individual employees, employee loyalty, and talent poaching** (Jordan
  2026-08-06; deliberately later) — named researchers and operators have
  domain skill, status goals, compensation, attachment to teams, and loyalty.
  Labs can recruit rivals' talent with money, title, mission, resources, or
  prestige; retention depends on whether employees feel valued. This is a
  substantial management sub-game and should follow the aggregate talent gate,
  model-development loop, and user/data economy rather than block them.
- **Funding lifecycle and incumbent asymmetry** (Jordan 2026-08-06) — start
  as a startup with limited founder cash and a Series A process instead of an
  unexplained cash pile, then support later rounds with valuation, dilution,
  runway, investor terms, and down-round pressure. Contrast the startup with a
  cash-flow-funded incumbent that does not need external capital; the startup's
  route to victory is disruption, focus, and faster compounding rather than
  matching the incumbent's opening balance sheet. Research real funding-round
  mechanics before the design cycle; reuse the existing offer/dilution engine
  where it fits.
- **Priority pricing / queue auctions for compute** (Jordan 2026-07-28,
  playtest first-thoughts on v2: "day 1 it feels too easy to secure cheaper
  compute") — paying more buys queue position: either (a) a priority
  premium at order time that jumps you ahead of standard orders (with the
  jumped parties' ETAs honestly restated — and maybe told on the Wire who
  jumped them), or (b) a periodic auction for the production run where
  bids clear top-down. Rivals and hyperscalers bid per doctrine and cash.
  Interacts with day-1 pricing (opening spot may simply be too cheap
  relative to demand) and probably lands best alongside multi-year compute
  contracts (committed volume vs spot priority = the real-world split).
  No changes yet per Jordan — gather full-playthrough evidence first.
- **UI batch 4 seeds (from the rival-compute cycle, 2026-07-28)** — (a)
  rival auto-rent visibility: lab profiles/cards show a rival is
  auto-renting, its caps, and racks held by the switch (today
  telemetry-only); (b) rival capex rationale: RivalDecisionTelemetry now
  carries computeRuleId/computeOrderedUnits/computeRationale ("cheap orders
  25 GPUs: renting costs $16,400/qtr against $14,571 to own over 7q") —
  surface as a Wire line or order-queue tooltip; (c) honest fleet reading:
  ActorDayStats.gpusRequested replaces the gpusServing/(1-degradation)
  derivation that lies on zero-serving days.
- **Users, not just tokens: per-segment user counts + WAU/MAU valuation**
  (Jordan 2026-07-28) — each segment carries a COUNT of individual users,
  with tokens/day per user drawn from a right-tailed distribution (a small
  share of power users burns most of the tokens — lognormal/power-law per
  segment; enterprise likely fatter-tailed than massMarket). Demand tokens
  become emergent (users × their draw) instead of a single pool number.
  Track WAU/MAU as first-class metrics and key VALUATION substantially on
  them (user-based multiples — realistic for consumer AI) rather than pure
  revenue run-rate. Ties into the untouched model EFFICIENCY stat later:
  token-efficient models serve more users per GPU, so efficiency becomes a
  user-capacity lever, not just a cost lever. Big engine change — touches
  contest/demand, valuation, telemetry; deserves its own design doc before
  a cycle.
- **Pareto frontier: ghost retired releases** (Jordan 2026-07-28, small UI)
  — show ALL historical releases on the Pareto chart, with no-longer-
  purchasable models (deprecated, shelved-on-exit) rendered as dimmed
  ghosts at their final price/capability; frontier math stays
  purchasable-only. Lets you watch the frontier's evolution — where old
  models once stood vs. today's line. Needs release history retention for
  models that leave state (the event spine has release day + launch price;
  final stats may need a tombstone record).
- **Ease the halo step functions** (Fable 2026-07-27, market truth follow-up)
  — benchmarkLeaderHalo (1.75x) and trustedLabHalo (1.35x) are step functions
  on continuously drifting variables: a lab creeping across trust 70 or the
  bench lead flipping re-divides every lab's book in one tick with nobody
  acting. The anomaly detector has to accept these crossings as
  "explanations", which is the instrument conceding a design wart. Ease the
  halos in over days (or make them smooth functions of the gap) with a
  contract test; re-baseline the harness after.
- ~~**Pareto frontier chart**~~ **SHIPPED 2026-07-28** as `THE FRONTIER —
  WHAT YOU CAN BUY TODAY`, Market tab, under capability-per-dollar. Every
  purchasable model (the engine's own `isBoardEligible` /
  `pricePerfEligibleRivals`), price on a log axis against capability,
  doctrine colours, the player's points larger with a rim. Filled = on the
  frontier, hollow = dominated; hover is a card that says *which* model beats
  it, click opens the lab. `src/ui/paretoFrontier.ts`.
- **UI batch 3 scope note (2026-07-28, closed)**: Events tab, per-model
  demand popup, Pareto frontier chart — all three SHIPPED on
  fable/deeper-replayable. The other three — hyperscaler cards, the producer
  order queue, and the auto-rent toggle + caps — were pulled forward and
  shipped the same day, because Jordan could not see the compute market he
  was being asked to play against. The Compute tab carries the producer's
  whole FIFO (positions, units, locked price, live ETA, your row emphasised),
  a compact card per pool, and the auto-rent switch. Notes:
  docs/design/compute-market-v2.md ("Pre-batch-3 fix cycle") and
  docs/design/ui-drilldown-pass.md ("Batch 3").
- ~~**Events tab**~~ **SHIPPED 2026-07-28** as a main-nav tab between Market
  and Finance: every event by every lab, grouped by quarter then day, newest
  first, with per-lab and per-type filter chips, lab names opening profiles
  and model names opening that lab's catalogue entry. The spine gained a
  `compute` category (GPU orders placed and delivered, derived from the
  producer's FIFO — no engine state added), so the hyperscaler pools appear
  as buyers that are deliberately not doors. `src/ui/eventLog.ts`.
  *Left open:* the log's filters are its own state, not the charts' — see the
  reasoning in `eventLog.ts`. If a player ever asks for one shared filter,
  that is a deliberate redesign, not a wiring job.
- ~~**Per-model demand chart popup**~~ **SHIPPED 2026-07-28**: clicking a
  model NAME in the portfolio (the row still selects) opens a drawer with
  asked-vs-delivered tokens/day, the model's own price moves as dashed
  verticals, and fill / unserved / price-move counts in the header.
  `src/ui/modelDemandSeries.ts`. *Player models only:* `DayStats.models` is
  the player's own per-model book and a rival equivalent does not exist —
  adding one is an engine change, deliberately not smuggled into a UI batch.
- ~~**Hyperscalers as market actors — compute market v2**~~ **SHIPPED
  2026-07-28** (fable/deeper-replayable). Three pools — Stratus Cloud (300
  racks, lists 1.05x), Meridian Compute (250, 1.0x), Nimbus Spot (170, 0.85x)
  — each quoting off its own utilization on a convex curve (0.85x below a 70%
  knee, squared to 2.0x at full). Renting draws down a *named* pool
  cheapest-first and bills pool by pool; a pool past 72% trailing utilization
  orders 18% of its fleet into the same producer queue the labs stand in, so
  purchase prices and ETAs move in a quarter when no lab bought anything.
  Nimbus sells out first in every run while the market never runs out. Rivals
  rent through the same pools and the same action. Notes:
  docs/design/compute-market-v2.md.
  *Still queued from this item:* **multi-quarter compute contracts** (lock rate
  + reserved capacity, take-or-pay) — the stretch item, cut as planned, and now
  the headline of the next compute cycle; and subletting your own excess
  compute. Hyperscalers also still cannot fail.
- ~~**GPU order backlog + production ramp**~~ **SHIPPED 2026-07-28** as *true
  backorders* (Jordan's freshest reading, 2026-07-27/28): there is no stock at
  all. Every purchase is a committed backorder in one shared FIFO queue against
  production that has not happened yet, the cash leaves at order time, and
  nothing is ever clamped or refused. Lead time is never a curve — it is
  derived from queue position (units ahead + all of your own units, over
  today's production rate, plus a 10-day shipping floor) and re-stamped daily,
  so it keeps moving after you sign. Fulfilment is atomic, which makes order
  *sizing* a decision: one 300-unit order is quoted 145 days, three 100s are
  quoted 55/100/145. Production chases the order book from two quarters ago,
  closing 45% of the gap, capped at 1.25x a quarter; spot price reads backlog
  depth in quarters of production.
- ~~**Rivals buy GPUs / rival auto-rent / serve-first**~~ **SHIPPED
  2026-07-28** (fable/deeper-replayable). `src/engine/ai/RivalComputePlan.ts`
  is a fifth rival responder: auto-rent on unconditionally with doctrine caps
  that tighten while a lab's last closed quarter burns cash, and at most one
  committed purchase a day, gated on the one-position rule, cash *flow* rather
  than cash on hand, `spot / ownershipHorizon + opex` against today's cheapest
  quote, and affordability. A lab never targets owning more than it already
  operates, which is what keeps a purchase a financing decision rather than an
  expansion one. The serve-first half is the same cycle: a rival's serving
  forecast was structurally zero (`demandBase` is never written back onto a
  rival's models), so an auto-reserved training run took the whole cluster —
  measured at CheapMind serving under 5% of its book on 127 of 1080 days while
  holding $30M. `gpusRequested` fixes it at the source and a third anomaly
  detector, `starved-serving`, guards the class forever. Notes:
  docs/design/compute-market-v2.md ("Rivals buy compute, and serve their book
  first").
- ~~**Rival GPU allocation sanity**~~ **SHIPPED 2026-07-28** with compute
  market v2 (and properly closed by the cycle above). The remaining defect was the policy side, as flagged: a rival
  sizes its training reservation once when it opens a run and never revisits
  it, and `_planReservations` honours a manual hold in full — so a lab whose
  book grew afterwards drops paying requests with GPUs sat on a reservation the
  run finishes no sooner for holding. Fixed without giving rivals auto-reserve
  (which would have meant moving their planning into `_settleRivalDay` and is
  still the tripwire in `gpu-allocation.spec.ts`):
  `_rebalanceRivalTrainingHolds` scales manual holds down daily against
  yesterday's settled book, never below 20% of the fleet and never upward — a
  valve on the policy's decision, not a second policy outbidding it. A lab that
  opened the day at 100%-on-training is serving again within three days. Rivals
  also rent when the marginal token pays, through the same auto-rent mechanism
  the player's toggle uses.
- **Espionage / competitive intel track** (carved out of the shipped lab
  profile, 2026-07-27) — the lab profile page ships showing EVERYTHING about
  every lab, as a debug tool. The full-game version obscures most of a
  rival's detail and unlocks it progressively through a research track,
  with estimates and error bars before then. The gate belongs in exactly one
  place: `buildLabProfile` in `src/ui/labProfile.ts`, which is where the
  comment marking it already sits — every surface reads the profile it
  returns, so nothing can leak what the builder withheld.
- **Rivals run multi-model price ladders** (Jordan 2026-07-27) — rivals
  should keep several models deployed at once at different price points
  (flagship premium + cheap workhorse), with capability and lab priorities
  determining each price. Today rival portfolios effectively lead with one
  strongest offer per segment; a ladder makes their market presence—and the
  price/perf frontier—much richer. Engine: RivalPolicy deploy/pricing logic.
- ~~**Dynamic rent autoscale**~~ **SHIPPED 2026-07-28** with compute market v2
  as `setAutoRent`: a canonical action carrying an enable flag, a
  `maxRatePerQuarter` cap and a `maxGpus` cap, honoured by one daily engine
  pass for the player and every rival alike. It rents the shortfall between the
  fleet and the serving book (plus manual training holds, with 5% headroom),
  never from a pool quoting above the cap, and releases only what it took and
  only once the fleet has real slack. Sized off each lab's own demand curve,
  which is the forecast every actor has at its point in the tick — and what
  makes the player toggle and the rival rule one mechanism rather than two with
  the same name. **Needs UI**: the toggle and the rate cap are engine state
  with no surface yet.
- **Contracted rental rates** — a rental currently re-prices to the live quote
  every day, so a lab that rents 150 GPUs for a three-quarter training run is
  fully exposed to the scarcity it created by renting them. A signed rate for
  the life of a run (with a premium for the certainty) would make the
  rent-versus-own decision a forecast instead of a gamble. Surfaced by
  Cycle 3, where this nearly bankrupted the scripted frontier identity.
- **Marketing tab + budget** (expanded, Jordan 2026-07-27) — a whole tab, not
  just a spend slider: budget grows hype and, over time, overall TAM (ads
  literally expand the addressable market). Multiple campaign styles —
  positive marketing vs attack ads vs developer evangelism etc. — with
  different targets (own hype/awareness, rival sentiment, segment TAM) and
  different risk profiles (attacks can backfire on trust/sentiment).
  Advertising a model can matter more than its capability; buys segment
  awareness and momentum. Future-future per Jordan; keep behind the demand
  dynamics + difficulty work.
- **GPU generations + VRAM + latency bench** — hardware generations with
  different VRAM/tokens-per-second; VRAM gates hosting large models;
  latency becomes a tracked bench that segments price differently.
- **Loss curves** — live training-run loss visualization.
- **Balance pass, round 2** — winning-doesn't-pay is FIXED in Cycle 2 (crowns
  require a non-negative last closed quarter, and the scripted identities were
  made competent enough to clear it: rent for bursts, keep shipping, size
  capacity on served tokens rather than uncontested demand). Still open here:
  the 60-day action lull, and validating the v2.6 pass via telemetry/runs.db.
- **Price elasticity outweighs capability** (ranked problem 10) — a contested
  market pays far more attention to price than to capability, which is why the
  cheap identity takes ~57% of delivered tokens for the smallest net of the
  four. Wants a deliberate economy pass, not a share ceiling.
- **Rival exits are unreachable inside 12 quarters** — the wind-down/exit path
  works end to end (measured: four rivals exit between D1898 and D2874 when a
  cheap-identity run continues past the horizon), but no rival dies to
  competent scripted play inside the game's own 12-quarter window. If
  late-game consolidation is meant to be a live pressure rather than a
  theoretical one, rival cost structure is the lever.
- **Financing is asymmetric** — investor patience is a rival-only mechanic.
  The player's offers are still unconditional and undilutable-forever. Making
  it symmetric is a real design decision (it makes a losing run harder to
  rescue), deliberately deferred rather than smuggled in.
- **Alignment gameplay hooks** — beyond the bench: trust recovery, incident
  risk, enterprise gating (partially superseded by segments).
- **Mid-game decision pressure** — event cards are temporarily deprecated while
  the core simulation is deepened; prefer endogenous demand shocks, rival
  pressure, and GPU price movement when this work resumes.
- **Navigation overhaul** — Cycle 12 shipped the focused command-center pass:
  the full advisory guide now has its own tab, only the live next move stays in
  the main flow, and simulation controls remain sticky while scrolling.
  Revisit the broader tab layout / information architecture after another
  full-run review.
- **Subscription plans + rate limits** — post-MVP monetization layer.
- **TAM eras via events** — paused with event cards; revisit after the core
  simulation can produce legible booms and winters through player and rival
  behavior rather than using them as the primary source of run variance.
- **Flavor pass** — headlines, investor memos, ending epilogues.
