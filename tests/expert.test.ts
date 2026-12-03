import { describe, expect, it } from 'vitest';
import { Card, DECK, makeRng, shuffle } from '../src/engine/cards';
import { analyze, isBomb } from '../src/engine/combos';
import { newMatch } from '../src/engine/match';
import { GameEvent, RoundState, startRound } from '../src/engine/round';
import { DEFAULT_RULES } from '../src/engine/rules';
import { makeView } from '../src/engine/view';
import { decide, makeBot, rankMoves } from '../src/ai/expert';
import { planHand } from '../src/ai/plan';
import { cards } from './helpers';
import { compareMoves } from '../src/ai/compare';
import { playMatch } from '../src/ai/runner';

/**
 * Build a mid-hand position: my hand (seat 0), other hands' sizes filled with
 * random remaining cards, a current top play, and some history.
 */
function position(opts: {
  mine: string;
  counts: [number, number, number];
  top?: { seat: number; spec: string };
  level?: number;
  finished?: number[];
  history?: GameEvent[];
}): RoundState {
  const level = opts.level ?? 2;
  const mine = cards(opts.mine);
  const topCards = opts.top ? cards(opts.top.spec).map((c) => DECK.find((d) => d.rank === c.rank && d.suit === c.suit && !mine.some((m) => m.id === d.id))!) : [];
  const used = new Set([...mine, ...topCards].map((c) => c.id));
  const rest = shuffle(DECK.filter((c) => !used.has(c.id)), makeRng(4));
  const hands: Card[][] = [mine, [], [], []];
  let i = 0;
  for (let s = 1; s <= 3; s++) {
    hands[s] = rest.slice(i, i + opts.counts[s - 1]);
    i += opts.counts[s - 1];
  }
  const log: GameEvent[] = [...(opts.history ?? [])];
  // Pad the log with "played" cards so counts are derivable (27 each).
  const pad = rest.slice(i);
  let p = 0;
  for (let s = 0; s < 4; s++) {
    const n = 27 - hands[s].length - (opts.top?.seat === s ? topCards.length : 0);
    for (let j = 0; j < n; j++) {
      const c = pad[p++] ?? DECK[0];
      log.push({ kind: 'play', seat: s, combo: analyze([c], level)[0] });
    }
  }
  log.push({ kind: 'trickEnd', winner: 0, leader: 0, inherited: false });
  let lastPlay = null;
  if (opts.top) {
    const combo = analyze(topCards, level).sort((a, b) => b.size - a.size)[0];
    log.push({ kind: 'play', seat: opts.top.seat, combo });
    lastPlay = { seat: opts.top.seat, combo };
  }
  return {
    level, levelTeam: 0, phase: 'play', hands, dealt: hands, flip: null, tribute: null,
    turn: 0, lastPlay, passesInRow: 0, finished: opts.finished ?? [], log,
  };
}
const view = (r: RoundState) => makeView(r, newMatch(), DEFAULT_RULES, 0);

describe('hand planning', () => {
  it('keeps bombs and finds straights', () => {
    const p = planHand(cards('3S 4D 5C 6S 7D 9S 9D 9C 9H KS KD'), 2);
    expect(p.groups.some((g) => g.type === 'straight')).toBe(true);
    expect(p.groups.some((g) => g.type === 'bomb' && g.rank === 9)).toBe(true);
    expect(p.plays).toBe(3);
  });

  it('uses a wild to complete a straight instead of leaving it single', () => {
    // Level 2: 2♥ is wild. 3-4-_-6-7 + wild = straight.
    const p = planHand(cards('3S 4D 6C 7S 2H'), 2);
    expect(p.plays).toBe(1);
    expect(p.groups[0].type).toBe('straight');
  });
});

describe('expert principles', () => {
  it("doesn't beat partner's play in a normal position", () => {
    const r = position({ mine: '5S 5D 9C 9D JS QH KD AS 3C 4C', counts: [14, 12, 14], top: { seat: 2, spec: '8S' } });
    const d = decide(view(r), 'strong', makeRng(1));
    expect(d.combo).toBeNull();
  });

  it('passes on partner’s last cards so the lead is inherited (接风)', () => {
    // Right opponent and partner are out; left opponent already passed on partner's last card.
    const r = position({
      mine: '5S 5D 9C 9D JS QH KD AS',
      counts: [0, 0, 14],
      top: { seat: 2, spec: '8S' },
      finished: [1, 2],
    });
    r.log.push({ kind: 'pass', seat: 3 });
    r.passesInRow = 1;
    expect(decide(view(r), 'expert', makeRng(1), 1e9, 60).combo).toBeNull();
  });

  it('bombs an opponent who is about to go out', () => {
    const r = position({ mine: '7S 7D 7C 7H 3S 4D 9C JD', counts: [2, 12, 13], top: { seat: 1, spec: 'AS AD' } });
    // Partner and the other opponent already passed: only I can stop them now.
    r.log.push({ kind: 'pass', seat: 2 }, { kind: 'pass', seat: 3 });
    r.passesInRow = 2;
    const d = decide(view(r), 'expert', makeRng(2), 1e9, 60);
    expect(d.combo && isBomb(d.combo)).toBe(true);
  });

  it("doesn't bomb a cheap trick early when opponents have many cards", () => {
    const r = position({
      mine: '7S 7D 7C 7H 3S 4D 5C 9C JD QS KS 2S 6D 8D 10C 10D JS QD KD AD 3D 4S',
      counts: [25, 24, 25],
      top: { seat: 1, spec: 'AS' },
    });
    const d = decide(view(r), 'expert', makeRng(3), 1e9, 60);
    expect(d.combo === null || !isBomb(d.combo)).toBe(true);
  });

  it('uses the smallest sufficient bomb', () => {
    const r = position({ mine: '7S 7D 7C 7H 9S 9D 9C 9H 9S 3D', counts: [3, 12, 13], top: { seat: 1, spec: 'AS AD AC' } });
    const moves = rankMoves(view(r), 'strong');
    const bombs = moves.filter((m) => m.combo && isBomb(m.combo));
    expect(bombs[0].combo!.size).toBe(4);
    expect(bombs[0].combo!.rank).toBe(7);
  });

  it('feeds a partner who has one card left', () => {
    const r = position({ mine: '3S 9D 9C KS KD AS AD 6C 6D', counts: [12, 1, 13] });
    const d = decide(view(r), 'strong', makeRng(5));
    expect(d.combo?.type).toBe('single');
    expect(d.combo!.key).toBeLessThan(9);
  });

  it('avoids leading a single when the next opponent has one card', () => {
    const r = position({ mine: '3S 9D 9C KS KD 6C 6D 8S', counts: [1, 12, 13] });
    const v = view(r);
    const d = decide(v, 'strong', makeRng(6));
    expect(d.combo?.type).not.toBe('single');
  });
});

describe('compare my idea with the expert', () => {
  it('explains why not to beat your partner, with the principle behind it', () => {
    const r = position({ mine: '5S 5D 9C 9D JS QH KD AS 3C 4C', counts: [14, 12, 14], top: { seat: 2, spec: '8S' } });
    const v = view(r);
    const mine = analyze([v.hand.find((c) => c.rank === 14)!], v.level)[0]; // overtake with an A
    const d = decide(v, 'expert', makeRng(4), 1e9, 30, { include: mine, force: true });
    const cmp = compareMoves(d, mine, v);
    expect(cmp.same).toBe(false);
    expect(cmp.expert).toMatch(/Pass/);
    const partner = cmp.factors.find((f) => f.topic === 'Your partner')!;
    expect(partner.you).toMatch(/takes the trick from your partner/);
    expect(partner.favours).toBe('expert');
    expect(partner.principle).toMatch(/partner/);
    expect(d.alternatives.some((a) => a.combo?.cards[0].id === mine.cards[0].id)).toBe(true);
  });
});

describe('one expert decision per turn', () => {
  it('Compare keeps the expert move that was already decided, whatever I select', () => {
    for (const seed of [41, 42, 43]) {
      const match = newMatch();
      const r = startRound(match, DEFAULT_RULES, makeRng(seed));
      const v = makeView(r, match, DEFAULT_RULES, r.turn);
      const decided = decide(v, 'expert', makeRng(1), 1e9, 30);
      // Compare a different idea, with different random deals.
      const mine = analyze([v.hand[v.hand.length - 1]], v.level)[0];
      const cmp = decide(v, 'expert', makeRng(999), 1e9, 30, { include: mine, force: true, pin: decided.combo, hasPin: true });
      const ids = (c: typeof decided.combo) => (c ? c.cards.map((x) => x.id).sort().join() : 'pass');
      expect(ids(cmp.combo)).toBe(ids(decided.combo));
    }
  });
});

describe('regressions from real games', () => {
  it("doesn't break a bomb to play a single when a loose single works (level 10, partner has 6)", () => {
    const r = position({
      mine: '10H 10H 10S 10C 10D AH AD QS QH QH QC 8H 8H 8C 7S 7D 4C 3S 3C 3D 2S 2H 2C 2C 2D KC',
      counts: [15, 6, 14],
      top: { seat: 3, spec: '9S' },
      level: 10,
    });
    const d = decide(view(r), 'expert', makeRng(1), 1e9, 150);
    expect(d.combo?.type).toBe('single');
    expect(d.combo?.rank).toBe(13); // the loose K, not a Q from the bomb
    const q = rankMoves(view(r), 'expert').find((m) => m.combo?.type === 'single' && m.combo.rank === 12)!;
    expect(q.reason).toMatch(/Breaks up your 4-card bomb of Qs/);
  });
});

describe('card choice and honest wording', () => {
  it('plays the loose K♦, not the K♠ from a straight flush', () => {
    const r = position({ mine: '9S 10S JS QS KS KD 4C 4D 6H', counts: [20, 20, 20], top: { seat: 3, spec: 'QD' } });
    const moves = rankMoves(view(r), 'expert');
    const k = moves.find((m) => m.combo?.type === 'single' && m.combo.rank === 13)!;
    expect(k.combo!.cards[0].suit).toBe('D');
  });

  it("doesn't claim an early single K wins the trick (aces, level cards and jokers are still out)", () => {
    const r = position({ mine: '3S 5D 7C 9S 9D JC KD 4H 6H 8C', counts: [25, 25, 25], top: { seat: 3, spec: '10C' } });
    const moves = rankMoves(view(r), 'expert');
    const k = moves.find((m) => m.combo?.type === 'single' && m.combo.rank === 13)!;
    expect(k.reason).not.toMatch(/win the trick/i);
    expect(k.reason).toMatch(/may be beaten|can still be beaten/);
  });
});

describe('partnership', () => {
  it("takes partner's low lead (送牌) when I'm the much stronger hand", () => {
    // Partner (12 cards) led a low single; my hand is short and clean: pair, full house, loose 9.
    const r = position({ mine: '9S KS KD 7S 7D 7C 4S 4D', counts: [13, 12, 14], top: { seat: 2, spec: '3S' } });
    const d = decide(view(r), 'strong', makeRng(3));
    expect(d.combo).not.toBeNull();
    expect(d.combo!.type).toBe('single');
    expect(d.reason).toMatch(/hand you the lead/);
  });

  it('still lets a partner with few cards keep the lead', () => {
    const r = position({ mine: '9S KS KD 7S 7D 7C 4S 4D', counts: [13, 5, 14], top: { seat: 2, spec: '3S' } });
    expect(decide(view(r), 'strong', makeRng(3)).combo).toBeNull();
  });

  it('explains what is still out', () => {
    const r = position({ mine: '9S KS KD 7S 7D 7C 4S 4D', counts: [13, 12, 14], top: { seat: 1, spec: '3S' } });
    const d = decide(view(r), 'strong', makeRng(3));
    expect(d.facts.some((f) => /My controls:/.test(f))).toBe(true);
    expect(d.facts.some((f) => /still out that could beat|Nothing still out/.test(f))).toBe(true);
  });
});

describe('reading the table', () => {
  it('after a low full house goes unbeaten, leads another full house', () => {
    // Level 9. I led 222+33; all three passed; the lead is mine again.
    const fh = cards('2S 2D 2C 3S 3D');
    const r = position({
      mine: '5S 5D 5C 6S 6D 4H 8S 8D 10C JD QS KC',
      counts: [20, 21, 20],
      level: 9,
      history: [
        { kind: 'play', seat: 0, combo: analyze(fh, 9)[0] },
        { kind: 'pass', seat: 1 },
        { kind: 'pass', seat: 2 },
        { kind: 'pass', seat: 3 },
        { kind: 'trickEnd', winner: 0, leader: 0, inherited: false },
      ],
    });
    const v = view(r);
    const d = decide(v, 'strong', makeRng(7));
    expect(d.combo?.type).toBe('fullHouse');
    expect(d.reason).toMatch(/can.t beat|passed on this type/);
  });
});

describe('double-win defence', () => {
  it('when an opponent is out first, avoids leading a low single the runner can beat', () => {
    // Right opp (seat 1) finished 1st; left opp (seat 3) is the runner with 3 cards.
    const r = position({ mine: '3S 5D 5C 9S 9D JC JD QS KD AS', counts: [0, 12, 3], finished: [1] });
    const d = decide(view(r), 'strong', makeRng(11));
    const lowSingle = d.combo?.type === 'single' && d.combo.key < 12;
    expect(lowSingle).toBe(false);
  });
});

describe('expert never cheats (with search)', () => {
  it('identical decisions across reshuffled hidden hands, including Monte Carlo positions', () => {
    let searched = 0;
    for (const seed of [31, 32, 33, 34, 35, 36]) {
      // Low card counts force the Monte Carlo search to run.
      const r = position({ mine: '3S 5D 5C 9S 9D JC KD AS', counts: [6, 9, 7], top: { seat: 1, spec: '7S' } });
      const others = [1, 2, 3];
      const pool = shuffle(others.flatMap((x) => r.hands[x]), makeRng(seed));
      const r2: RoundState = { ...r, hands: [...r.hands] };
      let i = 0;
      for (const x of others) {
        r2.hands[x] = pool.slice(i, i + r.hands[x].length);
        i += r.hands[x].length;
      }
      const a = decide(view(r), 'expert', makeRng(seed), 1e9, 30);
      const b = decide(view(r2), 'expert', makeRng(seed), 1e9, 30);
      if (a.searched) searched++;
      expect(b.combo?.cards.map((c) => c.id)).toEqual(a.combo?.cards.map((c) => c.id));
      expect(b.alternatives.map((x) => x.value)).toEqual(a.alternatives.map((x) => x.value));
    }
    expect(searched).toBeGreaterThan(0);
  });
});

describe('expert never cheats', () => {
  it('decision is identical when hidden hands are reshuffled', () => {
    const match = newMatch();
    const r = startRound(match, DEFAULT_RULES, makeRng(21));
    const seat = r.turn;
    const others = [0, 1, 2, 3].filter((s) => s !== seat);
    const pool = shuffle(others.flatMap((s) => r.hands[s]), makeRng(8));
    const r2: RoundState = { ...r, hands: [...r.hands] };
    let i = 0;
    for (const s of others) {
      r2.hands[s] = pool.slice(i, i + r.hands[s].length);
      i += r.hands[s].length;
    }
    // Fixed amount of search (not time-limited) so CPU load can't change the result.
    const bot = makeBot('expert', 1e9, 40);
    const a = bot.play(makeView(r, match, DEFAULT_RULES, seat), makeRng(3));
    const b = bot.play(makeView(r2, match, DEFAULT_RULES, seat), makeRng(3));
    expect(b).toEqual(a);
  });
});

describe('strength', () => {
  it('Expert beats Casual clearly (seats swapped each match)', () => {
    const expert = makeBot('expert', 40);
    const casual = makeBot('casual');
    let expertHands = 0;
    let total = 0;
    for (let m = 0; total < 60; m++) {
      const team = m % 2;
      const bots = [0, 1, 2, 3].map((s) => (s % 2 === team ? expert : casual));
      const { results } = playMatch(DEFAULT_RULES, bots, makeRng(500 + m), 60 - total);
      for (const r of results) if (r.winnerTeam === team) expertHands++;
      total += results.length;
    }
    console.log(`Expert won ${expertHands}/${total} hands vs Casual`);
    expect(expertHands / total).toBeGreaterThan(0.6);
  });
});
