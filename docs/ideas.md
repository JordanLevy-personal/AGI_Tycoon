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
  Next: Cycle 4, training-run depth.
  Builds on codex/agi-autonomous-rivals (rival agency via action parity —
  ideas item "Rival agency" is now substantially shipped there, with gaps
  documented in the plan).
- **UI batch 2 — SHIPPED 2026-07-27.** The lab event spine, clickable lab
  profiles, event markers on every day-indexed chart, day-0 dashboard
  prefill, the served drill-down wiring, the market-wide compute-in-transit
  strip and live training-run ETAs. Notes in
  docs/design/ui-drilldown-pass.md ("Batch 2").

## Next up (in order)
1. **Deeper market segments** — the per-segment demand/share foundation, the
   Market UI, and (Cycle 1) the contested per-segment pool with quality-driven
   adoption are shipped. Add segment-specific retention, latency sensitivity,
   contracts, awareness, and switching costs. Design doc:
   docs/design/segments.md. Open question surfaced by Cycle 1: price
   elasticity dominates capability once demand is contested (a $4 model beats
   a capability-70 model at $15 in massMarket by ~8x), which is why the cheap
   identity now takes ~46% of delivered tokens. That is ranked problem #10 in
   docs/design/deeper-replayable-plan.md and is worth its own pass.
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
5. **Claude playtest** — Fable plays a full run and files mechanical/UI
   findings before the next balance pass.

## Queued
- **Ease the halo step functions** (Fable 2026-07-27, market truth follow-up)
  — benchmarkLeaderHalo (1.75x) and trustedLabHalo (1.35x) are step functions
  on continuously drifting variables: a lab creeping across trust 70 or the
  bench lead flipping re-divides every lab's book in one tick with nobody
  acting. The anomaly detector has to accept these crossings as
  "explanations", which is the instrument conceding a design wart. Ease the
  halos in over days (or make them smooth functions of the gap) with a
  contract test; re-baseline the harness after.
- **Events tab** (Jordan 2026-07-27, UI batch 3 headline) — a main-nav tab
  with the full chronological event log across all labs (releases,
  post-train enhancements, exits/wind-downs, funding, price changes),
  grouped by quarter/day, reusing the batch-2 event spine and its per-lab +
  per-type filters; rows link into lab profiles. The Wire stays the
  recent-activity ticker; this is the searchable record.
- **Per-model demand chart popup** (Jordan 2026-07-27, UI batch 3) — click
  a model name in Models & API → popup chart of that model's tokens/day
  over time, requested vs served lines (the gap = undersupply), with the
  model's own price-change markers overlaid (event spine) so price
  elasticity is readable before repricing. Data already in
  dailySeries.models.
- **Hyperscalers as market actors — compute market v2** (Jordan + Fable
  2026-07-27) — split the compute market into a producer (the NVIDIA-like
  supply/backlog) and 2-3 hyperscaler entities that buy fleets from the same
  shelf the labs buy from, and rent capacity out. Rent price follows each
  hyperscaler's utilization (labs renting more → utilization up → rent up);
  sustained high utilization makes hyperscalers order more GPUs, arriving
  through the production-lag backlog — so purchase prices move even when no
  lab is buying, and the rental pool stops being a magic number. Keep them
  simple state machines (fleet, utilization, pricing rule, standing orders),
  not full agents; rivals rent through the same pool (parity). Layer on:
  **multi-quarter/multi-year compute contracts** (lock rate + reserved
  capacity for N quarters, take-or-pay — you pay whether you use it or not;
  merges with the queued "contracted rental rates" idea and gives
  hyperscalers guaranteed revenue that funds their expansion). Later still:
  subletting your own excess compute / selling contract capacity back.
  Sequencing: build on GPU order backlog + production ramp below — the
  hyperscalers are the demand side of that backlog.
- **GPU order backlog + production ramp** (Jordan 2026-07-27) — orders queue
  against a backlog; price follows a supply/demand curve and production
  catches up with a ≥2-quarter lag, so a long backlog means a long wait.
  Show delivery ETA estimates for pending orders. Extends Cycle 3's shared
  market (which already has scarcity pricing + stretched lead times) with an
  explicit order queue and lagged production response. Rivals size their
  purchases from cash on hand + training/inference needs.
- **Rival GPU allocation sanity** (Jordan 2026-07-27, bug-flavored) — rivals
  are seen with fleets idle while training, or 100% of GPUs on training
  (serving nothing). They should rebalance train/serve splits like a
  competent operator and rent extra when it pays. Check
  RivalOperations/RivalPolicy fleet math against actor_days telemetry.
  Partly addressed by the GPU allocation fix batch (2026-07-27): rival
  serving headroom no longer counts rentals a completed run already handed
  back. Still open is the *policy* side — rivals only ever reserve manually
  (`RivalPolicy.startPretrain/startPosttrain`), never auto-reserve, so they
  cannot soak their own idle fleet. That is also what lets rivals plan
  reservations before the market is contested; the tripwire is in
  `tests/engine/gpu-allocation.spec.ts` ("keeps rival training runs manual"),
  and giving rivals auto-reserve means moving their planning into
  `_settleRivalDay` first.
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
- **Dynamic rent autoscale** (priority bumped, Jordan 2026-07-27) — toggle:
  automatically rent hyperscaler GPUs beyond the owned fleet whenever serving
  demand needs them. Worth more since Cycle 3: the rental rate is a live
  quote now, so an autoscaler is a real bet on where the shelf is going
  rather than a convenience.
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
