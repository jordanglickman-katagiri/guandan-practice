// Cards, ranks and the level-aware single-card order.

export type Suit = 'S' | 'H' | 'C' | 'D' | 'J';

/** rank: 2..14 (11=J, 12=Q, 13=K, 14=A), 15 = Small Joker, 16 = Big Joker. */
export interface Card {
  readonly id: number;
  readonly suit: Suit;
  readonly rank: number;
}

export const ACE = 14;
export const SMALL_JOKER = 15;
export const BIG_JOKER = 16;
export const SUITS: readonly Suit[] = ['S', 'H', 'C', 'D'];
export const LEVEL_ORDER = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14] as const;

/** The 108-card deck. Card ids 0..107 are stable, so we can store ids. */
export const DECK: readonly Card[] = (() => {
  const cards: Card[] = [];
  let id = 0;
  for (let d = 0; d < 2; d++)
    for (const suit of SUITS)
      for (let rank = 2; rank <= 14; rank++) cards.push({ id: id++, suit, rank });
  for (let d = 0; d < 2; d++) {
    cards.push({ id: id++, suit: 'J', rank: SMALL_JOKER });
    cards.push({ id: id++, suit: 'J', rank: BIG_JOKER });
  }
  return cards;
})();

export const cardById = (id: number): Card => DECK[id];

export const isJoker = (c: Card) => c.rank >= SMALL_JOKER;
export const isLevelCard = (c: Card, level: number) => c.rank === level;
/** 逢人配: the two heart cards of the current level rank are wild. */
export const isWild = (c: Card, level: number) => c.suit === 'H' && c.rank === level;

/**
 * Single-card strength (also used for pairs, triples, full houses, bombs):
 * Big Joker 17 > Small Joker 16 > level card 15 > A 14 > K 13 ... > 2.
 */
export function power(rank: number, level: number): number {
  if (rank === BIG_JOKER) return 17;
  if (rank === SMALL_JOKER) return 16;
  if (rank === level) return 15;
  return rank;
}
export const cardPower = (c: Card, level: number) => power(c.rank, level);

/** In sequences, index 1 means a low Ace. */
export const seqRank = (i: number) => (i === 1 ? ACE : i);

export function rankLabel(rank: number): string {
  switch (rank) {
    case 11: return 'J';
    case 12: return 'Q';
    case 13: return 'K';
    case 14: return 'A';
    case 15: return 'SJ';
    case 16: return 'BJ';
    default: return String(rank);
  }
}

export const SUIT_SYMBOL: Record<Suit, string> = { S: '♠', H: '♥', C: '♣', D: '♦', J: '' };

export function cardLabel(c: Card): string {
  if (c.rank === SMALL_JOKER) return 'Small Joker';
  if (c.rank === BIG_JOKER) return 'Big Joker';
  return rankLabel(c.rank) + SUIT_SYMBOL[c.suit];
}

/** Sort strongest first (hand display order), then by suit. */
export function sortCards(cards: readonly Card[], level: number): Card[] {
  const suitOrder: Record<Suit, number> = { J: 0, H: 1, S: 2, C: 3, D: 4 };
  return [...cards].sort((a, b) => {
    const wa = isWild(a, level) ? 1 : 0;
    const wb = isWild(b, level) ? 1 : 0;
    const pa = cardPower(a, level) + (wa ? 0.5 : 0);
    const pb = cardPower(b, level) + (wb ? 0.5 : 0);
    if (pa !== pb) return pb - pa;
    return suitOrder[a.suit] - suitOrder[b.suit] || a.id - b.id;
  });
}

// ---- Seeded random numbers (reproducible games and tests) ----
export type Rng = () => number;

export function makeRng(seed: number): Rng {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle<T>(arr: readonly T[], rng: Rng): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
