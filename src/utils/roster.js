// Roster pipeline over the 40kdc package: v3 army state <-> canonical Roster,
// file import (.ros/.rosz/.json) and .rosz export (YellowScribe-compatible .ros,
// zipped). All package access goes through the lazy facade so the dataset stays
// in its own chunk.
import { zipSync } from 'fflate';
import { loadedModule } from '../data/index.js';
import { getDpBudget } from './dpBudget.js';
import { PROXY } from './yellowscribe.js';

// Battle sizes the package knows; 3000 has no package battle size.
export const BATTLE_SIZE_FOR = { 1000: 'incursion', 2000: 'strike-force' };
export const POINTS_FOR_BATTLE_SIZE = { incursion: 1000, 'strike-force': 2000 };

// The battlescribe rosterSchema namespace: importBattleScribe only recognises
// rosters carrying it (or a newrecruit generatedBy). The package's yellowscribe
// serializer emits neither, so exports get it injected — verified necessary for
// round-trip import.
const ROSTER_SCHEMA_XMLNS = 'http://www.battlescribe.net/schema/rosterSchema';

const ref = (id, rawName) => ({
  id: id ?? null,
  raw_name: rawName ?? id ?? '',
  resolved: !!id,
  candidates: [],
});

// --- v3 army state -> canonical Roster ---------------------------------------

// Enhancements: the roster model carries at most one enhancement per unit, but
// the app tracks them per detachment. The yellowscribe serializer does not emit
// enhancements at all (the TTS format carries datasheet data only), so unit
// enhancements stay null here; see the ticket notes for the NR-JSON caveat.
export function armyToRoster(army, data) {
  const mod = loadedModule();
  const ordinalCount = {};
  const units = (army.units || []).map((u) => {
    ordinalCount[u.unitId] = (ordinalCount[u.unitId] || 0) + 1;
    const counts = new Map(Object.entries(u.wargear || {}));
    const view = u.unitId ? mod.getUnitView(army.faction, u.unitId) : null;
    const points = view ? mod.unitPoints(view, u.modelCount, ordinalCount[u.unitId], counts) : null;
    return {
      ref: ref(u.unitId, u.unitName),
      model_count: u.modelCount,
      points,
      is_warlord: false,
      enhancement: null,
      enhancement_points: null,
      wargear: [...counts.entries()]
        .filter(([, count]) => count > 0)
        .map(([id, count]) => ({ ref: ref(id, id), count })),
      leader_attachment: null,
    };
  });
  const detachments = (army.detachments || []).map((d) => ({
    ref: ref(d.detachmentId, d.name),
    dp_cost: data?.detachments?.find((x) => x.id === d.detachmentId)?.dpCost ?? 0,
  }));
  const dpSpent = detachments.reduce((s, d) => s + d.dp_cost, 0);
  const unitTotal = units.reduce((s, u) => s + (u.points ?? 0), 0);
  const enhTotal = (army.detachments || []).reduce((s, d) => {
    const detData = data?.detachments?.find((x) => x.id === d.detachmentId);
    return s + (d.enhancementIds || []).reduce((s2, id) => s2 + (detData?.enhancements?.find((e) => e.id === id)?.pts || 0), 0);
  }, 0);
  return {
    name: army.name || '',
    source: { format: 'roster-json', generated_by: null },
    faction_id: army.faction,
    detachments,
    battle_size: BATTLE_SIZE_FOR[army.pointLimit] ?? null,
    force_disposition: null,
    points: {
      declared_limit: army.pointLimit,
      detachment_cap: getDpBudget(army.pointLimit),
      total_reported: unitTotal + enhTotal,
      total_computed: unitTotal + enhTotal,
    },
    units,
    game_version: mod.getGameVersion(army.faction),
    diagnostics: {
      resolved_units: units.filter((u) => u.ref.resolved).length,
      unresolved_units: units.filter((u) => !u.ref.resolved).length,
      resolved_weapons: 0,
      unresolved_weapons: 0,
      warnings: [],
    },
  };
}

// --- canonical Roster -> v3 army state ---------------------------------------

export function rosterToArmy(roster) {
  const mod = loadedModule();
  const detachments = (roster.detachments || [])
    .filter((d) => d.ref?.id)
    .map((d) => ({ detachmentId: d.ref.id, name: d.ref.raw_name, enhancementIds: [] }));
  const detById = new Map(detachments.map((d) => [d.detachmentId, d]));

  const units = (roster.units || []).map((u) => {
    const wargear = {};
    for (const w of u.wargear || []) {
      if (!w.count) continue;
      // Unresolved wargear keeps its raw name (prices 0, shown in the list).
      const key = w.ref?.id ?? w.ref?.raw_name;
      if (key) wargear[key] = (wargear[key] || 0) + w.count;
    }
    return {
      id: crypto.randomUUID(),
      unitId: u.ref?.id ?? null,
      unitName: u.ref?.raw_name || u.ref?.id || 'Unknown unit',
      modelCount: u.model_count,
      wargear,
    };
  });

  // Enhancements ride on roster units; map each back onto its detachment.
  for (const u of roster.units || []) {
    const enhId = u.enhancement?.id;
    if (!enhId) continue;
    const detId = mod.getEnhancementDetachment(enhId);
    if (detId && detById.has(detId)) detById.get(detId).enhancementIds.push(enhId);
  }

  // Rosters may list only changed wargear; complete each unit's loadout (v3).
  return mod.migrateArmyLoadouts({
    version: 2,
    name: roster.name || 'Imported Army',
    faction: roster.faction_id,
    pointLimit: POINTS_FOR_BATTLE_SIZE[roster.battle_size] ?? roster.points?.declared_limit ?? 2000,
    detachments,
    units,
  });
}

// --- file import ---------------------------------------------------------------

// .ros/.rosz bytes or .ros text -> resolved roster. Throws with the adapter's
// diagnostics when nothing recognises the payload.
export function importRosterFile(input) {
  const mod = loadedModule();
  const result = mod.importBattleScribe(input, { dataset: mod.dataset });
  if (!result.ok) {
    throw new Error(result.message || `unrecognised roster (${result.reason})`);
  }
  return { roster: result.roster, diagnostics: result.roster.diagnostics };
}

// .json text (NewRecruit JSON / ListForge / GW app / roster JSON) -> roster.
export function importRosterJson(text) {
  const mod = loadedModule();
  const result = mod.tryImportRoster(text, mod.dataset);
  if (!result.ok) {
    throw new Error(result.message || 'unrecognised roster JSON');
  }
  return { roster: result.roster, diagnostics: result.roster.diagnostics };
}

// --- .rosz export ---------------------------------------------------------------

// v3 army -> .rosz bytes (zipped YellowScribe-compatible .ros). The rosterSchema
// xmlns is injected so the file round-trips through importBattleScribe.
export function armyToRosz(army, data) {
  const mod = loadedModule();
  const roster = armyToRoster(army, data);
  let ros = mod.exportRoster(roster, 'yellowscribe', mod.dataset);
  if (!/xmlns=/.test(ros.slice(0, 400))) {
    ros = ros.replace('<roster ', `<roster xmlns="${ROSTER_SCHEMA_XMLNS}" `);
  }
  return zipSync({ 'army.ros': new TextEncoder().encode(ros) });
}

// Exported .ros text (for the YellowScribe relay code flow).
export function armyToRos(army, data) {
  const mod = loadedModule();
  const roster = armyToRoster(army, data);
  let ros = mod.exportRoster(roster, 'yellowscribe', mod.dataset);
  if (!/xmlns=/.test(ros.slice(0, 400))) {
    ros = ros.replace('<roster ', `<roster xmlns="${ROSTER_SCHEMA_XMLNS}" `);
  }
  return ros;
}

// Phase 2 relay: upload the .rosz, get an 8-hex TTS code (user-deployed relay).
export async function getYellowScribeCode(army, data) {
  const res = await fetch(`${PROXY}/code`, { method: 'POST', body: armyToRosz(army, data) });
  if (!res.ok) throw new Error(`yellowscribe relay failed (${res.status})`);
  const { code } = await res.json();
  if (!code) throw new Error('relay returned no code');
  return code;
}