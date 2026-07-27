import type {
  CrownEndingId,
  EndingEvaluation,
  EndingId,
} from '../engine/types';

export type EndingTone = 'failure' | 'warning' | 'success';

export interface EndingPresentationInput {
  ending: EndingEvaluation;
  /** The last completed quarter, not the state's next-quarter cursor. */
  quarter: number;
  marketShare: number;
  trust: number;
  ecosystem: number;
  /** Realized net of the last closed quarter. Cycle 2 made this the line
   * between a crown and an also-ran, so the copy has to name it. Undefined
   * when no quarter has closed. */
  trailingNet?: number;
}

export interface EndingPresentation {
  eyebrow: string;
  title: string;
  summary: string;
  tone: EndingTone;
  crownHeading: 'CROWNS EARNED' | 'NO CROWNS EARNED';
  crownLabels: string[];
}

interface EndingDefinition {
  title: string;
  tone: EndingTone;
  closesLab: boolean;
  summary: (metrics: EndingMetrics) => string;
}

interface EndingMetrics {
  quarter: number;
  share: string;
  trust: string;
  ecosystem: string;
  /** True when the last closed quarter lost money. */
  bleeding: boolean;
  net: string;
}

const CROWN_LABELS = {
  frontierLab: 'FRONTIER LAB',
  efficientUtility: 'THE EFFICIENT UTILITY',
  openEcosystem: 'THE OPEN ECOSYSTEM',
  trustedEnterprise: 'THE TRUSTED ENTERPRISE',
} satisfies Record<CrownEndingId, string>;

const ENDING_DEFINITIONS = {
  bankrupt: {
    title: 'RUNWAY EXHAUSTED',
    tone: 'failure',
    closesLab: true,
    summary: ({ quarter, share, trust, ecosystem }) =>
      `Cash fell below zero in Q${quarter}. The lab exhausted its runway with ${share} market share, ${trust} trust, and ${ecosystem} ecosystem.`,
  },
  operatingCollapse: {
    title: 'THE SERVICE DEATH SPIRAL',
    tone: 'failure',
    closesLab: true,
    summary: ({ quarter, share, trust, ecosystem }) =>
      `By Q${quarter}, repeated service failures drove trust to ${trust} and market share to ${share}. The lab closed with ${ecosystem} ecosystem.`,
  },
  marketIrrelevance: {
    title: 'THE MARKET MOVED ON',
    tone: 'failure',
    closesLab: false,
    summary: ({ quarter, share, trust, ecosystem }) =>
      `After Q${quarter}, the lab held only ${share} market share and earned no crown. Trust finished at ${trust}, with ${ecosystem} ecosystem.`,
  },
  frontierLab: {
    title: CROWN_LABELS.frontierLab,
    tone: 'success',
    closesLab: false,
    summary: ({ share, trust, ecosystem }) =>
      `The lab finished #1 in capability with ${share} market share. Trust reached ${trust}, with ${ecosystem} ecosystem.`,
  },
  efficientUtility: {
    title: CROWN_LABELS.efficientUtility,
    tone: 'success',
    closesLab: false,
    summary: ({ share, trust, ecosystem }) =>
      `The lab finished #1 in capability per dollar with ${share} market share. Trust reached ${trust}, with ${ecosystem} ecosystem.`,
  },
  openEcosystem: {
    title: CROWN_LABELS.openEcosystem,
    tone: 'success',
    closesLab: false,
    summary: ({ share, trust, ecosystem }) =>
      `Open releases compounded into ${ecosystem} ecosystem and ${share} market share. Trust finished at ${trust}.`,
  },
  trustedEnterprise: {
    title: CROWN_LABELS.trustedEnterprise,
    tone: 'success',
    closesLab: false,
    summary: ({ share, trust, ecosystem }) =>
      `Trust reached ${trust}, and profitable demand sustained ${share} market share. Ecosystem finished at ${ecosystem}.`,
  },
  alsoRan: {
    title: 'A LAB, NOT A LEADER',
    tone: 'warning',
    closesLab: false,
    // Big but bleeding and small but solvent are two different runs, and the
    // player deserves to be told which one they just played.
    summary: ({ quarter, share, trust, ecosystem, bleeding, net }) =>
      bleeding
        ? `After Q${quarter}, ${share} market share was bought at ${net} a quarter. A crown needs books that close in the black. Trust finished at ${trust}, with ${ecosystem} ecosystem.`
        : `After Q${quarter}, ${share} market share was not enough to claim a defining advantage — the lab paid its own way and never found its edge. Trust finished at ${trust}, with ${ecosystem} ecosystem.`,
  },
} satisfies Record<EndingId, EndingDefinition>;

/**
 * Builds ending copy without reaching into the store or the DOM. Exhaustive
 * Typed registries keep every ending visible when the union gains a member.
 * Guidance focus is deliberately absent: outcomes depend only on game state.
 */
export function buildEndingPresentation(
  input: EndingPresentationInput,
): EndingPresentation {
  const definition = ENDING_DEFINITIONS[input.ending.primary];
  const metrics: EndingMetrics = {
    quarter: Math.max(1, Math.trunc(input.quarter)),
    share: _formatShare(input.marketShare),
    trust: _formatScore(input.trust),
    ecosystem: _formatScore(input.ecosystem),
    bleeding: input.trailingNet !== undefined && input.trailingNet < 0,
    net: _formatMoney(input.trailingNet ?? 0),
  };
  const crownLabels = input.ending.achieved.map((crown) => CROWN_LABELS[crown]);

  return {
    eyebrow: `${definition.closesLab ? 'LAB CLOSED' : 'RUN COMPLETE'} · Q${metrics.quarter}`,
    title: definition.title,
    summary: definition.summary(metrics),
    tone: definition.tone,
    crownHeading:
      crownLabels.length > 0 ? 'CROWNS EARNED' : 'NO CROWNS EARNED',
    crownLabels,
  };
}

function _formatShare(share: number): string {
  return `${(share * 100).toFixed(1)}%`;
}

function _formatScore(score: number): string {
  return Math.round(score).toString();
}

function _formatMoney(value: number): string {
  const sign = value < 0 ? '-' : '';
  const magnitude = Math.abs(value);
  if (magnitude >= 1e9) return `${sign}$${(magnitude / 1e9).toFixed(1)}B`;
  if (magnitude >= 1e6) return `${sign}$${(magnitude / 1e6).toFixed(1)}M`;
  if (magnitude >= 1e3) return `${sign}$${(magnitude / 1e3).toFixed(0)}k`;
  return `${sign}$${magnitude.toFixed(0)}`;
}
