// Levels (级), scoring and the A-level winning condition.

import { ACE } from './cards';
import { Rules, partnerOf, teamOf } from './rules';

export interface HandResult {
  handNumber: number;
  level: number;
  levelTeam: 0 | 1 | null;
  finish: number[];
  winnerTeam: 0 | 1;
  /** 3 double win, 2 for 1st+3rd, 1 for 1st+4th. */
  gain: number;
  levelsBefore: [number, number];
  levelsAfter: [number, number];
  /** Team that won the match on this hand, if any. */
  matchWon: 0 | 1 | null;
  /** A-level failures recorded this hand. */
  strikes: { team: 0 | 1; count: number; reset: boolean }[];
}

export interface MatchState {
  levels: [number, number];
  /** Team whose level is played next hand (null before the first hand = level 2). */
  levelTeam: 0 | 1 | null;
  aStrikes: [number, number];
  handNumber: number;
  lastFinish: number[] | null;
  winner: 0 | 1 | null;
  history: HandResult[];
}

export function newMatch(): MatchState {
  return { levels: [2, 2], levelTeam: null, aStrikes: [0, 0], handNumber: 0, lastFinish: null, winner: null, history: [] };
}

export const handLevel = (m: MatchState) => (m.levelTeam === null ? 2 : m.levels[m.levelTeam]);

/** Place (1..4) of the winner's partner → levels gained. */
export function gainFor(finish: number[]): number {
  const partnerPlace = finish.indexOf(partnerOf(finish[0])) + 1;
  return partnerPlace === 2 ? 3 : partnerPlace === 3 ? 2 : 1;
}

/** Apply a finished hand to the match. Pure. */
export function settleHand(m: MatchState, finish: number[], rules: Rules): { match: MatchState; result: HandResult } {
  const level = handLevel(m);
  const W = teamOf(finish[0]);
  const gain = gainFor(finish);
  const qualifying = gain >= 2; // partner not last
  const levels: [number, number] = [...m.levels];
  const strikes: [number, number] = [...m.aStrikes];
  let winner: 0 | 1 | null = null;
  const strikeLog: HandResult['strikes'] = [];

  // A hand "played at a team's A level": the hand is at A and that team's level is A.
  const atA = (team: 0 | 1) => level === ACE && m.levels[team] === ACE;

  if (atA(W) && qualifying) {
    winner = W;
  } else if (levels[W] !== ACE) {
    const target = levels[W] + gain;
    if (!rules.aMustBePlayed && target >= ACE) winner = W;
    else if (target > ACE && rules.jumpPastAWins && qualifying) winner = W;
    levels[W] = Math.min(target, ACE);
  }

  if (winner === null) {
    for (const team of [0, 1] as const) {
      if (!atA(team)) continue;
      strikes[team] += 1;
      let reset = false;
      if (rules.threeStrikes && strikes[team] >= 3) {
        levels[team] = 2;
        strikes[team] = 0;
        reset = true;
      }
      strikeLog.push({ team, count: reset ? 3 : strikes[team], reset });
    }
  }

  const result: HandResult = {
    handNumber: m.handNumber + 1,
    level,
    levelTeam: m.levelTeam,
    finish,
    winnerTeam: W,
    gain,
    levelsBefore: [...m.levels],
    levelsAfter: levels,
    matchWon: winner,
    strikes: strikeLog,
  };
  return {
    match: {
      levels,
      levelTeam: W,
      aStrikes: strikes,
      handNumber: m.handNumber + 1,
      lastFinish: finish,
      winner,
      history: [...m.history, result],
    },
    result,
  };
}
