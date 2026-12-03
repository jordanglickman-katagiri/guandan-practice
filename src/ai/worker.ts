// Web Worker: runs the AI off the main thread so the UI never freezes.
import { makeRng } from '../engine/cards';
import { PlayerView } from '../engine/view';
import { Combo } from '../engine/combos';
import { Difficulty, Style, decide } from './expert';
import { reviewHand } from './review';
import { RoundState } from '../engine/round';
import { HandResult } from '../engine/match';
import { Rules } from '../engine/rules';

export interface ReviewRequest {
  id: number;
  review: { round: RoundState; result: HandResult; rules: Rules };
}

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
  style?: Style;
}

self.onmessage = (e: MessageEvent<BotRequest | ReviewRequest>) => {
  if ('review' in e.data) {
    const { id, review } = e.data;
    try {
      postMessage({ id, review: reviewHand(review.round, review.result, review.rules) });
    } catch (err) {
      postMessage({ id, error: String(err) });
    }
    return;
  }
  const { id, view, diff, seed, budget, include, pin, hasPin, style } = e.data;
  const t0 = performance.now();
  try {
    const d = decide(view, diff, makeRng(seed), budget, 150, include !== undefined ? { include, force: true, pin, hasPin } : { style });
    postMessage({ id, ...d, ms: performance.now() - t0 });
  } catch (err) {
    postMessage({ id, error: String(err) });
  }
};
