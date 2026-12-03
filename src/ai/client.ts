// Main-thread side of the AI worker (falls back to running inline if workers are unavailable).
import { makeRng } from '../engine/cards';
import { PlayerView } from '../engine/view';
import { Combo } from '../engine/combos';
import { Decision, Difficulty, Style, budgetFor, decide } from './expert';
import { HandReview, reviewHand } from './review';
import { RoundState } from '../engine/round';
import { HandResult } from '../engine/match';
import { Rules } from '../engine/rules';
import BotWorker from './worker?worker&inline';

export type BotAnswer = Decision & { ms: number };

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, (a: BotAnswer) => void>();
const pendingReview = new Map<number, { resolve: (r: HandReview) => void; reject: (e: Error) => void }>();

/** Analyse a finished hand (turning points) in the background. */
export function askReview(round: RoundState, result: HandResult, rules: Rules): Promise<HandReview> {
  const w = getWorker();
  if (!w) return Promise.resolve(reviewHand(round, result, rules));
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pendingReview.set(id, { resolve, reject });
    w.postMessage({ id, review: { round, result, rules } });
  });
}

function getWorker(): Worker | null {
  if (worker) return worker;
  try {
    worker = new BotWorker();
    worker.onmessage = (e) => {
      const { id, error, ...ans } = e.data;
      const rv = pendingReview.get(id);
      if (rv) {
        pendingReview.delete(id);
        if (error) rv.reject(new Error(error));
        else rv.resolve(ans.review);
        return;
      }
      const res = pending.get(id);
      pending.delete(id);
      if (res) res(error ? { combo: null, reason: 'error', searched: false, alternatives: [], facts: [], ms: 0 } : (ans as BotAnswer));
    };
    return worker;
  } catch {
    return null;
  }
}

export function askBot(
  view: PlayerView,
  diff: Difficulty,
  seed: number,
  budget = budgetFor(diff),
  include?: Combo | null,
  pin?: { combo: Combo | null },
  style: Style = 'balanced',
): Promise<BotAnswer> {
  const w = getWorker();
  if (!w) {
    const t0 = performance.now();
    const d = decide(view, diff, makeRng(seed), Math.min(budget, 300), 150, include !== undefined ? { include, force: true, pin: pin?.combo, hasPin: !!pin } : { style });
    return Promise.resolve({ ...d, ms: performance.now() - t0 });
  }
  const id = nextId++;
  return new Promise((resolve) => {
    pending.set(id, resolve);
    w.postMessage({ id, view, diff, seed, budget, include, pin: pin?.combo ?? null, hasPin: !!pin, style });
  });
}
