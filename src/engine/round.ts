// One hand: dealing, first-lead flip, tribute phase and trick-by-trick play.

import { Card, DECK, Rng, shuffle } from './cards';
import { Combo, ComboType, beats, validate } from './combos';
import { MatchState, handLevel } from './match';
import { Rules, nextSeat, partnerOf, teamOf } from './rules';
import { TributeState, chooseReturn, chooseTribute, planTribute } from './tribute';

export type GameEvent =
  | { kind: 'play'; seat: number; combo: Combo }
  | { kind: 'pass'; seat: number }
  | { kind: 'out'; seat: number; place: number }
  /** Trick over. `inherited` = 接风: the winner was out, so their partner leads. */
  | { kind: 'trickEnd'; winner: number; leader: number; inherited: boolean };

export type Phase = 'tribute' | 'return' | 'play' | 'over';

export interface RoundState {
  level: number;
  levelTeam: 0 | 1 | null;
  phase: Phase;
  hands: Card[][];
  /** Hands as dealt (before tribute), for the post-hand review. */
  dealt: Card[][];
  flip: { card: Card; seat: number } | null;
  tribute: TributeState | null;
  turn: number;
  /** Current top of the trick. */
  lastPlay: { seat: number; combo: Combo } | null;
  passesInRow: number;
  finished: number[];
  log: GameEvent[];
}

export type Action =
  | { type: 'play'; cardIds: number[]; comboType: ComboType; key: number }
  | { type: 'pass' };

export const playAction = (c: Combo): Action => ({ type: 'play', cardIds: c.cards.map((x) => x.id), comboType: c.type, key: c.key });

/** Deal a new hand for the match's current state. */
export function startRound(match: MatchState, rules: Rules, rng: Rng): RoundState {
  const deck = shuffle(DECK, rng);
  const hands: Card[][] = [[], [], [], []];
  deck.forEach((c, i) => hands[i % 4].push(c));
  const r: RoundState = {
    level: handLevel(match),
    levelTeam: match.levelTeam,
    phase: 'play',
    hands,
    dealt: hands.map((h) => [...h]),
    flip: null,
    tribute: null,
    turn: 0,
    lastPlay: null,
    passesInRow: 0,
    finished: [],
    log: [],
  };
  if (!match.lastFinish) {
    // First hand: flip a random card; whoever was dealt it leads.
    const i = Math.floor(rng() * deck.length);
    r.flip = { card: deck[i], seat: i % 4 };
    r.turn = r.flip.seat;
    return r;
  }
  const t = planTribute(match.lastFinish, hands, rules);
  r.tribute = t;
  if (t.kind === 'single' || t.kind === 'double') r.phase = 'tribute';
  else r.turn = t.leader!;
  return r;
}

const cloneRound = (r: RoundState): RoundState => ({
  ...r,
  hands: [...r.hands],
  finished: [...r.finished],
  log: [...r.log],
  tribute: r.tribute
    ? { ...r.tribute, chosen: { ...r.tribute.chosen }, transfers: [...r.tribute.transfers], pendingReturns: [...r.tribute.pendingReturns] }
    : null,
});

export function giveTribute(r0: RoundState, seat: number, cardId: number): RoundState {
  if (r0.phase !== 'tribute') throw new Error('Not the tribute phase');
  const r = cloneRound(r0);
  chooseTribute(r.tribute!, r.hands, seat, cardId, r.level);
  if (r.tribute!.pendingReturns.length) r.phase = 'return';
  return r;
}

export function giveReturn(r0: RoundState, seat: number, cardId: number): RoundState {
  if (r0.phase !== 'return') throw new Error('Not the return phase');
  const r = cloneRound(r0);
  chooseReturn(r.tribute!, r.hands, seat, cardId, r.level);
  if (r.tribute!.pendingReturns.length === 0) {
    r.phase = 'play';
    r.turn = r.tribute!.leader!;
  }
  return r;
}

export const isOut = (r: RoundState, seat: number) => r.finished.includes(seat);

function nextActive(r: RoundState, seat: number): number {
  let s = nextSeat(seat);
  while (isOut(r, s)) s = nextSeat(s);
  return s;
}

function checkOver(r: RoundState): boolean {
  const teamDone = (t: 0 | 1) => [0, 1, 2, 3].filter((s) => teamOf(s) === t).every((s) => isOut(r, s));
  if (r.finished.length >= 3 || teamDone(0) || teamDone(1)) {
    // Remaining players fill the last places in turn order.
    let s = r.turn;
    for (let i = 0; i < 4 && r.finished.length < 4; i++) {
      if (!isOut(r, s)) r.finished.push(s);
      s = nextSeat(s);
    }
    r.phase = 'over';
    return true;
  }
  return false;
}

/** Validate and apply one action by the seat whose turn it is. Throws on anything illegal. */
export function applyAction(r0: RoundState, seat: number, action: Action): RoundState {
  if (r0.phase !== 'play') throw new Error('Not the play phase');
  if (seat !== r0.turn) throw new Error(`Not seat ${seat}'s turn`);
  const r = cloneRound(r0);

  if (action.type === 'pass') {
    if (!r.lastPlay) throw new Error('You cannot pass when leading');
    r.log.push({ kind: 'pass', seat });
    r.passesInRow += 1;
    const top = r.lastPlay.seat;
    const othersActive = [0, 1, 2, 3].filter((s) => s !== top && !isOut(r, s)).length;
    if (r.passesInRow >= othersActive) {
      const inherited = isOut(r, top);
      const leader = inherited ? partnerOf(top) : top;
      r.log.push({ kind: 'trickEnd', winner: top, leader, inherited });
      r.lastPlay = null;
      r.passesInRow = 0;
      r.turn = leader;
    } else {
      r.turn = nextActive(r, seat);
    }
    return r;
  }

  const hand = r.hands[seat];
  const ids = new Set(action.cardIds);
  if (ids.size !== action.cardIds.length) throw new Error('Duplicate cards');
  const cards = hand.filter((c) => ids.has(c.id));
  if (cards.length !== ids.size) throw new Error('You do not hold those cards');
  // Keep the cards in the order given.
  const ordered = action.cardIds.map((id) => cards.find((c) => c.id === id)!);
  const combo = validate(ordered, r.level, action.comboType, action.key);
  if (!combo) throw new Error('Illegal combination');
  if (r.lastPlay && !beats(combo, r.lastPlay.combo)) throw new Error("Doesn't beat the last play");

  r.hands[seat] = hand.filter((c) => !ids.has(c.id));
  r.log.push({ kind: 'play', seat, combo });
  r.lastPlay = { seat, combo };
  r.passesInRow = 0;
  if (r.hands[seat].length === 0) {
    r.finished.push(seat);
    r.log.push({ kind: 'out', seat, place: r.finished.length });
    if (checkOver(r)) return r;
  }
  r.turn = nextActive(r, seat);
  return r;
}
