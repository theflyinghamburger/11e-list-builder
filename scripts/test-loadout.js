// Self-check for loadout views and state-v3 full loadouts (src/data/40kdc.js).
// Run: node scripts/test-loadout.js
import assert from 'node:assert';
import { load } from '../src/data/index.js';
import { getUnitPoints } from '../src/utils/costs.js';

const mod = await load();
const {
  getLoadoutView, completeLoadout, migrateArmyLoadouts, loadoutChanges, dataset,
  getLoadoutForm, loadoutFromPicks, clampPicks, inferPicks, getFactionKeys, getData,
  loadoutGroups, getDatasheets,
} = mod;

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

// 5. Loadout form (MFM slots): rows, defaults, picks → counts.
const choice = (slot, re) => slot.choices.find((c) => re.test(c.label));
const isqForm = getLoadoutForm('adeptus-astartes', 'intercessor-squad', 10);
const [sgtRow, isqRow] = isqForm.rows;
assert.equal(sgtRow.model, 'Intercessor Sergeant');
assert.equal(sgtRow.models, 1);
assert.equal(isqRow.models, 9);
const sgtSlot = sgtRow.slots.find((s) => choice(s, /Chainsword \+ Plasma/i));
assert.match(sgtSlot.choices.find((c) => c.key === sgtSlot.defaultKey).label, /Bolt Rifle \+ Knives/i, 'swap default is the stock bundle');
const glSlot = isqRow.slots.find((s) => choice(s, /Grenade/i));
const isqPicks = {
  [sgtSlot.key]: { [choice(sgtSlot, /Chainsword \+ Plasma/i).key]: 1 },
  [glSlot.key]: { [choice(glSlot, /Grenade/i).key]: 1 },
};
const isqCounts = loadoutFromPicks(isqForm, isqPicks);
assert.deepEqual(isqCounts, {
  'bolt-pistol-intercessor-squad': 10,
  'bolt-rifle-intercessor-squad': 9,
  'knives-and-fists': 9,
  'chainsword-intercessor-squad': 1,
  'plasma-pistol-intercessor-squad': 1,
  'grenade-launcher': 1,
});
assert.deepEqual(getLoadoutView('adeptus-astartes', 'intercessor-squad').check(10, new Map(Object.entries(isqCounts))), []);
assert.deepEqual(loadoutFromPicks(isqForm, {}), Object.fromEntries(isqForm.base), 'no picks = base loadout');
// add-on slot: the unit-level Watcher in the Dark defaults to "None"
const dwk = getLoadoutForm('dark-angels', 'deathwing-knights', 5);
const watcher = dwk.rows.find((r) => r.model == null).slots[0];
assert.equal(watcher.defaultKey, '');
assert.equal(loadoutFromPicks(dwk, { [watcher.key]: { [choice(watcher, /Watcher/).key]: 1 } })['watcher-in-the-dark'], 1);
// takes are capped at the row's models; a resize clamps stored picks
const sac10 = getLoadoutForm('adepta-sororitas', 'celestian-sacresants', 10);
const halberd = sac10.rows.find((r) => r.models > 1).slots[0];
const hKey = choice(halberd, /halberd/i).key;
assert.equal(loadoutFromPicks(sac10, { [halberd.key]: { [hKey]: 99 } })['anointed-halberd'], 9);
const sac5 = getLoadoutForm('adepta-sororitas', 'celestian-sacresants', 5);
assert.deepEqual(clampPicks(sac5, { [halberd.key]: { [hKey]: 9 }, bogus: { x: 1 } }), { [halberd.key]: { [hKey]: 4 } });

// choices are unique per slot (the dump repeats some Lieutenant bundles)
for (const slot of getLoadoutForm('adeptus-astartes', 'lieutenant', 1).rows.flatMap((r) => r.slots)) {
  assert.equal(new Set(slot.choices.map((c) => c.key)).size, slot.choices.length);
}

// 6. inferPicks recovers picks from counts (imports / pre-editor saves).
assert.deepEqual(loadoutFromPicks(isqForm, inferPicks(isqForm, isqCounts)), isqCounts);
const skForm = getLoadoutForm('adeptus-mechanicus', 'skorpius-disintegrator', 1);
assert.ok(inferPicks(skForm, sk), 'migrated v2 Skorpius maps onto the form');
assert.equal(inferPicks(isqForm, { 'thunder-hammer-intercessor-squad': 7 }), null, 'impossible counts → null');
// round trip over the whole dataset: default + one pick per slot
let legal = 0;
let recovered = 0;
for (const fk of getFactionKeys()) {
  for (const u of getData(fk).units) {
    for (const o of u.modelOptions) {
      const f = getLoadoutForm(fk, u.unitId, o.count);
      if (!f) continue;
      const lo = getLoadoutView(fk, u.unitId);
      const picks = {};
      for (const r of f.rows) {
        for (const sl of r.slots) {
          const c = sl.choices.filter((x) => x.key !== sl.defaultKey).at(-1);
          if (c) picks[sl.key] = { [c.key]: 1 };
        }
      }
      for (const p of [{}, picks]) {
        const counts = loadoutFromPicks(f, p);
        if (lo.check(o.count, new Map(Object.entries(counts))).length) continue;
        legal++;
        const back = inferPicks(f, counts);
        if (back && JSON.stringify(loadoutFromPicks(f, back)) === JSON.stringify(counts)) recovered++;
      }
    }
  }
}
assert.ok(recovered / legal > 0.95, `inferPicks recovers ${recovered}/${legal}`);

// 7. Display groups (print sheet): per-model lines, one-model fallback.
const g = loadoutGroups('adeptus-astartes', 'intercessor-squad', 10, isqCounts);
const line = (grp) => `${grp.count}x ${grp.model}: ${grp.items.map((i) => i.name).sort().join(', ')}`;
assert.ok(g.map(line).includes('1x Intercessor Sergeant: Bolt Pistol, Chainsword, Plasma pistol'), g.map(line).join(' | '));
assert.equal(g.reduce((s2, grp) => s2 + grp.count, 0), 10, 'groups cover every model');
assert.ok(g.some((grp) => grp.items.some((i) => i.id === 'grenade-launcher')));
const cap = loadoutGroups('adeptus-astartes', 'captain', 1, captain);
assert.equal(cap.length, 1);
assert.ok(cap[0].whole && cap[0].items.some((i) => i.id === 'power-fist-captain'));

// 8. Datasheet weapon rows carry ids, so the print sheet can keep carried ones.
const sheets = await getDatasheets('adeptus-astartes');
const rows = sheets['INTERCESSOR SQUAD'].profiles.flatMap((p) => p.rows);
assert.ok(rows.every((r) => r.id), 'every weapon row has an id');
assert.ok(rows.some((r) => r.id === 'thunder-hammer-intercessor-squad'), 'datasheet lists optional weapons');

console.log('test-loadout: ok');
