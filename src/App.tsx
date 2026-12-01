import { useState } from 'react';
import { LangContext } from './ui/i18n';
import { Settings, loadSettings, saveSettings } from './ui/settings';
import { Table } from './ui/Table';
import { useGame } from './ui/useGame';

export default function App() {
  const [settings, setSettingsState] = useState<Settings>(loadSettings);
  const setSettings = (s: Settings) => {
    setSettingsState(s);
    saveSettings(s);
  };
  const game = useGame(settings);
  return (
    <LangContext.Provider value={settings.lang}>
      <Table game={game} settings={settings} setSettings={setSettings} />
      <div className="rotate">
        <div className="rotate-icon">📱↻</div>
        Rotate your phone to landscape
        <small>请横屏</small>
      </div>
    </LangContext.Provider>
  );
}
