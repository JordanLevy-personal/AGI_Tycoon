import { BASE_OPEX, COMPUTE_OPEX_PER_UNIT, COMPUTE_UNIT_PRICE } from './constants';

export function servingRevenue(servedTokens: number, price: number): number {
  return servedTokens * price;
}

export function quarterlyOpex(computeCapacity: number): number {
  return BASE_OPEX + computeCapacity * COMPUTE_OPEX_PER_UNIT;
}

export function computeCapex(units: number): number {
  return units * COMPUTE_UNIT_PRICE;
}
