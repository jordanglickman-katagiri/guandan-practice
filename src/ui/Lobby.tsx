import { useState } from 'react';
import { roomLink } from '../net/peer';
import { useClient, useHost } from '../net/useNet';

const SEAT_ROLE = ['Host', "Host's right opponent", "Host's partner", "Host's left opponent"];
const TEAM = ['Team A', 'Team B', 'Team A', 'Team B'];

function SeatRow({ i, name, kind, connected, action }: { i: number; name: string; kind: string; connected?: boolean; action?: React.ReactNode }) {
  return (
    <div className={`lobby-seat ${kind}`}>
      <div className="ls-role">
        {SEAT_ROLE[i]} <small>· {TEAM[i]}</small>
      </div>
      <div className="ls-who">
        {kind === 'bot' ? `🤖 Bot (${name})` : name}
        {kind === 'human' && <span className={`dot ${connected ? 'on' : 'off'}`} title={connected ? 'Connected' : 'Reconnecting'} />}
      </div>
      {action}
    </div>
  );
}

export function HostLobby({ host, onLeave }: { host: ReturnType<typeof useHost>; onLeave: () => void }) {
  const link = roomLink(host.lobby.code);
  const [copied, setCopied] = useState(false);
  const share = async () => {
    try {
      if (navigator.share) await navigator.share({ title: 'Guan Dan', text: 'Join my Guan Dan game', url: link });
      else throw new Error('no share');
    } catch {
      try {
        await navigator.clipboard.writeText(link);
        setCopied(true);
      } catch {
        setCopied(false);
      }
    }
  };
  const friends = host.lobby.seats.filter((s) => s.kind === 'human').length;
  return (
    <div className="lobby">
      <div className="lobby-head">
        <h1>Play with friends 好友对战</h1>
        <button className="pill small" onClick={onLeave}>
          Cancel
        </button>
      </div>
      <div className="lobby-grid">
        <section>
          <label className="lobby-field">
            Your name
            <input id="host-name" value={host.lobby.seats[0].name} maxLength={16} onChange={(e) => host.setHostName(e.target.value)} />
          </label>
          <div className="lobby-sub">1. Send this link to your friends</div>
          <div className="lobby-link">
            <code>{link}</code>
          </div>
          <div className="lobby-btns">
            <button className="pill blue small" onClick={share}>
              Share link
            </button>
            {copied && <span className="lobby-note">Copied!</span>}
          </div>
          <div className={`lobby-status ${host.status}`}>
            {host.status === 'open' ? '● Room open: friends can join' : host.status === 'connecting' ? '○ Opening room…' : `⚠ ${host.error ?? 'Connection problem'}`}
          </div>
          <div className="lobby-note">Keep this app open while you play: your phone runs the game. If it sleeps, play pauses until you come back.</div>
        </section>
        <section>
          <div className="lobby-sub">2. Friends pick a seat · empty seats are bots</div>
          {host.lobby.seats.map((s, i) => (
            <SeatRow
              key={i}
              i={i}
              name={i === 0 ? `${s.name} (you)` : s.name}
              kind={s.kind}
              connected={s.connected}
              action={
                s.kind === 'human' ? (
                  <button className="ls-btn" onClick={() => host.freeSeat(i)}>
                    Make bot
                  </button>
                ) : undefined
              }
            />
          ))}
          <button className="pill green big lobby-start" onClick={host.start}>
            3. Start game {friends ? `(${friends + 1} players)` : '(you + 3 bots)'}
          </button>
        </section>
      </div>
    </div>
  );
}

export function ClientLobby({ client, onLeave }: { client: ReturnType<typeof useClient>; onLeave: () => void }) {
  const lobby = client.lobby;
  const status =
    client.status === 'open'
      ? null
      : client.status === 'no-host'
        ? "Can't find the host's game. Check that the host has the app open on the Play with friends screen. Retrying…"
        : client.status === 'reconnecting'
          ? 'Reconnecting to the host…'
          : 'Connecting to the host…';
  return (
    <div className="lobby">
      <div className="lobby-head">
        <h1>Join a Guan Dan game 加入游戏</h1>
        <button className="pill small" onClick={onLeave}>
          Leave
        </button>
      </div>
      <div className="lobby-grid">
        <section>
          <label className="lobby-field">
            Your name
            <input id="client-name" value={client.name} maxLength={16} placeholder="Type your name" onChange={(e) => client.setName(e.target.value)} />
          </label>
          {status && <div className="lobby-status connecting">{status}</div>}
          {lobby && client.you === null && <div className="lobby-sub">Tap a seat to sit down</div>}
          {lobby && client.you !== null && (
            <div className="lobby-status open">
              ● You're sitting as <b>{SEAT_ROLE[client.you].replace("Host's", "the host's")}</b>.{' '}
              {lobby.started ? 'Loading the game…' : 'Waiting for the host to start.'}
            </div>
          )}
          <div className="lobby-note">Tip: your partner sits opposite you. Pick “Host's partner” to play on the host's team.</div>
        </section>
        <section>
          {lobby?.seats.map((s, i) => (
            <SeatRow
              key={i}
              i={i}
              name={i === client.you ? `${s.name} (you)` : s.name}
              kind={s.kind}
              connected={s.connected}
              action={
                s.kind === 'bot' ? (
                  <button className="ls-btn sit" onClick={() => client.sit(i)}>
                    Sit here
                  </button>
                ) : undefined
              }
            />
          ))}
        </section>
      </div>
    </div>
  );
}
