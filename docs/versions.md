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

## Compare or run an older version

Compare two releases:

```sh
git diff --stat v0.2.0..v0.3.0
git log --oneline v0.2.0..v0.3.0
```

Create a side-by-side checkout without changing the active branch:

```sh
git worktree add ../AGI_Tycoon-v0.2.0 v0.2.0
```

Remove that checkout when it is no longer needed:

```sh
git worktree remove ../AGI_Tycoon-v0.2.0
```
