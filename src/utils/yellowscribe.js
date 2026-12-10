// YellowScribe / New Recruit interop helpers.
// The .ros/.rosz import/export pipeline lives in roster.js (package-backed);
// this module keeps the relay constants and the code-import mapping.
// Phase 2: 8-hex TTS codes via a user-deployed relay (PROXY).

// ponytail: empty = code buttons hidden; paste your relay worker URL to enable
export const PROXY = '';

// Inverse of the display-name transform used in ArmySetup (key -> "Name").
export const factionDisplayName = (key) =>
  key.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

const FACTION_ALIASES = {
  eldar: 'aeldari',
  "emperor's children": 'emperors-children',
  "t'au empire": 'tau-empire',
};

export function factionKeyFromName(name) {
  const n = String(name || '').trim().replace(/^faction:\s*/i, '').toLowerCase();
  if (FACTION_ALIASES[n]) return FACTION_ALIASES[n];
  return n.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

// Phase 2 input: JSON stored by yellowscribe.link (verified shape, 11e):
//   { edition: "11e", order: [uuid, ...], armyData: { uuid: unitData }, baseScript, ... }
//   unitData: { name, factionKeywords, models: { totalNumberOfModels }, ... }
// No army name or wargear is stored server-side.
export function armyDataToArmy(stored) {
  const edition = String(stored?.edition || '');
  if (edition && !edition.includes('11')) throw new Error(`that code is ${edition}, not 11e`);
  let src = stored?.armyData;
  if (src && !Array.isArray(src) && src.units) src = Array.isArray(src.units) ? src.units : Object.values(src.units);
  const list = Array.isArray(stored?.order)
    ? stored.order.map((id) => (src?.[id] ?? null)).filter(Boolean)
    : Array.isArray(src) ? src : Object.values(src ?? {});
  const faction = list.map((u) => u?.factionKeywords?.[0]).find(Boolean) || list.map((u) => u?.faction?.[0]).find(Boolean) || '';
  return {
    name: 'Imported Army',
    faction: factionKeyFromName(faction) || 'adeptus-mechanicus',
    pointLimit: 2000,
    detachments: [],
    units: list.map((u) => ({
      id: crypto.randomUUID(),
      unitName: u?.name || 'Unknown unit',
      modelCount: u?.models?.totalNumberOfModels ?? (typeof u?.models === 'number' ? u.models : 0),
      wargear: {},
    })),
  };
}

export async function armyFromCode(code) {
  const res = await fetch(`${PROXY}/army?id=${encodeURIComponent(code.trim())}`);
  if (!res.ok) throw new Error(res.status === 404 ? 'code not found (codes expire after ~10 min)' : `yellowscribe relay failed (${res.status})`);
  return armyDataToArmy(await res.json());
}