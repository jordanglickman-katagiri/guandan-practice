// 进贡 tribute, 还贡 return tribute, 抗贡 anti-tribute.

import { Card, BIG_JOKER, cardPower, isWild } from './cards';
import { Rules, clockwiseSeat, partnerOf, teamOf } from './rules';

export type TributeKind = 'none' | 'anti' | 'single' | 'double';

export interface Transfer {
  from: number;
  to: number;
  card: Card;
  kind: 'tribute' | 'return';
}

export interface TributeState {
  kind: TributeKind;
  /** Why there is no tribute / anti-tribute. */
  reason?: string;
  /** Seats that owe tribute (order: for double, the two losers). */
  tributors: number[];
  /** Previous finishing order. */
  lastFinish: number[];
  /** Tribute cards chosen so far, by tributor seat. */
  chosen: Record<number, Card>;
  transfers: Transfer[];
  /** Receiver → tributor returns still owed. */
  pendingReturns: { from: number; to: number }[];
  /** Did a double tribute tie (assigned clockwise)? */
  tie?: boolean;
  /** Who leads the hand once tribute is done. */
  leader: number | null;
}

/** Cards a player may give as tribute: their highest card(s), never the wild ♥ level card. */
export function tributeOptions(hand: readonly Card[], level: number): Card[] {
  const eligible = hand.filter((c) => !isWild(c, level));
  if (eligible.length === 0) return [];
  const top = Math.max(...eligible.map((c) => cardPower(c, level)));
  return eligible.filter((c) => cardPower(c, level) === top);
}

/** Cards a receiver may give back: natural rank 10 or lower (no jokers). Falls back to the lowest cards. */
export function returnOptions(hand: readonly Card[], level: number): Card[] {
  const ok = hand.filter((c) => c.rank <= 10);
  if (ok.length) return ok;
  const low = Math.min(...hand.map((c) => cardPower(c, level)));
  return hand.filter((c) => cardPower(c, level) === low);
}

const bigJokers = (hand: readonly Card[]) => hand.filter((c) => c.rank === BIG_JOKER).length;

/** Decide what tribute happens at the start of a hand (after dealing). */
export function planTribute(lastFinish: number[], hands: Card[][], rules: Rules): TributeState {
  const [first, second] = lastFinish;
  const last = lastFinish[3];
  const base: TributeState = {
    kind: 'none',
    tributors: [],
    lastFinish,
    chosen: {},
    transfers: [],
    pendingReturns: [],
    leader: null,
  };

  if (teamOf(first) === teamOf(second)) {
    const losers = [lastFinish[2], lastFinish[3]];
    const bj = bigJokers(hands[losers[0]]) + bigJokers(hands[losers[1]]);
    if (bj === 2) {
      const split = bigJokers(hands[losers[0]]) === 1;
      return {
        ...base,
        kind: 'anti',
        reason: split ? 'The two losing players hold one Big Joker each' : 'One losing player holds both Big Jokers',
        leader: first,
      };
    }
    return { ...base, kind: 'double', tributors: losers };
  }

  if (partnerOf(last) === first && !rules.tributeFromPartner) {
    return { ...base, kind: 'none', reason: 'House rule: no tribute when last place is 1st place’s partner', leader: first };
  }
  // Anti-tribute: the losing team (last place + their partner) controls both Big Jokers.
  // In a 1st + 4th finish last place's partner is the winner, so only last place's hand counts.
  const mate = partnerOf(last);
  const mateCounts = mate !== first;
  const own = bigJokers(hands[last]);
  const team = own + (mateCounts ? bigJokers(hands[mate]) : 0);
  if (team === 2) {
    const reason = own === 2 ? 'Last place holds both Big Jokers' : 'The losing team holds one Big Joker each';
    return { ...base, kind: 'anti', reason, leader: first };
  }
  return { ...base, kind: 'single', tributors: [last] };
}

/**
 * Record a tributor's chosen card. When all tribute cards are chosen, the cards
 * are assigned to receivers and the returns become due.
 * Mutates `t` and `hands`.
 */
export function chooseTribute(t: TributeState, hands: Card[][], seat: number, cardId: number, level: number): void {
  if (!t.tributors.includes(seat)) throw new Error(`Seat ${seat} does not owe tribute`);
  if (t.chosen[seat]) throw new Error(`Seat ${seat} already chose tribute`);
  const card = tributeOptions(hands[seat], level).find((c) => c.id === cardId);
  if (!card) throw new Error('That card is not a legal tribute');
  t.chosen[seat] = card;
  if (t.tributors.some((s) => !t.chosen[s])) return;

  const [first, second] = t.lastFinish;
  let pairs: { from: number; to: number }[];
  if (t.kind === 'single') {
    pairs = [{ from: t.tributors[0], to: first }];
    t.leader = t.tributors[0];
  } else {
    const [a, b] = t.tributors;
    const pa = cardPower(t.chosen[a], level);
    const pb = cardPower(t.chosen[b], level);
    if (pa === pb) {
      t.tie = true;
      pairs = [
        { from: a, to: clockwiseSeat(a) },
        { from: b, to: clockwiseSeat(b) },
      ];
    } else {
      const hi = pa > pb ? a : b;
      const lo = pa > pb ? b : a;
      pairs = [
        { from: hi, to: first },
        { from: lo, to: second },
      ];
    }
    t.leader = pairs.find((p) => p.to === first)!.from;
  }
  for (const { from, to } of pairs) {
    const card = t.chosen[from];
    hands[from] = hands[from].filter((c) => c.id !== card.id);
    hands[to] = [...hands[to], card];
    t.transfers.push({ from, to, card, kind: 'tribute' });
    t.pendingReturns.push({ from: to, to: from });
  }
}

/** A receiver gives a card back. Mutates `t` and `hands`. */
export function chooseReturn(t: TributeState, hands: Card[][], seat: number, cardId: number, level: number): void {
  const idx = t.pendingReturns.findIndex((r) => r.from === seat);
  if (idx < 0) throw new Error(`Seat ${seat} owes no return`);
  const card = returnOptions(hands[seat], level).find((c) => c.id === cardId);
  if (!card) throw new Error('That card is not a legal return (must be 10 or lower)');
  const { to } = t.pendingReturns[idx];
  t.pendingReturns.splice(idx, 1);
  hands[seat] = hands[seat].filter((c) => c.id !== card.id);
  hands[to] = [...hands[to], card];
  t.transfers.push({ from: seat, to, card, kind: 'return' });
}
