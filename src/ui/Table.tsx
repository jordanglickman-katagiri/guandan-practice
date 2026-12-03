import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Card, DECK, SUITS, SUIT_SYMBOL, Suit, cardLabel, cardPower, rankLabel } from '../engine/cards';
import { Combo, analyze, beats, bombStrength, isBomb } from '../engine/combos';
import { legalPlays, generatePlays } from '../engine/generate';
import { GameEvent, RoundState } from '../engine/round';
import { partnerOf } from '../engine/rules';
import { returnOptions, tributeOptions } from '../engine/tribute';
import { planHand, sortGroups } from '../ai/plan';
import { Avatar, Mascot, PLAYERS } from './Avatar';
import { useNames } from './names';
import { CardBack, CardView } from './CardView';
import { ColSpec, Hand, arrange, defaultColumns } from './Hand';

const NO_SELECTION = new Set<number>();
/** The user's Spotify playlist (opens in the Spotify app on iPhone; Spotify remembers shuffle). */
export const PLAYLIST_URL = 'https://open.spotify.com/playlist/26xHk0w8Kpcq3eSBjmnAmu';
import { COMBO_NAMES, PLACES, T, TERMS, useTx } from './i18n';
import { GameApi, HUMAN, actor } from './useGame';
import { describeCombo } from '../ai/describe';
import { explain } from '../ai/explain';
import { adviseGroups, breaksGroup } from '../ai/groups';
import { Style, rankMoves } from '../ai/expert';

const STYLE_INFO: Record<Style, { label: string; tip: string }> = {
  balanced: { label: 'Standard', tip: 'Plays the standard expert way' },
  aggressive: { label: 'Aggressive 激进', tip: 'Contests tricks and bombs a little earlier' },
  patient: { label: 'Patient 稳健', tip: 'Saves strong cards and bombs for later' },
  defender: { label: 'Blocker 防守', tip: 'Focuses on stopping opponents who are close to going out' },
  teamPlayer: { label: 'Team player 配合', tip: 'Feeds and supports its partner' },
};
import { AnalysisPage, AnalysisData } from './AnalysisPage';
import { displayOrder } from './order';
export { displayOrder };
import { compareMoves } from '../ai/compare';
import { makeView } from '../engine/view';
import { Settings } from './settings';
import { EndScreen } from './EndScreen';
import { ReviewScreen } from './ReviewScreen';
import { Menu } from './Menu';
import { Flight, FlyingCards } from './FlyingCards';

type Game = GameApi;

function useViewport() {
  const [vp, setVp] = useState({ w: window.innerWidth, h: window.innerHeight });
  useEffect(() => {
    const on = () => setVp({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', on);
    window.addEventListener('orientationchange', on);
    return () => {
      window.removeEventListener('resize', on);
      window.removeEventListener('orientationchange', on);
    };
  }, []);
  return vp;
}

/** Each seat's latest action in the current trick. */
function trickActions(log: GameEvent[]) {
  const acts: Record<number, GameEvent | undefined> = {};
  for (let i = log.length - 1; i >= 0; i--) {
    const e = log[i];
    if (e.kind === 'trickEnd') break;
    if ((e.kind === 'play' || e.kind === 'pass') && !acts[e.seat]) acts[e.seat] = e;
  }
  return acts;
}

const hintOrder = (a: Combo, b: Combo) =>
  bombStrength(a) - bombStrength(b) || a.size - b.size || a.key - b.key;

function PlayedCards({ combo, level }: { combo: Combo; level: number }) {
  const tx = useTx();
  const name = COMBO_NAMES[combo.type];
  const wildNote = (c: Card) => {
    const w = combo.wilds.find((x) => x.cardId === c.id);
    if (!w || (w.rank === level && combo.type !== 'straightFlush')) return undefined;
    return `★=${rankLabel(w.rank)}${w.suit ? SUIT_SYMBOL[w.suit] : ''}`;
  };
  return (
    <div className="played">
      <div className="combo-tag">
        {tx(`${name.zh} ${name.en}`)}
        {combo.type === 'bomb' ? ` ${combo.size}` : ''}
      </div>
      <div className="played-cards">
        {displayOrder(combo, level).map((c) => (
          <div className="played-card" key={c.id}>
            <CardView card={c} level={level} small note={wildNote(c)} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function Table({
  game,
  settings,
  setSettings,
  learnerPanel,
  onLearner,
  onOnline,
  online,
  onHome,
}: {
  game: Game;
  settings: Settings;
  setSettings: (s: Settings) => void;
  learnerPanel?: React.ReactNode;
  onLearner?: () => void;
  onOnline?: () => void;
  onHome?: () => void;
  /** Set during an online game: status chip + leave action. */
  online?: { label: string; status: 'ok' | 'warn'; onLeave: () => void };
}) {
  const spectator = game.spectator;
  const names = useNames();
  const tx = useTx();
  // Online games play like the real table: no hints, coach, undo or tracker.
  const real = (settings.realMatch || !!online) && !spectator;
  const { g, error, setError } = game;
  const r: RoundState = g.round;
  const level = r.level;
  const vp = useViewport();
  const myHand = r.hands[HUMAN];
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [custom, setCustom] = useState<ColSpec[] | null>(null);
  const [picker, setPicker] = useState<Combo[] | null>(null);
  const [hintIdx, setHintIdx] = useState(-1);
  const [sfIdx, setSfIdx] = useState<Record<string, number>>({});
  const [burst, setBurst] = useState<{ text: string; big: boolean; key: number } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [analysis, setAnalysis] = useState<AnalysisData | null>(null);
  const coachWhy = analysis?.kind === 'coach';
  const logLenRef = useRef(0);
  const myGroups = useMemo(
    () => arrange(myHand, level, custom).filter((c) => c.group && c.cards.length > 1).map((c) => c.cards),
    [myHand, level, custom],
  );
  logLenRef.current = r.log.length;
  // The expert's bubbles belong to one decision: clear them when play moves on.
  // Expert / Compare analysis belongs to one decision: close it when play moves on (coach reviews stay).
  useEffect(() => {
    setAnalysis((a) => (a?.kind === 'coach' ? a : null));
  }, [r.log.length, r.phase, g.match.handNumber]);
  const [coachMin, setCoachMin] = useState(false);
  useEffect(() => {
    setCoachMin(false);
    if (!game.coachCard || coachWhy) return; // stays open while you read "Why"
    const t = setTimeout(() => setCoachMin(true), 8000);
    return () => clearTimeout(t);
  }, [game.coachCard, coachWhy]);
  const [trackerOpen, setTrackerOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [flipVisible, setFlipVisible] = useState(true);
  const [flights, setFlights] = useState<Flight[]>([]);
  useEffect(() => {
    setFlipVisible(true);
    const t = setTimeout(() => setFlipVisible(false), 2300);
    return () => clearTimeout(t);
  }, [r.flip]);

  // Sizes: cards scale with the viewport (iPhone landscape ≈ 844×390).
  // Card size: fit the screen, and make sure the tallest column in my hand still shows every
  // card's rank and suit (each strip ≈ 0.44 of a card width), even on short screens.
  const tallestCol = useMemo(() => Math.max(1, ...arrange(myHand, level, custom).map((c) => c.cards.length)), [myHand, level, custom]);
  const cwFit = (vp.h * 0.45) / (1.38 + (tallestCol - 1) * 0.44 + 0.31);
  const cw = Math.round(Math.max(34, Math.min(72, vp.w / 17, vp.h / 5.6, cwFit)));
  const ch = Math.round(cw * 1.38);
  const handH = Math.round(Math.min(vp.h * 0.45, ch * 2.7));

  // Width of the partner's seat (avatar + name + card count), measured after each render.
  const [topSeatW, setTopSeatW] = useState(140);
  useLayoutEffect(() => {
    const el = document.querySelector('.seat-top');
    if (!el) return;
    const w = Math.round(el.getBoundingClientRect().width);
    if (Math.abs(w - topSeatW) > 2) setTopSeatW(w);
  });

  // Vertical layout of the played-card piles, from the real screen height.
  const tall = vp.h >= 600;
  const sfH = tall ? 28 : 22;
  const controlsH = tall ? 52 : 40;
  const playedH = Math.round(cw * 0.72 * 1.38) + 20;
  const handTop = vp.h - sfH - handH;
  const meTop = handTop - controlsH - 6 - playedH;
  const topY = (tall ? 74 : 56) + 2;
  // Two piles stacked in the middle only if they don't overlap; otherwise partner's pile
  // goes up beside their avatar.
  const stackFits = topY + playedH + 4 <= meTop;
  const paStyle: Record<string, React.CSSProperties> = {
    me: { bottom: vp.h - (handTop - controlsH - 6) },
    // Beside the partner's seat, measured, so long names never collide with the pile.
    top: stackFits ? { top: topY } : { top: 4, left: `calc(var(--cx) + ${Math.round(topSeatW / 2) + 8}px)`, transform: 'none' },
  };
  // Learner Mode reserves a column on the right for the explanation panel.
  const reserve = learnerPanel ? Math.round(Math.min(320, vp.w * 0.38)) : 0;
  const handW = Math.min(vp.w - reserve - 2 * Math.max(92, cw * 1.7), cw * 22);

  // Reset per-hand UI when a new hand starts.
  const handKey = `${g.match.handNumber}`;
  useEffect(() => {
    setCustom(null);
    setSelected(new Set());
  }, [handKey]);

  const who = actor(r);
  const myTurn = r.phase === 'play' && who === HUMAN && !g.result && !spectator;
  const top = r.lastPlay?.combo ?? null;
  const leading = myTurn && !r.lastPlay;

  // Clear selection/hints when the turn changes.
  useEffect(() => {
    setHintIdx(-1);
    setPicker(null);
  }, [r.turn, r.log.length]);
  useEffect(() => {
    setSelected((s) => {
      const ids = new Set(myHand.map((c) => c.id));
      const n = new Set([...s].filter((id) => ids.has(id)));
      return n.size === s.size ? s : n;
    });
  }, [myHand]);

  // Bomb burst animation.
  const lastLogLen = useRef(r.log.length);
  useEffect(() => {
    const fresh = r.log.slice(lastLogLen.current);
    lastLogLen.current = r.log.length;
    for (const e of fresh) {
      if (e.kind === 'play' && isBomb(e.combo)) {
        const big = e.combo.type !== 'bomb' || e.combo.size >= 6;
        const text = e.combo.type === 'jokerBomb' ? '天王炸 JOKER BOMB!' : e.combo.type === 'straightFlush' ? '同花顺 STRAIGHT FLUSH!' : '炸弹 BOMB!';
        setBurst({ text, big, key: Date.now() });
      }
      if (e.kind === 'trickEnd' && e.inherited) {
        setNotice(`接风 Inherit the lead: ${names[e.leader]} leads`);
      }
    }
  }, [r.log]);
  useEffect(() => {
    if (!burst) return;
    const t = setTimeout(() => setBurst(null), 1300);
    return () => clearTimeout(t);
  }, [burst]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 2600);
    return () => clearTimeout(t);
  }, [notice]);
  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(null), 2200);
    return () => clearTimeout(t);
  }, [error, setError]);

  // Tribute notices.
  const transfersShown = useRef(0);
  useEffect(() => {
    const tr = r.tribute;
    if (!tr) {
      transfersShown.current = 0;
      return;
    }
    if (tr.kind === 'anti' && transfersShown.current === 0) {
      setNotice(`抗贡 Anti-tribute! ${tr.reason}. ${names[tr.leader!]} leads.`);
      transfersShown.current = -1;
    }
    if (tr.kind === 'none' && tr.reason && transfersShown.current === 0) {
      setNotice(tr.reason);
      transfersShown.current = -1;
    }
    if (tr.transfers.length > transfersShown.current && transfersShown.current >= 0) {
      const fresh = tr.transfers.slice(transfersShown.current);
      transfersShown.current = tr.transfers.length;
      const lines = fresh.map((t) => {
        const visible = t.from === HUMAN || t.to === HUMAN;
        const verb = t.kind === 'tribute' ? '进贡 tribute' : '还贡 return';
        return `${names[t.from]} → ${names[t.to]}: ${verb}${visible ? ` ${cardLabel(t.card)}` : ''}`;
      });
      setNotice(lines.join(' · ') + (tr.tie && fresh[0]?.kind === 'tribute' ? ' (equal cards → given clockwise)' : ''));
      const stamp = Date.now();
      setFlights((fl) => [
        ...fl,
        ...fresh.map((t, i) => ({
          id: `${stamp}-${i}`,
          card: t.card,
          from: t.from,
          to: t.to,
          faceUp: t.from === HUMAN || t.to === HUMAN,
          delay: i * 350,
        })),
      ]);
      game.hold(1300 + fresh.length * 350);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r.tribute]);

  const columns = useMemo(() => arrange(myHand, level, custom), [myHand, level, custom]);
  const selCards = useMemo(() => myHand.filter((c) => selected.has(c.id)), [myHand, selected]);

  // Tribute / return mode for the human.
  // I owe tribute / a return whenever I'm among those pending (others may be choosing at the same time).
  const tributeMode = r.phase === 'tribute' && !spectator && !!r.tribute?.tributors.includes(HUMAN) && !r.tribute.chosen[HUMAN];
  const returnMode = r.phase === 'return' && !spectator && !!r.tribute?.pendingReturns.some((p) => p.from === HUMAN);
  const allowed = useMemo(() => {
    if (tributeMode) return new Set(tributeOptions(myHand, level).map((c) => c.id));
    if (returnMode) return new Set(returnOptions(myHand, level).map((c) => c.id));
    return null;
  }, [tributeMode, returnMode, myHand, level]);
  useEffect(() => {
    // Forced tribute card: auto-select when there is no choice.
    if (tributeMode && allowed && allowed.size === 1) setSelected(new Set(allowed));
  }, [tributeMode, allowed]);

  // Legal readings of the current selection.
  const readings = useMemo(() => {
    if (!myTurn || selCards.length === 0) return [];
    const all = analyze(selCards, level);
    return top ? all.filter((c) => beats(c, top)) : all;
  }, [myTurn, selCards, level, top]);

  const legal = useMemo(() => (myTurn ? legalPlays(myHand, level, top).sort(hintOrder) : []), [myTurn, myHand, level, top]);

  // Turn timer (3.10): on timeout, pass if legal, otherwise lead the lowest single.
  const deciding = myTurn || tributeMode || returnMode;
  const decisionKey = `${g.match.handNumber}-${r.phase}-${r.turn}-${r.log.length}-${r.tribute?.transfers.length ?? 0}`;
  const [deadline, setDeadline] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    setDeadline(deciding && settings.turnTimer ? Date.now() + settings.turnTimer * 1000 : null);
  }, [decisionKey, deciding, settings.turnTimer]);
  useEffect(() => {
    if (deadline === null) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [deadline]);
  const secondsLeft = deadline === null ? null : Math.max(0, Math.ceil((deadline - now) / 1000));
  useEffect(() => {
    if (deadline === null || now < deadline) return;
    setDeadline(null);
    setNotice('Time is up: played automatically');
    if (tributeMode || returnMode) {
      const opts = [...(allowed ?? [])].map((id) => myHand.find((c) => c.id === id)!);
      opts.sort((a, b) => cardPower(a, level) - cardPower(b, level));
      if (opts.length) (tributeMode ? game.tribute : game.giveBack)(opts[0].id);
    } else if (myTurn) {
      if (r.lastPlay) game.pass();
      else {
        const singles = legal.filter((c) => c.type === 'single');
        if (singles.length) game.play(singles[0]);
      }
    }
    setSelected(new Set());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now, deadline]);
  const timerEl =
    secondsLeft !== null ? (
      <div className={`timer ${secondsLeft <= 5 ? 'low' : ''}`} aria-label="Turn timer">
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
          <circle cx="12" cy="13" r="8" fill="none" stroke="currentColor" strokeWidth="2.2" />
          <path d="M12 9v4l3 2M5 4l3-2M19 4l-3-2" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" />
        </svg>
        {secondsLeft}
      </div>
    ) : null;

  const doPlay = () => {
    if (!readings.length) {
      const any = analyze(selCards, level).length > 0;
      setError(any ? "Doesn't beat the last play" : 'Illegal combination');
      return;
    }
    if (readings.length > 1) {
      setPicker(readings);
      return;
    }
    game.play(readings[0]);
    setSelected(new Set());
  };
  /** Compare the move I'm considering (selected cards, or pass) with the expert's. */
  const doCompare = () => {
    const mine = selCards.length ? readings[0] ?? null : null;
    if (selCards.length && !mine) {
      setError('Select a legal play first (or nothing, to compare passing)');
      return;
    }
    game.noteAid('compare', mine);
    setNotice('Comparing your idea with the expert…');
    const at = r.log.length;
    const view = makeView(r, g.match, g.rules, HUMAN);
    game
      .askCompare(mine)
      .then((ans) => {
        if (logLenRef.current !== at) return;
        setNotice(null);
        setAnalysis({
          kind: 'compare',
          exp: explain(ans, myHand, level, myGroups),
          cmp: compareMoves(ans, mine, view),
          expertCombo: ans.combo,
          mineCombo: mine,
          top: r.lastPlay,
          hand: myHand,
          level,
        });
      })
      .catch(() => setNotice(null));
  };
  const doExpert = () => {
    game.noteAid('expert');
    setNotice('Expert is thinking…');
    const at = r.log.length;
    game
      .askExpert()
      .then((ans) => {
        if (logLenRef.current !== at) return; // the turn moved on
        if (ans.combo) setSelected(new Set(ans.combo.cards.map((c) => c.id)));
        else setSelected(new Set());
        setNotice(null);
        setAnalysis({ kind: 'expert', exp: explain(ans, myHand, level, myGroups), expertCombo: ans.combo, top: r.lastPlay, hand: myHand, level });
      })
      .catch(() => setNotice(null));
  };
  /** Ask the expert about my own groups (and, on my turn, the best play that keeps them). */
  const doCheckGroups = () => {
    const adv = adviseGroups(myHand, level, myGroups);
    if (!myTurn) {
      setAnalysis({ kind: 'groups', groups: adv, expertCombo: null, top: null, hand: myHand, level });
      return;
    }
    game.noteAid('expert');
    setNotice('Checking your groups with the expert…');
    const at = r.log.length;
    const view = makeView(r, g.match, g.rules, HUMAN);
    const groupsNow = myGroups;
    game
      .askExpert()
      .then(async (ans) => {
        if (logLenRef.current !== at) return;
        const keep = rankMoves(view, 'expert').find((m) => !breaksGroup(m.combo, groupsNow));
        if (breaksGroup(ans.combo, groupsNow) && keep) {
          // Head-to-head: the expert's move vs the best move that keeps my groups.
          const c = await game.askCompare(keep.combo);
          if (logLenRef.current !== at) return;
          setAnalysis({
            kind: 'groups',
            groups: adv,
            exp: explain(c, myHand, level, groupsNow),
            cmp: compareMoves(c, keep.combo, view),
            expertCombo: c.combo,
            mineCombo: keep.combo,
            mineTitle: 'Keeping your groups 保留你的组',
            top: r.lastPlay,
            hand: myHand,
            level,
          });
        } else {
          setAnalysis({ kind: 'groups', groups: adv, exp: explain(ans, myHand, level, groupsNow), expertCombo: ans.combo, top: r.lastPlay, hand: myHand, level });
        }
        setNotice(null);
      })
      .catch(() => setNotice(null));
  };
  // Keyboard: Enter = play the selection (or confirm tribute/return), Esc = clear selection.
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyRef.current = (e: KeyboardEvent) => {
    if (menuOpen || reviewOpen || g.result) return;
    if ((e.target as HTMLElement)?.closest?.('input, select, textarea')) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      if (picker) return;
      if (myTurn) doPlay();
      else if ((tributeMode || returnMode) && selCards.length === 1 && allowed?.has(selCards[0].id)) {
        (tributeMode ? game.tribute : game.giveBack)(selCards[0].id);
        setSelected(new Set());
      }
    } else if (e.key === 'Escape') {
      setSelected(new Set());
      setPicker(null);
    }
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);

  const doHint = () => {
    game.noteAid('hint');
    if (!legal.length) {
      setError('No cards can beat this — tap Pass');
      return;
    }
    const i = (hintIdx + 1) % legal.length;
    setHintIdx(i);
    setSelected(new Set(legal[i].cards.map((c) => c.id)));
  };
  const sfBySuit = useMemo(() => {
    const m: Record<string, Combo[]> = {};
    if (r.phase !== 'play') return m;
    for (const p of generatePlays(myHand, level)) if (p.type === 'straightFlush') (m[p.suit!] ??= []).push(p);
    return m;
  }, [myHand, level, r.phase]);
  const pickSF = (s: Suit) => {
    const list = sfBySuit[s];
    if (!list?.length) return;
    const i = ((sfIdx[s] ?? -1) + 1) % list.length;
    setSfIdx({ ...sfIdx, [s]: i });
    setSelected(new Set(list[i].cards.map((c) => c.id)));
  };
  const doSort = () => {
    if (selected.size === 0) {
      setCustom(null);
      setNotice('Hand reset to rank order');
      return;
    }
    doGroup();
  };
  /** Snapshot of the current arrangement as specs (so reorders keep everything in place). */
  const currentSpecs = (): ColSpec[] => arrange(myHand, level, custom).map((c) => ({ ids: c.cards.map((x) => x.id), group: c.group }));
  /** Make the selected cards their own labelled column, at the left. */
  const doGroup = () => {
    if (selected.size === 0) return;
    const rest = currentSpecs()
      .map((c) => ({ ...c, ids: c.ids.filter((id) => !selected.has(id)) }))
      .filter((c) => c.ids.length);
    // Keep the group in hand order (strongest first).
    const ids = columns.flatMap((c) => c.cards.map((x) => x.id)).filter((id) => selected.has(id));
    setCustom([{ ids, group: true }, ...rest]);
    setSelected(new Set());
  };
  const doReorder = (from: number, to: number) => {
    const specs = currentSpecs();
    const [m] = specs.splice(from, 1);
    specs.splice(to, 0, m);
    setCustom(specs);
  };
  const doUngroup = (i: number) => {
    const specs = currentSpecs();
    specs.splice(i, 1); // its cards fall back into the normal rank columns
    setCustom(specs.filter((c) => c.group));
  };
  const doAutoSort = () => {
    setCustom(sortGroups(planHand(myHand, level).groups, level).map((gr) => ({ ids: gr.cards.map((c) => c.id), group: false })));
    setSelected(new Set());
  };

  const acts = trickActions(r.log);
  const counts = r.hands.map((h) => h.length);
  const countLabel = (s: number) => (g.rules.realisticCounts && counts[s] > 10 ? '10+' : String(counts[s]));
  const place = (s: number) => r.finished.indexOf(s);
  const levelTeam = r.levelTeam ?? 0;

  const seat = (s: number, pos: string) => {
    const p = PLAYERS[s];
    const pl = place(s);
    const exact = !g.rules.realisticCounts || counts[s] <= 10;
    return (
      <div className={`seat seat-${pos} ${who === s && !g.result ? 'turn' : ''}`}>
        <div className="avatar" style={{ borderColor: p.frame }}>
          <Avatar kind={p.avatar} />
          {pl >= 0 && (
            <div className={`place-badge ${PLACES[pl].cls}`}>
              {pl < 2 && <Mascot place={pl + 1} />}
              {settings.lang === 'english' ? PLACES[pl].en : PLACES[pl].zh}
            </div>
          )}
          {exact && counts[s] > 0 && counts[s] <= 10 && s !== HUMAN && <div className="count-bubble">{counts[s]}</div>}
        </div>
        <div className="name-tag">{s === HUMAN ? `${spectator ? 'Your bot' : names[s]} · Lv ${rankLabel(g.match.levels[0])}` : names[s]}</div>
        {s !== HUMAN && !online && settings.botStyles === 'varied' && g.styles?.[s] && g.styles[s] !== 'balanced' && (
          <div className={`style-chip ${g.styles[s]}`} title={STYLE_INFO[g.styles[s]].tip}>
            {tx(STYLE_INFO[g.styles[s]].label)}
          </div>
        )}
        {s !== HUMAN && counts[s] > 0 && <CardBack count={countLabel(s)} />}
      </div>
    );
  };

  const playedArea = (s: number, pos: string) => {
    const a = acts[s];
    return (
      <div className={`played-area pa-${pos}`} style={paStyle[pos]}>
        {a?.kind === 'play' && <PlayedCards combo={a.combo} level={level} />}
        {a?.kind === 'pass' && <div className="pass-bubble">{tx('过 Pass')}</div>}
      </div>
    );
  };

  // Partner's hand face up after I go out.
  const showPartner = !online && settings.showPartnerHand && place(HUMAN) >= 0 && r.phase === 'play' && r.hands[partnerOf(HUMAN)].length > 0;

  // Card tracker: copies still unseen from my point of view.
  const tracker = useMemo(() => {
    const seen = new Map<string, number>();
    const keyOf = (c: Card) => (c.rank === level ? 'L' : String(c.rank));
    const add = (c: Card) => seen.set(keyOf(c), (seen.get(keyOf(c)) ?? 0) + 1);
    myHand.forEach(add);
    for (const e of r.log) if (e.kind === 'play') e.combo.cards.forEach(add);
    // Cards I gave away in tribute are known to be in another hand: count as unseen.
    const total = new Map<string, number>();
    for (const c of DECK) total.set(keyOf(c), (total.get(keyOf(c)) ?? 0) + 1);
    const ranks = ['16', '15', 'L', ...[14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2].filter((x) => x !== level).map(String)];
    return ranks.map((k) => ({
      label: k === '16' ? 'BJ' : k === '15' ? 'SJ' : k === 'L' ? `${rankLabel(level)}级` : rankLabel(Number(k)),
      left: (total.get(k) ?? 0) - (seen.get(k) ?? 0),
    }));
  }, [myHand, r.log, level]);

  const humanControls = () => {
    if (g.result) return null;
    if (tributeMode || returnMode) {
      const sel = selCards.length === 1 && allowed?.has(selCards[0].id);
      return (
        <div className="controls">
          <div className="phase-note">
            {tributeMode ? (
              <T inline {...TERMS.tribute} />
            ) : (
              <T inline {...TERMS.returnT} />
            )}
            : {tributeMode ? 'give your highest card' : 'give back one card of 10 or lower'}
          </div>
          <button
            className="pill green"
            disabled={!sel}
            onClick={() => {
              if (!sel) return;
              (tributeMode ? game.tribute : game.giveBack)(selCards[0].id);
              setSelected(new Set());
            }}
          >
            {tx(tributeMode ? 'Give 进贡' : 'Return 还贡')}
          </button>
          {timerEl}
        </div>
      );
    }
    if (!myTurn) return null;
    return (
      <div className="controls">
        <button className="pill yellow" disabled={leading} onClick={() => game.pass()}>
          <T {...TERMS.pass} />
        </button>
        {timerEl}
        {!real && (
          <button className="pill blue" onClick={doHint}>
            <T {...TERMS.hint} />
          </button>
        )}
        <button className={`pill green ${readings.length ? '' : 'off'}`} onClick={doPlay}>
          <T {...TERMS.play} />
        </button>
        {!real && (readings.length > 0 || (selCards.length === 0 && !leading)) && (
          <button className="pill teal small" onClick={doCompare} title="Compare what you're thinking with the expert's move">
            {selCards.length ? 'Compare' : 'Compare pass'}
            {settings.lang !== 'english' && (
              <>
                <br />
                <span className="zh">对比</span>
              </>
            )}
          </button>
        )}
        {!real && (
          <button className="pill purple small" onClick={doExpert} title="Expert suggestion">
            Expert
            {settings.lang !== 'english' && (
              <>
                <br />
                <span className="zh">专家</span>
              </>
            )}
          </button>
        )}
      </div>
    );
  };

  const flipShown = r.flip && r.log.length === 0 && flipVisible;

  return (
    <div
      className={`table ${learnerPanel ? 'learner' : ''}`}
      style={{ ['--cw' as string]: `${cw}px`, ['--ch' as string]: `${ch}px`, ['--reserve' as string]: `${reserve}px` }}
    >
      <div className="rim" />
      <div className="watermark">
        <div>Guan Dan Practice</div>
        <div className="wm-sub">
          Level {rankLabel(level)} · {settings.rules.aMustBePlayed ? 'A must be played' : 'A optional'}
        </div>
      </div>

      <div className="topleft">
        <div className="level-box">
          <div className="lb-label">{tx('级牌 Level')}</div>
          <div className="lb-rank">{rankLabel(level)}</div>
        </div>
        <div className="score-chip">
          <span className={levelTeam === 0 ? 'cur' : ''}>Us {rankLabel(g.match.levels[0])}</span>
          {g.match.aStrikes[0] > 0 && <span className="strike-mark">A✗{g.match.aStrikes[0]}</span>} ·{' '}
          <span className={levelTeam === 1 ? 'cur' : ''}>Them {rankLabel(g.match.levels[1])}</span>
          {g.match.aStrikes[1] > 0 && <span className="strike-mark">A✗{g.match.aStrikes[1]}</span>}
          <div className="hand-no">Hand {g.match.handNumber + 1}</div>
        </div>
      </div>

      <div className="topright">
        <a
          className="icon-btn music-btn"
          href={PLAYLIST_URL}
          target="_blank"
          rel="noopener noreferrer"
          title="Music: opens your playlist in Spotify"
          onClick={() => setNotice(tx('Opening Spotify 音乐: tap Shuffle play, then switch back to the game'))}
        >
          ♫
        </a>
        {settings.trackerEnabled && !real && (
          <button className="icon-btn" onClick={() => setTrackerOpen((o) => !o)} title="Card tracker 记牌器">
            <svg viewBox="0 0 24 24" width="22" height="22">
              <rect x="4" y="4" width="13" height="17" rx="2" fill="#fff" stroke="#333" strokeWidth="1.5" />
              <rect x="7" y="2.5" width="7" height="3" rx="1" fill="#f2b233" stroke="#333" />
              <path d="M7 10h7M7 13h7M7 16h4" stroke="#555" strokeWidth="1.3" />
              <path d="M15 19 L21 8 L23 9 L17 20 Z" fill="#f08c00" stroke="#333" strokeWidth="0.8" />
            </svg>
          </button>
        )}
        <button className="icon-btn round" onClick={() => setMenuOpen(true)}>
          ≡
        </button>
      </div>

      {trackerOpen && settings.trackerEnabled && !real && (
        <div className="tracker" onClick={() => setTrackerOpen(false)}>
          <div className="tracker-title">
            <T inline {...TERMS.tracker} /> — unseen copies
          </div>
          <div className="tracker-grid">
            {tracker.map((t) => (
              <div key={t.label} className={`tr-cell ${t.left === 0 ? 'zero' : ''}`}>
                <div className="tr-rank">{t.label}</div>
                <div className="tr-n">{t.left}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {seat(2, 'top')}
      {seat(3, 'left')}
      {seat(1, 'right')}
      {seat(0, 'me')}
      {playedArea(2, 'top')}
      {playedArea(3, 'left')}
      {playedArea(1, 'right')}
      {playedArea(0, 'me')}

      {flipShown && (
        <div className="flip">
          <div className="flip-card">
            <CardView card={r.flip!.card} level={level} />
          </div>
          <div className="flip-text">
            Flipped {cardLabel(r.flip!.card)} → {names[r.flip!.seat]} {r.flip!.seat === HUMAN ? 'lead' : 'leads'}
          </div>
        </div>
      )}

      {!spectator && humanControls()}

      {showPartner && (
        <div className="ph-title" style={{ bottom: sfH + handH + 2 }}>
          <T inline {...TERMS.partnerHand} /> · {names[partnerOf(HUMAN)]}
        </div>
      )}
      <div className="hand-wrap" style={{ height: handH }}>
        {showPartner ? (
          <Hand
            columns={defaultColumns(r.hands[partnerOf(HUMAN)], level).map((cards) => ({ cards, group: false }))}
            level={level}
            selected={NO_SELECTION}
            onChange={() => {}}
            width={handW}
            height={handH}
            cw={cw}
            ch={ch}
          />
        ) : (
        <Hand
          columns={columns}
          level={level}
          selected={selected}
          onChange={setSelected}
          allowed={allowed}
          width={handW}
          height={handH}
          cw={cw}
          ch={ch}
          onReorder={doReorder}
          onUngroup={doUngroup}
        />
        )}
      </div>

      {r.phase === 'play' && !g.result && !spectator && (
        <div className="sf-bar">
          <span className="sf-label">
            <T inline {...TERMS.straightFlush} />
          </span>
          {SUITS.map((s) => (
            <button
              key={s}
              className={`sf-btn ${s === 'H' || s === 'D' ? 'red' : ''}`}
              disabled={!sfBySuit[s]?.length}
              onClick={() => pickSF(s)}
            >
              {SUIT_SYMBOL[s]}
            </button>
          ))}
        </div>
      )}

      <div className="sort-btns">
        {selected.size >= 2 && !tributeMode && !returnMode && (
          <button className="group-btn" onClick={doGroup} title="Keep the selected cards together as one column">
            {tx(`Group 组 (${selected.size})`)}
          </button>
        )}
        {myGroups.length > 0 && !real && r.phase === 'play' && !g.result && (
          <button className="teal" onClick={doCheckGroups} title="Ask the expert what it thinks of your grouped cards">
            {tx('Check groups 问专家')}
          </button>
        )}
        <button className="orange" onClick={doSort} title="Select cards, then tap to group them. Tap with nothing selected to reset.">
          <T {...TERMS.sort} />
        </button>
        <button className="orange" onClick={doAutoSort}>
          <T {...TERMS.autoSort} />
        </button>
      </div>

      {error && <div className="toast">{tx(error)}</div>}
      {notice && !error && <div className="toast notice">{tx(notice)}</div>}

      {picker && (
        <div className="picker">
          <div className="picker-title">Play as:</div>
          {picker.map((c, i) => (
            <button
              key={i}
              className="pill blue"
              onClick={() => {
                game.play(c);
                setPicker(null);
                setSelected(new Set());
              }}
            >
              {c.type === 'bomb' ? `${c.size}-card bomb` : COMBO_NAMES[c.type].en}{' '}
              {c.wilds.length ? `(★ = ${c.wilds.map((w) => rankLabel(w.rank)).join(', ')})` : ''}
            </button>
          ))}
          <button className="pill yellow" onClick={() => setPicker(null)}>
            Cancel
          </button>
        </div>
      )}

      {burst && (
        <div key={burst.key} className={`burst ${burst.big ? 'big' : ''}`}>
          {tx(burst.text)}
        </div>
      )}

      <FlyingCards flights={flights} level={level} onDone={(id) => setFlights((fl) => fl.filter((f) => f.id !== id))} />

      {learnerPanel}

      {online && (
        <div className={`online-chip ${online.status}`}>
          {online.status === 'ok' ? '●' : '○'} {online.label}
          <button onClick={online.onLeave}>Leave</button>
        </div>
      )}

      {!spectator && game.canUndo && (
        <button className="undo-btn" onClick={() => { game.undo(); setSelected(new Set()); }} title="Undo my last move">
          ↶ Undo
        </button>
      )}

      {game.coachCard && !g.result && coachMin && (
        <button className="coach-chip" onClick={() => setCoachMin(false)}>
          ⚑ Coach
        </button>
      )}
      {game.coachCard && !g.result && !coachMin && (
        <div className="coach-card">
          <button className="coach-x" onClick={game.dismissCoach} aria-label="Dismiss">
            ✕
          </button>
          <div className="coach-title">{tx('Coach 教练')}</div>
          <div>
            Expert would play: <b>{tx(game.coachCard.expert)}</b>
          </div>
          <div className="coach-why">{tx(game.coachCard.reason)}.</div>
          <div className="coach-small">
            You played {tx(game.coachCard.mine)}.{' '}
            {game.coachCard.unit === 'levels' ? `Rough estimate: about ${game.coachCard.diff.toFixed(1)} levels worse.` : ''}
          </div>
          {game.coachCard.explanation && (
            <button
              className="why-more"
              onClick={() =>
                setAnalysis({
                  kind: 'coach',
                  exp: game.coachCard!.explanation!,
                  expertCombo: game.coachCard!.expertCombo,
                  mineCombo: game.coachCard!.mineCombo,
                  mineLabel: game.coachCard!.mine,
                  top: game.coachCard!.top ?? null,
                  level,
                })
              }
            >
              {tx('▸ Why? Open the full analysis')}
            </button>
          )}
        </div>
      )}

      {analysis && !real && (!g.result || analysis.kind === 'coach') && (
        <AnalysisPage
          data={analysis}
          onClose={() => setAnalysis(null)}
          onUseExpert={
            analysis.kind === 'coach'
              ? undefined
              : () => {
                  setSelected(new Set(analysis.expertCombo ? analysis.expertCombo.cards.map((c) => c.id) : []));
                  setAnalysis(null);
                }
          }
        />
      )}

      {g.result && !reviewOpen && <EndScreen game={game} onReview={spectator ? undefined : () => setReviewOpen(true)} />}
      {reviewOpen && <ReviewScreen g={g} mistakes={game.mistakes} onClose={() => setReviewOpen(false)} />}
      {menuOpen && (
        <Menu game={game} settings={settings} setSettings={setSettings} onClose={() => setMenuOpen(false)} onLearner={onLearner} onOnline={onOnline} online={!!online} onHome={onHome} />
      )}
    </div>
  );
}
