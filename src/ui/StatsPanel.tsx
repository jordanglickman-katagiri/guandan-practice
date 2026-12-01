import { useState } from 'react';
import { EMPTY_STATS, loadStats, saveStats } from './stats';
import { useTx } from './i18n';

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '–');

export function StatsPanel({ onBack }: { onBack: () => void }) {
  const [s, setS] = useState(loadStats);
  const tx = useTx();
  const [confirm, setConfirm] = useState(false);
  const m = s.mistakesByHand;
  // Mistakes per hand, averaged in blocks of 10 hands (trend).
  const blocks: number[] = [];
  for (let i = 0; i < m.length; i += 10) {
    const b = m.slice(i, i + 10);
    blocks.push(b.reduce((a, x) => a + x, 0) / b.length);
  }
  const maxB = Math.max(1, ...blocks);
  const placeTotal = s.places.reduce((a, b) => a + b, 0);
  return (
    <div className="stats">
      <div className="stat-grid">
        <div className="stat"><b>{s.matchesWon}–{s.matchesLost}</b><span>Matches won–lost</span></div>
        <div className="stat"><b>{s.handsWon}/{s.handsPlayed}</b><span>Hands won ({pct(s.handsWon, s.handsPlayed)})</span></div>
        <div className="stat"><b>{pct(s.doubleWins, s.handsPlayed)}</b><span>{tx('Double-win rate 双上')}</span></div>
        <div className="stat"><b>{s.bombsWon}/{s.bombsUsed}</b><span>My bombs that won the trick</span></div>
      </div>
      <div className="stat-sub">Where I finish</div>
      <div className="place-bars">
        {['1st 头游', '2nd 二游', '3rd 三游', 'Last 末游'].map((l, i) => (
          <div key={l} className="pb-row">
            <span className="pb-label">{tx(l)}</span>
            <span className="pb-bar" style={{ width: `${placeTotal ? (s.places[i] / placeTotal) * 100 : 0}%` }} />
            <span className="pb-n">{s.places[i]}</span>
          </div>
        ))}
      </div>
      <div className="stat-sub">Coach-flagged mistakes per hand (each bar = 10 hands, oldest left)</div>
      {blocks.length ? (
        <div className="trend">
          {blocks.map((b, i) => (
            <div key={i} className="trend-bar" style={{ height: `${(b / maxB) * 100}%` }} title={b.toFixed(2)}>
              <span>{b.toFixed(1)}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="hist-empty">Play some hands with coach mode on to see your trend.</div>
      )}
      <button
        className="menu-item"
        onClick={() => {
          if (!confirm) return setConfirm(true);
          saveStats({ ...EMPTY_STATS });
          setS({ ...EMPTY_STATS });
          setConfirm(false);
        }}
      >
        {confirm ? 'Tap again to erase all stats' : 'Reset stats'}
      </button>
      <button className="menu-item close" onClick={onBack}>Back</button>
    </div>
  );
}
