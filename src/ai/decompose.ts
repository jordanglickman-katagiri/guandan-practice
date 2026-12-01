// Split a hand into combos that need as few plays as possible.
// Used by Auto-sort (一键理牌); the expert AI builds on it.

import { Card, SUITS, Suit, isWild, seqRank, cardPower } from '../engine/cards';
import { ComboType, analyze } from '../engine/combos';

export interface Group {
  cards: Card[];
  type: ComboType | 'wild' | 'mixed';
}

type Seq = { kind: 'straight' | 'consecutivePairs' | 'steelPlate' | 'straightFlush'; start: number; suit?: Suit };

const SEQ_SHAPES = [
  { kind: 'straight' as const, len: 5, each: 1, max: 10 },
  { kind: 'consecutivePairs' as const, len: 3, each: 2, max: 12 },
  { kind: 'steelPlate' as const, len: 2, each: 3, max: 13 },
];

/** Plays needed for leftover same-rank groups: triples absorb pairs as full houses. */
function groupPlays(counts: number[]): number {
  let t = 0, p = 0, s = 0;
  for (let r = 2; r <= 16; r++) {
    const c = counts[r];
    if (c === 0) continue;
    if (c >= 4) t += 1; // (bombs are removed earlier; defensive)
    else if (c === 3) t++;
    else if (c === 2) p++;
    else s++;
  }
  return t + Math.max(0, p - t) + s;
}

export function decompose(hand: readonly Card[], level: number): Group[] {
  const wilds = hand.filter((c) => isWild(c, level));
  const pool = new Map<number, Card[]>();
  for (const c of hand) if (!isWild(c, level)) pool.set(c.rank, [...(pool.get(c.rank) ?? []), c]);
  const groups: Group[] = [];

  // Joker bomb and natural bombs stay intact.
  if ((pool.get(15)?.length ?? 0) === 2 && (pool.get(16)?.length ?? 0) === 2) {
    groups.push({ cards: [...pool.get(16)!, ...pool.get(15)!], type: 'jokerBomb' });
    pool.delete(15);
    pool.delete(16);
  }
  for (const [r, cs] of pool) {
    if (r <= 14 && cs.length >= 4) {
      groups.push({ cards: cs, type: 'bomb' });
      pool.delete(r);
    }
  }

  // Natural straight flushes (5 same-suit consecutive cards) among the rest.
  for (const suit of SUITS) {
    for (let s = 10; s >= 1; s--) {
      const picks: Card[] = [];
      for (let i = 0; i < 5; i++) {
        const c = (pool.get(seqRank(s + i)) ?? []).find((x) => x.suit === suit);
        if (!c) break;
        picks.push(c);
      }
      if (picks.length === 5) {
        groups.push({ cards: picks, type: 'straightFlush' });
        for (const c of picks) pool.set(c.rank, pool.get(c.rank)!.filter((x) => x !== c));
      }
    }
  }

  // Search over sequences to minimise the number of plays.
  const counts = new Array(17).fill(0);
  for (const [r, cs] of pool) counts[r] = cs.length;
  const memo = new Map<string, { score: number; seqs: Seq[] }>();
  const at = (i: number) => counts[seqRank(i)];
  function search(depth: number): { score: number; seqs: Seq[] } {
    const key = counts.join(',');
    const hit = memo.get(key);
    if (hit) return hit;
    let best = { score: groupPlays(counts), seqs: [] as Seq[] };
    if (depth < 5) {
      for (const shape of SEQ_SHAPES) {
        for (let s = 1; s <= shape.max; s++) {
          let ok = true;
          for (let i = 0; i < shape.len && ok; i++) if (at(s + i) < shape.each) ok = false;
          if (!ok) continue;
          for (let i = 0; i < shape.len; i++) counts[seqRank(s + i)] -= shape.each;
          const sub = search(depth + 1);
          for (let i = 0; i < shape.len; i++) counts[seqRank(s + i)] += shape.each;
          if (sub.score + 1 < best.score) best = { score: sub.score + 1, seqs: [{ kind: shape.kind, start: s }, ...sub.seqs] };
        }
      }
    }
    memo.set(key, best);
    return best;
  }
  const { seqs } = search(0);

  const takeCard = (r: number) => {
    const cs = pool.get(r)!;
    // Prefer the suit we hold most of elsewhere less — simple: take the last one.
    const c = cs.pop()!;
    return c;
  };
  for (const q of seqs) {
    const shape = SEQ_SHAPES.find((x) => x.kind === q.kind)!;
    const cards: Card[] = [];
    for (let i = 0; i < shape.len; i++) for (let k = 0; k < shape.each; k++) cards.push(takeCard(seqRank(q.start + i)));
    groups.push({ cards, type: q.kind });
  }

  // Leftovers: triples (with a pair attached when available), pairs, singles.
  const left = [...pool.entries()].filter(([, cs]) => cs.length).sort((a, b) => cardPower(b[1][0], level) - cardPower(a[1][0], level));
  const triples = left.filter(([, cs]) => cs.length === 3);
  const pairs = left.filter(([, cs]) => cs.length === 2).reverse(); // attach the lowest pairs
  for (const [, cs] of triples) {
    const pair = pairs.shift();
    if (pair) groups.push({ cards: [...cs, ...pair[1]], type: 'fullHouse' });
    else groups.push({ cards: cs, type: 'triple' });
  }
  for (const [, cs] of pairs) groups.push({ cards: cs, type: 'pair' });
  for (const [, cs] of left.filter(([, cs]) => cs.length === 1)) groups.push({ cards: cs, type: 'single' });
  if (wilds.length) groups.push({ cards: wilds, type: 'wild' });

  // Order: wilds/controls first, then by strength, high to low.
  const strength = (g: Group) => Math.max(...g.cards.map((c) => cardPower(c, level)));
  const bombish = (g: Group) => (g.type === 'jokerBomb' ? 3 : g.type === 'bomb' || g.type === 'straightFlush' ? 2 : g.type === 'wild' ? 1 : 0);
  groups.sort((a, b) => bombish(b) - bombish(a) || strength(b) - strength(a));
  for (const g of groups) {
    if (g.type !== 'wild' && !analyze(g.cards, level).length) g.type = 'mixed';
  }
  return groups;
}

/** Number of plays a hand needs (lower is better). */
export const playsNeeded = (hand: readonly Card[], level: number) => decompose(hand, level).length;
