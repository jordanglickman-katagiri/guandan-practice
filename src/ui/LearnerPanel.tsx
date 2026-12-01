import { useEffect, useState } from 'react';
import { Card, cardPower, isWild } from '../engine/cards';
import { describeCombo } from '../ai/describe';
import { PLAYERS } from './Avatar';
import { CardView } from './CardView';
import { LearnerApi } from './useLearner';
import { useTx } from './i18n';

const ROLES = ['your seat (bottom)', 'right opponent', 'your partner', 'left opponent'];
const name = (s: number) => (s === 0 ? 'Your bot' : PLAYERS[s].name);

function MiniHand({ cards, level }: { cards: Card[]; level: number }) {
  const sorted = [...cards].sort((a, b) => cardPower(b, level) + (isWild(b, level) ? 0.5 : 0) - cardPower(a, level) - (isWild(a, level) ? 0.5 : 0));
  return (
    <div className="lp-hand">
      {sorted.map((c) => (
        <div className="lp-card" key={c.id}>
          <CardView card={c} level={level} small />
        </div>
      ))}
    </div>
  );
}

function DiffPicker({ L }: { L: LearnerApi }) {
  const opts = (
    <>
                <option value="expert">Expert</option>
      <option value="strong">Strong</option>
      <option value="casual">Casual</option>
    </>
  );
  return (
    <div className="lp-diff">
      <label>
        Your team{' '}
        <select value={L.diffs.team} onChange={(e) => L.setDiffs({ ...L.diffs, team: e.target.value as LearnerApi['diffs']['team'] })}>
          {opts}
        </select>
      </label>
      <label>
        Opponents{' '}
        <select value={L.diffs.opp} onChange={(e) => L.setDiffs({ ...L.diffs, opp: e.target.value as LearnerApi['diffs']['opp'] })}>
          {opts}
        </select>
      </label>
    </div>
  );
}

export function LearnerPanel({ L, onExit }: { L: LearnerApi; onExit: () => void }) {
  const [why, setWhy] = useState(true);
  const tx = useTx();
  const [showHand, setShowHand] = useState(false);
  const step = L.cursor >= 0 ? L.steps[L.cursor] : null;
  useEffect(() => setWhy(true), [L.cursor]);
  const over = !!L.current.result;
  const next = L.nextSeat;

  const prompt = over
    ? 'Hand over. Tap Continue on the result screen for the next hand.'
    : next === null
      ? ''
      : next === 0
        ? 'Your seat is next. What would you play? Think it through, then tap Show next move.'
        : `Next: ${name(next)} (${ROLES[next]}). What would they do? Then tap Show next move.`;

  return (
    <>
      <div className="lp-controls">
        <button className="pill small blue" onClick={L.prev} disabled={L.cursor < 0}>
          ◀ Prev
        </button>
        <button className="pill yellow lp-next" onClick={L.showNext} disabled={L.busy || (over && L.atEnd)}>
          {L.busy ? 'Thinking…' : L.atEnd ? 'Show next move ▶' : 'Next ▶ (replay)'}
        </button>
        {!L.atEnd && (
          <button className="pill small blue" onClick={L.toEnd}>
            Latest ⏭
          </button>
        )}
        {step && (
          <button className="pill small purple" onClick={() => setWhy((w) => !w)}>
            {why ? 'Hide why' : 'Why?'}
          </button>
        )}
        <button className="pill small" onClick={onExit}>
          Exit
        </button>
      </div>
      {prompt && <div className="lp-prompt">{prompt}</div>}

      {!step && (
        <div className="lp-card-panel">
          <div className="lp-title"><b>{tx('Learner Mode 学习模式')}</b></div>
          <p className="lp-empty">
            Four expert bots play; the bottom seat is "your bot". Before each move, decide what you would do. Then tap
            <b> Show next move</b> to see what the bot played and why: its options with scores, and the facts it used.
          </p>
          <p className="lp-empty">Use ◀ Prev and Next ▶ to step through the hand. Your real match is saved and waiting.</p>
          <DiffPicker L={L} />
        </div>
      )}
      {step && why && (
        <div className="lp-card-panel">
          <div className="lp-title">
            Move {L.cursor + 1} · <b>{name(step.seat)}</b> <small>({ROLES[step.seat]})</small>
          </div>
          {step.note ? (
            <div className="lp-play">{tx(step.note)}</div>
          ) : (
            <>
              <div className="lp-play">
                Played: <b>{tx(describeCombo(step.decision!.combo))}</b>
              </div>
              <div className="lp-why">Why: {tx(step.decision!.reason)}.</div>
              <div className="lp-sub">
                Options considered{step.decision!.searched ? ' (Monte Carlo: average levels for their team)' : ' (heuristic score)'}:
              </div>
              <ul className="lp-alts">
                {step.decision!.alternatives.map((a, i) => (
                  <li key={i} className={describeCombo(a.combo) === describeCombo(step.decision!.combo) ? 'chosen' : ''}>
                    {tx(describeCombo(a.combo))}
                    <span className="lp-num">
                      {a.value !== undefined ? `${a.value >= 0 ? '+' : ''}${a.value.toFixed(2)}` : a.score.toFixed(1)}
                    </span>
                    <div className="lp-alt-why">{tx(a.reason)}</div>
                  </li>
                ))}
              </ul>
              <div className="lp-sub">What it knew:</div>
              <ul className="lp-facts">
                {step.decision!.facts.map((f, i) => (
                  <li key={i}>{tx(f)}</li>
                ))}
              </ul>
            </>
          )}
          <DiffPicker L={L} />
          <button className="lp-toggle" onClick={() => setShowHand((v) => !v)}>
            {showHand ? '▾' : '▸'} {name(step.seat)}'s hand before this move
          </button>
          {showHand && <MiniHand cards={step.before.round.hands[step.seat]} level={step.before.round.level} />}
        </div>
      )}
    </>
  );
}
