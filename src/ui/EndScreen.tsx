import { rankLabel } from '../engine/cards';
import { partnerOf, teamOf } from '../engine/rules';
import { Mascot, PLAYERS } from './Avatar';
import { useNames } from './names';
import { PLACES, T, TERMS, useTx } from './i18n';
import { GameApi, HUMAN } from './useGame';

const ROLES = ['Me', 'Right opp.', 'Partner', 'Left opp.'];

export function EndScreen({ game, onReview }: { game: GameApi; onReview?: () => void }) {
  const { g } = game;
  const names = useNames();
  const tx = useTx();
  const { result, next } = g.result!;
  const won = result.winnerTeam === teamOf(HUMAN);
  const ours = teamOf(HUMAN);
  const team = won ? 'Us' : 'Them';
  const t = result.winnerTeam;
  const label = result.gain === 3 ? 'double win! 双上' : result.gain === 2 ? '1st + 3rd' : '1st + 4th';
  const before = rankLabel(result.levelsBefore[t]);
  const after = rankLabel(result.levelsAfter[t]);
  const matchOver = result.matchWon !== null;

  // Tribute preview for the next hand.
  const f = result.finish;
  let preview: string;
  if (matchOver) preview = '';
  else if (teamOf(f[0]) === teamOf(f[1])) preview = `Next hand: double tribute — ${names[f[2]]} and ${names[f[3]]} pay tribute (unless they hold both Big Jokers).`;
  else if (partnerOf(f[3]) === f[0] && !g.rules.tributeFromPartner) preview = 'Next hand: no tribute (house rule).';
  else preview = `Next hand: ${names[f[3]]} pays tribute to ${names[f[0]]} (unless their team holds both Big Jokers).`;

  return (
    <div className="overlay">
      <div className="end-card">
        <div className={`end-title ${won ? 'win' : 'lose'}`}>{won ? <T inline {...TERMS.victory} /> : <T inline {...TERMS.defeat} />}</div>
        {matchOver && (
          <div className="match-over">{result.matchWon === ours ? '🏆 You won the match!' : 'The opponents won the match.'}</div>
        )}
        <table className="end-table">
          <tbody>
            {result.finish.map((s, i) => (
              <tr key={s} className={s === HUMAN ? 'me' : ''}>
                <td>
                  <span className={`place-badge inline ${PLACES[i].cls}`}>
                    {i < 2 && <Mascot place={i + 1} />}
                    {tx(`${PLACES[i].zh} ${PLACES[i].en}`)}
                  </span>
                </td>
                <td>{names[s]}</td>
                <td>{ROLES[s]}</td>
                <td>{g.round.hands[s].length} left</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="level-change">
          {result.levelsBefore[t] === result.levelsAfter[t] && result.levelsAfter[t] === 14
            ? tx(`${team} stay at A (${label})`)
            : tx(`${team} ${before} → ${after} (+${result.gain} ${label})`)}
          {result.strikes.map((s, i) => (
            <div key={i} className="strike">
              {s.team === ours ? 'Us' : 'Them'}: A-level miss {s.count}/3{s.reset ? ' → back to 2!' : ''}
            </div>
          ))}
        </div>
        {preview && <div className="preview">{preview}</div>}
        <div className="end-btns">
          {matchOver ? (
            <button className="pill yellow big" onClick={game.newGame}>
              {tx('New match 新比赛')}
            </button>
          ) : (
            <button className="pill yellow big" onClick={game.nextHand}>
              <T inline {...TERMS.cont} />
            </button>
          )}
          {onReview && (
            <button className="pill blue" onClick={onReview}>
              {tx('Review hand 复盘')}
            </button>
          )}
        </div>
        <div className="levels-now">
          Levels now: Us {rankLabel(next.levels[0])} · Them {rankLabel(next.levels[1])}
        </div>
      </div>
    </div>
  );
}
