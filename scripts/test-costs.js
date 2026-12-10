// Self-check for the 40kdc-native cost maths (src/utils/costs.js).
// Run: node scripts/test-costs.js
import assert from 'node:assert';
import { load, getData } from '../src/data/index.js';
import { getUnitPoints, getEnhancementPoints } from '../src/utils/costs.js';

await load();

// world-eaters Forgefiend: ordinal bands 1-2 @150, 3+ @165 (1 model; MFM override)
assert.equal(getUnitPoints('world-eaters', 'forgefiend', 1, 1, {}), 150);
assert.equal(getUnitPoints('world-eaters', 'forgefiend', 1, 2, {}), 150);
assert.equal(getUnitPoints('world-eaters', 'forgefiend', 1, 3, {}), 165);
// wargear surcharge is per copy: ectoplasma-cannon +5
assert.equal(getUnitPoints('world-eaters', 'forgefiend', 1, 1, { 'ectoplasma-cannon': 1 }), 155);
assert.equal(getUnitPoints('world-eaters', 'forgefiend', 1, 1, { 'ectoplasma-cannon': 2 }), 160);
// unknown unit -> 0 (surfaced as a gap, not guessed)
assert.equal(getUnitPoints('world-eaters', 'not-a-unit', 1, 1, {}), 0);
// legacy faction keys resolve: adeptus-astartes Intercessor Squad
assert.equal(getUnitPoints('space-marines', 'intercessor-squad', 10, 1, {}), 150);
assert.equal(getUnitPoints('space-marines', 'intercessor-squad', 5, 1, {}), 80);

// Enhancement totals resolve by id against faction data.
const we = getData('world-eaters');
const bw = we.detachments.find((d) => d.name === 'Berzerker Warband');
assert.ok(bw, 'Berzerker Warband present');
const first2 = bw.enhancements.slice(0, 2);
const expected = first2.reduce((s, e) => s + e.pts, 0);
// state v4: enhancements ride on their bearers
const weArmy = (detachmentId) => ({
  detachments: [{ detachmentId }],
  units: first2.map((e, i) => ({ id: `u${i}`, enhancementId: e.id })),
});
assert.equal(getEnhancementPoints(we, weArmy(bw.id)), expected);
// a pick whose detachment isn't selected, or an unknown id, contributes 0
assert.equal(getEnhancementPoints(we, weArmy('nope')), 0);
assert.equal(getEnhancementPoints(we, { detachments: [{ detachmentId: bw.id }], units: [{ id: 'x', enhancementId: 'x' }] }), 0);

console.log('costs: all checks passed');