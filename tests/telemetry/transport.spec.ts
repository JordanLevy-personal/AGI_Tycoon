import { describe, expect, it } from 'vitest';
import {
  buildTelemetryRequest,
  TELEMETRY_KEEPALIVE_BUDGET_BYTES,
} from '../../src/telemetry/transport';

describe('telemetry transport', () => {
  it('uses keepalive for small deltas that fit the browser budget', () => {
    const request = buildTelemetryRequest('{"runId":"small"}');

    expect(request).toMatchObject({
      method: 'POST',
      keepalive: true,
      headers: { 'content-type': 'application/json' },
    });
  });

  it('disables keepalive for full-quarter payloads above the body limit', () => {
    const body = 'x'.repeat(TELEMETRY_KEEPALIVE_BUDGET_BYTES + 1);
    const request = buildTelemetryRequest(body);

    expect(request.body).toBe(body);
    expect(request.keepalive).toBe(false);
  });

  it('measures UTF-8 bytes rather than JavaScript character count', () => {
    const body = '🚀'.repeat(TELEMETRY_KEEPALIVE_BUDGET_BYTES / 2);

    expect(body.length).toBe(TELEMETRY_KEEPALIVE_BUDGET_BYTES);
    expect(buildTelemetryRequest(body).keepalive).toBe(false);
  });
});
