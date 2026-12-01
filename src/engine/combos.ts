// Combination detection (with wild cards) and comparison.

import { Card, Suit, isWild, power, seqRank, SMALL_JOKER, BIG_JOKER } from './cards';

export type ComboType =
  | 'single'
  | 'pair'
  | 'triple'
  | 'fullHouse'
  | 'straight'
  | 'consecutivePairs'
  | 'steelPlate'
  | 'bomb'
  | 'straightFlush'
  | 'jokerBomb';

export interface WildUse {
  cardId: number;
  /** The rank the wild stands for. */
  rank: number;
  /** Suit it stands for (only meaningful in a straight flush). */
  suit: Suit | null;
}

export interface Combo {
  type: ComboType;
  /**
   * Comparison key within a type.
   * single/pair/triple/fullHouse/bomb: power of the (triple's) rank, so level > A.
   * straight/straightFlush/consecutivePairs/steelPlate: start index (1 = low Ace).
   */
  key: number;
  size: number;
  cards: Card[];
  wilds: WildUse[];
  /** The natural rank this combo is "of" (pairs, bombs, triple of a full house). */
  rank?: number;
  /** Suit of a straight flush. */
  suit?: Suit;
}

/** Bomb strength: 0 for non-bombs. 4-bomb < 5-bomb < SF < 6-bomb < ... < 10-bomb < joker bomb. */
export function bombStrength(c: Combo): number {
  if (c.type === 'jokerBomb') return 1000;
  if (c.type === 'straightFlush') return 55;
  if (c.type === 'bomb') return c.size * 10;
  return 0;
}
export const isBomb = (c: Combo) => bombStrength(c) > 0;

/** Does `play` beat `top` (the combo currently on the table)? */
export function beats(play: Combo, top: Combo): boolean {
  const sp = bombStrength(play);
  const st = bombStrength(top);
  if (sp > 0) {
    if (st === 0) return true;
    if (sp !== st) return sp > st;
    return play.key > top.key;
  }
  if (st > 0) return false;
  return play.type === top.type && play.size === top.size && play.key > top.key;
}

// ---------------------------------------------------------------------------

type Counts = Map<number, number>;

function countRanks(cards: Card[]): Counts {
  const m: Counts = new Map();
  for (const c of cards) m.set(c.rank, (m.get(c.rank) ?? 0) + 1);
  return m;
}

/**
 * Can the fixed cards plus `w` wilds form exactly the required rank multiset?
 * Returns the ranks the wilds stand for, or null. Wilds can never be jokers.
 */
function fit(fixed: Counts, w: number, req: Counts): number[] | null {
  for (const [r, c] of fixed) if ((req.get(r) ?? 0) < c) return null;
  const missing: number[] = [];
  for (const [r, c] of req) {
    const m = c - (fixed.get(r) ?? 0);
    if (m > 0) {
      if (r >= SMALL_JOKER) return null;
      for (let i = 0; i < m; i++) missing.push(r);
    }
  }
  return missing.length === w ? missing : null;
}

export function makeCombo(
  type: ComboType,
  key: number,
  cards: Card[],
  wildCards: Card[],
  wildRanks: number[],
  extra: { rank?: number; suit?: Suit } = {},
): Combo {
  const wilds: WildUse[] = wildCards.map((c, i) => ({
    cardId: c.id,
    rank: wildRanks[i],
    suit: type === 'straightFlush' ? extra.suit ?? null : null,
  }));
  return { type, key, size: cards.length, cards, wilds, ...extra };
}

function seqReq(start: number, len: number, each: number): Counts {
  const m: Counts = new Map();
  for (let i = 0; i < len; i++) m.set(seqRank(start + i), each);
  return m;
}

/**
 * Every legal reading of exactly these cards. Usually 0 or 1 results; with
 * wild cards there can be several (e.g. a 5-bomb or a full house), which the
 * UI turns into a "Play as…" picker.
 */
export function analyze(cards: Card[], level: number): Combo[] {
  const n = cards.length;
  if (n === 0) return [];
  const wilds = cards.filter((c) => isWild(c, level));
  const fixedCards = cards.filter((c) => !isWild(c, level));
  const w = wilds.length;
  const fixed = countRanks(fixedCards);
  const out: Combo[] = [];
  const add = (type: ComboType, key: number, wr: number[], extra: { rank?: number; suit?: Suit } = {}) => {
    if (out.some((o) => o.type === type && o.key === key)) return;
    out.push(makeCombo(type, key, cards, wilds, wr, extra));
  };

  if (n === 1) {
    const c = cards[0];
    add('single', power(c.rank, level), w ? [level] : [], { rank: c.rank });
    return out;
  }

  // Same-rank groups: pair, triple, bomb.
  const distinct = [...fixed.keys()];
  const sameRank = distinct.length === 0 ? level : distinct.length === 1 ? distinct[0] : null;
  if (sameRank !== null) {
    const wr = fit(fixed, w, new Map([[sameRank, n]]));
    if (wr) {
      const key = power(sameRank, level);
      if (n === 2) add('pair', key, wr, { rank: sameRank });
      else if (n === 3) add('triple', key, wr, { rank: sameRank });
      else if (sameRank < SMALL_JOKER) add('bomb', key, wr, { rank: sameRank });
    }
  }

  if (n === 4 && w === 0 && (fixed.get(SMALL_JOKER) ?? 0) === 2 && (fixed.get(BIG_JOKER) ?? 0) === 2) {
    add('jokerBomb', 100, []);
  }

  if (n === 5) {
    // Straight flush first so the plain-straight reading of the same cards is dropped.
    const suits = new Set(fixedCards.map((c) => c.suit));
    if (suits.size === 1 && !suits.has('J')) {
      const suit = fixedCards[0].suit;
      for (let s = 1; s <= 10; s++) {
        const wr = fit(fixed, w, seqReq(s, 5, 1));
        if (wr) add('straightFlush', s, wr, { suit });
      }
    }
    for (let s = 1; s <= 10; s++) {
      if (out.some((o) => o.type === 'straightFlush' && o.key === s)) continue;
      const wr = fit(fixed, w, seqReq(s, 5, 1));
      if (wr) add('straight', s, wr);
    }
    // Full house: triple + pair (pair may be a joker pair).
    // Prefer readings where wilds stand for ranks already present, or for themselves.
    const order = [...new Set([...distinct, level, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16])];
    for (const t of order) {
      if (t > 14) continue;
      for (const p of order) {
        if (p === t) continue;
        const wr = fit(fixed, w, new Map([[t, 3], [p, 2]]));
        if (wr) add('fullHouse', power(t, level), wr, { rank: t });
      }
    }
  }

  if (n === 6) {
    for (let s = 1; s <= 12; s++) {
      const wr = fit(fixed, w, seqReq(s, 3, 2));
      if (wr) add('consecutivePairs', s, wr);
    }
    for (let s = 1; s <= 13; s++) {
      const wr = fit(fixed, w, seqReq(s, 2, 3));
      if (wr) add('steelPlate', s, wr);
    }
  }

  return out;
}

/** Re-check a claimed combo against the actual cards. Returns the trusted reading or null. */
export function validate(cards: Card[], level: number, type: ComboType, key: number): Combo | null {
  return analyze(cards, level).find((c) => c.type === type && c.key === key) ?? null;
}
