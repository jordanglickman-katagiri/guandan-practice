import { useEffect, useMemo, useState } from 'react';
import { LangContext } from './ui/i18n';
import { Settings, loadSettings, saveSettings } from './ui/settings';
import { Table } from './ui/Table';
import { useGame } from './ui/useGame';
import { useLearner } from './ui/useLearner';
import { LearnerPanel } from './ui/LearnerPanel';
import { NamesContext } from './ui/names';
import { HomeScreen } from './ui/HomeScreen';
import { ClientLobby, HostLobby } from './ui/Lobby';
import { clearHost, hostSessionExists, useClient, useHost } from './net/useNet';
import { roomFromHash } from './net/peer';
import { rotateNames } from './net/view';

type Mode = 'home' | 'solo' | 'learn' | 'host' | 'join';

export default function App() {
  const [settings, setSettingsState] = useState<Settings>(loadSettings);
  const setSettings = (s: Settings) => {
    setSettingsState(s);
    saveSettings(s);
  };
  // Real match mode forces realistic counts.
  const effective = useMemo<Settings>(
    () => (settings.realMatch ? { ...settings, rules: { ...settings.rules, realisticCounts: true } } : settings),
    [settings],
  );
  // A room link (#room-XXXXX) opens the join screen; a host who reloads resumes hosting.
  const [room, setRoom] = useState(roomFromHash);
  // Opening a room link while the app is already open switches to the join screen.
  useEffect(() => {
    const on = () => {
      const r = roomFromHash();
      if (r) {
        setRoom(r);
        setMode('join');
      }
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  // The app opens on the home screen (room links and an active hosted game go straight to them).
  const [mode, setMode] = useState<Mode>(() => (room ? 'join' : hostSessionExists() ? 'host' : 'home'));
  const game = useGame(effective, mode !== 'solo');
  const learner = useLearner(effective.rules);
  const host = useHost(effective, mode === 'host');
  const client = useClient(room, mode === 'join');

  const toggleLearner = () => setMode((m) => (m === 'learn' ? 'home' : 'learn'));
  const goHome = () => setMode('home');
  const leaveOnline = () => {
    if (mode === 'host') clearHost();
    if (location.hash) history.replaceState(null, '', location.pathname);
    setMode('home');
    if (mode === 'join') location.reload(); // drop the connection cleanly
  };

  let screen: React.ReactNode;
  if (mode === 'home') {
    screen = (
      <HomeScreen
        game={game}
        settings={effective}
        setSettings={setSettings}
        onPlay={() => setMode('solo')}
        onLearner={() => setMode('learn')}
        onFriends={() => setMode('host')}
      />
    );
  } else if (mode === 'learn') {
    screen = (
      <Table
        key="learner"
        game={learner.game}
        settings={effective}
        setSettings={setSettings}
        onLearner={toggleLearner}
        onHome={goHome}
        learnerPanel={<LearnerPanel L={learner} onExit={toggleLearner} />}
      />
    );
  } else if (mode === 'host') {
    screen =
      host.lobby.started && host.game ? (
        <NamesContext.Provider value={rotateNames(host.names, 0)}>
          <Table
            key="host"
            game={host.game}
            settings={effective}
            setSettings={setSettings}
            online={{ label: `Room ${host.lobby.code}`, status: host.status === 'open' ? 'ok' : 'warn', onLeave: leaveOnline }}
          />
        </NamesContext.Provider>
      ) : (
        <HostLobby host={host} onLeave={leaveOnline} />
      );
  } else if (mode === 'join') {
    screen = client.game ? (
      <NamesContext.Provider value={client.names}>
        <Table
          key="client"
          game={client.game}
          settings={effective}
          setSettings={setSettings}
          online={{ label: `Room ${room}`, status: client.status === 'open' ? 'ok' : 'warn', onLeave: leaveOnline }}
        />
      </NamesContext.Provider>
    ) : (
      <ClientLobby client={client} onLeave={leaveOnline} />
    );
  } else {
    screen = (
      <Table
        key="game"
        game={game}
        settings={effective}
        setSettings={setSettings}
        onLearner={toggleLearner}
        onOnline={() => setMode('host')}
        onHome={goHome}
      />
    );
  }

  return (
    <LangContext.Provider value={settings.lang}>
      {screen}
      <div className="rotate">
        <div className="rotate-icon">📱↻</div>
        Rotate your phone to landscape
        <small>请横屏</small>
      </div>
    </LangContext.Provider>
  );
}
