// Learner Mode: four expert bots (the bottom seat plays "your" hand). Nothing moves until
// you tap "Show next move"; every move comes with the bot's reasoning, and you can step
// back and forth through the hand.

import { useCallback, useRef, useState } from 'react';
import { cardLabel, makeRng } from '../engine/cards';
import { applyAction, giveReturn, giveTribute, playAction, startRound } from '../engine/round';
import { Rules } from '../engine/rules';
import { makeView } from '../engine/view';
import { Decision, chooseReturn, chooseTribute } from '../ai/expert';
import { askBot } from '../ai/client';
import { GameApi, GameState, actor, finish, freshGame } from './useGame';

export interface LStep {
  seat: number;
  /** Short note for tribute/return steps. */
  note?: string;
  decision?: Decision;
  before: GameState;
  after: GameState;
}

export function useLearner(rules: Rules) {
  const rng = useRef(makeRng(Date.now() % 2 ** 31));
  const [start, setStart] = useState<GameState>(() => freshGame(rules, rng.current));
  const [steps, setSteps] = useState<LStep[]>([]);
  const [cursor, setCursor] = useState(-1);
  const [busy, setBusy] = useState(false);

  const current = cursor < 0 ? start : steps[cursor].after;
  const latest = steps.length ? steps[steps.length - 1].after : start;
  const atEnd = cursor === steps.length - 1;
  /** Who moves next from the displayed position. */
  const nextSeat = atEnd ? actor(latest.round) : steps[cursor + 1].seat;

  const showNext = useCallback(async () => {
    if (!atEnd) {
      setCursor((c) => c + 1);
      return;
    }
    const st = latest;
    if (st.result || busy) return;
    const who = actor(st.round);
    if (who === null) return;
    const view = makeView(st.round, st.match, st.rules, who);
    let step: LStep;
    if (st.round.phase === 'tribute') {
      const id = chooseTribute(view);
      const card = view.hand.find((c) => c.id === id)!;
      step = {
        seat: who,
        note: `Pays tribute with ${cardLabel(card)}. Tribute must be your highest card (never the ♥ wild). With equal copies, the bot gives the suit least likely to complete the receiver's straight flush.`,
        before: st,
        after: finish({ ...st, round: giveTribute(st.round, who, id) }),
      };
    } else if (st.round.phase === 'return') {
      const id = chooseReturn(view);
      const card = view.hand.find((c) => c.id === id)!;
      step = {
        seat: who,
        note: `Returns ${cardLabel(card)}. A return must be 10 or lower; the bot picks the card whose loss hurts its hand plan least (an isolated low card).`,
        before: st,
        after: finish({ ...st, round: giveReturn(st.round, who, id) }),
      };
    } else {
      setBusy(true);
      try {
        const d = await askBot(view, 'expert', Math.floor(rng.current() * 2 ** 31), 700);
        const round = applyAction(st.round, who, d.combo ? playAction(d.combo) : { type: 'pass' });
        step = { seat: who, decision: d, before: st, after: finish({ ...st, round }) };
      } finally {
        setBusy(false);
      }
    }
    setSteps((s) => [...s, step]);
    setCursor((c) => c + 1);
  }, [atEnd, latest, busy]);

  const prev = useCallback(() => setCursor((c) => Math.max(-1, c - 1)), []);
  const toEnd = useCallback(() => setCursor(steps.length - 1), [steps.length]);

  const nextHand = useCallback(() => {
    const st = latest;
    if (!st.result || st.result.next.winner !== null) return;
    const match = st.result.next;
    setStart({ match, round: startRound(match, st.rules, rng.current), result: null, rules: st.rules, id: st.id });
    setSteps([]);
    setCursor(-1);
  }, [latest]);

  const newGame = useCallback(() => {
    setStart(freshGame(rules, rng.current));
    setSteps([]);
    setCursor(-1);
  }, [rules]);

  const noop = () => {};
  const game: GameApi = {
    g: current,
    error: null,
    setError: noop,
    play: noop,
    pass: noop,
    tribute: noop,
    giveBack: noop,
    nextHand,
    newGame,
    hold: noop,
    undo: noop,
    canUndo: false,
    askExpert: () => Promise.reject(new Error('n/a')),
    mistakes: [],
    coachCard: null,
    dismissCoach: noop,
    spectator: true,
  };
  return { game, steps, cursor, current, atEnd, nextSeat, busy, showNext, prev, toEnd };
}

export type LearnerApi = ReturnType<typeof useLearner>;
