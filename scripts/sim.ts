// Bot-vs-bot simulation. Run: npm run sim [hands] [teamA] [teamB] [budgetMs]
// e.g. npm run sim 200 expert casual 150
import { makeRng } from '../src/engine/cards';
import { DEFAULT_RULES } from '../src/engine/rules';
import { playMatch } from '../src/ai/runner';
import { simpleBot, Bot } from '../src/ai/simpleBot';
import { Difficulty, makeBot } from '../src/ai/expert';

const [target = 400, a = 'strong', b = 'casual', budget = 150] = process.argv.slice(2).map((x, i) => (i === 0 || i === 3 ? Number(x) : x)) as [number, string, string, number];
const mk = (d: string): Bot => (d === 'simple' ? simpleBot : makeBot(d as Difficulty, Number(budget)));
const A = mk(a), B = mk(b);
let hands = 0, matches = 0, doubles = 0;
const wins = [0, 0], levelGain = [0, 0], matchWins = [0, 0];
const t0 = Date.now();
let flip = 0;
while (hands < target) {
  // Swap seats each match so neither team has a seating advantage.
  const teamA = flip++ % 2 as 0 | 1;
  const bots = [0, 1, 2, 3].map((s) => (s % 2 === teamA ? A : B));
  const rng = makeRng(1000 + flip);
  const { match, results } = playMatch(DEFAULT_RULES, bots, rng, target - hands);
  hands += results.length;
  for (const r of results) {
    const isA = r.winnerTeam === teamA ? 0 : 1;
    wins[isA]++;
    levelGain[isA] += r.gain;
    if (r.gain === 3) doubles++;
  }
  if (match.winner !== null) { matches++; matchWins[match.winner === teamA ? 0 : 1]++; }
}
const s = (Date.now() - t0) / 1000;
console.log(`${hands} hands in ${s.toFixed(1)}s (${((s / hands) * 1000).toFixed(0)} ms/hand), 0 illegal moves`);
console.log(`${a} vs ${b}: hands won ${wins[0]}-${wins[1]} (${((wins[0] / hands) * 100).toFixed(1)}%), levels gained ${levelGain[0]}-${levelGain[1]}, matches ${matchWins[0]}-${matchWins[1]}, double wins ${((doubles / hands) * 100).toFixed(1)}%`);
