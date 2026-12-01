// PlayerView: exactly what one player is allowed to know. Bots only ever get this.

import { Card } from './cards';
import { Combo } from './combos';
import { MatchState } from './match';
import { GameEvent, Phase, RoundState } from './round';
import { Rules } from './rules';
import { Transfer, TributeKind } from './tribute';

export interface PlayerView {
  seat: number;
  level: number;
  levelTeam: 0 | 1 | null;
  levels: [number, number];
  phase: Phase;
  hand: Card[];
  /** Card counts; null means "10+" under the realistic-count rule. */
  counts: (number | null)[];
  turn: number;
  lastPlay: { seat: number; combo: Combo } | null;
  finished: number[];
  /** Every public play and pass, in order. */
  log: GameEvent[];
  tributeKind: TributeKind | null;
  /** Only the tribute/return cards this player gave or received. */
  myTransfers: Transfer[];
  /** Who tributed to whom (public), without the cards. */
  tributeMoves: { from: number; to: number; kind: 'tribute' | 'return' }[];
  rules: Rules;
}

const copyCombo = (c: Combo): Combo => ({ ...c, cards: [...c.cards], wilds: c.wilds.map((w) => ({ ...w })) });

export function makeView(r: RoundState, match: MatchState, rules: Rules, seat: number): PlayerView {
  const transfers = r.tribute?.transfers ?? [];
  return {
    seat,
    level: r.level,
    levelTeam: r.levelTeam,
    levels: [...match.levels],
    phase: r.phase,
    hand: [...r.hands[seat]],
    counts: r.hands.map((h) => (rules.realisticCounts && h.length > 10 ? null : h.length)),
    turn: r.turn,
    lastPlay: r.lastPlay ? { seat: r.lastPlay.seat, combo: copyCombo(r.lastPlay.combo) } : null,
    finished: [...r.finished],
    log: r.log.map((e) => (e.kind === 'play' ? { ...e, combo: copyCombo(e.combo) } : { ...e })),
    tributeKind: r.tribute?.kind ?? null,
    myTransfers: transfers.filter((t) => t.from === seat || t.to === seat).map((t) => ({ ...t })),
    tributeMoves: transfers.map((t) => ({ from: t.from, to: t.to, kind: t.kind })),
    rules: { ...rules },
  };
}
