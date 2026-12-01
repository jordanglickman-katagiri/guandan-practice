import { describe, expect, it } from 'vitest';
import { makeRng } from '../src/engine/cards';
import { DEFAULT_RULES } from '../src/engine/rules';
import { gainFor } from '../src/engine/match';
import { playMatch } from '../src/ai/runner';
import { simpleBot } from '../src/ai/simpleBot';

const bots = [simpleBot, simpleBot, simpleBot, simpleBot];

describe('full match flow (bots, default rules)', () => {
  it('every finished match is won at A with one partner 1st and the other not last', () => {
    const rng = makeRng(77);
    let finished = 0;
    for (let i = 0; i < 25; i++) {
      const { match, results } = playMatch(DEFAULT_RULES, bots, rng);
      for (let k = 0; k < results.length; k++) {
        const h = results[k];
        // Hand level = level of the previous hand's winning team.
        if (k === 0) expect(h.level).toBe(2);
        else expect(h.level).toBe(results[k - 1].levelsAfter[results[k - 1].winnerTeam]);
        expect(h.levelsAfter.every((l) => l >= 2 && l <= 14)).toBe(true);
        if (h.matchWon === null) continue;
        expect(k).toBe(results.length - 1);
        expect(h.level).toBe(14);
        expect(h.levelsBefore[h.winnerTeam]).toBe(14);
        expect(gainFor(h.finish)).toBeGreaterThanOrEqual(2);
      }
      if (match.winner !== null) finished++;
    }
    expect(finished).toBeGreaterThan(20);
  });

  it('house rules change the ending: jump past A, A not required', () => {
    const rng = makeRng(78);
    const quick = playMatch({ ...DEFAULT_RULES, aMustBePlayed: false }, bots, rng);
    const last = quick.results.at(-1)!;
    expect(quick.match.winner).not.toBeNull();
    expect(last.levelsBefore[last.winnerTeam] + last.gain).toBeGreaterThanOrEqual(14);
  });
});
