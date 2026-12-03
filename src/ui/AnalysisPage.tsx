// Full-screen analysis: the expert's move (and your idea, when comparing) with the reasoning,
// the strategy behind each difference, every option compared, and what the expert knew.

import { useState } from 'react';
import { Card, cardPower, isWild } from '../engine/cards';
import { Combo } from '../engine/combos';
import { Comparison } from '../ai/compare';
import { Explanation } from '../ai/explain';
import { GroupsAdvice } from '../ai/groups';
import { displayOrder } from './order';
import { CardView } from './CardView';
import { useTx } from './i18n';
import { useNames } from './names';

export interface AnalysisData {
  kind: 'expert' | 'compare' | 'coach' | 'groups';
  /** Missing for a groups check outside your turn. */
  exp?: Explanation;
  /** Groups check: the advice on the player's own groups. */
  groups?: GroupsAdvice;
  /** Title for the second move (default "You"). */
  mineTitle?: string;
  cmp?: Comparison;
  expertCombo: Combo | null;
  mineCombo?: Combo | null;
  /** Coach only: what I played (the hand has changed since). */
  mineLabel?: string;
  /** What was on the table to beat, if anything. */
  top?: { seat: number; combo: Combo } | null;
  hand?: Card[];
  level: number;
}

function Cards({ combo, level, empty }: { combo: Combo | null | undefined; level: number; empty: string }) {
  if (!combo) return <div className="an-pass">{empty}</div>;
  return (
    <div className="an-cards">
      {displayOrder(combo, level).map((c) => (
        <div className="an-card" key={c.id}>
          <CardView card={c} level={level} />
        </div>
      ))}
    </div>
  );
}

export function AnalysisPage({ data, onClose, onUseExpert }: { data: AnalysisData; onClose: () => void; onUseExpert?: () => void }) {
  const tx = useTx();
  const names = useNames();
  const [showAll, setShowAll] = useState(false);
  const { exp, cmp, level } = data;
  const comparing = !!cmp;
  const factors = cmp ? (showAll ? cmp.factors : cmp.factors.filter((f) => f.favours !== 'even')) : [];
  const shownFactors = cmp && factors.length === 0 ? cmp.factors.slice(0, 3) : factors;
  const highlight = new Set(data.expertCombo?.cards.map((c) => c.id) ?? []);
  const mineIds = new Set(data.mineCombo?.cards.map((c) => c.id) ?? []);
  const handSorted = data.hand
    ? [...data.hand].sort((a, b) => cardPower(b, level) + (isWild(b, level) ? 0.5 : 0) - cardPower(a, level) - (isWild(a, level) ? 0.5 : 0))
    : [];

  return (
    <div className="analysis">
      <div className="an-head">
        <h1>{tx(data.kind === 'compare' ? 'Compare 对比' : data.kind === 'coach' ? 'Coach review 教练复盘' : data.kind === 'groups' ? 'Your groups 理牌' : 'Expert analysis 专家分析')}</h1>
        <div className="an-head-btns">
          {onUseExpert && exp && data.kind !== 'coach' && (
            <button className="pill purple small" onClick={onUseExpert}>
              {tx("Use expert's move")}
            </button>
          )}
          <button className="pill yellow small" onClick={onClose}>
            {tx('Back to table')}
          </button>
        </div>
      </div>

      <div className="an-situation">
        {data.top ? (
          <>
            <span className="an-label">{tx('To beat:')}</span> {names[data.top.seat]}'s
            <Cards combo={data.top.combo} level={level} empty="" />
          </>
        ) : data.kind === 'coach' || !exp ? null : (
          <span className="an-label">{tx("You're leading: any combo is allowed.")}</span>
        )}
      </div>

      {data.groups && <GroupsSection adv={data.groups} level={level} />}

      {exp && (
      <>
      <div className={`an-moves ${comparing || data.kind === 'coach' ? 'two' : ''}`}>
        <section className="an-move expert">
          <div className="an-who">{tx('Expert 专家')}</div>
          <div className="an-move-name">{tx(exp.headline.replace(/^Expert: /, ''))}</div>
          {data.expertCombo && <Cards combo={data.expertCombo} level={level} empty="" />}
        </section>
        {(comparing || data.kind === 'coach') && (
          <section className={`an-move you ${cmp?.outcome ?? 'expert'}`}>
            <div className="an-who">{tx(data.mineTitle ?? 'You 你')}</div>
            <div className="an-move-name">{tx(cmp?.you ?? data.mineLabel ?? '')}</div>
            {data.mineCombo ? <Cards combo={data.mineCombo} level={level} empty="" /> : null}
          </section>
        )}
      </div>

      {cmp && <div className={`an-verdict ${cmp.outcome}`}>{tx(cmp.verdict)}</div>}

      <section className="an-block">
        <h2>{tx('Why the expert plays this 为什么')}</h2>
        <ul>
          {exp.points.map((p, i) => (
            <li key={i}>{tx(p)}</li>
          ))}
          {exp.whyNot.map((p, i) => (
            <li key={'n' + i} className="why-not">
              {tx(p)}
            </li>
          ))}
        </ul>
      </section>

      {cmp && !cmp.same && (
        <section className="an-block">
          <h2>{tx('Your idea vs the expert: the strategy 策略')}</h2>
          {cmp.yourReason && (
            <p className="an-yours">
              <b>{tx('Your move, through the expert’s eyes:')}</b> {tx(cmp.yourReason)}.
            </p>
          )}
          <div className="an-factors">
            {shownFactors.map((f, i) => (
              <div key={i} className={`an-factor ${f.favours}`}>
                <div className="an-topic">
                  {tx(f.topic)}
                  <span className="an-fav">{f.favours === 'expert' ? tx(' · favours the expert') : f.favours === 'you' ? tx(' · favours yours') : ''}</span>
                </div>
                <div className="an-row">
                  <span className="cmp-tag you">You</span> {tx(f.you)}
                </div>
                <div className="an-row">
                  <span className="cmp-tag exp">Expert</span> {tx(f.expert)}
                </div>
                <div className="cmp-principle">💡 {tx(f.principle)}</div>
              </div>
            ))}
          </div>
          {cmp.factors.length > shownFactors.length && (
            <button className="why-more" onClick={() => setShowAll(true)}>
              {tx('▸ Show the factors where both moves are equal too')}
            </button>
          )}
          {cmp.lookahead && <p className="an-look">{tx(cmp.lookahead)}</p>}
        </section>
      )}

      <div className="an-two">
        <section className="an-block">
          <h2>{tx(exp.searched ? 'Every option compared (average levels for your team)' : 'Every option compared (expert rule score)')}</h2>
          <table className="an-table">
            <tbody>
              {exp.options.map((o, i) => (
                <tr key={i} className={`${o.chosen ? 'chosen' : ''} ${data.mineCombo !== undefined && sameIds(o.label, cmp?.you) ? 'mine' : ''}`}>
                  <td>{o.chosen ? '✓ ' : ''}{tx(o.label)}</td>
                  <td className="an-num">{o.number}</td>
                  <td className="an-reason">{tx(o.reason)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section className="an-block">
          <h2>{tx('What the expert knew')}</h2>
          <ul>
            {exp.facts.map((f, i) => (
              <li key={i}>{tx(f)}</li>
            ))}
          </ul>
        </section>
      </div>

      </>
      )}

      {handSorted.length > 0 && (
        <section className="an-block">
          <h2>{tx('Your hand')} <small>{tx('(expert’s cards outlined in purple, yours in blue)')}</small></h2>
          <div className="an-hand">
            {handSorted.map((c) => (
              <div key={c.id} className={`an-hcard ${highlight.has(c.id) ? 'hl-exp' : ''} ${mineIds.has(c.id) ? 'hl-mine' : ''}`}>
                <CardView card={c} level={level} />
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

const sameIds = (a: string, b?: string) => !!b && a === b;

function GroupsSection({ adv, level }: { adv: GroupsAdvice; level: number }) {
  const tx = useTx();
  const tag = { agree: '✓ Expert agrees', fine: '✓ Fine', costly: '✗ Costs plays', invalid: '✗ Not one play' } as const;
  return (
    <section className="an-block">
      <h2>{tx('Your groups, through the expert’s eyes 理牌')}</h2>
      <ul>
        {adv.summary.map((p, i) => (
          <li key={i}>{tx(p)}</li>
        ))}
      </ul>
      <div className="an-groups">
        {adv.groups.map((g, i) => (
          <div key={i} className={`an-group ${g.verdict}`}>
            <div className="an-topic">
              {tx(g.label ?? 'Group')} <span className="an-fav">{tx(tag[g.verdict])}</span>
            </div>
            <div className="an-cards small">
              {g.cards.map((c) => (
                <div className="an-card" key={c.id}>
                  <CardView card={c} level={level} />
                </div>
              ))}
            </div>
            <ul>
              {g.points.map((p, j) => (
                <li key={j}>{tx(p)}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="an-topic" style={{ marginTop: 6 }}>{tx('The expert’s plan for your whole hand')}</div>
      <div className="an-plan">
        {adv.expertPlan.map((g, i) => (
          <div key={i} className="an-plan-g">
            <div className="an-cards small">
              {displayOrder(g, level).map((c) => (
                <div className="an-card" key={c.id}>
                  <CardView card={c} level={level} />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
