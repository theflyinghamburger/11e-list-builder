// YellowScribe/New Recruit interop tests — package-backed roster pipeline.
// Import: real NR .ros/.rosz/.json fixtures. Export: .ros/.rosz round-trip.
// Run: node scripts/test-yellowscribe.js
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { load } from '../src/data/index.js';
import { getData, migrateLegacyArmy } from '../src/data/40kdc.js';
import { getUnitPoints, getEnhancementPoints } from '../src/utils/costs.js';
import {
  armyToRoster, rosterToArmy, importRosterFile, importRosterJson,
  armyToRos, armyToRosz, BATTLE_SIZE_FOR,
} from '../src/utils/roster.js';
import { armyDataToArmy, factionKeyFromName, factionDisplayName, PROXY } from '../src/utils/yellowscribe.js';

await load(); // roster.js and costs.js price through the lazy facade

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url));

// 1. Faction name<->key maps
assert.equal(factionKeyFromName('Adeptus Mechanicus'), 'adeptus-mechanicus');
assert.equal(factionKeyFromName('Faction: Death Guard'), 'death-guard');
assert.equal(factionKeyFromName("Emperor's Children"), 'emperors-children');
assert.equal(factionKeyFromName("T'au Empire"), 'tau-empire');
assert.equal(factionKeyFromName('Eldar'), 'aeldari');
assert.equal(factionDisplayName('leagues-of-votann'), 'Leagues Of Votann');

// 2. armyDataToArmy: live 11e stored shape (verified against yellowscribe.link)
const stored = {
  edition: '11e',
  order: ['bff', 'aaa'],
  armyData: {
    bff: { name: 'Boys', factionKeywords: ['Orks'], models: { totalNumberOfModels: 5, models: {} } },
    aaa: { name: 'Warboss', factionKeywords: ['Orks'], models: { totalNumberOfModels: 1, models: {} } },
  },
};
const fromStored = armyDataToArmy(stored);
assert.equal(fromStored.name, 'Imported Army');
assert.equal(fromStored.faction, 'orks');
assert.deepEqual(fromStored.units.map((u) => [u.unitName, u.modelCount]), [['Boys', 5], ['Warboss', 1]]);

// 2b. edition guard + plain-array fallback
assert.throws(() => armyDataToArmy({ edition: '10e', armyData: {} }), /10e/);
const fallback = armyDataToArmy({ armyData: [
  { name: 'A', factionKeywords: ['Necrons'], models: 5 },
  { name: 'B', factionKeywords: ['Necrons'], models: 3 },
]});
assert.deepEqual(fallback.units.map((u) => [u.unitName, u.modelCount]), [['A', 5], ['B', 3]]);
assert.equal(fallback.faction, 'necrons');

// 3. PROXY starts empty (code buttons hidden)
assert.equal(PROXY, '');

// 4. Migration maps case-drifted NR wargear names to item ids; package pricing applies surcharges.
const mSku = migrateLegacyArmy({
  faction: 'adeptus-mechanicus',
  units: [{ id: 'x', unitName: 'Skorpius Disintegrator', modelCount: 1, wargear: { 'Ferrumite cannon': 1 } }],
  detachments: [],
});
assert.deepEqual(mSku.migrationWarnings, [], 'case-drifted wargear resolves cleanly');
assert.equal(mSku.units[0].wargear['ferrumite-cannon'], 1, 'wargear mapped to item id');
assert.equal(getUnitPoints('adeptus-mechanicus', mSku.units[0].unitId, 1, 1, mSku.units[0].wargear), 180, '170 base + 10 surcharge');
assert.equal(getUnitPoints('adeptus-mechanicus', mSku.units[0].unitId, 1, 1, { 'ferrumite-cannon': 3 }), 200, 'count still multiplies');

// 5. Real New Recruit .ros fixture (chaos daemons, Blood Legion): bytes -> roster -> v2 army
const daemonsRoster = importRosterFile(fixture('daemons.ros')).roster;
assert.equal(daemonsRoster.battle_size, 'strike-force', 'battle size from Battle Size selection');
assert.ok(daemonsRoster.faction_id, 'faction resolved');
assert.ok(daemonsRoster.units.length > 0, 'units resolved');
assert.ok(daemonsRoster.diagnostics.unresolved_units === 0, 'all units resolved');
const daemonsArmy = rosterToArmy(daemonsRoster);
assert.equal(daemonsArmy.faction, daemonsRoster.faction_id);
assert.equal(daemonsArmy.pointLimit, 2000, 'strike-force -> 2000');
assert.ok(daemonsArmy.units.every((u) => u.unitId), 'units carry resolved ids');
assert.ok(daemonsArmy.units.every((u) => u.modelCount > 0), 'model counts carried');
// v2 army prices through the app's own costing path
const priceArmy = (a) => {
  const ord = {};
  let t = 0;
  for (const u of a.units) {
    ord[u.unitId] = (ord[u.unitId] || 0) + 1;
    t += getUnitPoints(a.faction, u.unitId, u.modelCount, ord[u.unitId], u.wargear);
  }
  return t + getEnhancementPoints(getData(a.faction), a);
};
assert.ok(priceArmy(daemonsArmy) > 0, 'imported army prices above zero');

// 6. Same file as .rosz zip: identical roster
const daemonsRosterZ = importRosterFile(fixture('daemons.rosz')).roster;
assert.equal(daemonsRosterZ.units.length, daemonsRoster.units.length, 'zip path yields same units');
assert.equal(daemonsRosterZ.faction_id, daemonsRoster.faction_id);

// 7. New Recruit JSON fixture (chaos knights, Houndpack): tryImportRoster path
const knightsRoster = importRosterJson(fixture('knights-nr.json').toString('utf8')).roster;
assert.ok(knightsRoster.faction_id, 'knights faction resolved');
assert.ok(knightsRoster.units.length >= 4, 'force-level models + units parsed');
const knightsArmy = rosterToArmy(knightsRoster);
assert.ok(knightsArmy.units.length >= 4);
assert.ok(knightsArmy.detachments.length >= 1, 'detachment resolved');

// 8. Export round-trip: v2 army -> .ros/.rosz -> importBattleScribe
// The yellowscribe serializer is datasheet-only (units + weapons; no
// detachments/enhancements — the TTS format carries neither), so the round
// trip preserves faction and unit roster, not detachment state.
const roundTrip = (army) => {
  const ros = armyToRos(army, getData(army.faction));
  assert.ok(ros.includes('xmlns="http://www.battlescribe.net/schema/rosterSchema"'), 'rosterSchema namespace injected');
  assert.ok(ros.includes('<forces>'), 'forces present');
  const bytes = armyToRosz(army, getData(army.faction));
  assert.equal(bytes[0], 0x50); assert.equal(bytes[1], 0x4b); // PK zip magic
  return importRosterFile(bytes).roster;
};
const rtDaemons = roundTrip(daemonsArmy);
assert.equal(rtDaemons.faction_id, daemonsArmy.faction, 'faction survives round-trip');
assert.ok(rtDaemons.units.length >= 1, 'units survive round-trip');
const rtKnights = roundTrip(knightsArmy);
assert.equal(rtKnights.faction_id, knightsArmy.faction);
assert.ok(rtKnights.units.length >= 1);

// 9. AdMech NR export shape: enhancements map back onto their detachment.
// Real NR exports carry generatedBy/xmlns; this fixture adds the namespace.
const nrXml = `<roster xmlns="http://www.battlescribe.net/schema/rosterSchema" name="NR Test" gameSystemId="sys-352e-adc2-7639-d610"><forces><force name="NR Test"><selections>` +
  `<selection type="upgrade" name="Battle Size"><selections><selection type="upgrade" name="Strike Force (2000 Point limit)" number="1" group="Battle Size" /></selections></selection>` +
  `<selection type="upgrade" name="Detachment"><selections><selection type="upgrade" name="Eradication Cohort" number="1" group="Detachments" /></selections></selection>` +
  `<selection type="upgrade" name="Force Disposition"><selections><selection type="upgrade" name="Purge the Foe" group="Force Disposition" /></selections></selection>` +
  `<selection type="model" name="Belisarius Cawl" number="1"><selections>` +
  `<selection type="upgrade" name="Warlord" number="1" />` +
  `<selection type="upgrade" name="Mechadendrite hive" number="1" group="Wargear" />` +
  `</selections></selection>` +
  `<selection type="model" name="Skitarii Marshal" number="1"><selections>` +
  `<selection type="upgrade" name="Omnissiah's Fury" number="1" group="Enhancements::Eradication Cohort Enhancements" />` +
  `<selection type="upgrade" name="Control stave" number="1" group="Wargear" />` +
  `</selections></selection>` +
  `<selection type="model" name="Tech-Priest Manipulus" number="1"><selections>` +
  `<selection type="upgrade" name="Belicosa-class Capacitor Vanes" number="1" group="Enhancements::Eradication Cohort Enhancements" />` +
  `</selections></selection>` +
  `<selection type="unit" name="Skitarii Rangers"><selections>` +
  `<selection type="model" name="Skitarii Ranger w/ galvanic rifle" number="10"><selections>` +
  `<selection type="upgrade" name="Close combat weapon" number="10" />` +
  `<selection type="upgrade" name="Galvanic rifle" number="10" group="Ranged weapon" />` +
  `</selections></selection>` +
  `</selections></selection>` +
  `<selection type="model" name="Skorpius Disintegrator" number="1"><selections>` +
  `<selection type="upgrade" name="Armoured hull" number="1" group="Wargear" />` +
  `<selection type="upgrade" name="Cognis heavy stubber" number="3" group="Wargear" />` +
  `<selection type="upgrade" name="Disruptor missile launcher" number="1" group="Wargear" />` +
  `<selection type="upgrade" name="Ferrumite cannon" number="1" group="Wargear::equipped with" />` +
  `</selections></selection>` +
  `</selections></force></forces></roster>`;
const nrRoster = importRosterFile(nrXml).roster;
assert.equal(nrRoster.faction_id, 'adeptus-mechanicus', 'faction resolved');
const nrArmy = rosterToArmy(nrRoster);
assert.equal(nrArmy.name, 'NR Test');
assert.equal(nrArmy.pointLimit, 2000, 'pointLimit from battle size');
assert.equal(nrArmy.detachments.length, 1, 'detachment resolved');
assert.equal(nrArmy.version, 4);
assert.equal(nrArmy.units.filter((u) => u.enhancementId).length, 2, 'both enhancements ride on their bearers');
const nrTotal = priceArmy(nrArmy);
assert.ok(nrTotal > 0, 'NR fixture prices above zero');
console.log(`NR fixture: ${nrArmy.units.length} units, detachment "${nrArmy.detachments[0].name}", ${nrTotal} pts under 40kdc pricing`);

// 10. Battle size map sanity
assert.deepEqual(BATTLE_SIZE_FOR, { 1000: 'incursion', 2000: 'strike-force' });

console.log('yellowscribe: all checks passed');