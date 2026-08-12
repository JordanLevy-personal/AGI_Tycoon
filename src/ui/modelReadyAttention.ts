import type { GameState } from '../engine/types';

interface AttentionCandidate {
  readonly kind: string;
  readonly modelId?: string;
}

/**
 * Keep a model-ready interruption only while its referenced model still needs
 * a deployment decision. This is presentation reconciliation, not a game rule.
 */
export function reconcileModelReadyAttention<TAttention extends AttentionCandidate>(
  state: Readonly<GameState>,
  attention: TAttention | undefined,
): TAttention | undefined {
  if (!attention || attention.kind !== 'modelReady') return attention;
  if (!attention.modelId) return undefined;
  return state.models.some(
    (model) => model.id === attention.modelId && model.status === 'ready',
  )
    ? attention
    : undefined;
}
