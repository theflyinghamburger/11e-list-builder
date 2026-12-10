import { useEffect, useRef, useState } from 'react';
import { useArmy } from './hooks/useArmy';
import { getData, getRules, load } from './data';
import ArmySetup from './components/ArmySetup';
import DetachmentSelector from './components/DetachmentSelector';
import UnitList from './components/UnitList';
import ArmyList from './components/ArmyList';
import DatasheetModal from './components/DatasheetModal';
import PrintSheet from './components/PrintSheet';
import './App.css';

function App() {
  const { state, setPointLimit, setFaction, addDetachment, removeDetachment, dismissNotices, addUnit, updateUnit, setWarlord, removeUnit, setName, loadArmy, migrateIfLegacy } = useArmy();
  const [activeTab, setActiveTab] = useState('army');
  const [dsView, setDsView] = useState(null);
  const [rules, setRules] = useState(null);
  // The 40kdc dataset module is ~15 MB unminified; load it lazily, off the
  // critical path, before rendering anything that needs faction data.
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const migrateRef = useRef(migrateIfLegacy);
  migrateRef.current = migrateIfLegacy;

  useEffect(() => {
    let alive = true;
    load()
      .then(() => {
        if (!alive) return;
        migrateRef.current();
        setReady(true);
      })
      .catch((err) => { if (alive) setLoadError(String(err?.message || err)); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    let alive = true;
    setRules(null);
    getRules(state.faction)
      .then((r) => { if (alive) setRules(r); })
      .catch(() => {});
    return () => { alive = false; };
  }, [state.faction]);

  if (loadError) {
    return <div className="app"><h1>Failed to load army data</h1><p>{loadError}</p></div>;
  }
  if (!ready) {
    return <div className="app"><h1>11e List Builder</h1><p>Loading army data…</p></div>;
  }

  const data = getData(state.faction);
  if (!data) return <div className="app"><h1>Unknown faction: {state.faction}</h1></div>;

  return (
    <div className="app-layout">
      <div className="side-banner" />
      <div className="app">
      <header className="app-header">
        <h1>11e List Builder</h1>
        <ArmySetup
          faction={state.faction}
          onSetFaction={setFaction}
          pointLimit={state.pointLimit}
          onSetPointLimit={setPointLimit}
        />
      </header>

      <div className="detachment-bar">
        <DetachmentSelector
          data={data}
          detachments={state.detachments}
          pointLimit={state.pointLimit}
          rules={rules}
          onAddDetachment={addDetachment}
          onRemoveDetachment={removeDetachment}
          units={state.units}
        />
      </div>

      <div className="mobile-tabs">
        <button
          className={`tab-btn ${activeTab === 'units' ? 'active' : ''}`}
          onClick={() => setActiveTab('units')}
        >
          Units
        </button>
        <button
          className={`tab-btn ${activeTab === 'army' ? 'active' : ''}`}
          onClick={() => setActiveTab('army')}
        >
          Army List
        </button>
      </div>

      <div className="app-body">
        <div className={`left-panel ${activeTab === 'units' ? 'tab-active' : ''}`}>
          <UnitList data={data} factionKey={state.faction} army={state} onAddUnit={addUnit} onShowDatasheet={setDsView} />
        </div>
        <div className={`right-panel ${activeTab === 'army' ? 'tab-active' : ''}`}>
          <ArmyList data={data} army={state} onRemoveUnit={removeUnit} onUpdateUnit={updateUnit} onSetWarlord={setWarlord} onDismissNotices={dismissNotices} onLoadArmy={loadArmy} onSetName={setName} onShowDatasheet={setDsView} />
        </div>
      </div>
      {dsView && (
        <DatasheetModal
          key={dsView}
          factionKey={state.faction}
          unitName={dsView}
          onClose={() => setDsView(null)}
        />
      )}
      <footer className="app-footer">
        Powered by{' '}
        <a href="https://40kdc.alpacasoft.dev" target="_blank" rel="noopener noreferrer">40kdc-data</a>
      </footer>
      </div>
      <div className="side-banner" />
      <footer className="bottom-banner" />
      <PrintSheet data={data} army={state} rules={rules} factionKey={state.faction} />
    </div>
  );
}

export default App;
