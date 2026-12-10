// Self-check for loadout views and state-v3 full loadouts (src/data/40kdc.js).
// Run: node scripts/test-loadout.js
import assert from 'node:assert';
import { load } from '../src/data/index.js';
import { getUnitPoints } from '../src/utils/costs.js';

const mod = await load();
const { getLoadoutView, completeLoadout, migrateArmyLoadouts, loadoutChanges, dataset } = mod;

// 1. Loadout views resolve the MFM loadout rules (regression: passing the unit
//    view instead of the raw record keyed the lookup on an undefined faction).
const isq = getLoadoutView('adeptus-astartes', 'intercessor-squad');
assert.equal(isq.source, 'mfm');
assert.deepEqual(Object.fromEntries(isq.base(5)), {
  'bolt-pistol-intercessor-squad': 5,
  'bolt-rifle-intercessor-squad': 5,
  'knives-and-fists': 5,
});
assert.deepEqual(isq.bounds(5).get('grenade-launcher'), { min: 0, max: 1 });
let mfm = 0;
let total = 0;
for (const u of dataset.units) {
  total++;
  if (dataset.loadoutOf(u.raw ?? u).source === 'mfm') mfm++;
}
assert.equal(mfm, total, 'every unit resolves its MFM loadout');

// 2. completeLoadout: sparse picks → full legal loadout, defaults swapped out.
assert.deepEqual(completeLoadout('adeptus-astartes', 'intercessor-squad', 5, {}), Object.fromEntries(isq.base(5)));
const withPlasma = completeLoadout('adeptus-astartes', 'intercessor-squad', 5, { 'plasma-pistol-intercessor-squad': 1 });
assert.equal(withPlasma['plasma-pistol-intercessor-squad'], 1);
assert.deepEqual(isq.check(5, new Map(Object.entries(withPlasma))), [], 'completed loadout is legal');
const captain = completeLoadout('adeptus-astartes', 'captain', 1, { 'power-fist-captain': 1 });
assert.equal(captain['power-fist-captain'], 1);
assert.equal(captain['master-crafted-power-weapon-captain'], undefined, 'power fist replaces the power weapon');
// unknown keys (unresolved import names) ride along untouched
assert.equal(completeLoadout('adeptus-astartes', 'captain', 1, { 'Mystery gun': 1 })['Mystery gun'], 1);

// 3. v2 → v3 migration; pricing unchanged (only wargear_costs items charge).
const v2 = {
  version: 2, faction: 'adeptus-mechanicus', pointLimit: 2000, detachments: [],
  units: [{ id: 'a', unitId: 'skorpius-disintegrator', unitName: 'Skorpius Disintegrator', modelCount: 1, wargear: { 'ferrumite-cannon': 1 } }],
};
const v3 = migrateArmyLoadouts(v2);
assert.equal(v3.version, 3);
const sk = v3.units[0].wargear;
assert.equal(sk['ferrumite-cannon'], 1);
assert.equal(sk['cognis-heavy-stubber'], 3, 'defaults filled in');
assert.equal(sk['belleros-energy-cannon'], undefined, 'ferrumite cannon replaces the belleros cannon');
assert.equal(
  getUnitPoints('adeptus-mechanicus', 'skorpius-disintegrator', 1, 1, sk),
  getUnitPoints('adeptus-mechanicus', 'skorpius-disintegrator', 1, 1, v2.units[0].wargear),
  'full loadout prices the same as the v2 extras',
);

// 4. loadoutChanges lists only what differs from the default loadout.
assert.deepEqual(
  loadoutChanges('adeptus-mechanicus', 'skorpius-disintegrator', 1, sk).map((c) => [c.id, c.count]),
  [['ferrumite-cannon', 1]],
);
assert.deepEqual(loadoutChanges('adeptus-astartes', 'intercessor-squad', 5, Object.fromEntries(isq.base(5))), []);
assert.equal(
  loadoutChanges('adeptus-astartes', 'intercessor-squad', 5, withPlasma).find((c) => c.id === 'plasma-pistol-intercessor-squad')?.name,
  'Plasma pistol',
);

console.log('test-loadout: ok');
