// Self-check for Warlord selection (army.warlordId).
// Run: node scripts/test-warlord.js
import assert from 'node:assert';
import { load, getData } from '../src/data/index.js';
import { validateArmy } from '../src/utils/validate.js';
import { armyToRoster, rosterToArmy } from '../src/utils/roster.js';

const mod = await load();
const SM = 'adeptus-astartes';
const data = getData(SM);
const unit = (id, unitId, name, n = 1, extra = {}) => ({
  id, unitId, unitName: name, modelCount: n, wargear: mod.completeLoadout(SM, unitId, n, {}), ...extra,
});

// 1. Who may be Warlord (mirrors checkRoster's per-unit rules).
assert.equal(mod.canBeWarlord(SM, 'captain'), true);
assert.equal(mod.canBeWarlord(SM, 'intercessor-squad'), false, 'not a Character');
assert.equal(mod.canBeWarlord(SM, 'lieutenant-with-combi-weapon'), false, 'cannot_be_warlord');
assert.equal(mod.canBeWarlord('aeldari', 'death-jester'), false);
assert.equal(mod.canBeWarlord('aeldari', 'death-jester', ['ghosts-of-the-webway']), true, 'detachment names it');
assert.equal(mod.canBeWarlord('adeptus-titanicus', 'warlord-titan'), true, 'non-Character Warlord allowed by the datasheet');

// 2. Validation.
const warlordIssues = (army) => validateArmy(army, data).filter((i) => /warlord/.test(i.type));
const empty = { version: 4, faction: SM, pointLimit: 2000, name: '', detachments: [], units: [] };
assert.deepEqual(warlordIssues(empty), [], 'an empty army is not nagged');
const army = { ...empty, units: [unit('c', 'captain', 'Captain'), unit('i', 'intercessor-squad', 'Intercessor Squad', 5)] };
const none = warlordIssues(army);
assert.equal(none.length, 1);
assert.equal(none[0].type, 'no-warlord');
assert.match(none[0].reason, /Choose a Warlord/);
assert.deepEqual(warlordIssues({ ...army, warlordId: 'c' }), [], 'Captain as Warlord is legal');
const squad = warlordIssues({ ...army, warlordId: 'i' });
assert.equal(squad[0]?.type, 'warlord-not-character');
assert.equal(squad[0].unitId, 'i', 'flag lands on the unit row');
assert.match(squad[0].reason, /^Intercessor Squad is not a Character/);
// Supreme Commander present → must be the Warlord
const withGuilliman = { ...army, units: [...army.units, unit('g', 'roboute-guilliman', 'Roboute Guilliman')], warlordId: 'c' };
const supreme = warlordIssues(withGuilliman);
assert.equal(supreme[0]?.type, 'warlord-not-supreme-commander');
assert.match(supreme[0].reason, /Roboute Guilliman/, 'datasheet ids are named');
assert.deepEqual(warlordIssues({ ...withGuilliman, warlordId: 'g' }), []);

// 3. Roster round trip.
const roster = armyToRoster({ ...army, warlordId: 'c' }, data);
assert.deepEqual(roster.units.map((u) => u.is_warlord), [true, false]);
const back = rosterToArmy(roster);
assert.equal(back.warlordId, back.units.find((u) => u.unitId === 'captain').id);

console.log('test-warlord: ok');
