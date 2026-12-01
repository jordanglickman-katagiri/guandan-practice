// What one networked player receives: the game with other players' hidden cards
// replaced by blanks (redact), turned so that player sits at the bottom (rotate).

import { Card } from '../engine/cards';
import { HandResult, MatchState } from '../engine/match';
import { GameEvent, RoundState } from '../engine/round';
import { TributeState } from '../engine/tribute';
import type { GameState } from '../ui/useGame';

/** A face-down placeholder (no rank or suit information). */
const blank = (i: number): Card => ({ id: -1000 - i, suit: 'J', rank: 0 });
const blanks = (n: number, start: number) => Array.from({ length: n }, (_, i) => blank(start + i));

/** Remove every card `viewer` may not see. */
export function redact(g: GameState, viewer: number): GameState {
  const r = g.round;
  const over = r.phase === 'over';
  const hands = r.hands.map((h, s) => (s === viewer ? h : blanks(h.length, s * 40)));
  const dealt = over ? r.dealt : r.dealt.map((h, s) => (s === viewer ? h : blanks(h.length, 200 + s * 40)));
  let tribute: TributeState | null = r.tribute;
  if (tribute) {
    const sees = (a: number, b: number) => over || a === viewer || b === viewer;
    const chosen: Record<number, Card> = {};
    for (const [k, c] of Object.entries(tribute.chosen)) chosen[Number(k)] = Number(k) === viewer || over ? c : blank(400 + Number(k));
    tribute = {
      ...tribute,
      chosen,
      transfers: tribute.transfers.map((t, i) => (sees(t.from, t.to) ? t : { ...t, card: blank(450 + i) })),
    };
  }
  return { ...g, round: { ...r, hands, dealt, tribute } };
}

/** Turn the table so `seat` becomes 0 (bottom). Partners stay opposite; teams swap labels if seat is odd. */
export function rotate(g: GameState, seat: number): GameState {
  if (seat === 0) return g;
  const m = (a: number) => (a - seat + 4) % 4;
  const tm = <T extends number | null>(t: T): T => (t === null ? t : seat % 2 ? (1 - (t as number)) : t) as T;
  const arr = <T,>(a: T[]): T[] => {
    const out = new Array<T>(4);
    a.forEach((x, i) => (out[m(i)] = x));
    return out;
  };
  const pair = <T,>(p: [T, T]): [T, T] => (seat % 2 ? [p[1], p[0]] : [p[0], p[1]]);

  const ev = (e: GameEvent): GameEvent => {
    switch (e.kind) {
      case 'play':
        return { ...e, seat: m(e.seat) };
      case 'pass':
        return { ...e, seat: m(e.seat) };
      case 'out':
        return { ...e, seat: m(e.seat) };
      case 'trickEnd':
        return { ...e, winner: m(e.winner), leader: m(e.leader) };
    }
  };
  const res = (h: HandResult): HandResult => ({
    ...h,
    levelTeam: tm(h.levelTeam),
    finish: h.finish.map(m),
    winnerTeam: tm(h.winnerTeam),
    levelsBefore: pair(h.levelsBefore),
    levelsAfter: pair(h.levelsAfter),
    matchWon: tm(h.matchWon),
    strikes: h.strikes.map((x) => ({ ...x, team: tm(x.team) })),
  });
  const match = (x: MatchState): MatchState => ({
    ...x,
    levels: pair(x.levels),
    levelTeam: tm(x.levelTeam),
    aStrikes: pair(x.aStrikes),
    lastFinish: x.lastFinish ? x.lastFinish.map(m) : null,
    winner: tm(x.winner),
    history: x.history.map(res),
  });
  const r = g.round;
  const t = r.tribute;
  const round: RoundState = {
    ...r,
    levelTeam: tm(r.levelTeam),
    hands: arr(r.hands),
    dealt: arr(r.dealt),
    flip: r.flip ? { ...r.flip, seat: m(r.flip.seat) } : null,
    tribute: t
      ? {
          ...t,
          tributors: t.tributors.map(m),
          lastFinish: t.lastFinish.map(m),
          chosen: Object.fromEntries(Object.entries(t.chosen).map(([k, c]) => [m(Number(k)), c])),
          transfers: t.transfers.map((x) => ({ ...x, from: m(x.from), to: m(x.to) })),
          pendingReturns: t.pendingReturns.map((x) => ({ from: m(x.from), to: m(x.to) })),
          leader: t.leader === null ? null : m(t.leader),
        }
      : null,
    turn: m(r.turn),
    lastPlay: r.lastPlay ? { ...r.lastPlay, seat: m(r.lastPlay.seat) } : null,
    finished: r.finished.map(m),
    log: r.log.map(ev),
  };
  return {
    ...g,
    match: match(g.match),
    round,
    result: g.result ? { result: res(g.result.result), next: match(g.result.next) } : null,
  };
}

/** The state to send to the player at `seat`. */
export const viewFor = (g: GameState, seat: number): GameState => rotate(redact(g, seat), seat);

/** Names by seat, turned so `seat` is first (bottom). */
export const rotateNames = (names: string[], seat: number): string[] => [0, 1, 2, 3].map((i) => names[(i + seat) % 4]);
