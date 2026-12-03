// Online play. The host's phone runs the authoritative game (rules + bots) and sends every
// player only their own view; friends' phones send their actions to the host.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DataConnection } from 'peerjs';
import type Peer from 'peerjs';
import { makeRng } from '../engine/cards';
import { Combo, isBomb } from '../engine/combos';
import { applyAction, giveReturn, giveTribute, playAction, startRound } from '../engine/round';
import { makeView } from '../engine/view';
import { askBot } from '../ai/client';
import { chooseReturn, chooseTribute } from '../ai/expert';
import { PLAYERS } from '../ui/Avatar';
import { Settings } from '../ui/settings';
import { GameApi, GameState, finish, freshGame } from '../ui/useGame';
import { Lobby, NetAction, ROOM_PREFIX, SeatInfo, ToClient, ToHost, clientId, makePeer, newRoomCode } from './peer';
import { redact, rotateNames, viewFor } from './view';
import { decisionTimer, recordDecision, recordState } from '../ui/journal';

const HOST_KEY = 'guandan.host.v1';
const NAME_KEY = 'guandan.name';
/** A disconnected friend's seat is covered by a bot after this long. */
const GRACE_MS = 20000;

export const savedName = () => {
  try {
    return localStorage.getItem(NAME_KEY) ?? '';
  } catch {
    return '';
  }
};
export const saveName = (n: string) => {
  try {
    localStorage.setItem(NAME_KEY, n);
  } catch {
    /* ignore */
  }
};

const botSeat = (i: number): SeatInfo => ({ kind: 'bot', name: PLAYERS[i].name });
export const seatNames = (seats: SeatInfo[]) => seats.map((s, i) => (s.kind === 'bot' ? PLAYERS[i].name : s.name || 'Friend'));

function applyNet(g: GameState, seat: number, a: NetAction): GameState {
  const r = g.round;
  const round =
    a.kind === 'play' ? applyAction(r, seat, a.action) : a.kind === 'tribute' ? giveTribute(r, seat, a.cardId) : giveReturn(r, seat, a.cardId);
  return finish({ ...g, round });
}

const noop = () => {};

// ---------------------------------------------------------------------------
// Host

interface HostSaved {
  lobby: Lobby;
  g: GameState | null;
}
function loadHost(): HostSaved | null {
  try {
    return JSON.parse(localStorage.getItem(HOST_KEY) ?? 'null');
  } catch {
    return null;
  }
}
export const hostSessionExists = () => !!loadHost();
export const clearHost = () => {
  try {
    localStorage.removeItem(HOST_KEY);
  } catch {
    /* ignore */
  }
};

export function useHost(settings: Settings, active: boolean) {
  const saved = useRef(loadHost()).current;
  const [lobby, setLobby] = useState<Lobby>(
    () => saved?.lobby ?? { code: newRoomCode(), started: false, seats: [{ kind: 'host', name: savedName() || 'Host' }, botSeat(1), botSeat(2), botSeat(3)] },
  );
  const [g, setG] = useState<GameState | null>(saved?.g ?? null);
  const [status, setStatus] = useState<'connecting' | 'open' | 'error'>('connecting');
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const lobbyRef = useRef(lobby);
  lobbyRef.current = lobby;
  const gRef = useRef(g);
  gRef.current = g;
  const conns = useRef(new Map<DataConnection, string | null>()); // connection → clientId
  const awaySince = useRef(new Map<number, number>());
  const visitorNames = useRef(new Map<string, string>()); // clientId → name, before they sit
  const rng = useRef(makeRng(Date.now() % 2 ** 31));

  useEffect(() => {
    if (!active) return;
    try {
      localStorage.setItem(HOST_KEY, JSON.stringify({ lobby, g }));
    } catch {
      /* ignore */
    }
  }, [lobby, g, active]);

  const seatOf = (cid: string | null) => (cid ? lobbyRef.current.seats.findIndex((s) => s.clientId === cid) : -1);

  const send = (c: DataConnection, m: ToClient) => {
    try {
      if (c.open) c.send(m);
    } catch {
      /* dropped */
    }
  };

  // Send every connected friend the lobby and their own view of the game.
  useEffect(() => {
    if (!active) return;
    const names = seatNames(lobby.seats);
    for (const [c, cid] of conns.current) {
      const you = seatOf(cid);
      send(c, { t: 'lobby', lobby, you: you >= 0 ? you : null });
      if (g && lobby.started && you >= 0) send(c, { t: 'state', g: viewFor(g, you), names: rotateNames(names, you) });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lobby, g, active]);

  const updateSeats = (fn: (seats: SeatInfo[]) => SeatInfo[]) => setLobby((l) => ({ ...l, seats: fn(l.seats.map((s) => ({ ...s }))) }));

  const onMsg = (c: DataConnection, m: ToHost) => {
    if (m.t === 'hello') {
      conns.current.set(c, m.clientId);
      if (m.name) visitorNames.current.set(m.clientId, m.name);
      const i = lobbyRef.current.seats.findIndex((s) => s.clientId === m.clientId);
      if (i >= 0) {
        awaySince.current.delete(i);
        updateSeats((seats) => {
          seats[i] = { ...seats[i], connected: true, name: m.name || seats[i].name };
          return seats;
        });
      } else setLobby((l) => ({ ...l })); // re-broadcast lobby to the newcomer
      return;
    }
    const cid = conns.current.get(c) ?? null;
    if (!cid) return;
    if (m.t === 'sit') {
      if (m.seat < 1 || m.seat > 3) return;
      updateSeats((seats) => {
        if (seats[m.seat].kind !== 'bot') return seats;
        const prev = seats.findIndex((s) => s.clientId === cid);
        const name = visitorNames.current.get(cid) || (prev >= 0 ? seats[prev].name : 'Friend');
        if (prev >= 0) seats[prev] = botSeat(prev);
        seats[m.seat] = { kind: 'human', name, clientId: cid, connected: true };
        return seats;
      });
      return;
    }
    if (m.t === 'act') {
      const seat = seatOf(cid);
      const cur = gRef.current;
      if (seat < 0 || !cur) return;
      try {
        setG(applyNet(cur, seat, m.act));
      } catch (e) {
        send(c, { t: 'error', msg: (e as Error).message });
      }
      return;
    }
    if (m.t === 'next') nextHand();
  };

  // Peer lifecycle.
  useEffect(() => {
    if (!active) return;
    let dead = false;
    let peer: Peer | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const open = () => {
      peer = makePeer(ROOM_PREFIX + lobbyRef.current.code);
      setStatus('connecting');
      peer.on('open', () => {
        setStatus('open');
        setError(null);
      });
      peer.on('error', (e: { type?: string }) => {
        if (dead) return;
        if (e.type === 'unavailable-id' || e.type === 'network' || e.type === 'server-error' || e.type === 'socket-error') {
          setStatus('connecting');
          peer?.destroy();
          retry = setTimeout(open, 3000);
        } else if (e.type !== 'peer-unavailable') {
          setStatus('error');
          setError(`Connection problem (${e.type ?? 'unknown'})`);
        }
      });
      peer.on('disconnected', () => {
        if (!dead && peer && !peer.destroyed) peer.reconnect();
      });
      peer.on('connection', (c: DataConnection) => {
        conns.current.set(c, null);
        c.on('data', (d) => onMsg(c, d as ToHost));
        const gone = () => {
          const cid = conns.current.get(c);
          conns.current.delete(c);
          const i = seatOf(cid ?? null);
          if (i >= 0 && ![...conns.current.values()].includes(cid ?? null)) {
            awaySince.current.set(i, Date.now());
            updateSeats((seats) => {
              seats[i] = { ...seats[i], connected: false };
              return seats;
            });
          }
        };
        c.on('close', gone);
        c.on('error', gone);
      });
    };
    open();
    return () => {
      dead = true;
      if (retry) clearTimeout(retry);
      peer?.destroy();
      conns.current.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, lobby.code]);

  // Re-check disconnected friends so a bot can cover them after the grace period.
  useEffect(() => {
    if (!active || awaySince.current.size === 0) return;
    const t = setInterval(() => setTick((x) => x + 1), 3000);
    return () => clearInterval(t);
  }, [active, lobby]);

  const isBot = useCallback(
    (s: number) => {
      const seat = lobby.seats[s];
      if (seat.kind === 'bot') return true;
      if (seat.kind === 'human' && !seat.connected) return Date.now() - (awaySince.current.get(s) ?? Date.now()) > GRACE_MS;
      return false;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lobby, tick],
  );

  // Bots (and covered seats) act with human-like timing.
  useEffect(() => {
    if (!active || !g || !lobby.started || g.result) return;
    const r = g.round;
    let who: number | null = null;
    if (r.phase === 'tribute') who = r.tribute!.tributors.find((s) => !r.tribute!.chosen[s] && isBot(s)) ?? null;
    else if (r.phase === 'return') who = r.tribute!.pendingReturns.map((p) => p.from).find(isBot) ?? null;
    else if (r.phase === 'play' && isBot(r.turn)) who = r.turn;
    if (who === null) return;
    const seat = who;
    let cancelled = false;
    const speed = { slow: 1.6, normal: 1, fast: 0.45 }[settings.botSpeed];
    const diff = seat === 2 ? settings.partnerDifficulty : settings.difficulty;
    let inner: ReturnType<typeof setTimeout> | undefined;
    const t = setTimeout(async () => {
      const view = makeView(r, g.match, g.rules, seat);
      let act: NetAction;
      let think = 500 * speed;
      if (r.phase === 'tribute') act = { kind: 'tribute', cardId: chooseTribute(view) };
      else if (r.phase === 'return') act = { kind: 'return', cardId: chooseReturn(view) };
      else {
        const start = Date.now();
        const ans = await askBot(view, diff, Math.floor(rng.current() * 2 ** 31));
        act = { kind: 'play', action: ans.combo ? playAction(ans.combo) : { type: 'pass' } };
        think = Math.min(2500, 600 + rng.current() * 800 + (ans.combo && isBomb(ans.combo) ? 700 : 0)) * speed - (Date.now() - start);
      }
      if (cancelled) return;
      inner = setTimeout(() => {
        if (cancelled || gRef.current !== g) return;
        try {
          setG(applyNet(g, seat, act));
        } catch (e) {
          console.error('Bot move rejected', e);
        }
      }, Math.max(0, think));
    }, r.log.length === 0 && r.flip ? 2200 : 0);
    return () => {
      cancelled = true;
      clearTimeout(t);
      if (inner) clearTimeout(inner);
    };
  }, [active, g, lobby.started, isBot, settings.botSpeed, settings.difficulty, settings.partnerDifficulty]);

  const start = useCallback(() => {
    setG(freshGame(settings.rules, rng.current));
    setLobby((l) => ({ ...l, started: true }));
  }, [settings.rules]);

  const nextHand = useCallback(() => {
    const cur = gRef.current;
    if (!cur?.result) return;
    const match = cur.result.next;
    if (match.winner !== null) {
      setG(freshGame(cur.rules, rng.current));
      return;
    }
    setG({ match, round: startRound(match, settings.rules, rng.current), result: null, rules: settings.rules, id: cur.id });
  }, [settings.rules]);

  const local = (a: NetAction) => {
    const cur = gRef.current;
    if (!cur) return;
    try {
      const next = applyNet(cur, 0, a);
      recordDecision(`${cur.id}-host`, cur.match.handNumber, {
        logIndex: cur.round.log.length,
        phase: cur.round.phase as 'play' | 'tribute' | 'return',
        cards: a.kind === 'play' ? (a.action.type === 'play' ? a.action.cardIds : null) : [a.cardId],
        type: a.kind === 'play' && a.action.type === 'play' ? a.action.comboType : undefined,
        key: a.kind === 'play' && a.action.type === 'play' ? a.action.key : undefined,
        ms: Date.now() - hostTimer.current(cur),
        aids: { hints: 0, expert: false, compare: [] },
      });
      setG(next);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const setHostName = (name: string) => {
    saveName(name);
    updateSeats((seats) => {
      seats[0] = { ...seats[0], name: name || 'Host' };
      return seats;
    });
  };
  const freeSeat = (i: number) => updateSeats((seats) => ((seats[i] = botSeat(i)), seats));

  const view = useMemo(() => (g ? viewFor(g, 0) : null), [g]);
  // Journal: my seat only (others' cards appear once the hand ends).
  const hostTimer = useRef(decisionTimer());
  useEffect(() => {
    if (!active || !g || !lobby.started) return;
    hostTimer.current(g);
    recordState(
      {
        matchId: `${g.id}-host`,
        mode: 'online-host',
        seat: 0,
        names: seatNames(lobby.seats),
        settings: { difficulty: settings.difficulty, partnerDifficulty: settings.partnerDifficulty, coach: false, realMatch: true },
      },
      redact(g, 0),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [g, active, lobby.started]);
  const game: GameApi | null = view
    ? {
        g: view,
        error,
        setError,
        play: (c: Combo) => local({ kind: 'play', action: playAction(c) }),
        pass: () => local({ kind: 'play', action: { type: 'pass' } }),
        tribute: (id: number) => local({ kind: 'tribute', cardId: id }),
        giveBack: (id: number) => local({ kind: 'return', cardId: id }),
        nextHand,
        newGame: () => setG(freshGame(settings.rules, rng.current)),
        hold: noop,
        undo: noop,
        canUndo: false,
        askExpert: () => Promise.reject(new Error('Not available online')),
        askCompare: () => Promise.reject(new Error('Not available online')),
        noteAid: () => {},
        mistakes: [],
        coachCard: null,
        dismissCoach: noop,
        spectator: false,
      }
    : null;

  return { lobby, status, error, start, setHostName, freeSeat, game, names: seatNames(lobby.seats) };
}

// ---------------------------------------------------------------------------
// Client (a friend's phone)

export function useClient(code: string | null, active: boolean) {
  const [lobby, setLobby] = useState<Lobby | null>(null);
  const [you, setYou] = useState<number | null>(null);
  const [g, setG] = useState<GameState | null>(null);
  const [names, setNames] = useState<string[]>([]);
  const [status, setStatus] = useState<'connecting' | 'open' | 'reconnecting' | 'no-host'>('connecting');
  const [error, setError] = useState<string | null>(null);
  const [name, setNameState] = useState(savedName);
  const connRef = useRef<DataConnection | null>(null);
  const nameRef = useRef(name);
  nameRef.current = name;
  const id = useRef(clientId()).current;

  const send = (m: ToHost) => {
    const c = connRef.current;
    if (c?.open) c.send(m);
  };

  useEffect(() => {
    if (!active || !code) return;
    let dead = false;
    let peer: Peer | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const again = (st: 'reconnecting' | 'no-host') => {
      if (dead) return;
      setStatus(st);
      if (retry) clearTimeout(retry);
      retry = setTimeout(connect, 3000);
    };
    const connect = () => {
      if (dead || !peer || peer.destroyed) return;
      if (peer.disconnected) peer.reconnect();
      const c = peer.connect(ROOM_PREFIX + code, { reliable: true });
      connRef.current = c;
      c.on('open', () => {
        setStatus('open');
        c.send({ t: 'hello', clientId: id, name: nameRef.current } satisfies ToHost);
      });
      c.on('data', (d) => {
        const m = d as ToClient;
        if (m.t === 'lobby') {
          setLobby(m.lobby);
          setYou(m.you);
        } else if (m.t === 'state') {
          setG(m.g);
          setNames(m.names);
        } else if (m.t === 'error') setError(m.msg);
      });
      c.on('close', () => again('reconnecting'));
      c.on('error', () => again('reconnecting'));
    };
    peer = makePeer();
    peer.on('open', connect);
    peer.on('error', (e: { type?: string }) => {
      if (e.type === 'peer-unavailable') again('no-host');
      else again('reconnecting');
    });
    return () => {
      dead = true;
      if (retry) clearTimeout(retry);
      peer?.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, code]);

  const setName = (n: string) => {
    setNameState(n);
    saveName(n);
    send({ t: 'hello', clientId: id, name: n });
  };
  const sit = (seat: number) => send({ t: 'sit', seat });
  const clientTimer = useRef(decisionTimer());
  useEffect(() => {
    if (!active || !g || !lobby?.started) return;
    clientTimer.current(g);
    recordState(
      {
        matchId: `${g.id}-guest-${code}`,
        mode: 'online-guest',
        seat: 0,
        names,
        settings: { difficulty: 'online', partnerDifficulty: 'online', coach: false, realMatch: true },
      },
      g,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [g, active, lobby?.started]);
  const act = (a: NetAction) => {
    setError(null);
    if (g)
      recordDecision(`${g.id}-guest-${code}`, g.match.handNumber, {
        logIndex: g.round.log.length,
        phase: g.round.phase as 'play' | 'tribute' | 'return',
        cards: a.kind === 'play' ? (a.action.type === 'play' ? a.action.cardIds : null) : [a.cardId],
        type: a.kind === 'play' && a.action.type === 'play' ? a.action.comboType : undefined,
        key: a.kind === 'play' && a.action.type === 'play' ? a.action.key : undefined,
        ms: Date.now() - clientTimer.current(g),
        aids: { hints: 0, expert: false, compare: [] },
      });
    send({ t: 'act', act: a });
  };

  const game: GameApi | null =
    g && lobby?.started && you !== null
      ? {
          g,
          error,
          setError,
          play: (c: Combo) => act({ kind: 'play', action: playAction(c) }),
          pass: () => act({ kind: 'play', action: { type: 'pass' } }),
          tribute: (cardId: number) => act({ kind: 'tribute', cardId }),
          giveBack: (cardId: number) => act({ kind: 'return', cardId }),
          nextHand: () => send({ t: 'next' }),
          newGame: noop,
          hold: noop,
          undo: noop,
          canUndo: false,
          askExpert: () => Promise.reject(new Error('Not available online')),
        askCompare: () => Promise.reject(new Error('Not available online')),
        noteAid: () => {},
          mistakes: [],
          coachCard: null,
          dismissCoach: noop,
          spectator: false,
        }
      : null;

  return { lobby, you, status, error, name, setName, sit, game, names };
}
