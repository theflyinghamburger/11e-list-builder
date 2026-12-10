// Self-check for leader / support attachments (unit.attachedTo).
// Run: node scripts/test-attachments.js
import assert from 'node:assert';
import { load, getData } from '../src/data/index.js';
import { validateArmy } from '../src/utils/validate.js';
import { armyToRoster, rosterToArmy } from '../src/utils/roster.js';

const mod = await load();
const SM = 'adeptus-astartes';
const data = getData(SM);
const unit = (id, unitId, name, n, extra = {}) => ({
  id, unitId, unitName: name, modelCount: n, wargear: mod.completeLoadout(SM, unitId, n, {}), ...extra,
});

// 1. Roles and eligible bodyguards from the dataset.
assert.equal(mod.attachmentRole(SM, 'lieutenant'), 'support');
assert.equal(mod.attachmentRole(SM, 'captain'), 'leader');
assert.equal(mod.attachmentRole(SM, 'intercessor-squad'), null);
assert.ok(mod.bodyguardIds(SM, 'lieutenant').has('intercessor-squad'));
assert.ok(!mod.bodyguardIds(SM, 'lieutenant').has('captain'), 'cannot attach to a character');

// 2. Validation: unattached Support character is flagged on its own row.
const attachIssues = (army) => validateArmy(army, data).filter((i) => i.type.startsWith('leader-'));
const base = {
  version: 4, faction: SM, pointLimit: 2000, name: '', detachments: [],
  units: [unit('l', 'lieutenant', 'Lieutenant', 1), unit('i', 'intercessor-squad', 'Intercessor Squad', 5), unit('c', 'captain', 'Captain', 1)],
};
const alone = attachIssues(base);
assert.equal(alone.length, 1, 'only the Support character is flagged (Leaders may stay alone)');
assert.equal(alone[0].type, 'leader-must-attach');
assert.equal(alone[0].unitId, 'l');
assert.match(alone[0].reason, /^Lieutenant is a Support character/, 'message names the unit');

// attached → clean; a Leader on the same squad is fine too
const attached = { ...base, units: base.units.map((u) => (u.id === 'l' || u.id === 'c' ? { ...u, attachedTo: 'i' } : u)) };
assert.deepEqual(attachIssues(attached), []);

// attaching to an ineligible unit is flagged
const illegal = { ...base, units: base.units.map((u) => (u.id === 'l' ? { ...u, attachedTo: 'c' } : u)) };
const bad = attachIssues(illegal);
assert.equal(bad[0]?.type, 'leader-attachment-illegal');
assert.match(bad[0].reason, /Lieutenant cannot attach to Captain/);

// 3. Roster round trip keeps attachments, mapped back onto instances.
const roster = armyToRoster(attached, data);
const lt = roster.units.find((u) => u.ref.id === 'lieutenant');
assert.deepEqual(
  { id: lt.leader_attachment.bodyguard_ref.id, role: lt.leader_attachment.role },
  { id: 'intercessor-squad', role: 'support' },
);
const back = rosterToArmy(roster);
const squad = back.units.find((u) => u.unitId === 'intercessor-squad');
assert.equal(back.units.find((u) => u.unitId === 'lieutenant').attachedTo, squad.id);
assert.equal(back.units.find((u) => u.unitId === 'captain').attachedTo, squad.id);
assert.deepEqual(attachIssues(back), []);

console.log('test-attachments: ok');
