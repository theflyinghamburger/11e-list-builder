// Dataset smoke check against the 40kdc package (replaces the legacy
// per-faction JSON validator — faction data now lives in the package).
// Run: node scripts/validate-data.js
import assert from 'node:assert';
import { load, loadedModule, getFactionKeys, getData } from '../src/data/index.js';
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
assert.equal(getUnitPoints('world-eaters', 'forgefiend', 1, 1, {}), 150);
assert.equal(getUnitPoints('space-marines', 'intercessor-squad', 10, 1, {}), 150);
assert.equal(
  getUnitPoints('adeptus-mechanicus', 'skorpius-disintegrator', 1, 1, { 'ferrumite-cannon': 1 }),
  180,
);

// Every MFM override (src/data/mfm-overrides.json) must land on a record; a
// miss means an id changed upstream — re-run scripts/fetch-mfm.js.
const { unappliedOverrides, pointsSource, addedRecords, getUnitView } = loadedModule();
assert.deepEqual(unappliedOverrides, [], `unapplied MFM overrides:\n  ${unappliedOverrides.join('\n  ')}`);
// MFM additions (records cloned from a 40kdc base) must insert; a skip means
// the base vanished or upstream now ships the record — re-run the scraper.
assert.deepEqual(addedRecords.skipped, [], `skipped MFM additions: ${addedRecords.skipped.join(', ')}`);
for (const id of addedRecords.units) {
  assert.ok(keys.some((k) => getUnitView(k, id)), `added unit ${id} is in some army roster`);
}

console.log(`points: MFM overrides from ${pointsSource.fetchedAt}`);
console.log(`validate-data: ok (${keys.length} factions, ${totalUnits} units, ${totalDets} detachments)`);