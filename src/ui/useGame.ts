// Game controller: holds match + round state, runs bot turns with human-like delays,
// and exposes the human player's actions. All rules live in the engine.

import { useCallback, useEffect, useRef, useState } from 'react';
import { Rng, makeRng } from '../engine/cards';
import { Combo, isBomb } from '../engine/combos';
import { HandResult, MatchState, newMatch, settleHand } from '../engine/match';
import { RoundState, applyAction, giveReturn, giveTribute, playAction, startRound } from '../engine/round';
import { Rules } from '../engine/rules';
import { makeView } from '../engine/view';
import { simpleBot } from '../ai/simpleBot';
import { STYLES, Style, chooseReturn, chooseTribute, scoreMove } from '../ai/expert';
import { describeCombo } from '../ai/describe';
import { Explanation, explain } from '../ai/explain';
import { BotAnswer } from '../ai/client';
import { loadStats, recordHand, saveStats } from './stats';
import { JDecision, JournalContext, attachCoach, recordDecision, recordState, truncateDecisions } from './journal';
import { PLAYERS } from './Avatar';
import { askBot } from '../ai/client';
import { Settings } from './settings';

export const HUMAN = 0;

export interface GameState {
  match: MatchState;
  round: RoundState;
  /** Set when the hand is over: the result and the match after settling. */
  result: { result: HandResult; next: MatchState } | null;
  rules: Rules;
  /** Identifies the match (for stats de-duplication). */
  id?: string;
  /** Each bot's play style for this match (by seat). */
  styles?: Style[];
}

/** A coach-flagged move. */
export interface Mistake {
  hand: number;
  /** Index into the round log just before my move. */
  logIndex: number;
  mine: string;
  expert: string;
  expertCombo: Combo | null;
  reason: string;
  /** Estimated cost: levels (Monte Carlo) or heuristic points. */
  diff: number;
  unit: 'levels' | 'points';
  /** The expert's full reasoning for its move (for the coach's "Why?"). */
  explanation?: Explanation;
  mineCombo?: Combo | null;
  top?: { seat: number; combo: Combo } | null;
}

const comboKey = (c: Combo | null) => (c ? `${c.type}:${c.key}:${c.size}` : 'pass');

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

/** Opponents get two different styles; the partner gets one of all styles (including standard). */
export function pickStyles(rng: Rng): Style[] {
  const pool = [...STYLES];
  const take = (list: Style[]) => list.splice(Math.floor(rng() * list.length), 1)[0];
  const right = take(pool);
  const left = take(pool);
  const partner = take([...pool, 'balanced']);
  return ['balanced', right, partner, left];
}

export function freshGame(rules: Rules, rng: Rng): GameState {
  const match = newMatch();
  return { match, round: startRound(match, rules, rng), result: null, rules, id: String(Date.now()), styles: pickStyles(rng) };
}

const MISTAKE_KEY = 'guandan.mistakes.v1';
function loadMistakes(g: GameState): Mistake[] {
  try {
    const m = JSON.parse(localStorage.getItem(MISTAKE_KEY) ?? 'null');
    return m && m.id === g.id && m.hand === g.match.handNumber ? m.list : [];
  } catch {
    return [];
  }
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


export function finish(g: GameState): GameState {
  if (g.round.phase !== 'over' || g.result) return g;
  const s = settleHand(g.match, g.round.finished, g.rules);
  return { ...g, result: { result: s.result, next: s.match } };
}

export function useGame(settings: Settings, paused = false) {
  const rngRef = useRef<Rng>(makeRng(Date.now() % 2 ** 31));
  const [g, setG] = useState<GameState>(() => {
    const loaded = loadGame();
    return loaded ? { ...loaded, id: loaded.id ?? String(Date.now()), styles: loaded.styles ?? pickStyles(rngRef.current) } : freshGame(settings.rules, rngRef.current);
  });
  useEffect(() => saveGame(g), [g]);
  const gRef = useRef(g);
  gRef.current = g;
  const [error, setError] = useState<string | null>(null);
  /** Pause bots briefly (e.g. while the first-lead flip is shown). */
  const [holdUntil, setHoldUntil] = useState(() => Date.now() + 2200);

  // Rules changes apply from the next hand.
  const rulesRef = useRef(settings.rules);
  rulesRef.current = settings.rules;

  useEffect(() => {
    const r = g.round;
    const who = actor(r);
    if (who === null || who === HUMAN || g.result || paused) return;
    const speed = { slow: 1.6, normal: 1, fast: 0.45 }[settings.botSpeed];
    const rng = rngRef.current;
    const diff = who === 2 ? settings.partnerDifficulty : settings.difficulty;
    let cancelled = false;
    const holdWait = Math.max(0, holdUntil - Date.now());
    let inner: ReturnType<typeof setTimeout> | undefined;
    const apply = (fn: (prev: GameState) => RoundState) =>
      setG((prev) => {
        if (prev !== g || cancelled) return prev;
        try {
          return finish({ ...prev, round: fn(prev) });
        } catch (e) {
          console.error('Bot move rejected', e);
          return prev;
        }
      });
    const t = setTimeout(async () => {
      const view = makeView(r, g.match, g.rules, who);
      if (r.phase === 'tribute' || r.phase === 'return') {
        const id = r.phase === 'tribute'
          ? diff === 'casual' ? simpleBot.tribute(view, rng) : chooseTribute(view)
          : diff === 'casual' ? simpleBot.giveBack(view, rng) : chooseReturn(view);
        apply((prev) => (r.phase === 'tribute' ? giveTribute(prev.round, who, id) : giveReturn(prev.round, who, id)));
        return;
      }
      const start = Date.now();
      const style = settings.botStyles === 'varied' ? g.styles?.[who] ?? 'balanced' : 'balanced';
      const ans = await askBot(view, diff, Math.floor(rng() * 2 ** 31), undefined, undefined, undefined, style);
      if (cancelled) return;
      // Human-like thinking time: 0.6–2.5 s, longer for bombs and searched decisions.
      let think = 600 + rng() * 800;
      if (ans.searched) think += 400;
      if (ans.combo && isBomb(ans.combo)) think += 700;
      if (r.lastPlay && isBomb(r.lastPlay.combo)) think += 300;
      think = Math.min(2500, think) * speed;
      inner = setTimeout(() => {
        apply((prev) => applyAction(prev.round, who, ans.combo ? playAction(ans.combo) : { type: 'pass' }));
      }, Math.max(0, think - (Date.now() - start)));
    }, holdWait + (r.phase === 'play' ? 0 : 500 * speed));
    return () => {
      cancelled = true;
      clearTimeout(t);
      if (inner) clearTimeout(inner);
    };
  }, [g, holdUntil, paused, settings.botSpeed, settings.difficulty, settings.partnerDifficulty, settings.botStyles]);

  /** Pause bots for a moment (animations). */
  const hold = useCallback((ms: number) => setHoldUntil((h) => Math.max(h, Date.now() + ms)), []);

  // ---- Coach, expert suggestion, undo, stats ----
  const practice = !settings.realMatch;
  const [mistakes, setMistakes] = useState<Mistake[]>(() => loadMistakes(g));
  const [coachCard, setCoachCard] = useState<Mistake | null>(null);
  const undoStack = useRef<{ g: GameState; mistakes: number }[]>([]);
  const [undoCount, setUndoCount] = useState(0);
  const expertRef = useRef<{ round: RoundState; promise: Promise<BotAnswer> } | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  useEffect(() => {
    try {
      localStorage.setItem(MISTAKE_KEY, JSON.stringify({ id: g.id, hand: g.match.handNumber, list: mistakes }));
    } catch {
      /* ignore */
    }
  }, [mistakes, g.id, g.match.handNumber]);

  // Start thinking about the expert's move as soon as it's my turn (used by coach + suggestion).
  const humanTurn = g.round.phase === 'play' && g.round.turn === HUMAN && !g.result;

  // ---- Move journal (last 10 matches, on this device) ----
  const journalCtx = useCallback(
    (st: GameState): JournalContext => ({
      matchId: st.id ?? 'unknown',
      mode: 'solo',
      seat: HUMAN,
      names: PLAYERS.map((p) => p.name),
      settings: {
        difficulty: settingsRef.current.difficulty,
        partnerDifficulty: settingsRef.current.partnerDifficulty,
        coach: settingsRef.current.coach,
        realMatch: settingsRef.current.realMatch,
      },
    }),
    [],
  );
  useEffect(() => {
    if (!paused) recordState(journalCtx(g), g);
  }, [g, paused, journalCtx]);
  // When does my decision start, and which aids did I use for it?
  const myDecisionKey = `${g.match.handNumber}:${g.round.phase}:${g.round.log.length}:${
    g.round.phase === 'play' ? g.round.turn : g.round.tribute?.transfers.length ?? 0
  }`;
  const decisionStart = useRef(Date.now());
  const aids = useRef<JDecision['aids']>({ hints: 0, expert: false, compare: [] });
  const expertResolved = useRef<{ round: RoundState; ans: BotAnswer } | null>(null);
  useEffect(() => {
    decisionStart.current = Date.now();
    aids.current = { hints: 0, expert: false, compare: [] };
  }, [myDecisionKey]);
  const noteAid = useCallback((kind: 'hint' | 'expert' | 'compare', move?: Combo | null) => {
    if (kind === 'hint') aids.current.hints++;
    else if (kind === 'expert') aids.current.expert = true;
    else aids.current.compare.push(move ? move.cards.map((c) => c.id) : null);
  }, []);
  useEffect(() => {
    if (!humanTurn || paused) return;
    const view = makeView(g.round, g.match, g.rules, HUMAN);
    const round = g.round;
    const promise = askBot(view, 'expert', Math.floor(rngRef.current() * 2 ** 31), 500);
    expertRef.current = { round, promise };
    promise.then((ans) => (expertResolved.current = { round, ans })).catch(() => {});
  }, [humanTurn, paused, g.round, g.match, g.rules]);

  const expertFor = useCallback((st: GameState) => {
    if (expertRef.current?.round === st.round) return expertRef.current.promise;
    const p = askBot(makeView(st.round, st.match, st.rules, HUMAN), 'expert', Math.floor(rngRef.current() * 2 ** 31), 500);
    expertRef.current = { round: st.round, promise: p };
    return p;
  }, []);

  /** Compare my move with the expert's; record it if meaningfully worse. */
  const review = useCallback(
    (prev: GameState, mine: Combo | null) => {
      if (settingsRef.current.realMatch) return;
      const view = makeView(prev.round, prev.match, prev.rules, HUMAN);
      expertFor(prev).then(async (ans) => {
        if (comboKey(ans.combo) === comboKey(mine)) return;
        const pick = ans.alternatives.find((a) => comboKey(a.combo) === comboKey(ans.combo));
        // How much the expert rules prefer their move (negative = they prefer mine).
        const rulesGap = (pick?.score ?? scoreMove(view, ans.combo)) - scoreMove(view, mine);
        // Head-to-head: my move vs the expert's, over the same imagined deals.
        let cmp: BotAnswer | null = null;
        try {
          cmp = await askBot(view, 'expert', Math.floor(rngRef.current() * 2 ** 31), 700, mine, { combo: ans.combo });
        } catch {
          cmp = null;
        }
        let diff: number;
        let unit: Mistake['unit'];
        if (cmp?.yours) {
          diff = -cmp.yours.mean; // expert's advantage, in levels
          unit = 'levels';
          // Flag only clear mistakes: a real margin, beyond noise, and more if the rules liked my move.
          const needed = Math.max(0.3, 2 * cmp.yours.se, 0.3 + 0.2 * Math.max(0, -rulesGap));
          if (diff < needed) return;
        } else {
          diff = rulesGap;
          unit = 'points';
          if (diff < 2.5) return;
        }
        const m: Mistake = {
          hand: prev.match.handNumber,
          logIndex: prev.round.log.length,
          mine: describeCombo(mine),
          expert: describeCombo(ans.combo),
          expertCombo: ans.combo,
          reason: ans.reason,
          diff,
          unit,
          explanation: explain(ans, view.hand, view.level),
          mineCombo: mine,
          top: prev.round.lastPlay,
        };
        setMistakes((ms) => [...ms, m]);
        attachCoach(prev.id ?? 'unknown', prev.match.handNumber, prev.round.log.length, {
          expert: m.expert,
          reason: m.reason,
          diff: Math.round(m.diff * 100) / 100,
          unit: m.unit,
        });
        if (settingsRef.current.coach) setCoachCard(m);
      });
    },
    [expertFor],
  );

  // Stats: record each finished hand once.
  useEffect(() => {
    if (!g.result) return;
    const key = `${g.id}-${g.result.result.handNumber}`;
    saveStats(recordHand(loadStats(), key, g.result.result, g.round.log, mistakes.length));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [g.result]);

  /** Apply a human action (validated by the engine). */
  const act = useCallback(
    (fn: (prev: GameState) => RoundState, combo?: Combo | null) => {
      const prev = gRef.current;
      let next: GameState;
      try {
        next = finish({ ...prev, round: fn(prev) });
      } catch (e) {
        setError((e as Error).message);
        return;
      }
      setError(null);
      // Journal: my decision, with the situation it was made in (the hand record holds the rest).
      const phase = prev.round.phase as JDecision['phase'];
      const ex = expertResolved.current?.round === prev.round ? expertResolved.current.ans : null;
      recordDecision(prev.id ?? 'unknown', prev.match.handNumber, {
        logIndex: prev.round.log.length,
        phase,
        cards: phase === 'play' ? (combo ? combo.cards.map((c) => c.id) : null) : [journalCard.current ?? -1],
        type: combo?.type,
        key: combo?.key,
        ms: Date.now() - decisionStart.current,
        aids: { ...aids.current, compare: [...aids.current.compare] },
        expert: ex ? { cards: ex.combo ? ex.combo.cards.map((c) => c.id) : null, type: ex.combo?.type, reason: ex.reason, searched: ex.searched } : undefined,
      });
      undoStack.current.push({ g: prev, mistakes: mistakes.length });
      setUndoCount(undoStack.current.length);
      setCoachCard(null);
      setG(next);
      if (combo !== undefined) review(prev, combo);
    },
    [mistakes.length, review],
  );

  const play = useCallback((c: Combo) => act((p) => applyAction(p.round, HUMAN, playAction(c)), c), [act]);
  const pass = useCallback(() => act((p) => applyAction(p.round, HUMAN, { type: 'pass' }), null), [act]);
  const journalCard = useRef<number | null>(null);
  const tribute = useCallback((id: number) => ((journalCard.current = id), act((p) => giveTribute(p.round, HUMAN, id))), [act]);
  const giveBack = useCallback((id: number) => ((journalCard.current = id), act((p) => giveReturn(p.round, HUMAN, id))), [act]);

  const undo = useCallback(() => {
    const e = undoStack.current.pop();
    setUndoCount(undoStack.current.length);
    if (!e) return;
    truncateDecisions(e.g.id ?? 'unknown', e.g.match.handNumber, e.g.round.log.length, e.g.round.phase);
    setG(e.g);
    setMistakes((m) => m.slice(0, e.mistakes));
    setCoachCard(null);
    setHoldUntil(Date.now() + 800);
  }, []);

  const askExpert = useCallback(() => expertFor(gRef.current), [expertFor]);
  /** Evaluate the move I'm considering alongside the expert's (null = pass). */
  const askCompare = useCallback(
    async (mine: Combo | null) => {
      const st = gRef.current;
      // One expert decision per turn: Compare evaluates my idea against that same decision.
      const decided = await expertFor(st);
      const ans = await askBot(makeView(st.round, st.match, st.rules, HUMAN), 'expert', Math.floor(rngRef.current() * 2 ** 31), 700, mine, {
        combo: decided.combo,
      });
      return { ...ans, combo: decided.combo, reason: decided.reason };
    },
    [expertFor],
  );

  const resetHandState = () => {
    undoStack.current = [];
    setUndoCount(0);
    setMistakes([]);
    setCoachCard(null);
  };

  const nextHand = useCallback(() => {
    setG((prev) => {
      if (!prev.result) return prev;
      const match = prev.result.next;
      const rules = rulesRef.current;
      if (match.winner !== null) return prev; // match over: start a new one from the menu
      return { match, round: startRound(match, rules, rngRef.current), result: null, rules, id: prev.id };
    });
    resetHandState();
    setHoldUntil(Date.now() + 1500);
  }, []);

  const newGame = useCallback(() => {
    setG(freshGame(rulesRef.current, rngRef.current));
    resetHandState();
    setHoldUntil(Date.now() + 2200);
    setError(null);
  }, []);

  return {
    g, error, setError, play, pass, tribute, giveBack, nextHand, newGame, hold,
    undo, canUndo: practice && undoCount > 0, askExpert, askCompare, noteAid, mistakes, coachCard, dismissCoach: () => setCoachCard(null),
    spectator: false as boolean,
  };
}

export type GameApi = ReturnType<typeof useGame>;
