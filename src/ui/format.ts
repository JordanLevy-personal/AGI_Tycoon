/** Terminal-style number formatting: dense, unambiguous, mono-friendly. */

export function money(n: number): string {
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(1)}M`;
  if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(0)}K`;
  return `${sign}$${abs.toFixed(0)}`;
}

export function signedMoney(n: number): string {
  return n >= 0 ? `+${money(n)}` : money(n);
}

export function num(n: number, digits = 1): string {
  const abs = Math.abs(n);
  if (abs >= 1e6) return `${(n / 1e6).toFixed(digits)}M`;
  if (abs >= 1e3) return `${(n / 1e3).toFixed(digits)}K`;
  return n.toFixed(abs < 10 && n % 1 !== 0 ? 1 : 0);
}

export function signed(n: number, digits = 1): string {
  const s = Math.abs(n) < 10 ? n.toFixed(digits) : num(n, digits);
  return n >= 0 ? `+${s}` : `${s}`;
}

export function pct(n: number): string {
  return `${(n * 100).toFixed(0)}%`;
}

export function tokens(millions: number): string {
  if (millions >= 1000) return `${(millions / 1000).toFixed(1)}B tok`;
  return `${millions.toFixed(0)}M tok`;
}

export function quarterLabel(quarter: number): string {
  const year = 2027 + Math.floor((quarter - 1) / 4);
  const q = ((quarter - 1) % 4) + 1;
  return `Q${q} ${year}`;
}
