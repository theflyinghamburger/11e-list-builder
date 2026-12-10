import { useEffect, useState } from 'react';
import { getUnitPoints } from '../utils/costs';
import { groupUnits } from '../utils/sections';
import { getDatasheets } from '../data';

export default function UnitList({ data, factionKey, units, onAddUnit, onShowDatasheet }) {
  const [search, setSearch] = useState('');
  const [expandedUnit, setExpandedUnit] = useState(null);
  const [addForm, setAddForm] = useState(null);
  const [collapsed, setCollapsed] = useState(new Set());
  const [datasheets, setDatasheets] = useState(null);

  useEffect(() => {
    let active = true;
    setDatasheets(null);
    getDatasheets(factionKey)
      .then((d) => { if (active) setDatasheets(d); })
      .catch(() => { if (active) setDatasheets(null); });
    return () => { active = false; };
  }, [factionKey]);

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
    setAddForm({
      unitId: unitData.unitId,
      unitName: unitData.name,
      modelCount: defaultOpt.count,
      modelCost: getUnitPoints(factionKey, unitData.unitId, defaultOpt.count, copyCount(unitData.unitId) + 1, {}),
      wargear: {},
    });
    setExpandedUnit(unitData.unitId);
  };

  const handleModelChange = (unitData, option) => {
    setAddForm((prev) => ({
      ...prev,
      modelCount: option.count,
      modelCost: getUnitPoints(factionKey, unitData.unitId, option.count, copyCount(unitData.unitId) + 1, prev.wargear),
    }));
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

            {unitData.wargearOptions && (
              <div className="wargear-options">
                {unitData.wargearOptions.map((wg) => (
                  <div key={wg.itemId} className="wargear-row">
                    <span>{wg.name} (+{wg.costPerModel}/model)</span>
                    <input
                      type="range"
                      min="0"
                      max={form?.modelCount || 1}
                      value={form?.wargear[wg.itemId] || 0}
                      onChange={(e) =>
                        setAddForm((prev) => ({
                          ...prev,
                          wargear: {
                            ...prev.wargear,
                            [wg.itemId]: parseInt(e.target.value),
                          },
                        }))
                      }
                    />
                    <span>{form?.wargear[wg.itemId] || 0}</span>
                  </div>
                ))}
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
                <button className="add-btn" onClick={handleAdd}>
                  Add to Army
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const grouped = datasheets ? groupUnits(filtered, datasheets) : null;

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
        {grouped
          ? grouped.filter((g) => g.units.length).map((g) => (
            <div key={g.title}>
              <button className="unit-section" onClick={() => toggleSection(g.title)}>
                <span className="section-caret">{collapsed.has(g.title) ? '▸' : '▾'}</span>
                {g.title}
              </button>
              {!collapsed.has(g.title) && g.units.map(renderUnit)}
            </div>
          ))
          : filtered.map(renderUnit)}
      </div>
    </div>
  );
}