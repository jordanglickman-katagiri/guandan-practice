import { describe, expect, it } from 'vitest';
import { Card } from '../src/engine/cards';
import { DEFAULT_RULES } from '../src/engine/rules';
import { chooseReturn, chooseTribute, planTribute, returnOptions, tributeOptions } from '../src/engine/tribute';
import { cards } from './helpers';

// Build 4 hands from specs, ensuring distinct physical cards across all hands.
function deal(specs: string[]): Card[][] {
  const all = cards(specs.join(' '));
  const out: Card[][] = [];
  let i = 0;
  for (const s of specs) {
    const n = s.trim().split(/\s+/).length;
    out.push(all.slice(i, i + n));
    i += n;
  }
  return out;
}
const LEVEL = 5; // 5♥ is wild

describe('tribute options', () => {
  it('tribute is the highest card, never the wild', () => {
    const h = cards('5H 5H AS AD 3C');
    expect(tributeOptions(h, LEVEL).map((c) => c.rank)).toEqual([14, 14]); // tie: player chooses
    const h2 = cards('5H 5S AS 3C');
    expect(tributeOptions(h2, LEVEL).map((c) => `${c.rank}${c.suit}`)).toEqual(['5S']); // non-heart level card
    const h3 = cards('BJ 5S AS');
    expect(tributeOptions(h3, LEVEL).map((c) => c.rank)).toEqual([16]);
  });

  it('return must be natural rank 10 or lower', () => {
    const h = cards('BJ AS KD 10C 4S 5S');
    expect(returnOptions(h, LEVEL).map((c) => c.rank).sort()).toEqual([10, 4, 5].sort());
  });
});

describe('single tribute', () => {
  // Last finish: me 1st, right 2nd, left 3rd, partner 4th? → use a non-partner last.
  it('last place gives to 1st; the tributor leads after the return', () => {
    const hands = deal(['3S 4S', 'AS 6D', '7S 8S', '9S 10S']);
    const t = planTribute([0, 1, 2, 3], hands, DEFAULT_RULES); // 1st+3rd, seat 3 last
    expect(t.kind).toBe('single');
    expect(t.tributors).toEqual([3]);
    chooseTribute(t, hands, 3, hands[3].find((c) => c.rank === 10)!.id, LEVEL);
    expect(hands[0].map((c) => c.rank)).toContain(10);
    expect(t.pendingReturns).toEqual([{ from: 0, to: 3 }]);
    expect(t.leader).toBe(3);
    chooseReturn(t, hands, 0, hands[0].find((c) => c.rank === 3)!.id, LEVEL);
    expect(hands[3].map((c) => c.rank)).toContain(3);
    expect(hands.map((h) => h.length)).toEqual([2, 2, 2, 2]);
  });

  it('1st + 4th: partner tributes by default; house rule can skip it', () => {
    const hands = deal(['3S', '4S', 'AS', '9S']);
    expect(planTribute([0, 1, 3, 2], hands, DEFAULT_RULES)).toMatchObject({ kind: 'single', tributors: [2] });
    const off = planTribute([0, 1, 3, 2], hands, { ...DEFAULT_RULES, tributeFromPartner: false });
    expect(off).toMatchObject({ kind: 'none', leader: 0 });
  });

  it('anti-tribute when last place holds both Big Jokers; 1st leads', () => {
    const hands = deal(['3S', '4S', '7S', 'BJ BJ']);
    expect(planTribute([0, 1, 2, 3], hands, DEFAULT_RULES)).toMatchObject({ kind: 'anti', leader: 0 });
  });

  it('anti-tribute when the losing team holds one Big Joker each', () => {
    // Finish 0,1,2,3: last = 3, partner of 3 = 1 (2nd place, losing team).
    const hands = deal(['3S', 'BJ', '7S', 'BJ 9S']);
    expect(planTribute([0, 1, 2, 3], hands, DEFAULT_RULES)).toMatchObject({ kind: 'anti', leader: 0 });
  });

  it('1st + 4th: the winner’s Big Joker does not count toward anti-tribute', () => {
    const hands = deal(['BJ', '3S', 'BJ 9S', '7S']); // seat 2 is last, partner 0 is 1st
    expect(planTribute([0, 1, 3, 2], hands, DEFAULT_RULES).kind).toBe('single');
  });

  it('illegal tribute and return cards are rejected', () => {
    const hands = deal(['AS 3S', '4S', '7S', 'KS 6S']);
    const t = planTribute([0, 1, 2, 3], hands, DEFAULT_RULES);
    expect(() => chooseTribute(t, hands, 3, hands[3][1].id, LEVEL)).toThrow();
    chooseTribute(t, hands, 3, hands[3][0].id, LEVEL);
    expect(() => chooseReturn(t, hands, 0, hands[0].find((c) => c.rank === 14)!.id, LEVEL)).toThrow();
  });
});

describe('double tribute', () => {
  it('both losers tribute; higher card to 1st, lower to 2nd; giver to 1st leads', () => {
    // Finish: 0 1st, 2 2nd (double win). Losers 1 and 3.
    const hands = deal(['3S 4S', 'KS 6D', '7S 8S', 'AS 9D']);
    const t = planTribute([0, 2, 1, 3], hands, DEFAULT_RULES);
    expect(t).toMatchObject({ kind: 'double', tributors: [1, 3] });
    chooseTribute(t, hands, 1, hands[1][0].id, LEVEL); // K
    expect(t.pendingReturns).toEqual([]); // waits for both
    chooseTribute(t, hands, 3, hands[3][0].id, LEVEL); // A
    expect(t.transfers.map((x) => [x.from, x.to, x.card.rank])).toEqual(
      expect.arrayContaining([[3, 0, 14], [1, 2, 13]]),
    );
    expect(t.leader).toBe(3);
    expect(t.pendingReturns).toEqual(expect.arrayContaining([{ from: 0, to: 3 }, { from: 2, to: 1 }]));
  });

  it('equal tribute cards are assigned clockwise', () => {
    const hands = deal(['3S', 'AS', '7S', 'AD']);
    const t = planTribute([0, 2, 1, 3], hands, DEFAULT_RULES);
    chooseTribute(t, hands, 1, hands[1][0].id, LEVEL);
    chooseTribute(t, hands, 3, hands[3][0].id, LEVEL);
    expect(t.tie).toBe(true);
    // Clockwise neighbour of seat 1 is seat 0; of seat 3 is seat 2.
    expect(t.transfers.map((x) => [x.from, x.to])).toEqual(expect.arrayContaining([[1, 0], [3, 2]]));
    expect(t.leader).toBe(1); // gave to 1st place (seat 0)
  });

  it('anti-tribute: one loser with both Big Jokers', () => {
    const hands = deal(['3S', 'BJ BJ', '7S', 'AD']);
    expect(planTribute([0, 2, 1, 3], hands, DEFAULT_RULES)).toMatchObject({ kind: 'anti', leader: 0 });
  });

  it('anti-tribute: Big Jokers split across both losers', () => {
    const hands = deal(['3S', 'BJ', '7S', 'BJ AD']);
    const t = planTribute([2, 0, 3, 1], hands, DEFAULT_RULES);
    expect(t).toMatchObject({ kind: 'anti', leader: 2 });
  });

  it('one Big Joker on the losing side is not enough', () => {
    const hands = deal(['BJ', 'BJ', '7S', 'AD']);
    expect(planTribute([0, 2, 1, 3], hands, DEFAULT_RULES).kind).toBe('double');
  });
});
