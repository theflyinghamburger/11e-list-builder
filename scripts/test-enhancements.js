// Self-check for per-bearer enhancements (state v4).
// Run: node scripts/test-enhancements.js
import assert from 'node:assert';
import { load, getData } from '../src/data/index.js';
import { getEnhancementPoints, assignedEnhancements } from '../src/utils/costs.js';
import { validateArmy } from '../src/utils/validate.js';
import { armyToRoster, rosterToArmy } from '../src/utils/roster.js';

const mod = await load();
const SM = 'adeptus-astartes';
const data = getData(SM);
const gladius = data.detachments.find((d) => d.name === 'Gladius Task Force');
assert.ok(gladius, 'Gladius Task Force present');
const enh = (name) => gladius.enhancements.find((e) => e.name === name);
const names = (unitId) => mod.enhancementOptions(SM, unitId, [gladius.id]).map((e) => e.name).sort();

// 1. Eligibility (canTakeEnhancement): characters only, Epic Heroes excluded,
//    keyword-restricted picks (Adept of the Codex: Captain only).
assert.ok(names('captain').includes('Adept of the Codex'));
assert.ok(!names('lieutenant').includes('Adept of the Codex'), 'Captain-only enhancement');
assert.ok(names('lieutenant').includes('Artificer Armour'));
assert.deepEqual(names('intercessor-squad'), [], 'not a Character');
assert.deepEqual(names('marneus-calgar'), [], 'Epic Hero');
assert.deepEqual(mod.enhancementOptions(SM, 'captain', []), [], 'no detachment, no options');

// 2. v3 → v4 migration: most constrained pick first, extras dropped + reported.
const { army: migrated, warnings } = mod.migrateEnhancements({
  version: 3, faction: SM,
  detachments: [{ detachmentId: gladius.id, enhancementIds: [enh('Artificer Armour').id, enh('Adept of the Codex').id, enh('Laurels of Triumph').id] }],
  units: [{ id: 'i', unitId: 'intercessor-squad' }, { id: 'c', unitId: 'captain' }, { id: 'l', unitId: 'lieutenant' }],
});
assert.equal(migrated.version, 4);
assert.equal(migrated.detachments[0].enhancementIds, undefined, 'detachments no longer list enhancements');
const bearer = (id) => migrated.units.find((u) => u.id === id).enhancementId;
assert.equal(bearer('c'), enh('Adept of the Codex').id, 'Captain-only pick goes to the Captain');
assert.equal(bearer('i'), undefined);
assert.ok([enh('Artificer Armour').id, enh('Laurels of Triumph').id].includes(bearer('l')));
assert.equal(warnings.length, 1, 'one pick has no free eligible bearer');

// 3. Points come from bearers; a pick outside the selected detachments is 0.
const army = {
  version: 4, faction: SM, pointLimit: 2000, name: '',
  detachments: [{ detachmentId: gladius.id }],
  units: [
    { id: 'c', unitId: 'captain', unitName: 'Captain', modelCount: 1, wargear: mod.completeLoadout(SM, 'captain', 1, {}), enhancementId: enh('Adept of the Codex').id },
    { id: 'l', unitId: 'lieutenant', unitName: 'Lieutenant', modelCount: 1, wargear: mod.completeLoadout(SM, 'lieutenant', 1, {}), enhancementId: enh('Artificer Armour').id },
  ],
};
assert.equal(getEnhancementPoints(data, army), enh('Adept of the Codex').pts + enh('Artificer Armour').pts);
assert.equal(assignedEnhancements(data, army)[0].unit.id, 'c');
assert.equal(getEnhancementPoints(data, { ...army, detachments: [] }), 0);

// 4. Validation: a legal army is clean; checkRoster catches the rest, by name.
const issues = (a) => validateArmy(a, data).filter((i) => i.type.startsWith('enhancement'));
assert.deepEqual(issues(army), []);
const onSquad = {
  ...army,
  units: [...army.units, { id: 'i', unitId: 'intercessor-squad', unitName: 'Intercessor Squad', modelCount: 5, wargear: mod.completeLoadout(SM, 'intercessor-squad', 5, {}), enhancementId: enh('Laurels of Triumph').id }],
};
const squadIssue = issues(onSquad).find((i) => i.type === 'enhancement-on-non-character');
assert.ok(squadIssue, 'enhancement on a non-Character is flagged');
assert.equal(squadIssue.unitId, 'i');
assert.match(squadIssue.reason, /Laurels of Triumph/, 'message names the enhancement');
const twice = { ...army, units: army.units.map((u) => ({ ...u, enhancementId: enh('Artificer Armour').id })) };
assert.ok(issues(twice).some((i) => i.type === 'enhancement-over-max-targets'), 'same enhancement twice is flagged');
const wrongDet = { ...army, detachments: [] };
assert.ok(issues(wrongDet).some((i) => i.type === 'enhancement-wrong-detachment'), 'detachment not selected is flagged');

// 5. Roster round trip keeps enhancements on their bearers.
const roster = armyToRoster(army, data);
assert.equal(roster.units[0].enhancement.id, enh('Adept of the Codex').id);
assert.equal(roster.units[0].enhancement_points, enh('Adept of the Codex').pts);
const back = rosterToArmy(roster);
assert.equal(back.version, 4);
assert.deepEqual(back.units.map((u) => u.enhancementId), army.units.map((u) => u.enhancementId));

console.log('test-enhancements: ok');
