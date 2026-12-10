// Adapter over @alpaca-software/40kdc-data — the app's single data source.
//
// Upstream stores no GW rules prose (IP policy): rules/enhancement/stratagem
// text is generated English from the Ability-DSL describer. Pricing is the
// package's canonical tier maths (baseUnitPoints + wargearPoints).
//
// Access shapes (verified against package v1.5.5):
// - Collections throw on faction-less get() for ids shared across factions
//   (e.g. Forgefiend); scope every lookup by faction.
// - Unit views expose prototype getters (id/name/faction/points/weapons/
//   abilities/keywords/role) plus .raw; detachment/enhancement/stratagem
//   views are flat.
// - dataset.leaderAttachments: [{leader_id, eligible_bodyguard_ids}].
// - dataset.unitCompositions: array keyed by unit_id.

import {
  dataset, units, factions, detachments, enhancements, stratagems,
  weapons, wargear, abilities,
  baseUnitPoints, wargearPoints, checkRoster,
  importBattleScribe, tryImportRoster, exportRoster,
} from '@alpaca-software/40kdc-data';
import { normName } from '../utils/costs.js';

// Re-exported so main-bundle code (validate.js, roster.js) reaches the package
// through the lazy chunk instead of statically importing it — a static import
// here would collapse the dataset chunk back into the main bundle.
export { dataset, checkRoster, importBattleScribe, tryImportRoster, exportRoster };

// Repo faction key → 40kdc faction id (saved armies may still carry old keys).
export const LEGACY_FACTION_KEYS = {
  'space-marines': 'adeptus-astartes',
  'imperial-agents': 'agents-of-the-imperium',
  'titan-legions': 'adeptus-titanicus',
  'chaos-titan-legions': 'titanicus-traitoris',
};

export function resolveFactionKey(key) {
  return LEGACY_FACTION_KEYS[key] ?? key;
}

export function getFactionKeys() {
  return [...factions].map((f) => f.id).sort();
}

export function getFactionMeta(key) {
  const f = factions.find(resolveFactionKey(key));
  return f ? { id: f.id, name: f.name } : null;
}

const rawOf = (o) => o?.raw ?? o;

// --- faction-scoped views (cached) -----------------------------------------

const factionCache = new Map();

const rawKeywords = (faction) => rawOf(faction)?.keywords ?? [];

// Army roster rule, pinned by conformance/roster_validation cases:
// - A faction with its own units lists them.
// - A child faction (chapter of adeptus-astartes) lists the parent's records:
//   chapter reprints (unit faction_keywords ∩ chapter keyword) replace the
//   generic datasheet of the same name; generics without a reprint remain;
//   records excluded via excluded_faction_keywords are barred; other chapters'
//   units are out.
// - A parentless faction that has children (adeptus-astartes) excludes
//   chapter-locked records (faction_keywords beyond its own that name a child).
function rosterUnits(scope) {
  if (scope.rosterUnits) return scope.rosterUnits;
  const { id, faction } = scope;
  const own = faction ? [...units].filter((u) => u.faction?.id === id) : [];
  let roster = own;
  if (faction) {
    const FK = rawKeywords(faction);
    const pid = rawOf(faction).parent_faction_id;
    const parent = pid ? factions.find(pid) ?? null : null;
    if (parent) {
      const PK = new Set(rawKeywords(parent));
      const chapterKw = FK.filter((k) => !PK.has(k));
      const excluded = (u) => (rawOf(u).excluded_faction_keywords ?? []).some((k) => FK.includes(k));
      const fkOf = (u) => rawOf(u).faction_keywords ?? [];
      const parentUnits = [...units].filter((u) => u.faction?.id === parent.id);
      const reprints = parentUnits.filter((u) => !excluded(u) && fkOf(u).some((k) => chapterKw.includes(k)));
      const reprintNames = new Set(reprints.map((u) => u.name));
      const generics = parentUnits.filter(
        (u) => !excluded(u) && fkOf(u).every((k) => PK.has(k)) && !reprintNames.has(u.name),
      );
      roster = [...own, ...reprints, ...generics];
    } else {
      // Parentless faction with children: bar chapter-locked records.
      const children = [...factions].filter((f) => rawOf(f).parent_faction_id === id);
      const childKw = new Set(
        children.flatMap((c) => rawKeywords(c).filter((k) => !FK.includes(k))),
      );
      if (childKw.size > 0) {
        roster = own.filter((u) => {
          const extra = (rawOf(u).faction_keywords ?? []).filter((k) => !FK.includes(k));
          return !extra.some((k) => childKw.has(k));
        });
      }
    }
  }
  scope.rosterUnits = roster;
  return roster;
}

function factionScope(key) {
  const id = resolveFactionKey(key);
  if (factionCache.has(id)) return factionCache.get(id);
  const faction = factions.find(id) ?? null;
  const factionUnits = faction ? [...units].filter((u) => u.faction?.id === id) : [];
  const factionDets = faction ? [...detachments].filter((d) => d.faction_id === id) : [];
  const detIds = new Set(factionDets.map((d) => d.id));
  const factionEnh = faction ? [...enhancements].filter((e) => detIds.has(e.detachment_id)) : [];
  const factionStrat = faction ? [...stratagems].filter((s) => detIds.has(s.detachment_id)) : [];
  const scope = { id, faction, factionUnits, factionDets, factionEnh, factionStrat, rosterUnits: null };
  factionCache.set(id, scope);
  return scope;
}

// --- leader/support attachment inversion ------------------------------------

let attachmentIndexCache = null;

function attachmentIndex() {
  if (attachmentIndexCache) return attachmentIndexCache;
  const names = new Map(); // unitId → name (first registration wins)
  for (const u of units) names.set(u.id, u.name);
  const leaderOf = new Map(); // leaderId → Set<bodyguard name>
  const supportFor = new Map(); // bodyguardId → Set<leader name>
  for (const a of dataset.leaderAttachments ?? []) {
    for (const bg of a.eligible_bodyguard_ids ?? []) {
      if (!names.has(a.leader_id) || !names.has(bg)) continue;
      if (!leaderOf.has(a.leader_id)) leaderOf.set(a.leader_id, new Set());
      leaderOf.get(a.leader_id).add(names.get(bg));
      if (!supportFor.has(bg)) supportFor.set(bg, new Set());
      supportFor.get(bg).add(names.get(a.leader_id));
    }
  }
  attachmentIndexCache = { names, leaderOf, supportFor };
  return attachmentIndexCache;
}

// --- legacy-compatible faction shape (getData) -------------------------------

function dedupeByCount(tiers) {
  const byCount = new Map();
  for (const t of tiers) if (!byCount.has(t.models)) byCount.set(t.models, { count: t.models, cost: t.cost });
  return [...byCount.values()];
}

function itemName(itemId, factionId) {
  try {
    const w = factionId ? weapons.getInFaction(itemId, factionId) : weapons.get(itemId);
    if (w?.name) return w.name;
  } catch { /* ambiguous or missing */ }
  try {
    const g = wargear.get(itemId);
    if (g?.name) return g.name;
  } catch {
    try {
      const g = wargear.getAny?.(itemId);
      if (g?.name) return g.name;
    } catch { /* unknown */ }
  }
  return itemId;
}

function unitLegacy(u) {
  // The unit view exposes points/weapons/etc. as getters but NOT wargear_costs;
  // read the raw record for pricing fields.
  const raw = rawOf(u);
  const points = (raw.points ?? []).filter((t) => t.models != null && t.cost != null);
  const firstBand = points.filter((t) => t.unit_count_min == null || t.unit_count_min <= 1);
  const out = {
    name: u.name,
    unitId: u.id,
    keywords: raw.keywords ?? [],
    modelOptions: dedupeByCount(firstBand),
    wargearOptions: (raw.wargear_costs ?? []).map((wc) => ({
      itemId: wc.item_id,
      name: itemName(wc.item_id, u.faction?.id),
      costPerModel: wc.cost,
    })),
  };
  const secondMin = Math.min(
    ...points.filter((t) => t.unit_count_min != null && t.unit_count_min > 1).map((t) => t.unit_count_min),
    Infinity,
  );
  if (Number.isFinite(secondMin) && firstBand.length > 0) {
    out.tiered = {
      split: secondMin - 1,
      primary: dedupeByCount(firstBand),
      secondary: dedupeByCount(points.filter((t) => (t.unit_count_min ?? 1) >= secondMin)),
    };
  }
  return out;
}

export function getData(key) {
  const scope = factionScope(key);
  if (!scope.faction) return undefined;
  const { leaderOf, supportFor } = attachmentIndex();
  const enhByDet = new Map();
  for (const e of scope.factionEnh) {
    if (!enhByDet.has(e.detachment_id)) enhByDet.set(e.detachment_id, []);
    enhByDet.get(e.detachment_id).push({ name: e.name, pts: e.cost ?? 0, id: e.id });
  }
  return {
    id: scope.id,
    name: scope.faction.name,
    detachments: scope.factionDets.map((d) => ({
      name: d.name,
      id: d.id,
      dpCost: d.detachment_points ?? 0,
      enhancements: enhByDet.get(d.id) ?? [],
    })),
    units: rosterUnits(scope).map((u) => {
      const legacy = unitLegacy(u);
      legacy.leaderOf = [...(leaderOf.get(u.id) ?? [])];
      legacy.supportFor = [...(supportFor.get(u.id) ?? [])];
      return legacy;
    }),
  };
}

// --- pricing (package-native) -----------------------------------------------

// unit: unit view (or raw record); wargearCounts: Map<itemId, copies>.
export function unitPoints(unit, modelCount, ordinal = 1, wargearCounts = new Map()) {
  const raw = rawOf(unit);
  return baseUnitPoints(raw, modelCount, ordinal) + wargearPoints(raw, wargearCounts);
}

// --- lenient resolution (imports, migration) ---------------------------------

function matchLoose(records, name, nameOf, loose = true) {
  const n = normName(name);
  const hit =
    records.find((r) => r.id === name || nameOf(r) === name) ??
    records.find((r) => normName(nameOf(r)) === n);
  if (hit || !loose) return hit ?? null;
  return (
    records.find((r) => {
      const rn = normName(nameOf(r));
      return rn.includes(n) || n.includes(rn);
    }) ?? null
  );
}

export function resolveUnit(factionKey, nameOrId, loose = true) {
  return matchLoose(rosterUnits(factionScope(factionKey)), nameOrId, (u) => u.name, loose);
}

// Exact-id lookup within the army roster (no leniency) — for pricing v2
// state entries that already carry unitIds.
export function getUnitView(factionKey, unitId) {
  if (!unitId) return null;
  return rosterUnits(factionScope(factionKey)).find((u) => u.id === unitId) ?? null;
}

// The package loadout view for a unit (base/bounds/check/candidates). The 11e
// dataset currently carries no loadout rules for any unit (source is
// 'wargear-options' everywhere, base/candidates empty), so callers must treat
// every result as possibly empty and fall back gracefully.
export function getLoadoutView(factionKey, unitId) {
  const view = getUnitView(factionKey, unitId);
  if (!view) return null;
  return dataset.loadoutOf(view);
}

// Detachment an enhancement id belongs to (roster imports map unit enhancements
// back onto the selected detachments). Enhancement ids carry a faction suffix
// and are unique across the dataset; fall back to a scan if get() is ambiguous.
export function getEnhancementDetachment(enhancementId) {
  try {
    return enhancements.get(enhancementId)?.detachment_id ?? null;
  } catch {
    return [...enhancements].find((e) => e.id === enhancementId)?.detachment_id ?? null;
  }
}

// Edition/dataslate stamp for exported rosters, from the faction record.
export function getGameVersion(factionKey) {
  const f = factions.find(resolveFactionKey(factionKey));
  return rawOf(f)?.game_version ?? { edition: '11th', dataslate: null };
}

export function resolveDetachment(factionKey, name, loose = true) {
  return matchLoose(factionScope(factionKey).factionDets, name, (d) => d.name, loose);
}

export function resolveEnhancement(factionKey, name, detachmentId = null, loose = true) {
  const scope = factionScope(factionKey);
  const pool = detachmentId
    ? scope.factionEnh.filter((e) => e.detachment_id === detachmentId)
    : scope.factionEnh;
  return matchLoose(pool, name, (e) => e.name, loose);
}

// --- legacy army migration ----------------------------------------------------

// Old state shape: { faction, units: [{unitName, wargear: {name: count}}],
// detachments: [{name, enhancements: [names]}] } → canonical faction ids,
// resolved unit/detachment/enhancement ids, unresolved refs kept by name with
// warnings collected. Used by the autosave migration (ticket 2) and the
// ID-based state (ticket 3).
export function migrateLegacyArmy(saved) {
  if (!saved) return saved;
  const faction = resolveFactionKey(saved.faction);
  const warnings = [];
  const units = (saved.units ?? []).map((u) => {
    // Strict matching only: a substring misresolution would silently price the
    // wrong datasheet. Unresolved units keep their old name + a warning.
    const unit = resolveUnit(faction, u.unitName, false);
    if (!unit) warnings.push(`unit not found: ${u.unitName}`);
    return {
      id: u.id,
      unitId: unit?.id ?? null,
      unitName: unit?.name ?? u.unitName,
      modelCount: u.modelCount,
      wargear: mapWargearIds(faction, unit, u.wargear, warnings),
    };
  });
  const detachments = (saved.detachments ?? []).map((d) => {
    const det = resolveDetachment(faction, d.name, false);
    if (!det) warnings.push(`detachment not found: ${d.name}`);
    const enhancementIds = (d.enhancements ?? []).map((en) => {
      const e = resolveEnhancement(faction, en, det?.id, false);
      if (!e) warnings.push(`enhancement not found: ${en}`);
      return e?.id ?? null;
    });
    return { detachmentId: det?.id ?? null, name: det?.name ?? d.name, enhancementIds };
  });
  return { ...saved, faction, units, detachments, migrationWarnings: warnings };
}

function mapWargearIds(faction, unit, wargear, warnings) {
  const out = {};
  if (!unit || !wargear) return out;
  const costs = rawOf(unit).wargear_costs ?? [];
  for (const [name, count] of Object.entries(wargear)) {
    if (!count) continue;
    const wc = costs.find((w) => normName(itemName(w.item_id, faction)) === normName(name));
    if (wc) out[wc.item_id] = count;
    else {
      out[name] = count; // unresolvable: kept by name, priced 0 downstream
      warnings.push(`wargear not priced: ${unit.name}: ${name}`);
    }
  }
  return out;
}

// --- rules (Ability-DSL describer text) ---------------------------------------

function safeAbility(id) {
  try {
    const ab = abilities.get(id);
    if (!ab) return null;
    let text = '';
    try { text = ab.describe?.() ?? ''; } catch { /* describer gap */ }
    return { name: ab.name, text };
  } catch { return null; }
}

function ruleBlocks(ids) {
  return (ids ?? [])
    .map((id) => {
      const ab = safeAbility(id);
      return ab ? { name: ab.name, text: ab.text } : { name: id, text: '' };
    })
    .filter((r) => r.name || r.text);
}

// Legacy-compatible rules shape (App/DetachmentSelector/PrintSheet consume it).
export async function getRules(key) {
  const scope = factionScope(key);
  if (!scope.faction) return { armyRules: [], detachments: {}, source: null };
  const detachments = {};
  for (const d of scope.factionDets) {
    const ruleIds = d.detachment_rule_ids ?? (d.detachment_rule_id ? [d.detachment_rule_id] : []);
    detachments[d.name] = {
      rules: ruleBlocks(ruleIds),
      stratagems: scope.factionStrat
        .filter((s) => s.detachment_id === d.id)
        .map((s) => ({
          name: s.name,
          kind: s.category,
          cp: s.cp_cost,
          text: safeAbility(s.ability_id)?.text ?? '',
        })),
      errata: [],
      enhancements: scope.factionEnh
        .filter((e) => e.detachment_id === d.id)
        .map((e) => ({ name: e.name, text: safeAbility(e.ability_id)?.text ?? '' })),
    };
  }
  return {
    armyRules: ruleBlocks(rawOf(scope.faction).faction_rule_ids),
    detachments,
    source: null, // no Wahapedia link — data is 40kdc
  };
}

// --- datasheets (unit profiles + weapons + abilities) -------------------------

const compositionCache = new Map(); // unitId → composition record

function compositionFor(unitId) {
  if (!compositionCache.has(unitId)) {
    compositionCache.set(unitId, dataset.unitCompositions.find((c) => c.unit_id === unitId) ?? null);
  }
  return compositionCache.get(unitId);
}

function fmtInches(v) { return v == null ? null : `${v}"`; }
function fmtPlus(v) { return v == null ? null : `${v}+`; }

function weaponRows(u, factionId) {
  const ranged = [];
  const melee = [];
  const seen = new Set();
  for (const w of u.weapons ?? []) {
    if (seen.has(w.id)) continue;
    seen.add(w.id);
    for (const prof of w.profiles ?? []) {
      const stats = prof.stats ?? {};
      if ((w.type ?? (prof.range != null ? 'ranged' : 'melee')) === 'melee') {
        melee.push({ name: w.name, a: stats.A, ws: stats.WS, s: stats.S, ap: stats.AP, d: stats.D });
      } else {
        ranged.push({ name: w.name, range: fmtInches(prof.range), a: stats.A, bs: stats.BS, s: stats.S, ap: stats.AP, d: stats.D });
      }
    }
  }
  const profiles = [];
  if (ranged.length) profiles.push({ title: 'RANGED WEAPONS', headers: ['RANGE', 'A', 'BS', 'S', 'AP', 'D'], rows: ranged });
  if (melee.length) profiles.push({ title: 'MELEE WEAPONS', headers: ['A', 'WS', 'S', 'AP', 'D'], rows: melee });
  return profiles;
}

function datasheetFor(u, factionId) {
  const { leaderOf, supportFor } = attachmentIndex();
  const p = u.profiles?.[0] ?? {};
  const characteristics = {};
  if (p.M != null) characteristics.M = fmtInches(p.M);
  if (p.T != null) characteristics.T = p.T;
  if (p.Sv != null) characteristics.SV = fmtPlus(p.Sv);
  if (p.W != null) characteristics.W = p.W;
  if (p.Ld != null) characteristics.LD = fmtPlus(p.Ld);
  if (p.OC != null) characteristics.OC = p.OC;
  if (p.invuln_sv != null) characteristics.INSV = fmtPlus(p.invuln_sv);

  const composition = compositionFor(u.id);
  const abilitiesList = (u.abilities ?? []).map((a) => {
    let text = '';
    try { text = a.describe?.() ?? ''; } catch { /* describer gap */ }
    return text ? `${a.name}: ${text}` : a.name;
  });

  const sheet = {
    keywords: u.keywords ?? [],
    factionKeywords: rawOf(u).faction_keywords ?? [],
    abilities: abilitiesList,
    ledBy: [...(leaderOf.get(u.id) ?? [])],
    supportedBy: [...(supportFor.get(u.id) ?? [])],
  };
  if (Object.keys(characteristics).length) sheet.characteristics = characteristics;
  const profiles = weaponRows(u, factionId);
  if (profiles.length) sheet.profiles = profiles;
  if (composition?.models?.length) {
    sheet.composition = composition.models.map((m) =>
      m.min === m.max ? `${m.min} × ${m.name}` : `${m.min}-${m.max} × ${m.name}`
    );
  }
  const wargearNames = (rawOf(u).wargear_costs ?? []).map((wc) => itemName(wc.item_id, factionId));
  if (wargearNames.length) sheet.wargear = wargearNames;
  return sheet;
}

// Legacy-compatible datasheet map, keyed by UPPERCASE unit name.
export async function getDatasheets(key) {
  const scope = factionScope(key);
  const out = {};
  for (const u of rosterUnits(scope)) out[u.name.toUpperCase()] = datasheetFor(u, scope.id);
  return out;
}