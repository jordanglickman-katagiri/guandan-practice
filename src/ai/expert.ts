// Expert Guan Dan AI: hand planning + card knowledge + expert heuristics,
// with determinized Monte Carlo search for important decisions.
// It only ever sees a PlayerView.

import { Card, Rng, cardPower, isWild, shuffle } from '../engine/cards';
import { Combo, bombStrength, isBomb } from '../engine/combos';
import { legalPlays } from '../engine/generate';
import { Action, playAction } from '../engine/round';
import { partnerOf, teamOf } from '../engine/rules';
import { returnOptions, tributeOptions } from '../engine/tribute';
import { PlayerView } from '../engine/view';
import { Knowledge, anyBombPossible, isBoss, know } from './knowledge';
import { describeCombo } from './describe';
import { Plan, planHand } from './plan';
import { MatchCtx, RState, playout, step } from './rollout';
import type { Bot } from './simpleBot';

export type Difficulty = 'casual' | 'strong' | 'expert';

/** Thinking time per searched move (ms). */
export const budgetFor = (_d: Difficulty) => 650;

export interface Move {
  combo: Combo | null; // null = pass
  score: number;
  reason: string;
}

const MULTI = new Set(['straight', 'consecutivePairs', 'steelPlate', 'fullHouse', 'triple']);

function highCost(c: Combo, level: number, phase: number): number {
  if (isBomb(c)) return 0;
  let s = 0;
  for (const x of c.cards) {
    const p = cardPower(x, level);
    if (isWild(x, level) && c.wilds.some((w) => w.cardId === x.id && w.rank !== level)) s += 1.2; // wild used as a substitute
    if (p === 17) s += 2.6;
    else if (p === 16) s += 2.0;
    else if (p === 15) s += 1.4;
    else if (p === 14) s += 0.6;
    else if (p === 13) s += 0.2;
  }
  return (s * phase) / Math.max(1, c.size / 2);
}

/** 0 (weak) .. 1 (strong) position of a combo within its type. */
function keyNorm(c: Combo): number {
  if (c.type === 'straight' || c.type === 'straightFlush') return (c.key - 1) / 9;
  if (c.type === 'consecutivePairs') return (c.key - 1) / 11;
  if (c.type === 'steelPlate') return (c.key - 1) / 12;
  return Math.min(1, (c.key - 2) / 15);
}

/** Pick a manageable candidate set from all legal plays. */
function candidates(legal: Combo[], plan: Plan, handSize: number): Combo[] {
  const out: Combo[] = [];
  const seen = new Set<string>();
  const add = (c: Combo) => {
    const id = c.cards.map((x) => x.id).sort((a, b) => a - b).join(',') + c.type;
    if (!seen.has(id)) {
      seen.add(id);
      out.push(c);
    }
  };
  const legalIds = new Set(legal.map((c) => c.type + ':' + c.key + ':' + c.size));
  for (const g of plan.groups) if (legalIds.has(g.type + ':' + g.key + ':' + g.size)) add(g);
  for (const c of legal) if (c.size === handSize) add(c);
  const byType = new Map<string, Combo[]>();
  for (const c of legal) {
    if (isBomb(c)) continue;
    const k = c.type + c.size;
    byType.set(k, [...(byType.get(k) ?? []), c]);
  }
  for (const list of byType.values()) {
    list.sort((a, b) => a.key - b.key || a.wilds.length - b.wilds.length);
    list.slice(0, 3).forEach(add);
    // Lowest-key play that uses no wild, if different.
    const nw = list.find((c) => c.wilds.length === 0);
    if (nw) add(nw);
  }
  legal
    .filter(isBomb)
    .sort((a, b) => bombStrength(a) - bombStrength(b) || a.key - b.key || a.wilds.length - b.wilds.length)
    .slice(0, 4)
    .forEach(add);
  return out;
}

export interface Ctx {
  v: PlayerView;
  k: Knowledge;
  plan: Plan;
  diff: Difficulty;
}

/** Heuristic ranking of moves (higher = better), with a one-line reason each. */
export function rankMoves(v: PlayerView, diff: Difficulty, k = know(v), extra?: Combo): Move[] {
  const level = v.level;
  const seat = v.seat;
  const hand = v.hand;
  const plan = planHand(hand, level);
  const partner = partnerOf(seat);
  const top = v.lastPlay;
  const lead = !top;
  const legal = legalPlays(hand, level, top?.combo ?? null);
  const counts = k.counts;
  const oppSeats = [(seat + 1) % 4, (seat + 3) % 4].filter((s) => !k.out[s]);
  const minOpp = oppSeats.length ? Math.min(...oppSeats.map((s) => counts[s])) : 99;
  let nextSeat = (seat + 1) % 4;
  while (k.out[nextSeat] && nextSeat !== seat) nextSeat = (nextSeat + 1) % 4;
  const nextIsOpp = teamOf(nextSeat) !== teamOf(seat);
  const partnerIn = !k.out[partner];
  const partnerOutFirst = v.finished[0] === partner;
  const oppOutFirst = v.finished.length > 0 && teamOf(v.finished[0]) !== teamOf(seat);
  // The "runner": the remaining opponent after an opponent finished 1st (stop their double win).
  const runner = oppOutFirst ? oppSeats.find((x) => !k.out[x]) : undefined;
  const smart = diff !== 'casual';
  const phase = hand.length > 15 ? 2.2 : hand.length > 8 ? 1.4 : 0.9;
  const bossCount = smart ? plan.groups.filter((g) => !isBomb(g) && isBoss(g, k, level)).length : 0;
  const countingOut = plan.plays - plan.bombs <= bossCount + 1;
  // Attacker = the partner more likely to finish first (fewer plays). Partner estimate from card count.
  const partnerPlays = partnerIn ? counts[partner] / 2.8 : 99;
  const attacker = plan.score <= partnerPlays;

  const moves: Move[] = [];
  const cands = candidates(legal, plan, hand.length);
  if (extra && !cands.some((c) => c.cards.map((x) => x.id).sort().join() === extra.cards.map((x) => x.id).sort().join())) cands.push(extra);

  for (const c of cands) {
    if (c.size === hand.length) {
      moves.push({ combo: c, score: 100, reason: 'Play out your last cards' });
      continue;
    }
    const ids = new Set(c.cards.map((x) => x.id));
    const after = hand.filter((x) => !ids.has(x.id));
    const pa = planHand(after, level);
    const progress = plan.score - pa.score; // 1 = a clean planned play
    const struct = Math.max(0, 1 - progress);
    let s = 10 - 3 * struct - highCost(c, level, phase);
    let reason = struct > 0.5 ? 'Breaks up your hand structure' : 'Fits your hand plan';
    const bomb = isBomb(c);

    if (lead) {
      if (bomb) {
        s -= 6;
        reason = 'Leading a bomb wastes control';
        if (countingOut && pa.plays <= 1) {
          s += 7;
          reason = 'Cash your bomb then finish';
        }
      } else {
        s -= keyNorm(c) * 2.2;
        if (MULTI.has(c.type)) s += 0.8;
        if (smart) {
          if (countingOut && isBoss(c, k, level) && pa.plays >= 1) {
            s += 4;
            reason = 'Count out: lead an unbeatable combo, keep going';
          }
          if (nextIsOpp && k.passes.some((p) => p.seat === nextSeat && p.type === c.type)) {
            s += 0.8;
            reason = 'Next opponent has passed on this type before';
          }
          if (k.shown.get(partner)?.has(c.type) && partnerIn) s += 0.4;
          // Don't hand the next opponent an easy finish.
          if (nextIsOpp && counts[nextSeat] <= 4 && c.size <= counts[nextSeat] && !isBoss(c, k, level)) {
            s -= c.size === counts[nextSeat] ? 6 : 2;
            reason = `Careful: next opponent has ${counts[nextSeat]} cards`;
          }
          // Stop the runner (double-win defence): don't lead what they can cheaply beat or finish with.
          if (runner !== undefined && counts[runner] <= 10 && !isBoss(c, k, level)) {
            const rc = counts[runner];
            if (c.size <= rc) {
              s -= (c.size === rc ? 4 : 1.5) + (1 - keyNorm(c)) * 4; // low leads are what the runner wants
              reason = `Block the runner: ${rc} cards left, avoid easy combos`;
            } else {
              s += 1;
              reason = `Lead a shape the runner (${rc} cards) can't follow`;
            }
          }
          if (runner !== undefined && isBoss(c, k, level) && counts[runner] <= 10) {
            s += 1.5;
            reason = 'Keep control with an unbeatable combo while the runner is low';
          }
          // Feed a partner who is close to going out.
          if (partnerIn && counts[partner] <= 3 && c.size <= counts[partner] && keyNorm(c) < 0.5) {
            s += 3;
            reason = `Feed your partner (${counts[partner]} cards left)`;
          }
        }
      }
    } else {
      const topSeat = top!.seat;
      const partnerHolds = topSeat === partner;
      if (partnerHolds) {
        s -= 5;
        reason = "Don't beat your partner";
        if (k.out[partner]) s -= 20; // 接风: let partner's last play stand
        else if (
          smart &&
          nextIsOpp &&
          counts[nextSeat] <= (nextSeat === runner ? 7 : 4) &&
          !isBoss(top!.combo, k, level) &&
          (isBoss(c, k, level) || nextSeat === runner) &&
          !bomb
        ) {
          s += 6;
          reason = "Partner's play is too weak to hold: take over";
        } else if (smart && attacker && pa.plays <= 2 && !bomb) {
          s += 4;
          reason = 'Take the lead to finish';
        }
      } else {
        // Opponent holds the trick.
        let urgency = 1.5;
        const tc = counts[topSeat];
        if (tc <= 6) urgency += 4;
        if (tc <= 3) urgency += 3; // they are about to go out
        // Last chance: everyone else already passed, so if I pass they lead their last cards.
        const othersToAct = [0, 1, 2, 3].filter((x) => x !== seat && x !== topSeat && !k.out[x]).length;
        if (tc <= 3 && k.passesInRow >= othersToAct) urgency += 3;
        else if (tc <= 10) urgency += 1.5;
        if (topSeat === (seat + 3) % 4) urgency += 0.6; // pressure your 上家
        if (partnerOutFirst) urgency += 1.5; // must not finish last
        if (oppOutFirst) urgency += 1.5; // stop the double win
        if (smart && pa.plays - pa.bombs <= 2) urgency += 1;
        s += urgency;
        if (bomb) {
          let bc = 7 + bombStrength(c) / 25;
          if (smart && pa.plays - pa.bombs <= 1) {
            bc -= 4;
            reason = 'Bomb to start your finishing run';
          } else if (tc <= 6) reason = `Bomb: opponent has only ${tc} cards`;
          else reason = 'Bomb is expensive here';
          if (top!.combo.size >= 5 && !isBomb(top!.combo) && tc <= 12) bc -= 1.5;
          // Spare bombs are cheaper to use; your last bomb should be saved for defence.
          const spare = plan.bombs - 1;
          if (spare > 0) {
            bc -= Math.min(3, 1.5 * spare);
            if (reason === 'Bomb is expensive here') reason = `Use a spare bomb to take the lead (you hold ${plan.bombs})`;
          }
          if (minOpp >= 18 && !partnerOutFirst && spare <= 0) bc += 3; // don't bomb cheap early tricks
          if (isBomb(top!.combo) && tc > 8) bc += 2; // avoid bomb wars
          if (partnerIn && counts[partner] <= 5) bc -= 1;
          s -= bc;
        } else if (s > 8.5) reason = tc <= 6 ? `Stop the opponent (${tc} cards)` : 'Win the trick cheaply';
      }
    }
    moves.push({ combo: c, score: s, reason });
  }

  if (!lead) {
    let ps = 8.5;
    let reason = 'Pass and keep your cards';
    if (top!.seat === partner) {
      ps = 12;
      reason = k.out[partner] ? 'Pass so your partner’s lead passes to you (接风)' : 'Let your partner keep the trick';
    } else if (minOpp >= 15) reason = 'Save your strength: opponents still have many cards';
    moves.push({ combo: null, score: ps, reason });
  }
  return moves.sort((a, b) => b.score - a.score);
}

// ---------------------------------------------------------------------------
// Monte Carlo search

function derivePasses(v: PlayerView): number {
  let n = 0;
  for (let i = v.log.length - 1; i >= 0; i--) {
    const e = v.log[i];
    if (e.kind === 'pass') n++;
    else break;
  }
  return n;
}

/** Deal hidden cards to the other players consistently with what we know. Returns weight. */
function sampleHands(v: PlayerView, k: Knowledge, rng: Rng): { hands: Card[][]; weight: number } | null {
  const level = v.level;
  const hands: Card[][] = [[], [], [], []];
  hands[v.seat] = [...v.hand];
  const need = [0, 1, 2, 3].map((s) => (s === v.seat || k.out[s] ? 0 : k.counts[s]));
  const pool: Card[] = [];
  for (const c of k.unseen) {
    const owner = k.known.get(c.id);
    if (owner !== undefined && need[owner] > hands[owner].length && !k.out[owner]) hands[owner].push(c);
    else pool.push(c);
  }
  const shuffled = shuffle(pool, rng);
  // Players who tributed to me can't hold cards stronger than their tribute (wilds aside).
  const allowed = (s: number, c: Card) => {
    const cap = k.capPower.get(s);
    return cap === undefined || isWild(c, level) || cardPower(c, level) <= cap;
  };
  const restricted = shuffled.filter((c) => [0, 1, 2, 3].some((s) => need[s] > 0 && !allowed(s, c)));
  const free = shuffled.filter((c) => !restricted.includes(c));
  for (const c of [...restricted, ...free]) {
    const opts = [0, 1, 2, 3].filter((s) => need[s] > hands[s].length && allowed(s, c));
    if (!opts.length) return null;
    // Fill proportionally to remaining need.
    let r = rng() * opts.reduce((a, s) => a + need[s] - hands[s].length, 0);
    let pick = opts[0];
    for (const s of opts) {
      r -= need[s] - hands[s].length;
      if (r <= 0) {
        pick = s;
        break;
      }
    }
    hands[pick].push(c);
  }
  // Soft inference: a player who passed on a single/pair is a bit less likely to hold an easy beater.
  let weight = 1;
  for (const p of k.passes) {
    if (p.type !== 'single' && p.type !== 'pair') continue;
    const h = hands[p.seat];
    if (!h.length) continue;
    const byRank = new Map<number, number>();
    for (const c of h) if (!isWild(c, level)) byRank.set(c.rank, (byRank.get(c.rank) ?? 0) + 1);
    let could = false;
    for (const [r, n] of byRank) {
      const pw = r === 16 ? 17 : r === 15 ? 16 : r === level ? 15 : r;
      if (pw > p.key && pw < 15 && n >= p.size && n < 4) could = true;
    }
    if (could) weight *= 0.8;
  }
  return { hands, weight };
}

export interface SearchResult {
  combo: Combo | null;
  values: { combo: Combo | null; value: number; reason: string }[];
  samples: number;
}

export function monteCarlo(v: PlayerView, k: Knowledge, moves: Move[], rng: Rng, budgetMs = 650, maxSamples = 150): SearchResult {
  const t0 = Date.now();
  const level = v.level;
  const ctx: MatchCtx = { myTeam: teamOf(v.seat), level, levels: v.levels };
  const myAfter = moves.map((m) => {
    if (!m.combo) return { hand: v.hand, plan: planHand(v.hand, level).groups };
    const ids = new Set(m.combo.cards.map((c) => c.id));
    const h = v.hand.filter((c) => !ids.has(c.id));
    return { hand: h, plan: planHand(h, level).groups };
  });
  const totals = moves.map(() => 0);
  let wsum = 0;
  let n = 0;
  const passes = derivePasses(v);
  while (n < maxSamples && Date.now() - t0 < budgetMs) {
    const smp = sampleHands(v, k, rng);
    if (!smp) {
      n++;
      continue;
    }
    const otherPlans = smp.hands.map((h, s) => (s === v.seat || !h.length ? [] : planHand(h, level).groups));
    moves.forEach((m, i) => {
      const s: RState = {
        level,
        hands: smp.hands.map((h, si) => (si === v.seat ? [...myAfter[i].hand] : [...h])),
        plans: otherPlans.map((p, si) => (si === v.seat ? [...myAfter[i].plan] : [...p])),
        turn: v.seat,
        top: v.lastPlay ? { seat: v.lastPlay.seat, combo: v.lastPlay.combo } : null,
        passes,
        finished: [...v.finished],
      };
      // Apply my move by hand, then play out.
      // (step() expects the full hand, so restore it for the first step.)
      s.hands[v.seat] = [...v.hand];
      s.plans[v.seat] = m.combo ? [m.combo, ...myAfter[i].plan] : [...myAfter[i].plan];
      totals[i] += smp.weight * playoutFrom(s, v.seat, m.combo, ctx);
    });
    wsum += smp.weight;
    n++;
  }
  const values = moves.map((m, i) => ({ combo: m.combo, value: wsum ? totals[i] / wsum : 0, reason: m.reason }));
  const best = values.reduce((a, b) => (b.value > a.value ? b : a));
  return { combo: best.combo, values, samples: n };
}

function playoutFrom(s: RState, seat: number, combo: Combo | null, ctx: MatchCtx): number {
  if (step(s, seat, combo)) {
    return playout(s, ctx, 0);
  }
  return playout(s, ctx);
}

// ---------------------------------------------------------------------------

function softPick(moves: Move[], temp: number, rng: Rng): Move {
  if (temp <= 0.01) return moves[0];
  const best = moves[0].score;
  const ws = moves.map((m) => Math.exp((m.score - best) / temp));
  let r = rng() * ws.reduce((a, b) => a + b, 0);
  for (let i = 0; i < moves.length; i++) {
    r -= ws[i];
    if (r <= 0) return moves[i];
  }
  return moves[0];
}

export interface Alternative {
  combo: Combo | null;
  reason: string;
  /** Heuristic score (higher = better). */
  score: number;
  /** Monte Carlo value in levels for my team, when searched. */
  value?: number;
}

export interface Decision {
  combo: Combo | null;
  reason: string;
  searched: boolean;
  /** Top options considered, best first. */
  alternatives: Alternative[];
  /** Key facts the decision used. */
  facts: string[];
  samples?: number;
}

const rel = (me: number, s: number) => (s === me ? 'me' : s === partnerOf(me) ? 'partner' : s === (me + 1) % 4 ? 'next opponent (下家)' : 'previous opponent (上家)');

function factsFor(v: PlayerView, k: Knowledge): string[] {
  const level = v.level;
  const plan = planHand(v.hand, level);
  const f: string[] = [];
  f.push(`My hand needs about ${plan.plays} plays (${plan.bombs} bomb${plan.bombs === 1 ? '' : 's'}).`);
  const others = [0, 1, 2, 3].filter((s) => s !== v.seat && !k.out[s]).map((s) => `${rel(v.seat, s)} ${k.counts[s]}`);
  if (others.length) f.push(`Cards left: ${others.join(', ')}.`);
  if (v.lastPlay) {
    const t = v.lastPlay;
    const who = rel(v.seat, t.seat);
    f.push(`To beat: ${who}'s ${describeCombo(t.combo)}${isBoss(t.combo, k, level) ? ' (only a bomb can beat it)' : ''}.`);
  } else f.push('I am leading: any combo is allowed.');
  if (k.out[partnerOf(v.seat)]) f.push('Partner is already out.');
  const out = v.finished.map((s, i) => `${rel(v.seat, s)} ${['1st', '2nd', '3rd'][i]}`);
  if (out.length) f.push(`Finished: ${out.join(', ')}.`);
  if (anyBombPossible(k, level)) f.push('Opponents could still hold a bomb.');
  return f;
}

/** Full decision for the play phase. */
/** maxSamples fixes the amount of search (for reproducible tests); otherwise it is time-limited. */
export function decide(v: PlayerView, diff: Difficulty, rng: Rng, budgetMs = 650, maxSamples = 150): Decision {
  const k = know(v);
  const moves = rankMoves(v, diff, k);
  const facts = factsFor(v, k);
  const alts = (ms: Move[]): Alternative[] => ms.slice(0, 5).map((m) => ({ combo: m.combo, reason: m.reason, score: m.score }));
  if (moves.length === 1) return { combo: moves[0].combo, reason: moves[0].reason, searched: false, alternatives: alts(moves), facts };
  if (diff === 'casual') {
    const m = softPick(moves, 1.6, rng);
    return { combo: m.combo, reason: m.reason, searched: false, alternatives: alts(moves), facts };
  }
  const anyLow = [0, 1, 2, 3].some((s) => !k.out[s] && k.counts[s] <= 10);
  // Only moves an expert would seriously consider go to the search (no wild bombs or
  // overtaking partner unless the rules already rate them close to best).
  const top = moves.filter((m) => m.score >= moves[0].score - 3.5).slice(0, 4);
  const close = top.length > 1 && top[0].score - top[1].score < 1.2;
  const bombDecision = top.some((m) => m.combo && isBomb(m.combo));
  if (diff === 'expert' && moves[0].score < 100 && (anyLow || close || bombDecision)) {
    // Always include pass as an option when legal.
    const pass = moves.find((m) => !m.combo);
    const cands = pass && !top.includes(pass) ? [...top, pass] : top;
    const r = monteCarlo(v, k, cands, rng, budgetMs, maxSamples);
    // Small randomness only among near-equal values.
    // The heuristic acts as a prior: near-equal simulated values lean toward the principled move.
    const heur = (c: Combo | null) => cands.find((m) => m.combo === c)!.score;
    const total = (x: { combo: Combo | null; value: number }) => x.value + 0.05 * heur(x.combo);
    const sorted = [...r.values].sort((a, b) => total(b) - total(a));
    const pick = sorted.length > 1 && total(sorted[0]) - total(sorted[1]) < 0.02 && rng() < 0.3 ? sorted[1] : sorted[0];
    const alternatives = sorted.map((x) => ({
      combo: x.combo,
      reason: x.reason,
      score: cands.find((m) => m.combo === x.combo)!.score,
      value: x.value,
    }));
    facts.push(`Simulated ${r.samples} possible deals of the hidden cards and played each one out.`);
    return { combo: pick.combo, reason: pick.reason, searched: true, alternatives, facts, samples: r.samples };
  }
  const m = softPick(moves, diff === 'strong' ? 0.25 : 0.1, rng);
  return { combo: m.combo, reason: m.reason, searched: false, alternatives: alts(moves), facts };
}

/** Heuristic score of one specific move (for the coach). */
export function scoreMove(v: PlayerView, combo: Combo | null, diff: Difficulty = 'expert'): number {
  const moves = rankMoves(v, diff, know(v), combo ?? undefined);
  const key = (c: Combo | null) => (c ? c.cards.map((x) => x.id).sort((a, b) => a - b).join(',') : 'pass');
  return moves.find((m) => key(m.combo) === key(combo))?.score ?? moves[moves.length - 1].score;
}

export function chooseTribute(v: PlayerView): number {
  const opts = tributeOptions(v.hand, v.level);
  if (opts.length === 1) return opts[0].id;
  // Give the copy least likely to complete the receiver's straight flush:
  // the suit where I hold the most nearby cards myself.
  const score = (c: Card) =>
    v.hand.filter((x) => x.suit === c.suit && x.id !== c.id && Math.abs(x.rank - c.rank) <= 2 && x.rank <= 14).length;
  return opts.sort((a, b) => score(b) - score(a))[0].id;
}

export function chooseReturn(v: PlayerView): number {
  const opts = returnOptions(v.hand, v.level);
  // Give back the card whose loss hurts my plan least (an isolated low card).
  let best = opts[0];
  let bestScore = Infinity;
  for (const c of opts) {
    const s = planHand(v.hand.filter((x) => x.id !== c.id), v.level).score * 10 + cardPower(c, v.level) * 0.1;
    if (s < bestScore) {
      bestScore = s;
      best = c;
    }
  }
  return best.id;
}

export function makeBot(diff: Difficulty, budgetMs = budgetFor(diff), maxSamples = 150): Bot {
  return {
    play(v, rng): Action {
      const d = decide(v, diff, rng, budgetMs, maxSamples);
      return d.combo ? playAction(d.combo) : { type: 'pass' };
    },
    tribute: (v) => chooseTribute(v),
    giveBack: (v, rng) => (diff === 'casual' ? returnOptions(v.hand, v.level)[Math.floor(rng() * returnOptions(v.hand, v.level).length)].id : chooseReturn(v)),
  };
}

