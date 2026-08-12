import type { CSSProperties } from 'react';

/**
 * The shared geometry of a Market-tab operating card.
 *
 * Your lab and every rival sit in one row so the player can read a vital
 * across the field without moving their eyes. That only works while the
 * sections line up exactly, so the boxes are defined once here rather than
 * copied per card and drifting apart on the next edit.
 */
/**
 * `alignContent: start` is load-bearing, not cosmetic: the cards share a grid
 * row, so every card is stretched to the tallest one, and a stretched card
 * silently pads its own sections apart. A card with four sections stretched
 * them twice as far as a card with eleven, which put SHARE on five different
 * baselines. Packing to the top keeps each section its natural height, so the
 * vitals line up across the row and the slack lands at the bottom.
 */
export const CARD_STYLE: CSSProperties = {
  display: 'grid',
  gap: 10,
  alignContent: 'start',
};

export const CARD_HEADER_STYLE: CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  gap: 8,
  alignItems: 'start',
  flexWrap: 'wrap',
  minWidth: 0,
};

export const CARD_CHIPS_STYLE: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'auto auto',
  gap: '4px 12px',
  alignItems: 'center',
  minWidth: 0,
};

export const CARD_VITALS_STYLE: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
  gap: 8,
  padding: 10,
  background: '#0b101a',
  border: '1px solid #1d2635',
};

export const CARD_OPERATIONS_STYLE: CSSProperties = {
  display: 'grid',
  gap: 8,
  padding: 10,
  background: '#0b101a',
  border: '1px solid #1d2635',
};

export const CARD_CAPITAL_STYLE: CSSProperties = {
  display: 'grid',
  gap: 5,
  padding: 10,
  background: '#10141c',
  border: '1px solid #30394a',
};

export const CARD_ROW_STYLE: CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  gap: 8,
};

export const CARD_BOOKS_HEADING_STYLE: CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  gap: 8,
  alignItems: 'baseline',
};
