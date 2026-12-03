// "Turning points" for the hand review: a projection chart plus a card for each moment the hand swung.

import { useEffect, useMemo, useState } from 'react';
import { askReview } from '../ai/client';
import { HandReview, TurningPoint, fmtV } from '../ai/review';
import { useTx } from './i18n';
import type { GameState } from './useGame';

const cache = new Map<string, HandReview>();

const KIND: Record<TurningPoint['kind'], { icon: string; label: string; cls: string }> = {
  mistake: { icon: '!', label: 'Your turning point', cls: 'tp-mistake' },
  hindsight: { icon: '?', label: 'Hindsight only', cls: 'tp-hind' },
  swing: { icon: '↕', label: 'Swing', cls: 'tp-swing' },
  good: { icon: '★', label: 'Good play', cls: 'tp-good' },
};
const kindOf = (t: TurningPoint) =>
  t.kind === 'swing' ? { ...KIND.swing, label: t.delta < 0 ? 'Swing against you' : 'Swing your way', cls: t.delta < 0 ? 'tp-against' : 'tp-for' } : KIND[t.kind];

/** Single-series line: projected result for my team after each move, around a zero (even) baseline. */
function ProjectionChart({ review, onPick }: { review: HandReview; onPick: (logIndex: number) => void }) {
  const [hover, setHover] = useState<number | null>(null);
  const pts = review.timeline;
  const W = 640, H = 150, L = 58, R = 10, T = 10, B = 18;
  const max = 3.5;
  const x = (i: number) => L + (i / Math.max(1, pts.length - 1)) * (W - L - R);
  const y = (v: number) => T + ((max - Math.max(-max, Math.min(max, v))) / (2 * max)) * (H - T - B);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join('');
  const area = `${line}L${x(pts.length - 1)},${y(0)}L${x(0)},${y(0)}Z`;
  const idxOf = (logIndex: number) => pts.findIndex((p) => p.logIndex === logIndex);
  const hp = hover !== null ? pts[hover] : null;
  return (
    <div className="tp-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Projected result for your team after each move">
        <defs>
          <clipPath id="tp-above">
            <rect x={L} y={0} width={W} height={y(0)} />
          </clipPath>
          <clipPath id="tp-below">
            <rect x={L} y={y(0)} width={W} height={H} />
          </clipPath>
        </defs>
        {[3, 0, -3].map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className={v === 0 ? 'tp-zero' : 'tp-grid'} />
            <text x={L - 6} y={y(v) + 4} textAnchor="end" className="tp-axis">
              {v === 0 ? 'even' : v > 0 ? 'Us +3' : 'Them +3'}
            </text>
          </g>
        ))}
        <path d={area} className="tp-area-up" clipPath="url(#tp-above)" />
        <path d={area} className="tp-area-down" clipPath="url(#tp-below)" />
        <path d={line} className="tp-line" />
        {review.turningPoints.map((t) => {
          const i = idxOf(t.logIndex);
          if (i < 0) return null;
          const k = kindOf(t);
          return (
            <g key={t.logIndex} className={`tp-marker ${k.cls}`} onClick={() => onPick(t.logIndex)} style={{ cursor: 'pointer' }}>
              <circle cx={x(i)} cy={y(pts[i].value)} r={8} />
              <text x={x(i)} y={y(pts[i].value) + 4} textAnchor="middle">
                {k.icon}
              </text>
            </g>
          );
        })}
        {/* Hover layer: one hit area per move. */}
        {pts.map((_, i) => (
          <rect
            key={i}
            x={x(i) - (W - L - R) / pts.length / 2}
            y={T}
            width={(W - L - R) / pts.length}
            height={H - T - B}
            fill="transparent"
            onMouseEnter={() => setHover(i)}
            onTouchStart={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
          />
        ))}
        {hp && hover !== null && <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} className="tp-cross" />}
      </svg>
      <div className="tp-tip">{hp ? `${hp.label} → projected ${fmtV(hp.value)}` : 'Tap or hover the line to see each move. Tap a marker to jump to it.'}</div>
    </div>
  );
}

export function TurningPoints({ g }: { g: GameState }) {
  const tx = useTx();
  const key = `${g.id}-${g.match.handNumber}-${g.round.log.length}`;
  const [review, setReview] = useState<HandReview | null>(cache.get(key) ?? null);
  const [error, setError] = useState(false);
  const [open, setOpen] = useState<Set<number>>(new Set());
  useEffect(() => {
    if (review || !g.result) return;
    let alive = true;
    askReview(g.round, g.result.result, g.rules)
      .then((rv) => {
        cache.set(key, rv);
        if (alive) setReview(rv);
      })
      .catch(() => alive && setError(true));
    return () => {
      alive = false;
    };
  }, [key, review, g]);
  const sorted = useMemo(() => (review ? [...review.turningPoints].sort((a, b) => a.logIndex - b.logIndex) : []), [review]);
  const moveNo = (logIndex: number) => g.round.log.slice(0, logIndex + 1).filter((e) => e.kind === 'play' || e.kind === 'pass').length;
  const pick = (logIndex: number) => {
    setOpen((o) => new Set(o).add(logIndex));
    document.getElementById(`tp-${logIndex}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  if (error) return <p>{tx('The analysis could not run for this hand.')}</p>;
  if (!review)
    return (
      <div className="tp-wait">
        <span className="tp-spinner" /> {tx('Analysing every move with all cards revealed… (about 10 seconds)')}
      </div>
    );
  return (
    <div className="tp">
      <div className="tp-summary">
        {review.summary.map((l, i) => (
          <p key={i} className={l.startsWith('•') ? 'tp-bullet' : ''}>
            {tx(l)}
          </p>
        ))}
      </div>
      <ProjectionChart review={review} onPick={pick} />
      <p className="tp-how">
        {tx(
          'How this works: after the hand, every card is known. From each moment, expert-level players play the rest out several times, and the line shows the projected result for your team. Drops show where the hand turned.',
        )}
      </p>
      {sorted.length === 0 && <p>{tx('No big turning points this hand.')}</p>}
      {sorted.map((t) => {
        const k = kindOf(t);
        const isOpen = open.has(t.logIndex);
        return (
          <div key={t.logIndex} id={`tp-${t.logIndex}`} className={`tp-card ${k.cls}`}>
            <div className="tp-card-head">
              <span className="tp-badge">{k.icon}</span>
              <b>{tx(k.label)}</b> <span className="tp-move">· {tx('move')} {moveNo(t.logIndex)}</span>
              <span className="tp-proj">
                {fmtV(t.before)} → {fmtV(t.after)}
              </span>
            </div>
            <div className="tp-sit">{tx(t.situation)}</div>
            <div className="tp-head">{tx(t.headline)}</div>
            {t.kind === 'hindsight' && (
              <div className="tp-note">
                {tx("Not a mistake: with only what you could see, the expert would have played the same. It's useful to know the line existed.")}
              </div>
            )}
            {t.comparison && (
              <>
                <button className="why-more" onClick={() => setOpen((o) => { const n = new Set(o); if (n.has(t.logIndex)) n.delete(t.logIndex); else n.add(t.logIndex); return n; })}>
                  {isOpen ? tx('▾ Hide the strategy') : tx('▸ Why: the strategy behind it')}
                </button>
                {isOpen && (
                  <div className="tp-why">
                    {t.expertReason && (
                      <p>
                        <b>{tx('Expert (seeing only what you saw):')}</b> {tx(t.comparison.expert)}. {tx(t.expertReason)}.
                      </p>
                    )}
                    {!t.comparison.factors.some((f) => f.favours !== 'even') && (
                      <p className="tp-note">
                        {tx('These two moves look alike in strategy terms. The difference came from the exact cards the other players held, which made the expert’s choice work out better in this hand.')}
                      </p>
                    )}
                    {t.comparison.factors
                      .filter((f) => f.favours !== 'even')
                      .map((f, i) => (
                        <div key={i} className={`an-factor ${f.favours}`}>
                          <div className="an-topic">{tx(f.topic)}</div>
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
                )}
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
