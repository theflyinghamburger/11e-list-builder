// Roster pipeline over the 40kdc package: v4 army state <-> canonical Roster,
// file import (.ros/.rosz/.json) and .rosz export (YellowScribe-compatible .ros,
// zipped). All package access goes through the lazy facade so the dataset stays
// in its own chunk.
import { zipSync } from 'fflate';
import { loadedModule } from '../data/index.js';
import { getDpBudget } from './dpBudget.js';
import { assignedEnhancements, getEnhancementPoints } from './costs.js';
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

// --- v4 army state -> canonical Roster ---------------------------------------

// Enhancements ride on their bearer (state v4), as in the roster model. The
// yellowscribe serializer does not emit them (the TTS format carries
// datasheet data only); roster JSON does.
export function armyToRoster(army, data) {
  const mod = loadedModule();
  const ordinalCount = {};
  const enh = new Map(assignedEnhancements(data, army).map((e) => [e.id, e]));
  const enhName = (id) => enh.get(id)?.name ?? id;
  const enhPts = (id) => enh.get(id)?.pts ?? null;
  const units = (army.units || []).map((u) => {
    ordinalCount[u.unitId] = (ordinalCount[u.unitId] || 0) + 1;
    const counts = new Map(Object.entries(u.wargear || {}));
    const view = u.unitId ? mod.getUnitView(army.faction, u.unitId) : null;
    const points = view ? mod.unitPoints(view, u.modelCount, ordinalCount[u.unitId], counts) : null;
    return {
      ref: ref(u.unitId, u.unitName),
      model_count: u.modelCount,
      points,
      is_warlord: !!u.id && u.id === army.warlordId,
      enhancement: u.enhancementId ? ref(u.enhancementId, enhName(u.enhancementId)) : null,
      enhancement_points: u.enhancementId ? enhPts(u.enhancementId) : null,
      wargear: [...counts.entries()]
        .filter(([, count]) => count > 0)
        .map(([id, count]) => ({ ref: ref(id, id), count })),
      leader_attachment: mod.leaderAttachmentOf(army, u),
    };
  });
  const detachments = (army.detachments || []).map((d) => ({
    ref: ref(d.detachmentId, d.name),
    dp_cost: data?.detachments?.find((x) => x.id === d.detachmentId)?.dpCost ?? 0,
  }));
  const dpSpent = detachments.reduce((s, d) => s + d.dp_cost, 0);
  const unitTotal = units.reduce((s, u) => s + (u.points ?? 0), 0);
  const enhTotal = getEnhancementPoints(data, army);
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

// --- canonical Roster -> v4 army state ---------------------------------------

export function rosterToArmy(roster) {
  const mod = loadedModule();
  const detachments = (roster.detachments || [])
    .filter((d) => d.ref?.id)
    .map((d) => ({ detachmentId: d.ref.id, name: d.ref.raw_name }));
  const detIds = new Set(detachments.map((d) => d.detachmentId));

  const units = (roster.units || []).map((u) => {
    const wargear = {};
    for (const w of u.wargear || []) {
      if (!w.count) continue;
      // Unresolved wargear keeps its raw name (prices 0, shown in the list).
      const key = w.ref?.id ?? w.ref?.raw_name;
      if (key) wargear[key] = (wargear[key] || 0) + w.count;
    }
    // Enhancements stay on their bearer when their detachment is in the roster.
    const enhId = u.enhancement?.id;
    const enhancementId = enhId && detIds.has(mod.getEnhancementDetachment(enhId)) ? enhId : undefined;
    return {
      id: crypto.randomUUID(),
      unitId: u.ref?.id ?? null,
      unitName: u.ref?.raw_name || u.ref?.id || 'Unknown unit',
      modelCount: u.model_count,
      wargear,
      ...(enhancementId ? { enhancementId } : {}),
    };
  });

  // Attachments name the bodyguard datasheet; point each at an instance of it
  // — the first not already led, else the first.
  const led = new Set();
  (roster.units || []).forEach((u, i) => {
    const bgId = u.leader_attachment?.bodyguard_ref?.id;
    if (!bgId) return;
    const candidates = units.filter((x, j) => j !== i && x.unitId === bgId);
    const target = candidates.find((x) => !led.has(x.id)) ?? candidates[0];
    if (!target) return;
    led.add(target.id);
    units[i].attachedTo = target.id;
  });

  const warlord = units[(roster.units || []).findIndex((u) => u.is_warlord)];

  // Rosters may list only changed wargear; complete each unit's loadout.
  const army = mod.migrateArmyLoadouts({
    version: 2,
    name: roster.name || 'Imported Army',
    faction: roster.faction_id,
    pointLimit: POINTS_FOR_BATTLE_SIZE[roster.battle_size] ?? roster.points?.declared_limit ?? 2000,
    detachments,
    units,
    ...(warlord ? { warlordId: warlord.id } : {}),
  });
  return { ...army, version: 4 };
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

// v4 army -> .rosz bytes (zipped YellowScribe-compatible .ros). The rosterSchema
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