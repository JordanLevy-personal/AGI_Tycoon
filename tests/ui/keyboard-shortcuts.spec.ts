import { describe, expect, it } from 'vitest';
import { spacebarIntent } from '../../src/ui/keyboardShortcuts';

const base = {
  key: ' ',
  targetTag: 'BODY' as string | null,
  isContentEditable: false,
  hasEnded: false,
  speed: 0 as 0 | 1 | 2 | 4,
};

describe('spacebarIntent', () => {
  it('resumes when paused', () => {
    expect(spacebarIntent({ ...base, speed: 0 })).toBe('resume');
  });

  it.each([1, 2, 4] as const)('pauses when running at %s×', (speed) => {
    expect(spacebarIntent({ ...base, speed })).toBe('pause');
  });

  it('ignores keys other than space', () => {
    expect(spacebarIntent({ ...base, key: 'p' })).toBeNull();
    expect(spacebarIntent({ ...base, key: 'Enter' })).toBeNull();
  });

  it.each(['INPUT', 'TEXTAREA', 'SELECT'])(
    'ignores space while typing in a %s',
    (targetTag) => {
      expect(spacebarIntent({ ...base, targetTag })).toBeNull();
    },
  );

  it('ignores space in contenteditable regions', () => {
    expect(spacebarIntent({ ...base, isContentEditable: true })).toBeNull();
  });

  it('ignores space when a button has focus (native activation wins)', () => {
    expect(spacebarIntent({ ...base, targetTag: 'BUTTON' })).toBeNull();
  });

  it('does nothing once the run has ended', () => {
    expect(spacebarIntent({ ...base, hasEnded: true, speed: 2 })).toBeNull();
    expect(spacebarIntent({ ...base, hasEnded: true, speed: 0 })).toBeNull();
  });

  it('tolerates a null target', () => {
    expect(spacebarIntent({ ...base, targetTag: null })).toBe('resume');
  });
});
