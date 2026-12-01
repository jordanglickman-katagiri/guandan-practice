import { describe, expect, it } from 'vitest';
import { analyze, beats, Combo } from '../src/engine/combos';
import { generatePlays, legalPlays } from '../src/engine/generate';
import { cards } from './helpers';

const types = (spec: string, level = 2) => analyze(cards(spec), level).map((c) => `${c.type}:${c.key}`);
const one = (spec: string, level = 2): Combo => {
  const r = analyze(cards(spec), level);
  expect(r.length, `${spec} should have exactly one reading, got ${r.map((x) => x.type)}`).toBe(1);
  return r[0];
};

describe('basic combos', () => {
  it('singles follow the level-aware order', () => {
    const level = 8;
    const order = ['3S', '7S', 'AS', '8S', 'SJ', 'BJ'].map((s) => one(s, level));
    for (let i = 1; i < order.length; i++) expect(beats(order[i], order[i - 1])).toBe(true);
    // At level 8 the 8 is above the A.
    expect(beats(one('AS', 8), one('8C', 8))).toBe(false);
  });

  it('pairs and triples', () => {
    expect(types('5S 5D')).toEqual(['pair:5']);
    expect(types('5S 6D')).toEqual([]);
    expect(types('9S 9D 9C')).toEqual(['triple:9']);
  });

  it('joker pairs: two Big or two Small are pairs; Big + Small is not', () => {
    expect(types('BJ BJ')).toEqual(['pair:17']);
    expect(types('SJ SJ')).toEqual(['pair:16']);
    expect(types('SJ BJ')).toEqual([]);
  });

  it('triple with a single card is illegal; triple with a pair is a full house', () => {
    expect(types('9S 9D 9C 4S')).toEqual([]);
    expect(types('9S 9D 9C 4S 4D')).toEqual(['fullHouse:9']);
  });

  it('full house may carry a joker pair, and compares by the triple only', () => {
    expect(types('3S 3D 3C BJ BJ')).toEqual(['fullHouse:3']);
    const low = one('3S 3D 3C BJ BJ');
    const high = one('4S 4D 4C 5S 5D');
    expect(beats(high, low)).toBe(true);
    expect(beats(low, high)).toBe(false);
  });

  it('full house with a level-rank triple beats an A triple', () => {
    expect(beats(one('7S 7D 7C 3S 3D', 7), one('AS AD AC KS KD', 7))).toBe(true);
  });
});

describe('straights', () => {
  it('A plays high or low; A-2-3-4-5 is lowest', () => {
    const low = one('AS 2D 3C 4S 5D', 9);
    const high = one('10S JD QC KS AD', 9);
    expect(low).toMatchObject({ type: 'straight', key: 1 });
    expect(high).toMatchObject({ type: 'straight', key: 10 });
    expect(beats(one('2S 3D 4C 5S 6D', 9), low)).toBe(true);
    expect(beats(high, one('9S 10D JC QS KD', 9))).toBe(true);
  });

  it('wraparound is rejected', () => {
    expect(types('QS KD AC 2S 3D', 9)).toEqual([]);
    expect(types('KS AD 2C 3S 4D', 9)).toEqual([]);
  });

  it('level rank uses its natural position in a straight', () => {
    expect(one('6S 7D 8C 9S 10D', 8)).toMatchObject({ type: 'straight', key: 6 });
  });

  it('jokers cannot be in straights; straights must be exactly 5', () => {
    expect(types('BJ 3D 4C 5S 6D')).toEqual([]);
    expect(analyze(cards('3S 4D 5C 6S 7D 8C'), 2).filter((c) => c.type === 'straight')).toEqual([]);
  });

  it('straight flush is a bomb (and not also a plain straight)', () => {
    expect(types('3S 4S 5S 6S 7S', 9)).toEqual(['straightFlush:3']);
  });
});

describe('consecutive pairs and steel plates', () => {
  it('consecutive pairs: exactly 3 pairs, AA-22-33 lowest, QQ-KK-AA highest', () => {
    const low = one('AS AD 2S 2D 3S 3D', 9);
    const high = one('QS QD KS KD AS AD', 9);
    expect(low).toMatchObject({ type: 'consecutivePairs', key: 1 });
    expect(high).toMatchObject({ type: 'consecutivePairs', key: 12 });
    expect(beats(one('2S 2D 3C 3H 4S 4D', 9), low)).toBe(true);
    expect(types('KS KD AS AD 2S 2D', 9)).toEqual([]);
  });

  it('steel plate: AAA-222 lowest, KKK-AAA highest, no attached cards', () => {
    const low = one('AS AD AC 2S 2D 2C', 9);
    const high = one('KS KD KC AS AD AC', 9);
    expect(low).toMatchObject({ type: 'steelPlate', key: 1 });
    expect(high).toMatchObject({ type: 'steelPlate', key: 13 });
    expect(beats(high, low)).toBe(true);
    expect(types('3S 3D 3C 4S 4D 4C 5S', 9)).toEqual([]);
  });
});

describe('bombs', () => {
  it('bomb ordering: 4 < 5 < straight flush < 6 < ... < joker bomb', () => {
    const four = one('5S 5D 5C 5H', 9);
    const five = one('3S 3D 3C 3H 3S', 9);
    const sf = one('3S 4S 5S 6S 7S', 9);
    const six = one('4S 4D 4C 4H 4S 4D', 9);
    const jokers = one('SJ SJ BJ BJ', 9);
    expect(beats(five, four)).toBe(true);
    expect(beats(sf, five)).toBe(true);
    expect(beats(five, sf)).toBe(false);
    expect(beats(six, sf)).toBe(true);
    expect(beats(sf, six)).toBe(false);
    expect(beats(jokers, six)).toBe(true);
    expect(beats(six, jokers)).toBe(false);
  });

  it('same-size bombs compare by rank, level rank beats A', () => {
    expect(beats(one('7S 7D 7C 7H', 7), one('AS AD AC AH', 7))).toBe(true);
    expect(beats(one('AS AD AC AH', 7), one('7S 7D 7C 7H', 7))).toBe(false);
  });

  it('straight flushes compare by top card', () => {
    expect(beats(one('4D 5D 6D 7D 8D', 9), one('3S 4S 5S 6S 7S', 9))).toBe(true);
  });

  it('any bomb beats any non-bomb, which cannot beat a bomb', () => {
    const bomb = one('2S 2D 2C 2H', 9);
    expect(beats(bomb, one('10S JD QC KS AD', 9))).toBe(true);
    expect(beats(one('BJ', 9), bomb)).toBe(false);
  });

  it('bombs cannot carry extra cards', () => {
    expect(types('5S 5D 5C 5H 6S')).toEqual([]);
    expect(types('5S 5D 5C 5H 6S 6D')).toEqual([]);
  });

  it('two or three jokers are not a bomb', () => {
    expect(types('SJ BJ')).toEqual([]);
    expect(types('SJ SJ BJ')).toEqual([]);
    expect(types('SJ SJ BJ BJ')).toEqual(['jokerBomb:100']);
  });

  it('non-bomb plays need the same type and length', () => {
    expect(beats(one('9S 9D'), one('5S'))).toBe(false);
    expect(beats(one('9S 9D 9C'), one('5S 5D'))).toBe(false);
  });
});

describe('wild cards (♥ level card)', () => {
  // Level 9: 9♥ is wild.
  it('alone, a wild is just a level card', () => {
    expect(one('9H', 9)).toMatchObject({ type: 'single', key: 15 });
    expect(one('9H 9H', 9)).toMatchObject({ type: 'pair', key: 15 });
    expect(one('9H 9S', 9)).toMatchObject({ type: 'pair', key: 15 });
  });

  it('wilds complete pairs, triples and bombs', () => {
    expect(one('5S 9H', 9)).toMatchObject({ type: 'pair', key: 5 });
    expect(one('5S 5D 9H', 9)).toMatchObject({ type: 'triple', key: 5 });
    const b = analyze(cards('KS KD KC 9H 9H'), 9).find((c) => c.type === 'bomb')!;
    expect(b).toMatchObject({ type: 'bomb', key: 13, size: 5 });
    expect(b.wilds.map((w) => w.rank)).toEqual([13, 13]);
  });

  it('wilds fill straights and straight flushes', () => {
    const s = one('3S 4D 9H 6C 7S', 9);
    expect(s).toMatchObject({ type: 'straight', key: 3 });
    expect(s.wilds[0].rank).toBe(5);
    const sf = one('3S 4S 9H 6S 7S', 9);
    expect(sf).toMatchObject({ type: 'straightFlush', key: 3, suit: 'S' });
    expect(sf.wilds[0]).toMatchObject({ rank: 5, suit: 'S' });
  });

  it('wilds fill full houses', () => {
    expect(types('5S 5D 9H 8S 8D', 9).sort()).toEqual(['fullHouse:5', 'fullHouse:8'].sort());
    expect(one('5S 5D 5C 8S 9H', 9)).toMatchObject({ type: 'fullHouse', key: 5 });
  });

  it('wilds cannot become jokers', () => {
    expect(types('BJ 9H', 9)).toEqual([]);
    expect(types('SJ SJ BJ 9H', 9)).toEqual([]);
    expect(types('5S 5D 5C BJ 9H', 9)).toEqual([]);
  });

  it('ambiguous selections give every reading (picker)', () => {
    // 5 5 5 + two wilds: a 5-bomb, or a full house with the wilds as a pair of 9s.
    expect(types('5S 5D 5C 9H 9H', 9).sort()).toEqual(['bomb:5', 'fullHouse:5'].sort());
  });

  it('a level card in a sequence uses its natural rank (with wild help)', () => {
    // Level 8: 8♠ is a natural 8 in 6-7-8-9-10; 8♥ (wild) fills the 7.
    expect(one('6S 8H 8S 9D 10C', 8)).toMatchObject({ type: 'straight', key: 6 });
  });
});

describe('play generation', () => {
  it('every generated play is a legal reading of its cards', () => {
    const hand = cards('3S 3D 4S 4D 5S 5H 6S 7S 8S 9H 9S 9D 9C KS KD AS SJ BJ BJ 2S 2D 10C JC QC');
    const plays = generatePlays(hand, 9);
    expect(plays.length).toBeGreaterThan(30);
    for (const p of plays) {
      expect(analyze(p.cards, 9).some((a) => a.type === p.type && a.key === p.key)).toBe(true);
      expect(new Set(p.cards.map((c) => c.id)).size).toBe(p.cards.length);
    }
    expect(plays.some((p) => p.type === 'straightFlush')).toBe(true);
    expect(plays.some((p) => p.type === 'bomb' && p.size === 4 && p.rank === 9)).toBe(true); // 9S 9D 9C + wild 9H
  });

  it('legalPlays only returns plays that beat the top', () => {
    const hand = cards('3S 4S 5S 6S 7S KD KC AS');
    const top = one('QS QD', 9);
    const legal = legalPlays(hand, 9, top);
    expect(legal.map((c) => c.type).sort()).toEqual(['pair', 'straightFlush']);
  });
});
