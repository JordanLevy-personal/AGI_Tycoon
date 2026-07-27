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

### P0 — the market is not real
1. Player and rival demand are computed independently; share is a post-hoc
   ratio (`simulation.ts:1599`). Nothing is contested; the market is not
   zero-sum. (`RivalMarket.ts:188-207` has no TAM cap or normalization.)
2. Leader/trust halos (1.75× / 1.35×) are **real cash for rivals, display-only
   for the player** (`RivalMarket.ts:178-186` vs `simulation.ts:1564-1571`).
   EnterpriseAI starts trust 68 vs threshold 70 → near-permanent 1.35× real
   demand for one rival only.
3. Endings gate on share of **requested** demand (`simulation.ts:1555`,
   `endings.ts:36-49`): a permanently degraded rival inflates the denominator
   and denies every crown. This is why codex's runs all "lost".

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
- **Cycle 1 — market truth.** One contested demand pool per segment (player
  + rivals normalized against TAM), share measured on **served** tokens,
  halos symmetric (real for everyone — leadership should matter), ending
  gates re-tuned on the new definition. Validate: scripted do-nothing run
  should end `alsoRan`/`marketIrrelevance`; competent frontier play should
  reach a crown ending.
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
