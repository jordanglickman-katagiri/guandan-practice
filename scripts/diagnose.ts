// Count suspicious behaviours in bot-vs-bot hands. Run: npx tsx scripts/diagnose.ts [hands] [diff] [budget]
import { makeRng } from '../src/engine/cards';
import { isBomb } from '../src/engine/combos';
import { newMatch, settleHand, MatchState } from '../src/engine/match';
import { DEFAULT_RULES, partnerOf, teamOf } from '../src/engine/rules';
import { Difficulty, makeBot } from '../src/ai/expert';
import { playRound } from '../src/ai/runner';

const [N = 60, diff = 'expert', budget = 120] = process.argv.slice(2).map((x, i) => (i === 1 ? x : Number(x))) as [number, Difficulty, number];
const bot = makeBot(diff as Difficulty, budget);
const bots = [bot, bot, bot, bot];
const c = { hands: 0, doubles: 0, plays: 0, bombs: 0, earlyBombs: 0, bombOnBomb: 0, beatPartner: 0, beatPartnerOK: 0, oppFirst: 0, oppDouble: 0, missedBlock: 0, gain: [0, 0, 0, 0] };
let match: MatchState = newMatch();
const rng = makeRng(42);
for (let h = 0; h < N; h++) {
  const counts = [27, 27, 27, 27];
  const r = playRound(match, DEFAULT_RULES, bots, rng);
  // Replay the log with counts.
  let top: { seat: number; combo: any } | null = null;
  const tribute = r.tribute?.transfers ?? [];
  for (const t of tribute) { counts[t.from]--; counts[t.to]++; }
  const finished: number[] = [];
  for (const e of r.log) {
    if (e.kind === 'play') {
      c.plays++;
      if (isBomb(e.combo)) {
        c.bombs++;
        const oppCounts = [0, 1, 2, 3].filter((s) => teamOf(s) !== teamOf(e.seat) && !finished.includes(s)).map((s) => counts[s]);
        if (Math.min(...oppCounts) >= 18 && top) c.earlyBombs++;
        if (top && isBomb(top.combo) && teamOf(top.seat) !== teamOf(e.seat)) c.bombOnBomb++;
      }
      if (top && top.seat === partnerOf(e.seat)) {
        c.beatPartner++;
        if (counts[e.seat] - e.combo.size === 0) c.beatPartnerOK++;
      }
      counts[e.seat] -= e.combo.size;
      top = { seat: e.seat, combo: e.combo };
    } else if (e.kind === 'out') finished.push(e.seat);
    else if (e.kind === 'trickEnd') top = null;
  }
  const s = settleHand(match, r.finished, DEFAULT_RULES);
  c.hands++;
  c.gain[s.result.gain]++;
  if (s.result.gain === 3) c.doubles++;
  match = s.match.winner !== null ? newMatch() : s.match;
}
console.log(`${diff} x4, ${c.hands} hands: double wins ${((c.doubles / c.hands) * 100).toFixed(0)}% | 1st+3rd ${c.gain[2]} | 1st+4th ${c.gain[1]}`);
console.log(`bombs ${c.bombs} (${(c.bombs / c.hands).toFixed(2)}/hand), early bombs (opps ≥18 cards) ${c.earlyBombs}, bomb-on-bomb ${c.bombOnBomb}`);
console.log(`beat partner ${c.beatPartner} times (${c.beatPartnerOK} to go out) out of ${c.plays} plays`);
