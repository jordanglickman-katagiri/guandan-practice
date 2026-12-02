// Main-thread side of the AI worker (falls back to running inline if workers are unavailable).
import { makeRng } from '../engine/cards';
import { PlayerView } from '../engine/view';
import { Combo } from '../engine/combos';
import { Decision, Difficulty, budgetFor, decide } from './expert';
import BotWorker from './worker?worker&inline';

export type BotAnswer = Decision & { ms: number };

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, (a: BotAnswer) => void>();

function getWorker(): Worker | null {
  if (worker) return worker;
  try {
    worker = new BotWorker();
    worker.onmessage = (e) => {
      const { id, error, ...ans } = e.data;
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
): Promise<BotAnswer> {
  const w = getWorker();
  if (!w) {
    const t0 = performance.now();
    const d = decide(view, diff, makeRng(seed), Math.min(budget, 300), 150, include !== undefined ? { include, force: true, pin: pin?.combo, hasPin: !!pin } : {});
    return Promise.resolve({ ...d, ms: performance.now() - t0 });
  }
  const id = nextId++;
  return new Promise((resolve) => {
    pending.set(id, resolve);
    w.postMessage({ id, view, diff, seed, budget, include, pin: pin?.combo ?? null, hasPin: !!pin });
  });
}
