import { useState } from 'react';
import { Rules } from '../engine/rules';
import { Settings } from './settings';
import { GameApi } from './useGame';
import { useTx } from './i18n';
import { StatsPanel } from './StatsPanel';
import { RulesPage } from './RulesPage';
import { rankLabel } from '../engine/cards';
import { teamOf } from '../engine/rules';
import { PLAYERS } from './Avatar';

const SHORT = ['You', 'Right', 'Partner', 'Left'];

function History({ game, onBack }: { game: GameApi; onBack: () => void }) {
  const tx = useTx();
  const m = game.g.result?.next ?? game.g.match;
  const hist = [...m.history].reverse();
  return (
    <div className="history">
      <div className="hist-head">
        Us <b>{rankLabel(m.levels[0])}</b> · Them <b>{rankLabel(m.levels[1])}</b>
        {(m.aStrikes[0] > 0 || m.aStrikes[1] > 0) && (
          <span className="strikes"> · A misses: Us {m.aStrikes[0]}/3, Them {m.aStrikes[1]}/3</span>
        )}
      </div>
      {hist.length === 0 && <div className="hist-empty">No hands finished yet in this match.</div>}
      <table className="hist-table">
        <tbody>
          {hist.map((h) => {
            const us = h.winnerTeam === teamOf(0);
            return (
              <tr key={h.handNumber} className={us ? 'won' : 'lost'}>
                <td>#{h.handNumber}</td>
                <td>
                  Lv {rankLabel(h.level)}
                  {h.levelTeam !== null && <small> ({h.levelTeam === 0 ? 'ours' : 'theirs'})</small>}
                </td>
                <td>{h.finish.map((s) => SHORT[s]).join(' › ')}</td>
                <td>
                  {us ? 'Us' : 'Them'} +{h.gain}
                  {h.gain === 3 ? tx(' 双上') : ''}
                </td>
                <td>
                  {rankLabel(h.levelsAfter[0])}–{rankLabel(h.levelsAfter[1])}
                  {h.matchWon !== null && ' 🏆'}
                  {h.strikes.map((st, i) => (
                    <small key={i}> A✗{st.count}{st.reset ? '→2' : ''}</small>
                  ))}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="hist-note">Order: 1st › 2nd › 3rd › last. Players: {PLAYERS.map((p, i) => `${SHORT[i]} = ${p.name}`).join(', ')}.</div>
      <button className="menu-item close" onClick={onBack}>
        Back
      </button>
    </div>
  );
}

type Tab = 'main' | 'settings' | 'history' | 'stats' | 'rules';

function Toggle({ label, help, value, onChange }: { label: string; help?: string; value: boolean; onChange: (v: boolean) => void }) {
  const tx = useTx();
  return (
    <label className="toggle">
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
      <span>
        {tx(label)}
        {help && <small>{help}</small>}
      </span>
    </label>
  );
}

export function Menu({
  game,
  settings,
  setSettings,
  onClose,
  onLearner,
  onOnline,
  online,
  onHome,
  initialTab = 'main',
}: {
  game: GameApi;
  settings: Settings;
  setSettings: (s: Settings) => void;
  onClose: () => void;
  onLearner?: () => void;
  onOnline?: () => void;
  online?: boolean;
  onHome?: () => void;
  initialTab?: Tab;
}) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const tx = useTx();
  const [confirmNew, setConfirmNew] = useState(false);
  const rule = (k: keyof Rules) => (v: boolean) => setSettings({ ...settings, rules: { ...settings.rules, [k]: v } });

  return (
    <div className="overlay" onClick={onClose}>
      <div className="menu" onClick={(e) => e.stopPropagation()}>
        {tab === 'main' && (
          <>
            {onHome && (
              <button
                className="menu-item"
                onClick={() => {
                  onHome();
                  onClose();
                }}
              >
                {tx('Home 首页')}
              </button>
            )}
            {!online && (
              <button
                className="menu-item"
                onClick={() => {
                  if (confirmNew) {
                    game.newGame();
                    onClose();
                  } else setConfirmNew(true);
                }}
              >
                {tx(confirmNew ? 'Tap again: the current match will be lost' : 'New Match 新比赛')}
              </button>
            )}
            <button className="menu-item" onClick={() => setTab('settings')}>
              {tx('Settings 设置')}
            </button>
            {onOnline && (
              <button
                className="menu-item learner-item"
                onClick={() => {
                  onOnline();
                  onClose();
                }}
              >
                {tx('Play with friends 好友对战')}
                <small> — share a link; friends pick seats, bots fill the rest</small>
              </button>
            )}
            {onLearner && (
              <button
                className="menu-item learner-item"
                disabled={settings.realMatch}
                onClick={() => {
                  onLearner();
                  onClose();
                }}
              >
                {tx(game.spectator ? 'Exit Learner Mode' : 'Learner Mode 学习模式')}
                <small>{settings.realMatch ? ' (off in Real match mode)' : game.spectator ? ' (back to your match)' : ' — watch 4 expert bots explain every move'}</small>
              </button>
            )}
            <button className="menu-item" onClick={() => setTab('rules')}>
              {tx('Rules 规则')}
            </button>
            <button className="menu-item" onClick={() => setTab('stats')}>
              {tx('Stats 统计')}
            </button>
            <button className="menu-item" onClick={() => setTab('history')}>
              {tx('Hand History 牌局记录')}
            </button>
            <button className="menu-item close" onClick={onClose}>
              Close
            </button>
          </>
        )}
        {tab === 'history' && <History game={game} onBack={() => setTab('main')} />}
        {tab === 'stats' && <StatsPanel onBack={() => setTab('main')} />}
        {tab === 'rules' && <RulesPage onClose={() => setTab('main')} />}
        {tab === 'settings' && (
          <div className="settings">
            <div className="set-row">
              Language:
              <select value={settings.lang} onChange={(e) => setSettings({ ...settings, lang: e.target.value as Settings['lang'] })}>
                <option value="bilingual">Bilingual</option>
                <option value="english">English only</option>
              </select>
            </div>
            <div className="set-row">
              Opponents:
              <select value={settings.difficulty} onChange={(e) => setSettings({ ...settings, difficulty: e.target.value as Settings['difficulty'] })}>
                <option value="casual">Casual</option>
                <option value="strong">Strong</option>
                <option value="expert">Expert</option>
              </select>
            </div>
            <div className="set-row">
              Partner:
              <select value={settings.partnerDifficulty} onChange={(e) => setSettings({ ...settings, partnerDifficulty: e.target.value as Settings['partnerDifficulty'] })}>
                <option value="casual">Casual</option>
                <option value="strong">Strong</option>
                <option value="expert">Expert</option>
              </select>
            </div>
            <div className="set-row">
              Bot styles:
              <select value={settings.botStyles} onChange={(e) => setSettings({ ...settings, botStyles: e.target.value as Settings['botStyles'] })}>
                <option value="varied">Varied (hidden styles, new each match)</option>
                <option value="standard">All standard</option>
              </select>
            </div>
            <div className="set-row">
              Bot speed:
              <select value={settings.botSpeed} onChange={(e) => setSettings({ ...settings, botSpeed: e.target.value as Settings['botSpeed'] })}>
                <option value="slow">Slow</option>
                <option value="normal">Normal</option>
                <option value="fast">Fast</option>
              </select>
            </div>
            <div className="set-row">
              Turn timer:
              <select value={settings.turnTimer} onChange={(e) => setSettings({ ...settings, turnTimer: Number(e.target.value) as Settings['turnTimer'] })}>
                <option value={0}>Off</option>
                <option value={15}>15 s</option>
                <option value={30}>30 s</option>
                <option value={45}>45 s</option>
              </select>
            </div>
            <Toggle
              label="Real match mode 实战模式"
              help="No hints, coach, undo or card tracker; realistic card counts. Like the real table."
              value={settings.realMatch}
              onChange={(v) => setSettings({ ...settings, realMatch: v })}
            />
            <Toggle label="Coach mode 教练" help="After your move, point out a clearly better expert move" value={settings.coach} onChange={(v) => setSettings({ ...settings, coach: v })} />
            <Toggle label="Show partner's hand after I go out" value={settings.showPartnerHand} onChange={(v) => setSettings({ ...settings, showPartnerHand: v })} />
            <Toggle label="Card tracker 记牌器" value={settings.trackerEnabled} onChange={(v) => setSettings({ ...settings, trackerEnabled: v })} />
            <div className="set-head">House rules (apply from the next hand)</div>
            <Toggle label="Realistic card counts 报牌" help="Exact counts only at 10 cards or fewer" value={settings.rules.realisticCounts} onChange={rule('realisticCounts')} />
            <Toggle label="A must be played (A必打)" help="Off: reaching A wins the match" value={settings.rules.aMustBePlayed} onChange={rule('aMustBePlayed')} />
            <Toggle label="Three strikes at A → back to 2" value={settings.rules.threeStrikes} onChange={rule('threeStrikes')} />
            <Toggle label="Jump past A wins" value={settings.rules.jumpPastAWins} onChange={rule('jumpPastAWins')} />
            <Toggle
              label="Tribute when last place is 1st's partner"
              help="Some families skip tribute in this case"
              value={settings.rules.tributeFromPartner}
              onChange={rule('tributeFromPartner')}
            />
            <button className="menu-item close" onClick={() => (initialTab === 'settings' ? onClose() : setTab('main'))}>
              {initialTab === 'settings' ? 'Done' : 'Back'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
