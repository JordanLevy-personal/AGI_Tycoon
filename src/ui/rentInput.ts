/**
 * The RENT COMPUTE input, kept honest while auto-rent moves the fleet.
 *
 * The box was seeded from company.rentedGpus once, at mount, but auto-rent
 * changes that number without the player touching the input — so the box went
 * stale and APPLY turned into a release-everything button (it dispatched the
 * stale 0 while the lab held 16 auto-rented racks).
 *
 * The rule: the input mirrors the engine until the player edits it, holds
 * their edit while they type, and goes back to mirroring once the edit is
 * applied.
 */

export interface RentInputModel {
  /** What the input box shows. */
  draft: string;
  /** True once the player has edited the box since it last mirrored the engine. */
  dirty: boolean;
}

export function seedRentInput(rentedGpus: number): RentInputModel {
  return { draft: String(rentedGpus), dirty: false };
}

export function editRentInput(text: string): RentInputModel {
  return { draft: text, dirty: true };
}

/** The edit was dispatched; the box may mirror the engine again. */
export function applyRentInput(model: RentInputModel): RentInputModel {
  return { draft: model.draft, dirty: false };
}

/**
 * Bring the box back in line with the engine, unless the player owns it.
 * Returns the same object when nothing needs to change, so a render-time
 * setState can no-op on reference equality.
 */
export function reconcileRentInput(model: RentInputModel, rentedGpus: number): RentInputModel {
  if (model.dirty || model.draft === String(rentedGpus)) return model;
  return seedRentInput(rentedGpus);
}
