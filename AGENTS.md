# AGI Tycoon — project instructions

- **Consult `docs/ideas.md` at the start of every session** and keep it
  current: add new ideas the moment they come up, move items to "In flight"
  when started, delete when shipped.
- TDD is the workflow: contract tests first (Red), implementation second
  (Green). Tests are the spec — implementation work must never edit
  `tests/` to make code pass.
- Engine purity: `src/engine/` is pure TypeScript, zero React imports,
  no Date/Math.random inside the simulation (seeded rng only).
- The attribution-trace invariant is load-bearing: for every traced metric,
  before + Σcontributions = after. New cash/metric flows must book
  contributions through the accrual helpers.
- Codex delegation: `codex exec -m gpt-5.5 -c model_reasoning_effort="low"`
  — do NOT set `service_tier="fast"` (burns usage limits; Jordan 2026-07-06).
  Codex implements directly when Codex quota is exhausted.
- Jordan playtests on `main`. While a playtest may be running, do feature
  work in worktrees/branches and hold merges until he confirms — editing
  files on main triggers Vite HMR and disrupts the game.
- Balance changes need evidence: use EXPORT RUN telemetry JSONs, and keep
  the scripted-policy balance harness (tests/engine/strategy.spec.ts) green
  or consciously retuned.
- For repeated local autoplay probes, add `--reuse` on the first run and
  retries, e.g. `npm run autoplay -- --reuse --seeds 2 --policies frontier`.
  It reuses matching cells under `node_modules/.cache/agi-autoplay` and
  regenerates all artifacts. Omit the flag for fresh release evidence.
