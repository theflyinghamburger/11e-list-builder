import { loadedModule } from '../data/index.js';

// ponytail: case/punctuation-insensitive name match (NR writes "Ferrumite cannon", data has "Ferrumite Cannon")
export const normName = (s) => String(s).toUpperCase().replace(/[’'.,\-\s]+/g, '');

// Point cost for a v2 army entry, priced by the package's canonical tier maths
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

// Enhancement point total for the selected detachments; ids resolve against
// the faction data shape (getData).
export function getEnhancementPoints(factionData, detachments) {
  let total = 0;
  for (const d of detachments || []) {
    const detData = factionData?.detachments?.find((x) => x.id === d.detachmentId);
    if (!detData) continue;
    for (const id of d.enhancementIds || []) {
      total += detData.enhancements?.find((e) => e.id === id)?.pts || 0;
    }
  }
  return total;
}