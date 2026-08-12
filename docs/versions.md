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
