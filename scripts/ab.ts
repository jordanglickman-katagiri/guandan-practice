// A/B test on the same deals with seats swapped.
// Run: npx tsx scripts/ab.ts <oldSrcDir|self> [hands] [seed] [budgetA] [diffA] [diffB] [budgetB]
import { makeRng } from '../src/engine/cards';
import { DEFAULT_RULES } from '../src/engine/rules';
import { playMatch } from '../src/ai/runner';
import { Difficulty, makeBot } from '../src/ai/expert';

const [oldDir, nStr = '80', seedStr = '1', budgetStr = '100', diffA = 'expert', diffB = 'expert', budgetBStr, styleA = 'balanced'] = process.argv.slice(2);
const N = Number(nStr), seed = Number(seedStr), budgetA = Number(budgetStr), budgetB = Number(budgetBStr ?? budgetStr);
const other = oldDir === 'self' ? { makeBot } : await import(oldDir + '/ai/expert.ts');
const A = makeBot(diffA as Difficulty, budgetA, 150, styleA as never), B = other.makeBot(diffB, budgetB);
let hands = 0, winsA = 0, gainA = 0, gainB = 0;
for (let m = 0; hands < N; m++) {
  for (const team of [0, 1]) {
    const bots = [0, 1, 2, 3].map((s) => (s % 2 === team ? A : B));
    const { results } = playMatch(DEFAULT_RULES, bots, makeRng(seed * 1000 + m), 6);
    for (const r of results) {
      hands++;
      if (r.winnerTeam === team) { winsA++; gainA += r.gain; } else gainB += r.gain;
    }
  }
}
console.log(JSON.stringify({ hands, winsA, gainA, gainB }));
