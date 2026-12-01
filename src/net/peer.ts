// Phone-to-phone connections (WebRTC via PeerJS). The host's phone runs the game;
// friends connect to it with a room code from the shared link.

import Peer, { PeerOptions } from 'peerjs';
import { Action } from '../engine/round';
import type { GameState } from '../ui/useGame';

export const ROOM_PREFIX = 'gdprac-';
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function newRoomCode(): string {
  let s = '';
  for (let i = 0; i < 5; i++) s += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  return s;
}

/** Room code from a link like …/#room-K7QX2 */
export function roomFromHash(hash = location.hash): string | null {
  const m = /^#room-([A-Z0-9]{4,8})$/i.exec(hash);
  return m ? m[1].toUpperCase() : null;
}

export const roomLink = (code: string) => `${location.origin}${location.pathname}#room-${code}`;

export function peerOptions(): PeerOptions {
  const opts: PeerOptions = {
    config: {
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        { urls: 'stun:global.stun.twilio.com:3478' },
      ],
    },
    debug: 0,
  };
  // Tests can point at a local signalling server.
  try {
    const o = localStorage.getItem('guandan.peerserver');
    if (o) Object.assign(opts, JSON.parse(o));
  } catch {
    /* ignore */
  }
  return opts;
}

export const makePeer = (id?: string) => (id ? new Peer(id, peerOptions()) : new Peer(peerOptions()));

// ---- Messages ----

export type NetAction = { kind: 'play'; action: Action } | { kind: 'tribute'; cardId: number } | { kind: 'return'; cardId: number };

export interface SeatInfo {
  kind: 'host' | 'human' | 'bot';
  name: string;
  clientId?: string;
  connected?: boolean;
}

export interface Lobby {
  code: string;
  seats: SeatInfo[];
  started: boolean;
}

export type ToHost =
  | { t: 'hello'; clientId: string; name: string }
  | { t: 'sit'; seat: number }
  | { t: 'act'; act: NetAction }
  | { t: 'next' };

export type ToClient =
  | { t: 'lobby'; lobby: Lobby; you: number | null }
  | { t: 'state'; g: GameState; names: string[] }
  | { t: 'error'; msg: string };

export function clientId(): string {
  try {
    let id = localStorage.getItem('guandan.clientId');
    if (!id) {
      id = Math.random().toString(36).slice(2, 12);
      localStorage.setItem('guandan.clientId', id);
    }
    return id;
  } catch {
    return Math.random().toString(36).slice(2, 12);
  }
}
