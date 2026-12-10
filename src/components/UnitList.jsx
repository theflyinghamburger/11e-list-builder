import { useState } from 'react';
import { getUnitPoints } from '../utils/costs';
import { groupUnits } from '../utils/sections';
import { getLoadoutView } from '../data';

// Bounds for one wargear item at a model count. The 11e dataset currently
// carries no loadout rules (bounds maps are empty), so the fallback is the
// old 0..modelCount behaviour; when upstream populates loadout data the
// steppers respect min/max automatically.
const boundsFor = (loadout, itemId, modelCount) => {
  const b = loadout?.bounds?.(modelCount)?.get(itemId);
  return { min: b?.min ?? 0, max: b?.max ?? modelCount };
};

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
    const defaultOpt = unitData.modelOptions[0];
    const loadout = getLoadoutView(factionKey, unitData.unitId);
    const bounds = loadout?.bounds(defaultOpt.count);
    // Items whose loadout min is above zero are required: start them at min.
    const wargear = {};
    for (const wg of unitData.wargearOptions || []) {
      const b = bounds?.get(wg.itemId);
      if (b && b.min > 0) wargear[wg.itemId] = b.min;
    }
    setAddForm({
      unitId: unitData.unitId,
      unitName: unitData.name,
      modelCount: defaultOpt.count,
      wargear,
    });
    setExpandedUnit(unitData.unitId);
  };

  const handleModelChange = (unitData, option) => {
    setAddForm((prev) => {
      if (!prev) return prev;
      const loadout = getLoadoutView(factionKey, unitData.unitId);
      const bounds = loadout?.bounds(option.count);
      // Clamp carried counts to what the new size allows.
      let wargear = prev.wargear;
      if (bounds) {
        wargear = { ...prev.wargear };
        for (const id of Object.keys(wargear)) {
          const b = bounds.get(id);
          if (!b) continue;
          wargear[id] = Math.min(Math.max(wargear[id], b.min), b.max);
        }
      }
      return { ...prev, modelCount: option.count, wargear };
    });
  };

  const handleWargear = (unitData, itemId, delta) => {
    setAddForm((prev) => {
      if (!prev) return prev;
      const loadout = getLoadoutView(factionKey, unitData.unitId);
      const { min, max } = boundsFor(loadout, itemId, prev.modelCount);
      const cur = prev.wargear[itemId] || 0;
      const next = Math.min(Math.max(cur + delta, min), max);
      if (next === cur) return prev;
      const wargear = { ...prev.wargear };
      if (next <= 0) delete wargear[itemId];
      else wargear[itemId] = next;
      return { ...prev, wargear };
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
    const loadout = isExpanded ? getLoadoutView(factionKey, unitData.unitId) : null;
    // Loadout legality for the carried wargear; empty today (no loadout rules
    // in the dataset), gates Add once upstream data lands.
    const violations = form && loadout
      ? loadout.check(form.modelCount, new Map(Object.entries(form.wargear)))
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

            {(unitData.wargearOptions || []).length > 0 && (
              <div className="wargear-options">
                {unitData.wargearOptions.map((wg) => {
                  const { min, max } = boundsFor(loadout, wg.itemId, form?.modelCount || 1);
                  const count = form?.wargear[wg.itemId] || 0;
                  return (
                    <div key={wg.itemId} className="wargear-row">
                      <span>
                        {wg.name} (+{wg.costPerModel}/model)
                        {min > 0 && <span className="wargear-required"> (min {min})</span>}
                      </span>
                      <button
                        className="step-btn"
                        disabled={count <= min}
                        onClick={() => handleWargear(unitData, wg.itemId, -1)}
                      >
                        &minus;
                      </button>
                      <span className="step-count">{count}</span>
                      <button
                        className="step-btn"
                        disabled={count >= max}
                        onClick={() => handleWargear(unitData, wg.itemId, 1)}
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