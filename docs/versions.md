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

## Compare or run an older version

Compare two releases:

```sh
git diff --stat v0.2.0..v0.3.0
git log --oneline v0.2.0..v0.3.0
git diff --stat v0.3.1-alpha.1..v0.4.0-alpha.1
git log --oneline v0.3.1-alpha.1..v0.4.0-alpha.1
git diff --stat v0.4.0-alpha.1..v0.5.0-alpha.1
git log --oneline v0.4.0-alpha.1..v0.5.0-alpha.1
```

Create a side-by-side checkout without changing the active branch:

```sh
git worktree add ../AGI_Tycoon-v0.2.0 v0.2.0
```

Remove that checkout when it is no longer needed:

```sh
git worktree remove ../AGI_Tycoon-v0.2.0
```
