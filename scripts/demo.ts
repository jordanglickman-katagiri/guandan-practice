// Console demo: four simple bots play one hand. Run: npm run demo [seed]
import { cardLabel, makeRng, rankLabel, sortCards } from '../src/engine/cards';
import { Combo } from '../src/engine/combos';
import { newMatch, settleHand } from '../src/engine/match';
import { DEFAULT_RULES } from '../src/engine/rules';
import { playRound } from '../src/ai/runner';
import { simpleBot } from '../src/ai/simpleBot';

const NAMES = ['Me (bottom)', 'Right opp.', 'Partner (top)', 'Left opp.'];
const TYPE: Record<string, string> = {
  single: 'Single 单张', pair: 'Pair 对子', triple: 'Triple 三张', fullHouse: 'Full house 三带二',
  straight: 'Straight 顺子', consecutivePairs: 'Consec. pairs 木板', steelPlate: 'Steel plate 钢板',
  bomb: 'BOMB 炸弹', straightFlush: 'Straight flush 同花顺', jokerBomb: 'JOKER BOMB 天王炸',
};
const show = (c: Combo) =>
  `${TYPE[c.type]}${c.type === 'bomb' ? ` (${c.size})` : ''}: ${c.cards.map(cardLabel).join(' ')}` +
  (c.wilds.length ? `  [★ = ${c.wilds.map((w) => rankLabel(w.rank)).join(', ')}]` : '');

const seed = Number(process.argv[2] ?? Date.now() % 100000);
const rng = makeRng(seed);
const match = newMatch();
let printed = 0;
let header = false;
const r = playRound(match, DEFAULT_RULES, [simpleBot, simpleBot, simpleBot, simpleBot], rng, (st) => {
  if (!header) {
    header = true;
    console.log(`Seed ${seed}. Level ${rankLabel(st.level)} (♥${rankLabel(st.level)} are wild)`);
    st.dealt.forEach((h, i) => console.log(`${NAMES[i].padEnd(14)} ${sortCards(h, st.level).map(cardLabel).join(' ')}`));
    if (st.flip) console.log(`\nFlipped ${cardLabel(st.flip.card)} → ${NAMES[st.flip.seat]} leads.\n`);
  }
  for (const e of st.log.slice(printed)) {
    if (e.kind === 'play') console.log(`${NAMES[e.seat].padEnd(14)} ${show(e.combo)}   (${st.hands[e.seat].length} left)`);
    else if (e.kind === 'pass') console.log(`${NAMES[e.seat].padEnd(14)} pass 过`);
    else if (e.kind === 'out') console.log(`   >>> ${NAMES[e.seat]} is out — place ${e.place}`);
    else console.log(`   --- trick to ${NAMES[e.winner]}${e.inherited ? `; 接风: partner ${NAMES[e.leader]} leads` : ''}`);
  }
  printed = st.log.length;
});
const { result } = settleHand(match, r.finished, DEFAULT_RULES);
console.log(`\nFinish: ${r.finished.map((s) => NAMES[s]).join(' > ')}`);
console.log(`Team ${result.winnerTeam === 0 ? 'Us' : 'Them'} +${result.gain}: levels Us ${rankLabel(result.levelsAfter[0])} · Them ${rankLabel(result.levelsAfter[1])}`);
