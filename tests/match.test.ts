import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES, Rules } from '../src/engine/rules';
import { MatchState, newMatch, settleHand } from '../src/engine/match';

// Seats: 0 me, 1 right, 2 partner, 3 left. Team 0 = {0,2}, team 1 = {1,3}.
const at = (levels: [number, number], levelTeam: 0 | 1 | null, extra: Partial<MatchState> = {}): MatchState => ({
  ...newMatch(),
  levels,
  levelTeam,
  lastFinish: [0, 1, 2, 3],
  ...extra,
});
const settle = (m: MatchState, finish: number[], rules: Rules = DEFAULT_RULES) => settleHand(m, finish, rules);

describe('levelling', () => {
  it('+3 for 1st+2nd, +2 for 1st+3rd, +1 for 1st+4th', () => {
    expect(settle(newMatch(), [0, 2, 1, 3]).match.levels).toEqual([5, 2]);
    expect(settle(newMatch(), [0, 1, 2, 3]).match.levels).toEqual([4, 2]);
    expect(settle(newMatch(), [0, 1, 3, 2]).match.levels).toEqual([3, 2]);
    expect(settle(newMatch(), [3, 1, 0, 2]).match.levels).toEqual([2, 5]);
  });

  it('next hand is played at the level of the team that finished first', () => {
    const { match } = settle(at([7, 4], 0), [1, 0, 3, 2]);
    expect(match.levelTeam).toBe(1);
    expect(match.levels).toEqual([7, 6]);
  });

  it('levels cap at A (A must be played)', () => {
    const { match, result } = settle(at([13, 2], 0), [0, 2, 1, 3]);
    expect(match.levels[0]).toBe(14);
    expect(result.matchWon).toBeNull();
  });

  it('jump past A wins (house rule) needs a qualifying finish', () => {
    const rules = { ...DEFAULT_RULES, jumpPastAWins: true };
    expect(settle(at([13, 2], 0), [0, 2, 1, 3], rules).result.matchWon).toBe(0);
    expect(settle(at([11, 2], 0), [0, 2, 1, 3], rules).result.matchWon).toBeNull(); // lands exactly on A
    expect(settle(at([13, 2], 0), [0, 1, 3, 2], rules).result.matchWon).toBeNull(); // 1st+4th: not qualifying
  });

  it('with "A must be played" off, reaching A wins outright', () => {
    const rules = { ...DEFAULT_RULES, aMustBePlayed: false };
    expect(settle(at([12, 2], 0), [0, 2, 1, 3], rules).result.matchWon).toBe(0);
  });
});

describe('the A level', () => {
  it('win at A: one partner 1st and the other not last', () => {
    expect(settle(at([14, 5], 0), [0, 2, 1, 3]).result.matchWon).toBe(0);
    expect(settle(at([14, 5], 0), [2, 1, 0, 3]).result.matchWon).toBe(0);
  });

  it('1st + last at A is not a win, and counts as a strike', () => {
    const { match, result } = settle(at([14, 5], 0), [0, 1, 3, 2]);
    expect(result.matchWon).toBeNull();
    expect(match.levels[0]).toBe(14);
    expect(match.aStrikes[0]).toBe(1);
  });

  it('winning a hand played at the opponents’ level does not win the match', () => {
    const { match, result } = settle(at([14, 5], 1), [0, 2, 1, 3]);
    expect(result.matchWon).toBeNull();
    expect(match.levelTeam).toBe(0); // next hand is at our A
    expect(match.aStrikes).toEqual([0, 0]);
  });

  it('three strikes at A → back to 2', () => {
    let m = at([14, 5], 0);
    m = settle(m, [1, 3, 0, 2]).match; // lose at our A (opponents +3)
    expect(m.aStrikes[0]).toBe(1);
    m = { ...m, levelTeam: 0 };
    m = settle(m, [1, 0, 3, 2]).match;
    expect(m.aStrikes[0]).toBe(2);
    m = { ...m, levelTeam: 0 };
    const s = settle(m, [1, 0, 2, 3]);
    expect(s.match.levels[0]).toBe(2);
    expect(s.match.aStrikes[0]).toBe(0);
    expect(s.result.strikes[0]).toMatchObject({ team: 0, reset: true });
  });

  it('three strikes off: stay at A', () => {
    const rules = { ...DEFAULT_RULES, threeStrikes: false };
    let m = at([14, 5], 0, { aStrikes: [2, 0] });
    m = settle(m, [1, 0, 2, 3], rules).match;
    expect(m.levels[0]).toBe(14);
  });

  it('opponent climbing to A during our A hand is not a strike for them', () => {
    const { match } = settle(at([14, 12], 0), [1, 3, 0, 2]);
    expect(match.levels[1]).toBe(14);
    expect(match.aStrikes).toEqual([1, 0]);
  });
});
