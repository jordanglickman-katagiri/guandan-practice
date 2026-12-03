// Validate an exported journal: rebuild every hand from the saved deal + tribute + log and replay
// each action through the rules engine. Run: npx tsx scripts/check-journal.ts <file.json>
import { readFileSync } from 'node:fs';
import { DECK } from '../src/engine/cards';
import { RoundState, applyAction } from '../src/engine/round';
import { analyze } from '../src/engine/combos';

const data = JSON.parse(readFileSync(process.argv[2], 'utf8'));
let ok = 0, bad = 0, decisions = 0, withExpert = 0, aidsUsed = 0;
for (const h of data.hands) {
  const hands = h.dealt.map((ids: number[]) => ids.map((id) => DECK[id]));
  for (const t of h.tribute?.transfers ?? []) {
    hands[t.from] = hands[t.from].filter((c: { id: number }) => c.id !== t.card);
    hands[t.to].push(DECK[t.card]);
  }
  const first = h.log.find((e: unknown[]) => e[0] === 'p' || e[0] === 'x');
  let r: RoundState = { level: h.level, levelTeam: h.levelTeam, phase: 'play', hands, dealt: hands, flip: null, tribute: null, turn: first ? first[1] : 0, lastPlay: null, passesInRow: 0, finished: [], log: [] };
  try {
    for (const e of h.log) {
      if (e[0] === 'p') {
        const cards = e[2].map((id: number) => DECK[id]);
        const c = analyze(cards, h.level).find((x) => x.type === e[3] && x.key === e[4])!;
        r = applyAction(r, e[1], { type: 'play', cardIds: e[2], comboType: c.type, key: c.key });
      } else if (e[0] === 'x') r = applyAction(r, e[1], { type: 'pass' });
    }
    if (h.finish && JSON.stringify(r.finished) !== JSON.stringify(h.finish)) throw new Error('finish mismatch');
    ok++;
  } catch (err) {
    bad++;
    console.log('hand', h.key, 'failed:', (err as Error).message);
  }
  decisions += h.decisions.length;
  withExpert += h.decisions.filter((d: { expert?: unknown }) => d.expert).length;
  aidsUsed += h.decisions.filter((d: { aids: { hints: number; expert: boolean; compare: unknown[] } }) => d.aids.hints || d.aids.expert || d.aids.compare.length).length;
}
const size = readFileSync(process.argv[2]).length;
console.log(JSON.stringify({ hands: data.hands.length, replayedOk: ok, failed: bad, decisions, withExpert, aidsUsed, sizeKB: Math.round(size / 1024), sample: data.hands[0]?.decisions[0] }));
