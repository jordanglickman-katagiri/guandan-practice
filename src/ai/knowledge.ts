// What a player can work out from public information: exact card counts, unseen cards,
// which cards could still beat a combo, and light "reads" from passes.
// Built only from a PlayerView.

import { Card, DECK, cardPower, isWild } from '../engine/cards';
import { Combo, beats } from '../engine/combos';
import { partnerOf, teamOf } from '../engine/rules';
import { PlayerView } from '../engine/view';

export interface PassRead {
  seat: number;
  type: Combo['type'];
  size: number;
  key: number;
}

export interface Knowledge {
  seat: number;
  partner: number;
  /** Exact counts (players can count every card played). */
  counts: number[];
  out: boolean[];
  /** Cards not in my hand and not yet played. */
  unseen: Card[];
  /** Cards known to be in a specific other hand (tribute/return I gave). */
  known: Map<number, number>;
  /** For players who paid me tribute: they held nothing stronger than this power (wilds aside). */
  capPower: Map<number, number>;
  /** Times a player passed when they could have been expected to beat (opponent held the trick). */
  passes: PassRead[];
  /** Combo types each seat has won a trick with / led. */
  shown: Map<number, Set<string>>;
  /** Consecutive passes on the current trick. */
  passesInRow: number;
}

export function know(v: PlayerView): Knowledge {
  const counts = [27, 27, 27, 27];
  const played = new Set<number>();
  for (const e of v.log) {
    if (e.kind === 'play') {
      counts[e.seat] -= e.combo.size;
      e.combo.cards.forEach((c) => played.add(c.id));
    }
  }
  for (const t of v.tributeMoves) {
    counts[t.from] -= 1;
    counts[t.to] += 1;
  }
  const mine = new Set(v.hand.map((c) => c.id));
  const unseen = DECK.filter((c) => !mine.has(c.id) && !played.has(c.id));

  const known = new Map<number, number>();
  const capPower = new Map<number, number>();
  for (const t of v.myTransfers) {
    if (t.from === v.seat && !played.has(t.card.id)) known.set(t.card.id, t.to);
    if (t.to === v.seat && t.kind === 'tribute') capPower.set(t.from, cardPower(t.card, v.level));
  }

  // Passes: who passed while an opponent held the trick (a mild sign of weakness in that type).
  const passes: PassRead[] = [];
  const shown = new Map<number, Set<string>>();
  let top: { seat: number; combo: Combo } | null = null;
  let passesInRow = 0;
  for (const e of v.log) {
    if (e.kind === 'play') {
      top = { seat: e.seat, combo: e.combo };
      passesInRow = 0;
      if (!shown.has(e.seat)) shown.set(e.seat, new Set());
      shown.get(e.seat)!.add(e.combo.type);
    } else if (e.kind === 'pass') {
      passesInRow++;
      if (top && teamOf(top.seat) !== teamOf(e.seat)) passes.push({ seat: e.seat, type: top.combo.type, size: top.combo.size, key: top.combo.key });
    } else if (e.kind === 'trickEnd') {
      top = null;
      passesInRow = 0;
    }
  }
  return {
    seat: v.seat,
    partner: partnerOf(v.seat),
    counts,
    out: [0, 1, 2, 3].map((s) => v.finished.includes(s)),
    unseen,
    known,
    capPower,
    passes,
    shown,
    passesInRow,
  };
}

/** Count of unseen natural cards by rank, plus unseen wilds. */
export function unseenCounts(k: Knowledge, level: number): { byRank: number[]; wilds: number } {
  const byRank = new Array(17).fill(0);
  let wilds = 0;
  for (const c of k.unseen) {
    if (isWild(c, level)) wilds++;
    else byRank[c.rank]++;
  }
  return { byRank, wilds };
}

/**
 * Could the unseen cards (all of them, pooled) form a non-bomb combo that beats `c`?
 * If not, `c` is a "boss": only a bomb can take it.
 */
export function isBoss(c: Combo, k: Knowledge, level: number): boolean {
  if (c.type === 'jokerBomb') return true;
  const { byRank, wilds } = unseenCounts(k, level);
  const pw = (r: number) => (r === 16 ? 17 : r === 15 ? 16 : r === level ? 15 : r);
  const groupBeats = (n: number, minKey: number, allowJoker: boolean) => {
    for (let r = 2; r <= 16; r++) {
      if (pw(r) <= minKey) continue;
      const isJ = r >= 15;
      if (isJ && !allowJoker) continue;
      const have = byRank[r] + (isJ ? 0 : wilds);
      if (have >= n && (byRank[r] > 0 || r === level)) return true;
    }
    return false;
  };
  const seq = (len: number, each: number, max: number) => {
    for (let s = c.key + 1; s <= max; s++) {
      let miss = 0;
      for (let i = 0; i < len; i++) {
        const r = s + i === 1 ? 14 : s + i;
        miss += Math.max(0, each - byRank[r]);
      }
      if (miss <= wilds) return true;
    }
    return false;
  };
  switch (c.type) {
    case 'single': return !groupBeats(1, c.key, true);
    case 'pair': return !groupBeats(2, c.key, true);
    case 'triple': return !groupBeats(3, c.key, false);
    case 'fullHouse': return !groupBeats(3, c.key, false);
    case 'straight': return !seq(5, 1, 10);
    case 'consecutivePairs': return !seq(3, 2, 12);
    case 'steelPlate': return !seq(2, 3, 13);
    default: return !bombThreat(c, k, level);
  }
}

/** Could some bomb in the unseen cards beat this (bomb) combo? */
export function bombThreat(c: Combo, k: Knowledge, level: number): boolean {
  const { byRank, wilds } = unseenCounts(k, level);
  if (byRank[15] === 2 && byRank[16] === 2) return true;
  for (let r = 2; r <= 14; r++) {
    const n = byRank[r] + wilds;
    if (n >= 4) {
      const test: Combo = { type: 'bomb', key: r === level ? 15 : r, size: n, cards: [], wilds: [] };
      if (beats(test, c)) return true;
    }
  }
  return false;
}

/** Does any unseen card set allow opponents a bomb at all? (rough) */
export const anyBombPossible = (k: Knowledge, level: number) => {
  const { byRank, wilds } = unseenCounts(k, level);
  return byRank.some((n, r) => r >= 2 && r <= 14 && n + wilds >= 4) || (byRank[15] === 2 && byRank[16] === 2);
};
