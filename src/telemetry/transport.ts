/**
 * Browsers cap keepalive request bodies at roughly 64 KiB. A full quarter with
 * per-lab market snapshots is larger, so only small telemetry deltas should use
 * keepalive. Normal POSTs have no such body limit.
 */
export const TELEMETRY_KEEPALIVE_BUDGET_BYTES = 60 * 1024;

export function buildTelemetryRequest(body: string): RequestInit {
  const byteLength = new TextEncoder().encode(body).byteLength;
  return {
    method: 'POST',
    body,
    headers: { 'content-type': 'application/json' },
    keepalive: byteLength <= TELEMETRY_KEEPALIVE_BUDGET_BYTES,
  };
}
