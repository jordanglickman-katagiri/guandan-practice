import { Card, DECK } from '../engine/cards';
import { CardView } from './CardView';

const RANKS: Record<string, number> = { J: 11, Q: 12, K: 13, A: 14 };
/** ex('7S 7D 8H') → distinct Card objects. */
function ex(spec: string): Card[] {
  const used = new Set<number>();
  return spec.split(' ').map((t) => {
    const [rank, suit] = t === 'SJ' ? [15, 'J'] : t === 'BJ' ? [16, 'J'] : [RANKS[t.slice(0, -1)] ?? Number(t.slice(0, -1)), t.slice(-1)];
    const c = DECK.find((d) => d.rank === rank && d.suit === suit && !used.has(d.id))!;
    used.add(c.id);
    return c;
  });
}

const L = 8; // examples are at level 8, so 8♥ is wild

function Row({ spec, level = L }: { spec: string; level?: number }) {
  return (
    <div className="rp-cards">
      {ex(spec).map((c) => (
        <div className="rp-card" key={c.id}>
          <CardView card={c} level={level} />
        </div>
      ))}
    </div>
  );
}

const COMBOS: [string, string, string, string][] = [
  ['Single', '单张 dānzhāng', '1 card', '9S'],
  ['Pair', '对子 duìzi', '2 of a rank. Two Big or two Small Jokers are a pair; Big + Small is not.', 'QS QD'],
  ['Triple', '三张 sānzhāng', '3 of a rank (alone, or with a pair; never with a single)', '5S 5H 5C'],
  ['Full house', '三带二 sān dài èr', 'Triple + pair. Compared by the triple only.', '10S 10D 10C 4S 4H'],
  ['Straight', '顺子 shùnzi', 'Exactly 5 in a row, any suits. A can be high (10-J-Q-K-A) or low (A-2-3-4-5). No wrapping.', '6S 7D 8C 9S 10H'],
  ['Consecutive pairs', '木板 mùbǎn (连对)', 'Exactly 3 pairs in a row. AA-22-33 is lowest, QQ-KK-AA highest.', '3S 3D 4C 4S 5D 5H'],
  ['Steel plate', '钢板 gāngbǎn', 'Exactly 2 triples in a row. AAA-222 lowest, KKK-AAA highest.', 'JS JD JC QS QD QH'],
];

const BOMBS: [string, string][] = [
  ['4-card bomb 4炸', '9S 9D 9C 9H'],
  ['5-card bomb 5炸', '4S 4D 4C 4H 4S'],
  ['Straight flush 同花顺', '3D 4D 5D 6D 7D'],
  ['6-card bomb and up (to 10)', 'KS KD KC KH KS KD'],
  ['Joker bomb 天王炸 (beats everything)', 'SJ SJ BJ BJ'],
];

const GLOSSARY: [string, string, string][] = [
  ['过', 'guò', 'Pass (what you say)'],
  ['不出', 'bùchū', 'Pass (button: "not playing")'],
  ['出牌', 'chūpái', 'Play cards'],
  ['提示', 'tíshì', 'Hint'],
  ['理牌', 'lǐpái', 'Sort / arrange your hand'],
  ['炸弹', 'zhàdàn', 'Bomb'],
  ['同花顺', 'tónghuāshùn', 'Straight flush'],
  ['顺子', 'shùnzi', 'Straight'],
  ['连对 / 木板', 'liánduì / mùbǎn', 'Consecutive pairs ("wooden board")'],
  ['钢板', 'gāngbǎn', 'Steel plate (two consecutive triples)'],
  ['三带二', 'sān dài èr', 'Full house ("three bring two")'],
  ['级牌', 'jípái', 'Level card (trump rank)'],
  ['逢人配', 'féng rén pèi', 'Wild card: the ♥ level card ("matches anyone")'],
  ['头游', 'tóuyóu', '1st place'],
  ['二游', 'èryóu', '2nd place'],
  ['三游', 'sānyóu', '3rd place'],
  ['末游', 'mòyóu', 'Last place'],
  ['进贡', 'jìngòng', 'Pay tribute'],
  ['还贡', 'huángòng', 'Return tribute'],
  ['抗贡', 'kànggòng', 'Refuse tribute (anti-tribute)'],
  ['接风', 'jiēfēng', 'Inherit the lead (partner leads after you go out)'],
  ['报牌', 'bàopái', 'Announce card count (10 or fewer)'],
  ['双上', 'shuāngshàng', 'Double win: your team 1st and 2nd'],
  ['双下', 'shuāngxià', 'Double loss: your team 3rd and last'],
  ['上家 / 下家', 'shàngjiā / xiàjiā', 'Player before you / after you'],
  ['对家', 'duìjiā', 'Your partner (sitting opposite)'],
];

export function RulesPage({ onClose }: { onClose: () => void }) {
  return (
    <div className="rules-page">
      <div className="rp-head">
        <h1>Guan Dan rules 掼蛋规则</h1>
        <button className="pill yellow small" onClick={onClose}>Close</button>
      </div>

      <section>
        <h2>The basics</h2>
        <p>
          Two decks + 4 jokers (108 cards), 27 each. Partners sit opposite. Play goes counterclockwise: you → right → partner → left. Lead
          any combo; each next player beats it with the same type (and length) or passes. After three passes in a row, the last player to
          play leads again. Goal: get rid of all your cards — and get your partner out early too.
        </p>
      </section>

      <section>
        <h2>Level card 级牌 and wild cards 逢人配</h2>
        <p>
          Each team has a level (2 → A). A hand is played at the level of the team that finished 1st last hand. The level rank is trump:
          Big Joker &gt; Small Joker &gt; level card &gt; A &gt; K … &gt; 2. Level cards have a green 级 corner.
        </p>
        <p>The two ♥ level cards are <b>wild</b> (red star): they can stand for any card except a joker. Examples at level 8:</p>
        <Row spec="8S 8D 8H" />
        <p>In a sequence every card uses its natural position, so at level 8 this is a normal straight (the wild fills the 9):</p>
        <Row spec="6S 7D 8C 8H 10S" />
      </section>

      <section>
        <h2>Combinations</h2>
        {COMBOS.map(([en, zh, def, spec]) => (
          <div key={en} className="rp-combo">
            <div className="rp-name">
              <b>{en}</b> <span className="zh">{zh}</span>
              <div className="rp-def">{def}</div>
            </div>
            <Row spec={spec} />
          </div>
        ))}
      </section>

      <section>
        <h2>Bombs 炸弹 (lowest → highest)</h2>
        <p>Any bomb beats any non-bomb. Same-size bombs compare by rank (the level rank beats A). Bombs can't carry extra cards.</p>
        {BOMBS.map(([name, spec]) => (
          <div key={name} className="rp-combo">
            <div className="rp-name"><b>{name}</b></div>
            <Row spec={spec} />
          </div>
        ))}
        <p>Two or three jokers are not a bomb; only all four.</p>
      </section>

      <section>
        <h2>Inherit the lead 接风</h2>
        <p>
          If you play your last cards and everyone else passes, your <b>partner</b> leads next. So try to make your last play one nobody can
          beat — and never beat your partner's last cards.
        </p>
      </section>

      <section>
        <h2>Scoring and the A rule</h2>
        <ul>
          <li>Only the team of the 1st-place player levels up: 1st + 2nd (双上) <b>+3</b>, 1st + 3rd <b>+2</b>, 1st + last <b>+1</b>.</li>
          <li>Levels stop at A. At A you must win a hand <b>played at A</b> with one partner 1st and the other <b>not last</b>.</li>
          <li>House rule (default on): fail 3 hands played at your A → back to 2.</li>
        </ul>
      </section>

      <section>
        <h2>Tribute 进贡 · Return 还贡 · Anti-tribute 抗贡</h2>
        <ul>
          <li>Every hand after the first. If one team finished 1st and 2nd, <b>both</b> losers pay tribute: the higher card goes to 1st, the lower to 2nd (equal cards go clockwise).</li>
          <li>Otherwise last place pays tribute to 1st.</li>
          <li>Tribute = your highest card, never the ♥ wild. With tied copies, you choose.</li>
          <li>Each receiver gives back one card of 10 or lower.</li>
          <li>Anti-tribute: if the losing team holds both Big Jokers (one player with both, or one each), there is no tribute.</li>
          <li>Who leads: the tributor (single), the player who paid 1st place (double), or last hand's 1st place (anti-tribute).</li>
        </ul>
      </section>

      <section>
        <h2>Glossary 词汇</h2>
        <table className="glossary">
          <tbody>
            {GLOSSARY.map(([zh, py, en]) => (
              <tr key={zh}>
                <td className="g-zh">{zh}</td>
                <td className="g-py">{py}</td>
                <td>{en}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
