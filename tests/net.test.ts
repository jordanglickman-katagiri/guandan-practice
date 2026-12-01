import { describe, expect, it } from 'vitest';
import { makeRng } from '../src/engine/cards';
import { newMatch, settleHand } from '../src/engine/match';
import { startRound } from '../src/engine/round';
import { DEFAULT_RULES, teamOf } from '../src/engine/rules';
import { botStep } from '../src/ai/runner';
import { simpleBot } from '../src/ai/simpleBot';
import { redact, rotate, rotateNames, viewFor } from '../src/net/view';
import type { GameState } from '../src/ui/useGame';

function midGame(seed: number, steps: number): GameState {
  const rng = makeRng(seed);
  let match = newMatch();
  // One finished hand so the next has tribute and history.
  let r = startRound(match, DEFAULT_RULES, rng);
  const bots = [simpleBot, simpleBot, simpleBot, simpleBot];
  while (r.phase !== 'over') r = botStep(r, match, DEFAULT_RULES, bots, rng);
  match = settleHand(match, r.finished, DEFAULT_RULES).match;
  r = startRound(match, DEFAULT_RULES, rng);
  for (let i = 0; i < steps && r.phase !== 'over'; i++) r = botStep(r, match, DEFAULT_RULES, bots, rng);
  return { match, round: r, result: null, rules: DEFAULT_RULES, id: 'x' };
}

describe('networked views', () => {
  it('rotating by s then by 4−s gives back the original', () => {
    const g = midGame(3, 25);
    for (const s of [1, 2, 3]) expect(rotate(rotate(g, s), (4 - s) % 4)).toEqual(g);
  });

  it('the viewer is at the bottom and keeps their own cards', () => {
    const g = midGame(4, 20);
    for (const s of [0, 1, 2, 3]) {
      const v = viewFor(g, s);
      expect(v.round.hands[0].map((c) => c.id)).toEqual(g.round.hands[s].map((c) => c.id));
      expect(v.round.turn).toBe((g.round.turn - s + 4) % 4);
      // Partner is still opposite.
      expect(v.round.hands[2].length).toBe(g.round.hands[(s + 2) % 4].length);
      // "Us" in the rotated view is the viewer's real team.
      expect(v.match.levels[0]).toBe(g.match.levels[teamOf(s)]);
    }
  });

  it('no hidden card reaches another player', () => {
    const g = midGame(5, 30);
    for (const s of [0, 1, 2, 3]) {
      const v = redact(g, s);
      const json = JSON.stringify(v.round.hands.filter((_, i) => i !== s)) + JSON.stringify(v.round.dealt.filter((_, i) => i !== s));
      for (const o of [0, 1, 2, 3].filter((x) => x !== s)) {
        for (const c of g.round.hands[o]) expect(json.includes(`"id":${c.id},`)).toBe(false);
      }
      // Tribute cards are visible only to the giver and receiver.
      for (const t of v.round.tribute?.transfers ?? []) {
        if (t.from !== s && t.to !== s) expect(t.card.rank).toBe(0);
      }
    }
  });

  it('names rotate with the seats', () => {
    expect(rotateNames(['Ann', 'Bo', 'Cy', 'Di'], 1)).toEqual(['Bo', 'Cy', 'Di', 'Ann']);
  });
});
