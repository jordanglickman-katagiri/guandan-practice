// Post-hand review: replay the hand with every card known, project the result from each point
// (expert-level players play it out several times), and find the turning points.

import { Card, makeRng } from '../engine/cards';
import { Combo } from '../engine/combos';
import { HandResult } from '../engine/match';
import { Action, GameEvent, RoundState, applyAction, playAction } from '../engine/round';
import { Rules, partnerOf, teamOf } from '../engine/rules';
import { makeView } from '../engine/view';
import { newMatch } from '../engine/match';
import { describeCombo } from './describe';
import { Decision, decide, rankMoves } from './expert';
import { Comparison, compareMoves } from './compare';
import { MatchCtx, finishValue } from './rollout';

export interface TimelinePoint {
  /** Index into the hand's log of the event that led to this point (-1 = start). */
  logIndex: number;
  seat: number;
  label: string;
  /** Projected result for my team (levels; + good, − bad) after this event. */
  value: number;
}

export interface TurningPoint {
  logIndex: number;
  seat: number;
  /** 'mistake' = a clearly better move existed that the expert would also have found;
   *  'hindsight' = only clear with all cards revealed; 'swing' = someone else's move changed the hand. */
  kind: 'mistake' | 'hindsight' | 'swing' | 'good';
  /** Change in projected result for my team (negative = bad for me). */
  delta: number;
  before: number;
  after: number;
  played: string;
  better?: string;
  betterValue?: number;
  /** Situation in words: what was on the table, card counts. */
  situation: string;
  headline: string;
  comparison?: Comparison;
  expertReason?: string;
}

export interface HandReview {
  timeline: TimelinePoint[];
  turningPoints: TurningPoint[];
  summary: string[];
  finalValue: number;
}

const NAMES = ['You', 'Right opponent', 'Partner', 'Left opponent'];
const who = (s: number) => NAMES[s];
const cKey = (c: Combo | null) => (c ? c.cards.map((x) => x.id).sort((a, b) => a - b).join(',') : 'pass');

/** Deterministic pseudo-random number for (run, moment): the same variations in every projection. */
function crn(run: number, moment: number, seed: number): number {
  let h = (run * 374761393 + moment * 668265263 + seed * 2147483647) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Project the result from a state: expert-rule players play it out `runs` times. Each run takes
 * the runner-up move at close decisions on the same moments in every projection (common random
 * numbers), so before/after projections differ only because of the move actually played.
 */
function project(r: RoundState, rules: Rules, ctx: MatchCtx, seed: number, runs: number): number {
  const match = { ...newMatch(), levels: ctx.levels };
  let total = 0;
  for (let i = 0; i < runs; i++) {
    let s = r;
    let guard = 0;
    while (s.phase === 'play' && guard++ < 400) {
      const seat = s.turn;
      const moves = rankMoves(makeView(s, match, rules, seat), 'strong', undefined, undefined, false);
      const m = moves.length > 1 && moves[0].score - moves[1].score < 0.8 && crn(i, s.log.length, seed) < 0.35 ? moves[1] : moves[0];
      s = applyAction(s, seat, m.combo ? playAction(m.combo) : { type: 'pass' });
    }
    total += finishValue(s.finished, ctx);
  }
  return total / runs;
}

/** Rebuild the start of play (after tribute) from the finished hand. */
function playStart(r: RoundState): RoundState {
  const hands: Card[][] = r.dealt.map((h) => [...h]);
  for (const t of r.tribute?.transfers ?? []) {
    hands[t.from] = hands[t.from].filter((c) => c.id !== t.card.id);
    hands[t.to] = [...hands[t.to], t.card];
  }
  const first = r.log.find((e) => e.kind === 'play' || e.kind === 'pass') as { seat: number } | undefined;
  return { ...r, phase: 'play', hands, turn: first?.seat ?? 0, lastPlay: null, passesInRow: 0, finished: [], log: [] };
}

const actionOf = (e: GameEvent): Action | null =>
  e.kind === 'play' ? playAction(e.combo) : e.kind === 'pass' ? { type: 'pass' } : null;

function situation(s: RoundState, seat: number): string {
  const counts = s.hands.map((h) => h.length);
  const others = [1, 2, 3].map((d) => (seat + d) % 4).filter((x) => !s.finished.includes(x));
  const tbl = s.lastPlay ? `${who(s.lastPlay.seat)} had played ${describeCombo(s.lastPlay.combo)}` : `${who(seat)} ${seat === 0 ? 'were' : 'was'} leading`;
  return `${tbl}. Cards left: ${others.map((x) => `${who(x).toLowerCase()} ${counts[x]}`).join(', ')}.`;
}

export const fmtV = (v: number) => {
  const r = Math.round(v * 10) / 10;
  return r > 0.05 ? `Us +${r}` : r < -0.05 ? `Them +${-r}` : 'even';
};

export function reviewHand(r: RoundState, result: HandResult, rules: Rules, seed = 7, runs = 8): HandReview {
  const ctx: MatchCtx = { myTeam: teamOf(0), level: r.level, levels: result.levelsBefore };
  const match = { ...newMatch(), levels: result.levelsBefore };
  let s = playStart(r);
  const timeline: TimelinePoint[] = [{ logIndex: -1, seat: -1, label: 'Start of play', value: project(s, rules, ctx, seed, runs) }];
  const turning: TurningPoint[] = [];

  for (let i = 0; i < r.log.length; i++) {
    const e = r.log[i];
    const act = actionOf(e);
    if (!act || e.kind === 'out' || e.kind === 'trickEnd') continue;
    const seat = (e as { seat: number }).seat;
    const before = timeline[timeline.length - 1].value;
    const prev = s;
    s = applyAction(s, seat, act);
    const after = s.phase === 'over' ? finishValue(s.finished, ctx) : project(s, rules, ctx, seed, runs);
    const label = e.kind === 'play' ? `${who(seat)}: ${describeCombo(e.combo)}` : `${who(seat)}: pass`;
    timeline.push({ logIndex: i, seat, label, value: after });

    if (seat === 0) {
      // My decision: would another move have kept the hand on track (with all cards known)?
      const mine: Combo | null = e.kind === 'play' ? e.combo : null;
      const opts = rankMoves(makeView(prev, match, rules, 0), 'expert')
        .filter((m) => cKey(m.combo) !== cKey(mine))
        .slice(0, 3);
      let best: { combo: Combo | null; value: number; reason: string } | null = null;
      for (const m of opts) {
        const alt = applyAction(prev, 0, m.combo ? playAction(m.combo) : { type: 'pass' });
        const v = alt.phase === 'over' ? finishValue(alt.finished, ctx) : project(alt, rules, ctx, seed, runs);
        if (!best || v > best.value) best = { combo: m.combo, value: v, reason: m.reason };
      }
      if (after - before >= 1.5 && (!best || after >= best.value - 0.25)) {
        turning.push({
          logIndex: i,
          seat,
          kind: 'good',
          delta: after - before,
          before,
          after,
          played: describeCombo(mine),
          situation: situation(prev, 0),
          headline: `Good play: your ${describeCombo(mine)} turned it ${fmtV(before)} → ${fmtV(after)}.`,
        });
      } else if (best && best.value - after >= 0.75) {
        // What would the expert have played, seeing only what I saw — and how would that have gone?
        const view = makeView(prev, match, rules, 0);
        const d: Decision = decide(view, 'expert', makeRng(seed + i), 1e9, 40, { include: mine, force: true });
        const expertDiffers = cKey(d.combo) !== cKey(mine);
        let expertValue = -Infinity;
        if (expertDiffers) {
          const alt = applyAction(prev, 0, d.combo ? playAction(d.combo) : { type: 'pass' });
          expertValue = alt.phase === 'over' ? finishValue(alt.finished, ctx) : project(alt, rules, ctx, seed, runs);
        }
        if (expertDiffers && expertValue - after >= 0.75) {
          turning.push({
            logIndex: i,
            seat,
            kind: 'mistake',
            delta: after - expertValue,
            before,
            after,
            played: describeCombo(mine),
            better: describeCombo(d.combo),
            betterValue: expertValue,
            situation: situation(prev, 0),
            headline: `Your ${describeCombo(mine)} cost about ${(expertValue - after).toFixed(1)} levels: the expert's ${describeCombo(d.combo)} would have kept it at ${fmtV(expertValue)}.`,
            comparison: compareMoves(d, mine, view),
            expertReason: d.reason,
          });
        } else {
          turning.push({
            logIndex: i,
            seat,
            kind: 'hindsight',
            delta: after - best.value,
            before,
            after,
            played: describeCombo(mine),
            better: describeCombo(best.combo),
            betterValue: best.value,
            situation: situation(prev, 0),
            headline: `With every card revealed, ${describeCombo(best.combo)} would have kept it at ${fmtV(best.value)}. ${
              expertDiffers ? `The expert's choice (${describeCombo(d.combo)}) wouldn't have done better than yours.` : `The expert would also have played ${describeCombo(mine)}.`
            }`,
          });
        }
      }
    } else if (Math.abs(after - before) >= 1) {
      // Someone else's move swung the projection.
      const good = (after - before > 0) === true;
      const role = seat === partnerOf(0) ? 'Your partner' : who(seat);
      turning.push({
        logIndex: i,
        seat,
        kind: 'swing',
        delta: after - before,
        before,
        after,
        played: e.kind === 'play' ? describeCombo(e.combo) : 'pass',
        situation: situation(prev, seat),
        headline: `${role}'s ${e.kind === 'play' ? describeCombo(e.combo) : 'pass'} ${good ? 'swung it your way' : 'swung it against you'}: ${fmtV(before)} → ${fmtV(after)}.`,
      });
    }
  }

  const finalValue = finishValue(r.finished, ctx);
  const summary: string[] = [];
  const mistakes = turning.filter((t) => t.kind === 'mistake').sort((a, b) => a.delta - b.delta);
  const swingsAgainst = turning.filter((t) => t.kind === 'swing' && t.delta < 0).sort((a, b) => a.delta - b.delta);
  const start = timeline[0].value;
  summary.push(`At the start of play, your cards projected to ${fmtV(start)}${start < -1 ? ' (a tough hand)' : start > 1 ? ' (a strong hand)' : ''}. It finished ${fmtV(finalValue)}.`);
  if (finalValue < start - 0.5) {
    summary.push(finalValue < 0 ? 'Why you lost:' : 'Where it slipped:');
    if (mistakes.length) summary.push(`• Your biggest turning point: ${mistakes[0].headline}`);
    if (mistakes.length > 1) summary.push(`• Also: ${mistakes[1].headline}`);
    if (swingsAgainst.length) summary.push(`• Biggest swing from another player: ${swingsAgainst[0].headline}`);
    if (!mistakes.length && !swingsAgainst.length) summary.push('• No single move decided it: the hand slipped a little at a time.');
    if (!mistakes.length && start < -1) summary.push('• Your cards were weak from the start; limiting the loss was the realistic goal.');
  } else if (finalValue >= start) summary.push('You kept the hand on track or better. Nice.');
  const goods = turning.filter((t) => t.kind === 'good');
  if (goods.length) summary.push(`Your best moment: ${goods.sort((a, b) => b.delta - a.delta)[0].headline}`);
  if (turning.some((t) => t.kind === 'hindsight')) summary.push('Some moments only look wrong with every card revealed; those are marked "hindsight", not mistakes.');
  return { timeline, turningPoints: turning, summary, finalValue };
}
