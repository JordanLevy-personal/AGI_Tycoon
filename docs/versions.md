# AGI Tycoon versions

AGI Tycoon uses pre-1.0 semantic versions. Each playable checkpoint has an
annotated Git tag. The tags are immutable rollback and comparison points.

## v0.2.0 — v2.7 playable baseline (2026-08-11)

This version preserves `main` before the deeper/replayable work is merged.
It includes market segments, demand switching, momentum and sentiment, rival
rubber-banding, the model-parameter slider, and save-flow improvements.

Validation at the tag:

- 27 Vitest files passed.
- 222 tests passed.
- The production build passed.

## v0.3.0 — deeper/replayable integration (2026-08-11)

This version integrates the experimental deeper/replayable branch into
`main`. It adds autonomous rivals, one contested market, shared serving and
financing rules, the producer and hyperscaler compute market, headless balance
testing, detailed telemetry, explicit failure states, and the expanded market
and operations interface.

Distillation stays disabled in this version. Its replacement depends on the
future model-identity system.

Validation at the tag:

- The complete Vitest suite passed with the long simulation gates given their
  required timeout.
- The production build passed.
- The playable browser flow passed a fresh-run smoke test.

## v0.3.1-alpha.1 — stability and integration floor (2026-08-11)

This experimental-branch prerelease adds versioned save and telemetry
boundaries, an immutable save-migration registry with a frozen `v0.3.0`
fixture, typed rules and difficulty contracts, focused invariant helpers, and
the first daily system behind `EngineKernel`. It does not change game balance.

It also fixes the stale model-ready banner, contains the Market board at narrow
widths, and removes the last lint warning. This tag is for the
`codex/finish-game-experiment` branch. It is not approval to merge to `main`.

Validation at the tag:

- 127 Vitest files and 1,149 tests passed.
- The production build, lint, catalog parse, and diff checks passed.
- A save/reload replay matched uninterrupted play.
- The raw `v0.3.0` fixture loaded and advanced 30 days.
- Seven seed-1 autoplay results matched the `v0.3.0` JSON files exactly.
- The 20-seed × seven-policy identity matrix completed 140/140 runs with a
  63.3-second artifact write window and zero attribution anomalies. All 20 runs
  for each policy reached
  its expected ending: `frontierLab`, `efficientUtility`, `openEcosystem`,
  `trustedEnterprise`, `alsoRan`, `operatingCollapse`, or
  `marketIrrelevance`, respectively. Every starve-inference run ended on day
  540; the other 120 runs reached the 1,080-day horizon. Evidence:
  `docs/testing/evidence/v0.3.1-alpha.1-autoplay.md`.
- This matrix covers policy identities on the one unchanged `v0.3.0` ruleset,
  not three behavioral difficulty cells. The v0.3.1 Founder, Challenger, and
  Frontier presets are identity-only overlays with identical numerical rules;
  the first distinct preset matrix is a v0.4 gate.
- The browser smoke passed training, readiness, deployment, save, reload,
  Market inspection, a clean console, and document containment at 320, 768,
  1280, and 1920 CSS pixels.

## v0.4.0-alpha.1 — economic laws and difficulty (2026-08-12)

This experimental prerelease makes the startup race obey explicit economic
laws before later compounding systems arrive. It removes the dead free rival
growth path, makes parameter scale materially affect capability, gives
CheapMind real model-margin price actions, smooths public competitive halos,
and ships measured Founder, Challenger, and Frontier openings.

Save schema 2 and telemetry schema 2 preserve ruleset and difficulty identity.
Telemetry catalog v10 also preserves the per-model settled serving book used by
the price policy. Migrated v0.3.1 saves keep that new policy disabled through
their legacy rival rules. The new-game dialog shows every preset axis and
remains safe at desktop, portrait, and landscape sizes.

Validation at the tag:

- 135 Vitest files and 1,206 tests passed.
- Production build, lint, catalog parse, diff check, and CLI help passed.
- The maintained matrix completed 300 runs: 20 seeds x five policies x three
  difficulties. The controls completed another 120 runs. Both matrices had
  zero attribution anomalies.
- All active Frontier seeds survived and regained the benchmark lead after a
  later loss. Founder allowed the weak-opening recovery contract. Inactivity
  ended in market irrelevance on Founder and Challenger, but bankruptcy on
  Frontier.
- The browser gate passed all three openings, the Challenger model lifecycle,
  save/reload identity, keyboard and focus safety, narrow-dialog scrolling,
  four Market widths, and a clean console.
- Tracked evidence:
  `docs/testing/evidence/v0.4.0-alpha.1-autoplay.md` and
  `docs/testing/v0.4-browser-smoke.md`.

This tag is for `codex/finish-game-experiment`. It is not approval to merge or
push to `main`.

## v0.5.0-alpha.1 — model laboratory (2026-08-12)

This experimental prerelease makes each model release a specific, uncertain,
and explained bet. It adds immutable training plans, selected datasets,
compute-optimal guidance, calibrated p10/p50/p90 projections, weighted idle-GPU
allocation, deterministic checkpoints and loss curves, seeded realization,
multi-benchmark identity, architecture traits, earned perceptions, and stored
segment-demand explanations.

The player and autonomous rivals use the same validation, scaling, allocation,
realization, identity, and canonical action contracts. Rivals can maintain
multi-model price ladders. Save schema 3 and telemetry schema 3 preserve rich
model-laboratory state and transient evidence. Frozen v0.4 save and telemetry
fixtures protect the migration boundary. Versioned compressed tab recovery
keeps public exports canonical and prevents sequence reuse after a save rewind.

Validation at the tag:

- 163 Vitest files and 1,342 tests passed.
- Production build, lint, catalog parse, diff check, and CLI help passed.
- The maintained matrix completed 300 runs: 20 seeds x five policies x three
  difficulties. The controls completed another 120 runs. Both matrices had
  zero attribution anomalies, and all maintained runs reached day 1,080.
- All 60 active Frontier-policy runs survived and reached the benchmark lead.
  A rival later took the lead in 41 runs; all 41 recovered. The focused causal
  contract proves recovery after a later accepted canonical deploy.
- The browser gate passed rich plan creation, allocation, checkpoints,
  completion, deployment, explained demand, active and completed save/reload,
  a clean console, and document containment at 320, 768, 1,280, and 1,920 CSS
  pixels.
- Tracked evidence:
  `docs/testing/evidence/v0.5.0-alpha.1-autoplay.md` and
  `docs/testing/v0.5-browser-smoke.md`.

This tag is for `codex/finish-game-experiment`. It is not approval to merge or
push to `main`.

## v0.6.0-alpha.1 — users, loyalty, and the data economy (2026-08-12)

This experimental prerelease replaces abstract current-rules demand with a
bounded user market. Finite cohorts discover products, become active, switch,
churn, build loyalty, and generate the exact token request book. Immutable
subscription plans, consent-bound user data, provenance-aware corpora, and
synthetic-data programs make pricing and data policy part of the model race.

The player and autonomous rivals use the same current-rules actions and laws.
Older rulesets keep their earlier demand, research, finance, and model behavior.
Game version `0.6.0-alpha.1` uses ruleset `v0.6.0`, save schema 4, telemetry
schema 4, and telemetry catalog 14. Frozen v0.5 fixtures protect both
compatibility boundaries:

- save fixture SHA-256:
  `0a708f2eda202e7aac8a13adb4a0679117d9c0f37f4c466bf664de50fe90f939`;
- telemetry fixture SHA-256:
  `5f011be0faeda7ae351585f4b6915f62467da70a5d1899ffe17a5986d25a8477`;
- peeled v0.5 tag commit:
  `c0779f6148a1577c5d4eb33b8e7b0d75be157f32`.

Validation at the tag:

- 208 Vitest files and 1,658 tests passed.
- The production build, zero-warning lint, catalog parse, diff check, and CLI
  help passed.
- The strict Node 26 performance gate passed at 8.478 ms mean per day,
  10.615 ms p95, 9.202 seconds for 1,080 days, cohort high-water 83, and
  28.364 ms for a real late-run Users & Data action. The raw result SHA-256 is
  `10b04f0704cdc9f9a04616fca3bf536c22c5c58fb3a627c991cad877878b8b39`.
- The final matrix contains 420 maintained cells and 120 controls. Every
  maintained run reached day 1,080 with positive cash, and all 540 artifacts
  recorded zero anomalies. Target-crown membership was Frontier 60/60, Cheap
  48/60, Open 60/60, Enterprise 58/60, privacy-enterprise 60/60, and
  consumer-flywheel 0/60. The consumer policy survived every cell and kept its
  measured higher-corpus, lower-trust cost. Separate source contracts keep
  ending evaluation independent of the selected strategy.
- Matrix SHA-256 values for the maintained report, maintained JSON manifest,
  control report, and control JSON manifest are
  `627be865eed9cab55b7795788fbf076be48d34bf72921714d0605bf2f74a6df7`,
  `11f08908365903c1afc53f8229f48d051ee9d361aa11f2a073b0ac6e522ae1a7`,
  `56efda593fc344471fed885398220d809dd817b78a67fec8bfbf5634a3c14e1c`,
  and `17ae48aeb43b148ea097b7ae63cc18d35d255282c17a2c86ee58febe3663faa5`.
- The bundled-browser gate passed privacy-first and consumer-flywheel flows,
  corpus-aware training, synthetic settlement, save/reload, complete rich
  export, keyboard focus, responsive containment, and a clean captured console
  and network window.
- Tracked evidence:
  `docs/testing/evidence/v0.6.0-alpha.1-performance.md`,
  `docs/testing/evidence/v0.6.0-alpha.1-autoplay.md`, and
  `docs/testing/v0.6-browser-smoke.md`.

This tag is for `codex/finish-game-experiment`. It is not approval to merge or
push to `main`.

## v0.7 on `main` — stabilization (2026-12-22)

Follows the `v0.7.0-alpha.1` tag. Not separately tagged. Jordan chose to
release it without a playtest. Save schema 5 and ruleset `v0.7.0` are kept.

- A new training run defaults to an even split of idle GPUs. It used to ask
  for 100%, which stalled every other run. The form previews the split and
  warns before a run would pause.
- Research budgets start at what the program's staff can use. Running programs
  flag a mismatch and offer a one-click fix.
- **Rule change:** research gets its budgeted GPUs before training, after
  serving. Training used to take every idle GPU, so research made no progress
  during a run at 100%. The rule is the same for the player and rivals.
- Tests that simulate whole campaigns have a 120-second limit.

Autoplay before and after the rule change, 9 policies and 5 seeds each: no
unexplained numbers in either set, and every policy met or missed its target
crown as before. Median final cash moved most for `cheap` ($36.9M to $23.7M)
and `frontier` ($20.9M to $27.4M). `privacy-enterprise` rose from 6.8% to
18.8% median share. OpenForge exited or was winding down in 5 of 45 runs, up
from 2. Not yet retuned.

## v0.7.0-alpha.1 — research, talent, and startup finance

This experimental release candidate replaces instant current-rules research
with funded programs. Cash, delivered compute, and aggregate domain talent are
separate visible limits. Program effects apply once and flow to named model,
data, evaluation, post-training, and distillation consumers. The player and
rivals hire talent and start programs through the same canonical actions.

Startup finance now uses share-based cap tables, priced preferred rounds,
distinct term sheets, objective milestone tranches, stage order, dilution,
option-pool top-ups, and deterministic exit-waterfall projections. The public
incumbent has operating cash, obligations, capital budgets, and decision delay
instead of free capability. The Research and Finance tabs show the same public
facts used by the engine.

Game `0.7.0-alpha.1` uses ruleset `v0.7.0`, save schema 5, telemetry schema 5,
and telemetry catalog 16. Explicit v0.6 runs remain frozen. Schema-five export
includes research-program days, effect applications, talent-domain states,
funding events, capital snapshots, and incumbent-finance evidence.

The candidate also repairs the browser-storage-full autosave defect reported
around Q2. Compact gzip autosaves remain compatible with old plain JSON. Quota
retries can remove only older autosaves, and the write path provides rollback
and read-back verification. It does not remove the primary save, a quicksave,
or a manual save. Structured `storageWriteEvents` telemetry remains planned;
it is not implemented in this release candidate.

Exact final candidate:

- commit `0d3d80865cc3cbc560231894cde7602e1fd5b0ea`;
- tree `97d29a1d1b237306f00609aec5757c53298a8ea5`;
- 546 tracked files;
- source-manifest SHA-256
  `266be582fe40f4b0b7678f994ce56a9d334ee632deacf57ae44f7c0c32eda1fa`;
- package-lock SHA-256
  `f35e1dac46c2a6c0cbf614eeb170878cb5bd535df268f6ef0495a0b7e9c9129b`;
- external candidate-evidence manifest SHA-256
  `ed7aa94411a2034b67dd8888da0070e41327f4717ba5d062b53b66d70bf61ed3`.

Release-candidate validation:

- Six focused files and 52 tests passed under Node 26.4.0. The complete suite
  passed 272 files and 2,151 tests in 1,165.52 seconds.
- Production build, zero-warning lint, catalog parse, engine-purity, diff, and
  CLI-help checks passed.
- The Node 26 performance gate completed D1,080 at 6.984 ms mean per day,
  12.409 ms p95, and 7.619 seconds total. Cohort high-water was 78. A real
  D1,080 UI-store research action was accepted in 40.880 ms. The raw result
  SHA-256 is
  `1d71c65c7465d51c1201e6d1d2a8568f708accdc1af7e4e9df9906ca4a2a9984`.
- The explicit v0.7 a04 matrix passed 540 strict cells at pre-public-build
  commit `82c0c24`. All 420 maintained cells reached D1,080 with positive cash,
  all 120 controls kept their required ending families, and all integrity
  counters were zero. This proves the explicit v0.7 laws at that commit. It
  does not claim that the matrix ran with the final public package identity.
- The bundled-browser gate passed a clean research, hiring, Series A, and
  public-incumbent flow. It also recovered the retained Q2 quota-failure origin
  through Q3, preserved old valid saves, loaded the new compact autosave, and
  exported a complete 180-day schema-five run. Keyboard focus, 320/768/1280/
  1920 containment, console, and network checks passed. The export SHA-256 is
  `9eae6d18702ea9e6f9fd3bda31a763bbd8c1b5725cac69a30e4aa64a044aa21a`.
- Tracked evidence:
  `docs/testing/evidence/v0.7.0-alpha.1-autoplay.md`,
  `docs/testing/evidence/v0.7.0-alpha.1-performance.md`, and
  `docs/testing/v0.7-browser-smoke.md`.

The local annotated `v0.7.0-alpha.1` tag identifies the documentation-only
descendant of exact tested candidate `0d3d808`. No runtime or test file changed
after that candidate. This tag is for `codex/finish-game-experiment`. It is not
approval to merge or push to `main`.

## Compare or run an older version

Compare two releases:

```sh
git diff --stat v0.2.0..v0.3.0
git log --oneline v0.2.0..v0.3.0
git diff --stat v0.3.1-alpha.1..v0.4.0-alpha.1
git log --oneline v0.3.1-alpha.1..v0.4.0-alpha.1
git diff --stat v0.4.0-alpha.1..v0.5.0-alpha.1
git log --oneline v0.4.0-alpha.1..v0.5.0-alpha.1
git diff --stat v0.5.0-alpha.1..v0.6.0-alpha.1
git log --oneline v0.5.0-alpha.1..v0.6.0-alpha.1
```

Create a side-by-side checkout without changing the active branch:

```sh
git worktree add ../AGI_Tycoon-v0.2.0 v0.2.0
```

Remove that checkout when it is no longer needed:

```sh
git worktree remove ../AGI_Tycoon-v0.2.0
```
