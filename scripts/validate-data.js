// Dataset smoke check against the 40kdc package (replaces the legacy
// per-faction JSON validator — faction data now lives in the package).
// Run: node scripts/validate-data.js
import assert from 'node:assert';
import { load, getFactionKeys, getData } from '../src/data/index.js';
import { getUnitPoints } from '../src/utils/costs.js';

await load();

const keys = getFactionKeys();
assert.ok(keys.length >= 30, `faction count: ${keys.length}`);

let totalUnits = 0;
let totalDets = 0;
for (const key of keys) {
  const data = getData(key);
  assert.ok(data, `${key}: getData returned nothing`);
  assert.ok(data.units.length > 0, `${key}: no units`);
  assert.ok(data.units.every((u) => Array.isArray(u.keywords)), `${key}: units missing keywords`);
  totalUnits += data.units.length;
  totalDets += data.detachments.length;
}
assert.ok(totalUnits >= 1000, `total units: ${totalUnits}`);

// Spot-check pricing against known values.
assert.equal(getUnitPoints('world-eaters', 'forgefiend', 1, 1, {}), 140);
assert.equal(getUnitPoints('space-marines', 'intercessor-squad', 10, 1, {}), 170);
assert.equal(
  getUnitPoints('adeptus-mechanicus', 'skorpius-disintegrator', 1, 1, { 'ferrumite-cannon': 1 }),
  170,
);

console.log(`validate-data: ok (${keys.length} factions, ${totalUnits} units, ${totalDets} detachments)`);