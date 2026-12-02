import { useState } from 'react';
import { Explanation } from '../ai/explain';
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
