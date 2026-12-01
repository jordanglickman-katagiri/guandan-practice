// Web Worker: runs the AI off the main thread so the UI never freezes.
import { makeRng } from '../engine/cards';
import { PlayerView } from '../engine/view';
import { Difficulty, decide } from './expert';

export interface BotRequest {
  id: number;
  view: PlayerView;
  diff: Difficulty;
  seed: number;
  budget: number;
}

self.onmessage = (e: MessageEvent<BotRequest>) => {
  const { id, view, diff, seed, budget } = e.data;
  const t0 = performance.now();
  try {
    const d = decide(view, diff, makeRng(seed), budget);
    postMessage({ id, combo: d.combo, reason: d.reason, searched: d.searched, ms: performance.now() - t0 });
  } catch (err) {
    postMessage({ id, error: String(err) });
  }
};
