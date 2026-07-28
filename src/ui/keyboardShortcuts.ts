export interface SpacebarContext {
  key: string;
  /** Uppercase tagName of the event target, or null when unavailable. */
  targetTag: string | null;
  isContentEditable: boolean;
  hasEnded: boolean;
  speed: 0 | 1 | 2 | 4;
}

/** Space activates focused buttons and types into fields; the shortcut must lose those races. */
const SPACE_OWNING_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON']);

export function spacebarIntent(
  context: SpacebarContext,
): 'pause' | 'resume' | null {
  if (context.key !== ' ') return null;
  if (context.hasEnded) return null;
  if (context.isContentEditable) return null;
  if (context.targetTag && SPACE_OWNING_TAGS.has(context.targetTag)) {
    return null;
  }
  return context.speed === 0 ? 'resume' : 'pause';
}
