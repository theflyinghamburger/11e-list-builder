import { loadedModule } from '../data/index.js';

// ponytail: case/punctuation-insensitive name match (NR writes "Ferrumite cannon", data has "Ferrumite Cannon")
export const normName = (s) => String(s).toUpperCase().replace(/[’'.,\-\s]+/g, '');

// Point cost for a v3 army entry, priced by the package's canonical tier maths
// (ordinal bands via unit_count_min/max + per-copy wargear surcharges).
// factionKey: army faction (legacy keys resolve); unitId: 40kdc unit id;
// ordinal: 1-based army copy number; wargear: {itemId: copies}.
export function getUnitPoints(factionKey, unitId, modelCount, ordinal, wargear) {
  const mod = loadedModule();
  if (!mod) return 0;
  const view = mod.getUnitView(factionKey, unitId);
  if (!view) return 0;
  return mod.unitPoints(view, modelCount, ordinal, new Map(Object.entries(wargear || {})));
}

// Enhancements carried in the army (state v4: unit.enhancementId), resolved
// against the selected detachments in the faction data shape (getData):
// [{ id, name, pts, detachmentId, unit }]. Picks whose detachment isn't
// selected resolve to pts 0 and are left to validation.
export function assignedEnhancements(factionData, army) {
  const selected = new Set((army?.detachments || []).map((d) => d.detachmentId));
  const out = [];
  for (const unit of army?.units || []) {
    if (!unit.enhancementId) continue;
    let hit = null;
    for (const det of factionData?.detachments || []) {
      const e = det.enhancements?.find((x) => x.id === unit.enhancementId);
      if (e) { hit = { ...e, detachmentId: det.id }; break; }
    }
    const counts = hit && selected.has(hit.detachmentId);
    out.push({
      id: unit.enhancementId,
      name: hit?.name ?? unit.enhancementId,
      pts: counts ? hit.pts || 0 : 0,
      detachmentId: hit?.detachmentId ?? null,
      unit,
    });
  }
  return out;
}

// Enhancement point total for the army.
export function getEnhancementPoints(factionData, army) {
  return assignedEnhancements(factionData, army).reduce((s, e) => s + e.pts, 0);
}
