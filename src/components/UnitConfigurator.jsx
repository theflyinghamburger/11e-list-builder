import { useMemo, useState } from 'react';
import { getUnitPoints } from '../utils/costs';
import { getLoadoutView, getLoadoutForm, loadoutFromPicks, clampPicks, inferPicks, loadoutChanges, enhancementOptions, getEnhancementName, attachmentRole, bodyguardIds } from '../data';

// Model count + wargear + enhancement + attachment editor for one unit, shared by the unit
// browser's add form and the army list's Edit row. Emits { modelCount,
// wargear, wargearPicks, enhancementId, attachedTo } (wargear = full loadout counts,
// wargearPicks = the form state that made it).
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

// Enhancements from the army's detachments this unit may carry. One the
// enhancement's max_targets already uses up elsewhere is listed but disabled;
// a carried one that is no longer offered (detachment gone, imported onto an
// ineligible unit) stays selectable so it isn't dropped silently —
// validation reports it.
function EnhancementPicker({ factionKey, unitData, army, selfId, value, onChange }) {
  const detachmentIds = (army?.detachments || []).map((d) => d.detachmentId);
  const options = enhancementOptions(factionKey, unitData.unitId, detachmentIds);
  const isCharacter = (unitData.keywords || []).some((k) => k.toLowerCase() === 'character');
  if (!options.length && !value) {
    return isCharacter && !detachmentIds.length
      ? <div className="slot-default">Add a detachment to give this unit an enhancement.</div>
      : null;
  }
  const others = (army?.units || []).filter((u) => u.id !== selfId);
  const takenBy = (e) => others.filter((u) => u.enhancementId === e.id);
  return (
    <div className="loadout-row">
      <div className="loadout-row-title">Enhancement</div>
      <select className="slot-select" value={value || ''} onChange={(e) => onChange(e.target.value || undefined)} aria-label="Enhancement">
        <option value="">None</option>
        {options.map((e) => {
          const bearers = takenBy(e);
          const full = bearers.length >= e.maxTargets;
          return (
            <option key={e.id} value={e.id} disabled={full && e.id !== value}>
              {e.name} (+{e.pts} pts){full ? ` — on ${bearers.map((u) => u.unitName).join(', ')}` : ''}
            </option>
          );
        })}
        {value && !options.some((e) => e.id === value) && (
          <option value={value}>{getEnhancementName(value)} (not available)</option>
        )}
      </select>
    </div>
  );
}

// Which unit in the army a Leader / Support character is attached to. Support
// characters must attach (validation flags them until they do); Leaders may
// stay alone. Eligible bodyguards come from the leader-attachment data plus
// any the chosen enhancement grants.
function AttachmentPicker({ factionKey, unitData, army, selfId, enhancementId, value, onChange }) {
  const others = (army?.units || []).filter((u) => u.id !== selfId);
  const rosterIds = [...others.map((u) => u.unitId), unitData.unitId];
  const role = attachmentRole(factionKey, unitData.unitId, rosterIds);
  if (!role) return null;
  const allowed = bodyguardIds(factionKey, unitData.unitId, rosterIds, enhancementId);
  const options = others.filter((u) => allowed.has(u.unitId));
  const nth = (u) => {
    const same = others.filter((x) => x.unitName === u.unitName);
    return same.length > 1 ? ` #${same.indexOf(u) + 1}` : '';
  };
  const ledBy = (u) => others.filter((x) => x.attachedTo === u.id).map((x) => x.unitName);
  return (
    <div className="loadout-row">
      <div className="loadout-row-title">{role === 'support' ? 'Attached to (Support — required)' : 'Attached to (Leader)'}</div>
      {options.length > 0 || value ? (
        <select className="slot-select" value={value || ''} onChange={(e) => onChange(e.target.value || undefined)} aria-label="Attached to">
          <option value="">{role === 'support' ? 'Not attached' : 'Not attached (leads alone)'}</option>
          {options.map((u) => (
            <option key={u.id} value={u.id}>
              {u.unitName}{nth(u)}{ledBy(u).length ? ` — with ${ledBy(u).join(', ')}` : ''}
            </option>
          ))}
          {value && !options.some((u) => u.id === value) && (
            <option value={value}>{others.find((u) => u.id === value)?.unitName ?? 'Removed unit'} (not eligible)</option>
          )}
        </select>
      ) : (
        <div className="slot-default">No unit in the army this character can attach to yet.</div>
      )}
    </div>
  );
}

export default function UnitConfigurator({ factionKey, unitData, army, initial, ordinal, submitLabel, onSubmit, onCancel }) {
  const [state, setState] = useState(() => ({
    ...initialState(factionKey, unitData, initial),
    enhancementId: initial?.enhancementId,
    attachedTo: initial?.attachedTo,
  }));
  const { modelCount, picks, custom, plain, enhancementId, attachedTo } = state;
  const enhPts = enhancementId
    ? enhancementOptions(factionKey, unitData.unitId, (army?.detachments || []).map((d) => d.detachmentId))
      .find((e) => e.id === enhancementId)?.pts ?? 0
    : 0;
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
    wargearPicks: form && !custom ? picks : undefined,
    enhancementId: enhancementId || undefined,
    attachedTo: attachedTo || undefined,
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

      <EnhancementPicker
        factionKey={factionKey}
        unitData={unitData}
        army={army}
        selfId={initial?.id}
        value={enhancementId}
        onChange={(id) => setState((s) => ({ ...s, enhancementId: id }))}
      />

      <AttachmentPicker
        factionKey={factionKey}
        unitData={unitData}
        army={army}
        selfId={initial?.id}
        enhancementId={enhancementId}
        value={attachedTo}
        onChange={(id) => setState((s) => ({ ...s, attachedTo: id }))}
      />

      <div className="add-footer">
        <span className="total-cost">
          {points(modelCount, wargear)} pts
          {enhPts > 0 && <span className="tier-label"> +{enhPts} enh.</span>}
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
