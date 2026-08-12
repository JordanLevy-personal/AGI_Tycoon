// The scripted policies moved to src/harness/policies.ts so the headless
// autoplay harness and the balance suite drive the engine with the same code.
// This re-export keeps tests/engine/strategy.spec.ts pointing at one source of
// truth without pinning the policies inside tests/.
export * from '../../src/harness/policies';
