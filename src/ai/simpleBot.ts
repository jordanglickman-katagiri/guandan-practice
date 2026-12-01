// A simple rule-of-thumb bot (Milestone 1). The expert AI replaces it in Milestone 4.
// It only ever sees a PlayerView.

import { Card, Rng, cardPower, isJoker, isWild } from '../engine/cards';
import { Combo, isBomb, bombStrength } from '../engine/combos';
import { legalPlays } from '../engine/generate';
import { Action, playAction } from '../engine/round';
import { partnerOf, teamOf } from '../engine/rules';
import { returnOptions, tributeOptions } from '../engine/tribute';
import { PlayerView } from '../engine/view';

export interface Bot {
  play(view: PlayerView, rng: Rng): Action;
  tribute(view: PlayerView, rng: Rng): number;
  giveBack(view: PlayerView, rng: Rng): number;
}

/** How "expensive" a play is to give up: lower is better to play. */
function cost(c: Combo, hand: Card[], level: number, leading: boolean): number {
  const counts = new Map<number, number>();
  for (const x of hand) if (!isWild(x, level)) counts.set(x.rank, (counts.get(x.rank) ?? 0) + 1);
  let s = c.cards.reduce((a, x) => a + cardPower(x, level), 0) / c.cards.length;
  s += c.wilds.length * 8;
  s += c.cards.filter(isJoker).length * 3;
  if (!isBomb(c)) {
    // Breaking a bomb is expensive.
    const used = new Map<number, number>();
    for (const x of c.cards) if (!isWild(x, level)) used.set(x.rank, (used.get(x.rank) ?? 0) + 1);
    for (const [r] of used) if ((counts.get(r) ?? 0) >= 4) s += 12;
  } else {
    s += 30 + bombStrength(c) / 5;
  }
  if (leading) s -= c.size * 1.5;
  return s;
}

const cheapest = (plays: Combo[], hand: Card[], level: number, leading: boolean) =>
  plays.reduce<Combo | null>((best, c) => (!best || cost(c, hand, level, leading) < cost(best, hand, level, leading) ? c : best), null);

export const simpleBot: Bot = {
  play(view) {
    const { hand, level, seat } = view;
    const plays = legalPlays(hand, level, view.lastPlay?.combo ?? null);
    const finishing = plays.find((c) => c.size === hand.length);
    if (finishing) return playAction(finishing);

    if (!view.lastPlay) {
      const nonBomb = plays.filter((c) => !isBomb(c));
      return playAction(cheapest(nonBomb.length ? nonBomb : plays, hand, level, true)!);
    }

    const top = view.lastPlay;
    if (top.seat === partnerOf(seat)) return { type: 'pass' };
    const nonBomb = plays.filter((c) => !isBomb(c));
    if (nonBomb.length) {
      const c = cheapest(nonBomb, hand, level, false)!;
      // Don't spend a very strong card on a cheap trick early.
      if (cost(c, hand, level, false) < 20 || hand.length < 12) return playAction(c);
      return { type: 'pass' };
    }
    const bombs = plays.filter(isBomb);
    const oppCount = view.counts[top.seat];
    const danger = oppCount !== null && oppCount <= 6 && teamOf(top.seat) !== teamOf(seat);
    if (bombs.length && danger) {
      bombs.sort((a, b) => bombStrength(a) - bombStrength(b) || a.key - b.key);
      return playAction(bombs[0]);
    }
    return { type: 'pass' };
  },
  tribute(view, rng) {
    const opts = tributeOptions(view.hand, view.level);
    return opts[Math.floor(rng() * opts.length)].id;
  },
  giveBack(view) {
    const opts = returnOptions(view.hand, view.level);
    opts.sort((a, b) => cardPower(a, view.level) - cardPower(b, view.level));
    return opts[0].id;
  },
};
