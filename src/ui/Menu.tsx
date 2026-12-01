import { useState } from 'react';
import { Rules } from '../engine/rules';
import { Settings } from './settings';
import { useGame } from './useGame';

type Tab = 'main' | 'settings';

function Toggle({ label, help, value, onChange }: { label: string; help?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="toggle">
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
      <span>
        {label}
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
}: {
  game: ReturnType<typeof useGame>;
  settings: Settings;
  setSettings: (s: Settings) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<Tab>('main');
  const [confirmNew, setConfirmNew] = useState(false);
  const rule = (k: keyof Rules) => (v: boolean) => setSettings({ ...settings, rules: { ...settings.rules, [k]: v } });

  return (
    <div className="overlay" onClick={onClose}>
      <div className="menu" onClick={(e) => e.stopPropagation()}>
        {tab === 'main' && (
          <>
            <button
              className="menu-item"
              onClick={() => {
                if (confirmNew) {
                  game.newGame();
                  onClose();
                } else setConfirmNew(true);
              }}
            >
              {confirmNew ? 'Tap again: the current match will be lost' : 'New Match 新比赛'}
            </button>
            <button className="menu-item" onClick={() => setTab('settings')}>
              Settings 设置
            </button>
            <button className="menu-item" disabled>
              Rules 规则 <small>(Milestone 5)</small>
            </button>
            <button className="menu-item" disabled>
              Stats 统计 <small>(Milestone 5)</small>
            </button>
            <button className="menu-item" disabled>
              Hand History 牌局记录 <small>(Milestone 3)</small>
            </button>
            <button className="menu-item close" onClick={onClose}>
              Close
            </button>
          </>
        )}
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
              Bot speed:
              <select value={settings.botSpeed} onChange={(e) => setSettings({ ...settings, botSpeed: e.target.value as Settings['botSpeed'] })}>
                <option value="slow">Slow</option>
                <option value="normal">Normal</option>
                <option value="fast">Fast</option>
              </select>
            </div>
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
            <button className="menu-item close" onClick={() => setTab('main')}>
              Back
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
