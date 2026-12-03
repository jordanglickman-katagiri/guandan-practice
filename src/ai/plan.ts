// Hand planning (decomposition): split a hand into combos that need as few plays
// as possible, treating bombs as free "control" plays, and deciding how to use wilds.
//
// Score = plays − bombs. Lower is better. A bomb is a play you can make at any time,
// so it doesn't cost tempo. This is the "hands to go out minus control plays" idea.

import { Card, isWild, seqRank, cardPower, BIG_JOKER, SMALL_JOKER } from '../engine/cards';
import { Combo, ComboType, analyze, isBomb, bombStrength } from '../engine/combos';
import { generatePlays } from '../engine/generate';

export interface Plan {
  groups: Combo[];
  /** Number of plays needed to empty the hand. */
  plays: number;
  bombs: number;
  /** plays − bombs (lower is better). */
  score: number;
}

type SeqKind = 'straight' | 'consecutivePairs' | 'steelPlate';
const SHAPES: { kind: SeqKind; len: number; each: number; max: number }[] = [
  { kind: 'straight', len: 5, each: 1, max: 10 },
  { kind: 'consecutivePairs', len: 3, each: 2, max: 12 },
  { kind: 'steelPlate', len: 2, each: 3, max: 13 },
];

interface Seq {
  shape: number;
  start: number;
}
interface LeafPlan {
  score: number;
  /** wild targets: rank each leftover wild joins (level = stays a level card). */
  wildTo: number[];
}
interface Node {
  score: number;
  seqs: Seq[];
  leaf: LeafPlan;
}

/** Score the leftover same-rank groups, choosing where the remaining wilds go. */
function leftover(c: number[], bombRanks: number[], w: number, level: number): LeafPlan {
  const evalCounts = (add: Map<number, number>): number => {
    let t = 0, p = 0, s = 0, b = 0;
    for (let r = 2; r <= 16; r++) {
      const n = c[r] + (add.get(r) ?? 0);
      if (n === 0) continue;
      if (n >= 4 && r <= 14) b++;
      else if (n >= 3) t++;
      else if (n === 2) p++;
      else s++;
    }
    const plays = t + Math.max(0, p - t) + s + b;
    return plays - b;
  };
  if (w === 0) return { score: evalCounts(new Map()), wildTo: [] };
  const targets = new Set<number>([level, ...bombRanks]);
  for (let r = 2; r <= 14; r++) if (c[r] > 0) targets.add(r);
  const T = [...targets];
  let best: LeafPlan = { score: Infinity, wildTo: [] };
  const consider = (wt: number[]) => {
    const add = new Map<number, number>();
    for (const r of wt) if (!bombRanks.includes(r)) add.set(r, (add.get(r) ?? 0) + 1);
    // Wilds joining a natural bomb just enlarge it (no play change).
    const sc = evalCounts(add);
    if (sc < best.score) best = { score: sc, wildTo: wt };
  };
  if (w === 1) for (const a of T) consider([a]);
  else for (let i = 0; i < T.length; i++) for (let j = i; j < T.length; j++) consider([T[i], T[j]]);
  return best;
}

function searchPlan(c: number[], w: number, bombRanks: number[], level: number): Node {
  const memo = new Map<string, Node>();
  const at = (i: number) => c[seqRank(i)];
  const rec = (wl: number, depth: number): Node => {
    const key = c.join(',') + '|' + wl;
    const hit = memo.get(key);
    if (hit) return hit;
    const leaf = leftover(c, bombRanks, wl, level);
    let best: Node = { score: leaf.score, seqs: [], leaf };
    if (depth < 6) {
      for (let si = 0; si < SHAPES.length; si++) {
        const sh = SHAPES[si];
        for (let s = 1; s <= sh.max; s++) {
          let missing = 0;
          for (let i = 0; i < sh.len; i++) missing += Math.max(0, sh.each - at(s + i));
          if (missing > wl || missing * 2 > sh.len * sh.each) continue;
          const took: number[] = [];
          for (let i = 0; i < sh.len; i++) {
            const r = seqRank(s + i);
            const k = Math.min(sh.each, c[r]);
            c[r] -= k;
            took.push(k);
          }
          const sub = rec(wl - missing, depth + 1);
          for (let i = 0; i < sh.len; i++) c[seqRank(s + i)] += took[i];
          if (sub.score + 1 < best.score) best = { score: sub.score + 1, seqs: [{ shape: si, start: s }, ...sub.seqs], leaf: sub.leaf };
        }
      }
    }
    memo.set(key, best);
    return best;
  };
  return rec(w, 0);
}

/** Pick the best Combo reading for a set of cards (prefer the intended type). */
function asCombo(cards: Card[], level: number, prefer?: ComboType): Combo | null {
  const a = analyze(cards, level);
  if (!a.length) return null;
  return a.find((x) => x.type === prefer) ?? a.sort((x, y) => bombStrength(y) - bombStrength(x))[0];
}

export function planNoSF(hand: Card[], level: number): Plan {
  const wilds = hand.filter((x) => isWild(x, level));
  const pool = new Map<number, Card[]>();
  for (const x of hand) if (!isWild(x, level)) pool.set(x.rank, [...(pool.get(x.rank) ?? []), x]);
  const groups: Combo[] = [];

  if ((pool.get(SMALL_JOKER)?.length ?? 0) === 2 && (pool.get(BIG_JOKER)?.length ?? 0) === 2) {
    groups.push(asCombo([...pool.get(BIG_JOKER)!, ...pool.get(SMALL_JOKER)!], level)!);
    pool.delete(SMALL_JOKER);
    pool.delete(BIG_JOKER);
  }
  const bombCards = new Map<number, Card[]>();
  for (const [r, cs] of pool) {
    if (r <= 14 && cs.length >= 4) {
      bombCards.set(r, cs);
      pool.delete(r);
    }
  }
  const c = new Array(17).fill(0);
  for (const [r, cs] of pool) c[r] = cs.length;
  const node = searchPlan(c, wilds.length, [...bombCards.keys()], level);

  // Build the actual card groups.
  const wildLeft = [...wilds];
  const take = (r: number) => pool.get(r)!.pop()!;
  for (const q of node.seqs) {
    const sh = SHAPES[q.shape];
    const cards: Card[] = [];
    for (let i = 0; i < sh.len; i++) {
      const r = seqRank(q.start + i);
      for (let k = 0; k < sh.each; k++) cards.push(pool.get(r)?.length ? take(r) : wildLeft.pop()!);
    }
    const cb = asCombo(cards, level, sh.kind);
    if (cb) groups.push(cb);
  }
  for (const r of node.leaf.wildTo) {
    const wc = wildLeft.pop();
    if (!wc) break;
    if (bombCards.has(r)) bombCards.get(r)!.push(wc);
    else pool.set(r, [...(pool.get(r) ?? []), wc]);
  }
  for (const [, cs] of bombCards) groups.push(asCombo(cs, level, 'bomb')!);

  // Same-rank leftovers: triples take the lowest pairs (full houses).
  const left = [...pool.entries()].filter(([, cs]) => cs.length > 0);
  const pw = (r: number) => (r === level ? 15 : r === 15 ? 16 : r === 16 ? 17 : r);
  const bombsL = left.filter(([r, cs]) => cs.length >= 4 && r <= 14);
  const triples = left.filter(([, cs]) => cs.length === 3).sort((a, b) => pw(a[0]) - pw(b[0]));
  const pairs = left.filter(([, cs]) => cs.length === 2).sort((a, b) => pw(a[0]) - pw(b[0]));
  const singles = left.filter(([, cs]) => cs.length === 1);
  for (const [, cs] of bombsL) groups.push(asCombo(cs, level, 'bomb')!);
  for (const [, cs] of triples) {
    const pr = pairs.length && pw(pairs[0][0]) < 15 ? pairs.shift() : undefined;
    groups.push(asCombo(pr ? [...cs, ...pr[1]] : cs, level, pr ? 'fullHouse' : 'triple')!);
  }
  for (const [, cs] of pairs) groups.push(asCombo(cs, level, 'pair')!);
  for (const [, cs] of singles) groups.push(asCombo(cs, level, 'single')!);
  for (const wc of wildLeft) groups.push(asCombo([wc], level, 'single')!);

  const valid = groups.filter(Boolean);
  const bombs = valid.filter(isBomb).length;
  return { groups: valid, plays: valid.length, bombs, score: valid.length - bombs };
}

const cache = new Map<string, Plan>();

/** Best plan for a hand. Tries keeping each possible straight flush intact. */
export function planHand(hand: readonly Card[], level: number): Plan {
  const key = level + ':' + hand.map((c) => c.id).sort((a, b) => a - b).join(',');
  const hit = cache.get(key);
  if (hit) return hit;
  const h = [...hand];
  let best = planNoSF(h, level);
  // Straight flushes that don't eat a natural bomb.
  const counts = new Map<number, number>();
  for (const c of h) if (!isWild(c, level)) counts.set(c.rank, (counts.get(c.rank) ?? 0) + 1);
  const sfs = generatePlays(h, level).filter(
    (p) => p.type === 'straightFlush' && p.cards.every((c) => isWild(c, level) || (counts.get(c.rank) ?? 0) < 4),
  );
  for (const sf of sfs) {
    const ids = new Set(sf.cards.map((c) => c.id));
    const rest = planNoSF(h.filter((c) => !ids.has(c.id)), level);
    if (rest.score < best.score || (rest.score === best.score && rest.bombs + 1 > best.bombs)) {
      best = { groups: [sf, ...rest.groups], plays: rest.plays + 1, bombs: rest.bombs + 1, score: rest.score };
    }
  }
  if (cache.size > 4000) cache.clear();
  cache.set(key, best);
  return best;
}

/** Display order for Auto-sort: bombs/controls first, then strongest to weakest. */
export function sortGroups(groups: Combo[], level: number): Combo[] {
  const top = (g: Combo) => Math.max(...g.cards.map((c) => cardPower(c, level)));
  return [...groups].sort((a, b) => bombStrength(b) - bombStrength(a) || top(b) - top(a));
}
