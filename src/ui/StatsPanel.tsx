import { useEffect, useState } from 'react';
import { JOURNAL_MATCHES, clearJournal, journalStats, runningAsApp, shareJournal } from './journal';
import { EMPTY_STATS, loadStats, saveStats } from './stats';
import { useTx } from './i18n';

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '–');

function JournalSection() {
  const tx = useTx();
  const [st, setSt] = useState<{ hands: number; matches: number; decisions: number; last: number | null } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const refresh = () => journalStats().then(setSt).catch(() => setSt({ hands: 0, matches: 0, decisions: 0, last: null }));
  useEffect(() => {
    refresh();
  }, []);
  return (
    <div className="journal">
      <div className="stat-sub">{tx('Move journal 对局记录')}</div>
      <p className="journal-text">
        {st
          ? tx(`${st.hands} hands from ${st.matches} match${st.matches === 1 ? '' : 'es'} saved, with ${st.decisions} of your decisions (the last ${JOURNAL_MATCHES} matches are kept).`)
          : tx('Loading…')}
      </p>
      <p className="journal-note">
        {tx('Every move, what you could see at the time, how long you took, the aids you used and the expert’s view. Export it and attach the file in your chat with Claude.')}
      </p>
      {st?.last && <p className="journal-note">{tx(`Last recorded: ${new Date(st.last).toLocaleString()}.`)}</p>}
      <p className="journal-note journal-where">
        {runningAsApp()
          ? tx('You are in the home-screen app: this journal holds the games played here.')
          : tx('You are in a browser tab. On iPhone, the home-screen app and Safari keep separate journals: export from the same place you play.')}
      </p>
      <div className="journal-btns">
        <button
          className="pill blue small"
          disabled={!st?.hands}
          onClick={async () => {
            setMsg(tx('Preparing…'));
            const r = await shareJournal();
            setMsg(r === 'shared' ? tx('Shared.') : r === 'downloaded' ? tx('Saved to your downloads (Files app on iPhone).') : null);
          }}
        >
          {tx('Export journal')}
        </button>
        <button
          className="pill small"
          disabled={!st?.hands}
          onClick={async () => {
            if (!confirm) return setConfirm(true);
            await clearJournal();
            setConfirm(false);
            setMsg(tx('Journal cleared.'));
            refresh();
          }}
        >
          {confirm ? tx('Tap again to delete it') : tx('Clear journal')}
        </button>
      </div>
      {msg && <p className="journal-note">{msg}</p>}
    </div>
  );
}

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
      <JournalSection />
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
