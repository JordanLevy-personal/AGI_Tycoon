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

### P1 — rivals cannot lose, and their behavior is illegible
4. No rival bankruptcy/exit; `_funding.ts:94-99` fires an offer
   unconditionally at cash ≤ 0 and dilution never ends. Financing has no
   stakes.
5. Rival prices only ratchet up (`RivalServiceResponse.ts:180-188`; cheap lab
   compounds 1.15 per repair, nothing ever lowers price). "Adaptive pivots"
   never touch price — the one signal players actually read.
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
- **Cycle 2 — rivals can lose.** Rival bankruptcy/exit (fire-sale of fleet,
  models go open-weights or vanish, one-time market shock), price repair
  becomes mean-reverting, pivots change price posture. The Wire announces
  exits. Financing gets stakes (investor patience).
- **Cycle 3 — compute market alive, daily.** (ideas.md #0b) Shared GPU
  supply pool: rival purchases move prices/lead times day-over-day.
- **Cycle 4 — training-run depth.** (ideas.md #3) Chinchilla explainer,
  capability RANGE projection, dataset selection per pretrain.
- **Cycle 5 — UX pass.** Pause-reason banner, auto-name fix, vitals fix,
  single runway selector, store selectors.

Ordering rationale: instrument before balance (evidence over vibes); market
truth before difficulty tuning (no point tuning a fake market); rival
failure states before compute contention (stakes first, then scarcity).
