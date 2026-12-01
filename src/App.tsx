import { useMemo, useState } from 'react';
import { LangContext } from './ui/i18n';
import { Settings, loadSettings, saveSettings } from './ui/settings';
import { Table } from './ui/Table';
import { useGame } from './ui/useGame';
import { useLearner } from './ui/useLearner';
import { LearnerPanel } from './ui/LearnerPanel';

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
  const [learning, setLearning] = useState(false);
  const game = useGame(effective, learning);
  const learner = useLearner(effective.rules);
  const toggleLearner = () => setLearning((l) => !l);
  return (
    <LangContext.Provider value={settings.lang}>
      {learning ? (
        <Table
          key="learner"
          game={learner.game}
          settings={effective}
          setSettings={setSettings}
          onLearner={toggleLearner}
          learnerPanel={<LearnerPanel L={learner} onExit={toggleLearner} />}
        />
      ) : (
        <Table key="game" game={game} settings={effective} setSettings={setSettings} onLearner={toggleLearner} />
      )}
      <div className="rotate">
        <div className="rotate-icon">📱↻</div>
        Rotate your phone to landscape
        <small>请横屏</small>
      </div>
    </LangContext.Provider>
  );
}
