// Quarterly event cards. Effects are flat, attributable deltas — the engine
// books each one as a labeled contribution with source 'event:<id>'.

export interface EventCard {
  id: string;
  headline: string;
  effects: {
    cash?: number;
    hype?: number;
    trust?: number;
  };
}

export const EVENT_DECK: EventCard[] = [
  {
    id: 'gpuShortage',
    headline: 'GPU shortage: spot prices spike across every cloud.',
    effects: { cash: -800_000 },
  },
  {
    id: 'viralDemo',
    headline: 'A developer demo built on your API goes viral.',
    effects: { hype: 12 },
  },
  {
    id: 'benchmarkLeak',
    headline: 'Benchmark contamination allegations rattle the leaderboard.',
    effects: { trust: -4, hype: 3 },
  },
  {
    id: 'dataLawsuit',
    headline: 'A publisher files suit over training data provenance.',
    effects: { cash: -1_500_000, trust: -5 },
  },
  {
    id: 'cloudDiscount',
    headline: 'A hyperscaler offers discounted committed-use compute.',
    effects: { cash: 900_000 },
  },
  {
    id: 'enterprisePilot',
    headline: 'A Fortune 500 pilot quietly expands to production.',
    effects: { cash: 1_200_000, trust: 3 },
  },
  {
    id: 'modelOutageStory',
    headline: 'A postmortem of your worst outage trends on tech forums.',
    effects: { trust: -3, hype: 4 },
  },
  {
    id: 'openSourceBoom',
    headline: 'The open-source community ships a wave of tooling.',
    effects: { hype: 6 },
  },
];

export function findEvent(id: string): EventCard | undefined {
  return EVENT_DECK.find((card) => card.id === id);
}
