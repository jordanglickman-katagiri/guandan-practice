// Enumerate the legal plays available from a hand.

import { Card, Suit, SUITS, isWild, power, seqRank, SMALL_JOKER, BIG_JOKER } from './cards';
import { Combo, ComboType, beats, makeCombo } from './combos';

interface Pools {
  byRank: Map<number, Card[]>;
  wilds: Card[];
}

function pools(hand: readonly Card[], level: number): Pools {
  const byRank = new Map<number, Card[]>();
  const wilds: Card[] = [];
  for (const c of hand) {
    if (isWild(c, level)) wilds.push(c);
    else {
      const a = byRank.get(c.rank);
      if (a) a.push(c);
      else byRank.set(c.rank, [c]);
    }
  }
  return { byRank, wilds };
}

/** Pick real cards for each [rank, count] requirement, filling gaps with wilds. */
function take(p: Pools, req: [number, number][], suit?: Suit): { cards: Card[]; wildRanks: number[] } | null {
  const used: Card[] = [];
  const wildRanks: number[] = [];
  for (const [r, c] of req) {
    let pool = p.byRank.get(r) ?? [];
    if (suit) pool = pool.filter((x) => x.suit === suit);
    const k = Math.min(c, pool.length);
    for (let i = 0; i < k; i++) used.push(pool[i]);
    const missing = c - k;
    if (missing > 0) {
      if (r >= SMALL_JOKER) return null;
      for (let i = 0; i < missing; i++) wildRanks.push(r);
    }
  }
  if (wildRanks.length > p.wilds.length) return null;
  return { cards: [...used, ...p.wilds.slice(0, wildRanks.length)], wildRanks };
}

function build(
  p: Pools,
  type: ComboType,
  key: number,
  t: { cards: Card[]; wildRanks: number[] },
  extra: { rank?: number; suit?: Suit } = {},
): Combo {
  const wildCards = t.cards.slice(t.cards.length - t.wildRanks.length);
  return makeCombo(type, key, t.cards, wildCards, t.wildRanks, extra);
}

/**
 * All distinct plays (one card choice per type/key/size) the hand can make.
 * Wilds only substitute for a rank that is also present (or stand for themselves).
 */
export function generatePlays(hand: readonly Card[], level: number): Combo[] {
  const p = pools(hand, level);
  const W = p.wilds.length;
  const have = (r: number) => p.byRank.get(r)?.length ?? 0;
  const out: Combo[] = [];
  // A group of rank r can use wilds only if a real card of r is present or r is the level rank.
  const groupable = (r: number) => have(r) > 0 || (r === level && W > 0);

  // Singles, pairs, triples, bombs.
  for (let r = 2; r <= BIG_JOKER; r++) {
    if (!groupable(r)) continue;
    const isJ = r >= SMALL_JOKER;
    const max = isJ ? have(r) : have(r) + W;
    const key = power(r, level);
    for (let n = 1; n <= Math.min(max, 10); n++) {
      const t = take(p, [[r, n]]);
      if (!t) continue;
      if (n === 1) {
        // A single is always a real card; a lone wild is just a level card.
        out.push(build(p, 'single', key, t, { rank: r }));
      } else if (n === 2) out.push(build(p, 'pair', key, t, { rank: r }));
      else if (n === 3) out.push(build(p, 'triple', key, t, { rank: r }));
      else if (!isJ) out.push(build(p, 'bomb', key, t, { rank: r }));
    }
  }

  if (have(SMALL_JOKER) === 2 && have(BIG_JOKER) === 2) {
    const cards = [...p.byRank.get(SMALL_JOKER)!, ...p.byRank.get(BIG_JOKER)!];
    out.push(makeCombo('jokerBomb', 100, cards, [], []));
  }

  // Full houses: one per triple rank (pick the cheapest pair for it).
  for (let t = 2; t <= 14; t++) {
    if (!groupable(t)) continue;
    let best: { cards: Card[]; wildRanks: number[] } | null = null;
    let bestScore = Infinity;
    for (let q = 2; q <= BIG_JOKER; q++) {
      if (q === t || !groupable(q)) continue;
      const tk = take(p, [[t, 3], [q, 2]]);
      if (!tk) continue;
      const score = tk.wildRanks.length * 100 + power(q, level);
      if (score < bestScore) {
        bestScore = score;
        best = tk;
      }
    }
    if (best) out.push(build(p, 'fullHouse', power(t, level), best, { rank: t }));
  }

  // Sequences use natural rank positions; index 1 is a low Ace.
  const seq = (start: number, len: number, each: number, suit?: Suit) => {
    const req: [number, number][] = [];
    for (let i = 0; i < len; i++) req.push([seqRank(start + i), each]);
    return take(p, req, suit);
  };
  for (let s = 1; s <= 10; s++) {
    const t = seq(s, 5, 1);
    if (t && mixSuits(p, t.cards, level)) out.push(build(p, 'straight', s, t));
    for (const suit of SUITS) {
      const f = seq(s, 5, 1, suit);
      if (f) out.push(build(p, 'straightFlush', s, f, { suit }));
    }
  }
  for (let s = 1; s <= 12; s++) {
    const t = seq(s, 3, 2);
    if (t) out.push(build(p, 'consecutivePairs', s, t));
  }
  for (let s = 1; s <= 13; s++) {
    const t = seq(s, 2, 3);
    if (t) out.push(build(p, 'steelPlate', s, t));
  }
  return out;
}

/**
 * A plain straight must not be all one suit (that would be a straight flush).
 * Swap in an off-suit copy if possible (mutates `cards`); false if impossible.
 */
function mixSuits(p: Pools, cards: Card[], level: number): boolean {
  const real = cards.filter((c) => !isWild(c, level));
  if (new Set(real.map((c) => c.suit)).size > 1) return true;
  const suit = real[0].suit;
  for (let i = 0; i < cards.length; i++) {
    if (isWild(cards[i], level)) continue;
    const alt = (p.byRank.get(cards[i].rank) ?? []).find((x) => x.suit !== suit);
    if (alt) {
      cards[i] = alt;
      return true;
    }
  }
  return false;
}

/** Plays that may be made now: anything when leading, otherwise only plays that beat `top`. */
export function legalPlays(hand: readonly Card[], level: number, top: Combo | null): Combo[] {
  const all = generatePlays(hand, level);
  return top ? all.filter((c) => beats(c, top)) : all;
}
