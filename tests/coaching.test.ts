import { compareMoves } from '../src/ai/compare';
import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/combos';
import { GameEvent } from '../src/engine/round';
import { makeRng } from '../src/engine/cards';
import { newMatch, settleHand } from '../src/engine/match';
import { DEFAULT_RULES } from '../src/engine/rules';
import { startRound } from '../src/engine/round';
import { makeView } from '../src/engine/view';
import { decide, scoreMove } from '../src/ai/expert';
import { describeCombo } from '../src/ai/describe';
import { EMPTY_STATS, bombOutcomes, recordHand } from '../src/ui/stats';
import { cards } from './helpers';

const play = (seat: number, spec: string, level = 2): GameEvent => ({ kind: 'play', seat, combo: analyze(cards(spec), level)[0] });

describe('describeCombo', () => {
  it('names combos in plain English with the Chinese term', () => {
    expect(describeCombo(analyze(cards('9S 9D'), 2)[0])).toBe('pair of 9s 对子');
    expect(describeCombo(analyze(cards('AS 2D 3C 4S 5D'), 9)[0])).toBe('straight A–5 顺子');
    expect(describeCombo(analyze(cards('7S 7D 7C 7H 7S'), 2)[0])).toBe('5-card bomb of 7s 炸弹');
    expect(describeCombo(null)).toBe('Pass 过');
  });
});

describe('stats', () => {
  it('counts my bombs and whether they won the trick', () => {
    const log: GameEvent[] = [
      play(1, 'AS AD'),
      play(0, '7S 7D 7C 7H'), // my bomb
      play(1, '9S 9D 9C 9H'), // beaten
      { kind: 'pass', seat: 2 },
      { kind: 'pass', seat: 3 },
      { kind: 'pass', seat: 0 },
      { kind: 'trickEnd', winner: 1, leader: 1, inherited: false },
      play(1, '3S'),
      play(0, '5S 5D 5C 5H'), // my bomb, wins
      { kind: 'pass', seat: 1 },
      { kind: 'pass', seat: 2 },
      { kind: 'pass', seat: 3 },
      { kind: 'trickEnd', winner: 0, leader: 0, inherited: false },
    ];
    expect(bombOutcomes(log, 0)).toEqual({ used: 2, won: 1 });
  });

  it('records a hand once (reloads do not double count)', () => {
    const { result } = settleHand(newMatch(), [0, 2, 1, 3], DEFAULT_RULES);
    let s = recordHand(EMPTY_STATS, 'm1-1', result, [], 2);
    s = recordHand(s, 'm1-1', result, [], 2);
    expect(s.handsPlayed).toBe(1);
    expect(s.handsWon).toBe(1);
    expect(s.doubleWins).toBe(1);
    expect(s.places).toEqual([1, 0, 0, 0]);
    expect(s.mistakesByHand).toEqual([2]);
  });
});

describe('explanations', () => {
  it('every decision explains itself: reason, alternatives and facts', () => {
    const match = newMatch();
    const r = startRound(match, DEFAULT_RULES, makeRng(9));
    const v = makeView(r, match, DEFAULT_RULES, r.turn);
    const d = decide(v, 'expert', makeRng(1), 80);
    expect(d.reason.length).toBeGreaterThan(5);
    expect(d.alternatives.length).toBeGreaterThan(1);
    expect(d.facts.some((f) => f.includes('plays'))).toBe(true);
  });

  it('the coach scores a wasteful move below the expert choice', () => {
    const match = newMatch();
    const r = startRound(match, DEFAULT_RULES, makeRng(10));
    const v = makeView(r, match, DEFAULT_RULES, r.turn);
    const d = decide(v, 'strong', makeRng(1));
    // Leading the strongest single in hand (e.g. a joker) on move one is worse.
    const strongest = [...v.hand].sort((a, b) => b.rank - a.rank)[0];
    const bad = analyze([strongest], v.level)[0];
    expect(scoreMove(v, bad)).toBeLessThan(d.alternatives[0].score);
  });
});

import { stripZh } from '../src/ui/i18n';
describe('English-only mode', () => {
  it('strips Chinese cleanly', () => {
    expect(stripZh('pair of 9s 对子')).toBe('pair of 9s');
    expect(stripZh('过 Pass')).toBe('Pass');
    expect(stripZh('A must be played (A必打)')).toBe('A must be played');
    expect(stripZh('Us 2 → 5 (+3 double win! 双上)')).toBe('Us 2 → 5 (+3 double win!)');
    expect(stripZh('Learner Mode 学习模式')).toBe('Learner Mode');
    expect(stripZh("Pass so your partner’s lead passes to you (接风)")).toBe("Pass so your partner’s lead passes to you");
  });
});

import { displayOrder } from '../src/ui/Table';
describe('played cards are shown in a natural order', () => {
  const ranks = (spec: string, level = 2) => displayOrder(analyze(cards(spec), level)[0], level).map((c) => c.rank);
  it('full house: triple then pair', () => {
    expect(ranks('9C 4C 4H 9S 9D')).toEqual([9, 9, 9, 4, 4]);
  });
  it('straights low to high, Ace low in A-2-3-4-5', () => {
    expect(ranks('9S 6D 8C 7S 10D', 9)).toEqual([6, 7, 8, 9, 10]);
    expect(ranks('5S AD 3C 2S 4D', 9)).toEqual([14, 2, 3, 4, 5]);
    expect(ranks('KS AD QC JS 10D', 9)).toEqual([10, 11, 12, 13, 14]);
  });
  it('a wild sits where its card would be', () => {
    // Level 9: 9♥ is wild, standing for the 5.
    const o = displayOrder(analyze(cards('3S 4D 9H 6C 7S'), 9)[0], 9);
    expect(o.map((c) => `${c.rank}${c.suit}`)).toEqual(['3S', '4D', '9H', '6C', '7S']);
  });
});

import { explain } from '../src/ai/explain';
describe('expert explanations', () => {
  it('explains a move: reason, hand plan, what it keeps, and why not the runner-up', () => {
    const match = newMatch();
    const r = startRound(match, DEFAULT_RULES, makeRng(12));
    const v = makeView(r, match, DEFAULT_RULES, r.turn);
    const d = decide(v, 'expert', makeRng(3), 1e9, 30);
    const e = explain(d, v.hand, v.level);
    expect(e.headline).toMatch(/^Expert: /);
    expect(e.points.length).toBeGreaterThanOrEqual(2);
    expect(e.points.some((p) => /plays/.test(p))).toBe(true);
    expect(e.whyNot.length).toBeGreaterThan(0);
    expect(e.options.filter((o) => o.chosen)).toHaveLength(1);
  });
});

describe('compare verdicts stay consistent with the expert rules', () => {
  it("doesn't call an early bomb better just because the look-ahead flatters it", () => {
    const match = newMatch();
    const r = startRound(match, DEFAULT_RULES, makeRng(77));
    const v = makeView(r, match, DEFAULT_RULES, r.turn);
    const fake = {
      combo: null,
      reason: 'Pass and keep your cards',
      searched: true,
      facts: [],
      samples: 150,
      alternatives: [
        { combo: null, reason: 'Pass and keep your cards', score: 8.5, value: -1.04 },
        { combo: { type: 'bomb', key: 5, size: 4, cards: v.hand.slice(0, 4), wilds: [] }, reason: 'Bomb is expensive here', score: 3.5, value: -0.68 },
      ],
      yours: { mean: 0.36, se: 0.1 },
    } as any;
    const cmp = compareMoves(fake, fake.alternatives[1].combo, v);
    expect(cmp.outcome).toBe('expert');
  });
});
