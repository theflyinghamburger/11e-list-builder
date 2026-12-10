import { useState } from 'react';
import { getUnitPoints } from '../utils/costs';
import { groupUnits } from '../utils/sections';
import { getLoadoutView, completeLoadout, getItemName } from '../data';

// Wargear choices for a unit at a model count. unit.wargear is the full
// loadout (state v3). With MFM loadout rules (nearly every unit) the
// steppers cover the optional items only — those not in the default loadout —
// and each change re-completes the loadout, so taking a chainsword swaps out
// the knife it replaces. Without a base loadout (a few sizes the MFM rows
// can't build) it falls back to the priced options, 0..modelCount.
function wargearRows(factionKey, unitData, modelCount) {
  const loadout = getLoadoutView(factionKey, unitData.unitId);
  const base = loadout?.base(modelCount);
  const priced = new Map((unitData.wargearOptions || []).map((w) => [w.itemId, w.costPerModel]));
  if (!base?.size) {
    return {
      loadout: null,
      base: null,
      rows: (unitData.wargearOptions || []).map((w) => ({ itemId: w.itemId, name: w.name, cost: w.costPerModel, min: 0, max: modelCount })),
    };
  }
  const bounds = loadout.bounds(modelCount);
  const rows = [...bounds]
    .filter(([id, b]) => !base.has(id) && b.max > 0)
    .map(([id, b]) => ({ itemId: id, name: getItemName(factionKey, id, unitData.unitId), cost: priced.get(id), min: b.min, max: b.max }))
    .sort((x, y) => x.name.localeCompare(y.name));
  return { loadout, base, rows };
}

// The loadout after setting one optional item to `next` copies, keeping the
// other optional picks: complete() fills in (and swaps out) the defaults.
// Null when no legal loadout holds that combination.
function stepLoadout(factionKey, unitId, modelCount, base, wargear, itemId, next) {
  const loadout = getLoadoutView(factionKey, unitId);
  const explicit = new Map(
    Object.entries(wargear).filter(([id, c]) => !base.has(id) && id !== itemId && c > 0),
  );
  if (next > 0) explicit.set(itemId, next);
  const done = loadout.complete(modelCount, explicit);
  return done ? Object.fromEntries([...done.counts].filter(([, c]) => c > 0)) : null;
}

export default function UnitList({ data, factionKey, units, onAddUnit, onShowDatasheet }) {
  const [search, setSearch] = useState('');
  const [expandedUnit, setExpandedUnit] = useState(null);
  const [addForm, setAddForm] = useState(null);
  const [collapsed, setCollapsed] = useState(new Set());

  const toggleSection = (title) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(title)) next.delete(title);
      else next.add(title);
      return next;
    });
  };

  const filtered = data.units.filter((u) =>
    u.modelOptions?.length && u.name.toLowerCase().includes(search.toLowerCase())
  );

  const copyCount = (unitId) => units.filter((u) => u.unitId === unitId).length;

  const openAddForm = (unitData) => {
    const count = unitData.modelOptions[0].count;
    setAddForm({
      unitId: unitData.unitId,
      unitName: unitData.name,
      modelCount: count,
      wargear: completeLoadout(factionKey, unitData.unitId, count, {}),
    });
    setExpandedUnit(unitData.unitId);
  };

  // Keep optional picks across a size change, clamped to the new size's
  // bounds; fall back to the new default loadout if they no longer fit.
  const handleModelChange = (unitData, option) => {
    setAddForm((prev) => {
      if (!prev) return prev;
      const loadout = getLoadoutView(factionKey, unitData.unitId);
      const oldBase = loadout?.base(prev.modelCount);
      const bounds = loadout?.bounds(option.count);
      const picks = {};
      for (const [id, c] of Object.entries(prev.wargear)) {
        if (oldBase?.has(id)) continue;
        const b = bounds?.get(id);
        picks[id] = b ? Math.min(Math.max(c, b.min), b.max) : Math.min(c, option.count);
      }
      let wargear = completeLoadout(factionKey, unitData.unitId, option.count, picks);
      if (loadout?.check(option.count, new Map(Object.entries(wargear))).length) {
        wargear = completeLoadout(factionKey, unitData.unitId, option.count, {});
      }
      return { ...prev, modelCount: option.count, wargear, stepError: null };
    });
  };

  // One complete() per click: some loadout searches take ~200 ms (Tau
  // Commanders), too slow to pre-check every stepper on each render, so the
  // buttons disable on bounds alone and an impossible combination is
  // reported after the click.
  const handleWargear = (unitData, row, base, delta) => {
    setAddForm((prev) => {
      if (!prev) return prev;
      const cur = prev.wargear[row.itemId] || 0;
      const next = Math.min(Math.max(cur + delta, row.min), row.max);
      if (next === cur) return prev;
      if (base) {
        const wargear = stepLoadout(factionKey, unitData.unitId, prev.modelCount, base, prev.wargear, row.itemId, next);
        return wargear
          ? { ...prev, wargear, stepError: null }
          : { ...prev, stepError: `${row.name} x${next} doesn't fit a legal loadout with the other picks.` };
      }
      const wargear = { ...prev.wargear };
      if (next <= 0) delete wargear[row.itemId];
      else wargear[row.itemId] = next;
      return { ...prev, wargear, stepError: null };
    });
  };

  const handleAdd = () => {
    if (!addForm) return;
    onAddUnit({
      id: crypto.randomUUID(),
      unitId: addForm.unitId,
      unitName: addForm.unitName,
      modelCount: addForm.modelCount,
      wargear: { ...addForm.wargear },
    });
    setAddForm(null);
    setExpandedUnit(null);
  };

  const renderUnit = (unitData) => {
    const isExpanded = expandedUnit === unitData.unitId;
    const form = addForm?.unitId === unitData.unitId ? addForm : null;
    const nextOrdinal = copyCount(unitData.unitId) + 1;
    const wg = isExpanded && form ? wargearRows(factionKey, unitData, form.modelCount) : null;
    // Loadout legality for the carried wargear; gates Add.
    const violations = form && wg?.loadout
      ? wg.loadout.check(form.modelCount, new Map(Object.entries(form.wargear)))
      : [];

    return (
      <div key={unitData.unitId} className="unit-card">
        <div className="unit-header" onClick={() => openAddForm(unitData)}>
          <span className="unit-name">{unitData.name}</span>
          <button
            className="info-btn"
            title="View datasheet"
            onClick={(e) => {
              e.stopPropagation();
              onShowDatasheet(unitData.name);
            }}
          >
            &#9432;
          </button>
          <span className="unit-cost">
            {getUnitPoints(factionKey, unitData.unitId, unitData.modelOptions[0].count, nextOrdinal, {})} pts
          </span>
        </div>

        {isExpanded && (
          <div className="unit-config">
            <div className="model-options">
              {unitData.modelOptions.map((opt) => {
                const tieredCost = form ? getUnitPoints(factionKey, unitData.unitId, opt.count, nextOrdinal, form.wargear) : opt.cost;
                return (
                  <button
                    key={opt.count}
                    className={`model-btn ${form?.modelCount === opt.count ? 'active' : ''}`}
                    onClick={() => handleModelChange(unitData, opt)}
                  >
                    {opt.count} model{opt.count > 1 ? 's' : ''} ({tieredCost} pts)
                  </button>
                );
              })}
            </div>

            {wg?.rows.length > 0 && (
              <div className="wargear-options">
                {wg.rows.map((row) => {
                  const count = form.wargear[row.itemId] || 0;
                  const canStep = (next) => next >= row.min && next <= row.max;
                  return (
                    <div key={row.itemId} className="wargear-row">
                      <span>
                        {row.name}
                        {row.cost > 0 && ` (+${row.cost}/model)`}
                        {row.min > 0 && <span className="wargear-required"> (min {row.min})</span>}
                      </span>
                      <button
                        className="step-btn"
                        disabled={!canStep(count - 1)}
                        onClick={() => handleWargear(unitData, row, wg.base, -1)}
                      >
                        &minus;
                      </button>
                      <span className="step-count">{count}</span>
                      <button
                        className="step-btn"
                        disabled={!canStep(count + 1)}
                        onClick={() => handleWargear(unitData, row, wg.base, 1)}
                      >
                        +
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {form && (
              <div className="add-footer">
                <span className="total-cost">
                  {getUnitPoints(factionKey, unitData.unitId, form.modelCount, nextOrdinal, form.wargear)} pts
                  {unitData.tiered && (
                    <span className="tier-label">
                      {' '}(#{copyCount(unitData.unitId) + 1})
                    </span>
                  )}
                </span>
                {form.stepError && <div className="loadout-violations">{form.stepError}</div>}
                {violations.length > 0 && (
                  <div className="loadout-violations">
                    {violations.slice(0, 3).map((v) => (
                      <div key={`${v.id}:${v.code}`}>{v.message}</div>
                    ))}
                  </div>
                )}
                <button className="add-btn" disabled={violations.length > 0} onClick={handleAdd}>
                  Add to Army
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const grouped = groupUnits(filtered);

  return (
    <div className="unit-list">
      <h3>Units</h3>
      <input
        type="text"
        placeholder="Search units..."
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="search-input"
      />
      <div className="unit-browser">
        {grouped.filter((g) => g.units.length).map((g) => (
          <div key={g.title}>
            <button className="unit-section" onClick={() => toggleSection(g.title)}>
              <span className="section-caret">{collapsed.has(g.title) ? '▸' : '▾'}</span>
              {g.title}
            </button>
            {!collapsed.has(g.title) && g.units.map(renderUnit)}
          </div>
        ))}
      </div>
    </div>
  );
}