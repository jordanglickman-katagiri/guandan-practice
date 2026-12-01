// Fast playouts for Monte Carlo search. Each player follows their hand plan:
// lead the weakest group, beat with a matching group, bomb when an opponent is close.

import { Card, cardPower } from '../engine/cards';
import { Combo, beats, bombStrength, isBomb } from '../engine/combos';
import { gainFor } from '../engine/match';
import { partnerOf, teamOf } from '../engine/rules';

export interface RState {
  level: number;
  hands: Card[][];
  plans: Combo[][];
  turn: number;
  top: { seat: number; combo: Combo } | null;
  passes: number;
  finished: number[];
}

let LV = 2;
const maxPower = (c: Combo) => Math.max(...c.cards.map((x) => cardPower(x, LV)));

function active(s: RState, seat: number) {
  return !s.finished.includes(seat);
}
function nextActive(s: RState, seat: number) {
  let n = (seat + 1) % 4;
  while (!active(s, n)) n = (n + 1) % 4;
  return n;
}

function over(s: RState): boolean {
  const teamDone = (t: number) => [0, 1, 2, 3].filter((x) => teamOf(x) === t).every((x) => !active(s, x));
  if (s.finished.length >= 3 || teamDone(0) || teamDone(1)) {
    let x = s.turn;
    for (let i = 0; i < 4 && s.finished.length < 4; i++) {
      if (active(s, x)) s.finished.push(x);
      x = (x + 1) % 4;
    }
    return true;
  }
  return false;
}

/** Apply a play or pass (mutates). Returns true when the hand is over. */
export function step(s: RState, seat: number, combo: Combo | null): boolean {
  if (!combo) {
    s.passes++;
    const top = s.top!;
    const others = [0, 1, 2, 3].filter((x) => x !== top.seat && active(s, x)).length;
    if (s.passes >= others) {
      s.turn = active(s, top.seat) ? top.seat : partnerOf(top.seat);
      s.top = null;
      s.passes = 0;
    } else s.turn = nextActive(s, seat);
    return false;
  }
  const ids = new Set(combo.cards.map((c) => c.id));
  s.hands[seat] = s.hands[seat].filter((c) => !ids.has(c.id));
  s.plans[seat] = s.plans[seat].filter((g) => !g.cards.some((c) => ids.has(c.id)));
  // If the play didn't match plan groups exactly, the leftover cards become singles/regroup lazily.
  const planned = s.plans[seat].reduce((a, g) => a + g.size, 0);
  if (planned !== s.hands[seat].length) {
    const inPlan = new Set(s.plans[seat].flatMap((g) => g.cards.map((c) => c.id)));
    for (const c of s.hands[seat]) if (!inPlan.has(c.id)) s.plans[seat].push({ type: 'single', key: cardPower(c, s.level), size: 1, cards: [c], wilds: [] });
  }
  s.top = { seat, combo };
  s.passes = 0;
  if (s.hands[seat].length === 0) {
    s.finished.push(seat);
    s.turn = seat;
    if (over(s)) return true;
  }
  s.turn = nextActive(s, seat);
  return false;
}

/** Weakest / strongest group by top card (ties: prefer shedding more cards). */
const weakest = (gs: Combo[]) => gs.reduce((a, b) => (maxPower(b) < maxPower(a) || (maxPower(b) === maxPower(a) && b.size > a.size) ? b : a));
const strongest = (gs: Combo[]) => gs.reduce((a, b) => (maxPower(b) > maxPower(a) ? b : a));

/** Break a pair/triple (never a bomb) to beat a single or pair: used to stop a player who is nearly out. */
function breakToBeat(s: RState, seat: number, top: Combo): Combo | null {
  if (top.type !== 'single' && top.type !== 'pair') return null;
  const need = top.size;
  const bombCards = new Set(s.plans[seat].filter(isBomb).flatMap((g) => g.cards.map((c) => c.id)));
  const byRank = new Map<number, Card[]>();
  for (const c of s.hands[seat]) {
    if (bombCards.has(c.id)) continue;
    const k = cardPower(c, LV);
    byRank.set(k, [...(byRank.get(k) ?? []), c]);
  }
  const ranks = [...byRank.keys()].filter((k) => k > top.key && byRank.get(k)!.length >= need).sort((a, b) => a - b);
  for (const k of ranks) {
    const cards = byRank.get(k)!.slice(0, need);
    // A pair must be two cards of one rank (and jokers only pair with the same joker).
    if (need === 2 && cards[0].rank !== cards[1].rank) continue;
    return { type: top.type, key: k, size: need, cards, wilds: [], rank: cards[0].rank };
  }
  return null;
}

/**
 * The fast playout policy. Each player follows their hand plan, but plays like a real
 * player around the endgame: feeds a partner who is nearly out, avoids leading what a
 * nearly-out opponent can follow, breaks a pair or bombs to stop them.
 */
export function fastPolicy(s: RState, seat: number): Combo | null {
  LV = s.level;
  const plan = s.plans[seat];
  const partner = partnerOf(seat);
  const nxt = nextActive(s, seat);
  const nextOpp = teamOf(nxt) !== teamOf(seat);
  const nextCount = s.hands[nxt].length;
  const partnerCount = active(s, partner) ? s.hands[partner].length : 99;
  if (!s.top) {
    if (plan.length === 1) return plan[0];
    const non = plan.filter((g) => !isBomb(g));
    if (!non.length) return [...plan].sort((a, b) => bombStrength(a) - bombStrength(b))[0];
    // Feed a partner who is about to go out.
    if (partnerCount <= 2) {
      const feed = non.filter((g) => g.size <= partnerCount);
      if (feed.length) return weakest(feed);
    }
    // Don't lead what a nearly-out next opponent can follow.
    if (nextOpp && nextCount <= 3) {
      const safe = non.filter((g) => g.size > nextCount);
      return safe.length ? weakest(safe) : strongest(non);
    }
    return weakest(non);
  }
  const top = s.top;
  const finishing = plan.length === 1 && beats(plan[0], top.combo);
  if (finishing) return plan[0];
  const plainBeaters = plan.filter((g) => !isBomb(g) && beats(g, top.combo)).sort((a, b) => a.key - b.key);
  if (top.seat === partner) {
    // Take over only when partner's play won't hold and the next opponent is about to finish.
    if (nextOpp && nextCount <= 2 && plainBeaters.length) return plainBeaters[0];
    return null;
  }
  const topCount = s.hands[top.seat].length;
  const urgent = topCount <= 6 || (nextOpp && nextCount <= 3);
  if (plainBeaters.length) {
    const g = plainBeaters[0];
    if (maxPower(g) < 15 || urgent || plan.length <= 3) return g;
  }
  if (urgent) {
    const broken = breakToBeat(s, seat, top.combo);
    if (broken) return broken;
  }
  if (urgent || plan.length <= 2) {
    const bombs = plan.filter((g) => isBomb(g) && beats(g, top.combo)).sort((a, b) => bombStrength(a) - bombStrength(b) || a.key - b.key);
    if (bombs.length) return bombs[0];
  }
  return null;
}

export interface MatchCtx {
  myTeam: 0 | 1;
  level: number;
  levels: [number, number];
}

/** Value of a finishing order for my team (match-aware). */
export function finishValue(finish: number[], ctx: MatchCtx): number {
  const W = teamOf(finish[0]);
  const g = gainFor(finish);
  let v = g + (g === 3 ? 0.5 : 0); // making them pay double tribute is extra good
  // Near A, a win or a missed chance is worth much more.
  if (ctx.level === 14 && ctx.levels[W] === 14) v = g >= 2 ? 12 : -1.5;
  else if (ctx.levels[W] + g >= 14) v += 1;
  return W === ctx.myTeam ? v : -v;
}

export function playout(s: RState, ctx: MatchCtx, limit = 400): number {
  for (let i = 0; i < limit; i++) {
    const seat = s.turn;
    if (step(s, seat, fastPolicy(s, seat))) return finishValue(s.finished, ctx);
  }
  // Didn't finish (shouldn't happen): judge by cards left.
  const order = [...s.finished, ...[0, 1, 2, 3].filter((x) => active(s, x)).sort((a, b) => s.hands[a].length - s.hands[b].length)];
  return finishValue(order, ctx);
}
