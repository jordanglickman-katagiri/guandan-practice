// "Ask about my groups": judge the player's own card groups against the expert's hand plan.
// For each group: is it a play the expert would also plan, what does keeping it cost, and — for
// bombs — would the cards be better used as ordinary plays?

import { Card, cardLabel, isWild } from '../engine/cards';
import { Combo, analyze, bombStrength, isBomb } from '../engine/combos';
import { describeCombo } from './describe';
import { Plan, planHand, planNoSF } from './plan';

export interface GroupVerdict {
  cards: Card[];
  /** Name of the play the group makes, or null if it isn't one play. */
  label: string | null;
  verdict: 'agree' | 'fine' | 'costly' | 'invalid';
  points: string[];
  /** How the expert's plan uses these same cards (when it differs). */
  expertUse: Combo[];
}

export interface GroupsAdvice {
  mine: { plays: number; bombs: number };
  expert: { plays: number; bombs: number };
  expertPlan: Combo[];
  groups: GroupVerdict[];
  summary: string[];
}

const nm = (c: Combo) => describeCombo(c).replace(/ [一-鿿]+$/, '');
const cardsTxt = (cs: Card[]) => cs.map(cardLabel).join(' ');
const idKey = (cs: readonly Card[]) => cs.map((c) => c.id).sort((a, b) => a - b).join(',');
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** The play a group of cards makes (prefer the strongest reading: bomb > long combo). */
export function groupCombo(cards: Card[], level: number): Combo | null {
  const a = analyze(cards, level);
  if (!a.length) return null;
  return a.sort((x, y) => bombStrength(y) - bombStrength(x) || y.key - x.key)[0];
}

/** Best plan when the given combos are kept exactly as they are. */
export function planWith(hand: readonly Card[], level: number, keep: Combo[]): Plan {
  const used = new Set(keep.flatMap((c) => c.cards.map((x) => x.id)));
  const rest = planHand(hand.filter((c) => !used.has(c.id)), level);
  const bombs = rest.bombs + keep.filter(isBomb).length;
  const plays = rest.plays + keep.length;
  return { groups: [...keep, ...rest.groups], plays, bombs, score: plays - bombs };
}

const cmpTxt = (p: { plays: number; bombs: number }) => `${plural(p.plays, 'play')} (${plural(p.bombs, 'bomb')})`;

export function adviseGroups(hand: readonly Card[], level: number, groups: Card[][]): GroupsAdvice {
  const expert = planHand(hand, level);
  const combos = groups.map((g) => groupCombo(g, level));
  const valid = combos.filter((c): c is Combo => !!c);
  const mine = planWith(hand, level, valid);
  const verdicts: GroupVerdict[] = groups.map((cards, i) => {
    const c = combos[i];
    const ids = new Set(cards.map((x) => x.id));
    const expertUse = expert.groups.filter((g) => g.cards.some((x) => ids.has(x.id)));
    if (!c) {
      return {
        cards,
        label: null,
        verdict: 'invalid',
        points: [
          `${cardsTxt(cards)} isn't one legal play, so it would take several turns to get rid of.`,
          `The expert would use these cards in: ${expertUse.map(nm).join(', ')}.`,
        ],
        expertUse,
      };
    }
    const points: string[] = [];
    const exact = expert.groups.some((g) => idKey(g.cards) === idKey(c.cards));
    const same = expert.groups.find((g) => g.type === c.type && g.key === c.key && g.size === c.size && (g.suit ?? '') === (c.suit ?? ''));
    const alone = planWith(hand, level, [c]);
    const extra = alone.score - expert.score;
    let verdict: GroupVerdict['verdict'];
    if (exact) {
      verdict = 'agree';
      points.push(`The expert plans exactly this ${nm(c)}.`);
    } else if (extra <= 0) {
      verdict = same ? 'agree' : 'fine';
      points.push(
        same
          ? `The expert also plans a ${nm(c)} (with ${cardsTxt(same.cards)}); your version works just as well.`
          : `Keeping it costs nothing: your hand still needs ${cmpTxt(alone)}, the same as the expert's arrangement.`,
      );
    } else {
      verdict = 'costly';
      points.push(
        same
          ? `The expert also plans a ${nm(c)}, but built from ${cardsTxt(same.cards)}. Building it your way costs about ${plural(extra, 'extra play')}: ${cmpTxt(alone)} instead of ${cmpTxt(expert)}.`
          : `Keeping it costs about ${plural(extra, 'extra play')}: ${cmpTxt(alone)} instead of ${cmpTxt(expert)}. ` +
              `The expert uses these cards in: ${expertUse.map(nm).join(', ')}.`,
      );
    }

    // Wild cards: is the wild doing a job a natural card could do?
    const wildsIn = c.cards.filter((x) => isWild(x, level));
    if (wildsIn.length) {
      const alt = expert.groups.find(
        (g) => g.type === c.type && g.key === c.key && g.size === c.size && g.wilds.length < c.wilds.length,
      );
      if (alt) {
        const freed = c.cards.filter((x) => isWild(x, level)).map(cardLabel).join(', ');
        points.push(
          `You used the wild ${freed} here, but ${cardsTxt(alt.cards.filter((x) => !c.cards.some((y) => y.id === x.id)))} can fill that spot. ` +
            'Keep a wild free when you can: it can later complete whatever you need (a full house, a straight, a bigger bomb).',
        );
      } else points.push(`It uses the wild ${wildsIn.map(cardLabel).join(', ')}: a good job for it if no natural card fits.`);
    }

    // Bomb or not? Compare keeping the bomb with using its cards as ordinary plays.
    if (isBomb(c)) {
      const without =
        c.type === 'straightFlush'
          ? planNoSF([...hand], level)
          : c.type === 'bomb'
            ? null // splitting four of a kind never shortens a hand
            : null;
      const withBomb = same && expert.score < alone.score ? expert : alone;
      if (without) {
        const diff = without.score - withBomb.score;
        points.push(
          `Bomb or not? Keeping a straight flush${withBomb === expert && !exact ? ' (built the expert’s way)' : ''}: ${cmpTxt(withBomb)}. Using its cards as ordinary plays: ${cmpTxt(without)}.`,
          diff >= 0
            ? `Keep it as a bomb. A bomb is a "free" play: you can play it on any trick to take the lead, so it doesn't add to the turns you need. Break it only late in a hand, when its cards let you go out in one or two plays, or to stop an opponent who is about to finish.`
            : `Here its cards work better as ordinary plays (about ${plural(-diff, 'play')} fewer to go out). That's rare: it usually only pays when the bomb's cards fix several loose cards at once.`,
        );
      } else points.push('A bomb is a "free" play: it can take the lead on any trick without adding to the turns you need. Keep it unless the end of the hand calls for it.');
    }
    return { cards, label: describeCombo(c), verdict, points, expertUse };
  });

  const summary: string[] = [];
  const diff = mine.score - expert.score;
  summary.push(
    `With your groups kept, your hand needs about ${cmpTxt(mine)}. The expert's best arrangement needs ${cmpTxt(expert)}.`,
  );
  summary.push(
    diff <= 0
      ? 'Your grouping is as efficient as the expert’s.'
      : `Your grouping costs about ${plural(diff, 'extra play')} (plays minus bombs: ${mine.score} vs ${expert.score}). Fewer plays means fewer tricks you must win to go out.`,
  );
  if (verdicts.some((v) => v.verdict === 'invalid')) summary.push('A group that isn’t one legal play can’t be played in one turn: regroup those cards into plays.');
  return { mine: { plays: mine.plays, bombs: mine.bombs }, expert: { plays: expert.plays, bombs: expert.bombs }, expertPlan: expert.groups, groups: verdicts, summary };
}

/** Does a move take some (but not all) cards out of one of these groups? */
export function breaksGroup(move: Combo | null, groups: Card[][]): Card[] | null {
  if (!move) return null;
  const ids = new Set(move.cards.map((c) => c.id));
  for (const g of groups) {
    const n = g.filter((c) => ids.has(c.id)).length;
    if (n > 0 && n < g.length) return g;
  }
  return null;
}
