import { Card, cardLabel, cardPower, isWild } from '../engine/cards';
import { describeCombo } from '../ai/describe';
import { PLAYERS } from './Avatar';
import { useNames } from './names';
import { CardView } from './CardView';
import { GameState, Mistake } from './useGame';
import { useTx } from './i18n';
import { TurningPoints } from './TurningPoints';
import { displayOrder } from './order';

const ROLES = ['Me', 'Right opp.', 'Partner', 'Left opp.'];

function sorted(h: Card[], level: number) {
  return [...h].sort((a, b) => cardPower(b, level) + (isWild(b, level) ? 0.5 : 0) - cardPower(a, level) - (isWild(a, level) ? 0.5 : 0));
}

export function ReviewScreen({ g, mistakes, onClose }: { g: GameState; mistakes: Mistake[]; onClose: () => void }) {
  const tx = useTx();
  const names = useNames();
  const r = g.round;
  const level = r.level;
  const worst = [...mistakes].sort((a, b) => (b.unit === 'levels' ? b.diff * 4 : b.diff) - (a.unit === 'levels' ? a.diff * 4 : a.diff)).slice(0, 3);
  const flagged = new Map(mistakes.map((m) => [m.logIndex, m]));
  let trick = 1;
  return (
    <div className="rules-page review">
      <div className="rp-head">
        <h1>{tx(`Hand review 复盘 · Hand ${g.match.handNumber + 1}`)}</h1>
        <button className="pill yellow small" onClick={onClose}>Close</button>
      </div>

      <section>
        <h2>{tx('Turning points 关键时刻')}</h2>
        <TurningPoints g={g} />
      </section>

      <section>
        <h2>{tx('Coach notes during the hand')}</h2>
        {worst.length === 0 && <p>No meaningful mistakes flagged by the coach this hand. Nicely played!</p>}
        {worst.map((m, i) => (
          <div key={i} className="mistake">
            <div>
              <b>{i + 1}.</b> You played <b>{tx(m.mine)}</b>; expert would play <b>{tx(m.expert)}</b>.
            </div>
            <div className="m-why">{tx(m.reason)}.</div>
            <div className="m-cost">
              Estimated cost: {m.unit === 'levels' ? `≈ ${m.diff.toFixed(2)} levels (simulated)` : `${m.diff.toFixed(1)} heuristic points`}
            </div>
          </div>
        ))}
      </section>

      <section>
        <h2>Original hands (as dealt)</h2>
        {r.dealt.map((h, s) => (
          <div key={s} className="rv-hand">
            <div className="rv-name">
              {names[s]} <small>({ROLES[s]})</small>
            </div>
            <div className="rv-cards">
              {sorted(h, level).map((c) => (
                <div className="rv-card" key={c.id}>
                  <CardView card={c} level={level} small />
                </div>
              ))}
            </div>
          </div>
        ))}
      </section>

      <section>
        <h2>Timeline</h2>
        {r.tribute && r.tribute.kind !== 'none' && (
          <div className="tl-row tl-note">
            {tx(
              r.tribute.kind === 'anti'
                ? `Anti-tribute 抗贡: ${r.tribute.reason}`
                : r.tribute.transfers.map((t) => `${names[t.from]} → ${names[t.to]} ${t.kind === 'tribute' ? 'tribute 进贡' : 'return 还贡'} ${cardLabel(t.card)}`).join(' · '),
            )}
          </div>
        )}
        {r.flip && <div className="tl-row tl-note">Flipped {cardLabel(r.flip.card)}: {names[r.flip.seat]} leads.</div>}
        <div className="tl-row tl-trick">Trick 1</div>
        {r.log.map((e, i) => {
          const m = flagged.get(i);
          const mark = m ? <span className="tl-flag" title={`Expert: ${m.expert}`}>⚑ expert: {m.expert}</span> : null;
          if (e.kind === 'play')
            return (
              <div key={i} className={`tl-row ${e.seat === 0 ? 'mine' : ''}`}>
                <span className="tl-who">{names[e.seat]}</span> {tx(describeCombo(e.combo))} <span className="tl-cards">{displayOrder(e.combo, level).map(cardLabel).join(' ')}</span> {mark}
              </div>
            );
          if (e.kind === 'pass')
            return (
              <div key={i} className={`tl-row pass ${e.seat === 0 ? 'mine' : ''}`}>
                <span className="tl-who">{names[e.seat]}</span> pass {mark}
              </div>
            );
          if (e.kind === 'out')
            return (
              <div key={i} className="tl-row tl-note">
                {names[e.seat]} is out ({['1st', '2nd', '3rd', 'last'][e.place - 1]})
              </div>
            );
          trick++;
          return (
            <div key={i} className="tl-row tl-trick">
              {tx(e.inherited ? `接风: ${names[e.leader]} inherits the lead · ` : `${names[e.winner]} wins the trick · `)} Trick {trick}
            </div>
          );
        })}
      </section>
    </div>
  );
}
