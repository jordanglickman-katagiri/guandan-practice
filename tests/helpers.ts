import { Card, DECK } from '../src/engine/cards';

const RANKS: Record<string, number> = { J: 11, Q: 12, K: 13, A: 14 };

/** cards('7S 7S 10H AH SJ BJ') → distinct Card objects (second copy used for duplicates). */
export function cards(spec: string): Card[] {
  const used = new Set<number>();
  return spec
    .trim()
    .split(/\s+/)
    .map((t) => {
      let rank: number;
      let suit: string;
      if (t === 'SJ') [rank, suit] = [15, 'J'];
      else if (t === 'BJ') [rank, suit] = [16, 'J'];
      else {
        suit = t.slice(-1);
        const r = t.slice(0, -1);
        rank = RANKS[r] ?? Number(r);
      }
      const c = DECK.find((d) => d.rank === rank && d.suit === suit && !used.has(d.id));
      if (!c) throw new Error(`No card left for ${t}`);
      used.add(c.id);
      return c;
    });
}
