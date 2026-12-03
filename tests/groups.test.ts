import { describe, expect, it } from 'vitest';
import { DECK, Card, cardLabel } from '../src/engine/cards';
import { adviseGroups, breaksGroup, groupCombo } from '../src/ai/groups';
import { pickStyles } from '../src/ui/useGame';
import { makeRng } from '../src/engine/cards';

const R: Record<string, number> = { T: 10, J: 11, Q: 12, K: 13, A: 14 };
function cards(spec: string): Card[] {
  const used = new Set<number>();
  return spec.split(' ').map((s) => {
    const r = R[s[0]] ?? +s[0];
    const c = DECK.find((d) => d.rank === r && d.suit === s[1] && !used.has(d.id))!;
    used.add(c.id);
    return c;
  });
}
// The position from the user's screenshot (level Q): a straight flush built with the wild Q♥.
const hand = cards('QH 8C 7C 6C 5C AS AD KS KC JH JS JD TS TH TC TD 9S 9C 8C 7S 7D 6H 6C 5H 3H 3D');
const pick = (l: string[]) => l.map((x) => hand.find((c) => cardLabel(c) === x)!);

describe('group advice', () => {
  it('spots a straight flush that wastes the wild, and says to keep a straight flush as a bomb', () => {
    const sf = pick(['Q♥', '8♣', '7♣', '6♣', '5♣']);
    expect(groupCombo(sf, 12)?.type).toBe('straightFlush');
    const adv = adviseGroups(hand, 12, [sf]);
    const v = adv.groups[0];
    expect(v.verdict).toBe('costly');
    expect(v.points.join(' ')).toContain('9♣ can fill that spot');
    expect(v.points.join(' ')).toContain('Keep it as a bomb');
    expect(adv.mine.plays).toBeGreaterThan(adv.expert.plays);
  });
  it('agrees with a group the expert also plans', () => {
    const adv = adviseGroups(hand, 12, [pick(['10♠', '10♥', '10♣', '10♦'])]);
    expect(adv.groups[0].verdict).toBe('agree');
  });
  it('flags a group that is not one play', () => {
    const adv = adviseGroups(hand, 12, [pick(['A♠', '3♥', '7♠'])]);
    expect(adv.groups[0].verdict).toBe('invalid');
  });
  it('knows when a move breaks a group', () => {
    const sf = pick(['Q♥', '8♣', '7♣', '6♣', '5♣']);
    const triple = groupCombo(pick(['7♠', '7♣', '7♦']), 12);
    expect(breaksGroup(triple, [sf])).toBe(sf);
    expect(breaksGroup(groupCombo(pick(['J♥', 'J♠', 'J♦']), 12), [sf])).toBeNull();
  });
});

describe('bot styles', () => {
  it('gives the two opponents different styles and leaves my seat standard', () => {
    for (let i = 0; i < 20; i++) {
      const s = pickStyles(makeRng(i));
      expect(s[0]).toBe('balanced');
      expect(s[1]).not.toBe(s[3]);
    }
  });
});
