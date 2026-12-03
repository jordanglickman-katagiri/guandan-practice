// Move journal: a record of every hand (deal, tribute, all plays) and every decision I made
// (move, think time, aids used, the expert's suggestion, coach flags), kept for the last 10 matches.
// Stored in IndexedDB on this device; exported as one JSON file to share.

import { DECK, cardLabel } from '../engine/cards';
import { GameEvent } from '../engine/round';
import type { GameState } from './useGame';

export const JOURNAL_MATCHES = 10;

export interface JDecision {
  /** Index into the hand's log where my action was added. */
  logIndex: number;
  phase: 'play' | 'tribute' | 'return';
  /** Card ids played/given; null = pass. */
  cards: number[] | null;
  type?: string;
  key?: number;
  /** Milliseconds from my turn starting to acting. */
  ms: number;
  aids: { hints: number; expert: boolean; compare: (number[] | null)[] };
  expert?: { cards: number[] | null; type?: string; reason: string; searched: boolean };
  coach?: { expert: string; reason: string; diff: number; unit: string };
}

export interface JHand {
  v: 1;
  key: string;
  matchId: string;
  mode: 'solo' | 'online-host' | 'online-guest';
  /** My seat in this record (online guests are recorded turned so they sit at 0). */
  seat: number;
  names: string[];
  handNumber: number;
  updatedAt: number;
  level: number;
  levelTeam: 0 | 1 | null;
  levels: [number, number];
  rules: unknown;
  settings: { difficulty: string; partnerDifficulty: string; coach: boolean; realMatch: boolean };
  /** Card ids dealt to each seat (others' hidden until the hand ends, for online play). */
  dealt: number[][];
  tribute: { kind: string; transfers: { from: number; to: number; card: number; kind: string }[] } | null;
  /** Compact log: ['p', seat, cardIds, type, key] | ['x', seat] | ['o', seat, place] | ['t', winner, leader, inherited] */
  log: unknown[][];
  decisions: JDecision[];
  finish?: number[];
  result?: { winnerTeam: number; gain: number; levelsAfter: [number, number]; matchWon: number | null };
}

const compact = (e: GameEvent): unknown[] =>
  e.kind === 'play'
    ? ['p', e.seat, e.combo.cards.map((c) => c.id), e.combo.type, e.combo.key]
    : e.kind === 'pass'
      ? ['x', e.seat]
      : e.kind === 'out'
        ? ['o', e.seat, e.place]
        : ['t', e.winner, e.leader, e.inherited ? 1 : 0];

// ---- IndexedDB (with a localStorage fallback) ----
const DB = 'guandan-journal';
const STORE = 'hands';
let dbp: Promise<IDBDatabase | null> | null = null;
function db(): Promise<IDBDatabase | null> {
  if (dbp) return dbp;
  dbp = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'key' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbp;
}
const LS = 'guandan.journal.v1';
function lsAll(): JHand[] {
  try {
    return JSON.parse(localStorage.getItem(LS) ?? '[]');
  } catch {
    return [];
  }
}
async function all(): Promise<JHand[]> {
  const d = await db();
  if (!d) return lsAll();
  return new Promise((resolve) => {
    const req = d.transaction(STORE, 'readonly').objectStore(STORE).getAll();
    req.onsuccess = () => resolve(req.result as JHand[]);
    req.onerror = () => resolve([]);
  });
}
async function put(h: JHand) {
  const d = await db();
  if (!d) {
    const list = lsAll().filter((x) => x.key !== h.key);
    list.push(h);
    try {
      localStorage.setItem(LS, JSON.stringify(list));
    } catch {
      /* full: oldest will be pruned next time */
    }
    return;
  }
  await new Promise<void>((resolve) => {
    const tx = d.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(h);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}
async function remove(keys: string[]) {
  if (!keys.length) return;
  const d = await db();
  if (!d) {
    try {
      localStorage.setItem(LS, JSON.stringify(lsAll().filter((x) => !keys.includes(x.key))));
    } catch {
      /* ignore */
    }
    return;
  }
  await new Promise<void>((resolve) => {
    const tx = d.transaction(STORE, 'readwrite');
    for (const k of keys) tx.objectStore(STORE).delete(k);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

/** Keep only the hands of the most recent JOURNAL_MATCHES matches. */
async function prune() {
  const hands = await all();
  const last = new Map<string, number>();
  for (const h of hands) last.set(h.matchId, Math.max(last.get(h.matchId) ?? 0, h.updatedAt));
  const keep = new Set([...last.entries()].sort((a, b) => b[1] - a[1]).slice(0, JOURNAL_MATCHES).map(([m]) => m));
  await remove(hands.filter((h) => !keep.has(h.matchId)).map((h) => h.key));
}

// ---- Recording ----
const live = new Map<string, JHand>();
let writeTimer: ReturnType<typeof setTimeout> | undefined;
const dirty = new Set<string>();
function schedule(key: string) {
  dirty.add(key);
  if (writeTimer) return;
  writeTimer = setTimeout(async () => {
    writeTimer = undefined;
    const keys = [...dirty];
    dirty.clear();
    for (const k of keys) {
      const h = live.get(k);
      if (h && !hydrated.has(k)) {
        dirty.add(k); // not merged with the saved copy yet: write later
        continue;
      }
      if (h) await put(h);
    }
    await prune();
  }, 600);
}

export interface JournalContext {
  matchId: string;
  mode: JHand['mode'];
  seat: number;
  names: string[];
  settings: JHand['settings'];
}

const keyOf = (matchId: string, handNumber: number) => `${matchId}:${handNumber}`;

// After a reload, the hand in progress may already have saved decisions: load them before writing over it.
const loading = new Set<string>();
const hydrated = new Set<string>();
async function hydrate(key: string) {
  if (loading.has(key)) return;
  loading.add(key);
  const stored = (await all()).find((h) => h.key === key);
  const cur = live.get(key);
  if (stored && cur) {
    const have = new Set(cur.decisions.map((d) => `${d.phase}:${d.logIndex}`));
    cur.decisions = [...stored.decisions.filter((d) => !have.has(`${d.phase}:${d.logIndex}`)), ...cur.decisions].sort(
      (a, b) => a.logIndex - b.logIndex,
    );
  }
  hydrated.add(key);
  schedule(key);
}

/** Update the record of the current hand from the game state (call on every change). */
export function recordState(ctx: JournalContext, g: GameState) {
  const r = g.round;
  const key = keyOf(ctx.matchId, g.match.handNumber);
  const prev = live.get(key);
  if (!prev) void hydrate(key); // first time this session: bring back anything saved before a reload
  const h: JHand = {
    v: 1,
    key,
    matchId: ctx.matchId,
    mode: ctx.mode,
    seat: ctx.seat,
    names: ctx.names,
    handNumber: g.match.handNumber,
    updatedAt: Date.now(),
    level: r.level,
    levelTeam: r.levelTeam,
    levels: [...g.match.levels],
    rules: g.rules,
    settings: ctx.settings,
    dealt: r.dealt.map((hand) => hand.map((c) => c.id)),
    tribute: r.tribute ? { kind: r.tribute.kind, transfers: r.tribute.transfers.map((t) => ({ from: t.from, to: t.to, card: t.card.id, kind: t.kind })) } : null,
    log: r.log.map(compact),
    decisions: prev?.decisions ?? [],
    finish: r.phase === 'over' ? r.finished : undefined,
    result: g.result
      ? { winnerTeam: g.result.result.winnerTeam, gain: g.result.result.gain, levelsAfter: g.result.result.levelsAfter, matchWon: g.result.result.matchWon }
      : undefined,
  };
  live.set(key, h);
  schedule(key);
}

export function recordDecision(matchId: string, handNumber: number, d: JDecision) {
  const h = live.get(keyOf(matchId, handNumber));
  if (!h) return;
  h.decisions = [...h.decisions.filter((x) => x.logIndex !== d.logIndex || x.phase !== d.phase), d];
  schedule(h.key);
}

export function attachCoach(matchId: string, handNumber: number, logIndex: number, coach: JDecision['coach']) {
  const h = live.get(keyOf(matchId, handNumber));
  const d = h?.decisions.find((x) => x.logIndex === logIndex && x.phase === 'play');
  if (!h || !d) return;
  d.coach = coach;
  schedule(h.key);
}

// ---- Reading / export ----
export async function journalStats(): Promise<{ hands: number; matches: number; decisions: number; last: number | null }> {
  const hands = await all();
  return {
    hands: hands.length,
    matches: new Set(hands.map((h) => h.matchId)).size,
    decisions: hands.reduce((a, h) => a + h.decisions.length, 0),
    last: hands.length ? Math.max(...hands.map((h) => h.updatedAt)) : null,
  };
}

/** Is this the home-screen app (standalone) or a browser tab? They keep separate storage on iPhone. */
export const runningAsApp = () =>
  (typeof window !== 'undefined' && window.matchMedia?.('(display-mode: standalone)').matches) ||
  (typeof navigator !== 'undefined' && (navigator as Navigator & { standalone?: boolean }).standalone === true);

export async function clearJournal() {
  const hands = await all();
  await remove(hands.map((h) => h.key));
  live.clear();
}

/** Build the export file: the journal plus a key to read card ids. */
export async function exportJournal(): Promise<File> {
  const hands = (await all()).sort((a, b) => a.matchId.localeCompare(b.matchId) || a.handNumber - b.handNumber);
  const payload = {
    format: 'guandan-practice-journal',
    version: 1,
    exportedAt: new Date().toISOString(),
    notes: [
      'Seats: 0 = me (bottom), 1 = right opponent, 2 = partner, 3 = left opponent; play goes 0→1→2→3.',
      "Log entries: ['p', seat, cardIds, comboType, key] play | ['x', seat] pass | ['o', seat, place] out | ['t', winner, leader, inherited] trick end.",
      'cardKey[id] gives each card; ranks 11–14 = J Q K A, 15/16 = Small/Big Joker. The ♥ card of the hand’s level is wild.',
      'Online guest hands are recorded turned so I sit at 0; others’ cards are filled in once the hand ends.',
    ],
    cardKey: DECK.map((c) => cardLabel(c)),
    hands,
  };
  const date = new Date().toISOString().slice(0, 10);
  return new File([JSON.stringify(payload)], `guandan-journal-${date}.json`, { type: 'application/json' });
}

/** Share the export through the iPhone share sheet (falls back to a download). */
export async function shareJournal(): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const file = await exportJournal();
  try {
    const nav = navigator as Navigator & { canShare?: (d: unknown) => boolean };
    if (nav.share && nav.canShare?.({ files: [file] })) {
      await nav.share({ files: [file], title: 'Guan Dan journal' });
      return 'shared';
    }
  } catch (e) {
    if ((e as Error).name === 'AbortError') return 'cancelled';
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return 'downloaded';
}

/** Undo: forget decisions from this point of the hand on. */
export function truncateDecisions(matchId: string, handNumber: number, logLength: number, phase: string) {
  const h = live.get(keyOf(matchId, handNumber));
  if (!h) return;
  h.decisions = h.decisions.filter((d) => (phase === 'play' ? d.phase !== 'play' || d.logIndex < logLength : d.phase === 'tribute' && phase === 'return'));
  schedule(h.key);
}

/** Track when my decision started (for think time) — shared by online play. */
export function decisionTimer() {
  let key = '';
  let start = Date.now();
  return (g: GameState) => {
    const k = `${g.match.handNumber}:${g.round.phase}:${g.round.log.length}:${g.round.turn}:${g.round.tribute?.transfers.length ?? 0}`;
    if (k !== key) {
      key = k;
      start = Date.now();
    }
    return start;
  };
}
