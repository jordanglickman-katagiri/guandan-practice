// Personal stats, kept in this browser's localStorage.
import { isBomb } from '../engine/combos';
import { HandResult } from '../engine/match';
import { GameEvent } from '../engine/round';
import { teamOf } from '../engine/rules';

export interface Stats {
  matchesWon: number;
  matchesLost: number;
  handsPlayed: number;
  handsWon: number;
  doubleWins: number;
  /** How often I finished 1st / 2nd / 3rd / last. */
  places: [number, number, number, number];
  bombsUsed: number;
  bombsWon: number;
  /** Coach-flagged mistakes per hand, oldest first (last 200 hands). */
  mistakesByHand: number[];
  /** Keys of hands already recorded (so a reload doesn't double count). */
  recorded: string[];
}

export const EMPTY_STATS: Stats = {
  matchesWon: 0, matchesLost: 0, handsPlayed: 0, handsWon: 0, doubleWins: 0,
  places: [0, 0, 0, 0], bombsUsed: 0, bombsWon: 0, mistakesByHand: [], recorded: [],
};

const KEY = 'guandan.stats.v1';

export function loadStats(): Stats {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...EMPTY_STATS, ...JSON.parse(raw) } : { ...EMPTY_STATS };
  } catch {
    return { ...EMPTY_STATS };
  }
}
export function saveStats(s: Stats) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable */
  }
}

/** My bombs this hand, and how many of them won their trick. */
export function bombOutcomes(log: GameEvent[], seat = 0): { used: number; won: number } {
  let used = 0;
  let won = 0;
  let lastPlay: { seat: number; bomb: boolean } | null = null;
  for (const e of log) {
    if (e.kind === 'play') {
      lastPlay = { seat: e.seat, bomb: isBomb(e.combo) };
      if (e.seat === seat && lastPlay.bomb) used++;
    } else if (e.kind === 'trickEnd') {
      if (lastPlay && lastPlay.seat === seat && lastPlay.bomb && e.winner === seat) won++;
      lastPlay = null;
    }
  }
  // Hand ended on my bomb (no trickEnd after it).
  if (lastPlay && lastPlay.seat === seat && lastPlay.bomb) won++;
  return { used, won };
}

export function recordHand(s: Stats, key: string, res: HandResult, log: GameEvent[], mistakes: number): Stats {
  if (s.recorded.includes(key)) return s;
  const me = 0;
  const place = res.finish.indexOf(me);
  const won = res.winnerTeam === teamOf(me);
  const b = bombOutcomes(log, me);
  const places = [...s.places] as Stats['places'];
  places[place]++;
  return {
    ...s,
    handsPlayed: s.handsPlayed + 1,
    handsWon: s.handsWon + (won ? 1 : 0),
    doubleWins: s.doubleWins + (won && res.gain === 3 ? 1 : 0),
    places,
    bombsUsed: s.bombsUsed + b.used,
    bombsWon: s.bombsWon + b.won,
    matchesWon: s.matchesWon + (res.matchWon === teamOf(me) ? 1 : 0),
    matchesLost: s.matchesLost + (res.matchWon !== null && res.matchWon !== teamOf(me) ? 1 : 0),
    mistakesByHand: [...s.mistakesByHand, mistakes].slice(-200),
    recorded: [...s.recorded, key].slice(-400),
  };
}
