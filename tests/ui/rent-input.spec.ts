import { describe, expect, it } from 'vitest';
import {
  applyRentInput,
  editRentInput,
  reconcileRentInput,
  seedRentInput,
} from '../../src/ui/rentInput';

/**
 * The RENT COMPUTE box against a moving engine.
 *
 * The input used to be seeded from company.rentedGpus once, at mount. Auto-rent
 * moves that number without the player touching the box, so it went stale:
 * the headline read "16 rented" while the input still said 0 — and APPLY in
 * that state dispatched setRentedGpus(0), releasing every auto-rented rack.
 *
 * The contract: the box mirrors the engine until the player edits it, holds
 * their edit while they type, and goes back to mirroring once the edit is
 * applied.
 */
describe('the rent compute input against a moving engine', () => {
  it('seeds from what the lab already rents', () => {
    expect(seedRentInput(12)).toEqual({ draft: '12', dirty: false });
  });

  it('follows the engine while the player has not touched it', () => {
    // Auto-rent picked up 16 racks; the untouched box must say so, or APPLY
    // becomes a release-everything button.
    const model = reconcileRentInput(seedRentInput(0), 16);
    expect(model.draft).toBe('16');
    expect(model.dirty).toBe(false);
  });

  it('holds the player’s edit while the engine moves underneath', () => {
    const model = reconcileRentInput(editRentInput('40'), 16);
    expect(model.draft).toBe('40');
  });

  it('resumes following the engine once the edit is applied', () => {
    let model = applyRentInput(editRentInput('40'));
    model = reconcileRentInput(model, 40);
    expect(model.draft).toBe('40');
    // Later, auto-rent tops the fleet up past the applied value: follow again.
    model = reconcileRentInput(model, 56);
    expect(model).toEqual({ draft: '56', dirty: false });
  });

  it('returns the same model when nothing changed, so a render-time sync can no-op', () => {
    const clean = seedRentInput(16);
    expect(reconcileRentInput(clean, 16)).toBe(clean);
    const edited = editRentInput('40');
    expect(reconcileRentInput(edited, 16)).toBe(edited);
  });
});
