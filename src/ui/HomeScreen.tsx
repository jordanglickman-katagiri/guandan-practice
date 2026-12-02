import { useState } from 'react';
import { rankLabel } from '../engine/cards';
import { CardView } from './CardView';
import { DECK } from '../engine/cards';
import { useTx } from './i18n';
import { Settings } from './settings';
import { GameApi } from './useGame';
import { RulesPage } from './RulesPage';
import { StatsPanel } from './StatsPanel';
import { Menu } from './Menu';

const DIFF = { casual: 'Casual', strong: 'Strong', expert: 'Expert' } as const;

/** Decorative fan: a wild ★, a level card, an A and a joker. */
function Fan() {
  const pick = (rank: number, suit: string) => DECK.find((c) => c.rank === rank && c.suit === suit)!;
  const cards = [pick(16, 'J'), pick(2, 'H'), pick(14, 'S'), pick(2, 'C')];
  return (
    <div className="home-fan">
      {cards.map((c, i) => (
        <div key={c.id} className="home-fan-card" style={{ transform: `rotate(${(i - 1.5) * 9}deg) translateY(${Math.abs(i - 1.5) * 4}px)` }}>
          <CardView card={c} level={2} />
        </div>
      ))}
    </div>
  );
}

export function HomeScreen({
  game,
  settings,
  setSettings,
  onPlay,
  onLearner,
  onFriends,
}: {
  game: GameApi;
  settings: Settings;
  setSettings: (s: Settings) => void;
  onPlay: () => void;
  onLearner: () => void;
  onFriends: () => void;
}) {
  const tx = useTx();
  const [overlay, setOverlay] = useState<'rules' | 'stats' | 'settings' | null>(null);
  const [confirmNew, setConfirmNew] = useState(false);
  const m = game.g.result?.next ?? game.g.match;
  const started = game.g.round.log.length > 0 || m.handNumber > 0;
  const matchOver = m.winner !== null;

  return (
    <div className="home">
      <div className="home-left">
        <Fan />
        <h1>Guan Dan Practice</h1>
        <div className="home-zh">掼蛋练习</div>
        <div className="home-sub">
          {tx('Opponents')}: <b>{DIFF[settings.difficulty]}</b> · {tx('Partner')}: <b>{DIFF[settings.partnerDifficulty]}</b>
          {settings.realMatch && <> · <b>{tx('Real match mode')}</b></>}
        </div>
      </div>

      <div className="home-right">
        {!matchOver && started ? (
          <button className="home-main" onClick={onPlay}>
            <span className="hm-title">{tx('Continue match 继续')}</span>
            <span className="hm-sub">
              {tx('Us')} {rankLabel(m.levels[0])} · {tx('Them')} {rankLabel(m.levels[1])} · {tx('Hand')} {m.handNumber + (game.g.result ? 0 : 1)}
            </span>
          </button>
        ) : (
          <button
            className="home-main"
            onClick={() => {
              if (matchOver) game.newGame();
              onPlay();
            }}
          >
            <span className="hm-title">{tx('Play 开始')}</span>
            <span className="hm-sub">{tx('A full match from 2 to A against three bots')}</span>
          </button>
        )}
        <div className="home-grid">
          <button
            className="home-tile"
            onClick={() => {
              if (!started || confirmNew) {
                game.newGame();
                onPlay();
              } else setConfirmNew(true);
            }}
          >
            <span className="ht-icon">🃏</span>
            {tx(confirmNew ? 'Tap again: start over' : 'New match 新比赛')}
          </button>
          <button className="home-tile" onClick={onLearner} disabled={settings.realMatch}>
            <span className="ht-icon">🎓</span>
            {tx('Learner Mode 学习模式')}
          </button>
          <button className="home-tile" onClick={onFriends}>
            <span className="ht-icon">👥</span>
            {tx('Play with friends 好友对战')}
          </button>
          <button className="home-tile" onClick={() => setOverlay('rules')}>
            <span className="ht-icon">📖</span>
            {tx('Rules 规则')}
          </button>
          <button className="home-tile" onClick={() => setOverlay('stats')}>
            <span className="ht-icon">📊</span>
            {tx('Stats 统计')}
          </button>
          <button className="home-tile" onClick={() => setOverlay('settings')}>
            <span className="ht-icon">⚙️</span>
            {tx('Settings 设置')}
          </button>
        </div>
      </div>

      {overlay === 'rules' && <RulesPage onClose={() => setOverlay(null)} />}
      {overlay === 'stats' && (
        <div className="overlay" onClick={() => setOverlay(null)}>
          <div className="menu" onClick={(e) => e.stopPropagation()}>
            <StatsPanel onBack={() => setOverlay(null)} />
          </div>
        </div>
      )}
      {overlay === 'settings' && (
        <Menu game={game} settings={settings} setSettings={setSettings} onClose={() => setOverlay(null)} initialTab="settings" />
      )}
    </div>
  );
}
