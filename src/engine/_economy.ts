import { BASE_OPEX, GPU_OPEX_PER_QUARTER, GPU_PRICE } from './constants';

export function servingRevenue(servedTokens: number, price: number): number {
  return servedTokens * price;
}

export function quarterlyOpex(gpus: number): number {
  return BASE_OPEX + gpus * GPU_OPEX_PER_QUARTER;
}

export function gpuCapex(count: number): number {
  return count * GPU_PRICE;
}
