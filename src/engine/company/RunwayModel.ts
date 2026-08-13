import type { RunwayInput, RunwayModel } from './contracts.js';

function requireFinite(value: number, label: string): void {
  if (!Number.isFinite(value)) {
    throw new Error(`${label} must be finite`);
  }
}

function runwayDays(input: RunwayInput): number | null {
  requireFinite(input.cash, 'Cash');
  if (input.cash < 0) {
    throw new Error('Cash must be non-negative');
  }
  requireFinite(input.recurringBurn, 'Recurring burn');
  if (input.recurringBurn <= 0) return null;

  const result = input.cash / input.recurringBurn;
  requireFinite(result, 'Runway days');
  return result;
}

export function createRunwayModel(): RunwayModel {
  return Object.freeze({ runwayDays });
}
