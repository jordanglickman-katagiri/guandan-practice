// Web Worker: runs the AI off the main thread so the UI never freezes.
import { makeRng } from '../engine/cards';
import { PlayerView } from '../engine/view';
import { Combo } from '../engine/combos';
import { Difficulty, decide } from './expert';

export interface BotRequest {
  id: number;
  view: PlayerView;
  diff: Difficulty;
  seed: number;
  budget: number;
  /** Compare mode: the move the player is considering (null = pass). */
  include?: Combo | null;
  /** Compare mode: the expert's move already decided this turn. */
  pin?: Combo | null;
  hasPin?: boolean;
}

self.onmessage = (e: MessageEvent<BotRequest>) => {
  const { id, view, diff, seed, budget, include, pin, hasPin } = e.data;
  const t0 = performance.now();
  try {
    const d = decide(view, diff, makeRng(seed), budget, 150, include !== undefined ? { include, force: true, pin, hasPin } : {});
    postMessage({ id, ...d, ms: performance.now() - t0 });
  } catch (err) {
    postMessage({ id, error: String(err) });
  }
};
