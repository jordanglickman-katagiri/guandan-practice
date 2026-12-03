import { describe, expect, it } from 'vitest';
import { makeRng } from '../src/engine/cards';
import { newMatch, settleHand } from '../src/engine/match';
import { DEFAULT_RULES } from '../src/engine/rules';
import { playRound } from '../src/ai/runner';
import { makeBot } from '../src/ai/expert';
import { reviewHand } from '../src/ai/review';

describe('hand review (turning points)', () => {
  it('replays the whole hand, projects every moment, and classifies turning points', () => {
    const bots = [makeBot('casual'), makeBot('strong'), makeBot('strong'), makeBot('strong')];
    const m = newMatch();
    const r = playRound(m, DEFAULT_RULES, bots, makeRng(31));
    const res = settleHand(m, r.finished, DEFAULT_RULES).result;
    const rv = reviewHand(r, res, DEFAULT_RULES, 7, 3);
    const actions = r.log.filter((e) => e.kind === 'play' || e.kind === 'pass').length;
    expect(rv.timeline).toHaveLength(actions + 1);
    expect(rv.timeline.every((p) => p.value >= -12 && p.value <= 12)).toBe(true);
    expect(rv.timeline[rv.timeline.length - 1].value).toBe(rv.finalValue);
    for (const t of rv.turningPoints) {
      if (t.kind === 'mistake') {
        expect(t.betterValue! - t.after).toBeGreaterThanOrEqual(0.75);
        expect(t.comparison).toBeDefined();
      }
      if (t.kind === 'good') expect(t.after - t.before).toBeGreaterThanOrEqual(1.5);
    }
    expect(rv.summary[0]).toMatch(/At the start of play/);
    // Deterministic: the same hand gives the same review.
    expect(reviewHand(r, res, DEFAULT_RULES, 7, 3).timeline.map((p) => p.value)).toEqual(rv.timeline.map((p) => p.value));
  });
});
