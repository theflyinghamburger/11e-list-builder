// Self-check for the 40kdc-data adapter (src/data/40kdc.js).
// Run: node scripts/test-40kdc.js
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import {
  getFactionKeys, resolveFactionKey, getData, getRules, getDatasheets,
  resolveUnit, resolveDetachment, resolveEnhancement, migrateLegacyArmy,
  unitPoints, LEGACY_FACTION_KEYS,
} from '../src/data/40kdc.js';

// 1. Faction inventory + legacy key map
const keys = getFactionKeys();
assert.equal(keys.length, 36, `expected 36 factions, got ${keys.length}`);
assert.ok(keys.includes('adeptus-astartes') && keys.includes('agents-of-the-imperium'));
assert.deepEqual(Object.entries(LEGACY_FACTION_KEYS).map(([k, v]) => [k, resolveFactionKey(k)]),
  Object.entries(LEGACY_FACTION_KEYS).map(([k, v]) => [k, v]));
assert.equal(resolveFactionKey('space-marines'), 'adeptus-astartes');
assert.equal(resolveFactionKey('adeptus-mechanicus'), 'adeptus-mechanicus'); // passthrough

// 2. Legacy key resolves to the same faction data
assert.deepEqual(getData('space-marines'), getData('adeptus-astartes'));

// 3. Legacy-compatible shape for a real faction
const admech = getData('adeptus-mechanicus');
assert.ok(admech.detachments.length > 0, 'admech has detachments');
const det0 = admech.detachments[0];
assert.equal(typeof det0.dpCost, 'number');
assert.ok(det0.enhancements.every((e) => typeof e.pts === 'number' && e.name));
assert.ok(admech.units.length > 0, 'admech has units');
const pricedUnits = admech.units.filter((u) => u.modelOptions.length > 0);
assert.ok(pricedUnits.length > 0);
const tieredUnit = admech.units.find((u) => u.tiered);
if (tieredUnit) {
  assert.ok(tieredUnit.tiered.split >= 1, 'tiered split >= 1');
  assert.ok(tieredUnit.tiered.primary.length > 0 && tieredUnit.tiered.secondary.length > 0);
}
const wgUnit = admech.units.find((u) => u.wargearOptions.length > 0);
if (wgUnit) {
  assert.ok(wgUnit.wargearOptions.every((w) => w.name && typeof w.costPerModel === 'number'));
}

// 4. Faction-scoped lookup: same unit name, different factions, different prices
const ffWe = resolveUnit('world-eaters', 'Forgefiend');
assert.ok(ffWe, 'Forgefiend resolves in world-eaters');
assert.equal(unitPoints(ffWe, 1, 1), 140, 'world-eaters Forgefiend 1st copy');
assert.equal(unitPoints(ffWe, 1, 3), 155, 'world-eaters Forgefiend 3rd+ copy');
const ffCs = resolveUnit('chaos-space-marines', 'Forgefiend');
assert.ok(ffCs, 'chaos-space-marines Forgefiend resolves');
// NOTE: unit ids are faction-scoped, not global — both copies are id "forgefiend";
// what differs is the record (prices), which is what faction scoping must guarantee.
assert.equal(unitPoints(ffCs, 1, 1), 155, 'chaos-space-marines Forgefiend prices differently');

// 5. Rules: describer text for army rules, stratagems, enhancements
const rules = await getRules('world-eaters');
assert.ok(rules.armyRules.length > 0, 'world-eaters has army rules');
assert.ok(rules.armyRules.every((r) => r.name && r.text.length > 0), 'army rules have generated text');
const bw = rules.detachments['Berzerker Warband'];
assert.ok(bw, 'Berzerker Warband rules present');
assert.ok(bw.stratagems.length > 0, 'Berzerker Warband has stratagems');
assert.ok(bw.stratagems.every((s) => typeof s.cp === 'number' && s.name), 'stratagems have CP + name');
const stratWithText = bw.stratagems.filter((s) => s.text.length > 0);
assert.ok(stratWithText.length > 0, 'at least one stratagem has generated text');
assert.ok(bw.enhancements.length > 0, 'Berzerker Warband has enhancements');
assert.equal(rules.source, null, 'no Wahapedia source link');

// 6. Datasheets: characteristics + weapon profiles
const sheets = await getDatasheets('adeptus-mechanicus');
const sheetNames = Object.keys(sheets);
assert.ok(sheetNames.length > 0);
const anySheet = sheets[sheetNames[0]];
assert.ok(anySheet.keywords.length > 0, 'datasheet has keywords');
const sheetWithChars = Object.values(sheets).find((s) => s.characteristics?.M != null);
assert.ok(sheetWithChars, 'at least one datasheet has a stat line');
assert.ok(sheetWithChars.characteristics.SV, 'stat line has SV');
const sheetWithWeapons = Object.values(sheets).find((s) => s.profiles?.length > 0);
assert.ok(sheetWithWeapons, 'at least one datasheet has weapon profiles');
const anyProfile = sheetWithWeapons.profiles[0];
assert.ok(anyProfile.headers.length > 0 && anyProfile.rows.length > 0, 'profile table has headers + rows');

// 7. Leader/support inversion vs the old MFM-scraped data (oracle comparison)
const oldAdmech = JSON.parse(readFileSync(new URL('../src/data/adeptus-mechanicus.json', import.meta.url), 'utf8'));
const oldPairs = [];
for (const u of oldAdmech.units) {
  for (const t of [...(u.leaderOf || []), ...(u.supportFor || [])]) oldPairs.push(`${u.name} -> ${t}`);
}
const newUnits = getData('adeptus-mechanicus').units;
let covered = 0;
for (const u of oldAdmech.units) {
  const nu = newUnits.find((x) => x.name === u.name);
  if (!nu) continue;
  const targets = new Set([...nu.leaderOf, ...nu.supportFor]);
  for (const t of [...(u.leaderOf || []), ...(u.supportFor || [])]) {
    if (targets.has(t)) covered += 1;
  }
}
console.log(`leader/support oracle: ${covered}/${oldPairs.length} old pairs present in 40kdc attachments`);
assert.ok(covered > 0, 'adapter leader/support data is non-empty');

// 8. Legacy army migration (old faction keys, UPPERCASE detachment names)
const legacyArmy = {
  name: 'Test', faction: 'space-marines', pointLimit: 2000,
  detachments: [{ name: 'GLADIUS TASK FORCE', enhancements: [] }],
  units: [{ id: 'u1', unitName: 'Intercessor Squad', modelCount: 10, wargear: {} }],
};
const migrated = migrateLegacyArmy(legacyArmy);
assert.equal(migrated.faction, 'adeptus-astartes');
const gladius = resolveDetachment('adeptus-astartes', 'GLADIUS TASK FORCE');
assert.ok(gladius, 'UPPERCASE detachment name resolves');
assert.equal(migrated.detachments[0].detachmentId, gladius.id);
const intercessors = resolveUnit('adeptus-astartes', 'Intercessor Squad');
assert.ok(intercessors);
assert.equal(migrated.units[0].unitId, intercessors.id);
assert.deepEqual(migrated.migrationWarnings, [], 'no migration warnings');

// 9. Enhancement resolution is detachment-scoped
const enh = resolveEnhancement('world-eaters', 'Berzerker Glaive', 'berzerker-warband');
assert.ok(enh && enh.id, 'enhancement resolves within its detachment');

// 10. Chapter roster rule (pinned by conformance/roster_validation cases):
// - chapter reprint replaces the generic of the same name
// - excluded_faction_keywords bar units (Librarian for Black Templars)
// - the parent army keeps generics and rejects chapter-locked records
const bt = getData('black-templars');
const btRepulsor = bt.units.find((u) => u.name === 'Repulsor');
assert.ok(btRepulsor, 'BT roster has Repulsor');
assert.equal(btRepulsor.unitId, 'repulsor-black-templars', 'BT fields the chapter reprint');
assert.ok(bt.units.some((u) => u.name === 'High Marshal Helbrecht'), 'BT has chapter-exclusive units');
assert.ok(!bt.units.some((u) => u.name === 'Librarian'), 'Librarian is excluded from BT');
assert.ok(bt.units.some((u) => u.name === 'Intercessor Squad'), 'BT fields generics without a reprint');
const sm = getData('adeptus-astartes');
assert.ok(sm.units.some((u) => u.name === 'Librarian'), 'generic SM army has Librarian');
assert.ok(!sm.units.some((u) => u.name === 'High Marshal Helbrecht'), 'generic SM army rejects chapter-locked units');
assert.ok(!sm.units.some((u) => u.unitId === 'repulsor-black-templars'), 'generic SM army rejects chapter reprints');
assert.equal(sm.units.find((u) => u.name === 'Repulsor').unitId, 'repulsor', 'generic army fields the generic Repulsor');

console.log('40kdc adapter: all checks passed');