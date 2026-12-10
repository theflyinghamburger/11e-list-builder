import { useState } from 'react';
import { getUnitPoints } from '../utils/costs';
import { groupUnits } from '../utils/sections';
import UnitConfigurator from './UnitConfigurator';

export default function UnitList({ data, factionKey, army, onAddUnit, onShowDatasheet }) {
  const [search, setSearch] = useState('');
  const [expandedUnit, setExpandedUnit] = useState(null);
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

  const copyCount = (unitId) => army.units.filter((u) => u.unitId === unitId).length;

  const renderUnit = (unitData) => {
    const isExpanded = expandedUnit === unitData.unitId;
    const nextOrdinal = copyCount(unitData.unitId) + 1;

    return (
      <div key={unitData.unitId} className="unit-card">
        <div className="unit-header" onClick={() => setExpandedUnit(isExpanded ? null : unitData.unitId)}>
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
          <UnitConfigurator
            factionKey={factionKey}
            unitData={unitData}
            army={army}
            ordinal={nextOrdinal}
            submitLabel="Add to Army"
            onSubmit={(config) => {
              onAddUnit({ id: crypto.randomUUID(), unitId: unitData.unitId, unitName: unitData.name, ...config });
              setExpandedUnit(null);
            }}
          />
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