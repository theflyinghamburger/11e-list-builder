// Section grouping tests: keyword-driven priority + every faction's roster.
// Run: node scripts/test-sections.js
import assert from 'node:assert';
import { load, getFactionKeys, getData } from '../src/data/index.js';
import { groupUnits, SECTIONS, OTHER_SECTION } from '../src/utils/sections.js';

await load();

// 1. Priority: a unit lands in the first section whose keyword it carries
const units = [
  { name: 'EPIC', keywords: ['Epic Hero', 'Character', 'Infantry'] },
  { name: 'CHAR', keywords: ['Character', 'Infantry'] },
  { name: 'VEH', keywords: ['Vehicle', 'Aircraft'] },
  { name: 'WALK', keywords: ['Walker'] },
  { name: 'TITAN', keywords: ['Titanic'] },
  { name: 'MTD', keywords: ['Mounted', 'Character'] },
  { name: 'INFT', keywords: ['Infantry'] },
  { name: 'FORT', keywords: ['Fortification'] },
  { name: 'BARE', keywords: [] },
];
const groups = groupUnits(units);
const byTitle = Object.fromEntries(groups.map((g) => [g.title, g.units.map((u) => u.name)]));
assert.deepEqual(groups.map((g) => g.title), [...SECTIONS.map((s) => s.title), OTHER_SECTION]);
assert.deepEqual(byTitle['EPIC HERO'], ['EPIC']);
assert.deepEqual(byTitle['CHARACTERS'], ['CHAR', 'MTD']);
assert.deepEqual(byTitle['INFANTRY'], ['INFT']);
assert.deepEqual(byTitle['VEHICLES'], ['VEH', 'WALK', 'TITAN']);
assert.deepEqual(byTitle['MOUNTED'], []);
assert.deepEqual(byTitle[OTHER_SECTION], ['FORT', 'BARE']);

// 2. Units without keywords survive (defensive: adapter always sets [])
assert.deepEqual(groupUnits([{ name: 'X' }])[SECTIONS.length].units.map((u) => u.name), ['X']);

// 3. Every faction: every unit carries keywords and lands in some section
const keys = getFactionKeys();
assert.ok(keys.length >= 30, `faction count: ${keys.length}`);
let totalUnits = 0;
for (const key of keys) {
  const data = getData(key);
  assert.ok(data, `${key}: getData returned nothing`);
  const grouped = groupUnits(data.units);
  const placed = grouped.reduce((n, g) => n + g.units.length, 0);
  assert.equal(placed, data.units.length, `${key}: section placement lost units`);
  for (const u of data.units) {
    assert.ok(Array.isArray(u.keywords), `${key}/${u.name}: keywords missing`);
    totalUnits++;
  }
  // Spot-check a known section per faction flavour
  if (key === 'space-marines') {
    const titles = new Set(grouped.filter((g) => g.units.length).map((g) => g.title));
    assert.ok(titles.has('EPIC HERO') || titles.has('CHARACTERS'), 'space marines have characters');
    assert.ok(titles.has('INFANTRY'), 'space marines have infantry');
    assert.ok(titles.has('VEHICLES'), 'space marines have vehicles');
  }
}
assert.ok(totalUnits > 1000, `dataset unit count: ${totalUnits}`);

console.log(`sections: all checks passed (${keys.length} factions, ${totalUnits} units)`);