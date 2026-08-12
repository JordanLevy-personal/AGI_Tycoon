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
