// Runs hands and matches with bots, through the same engine rules the UI uses.

import { Rng } from '../engine/cards';
import { MatchState, newMatch, settleHand, HandResult } from '../engine/match';
import { RoundState, applyAction, giveReturn, giveTribute, startRound } from '../engine/round';
import { Rules } from '../engine/rules';
import { makeView } from '../engine/view';
import { Bot } from './simpleBot';

/** Advance tribute/return/play by one bot decision. */
export function botStep(r: RoundState, match: MatchState, rules: Rules, bots: Bot[], rng: Rng): RoundState {
  if (r.phase === 'tribute') {
    const seat = r.tribute!.tributors.find((s) => !r.tribute!.chosen[s])!;
    return giveTribute(r, seat, bots[seat].tribute(makeView(r, match, rules, seat), rng));
  }
  if (r.phase === 'return') {
    const seat = r.tribute!.pendingReturns[0].from;
    return giveReturn(r, seat, bots[seat].giveBack(makeView(r, match, rules, seat), rng));
  }
  const seat = r.turn;
  return applyAction(r, seat, bots[seat].play(makeView(r, match, rules, seat), rng));
}

export function playRound(match: MatchState, rules: Rules, bots: Bot[], rng: Rng, onStep?: (r: RoundState) => void) {
  let r = startRound(match, rules, rng);
  onStep?.(r);
  let guard = 0;
  while (r.phase !== 'over') {
    r = botStep(r, match, rules, bots, rng);
    onStep?.(r);
    if (++guard > 5000) throw new Error('Hand did not finish');
  }
  return r;
}

export function playMatch(rules: Rules, bots: Bot[], rng: Rng, maxHands = 400) {
  let match = newMatch();
  const results: HandResult[] = [];
  while (match.winner === null && match.handNumber < maxHands) {
    const r = playRound(match, rules, bots, rng);
    const s = settleHand(match, r.finished, rules);
    match = s.match;
    results.push(s.result);
  }
  return { match, results };
}
