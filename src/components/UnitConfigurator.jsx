import { useMemo, useState } from 'react';
import { getUnitPoints } from '../utils/costs';
import { getLoadoutView, getLoadoutForm, loadoutFromPicks, clampPicks, inferPicks, loadoutChanges } from '../data';

// Model count + wargear editor for one unit, shared by the unit browser's add
// form and the army list's Edit row. Emits { modelCount, wargear, wargearPicks }
// (wargear = full loadout counts, wargearPicks = the form state that made it).
//
// The wargear form comes from the unit's MFM loadout slots (see
// getLoadoutForm). A slot one model fills once is a select; otherwise each
// non-default choice gets a "models taking it" stepper and the rest keep the
// default. loadout.check() has the last word (limits, uniform sets, ...).
// Units without a form at this size fall back to priced-item steppers.

const hasSlots = (form) => form?.rows.some((r) => r.slots.length);

function initialState(factionKey, unitData, initial) {
  const modelCount = initial?.modelCount ?? unitData.modelOptions[0].count;
  const form = getLoadoutForm(factionKey, unitData.unitId, modelCount);
  if (!initial) return { modelCount, picks: {}, custom: null, plain: {} };
  if (initial.wargearPicks) return { modelCount, picks: initial.wargearPicks, custom: null, plain: {} };
  if (!form) return { modelCount, picks: {}, custom: null, plain: { ...(initial.wargear || {}) } };
  // Counts only (imports, older saves): recover the picks when the form can
  // express them, otherwise keep the counts as a custom loadout.
  const picks = inferPicks(form, initial.wargear);
  return picks
    ? { modelCount, picks, custom: null, plain: {} }
    : { modelCount, picks: {}, custom: { ...(initial.wargear || {}) }, plain: {} };
}

function SlotSelect({ row, slot, picks, onChange }) {
  const taken = Object.entries(picks[slot.key] ?? {}).find(([, k]) => k > 0)?.[0] ?? slot.defaultKey;
  return (
    <select
      className="slot-select"
      value={taken}
      onChange={(e) => onChange(e.target.value === slot.defaultKey ? {} : { [e.target.value]: 1 })}
      aria-label={row.model ?? 'Unit wargear'}
    >
      {slot.choices.map((c) => (
        <option key={c.key} value={c.key}>{c.label}</option>
      ))}
    </select>
  );
}

function SlotSteppers({ row, slot, picks, onChange }) {
  const cur = picks[slot.key] ?? {};
  const room = row.models * slot.picks;
  const used = Object.values(cur).reduce((s, k) => s + k, 0);
  const def = slot.choices.find((c) => c.key === slot.defaultKey);
  const set = (key, k) => {
    const next = { ...cur };
    if (k > 0) next[key] = k;
    else delete next[key];
    onChange(next);
  };
  return (
    <div className="slot-steppers">
      {slot.choices.filter((c) => c.key !== slot.defaultKey).map((c) => {
        const k = cur[c.key] ?? 0;
        return (
          <div key={c.key} className="wargear-row">
            <span className="wargear-label">{c.label}</span>
            <button className="step-btn" disabled={k <= 0} onClick={() => set(c.key, k - 1)}>&minus;</button>
            <span className="step-count">{k}</span>
            <button className="step-btn" disabled={used >= room} onClick={() => set(c.key, k + 1)}>+</button>
          </div>
        );
      })}
      <div className="slot-default">
        {def?.items.length
          ? `${room - used}× ${def.label}` // a swap: the rest keep the default
          : `${room - used} of ${room} pick${room > 1 ? 's' : ''} left`}
      </div>
    </div>
  );
}

function LoadoutForm({ form, picks, onChange }) {
  return (
    <div className="loadout-form">
      {form.rows.filter((r) => r.slots.length).map((row) => (
        <div key={row.model ?? ''} className="loadout-row">
          <div className="loadout-row-title">
            {row.model == null ? 'Unit wargear' : `${row.models > 1 ? `${row.models}× ` : ''}${row.model}`}
          </div>
          {row.slots.map((slot) => {
            const setSlot = (next) => {
              const out = { ...picks };
              if (Object.keys(next).length) out[slot.key] = next;
              else delete out[slot.key];
              onChange(out);
            };
            return row.models * slot.picks === 1
              ? <SlotSelect key={slot.key} row={row} slot={slot} picks={picks} onChange={setSlot} />
              : <SlotSteppers key={slot.key} row={row} slot={slot} picks={picks} onChange={setSlot} />;
          })}
        </div>
      ))}
    </div>
  );
}

// Priced-item steppers for units without an MFM form at this size.
function PlainSteppers({ unitData, modelCount, wargear, onChange }) {
  return (
    <div className="wargear-options">
      {(unitData.wargearOptions || []).map((w) => {
        const k = wargear[w.itemId] || 0;
        const set = (n) => {
          const next = { ...wargear };
          if (n > 0) next[w.itemId] = n;
          else delete next[w.itemId];
          onChange(next);
        };
        return (
          <div key={w.itemId} className="wargear-row">
            <span className="wargear-label">{w.name} (+{w.costPerModel}/model)</span>
            <button className="step-btn" disabled={k <= 0} onClick={() => set(k - 1)}>&minus;</button>
            <span className="step-count">{k}</span>
            <button className="step-btn" disabled={k >= modelCount} onClick={() => set(k + 1)}>+</button>
          </div>
        );
      })}
    </div>
  );
}

export default function UnitConfigurator({ factionKey, unitData, initial, ordinal, submitLabel, onSubmit, onCancel }) {
  const [state, setState] = useState(() => initialState(factionKey, unitData, initial));
  const { modelCount, picks, custom, plain } = state;
  const form = useMemo(() => getLoadoutForm(factionKey, unitData.unitId, modelCount), [factionKey, unitData.unitId, modelCount]);

  const wargear = custom ?? (form ? loadoutFromPicks(form, picks) : plain);
  const loadout = getLoadoutView(factionKey, unitData.unitId);
  const violations = form || custom ? loadout?.check(modelCount, new Map(Object.entries(wargear))) ?? [] : [];
  const points = (count, wg) => getUnitPoints(factionKey, unitData.unitId, count, ordinal, wg);

  const setModelCount = (count) => {
    setState((s) => {
      const next = getLoadoutForm(factionKey, unitData.unitId, count);
      return { ...s, modelCount: count, custom: null, picks: next ? clampPicks(next, s.picks) : {} };
    });
  };

  const submit = () => onSubmit({
    modelCount,
    wargear,
    ...(form && !custom ? { wargearPicks: picks } : { wargearPicks: undefined }),
  });

  return (
    <div className="unit-config">
      {unitData.modelOptions.length > 1 && (
        <div className="model-options">
          {unitData.modelOptions.map((opt) => (
            <button
              key={opt.count}
              className={`model-btn ${modelCount === opt.count ? 'active' : ''}`}
              onClick={() => setModelCount(opt.count)}
            >
              {opt.count} model{opt.count > 1 ? 's' : ''} ({points(opt.count, opt.count === modelCount ? wargear : {})} pts)
            </button>
          ))}
        </div>
      )}

      {custom ? (
        <div className="loadout-custom">
          <div className="wargear-detail">Imported loadout:</div>
          {loadoutChanges(factionKey, unitData.unitId, modelCount, custom).map((c) => (
            <div key={c.id} className="wargear-detail">{c.name} x{c.count}</div>
          ))}
          <button className="model-btn" onClick={() => setState((s) => ({ ...s, custom: null, picks: {} }))}>
            Reset to default to edit
          </button>
        </div>
      ) : hasSlots(form) ? (
        <LoadoutForm form={form} picks={picks} onChange={(p) => setState((s) => ({ ...s, picks: p }))} />
      ) : !form && unitData.wargearOptions?.length > 0 ? (
        <PlainSteppers unitData={unitData} modelCount={modelCount} wargear={plain} onChange={(w) => setState((s) => ({ ...s, plain: w }))} />
      ) : null}

      <div className="add-footer">
        <span className="total-cost">
          {points(modelCount, wargear)} pts
          {unitData.tiered && <span className="tier-label"> (#{ordinal})</span>}
        </span>
        {violations.length > 0 && (
          <div className="loadout-violations">
            {violations.slice(0, 3).map((v) => (
              <div key={`${v.id}:${v.code}`}>{v.message}</div>
            ))}
          </div>
        )}
        <span className="config-actions">
          {onCancel && <button className="model-btn" onClick={onCancel}>Cancel</button>}
          <button className="add-btn" disabled={violations.length > 0} onClick={submit}>{submitLabel}</button>
        </span>
      </div>
    </div>
  );
}
