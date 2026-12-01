import { describe, expect, it } from 'vitest';
import { Card, DECK, makeRng, shuffle } from '../src/engine/cards';
import { analyze } from '../src/engine/combos';
import { newMatch, settleHand } from '../src/engine/match';
import { RoundState, applyAction, playAction, startRound } from '../src/engine/round';
import { DEFAULT_RULES } from '../src/engine/rules';
import { makeView } from '../src/engine/view';
import { botStep, playMatch } from '../src/ai/runner';
import { simpleBot } from '../src/ai/simpleBot';
import { makeBot } from '../src/ai/expert';
import { cards } from './helpers';

function round(hands: Card[][], turn: number, level = 2): RoundState {
  return {
    level, levelTeam: null, phase: 'play', hands, dealt: hands, flip: null, tribute: null,
    turn, lastPlay: null, passesInRow: 0, finished: [], log: [],
  };
}
function split(specs: string[]): Card[][] {
  const all = cards(specs.join(' '));
  let i = 0;
  return specs.map((s) => {
    const n = s.split(' ').length;
    const h = all.slice(i, i + n);
    i += n;
    return h;
  });
}
const play = (r: RoundState, seat: number, ids: Card[], level = 2) => applyAction(r, seat, playAction(analyze(ids, level)[0]));
const pass = (r: RoundState, seat: number) => applyAction(r, seat, { type: 'pass' });

describe('turn flow', () => {
  it('play goes counterclockwise 0 → 1 → 2 → 3; three passes return the lead', () => {
    let r = round(split(['5S 9S', '3S 4S', '6S 7D', '8S 9D']), 0);
    r = play(r, 0, [r.hands[0][0]]);
    expect(r.turn).toBe(1);
    r = pass(r, 1);
    expect(r.turn).toBe(2);
    r = pass(r, 2);
    r = pass(r, 3);
    expect(r.turn).toBe(0);
    expect(r.lastPlay).toBeNull();
    expect(r.log.at(-1)).toMatchObject({ kind: 'trickEnd', winner: 0, leader: 0, inherited: false });
  });

  it('cannot pass when leading; cannot play cards you do not hold or that do not beat', () => {
    const r = round(split(['5S 9S', '3S 4S', '6S 7D', '8S 9D']), 0);
    expect(() => pass(r, 0)).toThrow();
    expect(() => play(r, 1, [r.hands[1][0]])).toThrow(); // not their turn
    const r2 = play(r, 0, [r.hands[0][0]]); // 5
    expect(() => play(r2, 1, [r2.hands[1][0]])).toThrow(/beat/); // 3 < 5
  });

  it('接风 inherit the lead: last cards + three passes → partner leads', () => {
    let r = round(split(['5S', '3S 4S', '6S 7D', '8S 9D']), 0);
    r = play(r, 0, r.hands[0]);
    expect(r.finished).toEqual([0]);
    r = pass(r, 1);
    r = pass(r, 2);
    r = pass(r, 3);
    expect(r.log.at(-1)).toMatchObject({ kind: 'trickEnd', winner: 0, leader: 2, inherited: true });
    expect(r.turn).toBe(2);
  });

  it('no inheritance when an opponent beats the last cards', () => {
    let r = round(split(['5S', '3S 7S', '6S 7D', '8S 9D']), 0);
    r = play(r, 0, r.hands[0]);
    r = play(r, 1, [r.hands[1][1]]); // 7 beats 5
    r = pass(r, 2);
    r = pass(r, 3);
    expect(r.turn).toBe(1);
    expect(r.log.at(-1)).toMatchObject({ winner: 1, leader: 1, inherited: false });
  });

  it('out players are skipped', () => {
    let r = round(split(['5S', '3S 7S', '6S 8D', '8S 9D QS']), 0);
    r = play(r, 0, r.hands[0]); // seat 0 out
    r = play(r, 1, [r.hands[1][1]]); // 7
    r = play(r, 2, [r.hands[2][1]]); // 8
    r = pass(r, 3);
    expect(r.turn).toBe(1); // seat 0 skipped
    r = pass(r, 1);
    expect(r.turn).toBe(2);
    expect(r.lastPlay).toBeNull();
  });

  it('hand ends when both partners are out (double win)', () => {
    let r = round(split(['5S', '3S 4S', '6S', '8S 9D']), 0);
    r = play(r, 0, r.hands[0]); // 5, out 1st
    r = pass(r, 1);
    r = play(r, 2, r.hands[2]); // 6, out 2nd
    expect(r.phase).toBe('over');
    expect(r.finished.slice(0, 2)).toEqual([0, 2]);
    expect(r.finished).toHaveLength(4);
  });
});

describe('information rules (no cheating)', () => {
  it('a PlayerView contains only own cards plus public plays', () => {
    const rng = makeRng(11);
    const match = newMatch();
    let r = startRound(match, DEFAULT_RULES, rng);
    const bots = [simpleBot, simpleBot, simpleBot, simpleBot];
    for (let i = 0; i < 40 && r.phase !== 'over'; i++) r = botStep(r, match, DEFAULT_RULES, bots, rng);
    for (let seat = 0; seat < 4; seat++) {
      const v = makeView(r, match, DEFAULT_RULES, seat);
      const visible = new Set<number>(v.hand.map((c) => c.id));
      for (const e of v.log) if (e.kind === 'play') e.combo.cards.forEach((c) => visible.add(c.id));
      const json = JSON.stringify(v);
      for (let other = 0; other < 4; other++) {
        if (other === seat) continue;
        for (const c of r.hands[other]) {
          // Any hidden card id appearing in the view would be a leak.
          expect(visible.has(c.id)).toBe(false);
          expect(json.includes(`"id":${c.id},`)).toBe(false);
        }
      }
    }
  });

  it('bot decisions do not change when hidden hands are reshuffled', () => {
    const rng = makeRng(5);
    const match = newMatch();
    const r = startRound(match, DEFAULT_RULES, rng);
    const seat = r.turn;
    const others = [0, 1, 2, 3].filter((s) => s !== seat);
    const hidden = shuffle(others.flatMap((s) => r.hands[s]), makeRng(99));
    const scrambled: RoundState = { ...r, hands: [...r.hands] };
    let i = 0;
    for (const s of others) {
      scrambled.hands[s] = hidden.slice(i, i + r.hands[s].length);
      i += r.hands[s].length;
    }
    const a = simpleBot.play(makeView(r, match, DEFAULT_RULES, seat), makeRng(1));
    const b = simpleBot.play(makeView(scrambled, match, DEFAULT_RULES, seat), makeRng(1));
    expect(b).toEqual(a);
  });

  it('realistic counts hide exact numbers above 10', () => {
    const match = newMatch();
    const r = startRound(match, DEFAULT_RULES, makeRng(3));
    expect(makeView(r, match, DEFAULT_RULES, 0).counts).toEqual([null, null, null, null]);
    expect(makeView(r, match, { ...DEFAULT_RULES, realisticCounts: false }, 0).counts).toEqual([27, 27, 27, 27]);
  });
});

describe('simulation', () => {
  it('2,000 bot hands (full matches with tribute) without crashes or illegal moves', () => {
    const rng = makeRng(2026);
    const strong = makeBot('strong');
    const casual = makeBot('casual');
    const bots = [strong, casual, strong, casual];
    let hands = 0;
    let matches = 0;
    const kinds: Record<string, number> = {};
    while (hands < 2000) {
      const { match, results } = playMatch(DEFAULT_RULES, bots, rng, 2000 - hands);
      hands += results.length;
      if (match.winner !== null) matches++;
      for (const res of results) {
        expect(new Set(res.finish).size).toBe(4);
      }
    }
    // Every card is conserved through a full hand with tribute.
    let m = newMatch();
    m = settleHand(m, [0, 2, 1, 3], DEFAULT_RULES).match;
    let r = startRound(m, DEFAULT_RULES, rng);
    kinds[r.tribute!.kind] = 1;
    while (r.phase !== 'over') {
      r = botStep(r, m, DEFAULT_RULES, bots, rng);
      const played = r.log.filter((e) => e.kind === 'play').reduce((a, e) => a + (e.kind === 'play' ? e.combo.size : 0), 0);
      expect(r.hands.reduce((a, h) => a + h.length, 0) + played).toBe(108);
    }
    expect(hands).toBe(2000);
    expect(matches).toBeGreaterThan(5);
    console.log(`simulated ${hands} hands, ${matches} complete matches`);
  });
});

// Sanity: the deck really is 108 cards with 4 jokers.
it('deck', () => {
  expect(DECK).toHaveLength(108);
  expect(DECK.filter((c) => c.rank >= 15)).toHaveLength(4);
});
