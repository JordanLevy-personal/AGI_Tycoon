/**
 * crypto.randomUUID only exists in secure contexts (https / localhost).
 * Playtesting over LAN http (e.g. a phone hitting 192.168.x.x:5280) is an
 * insecure context, so the store must not hard-depend on it. Telemetry run
 * ids only need uniqueness, not cryptographic strength.
 */
export function randomRunId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return _fallbackUuid();
}

export function _fallbackUuid(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const nibble = Math.trunc(Math.random() * 16);
    const value = char === 'x' ? nibble : (nibble & 0x3) | 0x8;
    return value.toString(16);
  });
}
