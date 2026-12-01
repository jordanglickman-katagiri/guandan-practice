// Game controller: holds match + round state, runs bot turns with human-like delays,
// and exposes the human player's actions. All rules live in the engine.

import { useCallback, useEffect, useRef, useState } from 'react';
import { Rng, makeRng } from '../engine/cards';
import { Combo, isBomb } from '../engine/combos';
import { HandResult, MatchState, newMatch, settleHand } from '../engine/match';
import { RoundState, applyAction, giveReturn, giveTribute, playAction, startRound } from '../engine/round';
import { Rules } from '../engine/rules';
import { makeView } from '../engine/view';
import { Bot, simpleBot } from '../ai/simpleBot';
import { Settings } from './settings';

export const HUMAN = 0;

export interface GameState {
  match: MatchState;
  round: RoundState;
  /** Set when the hand is over: the result and the match after settling. */
  result: { result: HandResult; next: MatchState } | null;
  rules: Rules;
}

const SAVE_KEY = 'guandan.game.v1';

/** Restore an in-progress match (closing the tab doesn't lose it). */
function loadGame(): GameState | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const g = JSON.parse(raw) as GameState;
    if (!g?.match?.levels || !g?.round?.hands || g.round.hands.length !== 4) return null;
    const total = g.round.hands.reduce((a, h) => a + h.length, 0);
    if (total > 108) return null;
    return g;
  } catch {
    return null;
  }
}

function saveGame(g: GameState) {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(g));
  } catch {
    /* storage unavailable: the match just won't survive a reload */
  }
}

function freshGame(rules: Rules, rng: Rng): GameState {
  const match = newMatch();
  return { match, round: startRound(match, rules, rng), result: null, rules };
}

/** Who must act now (tribute/return/play)? Bots act before the human in tribute phases. */
export function actor(r: RoundState): number | null {
  if (r.phase === 'tribute') {
    const pend = r.tribute!.tributors.filter((s) => !r.tribute!.chosen[s]);
    return pend.find((s) => s !== HUMAN) ?? pend[0] ?? null;
  }
  if (r.phase === 'return') {
    const pend = r.tribute!.pendingReturns.map((p) => p.from);
    return pend.find((s) => s !== HUMAN) ?? pend[0] ?? null;
  }
  if (r.phase === 'play') return r.turn;
  return null;
}

const BOTS: Bot[] = [simpleBot, simpleBot, simpleBot, simpleBot];

function finish(g: GameState): GameState {
  if (g.round.phase !== 'over' || g.result) return g;
  const s = settleHand(g.match, g.round.finished, g.rules);
  return { ...g, result: { result: s.result, next: s.match } };
}

export function useGame(settings: Settings) {
  const rngRef = useRef<Rng>(makeRng(Date.now() % 2 ** 31));
  const [g, setG] = useState<GameState>(() => loadGame() ?? freshGame(settings.rules, rngRef.current));
  useEffect(() => saveGame(g), [g]);
  const [error, setError] = useState<string | null>(null);
  /** Pause bots briefly (e.g. while the first-lead flip is shown). */
  const [holdUntil, setHoldUntil] = useState(() => Date.now() + 2200);

  // Rules changes apply from the next hand.
  const rulesRef = useRef(settings.rules);
  rulesRef.current = settings.rules;

  useEffect(() => {
    const r = g.round;
    const who = actor(r);
    if (who === null || who === HUMAN || g.result) return;
    const speed = { slow: 1.6, normal: 1, fast: 0.45 }[settings.botSpeed];
    const rng = rngRef.current;
    let base = r.phase === 'play' ? 600 + rng() * 900 : 500;
    if (r.lastPlay && isBomb(r.lastPlay.combo)) base += 400;
    const wait = Math.max(0, holdUntil - Date.now()) + base * speed;
    const t = setTimeout(() => {
      setG((prev) => {
        if (prev !== g) return prev;
        const bot = BOTS[who];
        const view = makeView(prev.round, prev.match, prev.rules, who);
        let round: RoundState;
        if (prev.round.phase === 'tribute') round = giveTribute(prev.round, who, bot.tribute(view, rng));
        else if (prev.round.phase === 'return') round = giveReturn(prev.round, who, bot.giveBack(view, rng));
        else round = applyAction(prev.round, who, bot.play(view, rng));
        return finish({ ...prev, round });
      });
    }, wait);
    return () => clearTimeout(t);
  }, [g, holdUntil, settings.botSpeed]);

  /** Pause bots for a moment (animations). */
  const hold = useCallback((ms: number) => setHoldUntil((h) => Math.max(h, Date.now() + ms)), []);

  const guard = useCallback((fn: (prev: GameState) => GameState) => {
    setG((prev) => {
      try {
        const next = fn(prev);
        setError(null);
        return finish(next);
      } catch (e) {
        setError((e as Error).message);
        return prev;
      }
    });
  }, []);

  const play = useCallback((c: Combo) => guard((p) => ({ ...p, round: applyAction(p.round, HUMAN, playAction(c)) })), [guard]);
  const pass = useCallback(() => guard((p) => ({ ...p, round: applyAction(p.round, HUMAN, { type: 'pass' }) })), [guard]);
  const tribute = useCallback((id: number) => guard((p) => ({ ...p, round: giveTribute(p.round, HUMAN, id) })), [guard]);
  const giveBack = useCallback((id: number) => guard((p) => ({ ...p, round: giveReturn(p.round, HUMAN, id) })), [guard]);

  const nextHand = useCallback(() => {
    setG((prev) => {
      if (!prev.result) return prev;
      const match = prev.result.next;
      const rules = rulesRef.current;
      if (match.winner !== null) return prev; // match over: start a new one from the menu
      return { match, round: startRound(match, rules, rngRef.current), result: null, rules };
    });
    setHoldUntil(Date.now() + 1500);
  }, []);

  const newGame = useCallback(() => {
    setG(freshGame(rulesRef.current, rngRef.current));
    setHoldUntil(Date.now() + 2200);
    setError(null);
  }, []);

  return { g, error, setError, play, pass, tribute, giveBack, nextHand, newGame, hold };
}
