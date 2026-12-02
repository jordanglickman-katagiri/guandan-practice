import { useState } from 'react';
import { Explanation } from '../ai/explain';
import { Comparison } from '../ai/compare';
import { useTx } from './i18n';

/** The expert's suggestion (first bubble) and why (second bubble), with full detail on demand. */
export function WhyBubble({ exp, startOpen = false }: { exp: Explanation; startOpen?: boolean }) {
  const tx = useTx();
  const [more, setMore] = useState(startOpen);
  return (
    <div className="why-bubble">
      <div className="why-title">{tx('Why 为什么')}</div>
      <ul className="why-points">
        {exp.points.map((p, i) => (
          <li key={i}>{tx(p)}</li>
        ))}
        {exp.whyNot.map((p, i) => (
          <li key={'n' + i} className="why-not">
            {tx(p)}
          </li>
        ))}
      </ul>
      <button className="why-more" onClick={() => setMore((m) => !m)}>
        {more ? '▾ Less' : '▸ More: every option compared, and what the expert knew'}
      </button>
      {more && (
        <div className="why-detail">
          <div className="why-sub">{exp.searched ? 'Options (average levels for your team after playing out many deals)' : 'Options (expert rule score)'}</div>
          <ul className="why-options">
            {exp.options.map((o, i) => (
              <li key={i} className={o.chosen ? 'chosen' : ''}>
                <span>{tx(o.label)}</span>
                <span className="why-num">{o.number}</span>
                <div className="why-reason">{tx(o.reason)}</div>
              </li>
            ))}
          </ul>
          <div className="why-sub">What it knew</div>
          <ul className="why-facts">
            {exp.facts.map((f, i) => (
              <li key={i}>{tx(f)}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function ExpertBubbles({ exp, onClose }: { exp: Explanation; onClose: () => void }) {
  const tx = useTx();
  return (
    <div className="expert-stack">
      <div className="expert-bubble">
        <button className="coach-x" onClick={onClose} aria-label="Close">
          ✕
        </button>
        <b>{tx(exp.headline)}</b>
        <div className="expert-hint">{tx('Its cards are raised in your hand. Tap Play to use it.')}</div>
      </div>
      <WhyBubble exp={exp} />
    </div>
  );
}

/** "What I was thinking vs what the expert would do", with the strategy behind each difference. */
export function CompareBubbles({ cmp, onClose, onUseExpert }: { cmp: Comparison; onClose: () => void; onUseExpert: () => void }) {
  const tx = useTx();
  const [more, setMore] = useState(false);
  const decisive = cmp.factors.filter((f) => f.favours !== 'even');
  const shown = more ? cmp.factors : decisive.length ? decisive : cmp.factors.slice(0, 2);
  return (
    <div className="expert-stack">
      <div className={`expert-bubble compare-head ${cmp.outcome}`}>
        <button className="coach-x" onClick={onClose} aria-label="Close">
          ✕
        </button>
        <div className="cmp-row">
          <span className="cmp-tag you">{tx('You 你')}</span> <b>{tx(cmp.you)}</b>
        </div>
        <div className="cmp-row">
          <span className="cmp-tag exp">{tx('Expert 专家')}</span> <b>{tx(cmp.expert)}</b>
        </div>
        <div className="cmp-verdict">{tx(cmp.verdict)}</div>
        {!cmp.same && cmp.outcome !== 'you' && (
          <button className="why-more" onClick={onUseExpert}>
            {tx("▸ Select the expert's move")}
          </button>
        )}
      </div>
      {!cmp.same && (
        <div className="why-bubble">
          <div className="why-title">{tx('The strategy 策略')}</div>
          <div className="cmp-reasons">
            <div>
              <b>{tx('Expert:')}</b> {tx(cmp.expertReason)}.
            </div>
            {cmp.yourReason && (
              <div className="cmp-yours">
                <b>{tx('Yours:')}</b> {tx(cmp.yourReason)}.
              </div>
            )}
          </div>
          {shown.map((f, i) => (
            <div key={i} className={`cmp-factor ${f.favours}`}>
              <div className="cmp-topic">
                {tx(f.topic)} {f.favours === 'expert' ? '· favours the expert' : f.favours === 'you' ? '· favours yours' : ''}
              </div>
              <div className="cmp-line">
                <span className="cmp-tag you">You</span> {tx(f.you)}
              </div>
              <div className="cmp-line">
                <span className="cmp-tag exp">Expert</span> {tx(f.expert)}
              </div>
              <div className="cmp-principle">💡 {tx(f.principle)}</div>
            </div>
          ))}
          {cmp.lookahead && <div className="cmp-look">{tx(cmp.lookahead)}</div>}
          {cmp.factors.length > shown.length && (
            <button className="why-more" onClick={() => setMore(true)}>
              {tx('▸ More differences')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
