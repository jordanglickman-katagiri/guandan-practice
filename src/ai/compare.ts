// Compare the move the player was considering with the expert's move: what is different,
// which side each difference favours, and the strategic principle behind it.

import { Card, cardPower, isWild } from '../engine/cards';
import { Combo, isBomb } from '../engine/combos';
import { partnerOf, teamOf } from '../engine/rules';
import { PlayerView } from '../engine/view';
import { describeCombo } from './describe';
import type { Decision } from './expert';
import { isBoss, know, shownCantBeat } from './knowledge';
import { planHand } from './plan';

export interface Factor {
  topic: string;
  you: string;
  expert: string;
  /** Which move this factor favours. */
  favours: 'you' | 'expert' | 'even';
  /** The strategy behind it. */
  principle: string;
}

export interface Comparison {
  you: string;
  expert: string;
  same: boolean;
  verdict: string;
  /** Expert clearly better / about the same / yours better. */
  outcome: 'expert' | 'even' | 'you' | 'same';
  expertReason: string;
  yourReason: string;
  factors: Factor[];
  lookahead: string | null;
}

const key = (c: Combo | null) => (c ? c.cards.map((x) => x.id).sort((a, b) => a - b).join(',') : 'pass');
const NAMES_REL = (me: number, s: number) =>
  s === partnerOf(me) ? 'your partner' : s === (me + 1) % 4 ? 'the next opponent' : 'the previous opponent';

function strongCards(c: Combo | null, level: number): string[] {
  if (!c || isBomb(c)) return [];
  return c.cards
    .filter((x) => cardPower(x, level) >= 15 || isWild(x, level))
    .map((x) => (x.rank === 16 ? 'Big Joker' : x.rank === 15 ? 'Small Joker' : isWild(x, level) ? 'a wild ★' : 'a level card'));
}

export function compareMoves(d: Decision, mine: Combo | null, v: PlayerView): Comparison {
  const level = v.level;
  const k = know(v);
  const hand = v.hand;
  const plan = planHand(hand, level);
  const expert = d.combo;
  const same = key(mine) === key(expert);
  const altOf = (c: Combo | null) => d.alternatives.find((a) => key(a.combo) === key(c));
  const yourAlt = altOf(mine);
  const expAlt = altOf(expert);
  const factors: Factor[] = [];
  const add = (f: Factor) => {
    if (f.you !== f.expert) factors.push(f);
  };

  // 1. Hand plan: plays left and groups broken.
  const after = (c: Combo | null) => {
    if (!c) return { plays: plan.plays, broken: [] as string[] };
    const ids = new Set(c.cards.map((x) => x.id));
    const rest = hand.filter((x) => !ids.has(x.id));
    const broken = plan.groups
      .filter((g) => g.cards.some((x) => ids.has(x.id)) && !g.cards.every((x) => ids.has(x.id)))
      .map((g) => describeCombo(g).replace(/ [一-鿿]+$/, ''));
    return { plays: rest.length ? planHand(rest, level).plays : 0, broken };
  };
  const ya = after(mine);
  const ea = after(expert);
  const planText = (a: { plays: number; broken: string[] }) =>
    `leaves ${a.plays === 0 ? 'nothing (you go out)' : `about ${a.plays} plays`}${a.broken.length ? `; breaks up your ${a.broken.join(' and ')}` : ''}`;
  add({
    topic: 'Your hand plan',
    you: planText(ya),
    expert: planText(ea),
    favours: ya.plays < ea.plays || (ya.plays === ea.plays && ya.broken.length < ea.broken.length) ? 'you' : ya.plays === ea.plays && ya.broken.length === ea.broken.length ? 'even' : 'expert',
    principle: 'Experts plan the whole hand first (理牌) and play it in planned groups. Every group you break usually costs an extra play later.',
  });

  // 2. Strong cards and bombs spent.
  const ys = strongCards(mine, level);
  const es = strongCards(expert, level);
  add({
    topic: 'Strong cards',
    you: ys.length ? `spends ${ys.join(', ')}` : 'keeps your strong cards',
    expert: es.length ? `spends ${es.join(', ')}` : 'keeps your strong cards',
    favours: ys.length < es.length ? 'you' : ys.length > es.length ? 'expert' : 'even',
    principle: 'Jokers, level cards and wilds are how you win the lead back late in the hand (小牌先走，大牌断后). Spend them only when the trick really matters.',
  });
  const yb = !!mine && isBomb(mine);
  const eb = !!expert && isBomb(expert);
  add({
    topic: 'Bombs',
    you: yb ? `uses a ${describeCombo(mine).replace(/ [一-鿿]+$/, '')}` : plan.bombs ? 'keeps your bomb' + (plan.bombs > 1 ? 's' : '') : 'no bomb involved',
    expert: eb ? `uses a ${describeCombo(expert).replace(/ [一-鿿]+$/, '')}` : plan.bombs ? 'keeps your bomb' + (plan.bombs > 1 ? 's' : '') : 'no bomb involved',
    favours: yb === eb ? 'even' : yb ? 'expert' : 'you',
    principle: 'Bombs are for stopping an opponent who is nearly out, or for starting your own finishing run. Using one on an ordinary trick leaves you defenceless later.',
  });

  // 3. Can it be beaten? (who ends up with the lead)
  const beatText = (c: Combo | null) =>
    !c ? 'gives up this trick' : isBomb(c) ? 'only a bigger bomb can beat it' : isBoss(c, k, level) ? 'nobody can beat it except with a bomb' : 'opponents could still beat it';
  add({
    topic: 'Keeping the lead',
    you: beatText(mine),
    expert: beatText(expert),
    favours: 'even',
    principle: 'A combo nobody can beat keeps the lead in your hands. One that can be beaten hands the lead to whoever beats it, so it only pays when you can afford to lose the trick.',
  });

  // 4. Partner holds the trick?
  if (v.lastPlay && v.lastPlay.seat === partnerOf(v.seat)) {
    const pt = (c: Combo | null) => (c ? 'takes the trick from your partner' : 'lets your partner keep the trick');
    add({
      topic: 'Your partner',
      you: pt(mine),
      expert: pt(expert),
      favours: !mine ? 'you' : !expert ? 'expert' : 'even',
      principle: "Don't fight your partner for the lead. Let the stronger hand run (主攻) while the other supports (助攻); overtake only to stop an opponent or to finish yourself.",
    });
  }

  // 5. Stopping an opponent who is close to going out.
  if (v.lastPlay && teamOf(v.lastPlay.seat) !== teamOf(v.seat)) {
    const tc = k.counts[v.lastPlay.seat];
    if (tc <= 8) {
      const st = (c: Combo | null) => (c ? `stops ${NAMES_REL(v.seat, v.lastPlay!.seat)} (${tc} cards left)` : `lets ${NAMES_REL(v.seat, v.lastPlay!.seat)} keep the lead with ${tc} cards`);
      add({
        topic: 'The opponent close to finishing',
        you: st(mine),
        expert: st(expert),
        favours: mine && !expert ? 'you' : expert && !mine ? 'expert' : 'even',
        principle: 'An opponent with only a few cards is the real danger: that is when big cards and bombs earn their keep (残局: at 4 cards or fewer, stop them almost at any cost).',
      });
    }
  }

  // 6. Leading: reading the table and nearly-out opponents.
  if (!v.lastPlay) {
    const opps = [(v.seat + 1) % 4, (v.seat + 3) % 4].filter((o) => !k.out[o]);
    const safe = (c: Combo | null) => (c && !isBomb(c) ? opps.filter((o) => shownCantBeat(k, o, c)).length : 0);
    const sy = safe(mine);
    const se = safe(expert);
    const st = (n: number) => (n === 2 ? 'both opponents passed on this type before' : n === 1 ? 'one opponent passed on this type before' : 'no opponent has shown weakness against this type');
    add({
      topic: 'Reading the table',
      you: st(sy),
      expert: st(se),
      favours: sy > se ? 'you' : sy < se ? 'expert' : 'even',
      principle: 'Every pass is information. If opponents passed on a type, they probably can’t beat it, so keep leading it (排除法).',
    });
    const low = opps.filter((o) => k.counts[o] <= 4);
    if (low.length) {
      const danger = (c: Combo | null) => !!c && !isBomb(c) && !isBoss(c, k, level) && low.some((o) => c.size <= k.counts[o] && !shownCantBeat(k, o, c));
      const n = Math.min(...low.map((o) => k.counts[o]));
      const dt = (c: Combo | null) => (danger(c) ? `an opponent with ${n} cards could follow it and finish` : 'safe from the nearly-out opponent');
      add({
        topic: 'Nearly-out opponent',
        you: dt(mine),
        expert: dt(expert),
        favours: danger(mine) && !danger(expert) ? 'expert' : danger(expert) && !danger(mine) ? 'you' : 'even',
        principle: 'When an opponent is nearly out, never lead a combo they can follow with their last cards: lead bigger shapes, or unbeatable ones.',
      });
    }
  }

  // Look-ahead numbers and the verdict.
  let lookahead: string | null = null;
  let outcome: Comparison['outcome'] = same ? 'same' : 'even';
  if (!same) {
    // How strongly the expert's rules prefer their move (points; negative = they prefer yours).
    const rulesGap = yourAlt && expAlt ? expAlt.score - yourAlt.score : 3;
    if (d.searched && yourAlt?.value !== undefined && expAlt?.value !== undefined) {
      lookahead = `Look-ahead over ${d.samples ?? 'many'} possible deals of the hidden cards: yours averages ${fmt(yourAlt.value)} levels for your team, the expert's ${fmt(expAlt.value)}.`;
      const adv = d.yours ? -d.yours.mean : expAlt.value - yourAlt.value; // expert's advantage
      const se = d.yours?.se ?? 0.15;
      const noise = Math.max(0.1, 2 * se);
      // Same safeguard as the expert's own decisions: the look-ahead's stand-in players are
      // simplified, so it may only overrule a strong rule preference by a clear margin.
      if (adv > noise) outcome = 'expert';
      else if (-adv > Math.max(noise, 0.1 + 0.2 * Math.max(0, rulesGap))) outcome = 'you';
      else if (rulesGap >= 2.5) outcome = 'expert';
      else outcome = 'even';
    } else if (yourAlt && expAlt) {
      const diff = expAlt.score - yourAlt.score;
      outcome = Math.abs(diff) < 1 ? 'even' : diff > 0 ? 'expert' : 'you';
    } else outcome = 'expert';
  }
  const verdict =
    outcome === 'same'
      ? 'Same move as the expert. Nicely read!'
      : outcome === 'even'
        ? 'About as good: the difference is too small for the expert to call. Both are reasonable here.'
        : outcome === 'expert'
          ? 'The expert prefers its own move. Here is why:'
          : 'Your idea actually comes out slightly ahead. The expert’s rules preferred the other move, but both are reasonable.';

  return {
    you: describeCombo(mine),
    expert: describeCombo(expert),
    same,
    verdict,
    outcome,
    expertReason: d.reason,
    yourReason: yourAlt?.reason ?? '',
    factors: factors.sort((a, b) => (a.favours === 'even' ? 1 : 0) - (b.favours === 'even' ? 1 : 0)),
    lookahead,
  };
}

const fmt = (x: number) => `${x >= 0 ? '+' : ''}${x.toFixed(2)}`;
export type { Card };
