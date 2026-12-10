import { Fragment, useEffect, useRef, useState } from 'react';
import { getData, loadoutChanges, canBeWarlord } from '../data';
import { getUnitPoints, getEnhancementPoints, assignedEnhancements } from '../utils/costs';
import { validateArmy } from '../utils/validate';
import { armyToRosz, importRosterFile, importRosterJson, rosterToArmy, getYellowScribeCode } from '../utils/roster';
import { PROXY, armyFromCode } from '../utils/yellowscribe';
import UnitConfigurator from './UnitConfigurator';

export default function ArmyList({ data, army, onRemoveUnit, onUpdateUnit, onSetWarlord, onDismissNotices, onLoadArmy, onSetName, onShowDatasheet }) {
  const [editingId, setEditingId] = useState(null);
  const fileInputRef = useRef(null);
  const [name, setName] = useState(army.name || '');
  const prevNameRef = useRef(army.name);
  if (army.name !== prevNameRef.current) { prevNameRef.current = army.name; setName(army.name || ''); }
  const [menuOpen, setMenuOpen] = useState(false);
  // ponytail: naive click-outside, no ref needed for the menu element itself
  useEffect(() => {
    if (!menuOpen) return;
    const handler = () => setMenuOpen(false);
    document.addEventListener('click', handler);
    return () => document.removeEventListener('click', handler);
  }, [menuOpen]);
  const slug = (name || army.name || army.faction).replace(/[^a-zA-Z0-9_-]/g, '_');

  const downloadBytes = (bytes, filename, type) => {
    const blob = new Blob([bytes], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportRozs = () => {
    onSetName(name);
    downloadBytes(armyToRosz({ ...army, name: name || army.name || '' }, data), `${slug}.rosz`, 'application/rosz');
  };

  // Shared by file import and import-by-code; surfaces roster diagnostics
  // (unresolved units/wargear are kept by name and priced 0).
  const applyImported = (imported, diagnostics) => {
    setName(imported.name || '');
    onLoadArmy(imported);
    if (diagnostics) {
      const notes = [];
      if (diagnostics.unresolved_units) notes.push(`${diagnostics.unresolved_units} unresolved unit(s) — kept by name, priced 0`);
      if (diagnostics.unresolved_weapons) notes.push(`${diagnostics.unresolved_weapons} unresolved wargear/weapon entries — priced 0`);
      for (const w of diagnostics.warnings || []) notes.push(typeof w === 'string' ? w : JSON.stringify(w));
      if (notes.length) alert(`Imported with warnings:\n${notes.join('\n')}`);
    }
  };

  const tierCount = {};
  const totalPoints = army.units.reduce((sum, u) => {
    tierCount[u.unitId] = (tierCount[u.unitId] || 0) + 1;
    return sum + getUnitPoints(army.faction, u.unitId, u.modelCount, tierCount[u.unitId], u.wargear);
  }, 0);
  const isOver = totalPoints > army.pointLimit;
  const issues = validateArmy(army, data);
  const issueIds = new Set(issues.map((i) => i.unitId));

  const detPts = getEnhancementPoints(data, army);
  const detachmentIds = (army.detachments || []).map((d) => d.detachmentId);
  const enhByUnit = new Map(assignedEnhancements(data, army).map((e) => [e.unit.id, e]));
  const grandTotal = totalPoints + detPts;

  return (
    <div className="army-list">
      <div className="army-header">
       <div className="army-title">
          <h3>{name || 'Army List'}</h3>
          <div className="army-title-row">
            <input
              className="army-name-input"
              type="text"
              placeholder="Army name..."
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => { if (name !== army.name) onSetName(name); }}
              onKeyDown={(e) => { if (e.key === 'Enter') { onSetName(name); e.target.blur(); } }}
            />
            <button
              className="mobile-kebab-btn"
              onClick={(e) => { e.stopPropagation(); setMenuOpen(!menuOpen); }}
            >
              &#x22EE;
            </button>
          </div>
          {menuOpen && (
            <div className="mobile-kebab-menu" onClick={(e) => e.stopPropagation()}>
              <button onClick={() => {
                onSetName(name);
                const exportData = { name: name || army.name, faction: army.faction, pointLimit: army.pointLimit, detachments: army.detachments, units: army.units };
                const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `${(name || army.name || army.faction).replace(/[^a-zA-Z0-9_-]/g, '_')}-army.json`;
                a.click();
                URL.revokeObjectURL(url);
                setMenuOpen(false);
              }}>Save</button>
              <button onClick={() => { exportRozs(); setMenuOpen(false); }}>Export .rosz</button>
              <button onClick={() => { fileInputRef.current?.click(); setMenuOpen(false); }}>Load</button>
              <button onClick={() => { window.print(); setMenuOpen(false); }}>Print</button>
            </div>
          )}
        </div>
        <div className="army-actions">
          <button className="save-btn" onClick={() => {
            onSetName(name);
            const exportData = { name: name || army.name, faction: army.faction, pointLimit: army.pointLimit, detachments: army.detachments, units: army.units };
            const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `${(name || army.name || army.faction).replace(/[^a-zA-Z0-9_-]/g, '_')}-army.json`;
            a.click();
            URL.revokeObjectURL(url);
          }}>
            Save
          </button>
          <button className="load-btn" onClick={() => fileInputRef.current?.click()}>
            Load
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,.ros,.rosz"
            style={{ display: 'none' }}
            onChange={(e) => {
              const file = e.target.files[0];
              e.target.value = '';
              if (!file) return;
              const lower = file.name.toLowerCase();
              if (lower.endsWith('.ros') || lower.endsWith('.rosz')) {
                const reader = new FileReader();
                reader.onload = (ev) => {
                  try {
                    const { roster, diagnostics } = importRosterFile(new Uint8Array(ev.target.result));
                    applyImported(rosterToArmy(roster), diagnostics);
                  } catch (err) {
                    alert('Could not import roster: ' + err.message);
                  }
                };
                reader.readAsArrayBuffer(file);
                return;
              }
              const reader = new FileReader();
              reader.onload = (ev) => {
                const text = ev.target.result;
                try {
                  const parsed = JSON.parse(text);
                  if (parsed && parsed.faction && Array.isArray(parsed.units)) {
                    // Our own army JSON save (v2, or legacy pre-migration shape —
                    // loadArmy migrates the latter).
                    setName(parsed.name || '');
                    onLoadArmy(parsed);
                    return;
                  }
                } catch { /* fall through to the roster adapters */ }
                try {
                  const { roster, diagnostics } = importRosterJson(text);
                  applyImported(rosterToArmy(roster), diagnostics);
                } catch (err) {
                  alert('Could not import roster: ' + err.message);
                }
              };
              reader.readAsText(file);
            }}
          />
          <button className="save-btn" onClick={exportRozs} title="Export as .rosz — import it in New Recruit, or drag it to yellowscribe.link to get a TTS code">
            Export .rosz
          </button>
          {PROXY && (
            <>
              <button
                className="save-btn"
                title="Uploads the army via your relay and copies an 8-char TTS code (expires in ~10 minutes)"
                onClick={async () => {
                  try {
                    const code = await getYellowScribeCode({ ...army, name: name || army.name || '' }, data);
                    try { await navigator.clipboard.writeText(code); } catch { /* clipboard unavailable */ }
                    alert(`YellowScribe code: ${code}\n\nExpires in ~10 minutes — paste it into the Yellow Machine mod now.`);
                  } catch (err) {
                    alert('Could not get a code: ' + err.message);
                  }
                }}
              >
                Get Code
              </button>
              <button
                className="load-btn"
                title="Load an army from a YellowScribe code"
                onClick={async () => {
                  const code = prompt('Paste the 8-character YellowScribe code:');
                  if (!code) return;
                  try {
                    applyImported(await armyFromCode(code));
                  } catch (err) {
                    alert(err.message);
                  }
                }}
              >
                Import Code
              </button>
            </>
          )}
          <button className="print-btn" onClick={() => window.print()}>
            Print
          </button>
        </div>
        <div className="ys-hint">
          Drag an exported .rosz to yellowscribe.link to get a TTS code
        </div>
      </div>

      {(army.detachments || []).length > 0 && (
        <div className="detachment-info">
          {(army.detachments || []).map((det) => {
            const detData = data.detachments.find((d) => d.id === det.detachmentId);
            if (!detData) return null;
            return (
              <div key={det.detachmentId} className="det-entry">
                <strong>{detData.name}</strong>
                <span>DP: {detData.dpCost}</span>
                {[...enhByUnit.values()].some((e) => e.detachmentId === det.detachmentId) && (
                  <div className="det-enhancements">
                    {[...enhByUnit.values()].filter((e) => e.detachmentId === det.detachmentId).map((e) => (
                      <span key={e.unit.id} className="enh-tag">
                        {e.name} → {e.unit.unitName}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <table className="army-table">
        <thead>
          <tr>
            <th>Unit</th>
            <th>Models</th>
            <th>Points</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {army.units.map((unit) => {
            const ordinal = army.units.filter((x) => x.unitId === unit.unitId).indexOf(unit) + 1;
            const unitData = data.units.find((u) => u.unitId === unit.unitId);
            const pts = getUnitPoints(army.faction, unit.unitId, unit.modelCount, ordinal, unit.wargear);
            const split = unitData?.tiered?.split ?? 2;
            const ord = (n) => (n === 2 ? 'nd' : n === 3 ? 'rd' : 'th');
            const tierLabel = unitData?.tiered && ordinal > split ? ` (${split + 1}${ord(split + 1)}+)` : '';

            const editing = editingId === unit.id && unitData;
            const isWarlord = army.warlordId === unit.id;

            return (
              <Fragment key={unit.id}>
              <tr className={`${isOver ? 'over-budget' : ''} ${issueIds.has(unit.id) ? 'orphaned' : ''}`}>
                <td>
                  {unit.unitName}
                  <button
                    className="info-btn"
                    title="View datasheet"
                    onClick={() => onShowDatasheet(unit.unitName)}
                  >
                    &#9432;
                  </button>
                  {(isWarlord || (unit.unitId && canBeWarlord(army.faction, unit.unitId, detachmentIds))) && (
                    <button
                      className={`edit-btn warlord-btn ${isWarlord ? 'active' : ''}`}
                      title={isWarlord ? 'Warlord (click to unset)' : 'Make Warlord'}
                      aria-pressed={isWarlord}
                      onClick={() => onSetWarlord(isWarlord ? null : unit.id)}
                    >
                      &#9819;
                    </button>
                  )}
                  {unitData && (
                    <button
                      className={`edit-btn ${editing ? 'active' : ''}`}
                      title="Edit unit"
                      onClick={() => setEditingId(editing ? null : unit.id)}
                    >
                      &#9998;
                    </button>
                  )}
                  {tierLabel}
                  {isWarlord && <div className="enh-detail">Warlord</div>}
                  {unit.attachedTo && (
                    <div className="wargear-detail">
                      &#8627; attached to {army.units.find((u) => u.id === unit.attachedTo)?.unitName ?? '?'}
                    </div>
                  )}
                  {enhByUnit.has(unit.id) && (
                    <div className="enh-detail">
                      &#9733; {enhByUnit.get(unit.id).name} (+{enhByUnit.get(unit.id).pts})
                    </div>
                  )}
                  {loadoutChanges(army.faction, unit.unitId, unit.modelCount, unit.wargear).map((c) => (
                    <div key={c.id} className="wargear-detail">
                      {c.name} x{c.count}
                    </div>
                  ))}
                </td>
                <td className="col-models">
                  {unit.modelCount}
                  <span className="mobile-label"> {unit.modelCount === 1 ? 'model' : 'models'}</span>
                </td>
                <td className="col-pts">
                  {pts}
                  <span className="mobile-label"> pts</span>
                </td>
                <td className="col-remove">
                  <button className="remove-btn" title="Remove unit" onClick={() => onRemoveUnit(unit.id)}>
                    &times;
                  </button>
                </td>
              </tr>
              {editing && (
                <tr className="unit-edit-row">
                  <td colSpan="4">
                    <UnitConfigurator
                      factionKey={army.faction}
                      unitData={unitData}
                      army={army}
                      initial={unit}
                      ordinal={ordinal}
                      submitLabel="Save"
                      onSubmit={(config) => {
                        onUpdateUnit(unit.id, config);
                        setEditingId(null);
                      }}
                      onCancel={() => setEditingId(null)}
                    />
                  </td>
                </tr>
              )}
              </Fragment>
            );
          })}
        </tbody>
        <tfoot>
          <tr className={isOver ? 'over-budget' : ''}>
            <td colSpan="2">
              <strong>Total</strong>
              {detPts > 0 && (
                <span className="det-pts"> (incl. {detPts} pts enhancements)</span>
              )}
            </td>
            <td className="col-total">
              <strong>{grandTotal}</strong> / {army.pointLimit}
            </td>
            <td className="col-remove"></td>
          </tr>
        </tfoot>
      </table>

      {isOver && (
        <div className="over-warning">
          Over budget by {grandTotal - army.pointLimit} points!
        </div>
      )}

      {!isOver && (
        <div className="remaining">
          {army.pointLimit - grandTotal} points remaining
        </div>
      )}

      {army.notices?.length > 0 && (
        <div className="validation-issues">
          {army.notices.map((n, i) => (
            <div key={i} className="validation-issue">{n}</div>
          ))}
          <button className="model-btn" onClick={onDismissNotices}>Dismiss</button>
        </div>
      )}

      {issues.length > 0 && (
        <div className="validation-issues">
          {issues.map((issue, i) => (
            <div key={`${issue.unitId}:${issue.type}:${i}`} className="validation-issue">
              <strong>{issue.unitName}</strong> — {issue.reason}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
