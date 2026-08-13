import {
  TALENT_DOMAINS,
  type AggregateTalentDomainState,
  type AggregateTalentState,
  type TalentDomain,
  type TalentProvider,
  type TalentSupply,
} from './contracts.js';

const TALENT_DOMAIN_SET: ReadonlySet<TalentDomain> = new Set(TALENT_DOMAINS);

function requireFiniteNonnegative(label: string, value: number): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${label} must be finite non-negative.`);
  }
}

function validatedDomains(
  state: Readonly<AggregateTalentState>,
): ReadonlyMap<TalentDomain, Readonly<AggregateTalentDomainState>> {
  const byDomain = new Map<
    TalentDomain,
    Readonly<AggregateTalentDomainState>
  >();

  for (const row of state.domains) {
    if (!TALENT_DOMAIN_SET.has(row.domain)) {
      throw new Error(`Unknown talent domain: ${String(row.domain)}.`);
    }
    if (byDomain.has(row.domain)) {
      throw new Error(`Duplicate talent domain: ${row.domain}.`);
    }
    requireFiniteNonnegative(`${row.domain} headcount`, row.headcount);
    requireFiniteNonnegative(`${row.domain} quality`, row.quality);
    requireFiniteNonnegative(
      `${row.domain} capacity per head`,
      row.capacityPerHead,
    );
    requireFiniteNonnegative(
      `${row.domain} salary per head per day`,
      row.salaryPerHeadPerDay,
    );
    const capacity = row.headcount * row.capacityPerHead;
    requireFiniteNonnegative(`${row.domain} capacity`, capacity);
    byDomain.set(row.domain, row);
  }

  for (const domain of TALENT_DOMAINS) {
    if (!byDomain.has(domain)) {
      throw new Error(`Missing talent domain: ${domain}.`);
    }
  }
  return byDomain;
}

/** Projects settled aggregate headcount only. Hiring lifecycle is a separate system. */
export class AggregateTalentProvider implements TalentProvider {
  readonly #state: Readonly<AggregateTalentState>;

  constructor(state: Readonly<AggregateTalentState>) {
    this.#state = state;
  }

  getSupply(): readonly TalentSupply[] {
    const byDomain = validatedDomains(this.#state);
    const supply = TALENT_DOMAINS.map((domain) => {
      const row = byDomain.get(domain)!;
      return Object.freeze({
        domain,
        capacity: row.headcount * row.capacityPerHead,
        quality: row.quality,
      });
    });
    return Object.freeze(supply);
  }
}
