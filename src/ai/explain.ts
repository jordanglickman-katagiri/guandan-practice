// Turn an expert decision into a plain-English explanation: a short "why" plus full detail.

import { Card, cardLabel, cardPower, isWild } from '../engine/cards';
import { Combo, isBomb } from '../engine/combos';
import { describeCombo } from './describe';
import type { Decision } from './expert';
import { planHand } from './plan';
import { groupCombo } from './groups';

export interface Explanation {
  /** "Expert: pair of 9s 对子" */
  headline: string;
  /** 2–4 short points: the reasoning that matters most. */
  points: string[];
  /** Why the closest alternatives were not chosen. */
  whyNot: string[];
  /** Full detail for "More": every option compared, and the facts used. */
  options: { label: string; chosen: boolean; reason: string; number: string }[];
  facts: string[];
  searched: boolean;
}

/** Same move = exactly the same cards (or both pass). */
const ids = (c: Combo | null) => (c ? c.cards.map((x) => x.id).sort((p, q) => p - q).join(',') : 'pass');
const sameMove = (a: Combo | null, b: Combo | null) => ids(a) === ids(b);

const strongCards = (c: Combo, level: number) =>
  c.cards.filter((x) => cardPower(x, level) >= 15 || isWild(x, level)).map((x) => (x.rank >= 15 ? (x.rank === 16 ? 'Big Joker' : 'Small Joker') : isWild(x, level) ? 'a wild ★' : 'a level card'));

/** myGroups: the player's own grouped columns (so the explanation can say when a move breaks one). */
export function explain(d: Decision, hand: readonly Card[], level: number, myGroups: Card[][] = []): Explanation {
  const plan = planHand(hand, level);
  const points: string[] = [];
  points.push(cap(d.reason) + '.');

  const c = d.combo;
  if (c) {
    const used = new Set(c.cards.map((x) => x.id));
    const after = hand.filter((x) => !used.has(x.id));
    if (after.length === 0) points.push('These are your last cards: you go out.');
    else {
      const pa = planHand(after, level);
      const planned = plan.groups.some((g) => sameMove(g, c));
      const name = (g: Combo) => describeCombo(g).replace(/ [\u4e00-\u9fff]+$/, '');
      const broken = plan.groups.filter((g) => !sameMove(g, c) && g.cards.some((x) => used.has(x.id)));
      const brokenBomb = broken.find(isBomb);
      if (planned) points.push(`It's one of your planned groups, so nothing gets broken up. Your hand needs about ${plan.plays} plays; after this, ${pa.plays}.`);
      else if (broken.length) {
        const names = broken.map(name);
        const what = names.length > 2 ? `${names.slice(0, 2).join(', ')} and more` : names.join(' and ');
        points.push(
          pa.plays < plan.plays
            ? `It takes cards the expert's plan had in your ${what}; your other cards regroup so the hand still gets shorter: ${plan.plays} plays now, ${pa.plays} after.`
            : `It takes cards from your ${what}, so it doesn't bring you closer to going out (still about ${pa.plays} plays).`,
        );
      } else points.push(`Your hand needs about ${plan.plays} plays; after this, ${pa.plays}.`);
      if (isBomb(c)) points.push(pa.bombs ? `Uses a bomb, but you still keep ${pa.bombs} more for later.` : 'Uses your last bomb, so it only makes sense when the trick really matters.');
      else if (brokenBomb)
        points.push(
          pa.bombs < plan.bombs
            ? `It costs you a bomb: your ${name(brokenBomb)} gets broken up (bombs ${plan.bombs} → ${pa.bombs}).`
            : `It breaks up your ${name(brokenBomb)}, but the cards left can rebuild a bomb: you still hold ${pa.bombs}.`,
        );
      else if (plan.bombs) points.push(`Keeps your ${plan.bombs === 1 ? 'bomb' : `${plan.bombs} bombs`} for later.`);
      // The player's own groups.
      const mineBroken = myGroups.find((g) => {
        const n = g.filter((x) => used.has(x.id)).length;
        return n > 0 && n < g.length;
      });
      if (mineBroken) {
        const taken = mineBroken.filter((x) => used.has(x.id)).map(cardLabel).join(' ');
        const gc = groupCombo(mineBroken, level);
        points.push(
          `Note: this takes ${taken} out of the ${gc ? name(gc) : 'group'} you grouped. Tap "Check my groups" to see the best play that keeps your groups, and how the two compare.`,
        );
      }
      const strong = strongCards(c, level);
      if (strong.length && !isBomb(c)) points.push(`Spends ${strong.join(', ')}: a strong card you could otherwise save for control.`);
    }
  } else {
    points.push(`Passing keeps all ${hand.length} cards${plan.bombs ? `, including your ${plan.bombs === 1 ? 'bomb' : `${plan.bombs} bombs`}` : ''}.`);
  }

  // What could still beat it (from every card played so far).
  const outFact = d.facts.find((f) => f.startsWith('Cards still out that could beat') || f.startsWith('Nothing still out can beat'));
  if (outFact) points.push(outFact);

  // The look-ahead (Monte Carlo) result, if it ran.
  const chosen = d.alternatives.find((a) => sameMove(a.combo, c));
  if (d.searched && chosen?.value !== undefined) {
    const others = d.alternatives.filter((a) => !sameMove(a.combo, c) && a.value !== undefined);
    const best = others.sort((a, b) => (b.value ?? 0) - (a.value ?? 0))[0];
    points.push(
      `Checked by playing out ${d.samples ?? 'many'} possible deals of the hidden cards: this averaged ${fmt(chosen.value)} levels for your team` +
        (best ? ` (next best, ${describeCombo(best.combo)}: ${fmt(best.value!)}).` : '.'),
    );
  }

  // Why not the closest alternatives.
  const whyNot = d.alternatives
    .filter((a) => !sameMove(a.combo, c))
    .slice(0, 2)
    .map((a) => `Not ${describeCombo(a.combo)}: ${lower(a.reason)}${a.value !== undefined ? ` (${fmt(a.value)} levels)` : ''}.`);

  const options = d.alternatives.map((a) => ({
    label: describeCombo(a.combo),
    chosen: sameMove(a.combo, c),
    reason: a.reason,
    number: a.value !== undefined ? `${fmt(a.value)} lv` : a.score.toFixed(1),
  }));

  return { headline: `Expert: ${describeCombo(c)}`, points, whyNot, options, facts: d.facts, searched: d.searched };
}

const fmt = (x: number) => `${x >= 0 ? '+' : ''}${x.toFixed(2)}`;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
