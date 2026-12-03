// Expert Guan Dan AI: hand planning + card knowledge + expert heuristics,
// with determinized Monte Carlo search for important decisions.
// It only ever sees a PlayerView.

import { Card, Rng, cardPower, isWild, shuffle } from '../engine/cards';
import { Combo, analyze, bombStrength, isBomb } from '../engine/combos';
import { legalPlays } from '../engine/generate';
import { Action, playAction } from '../engine/round';
import { partnerOf, teamOf } from '../engine/rules';
import { returnOptions, tributeOptions } from '../engine/tribute';
import { PlayerView } from '../engine/view';
import { Knowledge, anyBombPossible, beatersOut, handCanBeat, isBoss, know, shownCantBeat } from './knowledge';
import { describeCombo } from './describe';
import { Plan, planHand } from './plan';
import { MatchCtx, RState, playout, step } from './rollout';
import type { Bot } from './simpleBot';

export type Difficulty = 'casual' | 'strong' | 'expert';

/**
 * Play styles: small nudges to the expert rules, so bots feel different without playing worse.
 * They mostly decide between moves the rules already rate as close; clear decisions don't change.
 */
export type Style = 'balanced' | 'aggressive' | 'patient' | 'defender' | 'teamPlayer';
// 'patient' is kept in the code but not used: in A/B tests it played slightly worse than standard.
export const STYLES: Style[] = ['aggressive', 'defender', 'teamPlayer'];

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

/**
 * Choose WHICH physical cards to use for a combo: among same-rank copies (e.g. K♠ vs K♦), take the
 * ones that keep the rest of the hand intact (not the K♠ that belongs to a straight flush).
 */
export function refineCards(c: Combo, hand: readonly Card[], level: number, plan: Plan): Combo {
  if (c.wilds.length || c.type === 'straightFlush' || c.type === 'jokerBomb') return c;
  if (plan.groups.some((g) => g.cards.length === c.cards.length && g.cards.every((x) => c.cards.some((y) => y.id === x.id)))) return c;
  const pools = new Map<number, Card[]>();
  for (const x of hand) if (!isWild(x, level)) pools.set(x.rank, [...(pools.get(x.rank) ?? []), x]);
  const need = new Map<number, number>();
  for (const x of c.cards) need.set(x.rank, (need.get(x.rank) ?? 0) + 1);
  // Cards in a planned straight flush or bomb are "protected": avoid them if another copy exists.
  const protectedIds = new Set(plan.groups.filter((g) => isBomb(g)).flatMap((g) => g.cards.map((x) => x.id)));
  const choose = <T,>(arr: T[], k: number): T[][] =>
    k === 0 ? [[]] : arr.length < k ? [] : [...choose(arr.slice(1), k - 1).map((r) => [arr[0], ...r]), ...choose(arr.slice(1), k)];
  let options: Card[][] = [[]];
  for (const [r, n] of need) {
    const pool = (pools.get(r) ?? []).slice().sort((a, b) => Number(protectedIds.has(a.id)) - Number(protectedIds.has(b.id)));
    const subs = choose(pool, n).slice(0, 6);
    if (!subs.length) return c;
    options = options.flatMap((o) => subs.map((sub) => [...o, ...sub])).slice(0, 12);
  }
  if (options.length <= 1) return c;
  let best = c;
  let bestScore = Infinity;
  for (const cards of options) {
    const reading = analyze(cards, level).find((x) => x.type === c.type && x.key === c.key);
    if (!reading) continue;
    const ids = new Set(cards.map((x) => x.id));
    const after = hand.filter((x) => !ids.has(x.id));
    const p = planHand(after, level);
    const score = p.score * 10 - p.bombs * 3 + cards.filter((x) => protectedIds.has(x.id)).length;
    if (score < bestScore) {
      bestScore = score;
      best = reading;
    }
  }
  return best;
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
/** refine=false skips choosing exact suits (for fast play-outs, where it doesn't change results). */
export function rankMoves(v: PlayerView, diff: Difficulty, k = know(v), extra?: Combo, refine = true, style: Style = 'balanced'): Move[] {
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
  // Control cards (bombs + combos nobody can beat) vs what the hand needs: a surplus means you can
  // afford to spend a strong card to take the lead (控牌: 4–5 controls is a normal hand).
  const controlSurplus = smart ? bossCount + plan.bombs - Math.ceil(plan.plays / 3) : 0;
  const spendMult = controlSurplus >= 1 ? 0.55 : 1;
  // Did my partner lead this trick (nobody else has played on it)? A low lead can be a feed (送牌).
  const playsThisTrick: number[] = [];
  for (let i = v.log.length - 1; i >= 0; i--) {
    const e = v.log[i];
    if (e.kind === 'trickEnd') break;
    if (e.kind === 'play') playsThisTrick.push(e.seat);
  }
  const partnerLed = playsThisTrick.length === 1 && playsThisTrick[0] === partner;
  // Attacker = the partner more likely to finish first (fewer plays). Partner estimate from card count.
  const partnerPlays = partnerIn ? counts[partner] / 2.8 : 99;
  const attacker = plan.score <= partnerPlays;

  const moves: Move[] = [];
  // Same move, best physical cards (keeps straight flushes / bombs intact); drop duplicates.
  const seenC = new Set<string>();
  const cands = candidates(legal, plan, hand.length)
    .map((c) => (refine ? refineCards(c, hand, level, plan) : c))
    .filter((c) => {
      const id = c.cards.map((x) => x.id).sort((a, b) => a - b).join(',') + c.type;
      if (seenC.has(id)) return false;
      seenC.add(id);
      return true;
    });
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
    const boss = smart && !isBomb(c) && isBoss(c, k, level);
    // Strong cards cost less to spend when you hold spare controls, or when the play can't be beaten.
    const hc = highCost(c, level, phase * spendMult * (boss ? 0.7 : 1) * (style === 'patient' ? 1.06 : style === 'aggressive' ? 0.9 : 1));
    let s = 10 - 3 * struct - hc;
    let reason = struct > 0.5 ? 'Breaks up your hand structure' : 'Fits your hand plan';
    const bomb = isBomb(c);
    // Never break a bomb to make a weaker play (unless it clearly saves plays): even when a wild can
    // rebuild it, you lose bomb strength and flexibility.
    if (!bomb) {
      const broken = plan.groups.find((g) => isBomb(g) && g.cards.some((x) => ids.has(x.id)));
      // Losing a bomb is only worth it if the hand gets clearly simpler (2+ fewer plays-minus-bombs);
      // if the bomb count survives (a wild rebuilds it), judge by plays saved.
      const lostBomb = pa.bombs < plan.bombs;
      if (broken && (lostBomb ? progress < 2 : pa.plays >= plan.plays - 1)) {
        s -= 2.5;
        reason = `Breaks up your ${describeCombo(broken).replace(/ [\u4e00-\u9fff]+$/, '')}`;
      }
    }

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
        if (MULTI.has(c.type)) s += style === 'aggressive' ? 1.1 : 0.8;
        if (smart) {
          if (countingOut && isBoss(c, k, level) && pa.plays >= 1) {
            s += 4;
            reason = 'Count out: lead an unbeatable combo, keep going';
          }
          // Read the table: opponents who passed on this type (at this strength or lower) likely can't beat it.
          const safeVs = oppSeats.filter((o) => shownCantBeat(k, o, c));
          if (safeVs.length && !isBomb(c)) {
            const strong = safeVs.filter((o) => shownCantBeat(k, o, c)!.strong).length;
            s += 1.0 * safeVs.length + 0.8 * strong + (safeVs.length === oppSeats.length ? 1.0 : 0);
            reason =
              safeVs.length === oppSeats.length
                ? 'Both opponents passed on this type before: they likely can’t beat it'
                : `${safeVs.includes(nextSeat) ? 'Next' : 'The other'} opponent passed on this type before`;
          }
          if (k.shown.get(partner)?.has(c.type) && partnerIn) s += style === 'teamPlayer' ? 1.0 : 0.6; // partner's strong type
          // Don't hand any nearly-out opponent an easy finish (they all get a turn in this trick).
          for (const o of oppSeats) {
            if (counts[o] <= 4 && c.size <= counts[o] && !isBoss(c, k, level) && !shownCantBeat(k, o, c)) {
              const nextOne = o === nextSeat;
              s -= (c.size === counts[o] ? (nextOne ? 6 : 4) : nextOne ? 2 : 1.2) * (style === 'defender' ? 1.3 : 1);
              reason = `Careful: ${nextOne ? 'next' : 'the other'} opponent has ${counts[o]} cards`;
            }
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
          if (partnerIn && counts[partner] <= (style === 'teamPlayer' ? 4 : 3) && c.size <= counts[partner] && keyNorm(c) < 0.5 && !shownCantBeat(k, partner, c)) {
            s += style === 'teamPlayer' ? 3.6 : 3;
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
          counts[nextSeat] <= (nextSeat === runner ? 7 : 6) &&
          !isBoss(top!.combo, k, level) &&
          (boss || nextSeat === runner || (counts[nextSeat] <= 4 && keyNorm(c) >= 0.7)) &&
          !bomb
        ) {
          s += counts[nextSeat] <= 4 ? 6 : 4.5;
          reason = `Partner's play won't hold against the next opponent (${counts[nextSeat]} cards): take over`;
        } else if (smart && !bomb && pa.plays - pa.bombs <= pa.groups.filter((g) => !isBomb(g) && isBoss(g, k, level)).length + 1 && pa.plays <= 4) {
          s += 5;
          reason = 'Take the lead: you can run out from here';
        } else if (
          smart &&
          partnerLed &&
          !bomb &&
          !isBomb(top!.combo) &&
          keyNorm(top!.combo) < 0.4 &&
          struct === 0 &&
          hc < 1 &&
          (attacker || counts[partner] > plan.plays * 2.5) &&
          counts[partner] > 6
        ) {
          // 送牌: a low lead from partner when you're the stronger hand is a hand-off of the lead.
          s += 5.5;
          reason = 'Partner led low to hand you the lead (送牌): take it with a card you need to shed anyway';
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
        if (style === 'aggressive') urgency += 0.6;
        else if (style === 'patient' && minOpp >= 16) urgency -= 0.3;
        else if (style === 'defender' && tc <= 10) urgency += 0.8;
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
          if (style === 'aggressive') bc -= 0.8;
          else if (style === 'patient' && tc > 12) bc += 0.5;
          else if (style === 'defender' && tc <= 10) bc -= 0.6;
          s -= bc;
        } else if (s > 8.5) {
          // Honest wording: only "win the trick" when nothing left can beat it.
          reason =
            tc <= 6
              ? `Stop the opponent (${tc} cards)`
              : boss
                ? 'Win the trick: nothing still out can beat it except a bomb'
                : struct === 0 && hc < 1
                  ? 'Shed a loose card from your plan over it (higher cards are still out, so it may be beaten)'
                  : 'Play over it to contest the lead (it can still be beaten)';
        }
      }
    }
    moves.push({ combo: c, score: s, reason });
  }

  if (!lead) {
    let ps = 8.5;
    let reason = 'Pass and keep your cards';
    if (top!.seat === partner) {
      const fed = smart && partnerLed && !isBomb(top!.combo) && keyNorm(top!.combo) < 0.4 && attacker && counts[partner] > 6;
      ps = (fed ? 10 : 12) + (style === 'teamPlayer' ? 0.5 : 0);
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
  // Inference: a player who passed on a type (or bombed over it) likely holds no beater of that type.
  let weight = 1;
  for (const [seat, m] of k.floors) {
    if (seat === v.seat || !hands[seat].length) continue;
    for (const [tk, f] of m) {
      const [type, size] = tk.split(':');
      if (handCanBeat(hands[seat], level, type, Number(size), f.key)) weight *= f.strong ? 0.3 : 0.6;
    }
  }
  return { hands, weight };
}

export interface SearchResult {
  combo: Combo | null;
  values: { combo: Combo | null; value: number; reason: string }[];
  samples: number;
  /** Per imagined deal: its weight and each candidate's result (same order as the moves). */
  perSample: { w: number; vals: number[] }[];
}

/**
 * Paired comparison of candidate j against candidate h over the same imagined deals:
 * weighted mean advantage and its standard error.
 */
export function pairedAdvantage(r: SearchResult, j: number, h: number): { mean: number; se: number } {
  let W = 0, W2 = 0, m = 0;
  for (const x of r.perSample) {
    W += x.w;
    W2 += x.w * x.w;
    m += x.w * (x.vals[j] - x.vals[h]);
  }
  if (!W) return { mean: 0, se: Infinity };
  m /= W;
  let v = 0;
  for (const x of r.perSample) v += x.w * (x.vals[j] - x.vals[h] - m) ** 2;
  v /= W;
  const nEff = (W * W) / W2;
  return { mean: m, se: Math.sqrt(v / Math.max(1, nEff - 1)) };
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
  const perSample: SearchResult['perSample'] = [];
  const passes = derivePasses(v);
  while (n < maxSamples && Date.now() - t0 < budgetMs) {
    const smp = sampleHands(v, k, rng);
    if (!smp) {
      n++;
      continue;
    }
    const otherPlans = smp.hands.map((h, s) => (s === v.seat || !h.length ? [] : planHand(h, level).groups));
    const vals: number[] = new Array(moves.length).fill(0);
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
      vals[i] = playoutFrom(s, v.seat, m.combo, ctx);
      totals[i] += smp.weight * vals[i];
    });
    perSample.push({ w: smp.weight, vals });
    wsum += smp.weight;
    n++;
  }
  const values = moves.map((m, i) => ({ combo: m.combo, value: wsum ? totals[i] / wsum : 0, reason: m.reason }));
  const best = values.reduce((a, b) => (b.value > a.value ? b : a));
  return { combo: best.combo, values, samples: n, perSample };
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
  /** When comparing a move the player was considering: its advantage over the expert's pick (levels, paired). */
  yours?: { mean: number; se: number };
}

/** Options for decide(): include a specific move (null = pass) in the evaluation; force the look-ahead. */
export interface DecideOpts {
  include?: Combo | null;
  force?: boolean;
  /** Keep this as the expert's move (the decision already made this turn); only evaluate around it. */
  pin?: Combo | null;
  hasPin?: boolean;
  style?: Style;
}
const moveKey = (c: Combo | null) => (c ? c.cards.map((x) => x.id).sort((a, b) => a - b).join(',') : 'pass');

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
  // Control cards: bombs + combos nobody can beat (given everything played so far).
  const bosses = plan.groups.filter((g) => !isBomb(g) && isBoss(g, k, level));
  f.push(
    `My controls: ${plan.bombs} bomb${plan.bombs === 1 ? '' : 's'}` +
      (bosses.length ? ` + ${bosses.length} unbeatable (${bosses.map((g) => describeCombo(g).replace(/ [\u4e00-\u9fff]+$/, '')).join(', ')})` : '') +
      `, for a hand of about ${plan.plays} plays.`,
  );
  // What opponents have shown they can't beat (passes / bombing instead).
  const opps = [(v.seat + 1) % 4, (v.seat + 3) % 4].filter((o) => !k.out[o]);
  for (const o of opps) {
    const m = k.floors.get(o);
    if (!m?.size) continue;
    const list = [...m.entries()].map(([tk, fl]) => `${tk.split(':')[0].replace(/([A-Z])/g, ' $1').toLowerCase()} above ${fl.key}`);
    f.push(`${rel(v.seat, o)} has passed on: ${list.slice(0, 4).join('; ')}.`);
  }
  if (k.out[partnerOf(v.seat)]) f.push('Partner is already out.');
  const out = v.finished.map((s, i) => `${rel(v.seat, s)} ${['1st', '2nd', '3rd'][i]}`);
  if (out.length) f.push(`Finished: ${out.join(', ')}.`);
  if (anyBombPossible(k, level)) f.push('Opponents could still hold a bomb.');
  return f;
}

/** Full decision for the play phase. */
/** maxSamples fixes the amount of search (for reproducible tests); otherwise it is time-limited. */
export function decide(v: PlayerView, diff: Difficulty, rng: Rng, budgetMs = 650, maxSamples = 150, opts: DecideOpts = {}): Decision {
  const k = know(v);
  const comparing = opts.include !== undefined;
  const moves = rankMoves(v, diff, k, opts.include ?? undefined, true, opts.style ?? 'balanced');
  const yourMove = comparing ? moves.find((m) => moveKey(m.combo) === moveKey(opts.include!)) : undefined;
  const facts = factsFor(v, k);
  const alts = (ms: Move[]): Alternative[] => {
    const top5 = ms.slice(0, 5);
    if (yourMove && !top5.includes(yourMove)) top5.push(yourMove);
    return top5.map((m) => ({ combo: m.combo, reason: m.reason, score: m.score }));
  };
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
  if (diff === 'expert' && moves[0].score < 100 && (opts.force || anyLow || close || bombDecision)) {
    // Always include pass as an option when legal (and the player's own idea when comparing).
    const pass = moves.find((m) => !m.combo);
    const cands = pass && !top.includes(pass) ? [...top, pass] : [...top];
    if (yourMove && !cands.includes(yourMove)) cands.push(yourMove);
    const pinMove = opts.hasPin ? moves.find((m) => moveKey(m.combo) === moveKey(opts.pin ?? null)) : undefined;
    if (pinMove && !cands.includes(pinMove)) cands.push(pinMove);
    const r = monteCarlo(v, k, cands, rng, budgetMs, maxSamples);
    // The expert rules' choice stands unless the simulation shows, with confidence, that another
    // move is better (paired over the same imagined deals: > 2 standard errors and a real margin).
    const h = cands.reduce((bi, m, i) => (m.score > cands[bi].score ? i : bi), 0);
    let pi = h;
    let bestAdv = 0;
    cands.forEach((_, j) => {
      if (j === h) return;
      const a = pairedAdvantage(r, j, h);
      // The look-ahead's stand-in players are simplified, so its errors aren't just noise: the more
      // the expert rules prefer their move, the bigger the margin needed to overrule them.
      const gap = Math.max(0, cands[h].score - cands[j].score);
      const needed = Math.max(0.08, 2 * a.se, 0.1 + 0.2 * gap);
      if (a.mean > needed && a.mean > bestAdv) {
        bestAdv = a.mean;
        pi = j;
      }
    });
    if (pinMove) pi = cands.indexOf(pinMove); // the expert already decided this turn: stay consistent
    const pick = { combo: cands[pi].combo, reason: pi === h ? cands[h].reason : `${cands[pi].reason} (simulation: clearly better)` };
    const sorted = [...r.values].sort((a, b) => b.value - a.value);
    const alternatives = sorted.map((x) => ({
      combo: x.combo,
      reason: x.reason,
      score: cands.find((m) => m.combo === x.combo)!.score,
      value: x.value,
    }));
    facts.push(`Simulated ${r.samples} possible deals of the hidden cards and played each one out.`);
    const outP = cands[pi].combo ? beatersOut(cands[pi].combo!, k, v.level) : null;
    if (outP !== null) facts.push(outP ? `Cards still out that could beat ${describeCombo(cands[pi].combo)}: ${outP} (plus any bomb).` : `Nothing still out can beat ${describeCombo(cands[pi].combo)} except a bomb.`);
    const yi = yourMove ? cands.indexOf(yourMove) : -1;
    const yours = yi >= 0 ? pairedAdvantage(r, yi, pi) : undefined;
    return { combo: pick.combo, reason: pick.reason, searched: true, alternatives, facts, samples: r.samples, yours };
  }
  const m = softPick(moves, diff === 'strong' ? 0.25 : 0.1, rng);
  const outM = m.combo ? beatersOut(m.combo, k, v.level) : null;
  if (outM !== null) facts.push(outM ? `Cards still out that could beat ${describeCombo(m.combo)}: ${outM} (plus any bomb).` : `Nothing still out can beat ${describeCombo(m.combo)} except a bomb.`);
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

export function makeBot(diff: Difficulty, budgetMs = budgetFor(diff), maxSamples = 150, style: Style = 'balanced'): Bot {
  return {
    play(v, rng): Action {
      const d = decide(v, diff, rng, budgetMs, maxSamples, { style });
      return d.combo ? playAction(d.combo) : { type: 'pass' };
    },
    tribute: (v) => chooseTribute(v),
    giveBack: (v, rng) => (diff === 'casual' ? returnOptions(v.hand, v.level)[Math.floor(rng() * returnOptions(v.hand, v.level).length)].id : chooseReturn(v)),
  };
}

