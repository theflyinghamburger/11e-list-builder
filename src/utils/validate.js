import { loadedModule } from '../data/index.js';
import { getDpBudget } from './dpBudget.js';

// Leader attachments: a Leader may attach to an eligible bodyguard or stay
// alone; a Support character must attach (checkRoster: leader-must-attach).
// unit.attachedTo (army instance id) maps to the roster's leader_attachment.

// Battle sizes the package knows; 3000 has no package battle size, so the
// local DP check below covers it.
const BATTLE_SIZE_FOR = { 1000: 'incursion', 2000: 'strike-force' };

// Minimal canonical roster for checkRoster — the checker recomputes points
// from the dataset, so only refs, counts and dispositions are needed.
// unit.wargear is the full loadout (state v3), so the checker sees every
// weapon (enhancement-missing-wargear needs them). Entries the unit's loadout
// and priced options don't know (unresolved import names) are left out;
// unresolved units/detachments carry ref.id null.
function buildRoster(army, data, mod) {
  const units = (army.units || []).map((u) => {
    const unitData = data.units.find((x) => x.unitId === u.unitId);
    const bounds = u.unitId ? mod.getLoadoutView(army.faction, u.unitId)?.bounds(u.modelCount) : null;
    const knownIds = new Set([
      ...(unitData?.wargearOptions || []).map((w) => w.itemId),
      ...(bounds?.keys() ?? []),
    ]);
    return {
      ref: { id: u.unitId ?? null, raw_name: u.unitName, resolved: !!u.unitId, candidates: [] },
      model_count: u.modelCount,
      is_warlord: !!u.id && u.id === army.warlordId,
      enhancement: u.enhancementId
        ? { id: u.enhancementId, raw_name: u.enhancementId, resolved: true, candidates: [] }
        : null,
      leader_attachment: mod.leaderAttachmentOf(army, u),
      wargear: Object.entries(u.wargear || {})
        .filter(([id, count]) => count > 0 && knownIds.has(id))
        .map(([id, count]) => ({ ref: { id, raw_name: id, resolved: true, candidates: [] }, count })),
    };
  });
  const detachments = (army.detachments || []).map((d) => {
    const detData = data.detachments.find((x) => x.id === d.detachmentId);
    return {
      ref: { id: d.detachmentId ?? null, raw_name: d.name, resolved: !!d.detachmentId, candidates: [] },
      dp_cost: detData?.dpCost ?? 0,
    };
  });
  return {
    faction_id: data.id,
    battle_size: BATTLE_SIZE_FOR[army.pointLimit] ?? null,
    force_disposition: null,
    detachments,
    units,
  };
}

export function validateArmy(army, data) {
  const issues = [];

  // Local DP budget — covers every point limit, including 3000 (the package
  // battle-size table only knows 1000/2000).
  const dpSpent = (army.detachments || []).reduce((s, d) => {
    const det = data.detachments.find((x) => x.id === d.detachmentId || x.name === d.name);
    return s + (det?.dpCost || 0);
  }, 0);
  const dpBudget = getDpBudget(army.pointLimit);
  if (dpSpent > dpBudget) {
    issues.push({ unitId: 'dp-budget', unitName: 'Detachments', type: 'dp', reason: `DP budget exceeded: ${dpSpent}/${dpBudget}` });
  }

  // Package army legality: rule of three, warlord, detachment restrictions,
  // unit minimums, force disposition.
  // Filters: 'detachment-points-over' duplicates the local DP check above
  // when both fire; 'no-warlord' waits until the army has a unit to lead it.
  const mod = loadedModule();
  // Checker messages name records by id; show the bearer / enhancement names.
  const named = (msg, unit) => {
    let out = msg;
    for (const u of army.units || []) {
      if (u.enhancementId) out = out.split(u.enhancementId).join(mod.getEnhancementName(u.enhancementId));
    }
    if (unit?.unitId) out = out.split(unit.unitId).join(unit.unitName);
    // Army-wide messages list datasheet ids ("the Warlord must be one of: …");
    // longest first so "captain" doesn't clip "captain-on-bike".
    const ids = [...new Map((army.units || []).filter((u) => u.unitId).map((u) => [u.unitId, u.unitName]))]
      .sort((a, b) => b[0].length - a[0].length);
    for (const [id, name] of ids) out = out.split(id).join(name);
    const bodyguard = unit?.attachedTo && (army.units || []).find((u) => u.id === unit.attachedTo);
    if (bodyguard?.unitId) out = out.split(bodyguard.unitId).join(bodyguard.unitName);
    return out;
  };
  if (mod) {
    try {
      const legality = mod.checkRoster(buildRoster(army, data, mod), mod.dataset);
      const dpIssue = issues.some((i) => i.type === 'dp');
      for (const v of legality.army || []) {
        if (v.severity !== 'error') continue;
        if (v.code === 'no-warlord' && !(army.units || []).length) continue;
        if (v.code === 'detachment-points-over' && dpIssue) continue;
        // Army-level checks that concern one unit (enhancements, ...) carry
        // its index; attribute them so the unit row is highlighted.
        const target = v.unitIndex != null ? army.units[v.unitIndex] : null;
        issues.push({
          unitId: target?.id ?? 'roster',
          unitName: target?.unitName ?? 'Army construction',
          type: v.code,
          reason: v.code === 'no-warlord' ? 'Choose a Warlord: use the ♛ button on a character' : named(v.message, target),
        });
      }
      for (const u of legality.units || []) {
        for (const v of u.violations || []) {
          if (v.severity !== 'error') continue;
          const target = army.units[u.unitIndex];
          issues.push({
            unitId: target?.id ?? 'roster',
            unitName: target?.unitName ?? 'Army construction',
            type: v.code,
            reason: named(v.message, target),
          });
        }
      }
    } catch { /* dataset gap — local checks still apply */ }
  }

  return issues;
}