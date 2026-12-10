// Facade over the lazy-loaded 40kdc adapter (src/data/40kdc.js).
//
// The @alpaca-software/40kdc-data package embeds the full 11e dataset
// (~15 MB unminified), so the adapter is dynamically imported once and kept
// off the critical path: App calls load() before rendering and the async
// accessors await it themselves. Synchronous accessors (getData,
// getFactionKeys, getFactionMeta) return empty/undefined before load.
//
// Legacy faction keys (e.g. 'space-marines') are resolved by the adapter, so
// saved armies carrying old keys keep working.

let mod = null;
let loadPromise = null;

export function load() {
  if (!loadPromise) {
    loadPromise = import('./40kdc.js').then((m) => {
      mod = m;
      return m;
    });
  }
  return loadPromise;
}

// Synchronous access to the loaded adapter module (null before load).
export function loadedModule() {
  return mod;
}

export function getData(key) {
  return mod ? mod.getData(key) : undefined;
}

export function getFactionKeys() {
  return mod ? mod.getFactionKeys() : [];
}

export function getFactionMeta(key) {
  return mod ? mod.getFactionMeta(key) : null;
}

export function resolveFactionKey(key) {
  return mod ? mod.resolveFactionKey(key) : key;
}

export function getLoadoutView(key, unitId) {
  return mod ? mod.getLoadoutView(key, unitId) : null;
}

export async function getDatasheets(key) {
  return (await load()).getDatasheets(key);
}

export async function getRules(key) {
  return (await load()).getRules(key);
}
export function completeLoadout(key, unitId, modelCount, wargear) {
  return mod ? mod.completeLoadout(key, unitId, modelCount, wargear) : { ...wargear };
}

export function loadoutChanges(key, unitId, modelCount, wargear) {
  return mod ? mod.loadoutChanges(key, unitId, modelCount, wargear) : [];
}

export function getItemName(key, itemId, unitId) {
  return mod ? mod.getItemName(key, itemId, unitId) : itemId;
}

// Loadout form (MFM slots) for the wargear editor; see 40kdc.js.
export function getLoadoutForm(key, unitId, modelCount) {
  return mod ? mod.getLoadoutForm(key, unitId, modelCount) : null;
}

export function loadoutFromPicks(form, picks) {
  return mod.loadoutFromPicks(form, picks);
}

export function clampPicks(form, picks) {
  return mod.clampPicks(form, picks);
}

export function inferPicks(form, wargear) {
  return mod.inferPicks(form, wargear);
}

export function enhancementOptions(key, unitId, detachmentIds) {
  return mod ? mod.enhancementOptions(key, unitId, detachmentIds) : [];
}

export function getEnhancementName(id) {
  return mod ? mod.getEnhancementName(id) : id;
}

export function loadoutGroups(key, unitId, modelCount, wargear) {
  return mod ? mod.loadoutGroups(key, unitId, modelCount, wargear) : [];
}

export function attachmentRole(key, unitId, rosterUnitIds) {
  return mod ? mod.attachmentRole(key, unitId, rosterUnitIds) : null;
}

export function bodyguardIds(key, unitId, rosterUnitIds, enhancementId) {
  return mod ? mod.bodyguardIds(key, unitId, rosterUnitIds, enhancementId) : new Set();
}

export function canBeWarlord(key, unitId, detachmentIds) {
  return mod ? mod.canBeWarlord(key, unitId, detachmentIds) : false;
}
