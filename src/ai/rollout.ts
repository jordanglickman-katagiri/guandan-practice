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

/** The fast playout policy. */
export function fastPolicy(s: RState, seat: number): Combo | null {
  LV = s.level;
  const plan = s.plans[seat];
  if (!s.top) {
    if (plan.length === 1) return plan[0];
    const non = plan.filter((g) => !isBomb(g));
    if (!non.length) return [...plan].sort((a, b) => bombStrength(a) - bombStrength(b))[0];
    // If only one non-bomb group remains, cash bombs first is pointless: just lead it.
    return non.reduce((a, b) => (maxPower(b) < maxPower(a) || (maxPower(b) === maxPower(a) && b.size > a.size) ? b : a));
  }
  const top = s.top;
  const partner = partnerOf(seat);
  const finishing = plan.length === 1 && beats(plan[0], top.combo);
  if (finishing) return plan[0];
  if (top.seat === partner) return null;
  const topCount = s.hands[top.seat].length;
  const beaters = plan.filter((g) => !isBomb(g) && beats(g, top.combo)).sort((a, b) => a.key - b.key);
  if (beaters.length) {
    const g = beaters[0];
    if (maxPower(g) < 15 || topCount <= 6 || plan.length <= 3) return g;
  }
  if (topCount <= 6 || plan.length <= 2) {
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
