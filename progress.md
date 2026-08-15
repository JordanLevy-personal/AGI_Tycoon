Original prompt: Turn AGI Tycoon into a deeper, more legible, and more replayable management game. First verify the current repo and existing telemetry. Playtest systematically, identify the biggest simulation, balance, UX, pacing, and strategy problems, then complete repeated improvement cycles. Each cycle must implement a coherent change, add or update tests, run automated validation, conduct a browser playtest, and compare the result against the previous version. Continue until the game has several viable strategies, meaningful failure states, good onboarding, and a polished full run. You may push to a separate worktree that is your own experimental branch, but do not push to main without asking me, i will want to test it myself. I would also like us to focus on making the other company AIs in the game function as autonomous agents, meaning they can take all the same actions as a human can but as an AI, and they should be more competitive than they currently are. and ignore any skills about agent kanban, we will not be using that for now

### Product-direction queue expansion — 2026-08-14

- Jordan made readable charts a core product principle for the remaining game,
  not optional polish. The persistent goal and its checked-in source now
  require decision-useful time-series or comparison charts, pure canonical
  chart projections, accessible fallbacks, and responsive browser evidence.
  The first named gap is the v0.6 user lifecycle: acquisition, switching,
  churn, active users, WAU, MAU, and customer/product mix over time.
- `docs/ideas.md` now queues spectator mode and a richer commercial product
  model. Spectator mode reuses the deterministic engine and canonical policy
  actions. Commercial products separate metered API customers from recurring
  subscription customers, allow one subscription to carry per-model token
  quotas, and require a per-model plus total serving-cost estimate during plan
  creation.
- This is a direction-only update. No engine, UI, schema, balance, or test
  source changed, and the active v0.7 evidence work continues on its existing
  course.

## Workstream

- Experimental branch: `codex/agi-autonomous-rivals`
- Canonical `main` baseline: `79b557b` (`main` ahead of `origin/main` by 28 commits)
- Do not merge or push to `main` without Jordan's approval.
- Agent Kanban skills are intentionally not in use.

## Baseline verification

- Live canonical checkout was clean except for its pre-existing untracked `AGENTS.md`.
- Existing v2.6 worktree is fully ancestor-contained by `main`; it has no unique work.
- Current backlog names rival agency as the top item, followed by a live daily compute market.
- Historical playtest evidence reports an opaque first move, slow rivals, static intra-quarter compute prices, stale old-model demand, and weak segment/satisfaction legibility.
- Untouched branch validation: 27/27 test files and 222/222 tests pass; production build passes with the existing >500 kB chunk warning; lint passes with the existing unused `makeModel` warning.
- Baseline browser at `127.0.0.1:5174`: no console errors. The opening dashboard is visually cohesive but dominated by empty panels and repeats “allocate compute and run” without pointing to the actual first action. `Nova-1` is already serving, and its compute allocation happens automatically on the first tick, so that instruction is inaccurate.
- Passive baseline at the first quarterly check-in: all three rivals release on the same day (D90); the player takes no action, still serves 939M tokens/day, loses only $1.3M in Q1, retains $23.7M cash and an estimated 18 quarters of runway, and remains benchmark/price-performance rank #3. This is weak immediate failure pressure and highly synchronized competition.
- The passive browser run reached D1080 with zero player actions. All three rivals
  continued releasing together on every D90 boundary. The player finished
  capability rank #4 and price/performance rank #3, but still had $3.0M cash,
  $12.7M valuation, trust 17, hype 28, 13 GPUs, and 352M served tokens/day. The
  result was an `ALSO-RAN`, not an operating failure, demonstrating that the
  untouched game permits a largely consequence-free full run.
- The ending rendered the Q4 2029 check-in and `ALSO-RAN` ending dialogs at the
  same time. This obscures the final result and is a concrete full-run polish
  defect.
- The exported passive run is reproducible at
  `work/baseline/passive-full-run.json`: seed 95192, 1080 days, 0 actions,
  12 quarterly reports. Its top-level `ending` is `null` even though the UI
  displayed an ending.
- The local SQLite sink recorded this run only through D180. The browser reached
  D1080 while subsequent large keepalive telemetry POSTs remained pending, so
  current persisted telemetry cannot be treated as complete-run evidence.

## Telemetry review

- Inferred analysis intent: compare rival decisions and outcomes against human-equivalent actions; measure strategy viability, pacing, failure states, and competitive pressure across repeatable seeds.
- Review outcome: `add telemetry`.
- The pre-existing database contains 3 runs, 270 total days, 31 player actions,
  16 events, and 0 endings. Every run stops at D90, so the entire corpus is only
  0.25 full-run equivalents.
- Only 9 of the 16 canonical player action variants appear in those runs. The
  missing actions are training reservation, price change, deprecation, open
  weights, rental changes, distillation, and funding acceptance.
- Current rows cannot distinguish builds or configurations, and day rows omit
  the demand, served volume, segment, model, sentiment, and market-share detail
  needed to compare strategies.
- Cycle 1 will introduce actor-aware action outcomes. The broader catalog will
  distinguish runs/builds, actors, attempted actions, actor-day state, model
  outcomes, market state, and completed-run summaries.

## Strategy-harness audit

These are offline strategy probes used to test whether distinct approaches can
survive and produce different outcomes. They are never runtime paths,
commitments, success requirements, or selected-guide grades.

- The deterministic seed-7 balance suite passes all four intended strategies,
  but the wins are often set-and-forget. Frontier takes actions in only 4 of 12
  quarters; open takes actions in 4 quarters and then goes idle from Q5-Q12;
  enterprise has a six-quarter lull.
- Cheap ends with the efficiency crown but a -$2.28M quarterly run-rate margin.
  Open ends with its ecosystem crown but a slightly negative run-rate margin
  and 52 degraded days in Q12. A crown alone is therefore not sufficient proof
  of a healthy strategy.
- The intentionally starved policy still reaches Q12 with $0.675M cash, despite
  trust 7.4 and only 0.025% share. The passive policy reaches Q12 with $10.8M in
  the deterministic harness. Neither degenerate strategy reaches a terminal
  operating failure.
- Viability gates for the later balance cycle:
  - each intended strategy retains its distinct crown, positive cash, and an
    8-40% final market share;
  - at least 3 of 4 are operating-profitable at Q12, with no chronic late-game
    degradation;
  - each policy acts in at least 8 quarters with no lull longer than 2 quarters;
  - starvation reaches an explicit operating-collapse/bankruptcy outcome by
    Q6-Q8, while passive irrelevance gets a specific loss rather than a generic
    `ALSO-RAN`.
- Rival-agency gates:
  - all 16 `PlayerAction` variants use the shared executor and can be attributed
    to an actor with a deterministic reason/outcome;
  - each rival acts in at least 8 quarters, has no lull over 2 quarters, and
    demonstrates at least 4 strategy-relevant action families;
  - releases are staggered and policies react to market state within one
    quarter.
- Telemetry must reach D1080 with a non-null ending and reconcile terminal
  post-event state before it is used for balance claims.

## Cycle 1 — autonomous action parity

- Implemented deterministic `RivalPolicy` strategies behind a small
  observation/plan interface. Frontier, efficiency, and open-weights rivals now
  issue canonical `PlayerAction` commands through the same executor as the
  player; the old free daily capability growth and synchronized quarterly
  releases are no longer used by the simulation.
- Rival state now carries the same company, model, training, research, compute,
  delivery, data, and funding structures required by all 16 player action
  variants. Legacy saves are normalized on load.
- Every attempted command emits an actor-aware accepted/rejected outcome and a
  deterministic reason. The market tab exposes cash, fleet, real training
  progress, current intent, and next decision day for each rival.
- Telemetry now sends ordered incremental deltas, preserves stable action
  sequence numbers, records actor/origin/status/reason, stores all quarterly
  reports, and persists ending plus terminal state. The ending now supersedes a
  same-tick quarterly check-in instead of stacking two dialogs.
- Contract-first validation went RED with 14 focused failures, then GREEN with
  43 focused tests. The full suite passes 230/230 tests; build and lint pass
  with only the pre-existing bundle-size and unused-test-helper warnings.
- In-app browser comparison:
  - untouched baseline: all rivals released together every D90; passive player
    ended with $3.0M cash, 1.26% share, and stacked Q12/ending dialogs;
  - Cycle 1: real releases occurred on D8 (frontier), D28 (open), and D163
    (efficiency); the market cards showed the underlying actions and progress;
    the full run ended with one ending dialog, $9.3M cash, and 4.6% share.
- The Cycle 1 SQLite run
  `d1ba1a2b-9077-48e8-b1a2-d1095413fa2e` reconciles at D1080 with 1080 day
  rows, all 12 reports, a non-null `alsoRan` ending, terminal state, and nine
  accepted actions attributed across all three rivals.
- Comparison verdict: agency, attribution, staggered releases, full-run
  telemetry, and ending polish improved. Competitive pressure regressed:
  rivals use only four action types and stop acting after D163, letting a
  passive player retain more cash and share than in the untouched build.
  Cycle 2 therefore targets sustained multi-stage programs rather than tuning
  the player around this incomplete opponent behavior.

## Cycle 2 — sustained strategic rival programs

- Added deterministic frontier, efficiency, and open-weights strategy programs
  that use research budgets/queues, data acquisition, owned and rented compute,
  pretraining, post-training or distillation, deployment, pricing, and open
  releases through canonical `PlayerAction` commands. The programs review
  market state continuously instead of ending after one launch.
- Exposed a public `applyRivalActions` adapter over the shared action executor.
  A 16-action parity contract proves that player and rival shells receive the
  same effects, compatibility projections, actor attribution, rejection
  reasons, and warnings.
- Added deterministic cadence and strategy contracts. Across 1080 days, every
  rival acts in at least eight quarters with no lull over two quarters, uses at
  least four strategy families, produces no rejected program actions, responds
  to a capability threat within one quarter, and preserves staggered starts.
- Rebalanced capability-driven demand and lab leadership/trust signals. In the
  deterministic strategy harness, passive share is 1.323%; frontier ends at
  $41.9M cash / 8.3% share with the frontier crown, cheap at $7.2M / 17.6% with
  the efficiency crown, open at $14.3M / 10.3% with the open crown, and
  enterprise at $18.5M / 9.6% with the enterprise crown.
- A browser reload during the first long Cycle 2 run exposed a telemetry cursor
  reset: the recovered tab retried the entire saved history in one keepalive
  request. Added run-scoped acknowledged cursors, defensive validation and
  clamping, and local checkpoint persistence after successful syncs.
- Contract-first validation went RED on missing action parity, short-lived
  programs, weak passive pressure, expensive CheapMind pricing, and nine
  telemetry recovery cases. The final full suite passes 259/259 tests across
  32 files. Production build and lint pass with only the pre-existing
  bundle-size and unused-test-helper warnings.
- In-app browser comparison:
  - Cycle 1 rivals released on D8/D28/D163 and then stopped; the passive player
    ended with $9.3M cash and 4.6% share.
  - Cycle 2 rivals staggered their first releases on D13/D22/D39 and continued
    launching through D908/D939/D952. At the Q6 inspection FrontierMax had
    $52.3M and 300 GPUs, CheapMind $24.5M and 146 GPUs, and OpenForge $31.0M
    and 194 GPUs; all displayed a strategy-specific rationale and next
    decision day.
  - The passive full run ended with one `ALSO-RAN` dialog, $2.5M cash, $9.0M
    valuation, 0.7% share, benchmark rank #4, and price/performance rank #3.
    This is materially stronger competitive pressure than Cycle 1 while still
    leaving the player alive for the later explicit-failure-state cycle.
- The clean browser run
  `5b6e4d13-37ca-4218-bc7b-c804f8c216e1` (seed 11520) reconciles at D1080:
  1080 unique day rows, 110 accepted rival actions, all 12 reports, a non-null
  `alsoRan` ending, and terminal player/rival state. A forced reload after D270
  resumed at D271; the D720 checkpoint and final database both contained zero
  duplicate day rows. CheapMind, FrontierMax, and OpenForge each acted in all
  12 quarters using eight, seven, and eight distinct action types respectively.
- Comparison verdict: sustained autonomy, action breadth, live adaptation,
  competitive pressure, telemetry recovery, and full-run evidence all
  improved. The remaining largest defects are decision legibility/onboarding
  and the generic survival-only loss state, which are the targets of Cycles 3
  and 4.

## Cycle 3 — actionable onboarding and decision legibility

- Replaced the inaccurate “allocate compute and run” opening with a prominent
  command brief. A fresh run now names one executable first move exactly:
  `Models & API → Train New Model → Start pretrain`, including the matching
  1,000 GPU-day / 50 GPU defaults.
- Added four optional player playbooks—Frontier Lab, Efficient Utility, Open
  Ecosystem, and Trusted Enterprise—with strategy-specific milestones and
  crown progress derived from live engine state. The selected intent persists
  through saves/reloads and can be changed without locking the simulation.
- Added an ordered, pure `DecisionRule` advisor. It prioritizes critical
  funding/runway decisions, ready deployments, active training, and
  strategy-specific research/model decisions, then provides a concrete target
  tab/control. Guidance remains separate from React and engine mutation, while
  strategy definitions are substitutable registry entries.
- Every accepted human `PlayerAction` now produces a factual green receipt
  derived from before/action/after state; clamped warnings remain visible
  separately. All 16 action variants are exhaustively formatted, while
  rejected and rival actions never masquerade as player success.
- Quarterly check-ins now lead with the next decision and its cash, runway,
  rank, and training signals. Its CTA closes the report, stays paused, opens the
  correct tab, scrolls to the target, and focuses the exact control. The
  duplicated rival-release block was removed while detailed traces remain
  available below.
- Player-selected intent is now first-class telemetry (`runs.strategy_intent`)
  rather than a fake simulation action. The data catalog was updated to reflect
  the implemented actor attribution/outcome fields and selected playbook.
- Contract-first validation went RED on the missing guidance modules and
  missing telemetry intent. The final suite passes 278/278 tests across 33
  files; build, lint, catalog parsing, and diff checks pass with only the
  pre-existing bundle-size and unused-test-helper warnings.
- In-app browser comparison:
  - Cycle 2 opened on ten KPIs and empty charts with no goal or correct first
    action; accepted clicks often produced no visible feedback, and the Q1
    report was retrospective only.
  - Cycle 3 opened paused with all four paths and the exact first command above.
    Selecting Efficient Utility changed the live milestones and next decision,
    its CTA activated Research and focused the Quantization button, and accepted
    focus/budget/train/deploy actions each produced a factual green receipt.
  - Base completed on D12, the advisor recognized the ready state instead of
    recommending duplicate training, and the player deployed it at $10.
    The Q1 report led with `Unlock Post-training Stack`; its CTA navigated to
    that exact control while time remained paused.
  - Reload at Q2 D1 retained Efficient Utility and one completed milestone.
    SQLite run `db5cd42e-a734-4061-a760-b9efcff38298` (seed 71324) recorded
    `strategy_intent=efficiency`, D90, and the Q1 report.
- Comparison verdict: the first minute now explains how to act, why the action
  advances a chosen strategy, what happened after a click, and what decision
  comes next. Cycle 4 can therefore tune failure/pacing against a legible player
  loop instead of relying on invisible rules.

## Cycle 4 — meaningful outcomes and adoption-gated crowns

- Added a pure ending policy with explicit adoption context and separate crown,
  failure, and survival types. Bankruptcy remains immediate; a lab at or below
  35 trust and 0.5% share after Q6 enters `operatingCollapse`; a solvent,
  uncrowned Q12 lab at or below 2.5% share receives
  `marketIrrelevance`; `alsoRan` is reserved for a credible uncrowned survivor.
- Every strategic crown now requires at least 3% market share. A 100-seed
  stochastic threshold audit found that this preserves 400/400 frontier,
  efficiency, open, and enterprise strategy runs while admitting 0/100 passive
  runs. A 5% gate would have incorrectly rejected 36 viable runs. The Q6
  collapse gate caught 100/100 intentionally starved runs with no Q6-Q8 false
  positives across 500 passive/viable runs.
- Historical Cycle 4 behavior coupled the strategy tracker to the 3% crown
  gate. Cycle 6 supersedes that design: guide ticks now record observations
  only, while ending evaluation independently reads the emergent company state.
- Replaced generic ending copy with an exhaustive, pure presentation model.
  Endings explain decisive share/trust/ecosystem facts and distinguish
  `LAB CLOSED` from `RUN COMPLETE`. The original chosen-path comparison and
  grade recorded here were historical Cycle 4 behavior removed by Cycle 6.
- Terminal telemetry now stores the actual completed quarter instead of the
  engine's next-quarter cursor. The final payload and SQLite terminal JSON carry
  the full ending/crown list plus share, ranks, trust, ecosystem, and ownership.
- Contract-first validation went RED on all six original failure/crown cases.
  Boundary and stochastic coverage now includes pre-Q6 protection, both halves
  of the collapse gate, bankruptcy/irrelevance precedence, the also-ran gray
  band, five event-enabled starvation seeds, every crown, presentation copy,
  and terminal metadata. The full suite passes 315/315 tests across 35 files;
  build, lint, catalog parsing, and diff checks pass with only the existing
  bundle-size and unused-test-helper warnings.
- In-app browser comparison:
  - Cycle 3/Cycle 2 allowed a passive lab to reach Q12 and showed the generic
    `ALSO-RAN` result even below 1% share; crowns did not require adoption.
  - Cycle 4's fresh passive run (seed 6087,
    `57a730d0-b54a-4214-bb87-2f2999ca2c33`) showed the new 3% milestone,
    advanced cleanly through Q6, retained 2.53% share / 52 trust / $17.3M cash,
    and correctly avoided a false early collapse. By D540, all three rivals had
    already produced 65 accepted canonical actions across seven or eight action
    types each.
  - Resuming Q7 exposed a reproducible browser renderer out-of-memory failure
    after hundreds of day-by-day 4x React renders. The server captured
    `DataCloneError: ... out of memory` in React's render measurement path. This
    prevented the terminal overlay comparison in this cycle and establishes the
    concrete full-run stability baseline for Cycle 5.
- Historical comparison verdict: loss states became specific and crowns
  required customers. The then-current guide/evaluator coupling was later
  removed in Cycle 6; final outcomes still explain why the emergent run ended.
  The next polish defect was excessive high-speed UI render cadence.

## Cycle 5 — stable full-run fast-forward

- Added a pure `advanceTickBatch` adapter between the deterministic daily engine
  and the Zustand/UI clock. At 1x it advances one day per 300 ms commit; at 2x
  and 4x it advances two or four canonical days before one UI commit. The
  simulation rate, seed evolution, action execution, and daily accounting are
  unchanged.
- Batches preserve every `DayResult` for day/action/event telemetry and stop at
  the first player-visible boundary: model-ready attention, quarter close,
  bankruptcy, Q12, or operating collapse. Store history, feed, autosaves,
  ending evaluation, and terminal sync still consume the exact final daily
  result.
- Removed a duplicate React leaderboard key for multiple player models. This
  was the only console warning found before the out-of-memory failure.
- RED tests specified sequential equivalence at 1/2/4 days, intermediate
  delivery telemetry, all five stop conditions, and deep input immutability.
  The full suite now passes 325/325 tests across 36 files; build, lint, catalog
  parsing, and diff checks pass with only the existing bundle-size and
  unused-test-helper warnings.
- In-app browser comparison:
  - Before batching, the fresh passive run crashed the renderer while resuming
    Q7 after 540-630 day-by-day React commits, and the dev console captured an
    out-of-memory `DataCloneError`.
  - After batching, the same saved seed-6087 run resumed from Q7, passed every
    remaining check-in, and completed D1080 without a console error. Its single
    polished `THE MARKET MOVED ON` overlay showed Q12, 1.4% share, $5.8M cash,
    47 trust, ranks #4/#3, no path, and no crowns; no quarterly dialog was
    stacked behind it.
  - A second browser run selected Frontier guidance and used the normal training UI to
    reserve all 100 GPUs for a 1,000,000 GPU-day model. It showed 100%
    degradation from Q1, reached trust 0 and 0.05% share, and terminated at Q6
    with one `THE SERVICE DEATH SPIRAL` overlay. The historical Cycle 5 overlay
    marked the selected Frontier guide `MISSED`; Cycle 6 removed that grading.
- Telemetry reconciles both browser outcomes. Passive run
  `57a730d0-b54a-4214-bb87-2f2999ca2c33` has 1,080 unique days, 12 reports,
  110 accepted rival actions, `marketIrrelevance`, terminal quarter 12, and
  1.4008% share. Starvation run
  `c56422a8-38d2-4e36-87c1-c2d77b4495dc` has 540 unique days, six reports,
  `strategy_intent=frontier`, `operatingCollapse`, terminal quarter 6, and
  0.0513% share.
- Comparison verdict: 4x retains every simulation and telemetry step while
  cutting full-run React commits from roughly 1,080 to 270. The browser can now
  complete both horizon and early-failure runs, and the two new ending classes
  are visually and telemetry-verified.

## Cycle 6 — advisory strategy guidance and a quieter core simulation

- Reframed the four strategy paths as switchable guidance focuses rather than
  run commitments. The green ticks remain as observed guideposts, but the
  guidance model now distinguishes `observed`, `suggested`, and `available`
  steps and explicitly supports hybrid play and mid-run pivots.
- Removed the guidance-to-crown mapping and all chosen-path
  `ACHIEVED`/`MISSED` grading from the ending presentation. Ending evaluation
  remains a pure function of the lab's emergent state: adoption, trust,
  profitability, ecosystem, capability, efficiency, and failure conditions.
  Selecting, changing, or ignoring a guidance focus cannot cause success or
  failure.
- Added Publisher Consortium provenance as an optional enterprise tool through
  the shared canonical acquisition executor. It costs $3M plus $250k per
  quarter, preserves its enterprise training bias, and now grants +4 immediate
  trust to either the player or an autonomous rival. Trusted Enterprise still
  requires the same state-based trust, profit, and adoption outcome; provenance
  is useful but never mandatory.
- Deprecated random events from the default game loop. Fresh runs now start
  with events off, while an unchecked new-run option enables the existing
  deterministic cards as an experimental mode locked for that run. Save
  migration preserves an explicit prior event setting. Publisher provenance
  can remove the data-lawsuit trust loss in experimental mode, but its cash
  cost remains, keeping the mitigation data-driven rather than special-cased.
- Replaced the single telemetry `strategyIntent` claim with factual run
  configuration and behavior: `eventMode` records `off` or `experimental`,
  while `guidanceFocusHistory` records every actual focus change in order with
  its absolute day. Every delta carries the small full history. The legacy
  `runs.strategy_intent` column remains readable for old runs but new payloads
  do not write it.
- Contract-first coverage initially exposed six missing behaviors across the
  guidance, ending, provenance, event-mode, save, and telemetry contracts. The
  completed focused validation passes 74/74 tests, and the full suite passes
  337/337 tests across 38 files. Production build passes with the existing
  bundle-size warning; lint passes with only the pre-existing unused
  `makeModel` test-helper warning.
- In-app browser validation completed a single hybrid core run through the Q1
  check-in. It opened with `CORE SIM · EVENTS OFF`, licensed Publisher
  provenance at D1 (cash $25M -> $22M, trust 50 -> 54), trained and deployed
  the enterprise-biased `Libre Hybrid`, pivoted Enterprise -> Open, released
  its weights, and pivoted back to Enterprise. Open guidance then showed 2/3
  observed guideposts; Enterprise showed 3/5, including the preserved
  provenance and credible-successor checks. Neither focus locked an action or
  displayed an outcome grade. The Q1 report recorded +4 provenance trust,
  +$824K Libre revenue, $20.9M cash, 6.1% share, and no random event. The
  in-app browser console contained zero errors.
- SQLite run `5fe4ab3b-faa6-4348-8eb9-bd1f55dcaea2` reconciles the browser
  checkpoint at canonical D90 with `event_mode=off` and ordered
  `guidance_focus_history=[{D1 enterprise}, {D1 open}, {D21 enterprise}]`.
  The new run does not write a scalar strategy result.
- Comparison verdict versus Cycle 5: the prior UI treated one selected path as
  a commitment and graded it `ACHIEVED` or `MISSED`, while event cards could
  swing every ordinary run. Cycle 6 lets one coherent company combine licensed
  enterprise data, open distribution, and later enterprise guidance without
  resetting state or changing ending rules; ticks now document demonstrated
  patterns, core events are off, and telemetry records pivots as behavior.

## Cycle 7 — real commercial rivals and trustworthy market telemetry

- Fresh runs now contain four autonomous companies: FrontierMax, CheapMind,
  OpenForge, and EnterpriseAI. EnterpriseAI uses the same canonical data,
  research, compute, training, deployment, and portfolio actions as the player;
  it licenses Publisher Consortium provenance on D8 for exactly +4 trust.
- Replaced scalar proxy competition with the pure, substitutable
  `RivalMarketEstimator`. It scores each rival's actual serving/open portfolio
  with the same segment utility model used for the player, using its model
  quality, price, segment bias, trust, ecosystem, sentiment, momentum,
  benchmark position, reliability, and current TAM. The best model per segment
  wins internally so model spam cannot manufacture demand.
- Overall and developer/enterprise/mass-market shares now normalize across all
  five labs. The Market tab shows five chart series, a dynamic five-lab rank
  range, the player's true competitive share by segment, and four rival cards
  with share, strongest segment, trust, ecosystem, cash, fleet, programs,
  training state, and current agent intent.
- Added full per-lab `market_shares` snapshots to every SQLite day and richer
  terminal player/rival summaries. Active telemetry sessions and cursors now
  live in per-tab `sessionStorage`, preventing independently opened simulations
  from overwriting one shared run. Size-aware transport disables browser
  keepalive for deltas over 60 KiB, fixing the silent failure caused by the
  roughly 447 KiB five-actor quarter payload.
- Deterministic 1,080-day EnterpriseAI coverage exercises data, research,
  compute, training, and portfolio action families without rejected commands.
  Estimator tests cover economic monotonicity, segment bias, ecosystem/trust
  effects, duplicate-model resistance, input immutability, and share
  normalization.
- Balance checkpoint: a passive player ends at roughly 0.866% share and rank
  #5. All four rivals remain solvent. Frontier, efficiency, open, and enterprise
  offline probes still produce distinct emergent crowns and finish within the
  calibrated 5–40% Q12 share band; those probes are evidence, not required
  gameplay paths.
- Automated validation passes 356/356 tests across 44 files, production build,
  lint, JSON parsing, and diff checks. The only warnings remain the existing
  bundle-size and unused test-helper notices.
- In-app browser comparison:
  - Cycle 6 had three visible rivals and scalar rival demand. Cycle 7 shows five
    live share lines, four detailed cards, and competitive segment shares.
  - At Q1, EnterpriseAI had Publisher provenance, trust 72, EA-2 at capability
    57 / $24, 6.9% overall share, and a legible enterprise-service intent.
    The player remained free to follow or ignore Trusted Enterprise guidance;
    one green 3% tick was observational only.
  - The core run produced no console errors. Telemetry run
    `15954ae4-c1b7-47ab-be01-bcdb999f54ba` reconciles through D270 with five
    actors on every sampled day, normalized overall and enterprise shares,
    EnterpriseAI's accepted D8 provenance action, and an HTTP 204 response for
    the 447 KiB checkpoint.
- Comparison verdict: competitors now win customers through their actual
  portfolios and strategic assets, EnterpriseAI is a real participant, market
  pressure is visible, and the evidence pipeline can analyze rival actions
  against rival outcomes. The next cycle targets adaptive responses to market
  evidence rather than more fixed schedules.

## Cycle 8 — evidence-backed adaptive rival programs

- Added immutable, dated `RivalMarketMemory` to each autonomous company. A
  decision on Dn can inspect only evidence from Dn-1 or earlier; a D90
  quarter-close observation therefore becomes usable on D91. This preserves
  causal decision traces and prevents agents from reacting to market outcomes
  that their current action has not produced yet.
- Added a pure `RivalResponse` selector over a stable core strategy and a
  substitutable recovery-program map. A completed-quarter share loss of at
  least 20% can open a temporary cross-strategy program for 90 days; after that
  commitment window the rival returns to its original core program instead of
  permanently rewriting its identity or oscillating every review.
- Integrated the selected program into the existing canonical rival policies.
  The core controller still owns the decision and every effect still executes
  through shared `PlayerAction` validation; the active program only changes
  reusable research, data, and compute scaffolding. Player strategy guidance
  remains advisory and switchable, while success and failure continue to
  emerge solely from company state and ending rules.
- The Market rival cards now distinguish `CORE` identity from the current
  `PROGRAM`. A conditional `MARKET RESPONSE` panel shows its factual summary,
  supporting evidence, and observation day alongside the retained agent intent.
- Added an incremental `rivalDecisions` telemetry stream and SQLite
  `rival_decisions` table keyed by run, day, and actor. Each record stores the
  stable core, previous and active programs, response rule, causal evidence
  day, and rationale, so analysts can join a pivot to the earlier
  `market_shares` snapshot and the canonical actions it subsequently caused.
- Automated validation passes 382/382 tests across 48 files, production build,
  lint, catalog JSON parsing, and diff checks. The only warnings remain the
  existing bundle-size notice and unused `makeModel` test-helper warning.
- Market memory is compacted to each quarter's opening and close plus the
  latest observation: 24 records per rival at Q12 instead of 1,080 daily
  records. A deterministic 1,080-day adaptive probe fell from roughly 4.8
  seconds to 0.26-0.32 seconds without changing its Q12 outcome, and the
  failure-state suite no longer times out.
- The four offline player probes retain distinct crowns and finish inside the
  5-40% Q12 share band. The stronger frontier probe trains a 40,000 GPU-day
  Titan while maintaining 150 rented GPUs; it finishes rank #1 at 7.3% share.
  Passive play ends at 0.826% share and rank #5. All four autonomous rivals
  remain solvent; OpenForge finishes with $0.734M after its evidence-backed
  Publisher recovery and deliberately slower rental curve.
- A fresh in-app browser core run with events off reproduced Cycle 7's D90
  market exactly before any rival could use the new evidence: player 3.2%,
  FrontierMax 7.5%, CheapMind 65.1%, OpenForge 17.3%, and EnterpriseAI 6.9%.
  The completed Q1 snapshot then caused three legible responses through the
  normal decision cadence: FrontierMax opened cheap on D92 after a 54% share
  loss, OpenForge opened enterprise on D94 after a 25% loss, and EnterpriseAI
  opened frontier on D98 after a 28% loss. CheapMind correctly held cheap
  because it had gained share.
- The browser exposed each response as `CORE` versus `PROGRAM`, including the
  evidence day and plain-language rationale. OpenForge's enterprise program
  visibly acquired the Publisher Consortium Deal and raised trust to 59.
  FrontierMax, EnterpriseAI, and OpenForge then returned to their core programs
  on D183, D188, and D193 respectively, while retaining their stable company
  identities. By D270 the market remained competitive rather than converging:
  player 2.1%, FrontierMax 7.1%, CheapMind 63.2%, OpenForge 21.1%, and
  EnterpriseAI 6.4%. The full browser pass produced zero console warnings or
  errors.
- SQLite run `6ba76383-7f58-44fd-995f-8263fc3986c3` reconciles that browser
  run through D270 with events off. Its 148 rival-decision rows contain three
  erosion pivots, 29 recovery-cooldown decisions, three recovery completions,
  and zero cases where `evidence_day >= day`. OpenForge's D94 pivot joins to
  the earlier five-actor D90 `market_shares` snapshot and five accepted
  canonical AI actions, including `acquireDataSource(publisherDeal)`.
- Comparison verdict: Cycle 7's competitors executed capable but fixed
  schedules. Cycle 8 preserves that identical pre-evidence opening, then lets
  rivals observe a completed result, temporarily borrow another strategic
  program, perform its real actions, explain the response, and return to core.
  This is autonomous adaptation rather than a hidden difficulty modifier.

## Cycle 9 — shared serving economics and rival operating books

- Extracted a pure `allocateServingCapacity` seam from the player's existing
  waterfill allocator. Player and rival demand now pass through the same
  capacity, throughput, fulfilled-token, inference-cost, and realized-revenue
  arithmetic without coupling the calibrated rival market estimator to the
  player's stateful demand-growth model.
- Extended `RivalMarketEstimate` with deterministic per-model, per-segment
  requested demand and added a pure `RivalOperations` adapter. Each autonomous
  lab now turns its actual portfolio demand into served tokens, revenue,
  inference utilization, and degradation. Simulation books that revenue into
  cash and model lifetime results, then applies the same outage trust,
  sentiment, momentum, hype decay, opex, rental, research, and data-license
  consequences used by the player.
- Added one comparable `ActorDayStats` operating book for the player and every
  rival: requested and served demand, service degradation, revenue, cost, net,
  owned/rented/training/serving compute, cash, trust movement, sentiment, and
  momentum. The Market cards expose a compact `LIVE OPERATIONS` panel with
  service level, compute allocation, realized daily revenue/net, and factual
  trust movement. These are state observations, not strategy grades.
- Added `TelemetryDayRecord.actorStats` and a normalized SQLite `actor_days`
  table keyed by run, day, and actor. The existing `days` table remains a
  backwards-compatible player summary, while actor rows make every lab's
  operating result directly queryable. The telemetry catalog is now version 5.
- Automated validation passes 400/400 tests across 51 files, production build,
  lint, telemetry-catalog parsing, and diff checks. The only warnings remain
  the existing 770.47 KiB bundle-size notice and unused `makeModel` test-helper
  warning.
- The four deterministic player probes remain solvent, retain four distinct
  emergent crowns, and now finish in a healthier competitive band: frontier
  19.2% share and rank #1, efficient utility 21.7%, open ecosystem 12.2%, and
  trusted enterprise 13.2%. Their ending checks remain observational evidence;
  none is a required path or success gate. Passive play still ends rank #5 at
  1.77% share.
- All four rivals now earn real serving revenue and remain solvent through the
  1,080-day passive probe. FrontierMax books $102.1M and finishes with $126.7M
  cash; CheapMind books $12.7M and finishes with $18.9M; OpenForge books
  $66.3M and finishes with $76.6M; EnterpriseAI books $69.2M and finishes with
  $87.4M. Capacity pressure is no longer cosmetic: CheapMind reaches trust 0
  and OpenForge trust 31 after severe outages, while the well-provisioned
  FrontierMax and EnterpriseAI finish at trust 79 and 95.
- A fresh in-app browser core run with events off made the new tradeoff
  immediately legible. At D90 CheapMind served 66.4% of 7.1B requested tokens,
  lost 0.056 trust that day, and booked $7.7K revenue against $40K cost.
  FrontierMax, OpenForge, and EnterpriseAI served 100%. Compared with Cycle 8,
  CheapMind's D90 share fell from 65.1% to 61.6%, while player/Frontier/Open/
  Enterprise rose from 3.2/7.5/17.3/6.9% to 3.6/8.2/19.0/7.6%. The compact
  four-card operating view remained readable and the browser console produced
  zero warnings or errors.
- SQLite run `196f6b10-066b-4105-9adf-6fe090129bb1` persisted 450
  `actor_days` rows: five actors for every day through D90. Across the full
  run there are zero `net != revenue - cost` violations, zero cases where
  serving GPUs exceed free GPUs, and zero degradation-reconciliation
  violations.
- Comparison verdict: Cycle 8 rivals paid operating costs but received
  unbounded market demand, no serving revenue, no outages, and no reliability
  consequences. Cycle 9 makes the same strategic actions produce a real
  business to operate. It also exposes the next concrete autonomy gap:
  CheapMind and OpenForge can keep following fixed capacity plans while service
  collapses, so the controller must next reason about service, unit economics,
  runway, and financing rather than merely observing them.

## Cycle 10 — autonomous service recovery and conflict-safe decisions

- Added a pure `RivalServiceResponse` selector with a small doctrine registry
  for frontier, cheap, open, and enterprise operators. Every review consumes
  only a settled earlier actor-day book. Degradation below 5% or service with
  headroom is a hold; saturated demand whose realized revenue per serving GPU
  covers at least 1.10x daily rental cost receives one bounded,
  strategy-specific rental step.
- Uneconomic outages now produce a different canonical plan: keep rentals
  bounded, switch any manual training allocation to serving-protecting auto
  reserve, make a price repair capped at 5-15% by doctrine, and select an
  eligible inference-efficiency research focus. Price changes are rounded down
  to cents so the step never exceeds its doctrine cap. This is a response to
  live unit economics, not a hidden bonus or one universal AI script.
- Added a pure `RivalActionComposer` with one responsibility: arbitrate setting
  conflicts while leaving validation and mutation to the shared executor.
  Service/survival actions outrank core plans, which outrank reusable program
  scaffolding; at most one rental, purchase, per-model price, research control,
  or per-run training-allocation command survives. Program reviews establish a
  capacity floor and can no longer undo a profitable service expansion.
- Hardened the canonical player/rival executor against non-finite, fractional,
  and out-of-range price, GPU-count, and manual-reservation inputs. The same
  action produces the same accepted/rejected outcome for either actor.
- The Market card retains a factual `LATEST OPERATING RESPONSE` with its causal
  evidence day and settled service/revenue/net observation. Decision telemetry
  now stores operating rule, evidence day, and rationale separately from
  market-program pivots; SQLite migrations add the three columns and the data
  catalog advances to version 6. This remains explanation, never a strategy
  score or run grade.
- Full-run seed-7 comparison versus Cycle 9:
  - CheapMind improves from 35.4% Q12 degradation and trust 0 to 0%
    degradation and trust 50.4; cash rises from $18.9M to $21.3M after 14
    accepted price repairs, without renting beyond its 60-GPU program cap.
  - OpenForge recognizes profitable unmet demand, expands past its 90-GPU
    static cap to 226 rentals, and improves from 32.0% Q12 degradation/trust
    31 to 3.7%/trust 54.0; cash rises from $76.6M to $86.3M.
  - FrontierMax and EnterpriseAI remain at 100% Q12 service. The passive player
    remains rank #5 at 1.63% share. The final five-actor market is distributed
    across roughly 1.6/14.2/38.2/34.2/11.7%, rather than one rival converging on
    a dominant script.
- The four offline player probes remain solvent and retain four distinct
  emergent crowns at 14.5% frontier, 19.5% efficient utility, 10.6% open, and
  12.7% enterprise share. These probes check that the systems support different
  approaches; they are not runtime paths, commitments, or success gates.
- Fresh in-app browser comparison with events off reached D90 with 100% service
  for all four rivals. CheapMind visibly retained its D27 unit-economics
  response (`92% served · $8.5K revenue · -$31.5K net/day`), then reached 100%
  service, trust 54, and $2.78/M pricing. The Q1 market moved from Cycle
  9's player/Frontier/Cheap/Open/Enterprise split of
  3.6/8.2/61.6/19.0/7.6% to 5.7/12.8/40.8/30.0/10.7%. The browser console
  contained zero warnings or errors.
- Automated validation passes 437/437 tests across 56 files, production build,
  lint, catalog parsing, and diff checks. Existing warnings remain the
  775.74 KiB bundle-size notice and unused `makeModel` test-helper warning.
  SQLite run `a783d869-e5d4-45c3-8c1c-6c08fd387c64` contains 450 actor-day
  rows, four causal CheapMind repair reviews, and zero cash-book,
  serving-capacity, or operating-evidence causality violations.
- Comparison verdict: Cycle 9 made rival outages real but left companies
  observing their own collapse. Cycle 10 makes them choose among capacity,
  pricing, training protection, and efficiency based on settled economics,
  with player-facing evidence and no prescribed strategy outcome.

## Cycle 11 — quarter-backed capital and autonomous financing

- Added one shared, pure quarter-finance settlement for player and rivals.
  Revenue and all four recurring streams (opex, research, GPU rent, and data
  licenses) now determine realized net, burn, runway, valuation, and offers.
  This fixes the prior player bug where rent and licenses left cash every day
  but were omitted from funding runway. Capex, data purchases, and funding are
  intentionally excluded from recurring burn.
- Every rival now carries a persisted current-quarter ledger and a JSON-safe
  prior-quarter summary. D90 revenue and costs book before settlement; the
  ledger then resets to Q+1. Old saves normalize to an empty ledger for their
  actual current quarter without inventing prior performance. If a legacy save
  starts mid-quarter, that partial book is explicitly ineligible for valuation,
  offers, policy evidence, and telemetry; the next full quarter settles
  normally.
- Added a pure `RivalFundingResponse` planner. A rival holds profitable,
  non-burning, or at-least-three-quarter-runway offers and accepts only when
  cash is exhausted or a causal prior-quarter book shows less than three
  quarters of runway. Financing is composed at the highest survival priority,
  but all effects still execute through the same canonical `acceptFunding`
  action as the player: cash, dilution, last-round valuation, and offer
  clearing have one implementation.
- Capital is visible as business state, not a strategy score. Market cards now
  show current valuation, founder ownership, settled runway, exact quarter
  revenue/cost/net, pending terms, and the latest hold/accept judgment with its
  evidence quarter. Rival offers produce no event card or popup. Advisory
  focus checks remain switchable guideposts and never gate success or failure.
- The player's check-in guidance and Finance P&L now consume the same canonical
  player finance row as the offer engine. GPU purchases, data acquisitions, and
  funding remain visible in the detailed cash trace but no longer masquerade as
  recurring burn or serving revenue and distort runway advice.
- Added normalized `actor_quarter_finance` SQLite telemetry (five actor rows
  per close), plus funding rule/evidence/runway/rationale on rival decisions.
  Catalog version 7 documents the exact analysis contract. A deterministic
  distressed fixture proves D90 cannot accept its just-created offer and D91
  can accept it canonically; a healthy hype-driven fixture proves offers can
  be held.
- Same-seed passive comparison versus Cycle 10 is intentionally unchanged
  before accepted capital: final shares remain player/Frontier/Cheap/Open/
  Enterprise 1.63/14.22/38.24/34.24/11.68%, with the same rival cash, trust,
  and Q12 service results. The natural run contains healthy offer reviews but
  zero accepted financing actions.
- Fresh in-app browser playtesting with events off reached Q3 after two full
  quarters. Q1 remained 5.7/12.8/40.8/30.0/10.7%; the compact cards exposed
  FrontierMax's $102.7M valuation, 27.5-quarter runway, and $15.4M offer, then
  visibly explained its D92 hold without changing 100% founder ownership.
  There were no rival offer popups and zero console warnings or errors.
  Post-review smoke run `62235eb1-83bf-496f-a864-56ad7b428359` rechecked the
  final player P&L wording and all four capital cards through D90.
- SQLite run `2a1525f3-d3b3-4a6f-ac64-cbe76bc94b14` contains ten exact
  actor-quarter rows across Q1-Q2 and 21 adequate-runway hold reviews. It has
  zero revenue, recurring-cost, component-sum, realized-net, burn, or causal
  evidence violations; zero rival offer events; and zero natural-run funding
  acceptances.
- Automated validation passes 470/470 tests across 62 files, production build,
  lint, catalog parsing, and diff checks. The only warnings remain the existing
  784.64 KiB bundle-size notice and unused `makeModel` test-helper warning.

## Cycle 12 — compact command center and sticky simulation playhead

- Split the former global Command Brief into two focused surfaces backed by one
  pure guidance model and `useGuidanceBrief` store adapter. A compact global
  `SUGGESTED NEXT MOVE · OPTIONAL` card remains in the main flow with its exact
  CTA and live cash/runway/rank/training signals. The
  optional focus chooser, switchable/non-gating explanation, and observed
  guideposts now live in a dedicated `COMMAND BRIEF` tab between Dashboard and
  Models & API.
- Opening guidance is now limited to a genuinely fresh Q1 D1 state. A player
  who declines to choose a coaching lens—or loads a legacy save without
  one—still receives context-sensitive active-training, ready-model, runway,
  or general operating guidance instead of a stale “start Model-2” prompt.
- Moved simulation controls out of the KPI grid and made them a direct,
  responsive sticky playhead. Status, speed, and run actions have separate
  accessible groups; the active pause/1x/2x/4x state exposes `aria-pressed`.
  Sticky z-index 40 keeps the controls above ordinary content but below
  check-ins, save slots, new-run dialogs, and endings.
- Core runs no longer spend persistent toolbar space announcing that deprecated
  events are off. The mode chip appears only as an amber warning when a player
  explicitly starts an experimental-events run.
- The KPI grid now contains exactly ten KPI cards instead of twelve grid units
  (two toolbar columns plus ten cards). It uses one desktop row, five columns
  at tablet widths, two compact columns below 900px, and one column below
  520px. Dashboard empty states no longer refer to a command brief “above.”
- Browser comparison against Cycle 11 commit `e001f12` at the same 3200×1127
  viewport:
  - before, the full Command Brief occupied 402px, the tab bar began at y=831,
    and the 101px static playhead had already moved to y=-350 after only 368px
    of scroll;
  - after, the compact next move occupies 122px, the tab bar begins at y=465
    (366px earlier), and the 56px playhead remains at y=0 after 780px of
    scroll with pause and the active speed still visible.
- The dedicated tab showed all four advisory choices and the explicit
  “never locks actions or determines your ending” copy. Switching to Trusted
  Enterprise updated both the full guide and the compact next move. Its CTA
  opened Research, focused `publisherDeal`, stayed paused, and positioned the
  target at y=719 below the playhead's y=56 bottom. Separately, switching
  Command Brief → Dashboard while running preserved 2× speed, confirming that
  tab navigation still does not pause the simulation.
- Responsive browser validation covered 562×562 and a phone-width 312×562
  inner viewport. At 562px the playhead was 129px with two KPI columns; at
  312px it wrapped run actions into a legible two-by-two grid, measured 181px,
  and gave all four speed controls 44×44px targets. Both sizes had no document
  horizontal overflow and kept all eight speed/run controls fully visible.
  After 1,126px of phone-width scrolling the playhead stayed at y=0. The Q3
  check-in and save-slots backdrop both rendered above it at z-index 60.
- The long browser run exposed repeated quarter headlines using their text as
  React keys. Legitimate duplicate post-training headlines therefore emitted
  console errors. Dashboard and check-in headline and warning rows now include
  quarter and stable list position in their keys; a clean reload of the
  duplicate-headline state produced zero fresh console warnings or errors.
- Telemetry review outcome: `no change`. This cycle only relocates existing
  guidance and time/run controls. It creates no player action, resource flow,
  randomness, simulation rule, or outcome; existing `guidanceFocusHistory`,
  actor actions, days, and reports already capture every balance-relevant
  input and consequence. Catalog version 7 remains unchanged.
- Automated validation passes 478/478 tests across 64 files, production build,
  lint, catalog parsing, and diff checks. Existing warnings remain the 785.74
  KiB bundle-size notice and unused `makeModel` test-helper warning. The
  standalone web-game Playwright client could not import an uninstalled
  `playwright` package, so the bundled in-app browser performed the complete
  interaction, geometry, screenshot, responsive, modal, and console pass.
- Comparison verdict: optional strategy guidance is now available on demand
  without dominating every operating screen, the useful next move remains
  immediately actionable, and time controls follow the player through long
  tabs without becoming a modal-layer or responsive-layout hazard.

## Current milestone

- v0.5 Model Laboratory is complete on the experiment branch. Rich canonical
  pretraining, durable actor run sequences, weighted allocation and release,
  checkpoints, seeded identities, explained demand, earned perceptions, rival
  portfolios, schema-3 saves, and schema-3 telemetry are integrated.
- Production projection uses an injected compatibility scaling law and an 80%
  interval inside the seeded safety bound. The calibrated set covers three
  segment plans and 200 deterministic seeds per plan.
- The player Models flow composes the shared validator, p10/p50/p90 projection,
  compute-optimal guidance, owned-corpus selection, weighted allocation,
  checkpoint curves, stored identity, economic-cost quote, and stored demand
  explanation. Legacy v0.4 rules keep the old action shape.
- The next implementation milestone is v0.6 users, loyalty, and the data
  economy. The user checkpoint for v0.5 remains Jordan's unguided review of
  three different model plans.

- Add longer-horizon rent-versus-buy planning once the daily compute market can
  reflect rival demand, then continue hybrid/full-run browser comparisons
  without restoring hidden subsidies or turning advisory guideposts into
  outcome requirements.

## v0.3.0 main integration — 2026-08-11

Original prompt for this checkpoint: merge `fable/deeper-replayable` into
`main`, preserve the former main as a small pre-1.0 version, assign the merged
game a second version, then prepare a separate experimental completion plan.

- Tagged the unchanged v2.7 gameplay plus its version ledger as `v0.2.0`.
- Merged `fable/deeper-replayable` into `main` with an explicit merge commit.
- Set the integrated package version to `0.3.0` and documented both rollback
  points in `docs/versions.md`.
- Validation passed with 117 Vitest files and 1,106 tests. The long simulation
  gates require a 30-second test timeout on this machine. The production build,
  lint, telemetry-catalog parse, and diff checks passed. Lint still reports the
  existing unused `makeModel` test-helper warning.
- Browser-tested a fresh run from D1 to D25: started Model-2, reached the D20
  ready boundary, deployed it, confirmed served demand and profit, inspected
  the live compute market and contested market, and found zero browser console
  warnings or errors.
- The standalone web-game client still cannot import `playwright`; the current
  bundled in-app browser completed the interaction and screenshot pass.
- Follow-up UX observations for the experimental plan: the model-ready banner
  remains stale after that model is deployed, and the normal desktop market
  viewport exposes a horizontal page scrollbar.

## Finish-game experimental planning — 2026-08-11

Original prompt for this checkpoint: preserve the newly integrated `main` as a
small pre-1.0 version, then make an ambitious and detailed plan that can become
a persistent goal on a separate experimental branch. Use parallel worktrees
only where their ownership can be split cleanly.

- Created `codex/finish-game-experiment` in
  `.claude/worktrees/finish-game-experiment` from the validated `v0.3.0` tag.
- Added `docs/design/finish-game-program.md`. It defines the full model → users
  and data → research and aggregate talent → company and operations → AGI arc.
- Defined the target engine modules, interfaces, state records, save and
  telemetry schemas, SOLID boundaries, and a gradual extraction path from the
  current large simulation files.
- Split the work into playable v0.3.1 through v0.9.x milestones with contract,
  telemetry, balance, browser, and player-review gates.
- Defined three parallel feature lanes after the v0.3.1 contracts are frozen.
  The integration owner retains all conflict-heavy central files.
- Kept named employees, employee loyalty, and poaching behind the aggregate
  `TalentProvider` implementation so they can add depth later without blocking
  research or AGI.
- Added `docs/goals/finish-game-goal.md` as a paste-ready persistent objective.
  No goal was started and no feature implementation was performed in this
  planning checkpoint.

## v0.3.1 stability start — 2026-08-11

Original goal for this workstream: complete the attached finish-game objective
through a validated `v0.9.x` candidate on `codex/finish-game-experiment`, keep
`main` stable, and do not merge or push without Jordan's approval.

- Read the complete finish-game program, live backlog, and prior progress.
- Verified `codex/finish-game-experiment` is clean at `a53d52a`, one planning
  commit above annotated `v0.3.0` (`42ce5ac`).
- Verified `main` has protected user-owned `.claude/launch.json` changes and
  nested worktree entries. No file on `main` will be edited.
- Installed lockfile dependencies inside this worktree under Node 26.4.0 so
  native modules and `tsx` do not depend on the shared `main` install.
- Untouched baseline: 117/117 test files and 1,106/1,106 tests passed; build,
  catalog parse, and diff checks passed. Lint had only the known unused
  `makeModel` warning.
- The documented `npm run autoplay -- --help` command exposed that the CLI has
  no help branch and ran the default 35-run matrix. It completed with the four
  intended crowns and the expected mediocre, starvation, and passive failure
  gradients. Artifacts are ignored under `telemetry/autoplay/`.
- Added `docs/design/v0.3.1-stability.md` with acceptance examples and the
  focused module, interface, data, SOLID, and polymorphism boundaries.
- Next: add the contract tests and preserve their intended Red result before
  implementation.

## v0.3.1 stability complete — 2026-08-11

- Preserved the intended Red result across ten contract files before Green.
- Added schema-one saves, an immutable migration registry, a checked-in raw
  `v0.3.0` fixture, useful future-schema errors, and a deterministic replay
  hash. Live saves and named slots now use the envelope. Legacy raw saves still
  load and normalize.
- Added game and telemetry schema identifiers. Telemetry export and transport
  now use an envelope. SQLite stores both versions and still accepts explicit
  legacy schema-zero payloads. The data catalog is version 8.
- Added typed base rules and immutable difficulty overlays with unchanged
  values. Added the small kernel, system, action-handler, trace, and invariant
  contracts. Daily player and rival research now run through one registered
  `DailyResearchSystem` at the old daily positions.
- Added finite-number, ownership, allocation, non-negative-count, and trace
  reconciliation helpers.
- Fixed model-ready attention after deploy, dismissal, and reload. Fixed the
  wide Market board with internal scrolling, shrink containment, and wrapping
  operating-card headers. Removed the unused test import.
- Complete automated gate under Node 26.4.0: 127/127 files and 1,149/1,149
  tests passed. Build, lint, catalog parse, and `git diff --check` passed. The
  existing large-bundle build note remains.
- The explicit one-seed, seven-policy autoplay gate completed in 2.9 seconds.
  All seven output JSON files matched the `v0.3.0` baseline exactly.
- The full identity sweep recorded in
  `docs/testing/evidence/v0.3.1-alpha.1-autoplay.md` completed all 140 expected
  JSON runs plus its local report. Its artifact write window was 63.3 seconds. It had zero
  missing or extra run files and zero attribution anomalies. Every policy was
  stable across all 20 seeds:
  frontier won `frontierLab`, cheap won `efficientUtility`, open won
  `openEcosystem`, enterprise won `trustedEnterprise`, mediocre ended
  `alsoRan`, starve-inference ended `operatingCollapse`, and do-nothing ended
  `marketIrrelevance`. All 20 starve-inference runs ended on day 540; the
  other 120 runs reached the 1,080-day horizon.
- Scope boundary: this is 20 seeds × seven scripted policy identities on the
  single unchanged `v0.3.0` ruleset. It is not a three-difficulty matrix.
  Founder, Challenger, and Frontier are typed identity-only overlays in
  v0.3.1 and retain identical numerical rules; the harness does not select
  them. Distinct preset behavior and its first full matrix remain v0.4 work.
- Bundled in-app browser: trained and deployed `Smoke-Ready`, verified the
  readiness banner cleared, saved and reloaded on day 2, and inspected Market.
  Console warnings/errors: 0. Document client/scroll widths matched at 320
  (305/305), 768 (753/753), 1280 (1265/1265), and 1920 (1905/1905). The Market
  table scrolled only inside its panel at narrow widths.
- Recorded the repeatable flow in `docs/testing/v0.3.1-browser-smoke.md`.

## v0.4 economic laws and difficulty complete — 2026-08-12

- Added immutable current and legacy rulesets plus Founder, Challenger, and
  Frontier presets. New games, saves, telemetry, SQLite, and autoplay all carry
  the exact ruleset and difficulty identity.
- Removed the unreachable scalar rival-growth path. Player and rivals now
  improve published capability only through real compute-backed training and
  accepted deploy actions.
- Raised the current parameter exponent to 0.9 through one injected training
  law. Small models keep a throughput/value role; large models earn a material
  capability role. Legacy v0.3.1 saves retain exponent 0.5.
- Replaced benchmark and trust step halos with smooth public functions shared
  by player and rival offers. Difficulty injects contest sharpness into the one
  contested pool.
- CheapMind now uses the deployed model's settled revenue and serving cost to
  issue bounded canonical price cuts. The model book is deep-cloned in state,
  exported in telemetry, and stored in the migrated SQLite actor-day row. The
  rival rules keep this v0.4 behavior disabled in migrated v0.3.1 replays.
- Corrected the Frontier scripted successor rental request from the measured
  serving shortfall. The earlier provisional opening cap was removed because it
  hid the idle-rack cause and still failed 3 of 20 seeds.
- Final balance evidence: 300 maintained runs and 120 controls, all present,
  with zero attribution anomalies. All 20 active Frontier seeds survived,
  took the lead at Q4, lost it during Q5-Q8, and regained it at Q9. The four
  active Challenger strategies retained plausible success paths; mediocre
  remained the failure gradient. Tracked evidence is in
  `docs/testing/evidence/v0.4.0-alpha.1-autoplay.md`.
- Complete automated gate: 135/135 files and 1,206/1,206 tests passed. Build,
  lint, catalog v10 parse, `git diff --check`, and CLI help passed.
- Bundled in-app browser: verified all three openings, modal pause/Space/focus/
  Escape behavior, portrait and landscape internal scrolling, the complete
  Challenger training/deploy/save/reload path, and Market containment at 320,
  768, 1280, and 1920 CSS pixels. Console warnings/errors: 0. Details are in
  `docs/testing/v0.4-browser-smoke.md`.
- The next milestone is the v0.5 model laboratory. Its contract work remains
  outside this exact v0.4 checkpoint. No merge or push to `main` was performed.

## v0.5 model laboratory complete — 2026-08-12

- Added pure plan validation, selected-dataset resolution, compute-optimal
  guidance, calibrated p10/p50/p90 projection, weighted idle-GPU allocation,
  deterministic checkpoint/loss curves, seeded realization, architecture
  identity, explained segment demand, earned perception, identity
  re-snapshotting, and economic-cost quoting.
- Player and rival actors now use the same rich model-laboratory contracts and
  canonical action executor. Each actor owns a durable run sequence. Rivals
  plan rich models and maintain bounded multi-model price ladders.
- Preserved compatibility capability as knowledge plus alignment divided by
  two. Dataset segment bias enters demand once. Post-training updates identity
  without losing plan, dataset, trait, perception, or run provenance.
- Save schema 3 persists the complete rich state. Frozen v0.4 save and
  telemetry fixtures prove immutable migration. Current and legacy rulesets
  remain distinct, and v0.4 replays do not fabricate rich identity.
- Telemetry schema 3 records plans, checkpoints, completions, post-training,
  realized identities, and exact perception contributions as transient streams.
  The SQLite sink uses idempotent sequence keys. Catalog version 13 documents
  the new fields.
- Added bounded compressed tab recovery, public canonical export, atomic
  rotation, sequence-safe continuation after save rewind, no-change perception
  filtering, and coalesced high-frequency allocation persistence. A current
  plus prior complete run fits inside the tested 5 MiB aggregate quota.
- Added the complete player Models flow: plan form, economic-cost quote,
  allocation controls, checkpoint curve, completed identity, and stored
  segment-demand explanation. Wide tables scroll internally. The document is
  contained at 320, 768, 1,280, and 1,920 CSS pixels.
- Final balance evidence covered 300 maintained and 120 control runs. All 420
  artifacts were present and had zero attribution anomalies. Every maintained
  run reached day 1,080. All 60 active Frontier-policy runs survived and
  reached rank 1; all 41 observed later losses recovered. The old v0.4
  15-of-20 loss-frequency proxy was replaced by the semantic recovery invariant
  plus an accepted-deploy causal test.
- Complete automated gate under Node 26.4.0: 163/163 files and 1,342/1,342
  tests passed. Production build, lint, catalog parse, CLI help, and diff checks
  passed. The existing large-bundle warning remains.
- Tracked evidence:
  `docs/testing/evidence/v0.5.0-alpha.1-autoplay.md` and
  `docs/testing/v0.5-browser-smoke.md`.
- No merge or push to `main` was performed.

## v0.6 users, loyalty, and data — contract foundation

- Recorded the one-authority rule in
  `docs/design/v0.6-users-loyalty-data.md`: legacy rules keep abstract model
  demand and token contest; v0.6 allocates finite cohorts once and sends their
  exact token requests directly to the existing serving-capacity allocator.
- Added Red-first pure contracts for deterministic segment population,
  acquisition/switching, bounded right-tail usage, retention, loyalty,
  immutable subscription plans, exact billing, corpus quality, and synthetic
  data settlement. The pure user/data surface is Green with 70 focused tests.
- Bumped the experimental identity to `v0.6.0-alpha.1`, save schema 4, telemetry
  schema 4, and current ruleset `v0.6.0`. The frozen v0.5 save fixture migrates
  immutably to inert user/data records while retaining its legacy identity.
- Integrated the first central cohort slice. New games persist a global user
  market, one data-economy actor per lab, immutable default plans, and finite
  cohorts for the player and all four rivals. Daily acquisition and switching
  are followed by cohort usage, direct serving, subscription-only revenue,
  retention, loyalty, and exact transient user rows. Real active users now feed
  the existing earned-perception usage seam.
- Focused schema/rules/pure/integration gate: 13 files and 70 tests pass. The
  three central integration examples are Green, including daily user/token
  reconciliation and unchanged v0.5 demand behavior. Next: add canonical
  offer/data actions and actor parity, integrate consent-bound corpus growth
  and synthetic programs, then add schema-4 telemetry and the Users & Data UI.

### v0.6 canonical commercial and data controls

- Made the shared quiet engine fixture explicitly use the tagged v0.5 ruleset
  with inert schema-four records. This preserves its installed-token law while
  separate live v0.6 tests cover cohorts. Representative engine tests are
  Green, and all persistence plus telemetry compatibility tests pass (15 files,
  111 tests) after moving current identity assertions to schema 4/v0.6.
- Added canonical player/rival actions for immutable subscription publishing
  and repricing, data-retention policy, corpus selection, and the synthetic
  program start/adjust/stop lifecycle. The shared executor owns validation,
  actor-scoped durable IDs, price-change facts, legacy rejection, and receipts.
  Rival shells copy back only their own global data record.
- New-user offer discovery excludes superseded terms while keeping the old plan
  available for cohorts that accepted it. Offer value now reads published
  subscription terms instead of the legacy model price.
- Red-first action contracts are Green (4/4); the adjacent canonical action,
  parity, guidance, user integration, and save gate is Green (9 files, 75
  tests). App TypeScript, scoped lint, and diff checks pass.
- A clean full-suite triage reached 1,368 passes. The remaining non-timeout
  failures are current v0.6 balance outcomes: the initial user/usage scale and
  subscription revenue do not yet cover the established company cost base.
  Do not retune by guess; measure user, usage, revenue, and resource evidence
  after the complete data-policy loop is wired.

### v0.6 bounded commercial state and daily activity correction

- Replaced the WAU-divided-by-seven demand shortcut with exact completed-day
  activity evidence. Cohort demand now sums and caps the previous day's durable
  activity buckets, ignores current/future evidence, and uses the bounded WAU
  average only when no completed evidence exists. Initial cohorts seed a daily
  estimate instead of storing all initial WAU in one day. The focused user and
  adjacent live integration gates are Green.
- Automatic fallback subscription publication now receives the rules-owned
  maximum plan count through a small `CommercialStateLimits` interface. It
  adds a model's missing segment plans as one atomic set, refuses a partial set
  at the cap, and refuses unsafe sequence advancement. The former 516-plan
  result under a 512-plan cap is now 510 complete plans.
- Expiry handling now guards an exhausted cohort sequence. A compatible cohort
  merge still takes precedence; otherwise the transfer becomes explicit churn
  back to the finite segment pool, with no unsafe or duplicate ID. Direct and
  save-resumed outcomes reconcile exactly.
- The autonomous-rival canonical action inventory now includes the current
  training, offer, data-policy, corpus, synthetic-program, and auto-rent
  actions. Its focused gate passes 8/8.
- Combined bounded user, lifecycle, and schema-rule coverage passes 13 files
  and 82 tests. App TypeScript, zero-warning lint, and `git diff --check` pass.
- Next: use the corrected daily-activity law to re-measure maintained policy
  economics before changing any v0.6 balance coefficient. Exact v0.5 replay
  results remain a compatibility gate.

### v0.6 data identity, complete corpus telemetry, and commercial legibility

- Opening cohort allocation now uses the same segment product-quality law as
  every later user-market day for the player and all rivals. The prior raw
  benchmark average saturated the public-offer clamp and changed authority on
  day 1. The new actor-neutral contract keeps v0.5 inert.
- Current v0.6 corpus access now treats the actor's exact durable corpus as the
  authority. Legacy aliases remain only on the actor-less v0.5 path, so an
  acquired source cannot appear twice or bypass settled consent, freshness,
  selection, curation, or collapse evidence. Dynamic slices also preserve a
  deterministic domain identity: code, interaction, reasoning, and general
  data produce distinct benchmark and segment effects before realization.
- Schema-four corpus telemetry now emits every owned slice, including
  unselected inventory, and carries an explicit `selected` field. Aggregate
  quality still uses only the selected set. The flag survives the normalized
  wire codec and an idempotent SQLite column; normalized rows created before
  this contract decode as selected because that earlier stream contained only
  selected slices. The focused telemetry/data gate passes 17 files and 121
  tests, plus TypeScript, zero-warning lint, catalog parse, and diff checks.
- Subscription replacement in the Users & Data form now keeps the controlled
  policy field editable and passes a trimmed optional `dataPolicyId` through
  the existing canonical reprice action. Focused and adjacent UI contracts
  pass 22/22 with no new hook, effect, listener, or dependency.
- Next: make rival price planning respect remaining immutable-history headroom
  and land the measured v0.6-only maintained-policy terms before the final
  matrix.

### v0.6 finite enterprise-contract switching law

- Cohorts on an exact accepted `enterprise-contract` plan cannot switch before
  that finite plan expires. `UserEconomySystem` derives transient locked cohort
  IDs from immutable plan history and gives them to the allocator through an
  optional focused input. It adds no durable cohort field and does not alter
  retention churn.
- The lock is actor-neutral and remains active through `expiresDay`. On the next
  day, the existing expiry lifecycle can renew, switch, or unallocate the
  cohort. Save/reload parity, input immutability, and v0.5 inactivity remain
  explicit contracts.
- Red evidence was 2 failures: 20 users switched in the direct allocator seam,
  and 11 active enterprise users switched in the integrated lifecycle. The
  focused gate is Green at 20/20 tests; the broader user, lifecycle, and save
  gate is Green at 82/82 tests. TypeScript, zero-warning lint, engine-purity,
  and diff checks pass.
- Next: remeasure the maintained enterprise policy because the corrected finite
  lock can change its retention and commercial result.

### v0.6 final-source serial gate and balance regression

- Replaced the stale rival-shell parity constants with exact frozen-source
  optimized-versus-full-registry hashes. Both D1,080 runs now produce
  `f6f85ead397800dd1cb4844d984a3be881a624b019dbd595da4d6203317f563c`
  for all day results and
  `4ccc842f3aa56da703466d299119ba1cec839f7fe35f5d5cd89990687b443507`
  for final state; the focused parity test passes 1/1.
- The unchanged standard command ran serially under Node 26.4.0 and completed
  208 files / 1,651 tests. It passed 204 files / 1,633 tests. Seventeen
  semantic failures are one balance cluster: Frontier, Cheap, Open, and
  Enterprise all miss their intended crown, and the seed 1-3 maintained runs
  finish Q12 with a negative net. The separate 20-seed Frontier difficulty
  contract exceeded its 300-second local allowance.
- Seed-1 Q12 net/day evidence from the gate is Frontier `-$14,246.56`, Cheap
  `-$12,391.05`, Open `-$1,936.48`, and Enterprise `-$1,886.18`. Tests are not
  being weakened. The next step is to reconcile this common change against the
  final exact player/rival auto-rent authority, then retune only measured
  v0.6 maintained-policy decisions while preserving all v0.5 hashes.

### v0.6 actor-neutral capacity forecast and maintained-policy Green

- A focused Red proved that two equivalent current-rules cohort books rented
  different fleets: the rival rented 120 GPUs while the player rented 15,
  because only the rival read `lastDayStats`. Current v0.6 now gives both actor
  kinds the same `max(D-1 cohort request, D-2 cohort request)` forecast plus
  the shared 5% headroom. Both inputs come from bounded durable activity
  buckets. No new state was added. Tagged v0.5 keeps its installed-demand and
  blackout-recovery law. Auto-rent and serve-first coverage is Green at 22/22.
- Fresh resource ledgers proved the resulting strategy Reds were adoption and
  commercial decisions, not duplicate costs: every player book was fully
  served with zero Q12 rent. The v0.6-only maintained policies now use one
  coherent $30/M Frontier ladder and no obsolete 50-GPU purchase; a
  rate-preserving $140/75.385M Cheap prepaid package; zero-base $11/M Open API
  plus one rate-matched support contract per release; and a rate-preserving
  $600K Enterprise contract.
- Across seeds 1/2/3/7, every identity is cash-positive, fully served, earns its
  intended crown, and produces zero rejected player actions. Q12 net/day ranges
  are Frontier `+$21.6K..+$29.9K`, Cheap `+$4.7K..+$23.2K`, Open
  `+$2.3K..+$8.9K`, and Enterprise `+$3.0K..+$4.5K`. The unchanged strategy
  gate is 6/6, balance gate 12/12, Cycle 2 balance 10/10, and exact Founder
  recovery 1/1. All four v0.5 seed-7 autoplay and terminal-state hashes remain
  byte-exact. Final parity, full-suite, performance, matrix, and browser gates
  remain pending on this source.

### v0.6 final actor-registry parity — 2026-08-12

- Reconstructed the prior full-registry rival shell in an isolated current-
  source snapshot. Its only differences are the whole data-economy clone and
  the two acting-actor copyback calls; canonical actor sorting is unchanged.
- Optimized and reference implementations ran serially with ruleset `v0.6.0`,
  Challenger, `consumer-flywheel`, seed `60602`, events off, through exact day
  1,080. Every day result hashes to
  `4623bdf95e28d286b924dbcd9b874939e6e1988c3bbc1c6687e8569747e54049`;
  both terminal states hash to
  `175e98b43c02b8561e0725c12987a1bc64f9ae9a05e63a7ea35685ca6c2f8aef`.
- The focused candidate-tree golden contract passes 1/1. This is semantic parity,
  not performance evidence. The next gates are the unchanged standard serial
  suite, static release checks, and an isolated performance recertification on
  the same frozen source.

### v0.6 standard serial rerun — 2026-08-12

- The exact standard Node 26.4.0 command completed in 2,641.74 seconds. It
  passed 206 of 208 files and 1,649 of 1,651 tests.
- `seeded-variance.spec.ts` exceeded its local 180-second allowance after
  204.207 seconds. The run timed out before its rank-variance assertion, so it
  is timing evidence, not a semantic variance failure.
- `rival-allocation-sanity.spec.ts` kept a 183-GPU training hold where its
  constructed paying-book contract expected at most 151. This fast semantic
  Red is being checked against the current cohort demand authority before any
  production change.
- No other file failed. Final-source performance, matrix, browser, and release
  evidence remain blocked on these two standard-gate Reds.

### v0.6 standard-gate Red resolution — 2026-08-12

- The variance file ran the same four-policy by three-seed by twelve-quarter
  sweep twice. A read-only `beforeAll` now computes those exact 12 cells once;
  both original cash-spread and quarterly-rank assertions read the same frozen
  results. No policy, seed, quarter, or assertion was removed. The file is
  Green at 14/14 in 190.36 seconds with a measured 300-second hook allowance.
- The allocation Red was a legacy fixture using `10 / (1 - 0.8)` from a
  synthetic prior settled book while creating a v0.6 state. It is now explicit
  v0.5. Current cohort-backed manual and automatic serve-first behavior remains
  covered separately. The historical file is Green at 7/7.
- Added an exact current D-2 volatility-floor contract: a 20-GPU D-2 spike and
  quiet D-1 make equivalent player and rival actors rent exactly 21 GPUs, while
  fake 500-GPU rival settlement history is ignored.
- A focused Red also exposed one rejected Q1 `privacy-enterprise` `$20`
  `setPrice` after same-day privacy reprices. The wrapper now publishes one
  legal successor per Nova paid-API slot carrying both `$20/M` and zero
  retention, preserves inherited non-price action order, delegates from Q2,
  and keeps v0.5 actions exact. The policy file is Green at 5/5.
- Combined affected gate: 5 files and 36 tests pass. TypeScript, zero-warning
  lint, and `git diff --check` pass. The unchanged full standard suite must now
  be rerun before final performance and matrix evidence.

### v0.6 complete standard gate — 2026-08-12

- The unchanged standard Node 26.4.0 command is Green: 208 of 208 files and
  1,652 of 1,652 tests passed in 2,476.69 seconds.
- This run includes the exact actor-registry parity golden, current and legacy
  auto-rent/serve-first laws, the D-2 volatility floor, the no-rejection
  privacy opening, save and telemetry compatibility, balance, difficulty,
  failure gradients, and all UI/store contracts.
- Static build, lint, catalog, diff, and CLI help gates are next, followed by
  final-source isolated performance certification. No matrix or browser run
  has started yet.

### v0.6 static release gates and final-source performance Red — 2026-08-12

- Production build, zero-warning lint, telemetry-catalog JSON parse,
  `git diff --check`, and autoplay CLI help all pass after the complete
  208-file / 1,652-test standard suite. The build reports the known 1.19 MB
  JavaScript chunk warning, but exits successfully.
- A clean, isolated Node 26.4.0 `consumer-flywheel` seed-60602 Challenger run
  completed all 1,080 days. It passed p95 at 14.504 ms, total runtime at
  12.315 seconds, cohort high-water at 83, and the real late UI-store action at
  30.588 ms. Its 11.351 ms mean engine day exceeded the strict `<10 ms`
  budget, so v0.6 is not yet performance-certified on the final source.
- The failed raw artifact SHA-256 is
  `ae9ba396429618fd15e60b9fb544bbdbf195f839f607fbaed536670972f72cc9`.
  The result and exact source hashes are preserved in
  `docs/testing/evidence/v0.6.0-alpha.1-performance.md`. The next step is a
  diagnostic profile, a Red contract for a semantics-neutral hot-path change,
  exact parity, the full suite and static gates, and one fresh idle-machine
  certification. The final matrix and browser run remain blocked until that
  source is frozen.

### v0.6 final-source ownership optimization — 2026-08-12

- Three focused Red contracts measured the remaining semantics-neutral clone
  work. A marked rich rival training record was cloned twice during one day
  instead of once. The full user ledger was cloned twice instead of only at
  final settlement, and the full data registry was cloned three times instead
  of at the day boundary and final settlement.
- `runDay` now uses the already normalized and caller-detached rivals produced
  by its day-boundary clone. Current-rules user state is shared read-only until
  `settleUserEconomy` returns a detached replacement. The detached, frozen
  commercial registry from user preparation flows directly into data
  settlement, which still copies every actor before mutation and installs a
  detached final registry. Action-only and legacy paths retain their original
  boundary ownership.
- The focused clone contract is Green at 6/6. The adjacent users, data,
  canonical-action, rival-policy, and exact D1,080 full-registry parity gate is
  Green at 23 files / 140 tests. The parity digests remain
  `4623bdf95e28d286b924dbcd9b874939e6e1988c3bbc1c6687e8569747e54049`
  for every day result and
  `175e98b43c02b8561e0725c12987a1bc64f9ae9a05e63a7ea35685ca6c2f8aef`
  for terminal state. TypeScript, zero-warning lint, diff, and engine-purity
  checks pass. The optimized `simulation.ts` SHA-256 is
  `d1179d819486299ba5c3a6a19df14b3ea7ec0c6bbcb93094a37386aa63337066`.
- The next gates are the unchanged complete serial suite and static release
  commands, followed by one fresh isolated performance certification. The
  matrix and browser remain blocked until that source is frozen.

### v0.6 optimized complete gate — 2026-08-12

- The unchanged standard Node 26.4.0 command is Green on the ownership-
  optimized source: 208 of 208 files and 1,654 of 1,654 tests passed in
  2,135.05 seconds. The two additional tests are the marked single-
  normalization contract and the valid crownless `mediocre` matrix headline
  contract.
- Production build, zero-warning lint, catalog parse, `git diff --check`, and
  autoplay CLI help also pass. The production bundle remains 1.189 MB before
  gzip and emits the known non-failing 500 kB chunk advisory.
- Strict isolated performance certification is next. The final 540-cell matrix
  and browser pass remain blocked until that timing gate freezes the source.

### v0.6 save-slot accessibility contract — 2026-08-12

- Four Red contracts proved that the save-slot dialog did not move focus to a
  useful control, contain forward and reverse Tab movement, close on Escape,
  or restore focus to the exact `SAVES` trigger.
- One shared `useModalFocusTrap` now serves the new-game and save-slot dialogs.
  The save-name input receives initial focus, Tab and Shift+Tab cycle between
  the first and last controls, Escape closes the dialog, and cleanup restores
  the explicit trigger. Save, load, and delete handlers are unchanged.
- The two focused UI files pass 10/10 tests. TypeScript, scoped zero-warning
  lint, and scoped diff checks pass. The final bundled-browser gate must still
  verify the focus cycle in the rendered application.

### v0.6 final-source performance certification — 2026-08-12

- Two clean full-system samples preceded one strict Node 26.4.0 run on the
  frozen optimized source. The maintained `consumer-flywheel` policy, seed
  60602, Challenger, and events-off path completed all 1,080 days.
- Every budget passed: mean 8.478 ms/day, p95 10.615 ms, complete run 9.202
  seconds, cohort high-water 83, and an accepted D1,080 real UI-store
  `setDataPolicy` action in 28.364 ms. No background fetch had started when the
  timed action returned.
- The ignored raw artifact SHA-256 is
  `10b04f0704cdc9f9a04616fca3bf536c22c5c58fb3a627c991cad877878b8b39`.
  The exact command, machine, runtime, isolation, source hashes, earlier Reds,
  and parity digests remain in
  `docs/testing/evidence/v0.6.0-alpha.1-performance.md`.
- The v0.6 engine and maintained policies are now frozen for the final 540-cell
  matrix. Browser and release-document gates remain after the matrix.

### v0.6 frozen 540-cell matrix — 2026-08-12

- A read-only external snapshot froze the candidate source, package files, and
  TypeScript configuration before four five-seed shards ran. The 434-file
  runtime manifest was byte-identical before and after the matrix. The
  manifest SHA-256 is
  `1b417aacd86a3a1f007c4e0ba7485a256f8b1cdd0d92f19d8615e9e4495568b4`.
- The final Cartesian set contains exactly 420 maintained cells and 120
  controls: all 20 seeds, all three difficulty presets, seven explicit
  maintained policies, and two explicit controls. Every artifact uses ruleset
  `v0.6.0`, event cards off, and the requested 1,080-day horizon. Every
  maintained run reaches D1,080 with 12 quarter closes and positive cash.
  Both reports record zero attribution anomalies.
- Target-crown membership is Frontier 60/60, Cheap 48/60, Open 60/60,
  Enterprise 58/60, and privacy-enterprise 60/60. The consumer-flywheel remains
  an intentionally expensive tradeoff probe: it survives all 60 cells but is
  not forced into a crown. The crownless mediocre gradient survives 60/60.
- All 60 matched privacy/flywheel pairs show the intended direction: the
  flywheel has more total and retained corpus plus positive synthetic output,
  while privacy has higher trust. Frontier leads in 60/60 cells, later loses
  in eight, and regains in all eight. The controls remain exact: starve exits
  at D540, passive Founder/Challenger runs end in market irrelevance, and
  passive Frontier runs go bankrupt.
- The maintained report, maintained JSON manifest, control report, and control
  JSON manifest SHA-256 values are respectively
  `627be865eed9cab55b7795788fbf076be48d34bf72921714d0605bf2f74a6df7`,
  `11f08908365903c1afc53f8229f48d051ee9d361aa11f2a073b0ac6e522ae1a7`,
  `56efda593fc344471fed885398220d809dd817b78a67fec8bfbf5634a3c14e1c`,
  and `17ae48aeb43b148ea097b7ae63cc18d35d255282c17a2c86ee58febe3663faa5`.
  The complete commands, outcomes, integrity boundary, and evidence limits are
  tracked in `docs/testing/evidence/v0.6.0-alpha.1-autoplay.md`.
- The bundled-browser product pass, its responsive/accessibility evidence, and
  one post-UI complete repository gate remain before the v0.6 prerelease tag.

### v0.6 bundled-browser product gate — 2026-08-12

- The bundled Codex IAB Browser passed a privacy-first enterprise flow and a
  consumer data-flywheel flow on the frozen candidate runtime. The privacy run
  accepted zero retention, three `$20/M` successor paid-API plans, and one
  540-day enterprise contract. The flywheel run accepted standard retention,
  a free tier, a synthetic-data program, Code Archive acquisition and
  selection, curation, and a corpus-aware Code Probe training run.
- The consumer save restored day 8, its ready model, policy, corpus selection,
  curation, and active synthetic program after page reload and explicit load.
  A synchronized rich export reconstructed the acknowledged SQLite prefix in
  35.2 ms. The 3,150,823-byte public document contained 23 days and 1,983 rich
  user/data rows with no normalized tuples or recovery metadata.
- The save dialog received initial focus, trapped forward and reverse Tab,
  closed on Escape, and returned focus to the exact SAVES trigger. The app had
  no document-level horizontal overflow at requested widths 320, 768, 1280,
  and 1920. Only named tab and table scrollers overflowed at narrow widths.
- The captured reload window had no failed request or HTTP status at 400 or
  higher. The console had zero warnings and zero errors. The browser runtime
  files were byte-identical to the frozen matrix snapshot. Full evidence is in
  `docs/testing/v0.6-browser-smoke.md`.

### v0.6 release closure — 2026-08-12

- The post-browser complete serial gate passed all 208 Vitest files and all
  1,658 tests in 1,955.05 seconds. No test failed or timed out.
- The production build passed with 726 transformed modules. The generated JS
  was 1,189.84 kB before gzip and 334.97 kB after gzip; the existing 500 kB
  advisory remained non-failing. Zero-warning lint, catalog-14 parse, autoplay
  CLI help, and the final diff check passed.
- The v0.6 validation ledger now links the frozen v0.5 compatibility fixtures,
  strict performance result, 540-cell matrix, and bundled-browser pass. The
  annotated `v0.6.0-alpha.1` tag identifies this release commit on
  `codex/finish-game-experiment`. Nothing was merged or pushed to `main`.
- The technical privacy/flywheel comparison is complete. Jordan's product
  checkpoint remains pending. The next implementation milestone is v0.7
  research, aggregate talent, and startup finance.

### v0.7 research, talent, and finance contract — 2026-08-12

- v0.6 closed in commit `2ec2f4db0a530c46d7deadfbf5d783473f8786f3`
  with local annotated tag `v0.6.0-alpha.1`. The experiment worktree was clean
  at the tag. Nothing was pushed or merged to `main`.
- The source-backed v0.7 design is now in
  `docs/design/v0.7-research-talent-finance.md`. It records NVCA, Carta, YC,
  SVB, WilmerHale, and Alphabet sources and names every game simplification.
- Fresh v0.7 rules will use funded `ResearchProgram` records, an aggregate
  `TalentProvider`, proportional overcommit allocation, typed one-time research
  effects, share-based cap tables, priced preferred rounds, milestone tranches,
  and attributed incumbent finance. V0.6 and older rules keep exact legacy
  research and funding through adapters.
- The modules have focused responsibilities and real extension points:
  aggregate and future employee talent providers, legacy and program research
  effect readers, legacy and startup valuation models, and investor funding
  policies. Cap-table math, allocation, milestone evaluation, and program
  settlement remain pure focused laws.
- The first implementation gate now freezes a tagged v0.6 schema-four
  research/funding checkpoint and its deterministic 30-day continuation. The
  fixture SHA-256 is
  `847e104d59685b1c52732d0c08e55595570a5e734fc0185cd508c121a5ef883f`.
- The first pure Red/Green modules are also complete without central wiring.
  Aggregate talent projects six canonical domains behind `TalentProvider`;
  the separate allocator reports proportional assignments, idle capacity, and
  overcommitment; the hiring system owns bounded pending hires, arrivals,
  recruiting contributions, and salary contributions. The research-program
  system settles injected cash, compute, and talent grants, preserves exact
  cash/progress traces, reports deterministic bottlenecks, and emits typed
  completion effects once. The first finance laws derive ownership from
  shares, price fixed tranches, apply broad weighted-average anti-dilution, and
  reconcile a 1x non-participating exit waterfall.
- The foundation gate is Green in 60 focused tests across eleven files.
  The immutable program catalog contains at least one versioned opportunity
  for every talent domain. Program and legacy effect readers expose the same
  small numeric/unlock interface. The startup valuation model returns a
  bounded exact explanation from public traction, research, cash, burn, and
  risk facts; the runway model excludes committed but unfunded cash. TypeScript,
  zero-warning lint, engine-purity scans, and diff checks are Green. At that
  foundation checkpoint, central v0.7 rules, schema five, canonical actions,
  telemetry, rivals, and UI were intentionally unwired.

### v0.7 selectable rules, actor state, and schema five — 2026-08-12

- Explicit `v0.7.0` rules now select funded research programs, aggregate
  talent, and rule-injected startup rounds. The current default stays v0.6
  until the complete v0.7 causal day and product flow are Green.
- Fresh explicit v0.7 states initialize detached research portfolios, all six
  talent domains, and founder common-only capital for the player and every
  rival. V0.6 and older fresh states keep their old runtime shape and law.
- Program commands, compute allocation, aggregate hiring, effect reading, and
  the funding-round lifecycle are pure modules behind small injected
  interfaces. Player and rival integration will use the same action union and
  executor rather than direct rival mutations.
- Save schema five immutably migrates the frozen schema-four v0.6 fixture,
  adds only inert legacy portfolio, talent, and capital records, preserves the
  ruleset identity, and rejects a schema-four save relabeled as v0.7. Native
  validation covers exact research effects, pending talent headcount, cap-table
  ownership, active rounds, accepted agreements, and bounded sequences.
- A nonempty native v0.7 roundtrip is Green with completed and active research,
  a pending hire, one accepted round with a pending milestone, an open successor
  round, board terms, exact detached state, and an unchanged canonical hash.
- The canonical action union and shared executor now route program creation,
  budgets, talent requests, activation, aggregate hiring, funding-round starts,
  and selected-offer acceptance for both player and rival actors. Invalid and
  legacy-mode commands reject atomically; recruiting costs and funding proceeds
  reconcile through the cash accrual trace. Per-program and funding control
  slots retain deterministic rival action arbitration.
- Daily talent arrival and salary, research compute and talent allocation,
  program settlement, effect projection, and tranche evaluation are the next
  Red/Green integration slice.

### v0.7 actor-neutral daily pipeline — 2026-08-12

- Red first proved that `runDay` left funded-program progress and due aggregate
  hires unchanged. A separate funding Red proved that accepted milestone
  tranches never funded or cancelled and open rounds never expired.
- `ActorResearchTalentDay` is the pure actor boundary. It matures hires, prices
  settled salary, projects aggregate supply, allocates compute and talent,
  settles program cash/progress, and returns detached frozen evidence. The
  central engine supplies only whole GPUs left after actual training and the
  bounded serving reservation, then books the returned cash contributions.
- Player and rival actors use the same adapter. Focused contracts prove
  substitution, pause inertness, exact training and serving protection,
  post-allocation rival serving protection, completion clamping, complete
  effect-fact projection without replay compounding, and save/reload parity.
  V0.7 day and quarter books name talent salary separately and include
  funded-program cash in recurring research.
- `ActorFundingDay` is the focused startup-capital boundary. It expires an open
  round and evaluates every accepted milestone agreement from explicit public
  evidence. It returns cap-table changes, funded/cancelled tranche IDs, and
  proceeds for one central cash-trace booking. Player and rival tests prove
  funding once, cancellation once, deterministic expiry, and exact v0.6
  inertness.
- The final focused gameplay batch passed 27 files and 213 tests. The adjacent
  schema-five, replay, guidance, action-parity, and action-composer batch passed
  5 files and 69 tests. TypeScript, full zero-warning lint, engine purity, and
  diff checks are Green. The current default remains v0.6; v0.7 telemetry,
  player-visible controls, autonomous policy, balance, and browser evidence are
  still required before the default or version changes.

### v0.7 pure funding policy — 2026-08-13

- Red first failed because `FundingPolicy.ts` did not exist. The focused pure
  contract now creates two distinct Series A offers from one public
  `FinanceSnapshot`, one exact valuation explanation, one cap table, and an
  injected seeded random stream.
- Patient capital keeps founder control and a higher pre-money value;
  protective capital adds an investor and an independent board seat plus
  visible financing and sale protections. Both use 1x non-participating
  preferred, broad-based weighted-average protection, an on-close tranche, and
  an objective MAU milestone tranche.
- `FundingRoundSystem` accepts the generated terms without a policy shortcut.
  Player and rival substitution is exact for identical public inputs and seed.
  The policy output is detached and deeply frozen; malformed bounds and invalid
  RNG values reject.
- Focused policy tests pass 4/4. TypeScript, scoped zero-warning lint, engine
  purity, and diff checks are Green. Daily offer publication and React remain
  separate Red/Green integration slices.

### v0.7 exact funding telemetry attribution — 2026-08-13

- Telemetry review outcome: `add telemetry`. The inferred analysis intent is
  to audit startup proceeds without reconstructing cash changes from snapshots.
- Red contracts showed that accepted on-close proceeds and later milestone
  releases had cash contributions but no event-level before/contribution/after
  evidence. The mapper and SQLite sink also dropped that causal trace.
- The central funding booking seam now attaches one exact cash trace to each
  proceeds-bearing lifecycle event from the same contribution passed to the
  accrual helper. Cancelled tranches and failed rounds remain trace-free.
- `funding_events` keeps `cash_before`, `cash_contributions`, and `cash_after`
  as normalized columns and retains the full sequenced source record. The data
  catalog now documents the implemented `cashTrace` field family.
- Focused Red was 6 failures in 40 tests. Focused Green is 40/40; the adjacent
  funding and schema-five telemetry batch is 72/72. TypeScript, scoped
  zero-warning lint, and the engine-purity scan are Green.

### v0.7 integrated player, capital, and evidence checkpoint — 2026-08-13

- The player and every rival now use the same canonical funded-program,
  aggregate-hiring, startup-round, and selected-offer action paths. Daily
  settlement protects training and the closed serving book before research,
  attributes program cash and salary, evaluates funding milestones from closed
  public facts, and retains exact player/rival evidence.
- Startup offers now retain one durable publication snapshot and valuation
  explanation. Older milestone obligations settle before a later offer is
  priced. Published values stay inside the explained range, capability facts
  include only public board-eligible models, and action-time acceptance plus
  later tranche proceeds preserve exact cash traces.
- The share authority now supports several pari-passu preferred classes and a
  visible 10% pre-money employee option-pool top-up. The term sheet identifies
  which existing holders bear the dilution, prices against the pro forma share
  count, applies the pool once, and rejects changed cap tables or dilution
  bearers as stale. Ownership and accepted-term validation remain derived from
  the canonical cap table.
- Save schema five validates and round-trips nonempty research, pending hires,
  open and accepted rounds, publication context, board terms, milestones, and
  capital state. Schema-five telemetry carries sequenced research, effect,
  talent, funding, capital, and generic-event streams through SQLite, recovery,
  sync, and export while schema-four sessions remain sparse and compatible.
  Recovery tails bind to the exact canonical saved engine state, so a remote
  same-day action cannot survive a failed game save under the same run lineage.
- The mode-gated Research and Finance tabs consume pure view builders. They
  expose program prerequisites, configured and useful resources, bottlenecks,
  talent supply and hiring, valuation, runway, ownership, option-pool dilution,
  governance, tranches, deadlines, and exit preference without recalculating
  the engine laws. Explicit v0.6 keeps its legacy research and finance views.
- Startup-round mode no longer creates or honors the old scalar funding offer
  at quarter close or insolvency. Explicit v0.6 keeps the exact legacy offer,
  event, report, and survival path.
- The consolidated v0.7 integration gate passed 64 files and 469 tests. The
  focused option-pool/recovery gate passed 13 files and 135 tests. TypeScript,
  full zero-warning lint, engine-purity scans, catalog validation, and diff
  checks are Green. Autonomous research/hiring/funding policy, public-incumbent
  finance, seeded balance, bundled-browser evidence, performance, the complete
  repository gate, version flip, and prerelease tag remain open.

### v0.7 autonomous resources and complete research effects — 2026-08-13

- One pure actor-neutral planner now selects funded programs, bounded hires,
  the next startup stage, and one deterministic offer. Doctrine data is the
  extension point, while interchangeable offer selectors own the one strategy
  judgment. The planner does not validate or mutate game state.
- Rival decisions and the autoplay driver use the same planner under explicit
  v0.7 rules. The daily harness hook can accept offers before their short
  lifetime ends without changing the frozen v0.6 quarterly identity clock.
  Controls remain controls. The canonical executor remains the only mutation
  authority for every player and rival command.
- A bounded 35-day rival run proves every rival starts funded research and
  aggregate hiring, each startup rival opens and accepts a real round, no
  funded-mode rival emits a legacy research command, and no canonical action
  rejects. A resolved capability gate also lets v0.7 rich model plans use the
  same actor-owned corpus law as v0.6; v0.5 stays static.
- Every catalog research effect now reaches a named model, data, evaluation,
  post-training, or distillation consumer. The stored traces are bounded,
  reconcile exactly, and survive save/reload. Funded distillation is unlocked
  only by its completed v0.7 program; v0.6 keeps the parked feature law.
- Accepted startup rounds must follow Series A, Series B, then growth without
  skips or duplicates. Failed attempts may retry the same legal stage.
- The combined checkpoint passes 22 files and 169 tests. TypeScript, full
  zero-warning lint, engine purity, and diff checks are Green. The source is
  committed as `2286720` and `7121661`. Public-incumbent finance and measured
  v0.7 balance remain next; the default ruleset is still v0.6.

### v0.7 comparison-policy research correction — 2026-08-13

- The four core identities remain Green across 32 Challenger cells. The next
  seed-1 smoke isolated two comparison-policy failures: `mediocre` spent
  $24.525M on funded research and went bankrupt on D981, while
  `consumer-flywheel` spent $15.75M on a separate research program and went
  bankrupt on D1035 even though its identity already pays for the canonical
  user-data synthetic loop. Both failures had zero anomalies and zero rejected
  actions.
- Red/Green doctrine contracts now separate five funded-research identities
  from two funding-only comparisons. `mediocre` keeps its stated one-model,
  no-research identity. `consumer-flywheel` keeps its canonical synthetic-data
  program. Both still open and accept startup rounds through canonical actions;
  no engine cost, research law, ending, or control changed.
- Across Challenger seeds 1-8, all 16 corrected comparison runs reach D1080 as
  crownless `alsoRan` outcomes with positive cash. `mediocre` keeps at least
  $18.61M; `consumer-flywheel` keeps at least $14.29M and starts its canonical
  synthetic program in every run. Each policy accepts all 24 offered rounds.
  The combined evidence has zero anomalies and zero rejected actions.
- The v0.7 `do-nothing` control remains inert and reaches an honest bankruptcy
  on Challenger seed 1 because the visible lean talent bench has real payroll.
  The frozen v0.6 market-irrelevance control stays separate. The full
  seed-1 preset sweep now gives D912 Founder, D772 Challenger, and D659 Frontier
  bankruptcy with zero anomalies or rejections. `starve-inference` reaches
  operating collapse on D540 in all three presets. The full 20-seed sweep must
  set any tighter timing ranges; the contract can already require the ending
  families and monotone do-nothing timing by difficulty.

### v0.7 final-matrix evidence contract — 2026-08-13

- `AutoplayRun.releaseEvidence` now has a release-owned consumer. The read-only
  matrix core validates the exact 20-seed x 3-difficulty x 9-policy Cartesian
  set: 420 maintained cells and 120 controls. It validates complete compute,
  rival, quarter, ending, user/data, research, talent, startup-finance,
  incumbent-finance, action-receipt, and integrity evidence before it applies
  balance thresholds.
- The release contract requires every maintained run to survive D1080 with
  positive cash. Frontier, Cheap, Open, Enterprise, and Privacy Enterprise
  must earn their target crown in at least 48/60 cells and 12/20 cells at each
  difficulty. Cheap cannot earn the frontier crown. Mediocre and Consumer
  Flywheel stay solvent comparison outcomes without a required crown. Every
  matched flywheel cell must exceed its privacy counterpart on corpus,
  retained data, and each synthetic-data measure; privacy must retain higher
  trust.
- Behavior evidence is identity-specific. Five funded-research policies must
  complete a real program with positive cash, compute, talent, and effects.
  Mediocre and Consumer Flywheel remain funding-only. Every maintained policy
  completes Series A, Series B, and growth through canonical actions. The
  public incumbent must show attributed operating cash, obligations, budget
  approval, and accepted program commitments. `do-nothing` has no player
  action; `starve-inference` has exactly one accepted `startPretrain` action.
- The thin CLI accepts four exact five-seed `ruleset-v0.7.0` leaves. It
  byte-checks each canonical `report.md`, emits each resolved leaf and
  runstamp, and records SHA-256 for each report, each canonical relative-path
  artifact manifest, and the combined 540-artifact manifest. It performs no
  simulation or writes.
- TDD began with missing-module and missing-provenance Reds. The final focused
  audit file is 34/34 Green; the adjacent audit/evidence/CLI/resource-policy
  gate is 55/55. TypeScript, scoped zero-warning lint, and whitespace checks
  are Green. A real Challenger/Frontier seed-1 D1080 artifact also passes the
  single-artifact validator: `frontierLab`, $20.324M terminal cash, one
  completed program with two effects, three accepted rounds, growth stage,
  48.06% founder ownership, active incumbent attribution, zero anomalies, and
  zero integrity failures. Its retained JSON SHA-256 is
  `46e91631f82e236f253cf0f0d08c27ba85f2429eb4526c542a84dd2dc1d2b9d7` under
  `/Users/jordanlevy/Documents/Codex/2026-08-13/agi-tycoon-v07-audit-smoke-a01`.
  The 540-run serial matrix is still pending.

### v0.7 first frozen shard and correction — 2026-08-14

- The first immutable matrix attempt is retained at
  `/Users/jordanlevy/Documents/Codex/2026-08-13/agi-tycoon-v07-final-matrix-a01`.
  It was created from exact commit `6026ebb`. The source manifest was identical
  before and after the run at SHA-256
  `5c43ab22ee1d50e22e4dc19501536d6488c4b562505fec84cb5404bc2f43eab9`;
  `package-lock.json` was
  `216cfed686243ff4c504a9bda6e4a551405d6d2aa770b9eb831f72166ccf2d90`.
  The seed-1-to-5 shard contains exactly 135 JSON artifacts plus its canonical
  report. Its artifact manifest is
  `bf4c9d49eb1fe619fb3eedd98b5ae66c5dc17e397309c3432a7af3d248b9416d`,
  its report is
  `043d58bda7c29243524086d9152a30c612decf818a1aa959f305237ee3634332`,
  and its serial runtime was 36 minutes 27 seconds. This evidence is failed
  and immutable; it will not be overwritten or used as a release shard.
- The shard exposed 25 of 135 trace-integrity failures. A retained exact
  reproduction is Challenger/Cheap seed 1, day 630, Q7 cash: before
  `$19,171,519.512728807`, contribution total `-$1,844,440.9541448136`, after
  `$17,327,078.558584142`, residual `1.4901161193847656e-7`, and the prior
  allowed bound `1.362218392325247e-7`. The residual is floating-point
  reassociation between interleaved daily cash and quarter source aggregates,
  not an omitted cash flow. Commit `02a6736` gives quarter aggregates an
  explicit 64-epsilon sub-micro-dollar bound while research, funding, and
  incumbent atomic traces retain the 32-epsilon bound. Focused tests prove the
  exact boundary passes only as a quarter trace and that a material mismatch
  still fails.
- The same shard exposed a separate economic defect. Founder Open,
  Enterprise, and Privacy Enterprise cleared their adoption, trust, and
  run-rate tests but often failed sound books because the Founder opening fleet
  added exactly `$240,000` per quarter over Challenger. Founder Enterprise and
  Privacy Enterprise were 0/5 target crowns with Q12 realized net from
  `-$201,400` to `-$89,500`; Founder Open was 3/5, with the two misses at
  `-$59,200` and `-$286,800`. Commit `cf9c8e0` increases only the v0.7 Open and
  Enterprise recurring contract scale to `$900,000` per month and increases
  included tokens proportionally. Public effective token prices, term length,
  allocation appeal, billing law, and exact v0.6 terms remain unchanged.
- Corrected real-engine evidence is Green before the next expensive sweep. The
  Challenger/Cheap seed-1 cell reaches D1080 with `$24,651,958.310698994`,
  Q12 realized net `+$204,914.86880000168`, the `efficientUtility` crown, and
  zero integrity failures. Nine Founder cells covering Open, Enterprise, and
  Privacy Enterprise at seeds 1, 4, and 5 all pass the complete artifact
  validator with zero integrity failures. All six Enterprise/Privacy cells
  earn `trustedEnterprise`; all three Open cells earn `openEcosystem`, with
  Q12 realized net ranging from `+$13,214.824` to `+$958,107.894`.
- The next release evidence must use a new clean immutable `a02` snapshot. It
  must run all four serial five-seed shards and pass the exact 540-artifact CLI
  audit. The failed `a01` remains available as before-evidence. No current
  ruleset, version, prerelease tag, or release claim changes before `a02` is
  complete and Green.

### v0.7 second frozen shard and research-compute correction — 2026-08-14

- The second immutable seed-1-to-5 attempt is retained at
  `/Users/jordanlevy/Documents/Codex/2026-08-14/agi-tycoon-v07-final-matrix-a02`.
  Its clean snapshot was exact commit `7b1ef44`; all 135 JSON artifacts and the
  canonical report are read-only. The artifact manifest is
  `93e9c89e7c0198af7f2ac69a6e3cdccda8dadeaf85bc812156baee9929804b74`
  and the report is
  `65ae1e9367d08a95acc532d0f13c33abcc99304be68168d9bf356c3dbd7d056b`.
  The exact cell validator passes 133 artifacts and rejects only Frontier
  difficulty / Frontier policy seeds 1 and 4. Both cells retain positive cash,
  the `frontierLab` crown, zero anomalies, and zero rejected actions, but their
  first funded program reaches only 258 or 269 productive days and never
  completes. The failed `a02` evidence will not be resumed or overwritten.
- The defect is harness resource planning, not research cost or engine
  priority. `architecture-recipes` needs 381 days at its minimum resource
  ratios. The two cells need another 123 and 112 productive days. Titan and
  Titan-2 still keep their intentional serving-protected training allocation,
  while the two guaranteed no-training windows provide 540 days. The daily
  v0.7 resource hook now reads the exact settled player GPU request and rents
  only the shortfall needed for active programs when no training is active or
  starting. It emits the existing canonical `setRentedGpus` action, respects
  auto-rented capacity and same-day scripted rental changes, and does not
  change engine allocation order or any v0.6 policy cadence.
- The stronger served book exposed one additional honest Red: Frontier seed 1
  tried to buy another six GPUs while its prior producer order was still open.
  The capacity planner now emits no top-up until the existing player order is
  fulfilled. The exact full-run contract first failed with one rejected
  `buyGpus` action, then passed for both seeds after this guard.
- Fresh corrected artifacts pass the complete single-cell validator. Seed 1
  finishes D1080 with `$19,439,927.678043175`, one completed program, two
  effects, and JSON SHA-256
  `bfab80f13fe0dcf1563a84fe5cb9b6f607c2d583670e1a9ad9d38666bbe1c4b1`.
  Seed 4 finishes with `$20,450,315.724264417` and SHA-256
  `81bc8ade5d54b676aae9632423d00aa079f7363d87cf62e6b782f3a4b5604d33`.
  Both retain `frontierLab`, positive cash, zero anomalies, zero rejected
  actions, and zero trace, non-finite, or duplicate-lifecycle defects. The
  focused contract is 12/12 Green, the adjacent resource/evidence/pipeline
  gate is 19/19 Green, and the complete autoplay compatibility file is 29/29
  Green. TypeScript, scoped zero-warning lint, and whitespace checks are Green.
- The next matrix attempt must use a new clean immutable `a03` snapshot. No
  current-rules switch, version change, prerelease tag, or release claim occurs
  until all four new shards and the exact 540-artifact audit are Green.

### v0.7 third frozen matrix attempt and late-contract correction — 2026-08-14

- The third immutable attempt is retained at
  `/Users/jordanlevy/Documents/Codex/2026-08-14/agi-tycoon-v07-final-matrix-a03`
  from exact commit `cb10724`. Its read-only checkout contains 536 tracked
  files, tree `de14530335fe3192da00fff1eb2c1969829a8468`, package-lock SHA-256
  `216cfed686243ff4c504a9bda6e4a551405d6d2aa770b9eb831f72166ccf2d90`,
  and identical before/after source manifests at
  `46c8340cbfe77834721fec64411dce6d4303db3298de13ac57ec623277c3e394`.
  Shards 1 and 2 pass 135/135 strict artifact validation, exact Cartesian
  identity, and canonical report checks. Their artifact-list manifest hashes
  are `2c6b7c817edcc19620cd01b39b73cf718a5b80a506c28fe744334d15759a60fc`
  and `f94afec525467bc8f4eb58fe2bb668b7a50b4ca1226b06c019febf48d8b935a1`.
- Shard 3 generated all 135 cells and retained a canonical report, but strict
  validation is 134 Green / 1 failed. The sole artifact is
  Founder/Open/seed 11, SHA-256
  `92fb1a036f20d801f4c338ae69a769664747a61d815ce7699b96d2309cb30054`.
  EnterpriseAI proposed `setPrice` for its first model on D1065 and D1075.
  Its D8 enterprise offer expires D1087, so the replacement terms would be 23
  and 13 days, below the canonical 30-day minimum. Both were correctly
  rejected as `inconsistent-enterprise-contract`. All other integrity counters
  are zero, an in-memory removal of the two attempts passes every remaining
  artifact contract, and no other artifact among the 405 completed a03 cells
  has this rejection. Shard 4 was not started.
- The defect was the autonomous planner preflight, not execution or validation.
  The existing bounded-commercial filter checked append-only capacity but not
  whether every active plan could be validly replaced. It now uses the
  validator's exported `MINIMUM_ENTERPRISE_TERM_DAYS` and, only for the v0.7
  startup-round rules, omits a model-price action when a live non-superseded
  enterprise contract has less than that term remaining. It retains the action
  at exactly 30 days and preserves the full v0.6 action array.
- Red was one focused failure: the 29-day v0.7 fixture still emitted
  `setPrice`. Green is 19/19 focused tests, 36/36 adjacent rival-service and
  frozen-v0.6 tests, TypeScript, zero-warning scoped lint, and whitespace
  checks. The exact failed cell replay passes the full artifact validator at
  D1080 with `$33,624,006.10085343`, the same complete final game state and
  achieved outcomes, zero rejected actions, and zero trace, non-finite, or
  duplicate-lifecycle failures. Only the two rejected action records and their
  aggregate counters differ. Its retained JSON SHA-256 is
  `1b30e6954986ee09266c8f08b5d7cc5fda063a8feb5d724a2de98ae42eff56e2`.
- The next release evidence must use a new clean immutable `a04` snapshot and
  run all four five-seed shards plus the exact 540-artifact audit. The three
  failed matrix roots remain immutable and are not reused. No current-rules
  switch, version change, prerelease tag, or release claim occurs first.

### v0.7 fourth frozen matrix and queued playtest findings — 2026-08-14

- The fourth immutable matrix is retained at
  `/Users/jordanlevy/Documents/Codex/2026-08-14/agi-tycoon-v07-final-matrix-a04`
  from exact commit `82c0c24cfb58532c02163649c268ed50b1a46906`, tree
  `d45cd3018a95520764372916486171d1d024c117`, and package-lock SHA-256
  `216cfed686243ff4c504a9bda6e4a551405d6d2aa770b9eb831f72166ccf2d90`.
  Its read-only checkout contains 536 tracked files and retains identical
  before/after source manifests at
  `040ba7ac869c6e63ae9962dc6c855ac764a2b03feda3d90981f135daf4371d1e`.
  Node 22.11.0 ABI 127 and npm 10.9.0 ran TypeScript plus the five-file,
  68-test matrix/resource/evidence preflight Green before any shard.
- All four serial shards generated the exact 135-cell Cartesian set and pass
  135/135 strict artifact validation plus byte-identical canonical report
  checks. Their generation times are 1,849.3, 1,818.2, 1,861.7, and 1,931.9
  seconds. Artifact-list manifest hashes are
  `c480b80550827601a93eeee3ac1e567d0f7a03bacbabdbca59089d4e540202aa`,
  `fa22ea2fe6f8b58e43db89b00d5edbd0111fdf2530ec2b009a742a533e805f8b`,
  `7a8d6ece0fa0f5d7bbfb7adc62b21ffecc9bf66d8f6bb764f5ffe0aca5055caa`,
  and `4e15b534e72691d287d477053011089ae39926e13458a9c0783df0053dd3efa3`.
- The combined exact audit is Green for all 540 cells: all 420 maintained
  policies reach D1080 with positive cash, all 120 controls keep their required
  ending families and difficulty timing, and every integrity counter is zero.
  Target-crown membership is Frontier 59/60, Cheap 60/60, Open 59/60,
  Enterprise 60/60, and Privacy Enterprise 60/60. Mediocre is surviving and
  crownless in 60/60 cells; Consumer Flywheel survives in 60/60; all 60
  matched privacy/flywheel pairs keep the required data-versus-trust direction.
  The combined artifact identity is
  `847ccb2f1e90f999d7ce5e115c789094f620752f390e25c7b0be30abfc9278a5`;
  the retained audit JSON SHA-256 is
  `7147f6720fc781d63706fcf58c9cd93e9e3c699ba21cd7e90014de9760f7d9ba`.
- Jordan's latest playtest ideas are queued without changing this matrix or
  gameplay: readable user/customer/resource/model charts, spectator mode,
  distinct paid API products and multi-model subscription bundles, a longer
  campaign/continue mode, and late-polish onboarding. A second playtest note
  queues a telemetry-first lab GPU-utilization review and CheapMind generation
  review. Source confirms the shared opening rival model is 10B while
  CheapMind's later doctrine is 2B-8B and about 2.75B at opening fleet size.
  Current telemetry partially records actor GPU stocks, research compute, and
  later rich training runs, but it cannot reconcile daily serving/training/
  research/idle compute, preserve idle reasons or rival compute rationale, or
  emit an equivalent opening-model lifecycle snapshot. Telemetry-review
  outcome is `add telemetry`. Catalog version 16 now records the planned,
  unimplemented actor-day utilization and rival-rationale fields plus
  `trainingRunDailyAllocations` and `modelLifecycleSnapshots`; the logging
  implementation remains deferred to that future workstream.
- Jordan also reported the exact autosave notice around Q2. Read-only audit
  confirms safe rollback exists but preventive quota management does not. The
  shared `localStorage` design can retain up to 13 uncompressed full envelopes;
  prior D1080 evidence measured one current save near 2.8 MB. Existing tests
  inject failure but do not enforce an aggregate byte quota, and the notice
  loses the error kind and encoded sizes. The queued Red/Green seam is a
  byte-limited storage adapter, atomic autosave rotator, backward-compatible
  save codec, structured storage-write evidence, and a real-browser long-run
  quota check. No save, telemetry, balance, or UI implementation changed during
  the matrix. Catalog version 16 now records planned, unimplemented
  `storageWriteEvents` so the later workstream has an exact raw-data contract.

### v0.7 current-rules and public-version switch — 2026-08-14

- Red-first identity contracts required game `0.7.0-alpha.1`, current ruleset
  `v0.7.0`, the v0.7 base-law alias, a fresh v0.7 game, matching package and
  lockfile versions, and default autoplay with daily v0.7 resource evidence.
  The first focused run recorded four intended failures: current game/rules
  identity was still v0.6 in the core, fresh save, and autoplay paths. Explicit
  v0.6 compatibility was Green before the switch.
- `CURRENT_RULESET_ID` and `CURRENT_BASE_RULESET` now select the deeply frozen
  v0.7 record. `GAME_VERSION`, `package.json`, and both lockfile identities are
  `0.7.0-alpha.1`; save and telemetry schemas remain 5. Explicit v0.6
  resolution still uses `LEGACY_V06_RULESET` directly, so future current aliases
  cannot alter archived replay. Fresh state, UI `newGame`, telemetry, autoplay,
  and CLI omission now resolve v0.7. Sparse archived autoplay reports remain
  hard-pinned to v0.6.
- The small quarter-only `playGame` strategy harness is now explicitly frozen
  to v0.6 because all of its callers are historical Cycle 2/4 regressions and
  it has no daily resource-policy identity. Current v0.7 certification uses
  `runAutoplay`, which composes the shared daily research, talent, finance, and
  compute-resource actions. A contract protects that boundary rather than
  silently running an incomplete v0.7 path.
- Legacy schema fixtures that previously borrowed the default fresh-state
  builder now request v0.6 explicitly before removing or corrupting historical
  fields. Telemetry contracts require current v0.7 identity, preserve the
  frozen v0.6 schema-five rollover, and prove that an older game session is
  archived instead of resumed under the new build. The stale user/data
  rejection text now describes the actual capability gate rather than claiming
  the actions require exactly v0.6.
- Focused Green is 21 files and 150 tests across current/legacy core identity,
  state initialization, CLI defaults, save migrations, schema-five native and
  legacy replay, telemetry version/plugin/sync identity, and UI presentation
  persistence. The direct switch set is 6 files/28 tests Green; telemetry
  identity is 3 files/26 tests Green; TypeScript, JSON parsing, and whitespace
  checks are Green. The full serial suite, v0.7 performance gate, bundled
  browser pass, tracked release evidence, and annotated tag remain required.

### v0.7 exact release-candidate evidence and documentation — 2026-08-15

- Exact candidate commit `0d3d80865cc3cbc560231894cde7602e1fd5b0ea`, tree
  `97d29a1d1b237306f00609aec5757c53298a8ea5`, passed the final release
  gates. Its 546-file source-manifest SHA-256 is
  `266be582fe40f4b0b7678f994ce56a9d334ee632deacf57ae44f7c0c32eda1fa`.
  The external candidate-evidence manifest SHA-256 is
  `ed7aa94411a2034b67dd8888da0070e41327f4717ba5d062b53b66d70bf61ed3`.
- Node 26.4.0 passed 272 files and 2,151 tests in 1,165.52 seconds. Production
  build, zero-warning lint, engine-purity, catalog, diff, and CLI gates passed.
  Performance passed at 6.984 ms mean, 12.409 ms p95, and 7.619 seconds total,
  with 78 cohorts at high-water and one accepted D1,080 UI-store research
  action in 40.880 ms.
- The bundled IAB reproduced the real retained-origin Q2 storage-full state.
  Compact atomic autosaves then preserved the older Q2 save, wrote and loaded
  Q3, survived reload, and retained the completed research and accepted Series
  A state. A separate clean origin passed research, aggregate hiring, Series A,
  public-incumbent finance, Q2/Q3 autosaves, a complete D180 schema-five export,
  keyboard focus, accessibility, 320/768/1280/1920 containment, and clean
  console/network checks.
- Tracked evidence now records the a04 matrix boundary, exact Node 26
  performance, and exact browser run. The a04 matrix was explicit v0.7 at
  pre-public-build commit `82c0c24`; it passed all 540 strict cells but is not
  claimed as a run of the final public package identity.
- `docs/versions.md`, the v0.7 design ledger, the finish-game checkpoint, and
  `docs/ideas.md` now state release-candidate status. The future queue remains:
  readable charts, spectator mode, distinct API and subscription products,
  multi-model quotas and cost estimates, GPU autonomy and telemetry, CheapMind
  progression, longer campaigns, onboarding, and structured storage-write
  telemetry. Catalog-planned telemetry remains unimplemented.
- The local annotated `v0.7.0-alpha.1` tag identifies this documentation-only
  descendant of exact tested candidate `0d3d808`; no runtime or test file
  changed after that candidate. Do not merge or push to `main` without
  Jordan's approval. Continue the finish-game program with v0.8.
