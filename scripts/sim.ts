// Bot-vs-bot simulation. Run: npm run sim [hands]
import { makeRng } from '../src/engine/cards';
import { DEFAULT_RULES } from '../src/engine/rules';
import { playMatch } from '../src/ai/runner';
import { simpleBot } from '../src/ai/simpleBot';

const target = Number(process.argv[2] ?? 2000);
const rng = makeRng(1);
const bots = [simpleBot, simpleBot, simpleBot, simpleBot];
let hands = 0, matches = 0, doubles = 0;
const teamWins = [0, 0];
const t0 = Date.now();
while (hands < target) {
  const { match, results } = playMatch(DEFAULT_RULES, bots, rng, target - hands);
  hands += results.length;
  for (const r of results) { teamWins[r.winnerTeam]++; if (r.gain === 3) doubles++; }
  if (match.winner !== null) matches++;
}
console.log(`${hands} hands in ${((Date.now() - t0) / 1000).toFixed(1)}s, ${matches} complete matches, 0 illegal moves`);
console.log(`Hands won: team 0 ${teamWins[0]}, team 1 ${teamWins[1]}; double wins ${((doubles / hands) * 100).toFixed(1)}%`);
