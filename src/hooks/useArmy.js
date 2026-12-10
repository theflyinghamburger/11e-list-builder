import { useReducer, useEffect } from 'react';
import { getDpBudget } from '../utils/dpBudget';
import { getData, loadedModule } from '../data';

// Army state v4: units keyed by 40kdc unitId, detachments by detachmentId;
// unit.wargear is the full loadout, unit.enhancementId the carried
// enhancement, unit.attachedTo the instance id of the unit a Leader/Support
// character is attached to; army.warlordId the instance id of the Warlord. state.notices holds one-off migration messages. unitName/name
// are kept as display fallbacks (and for the .rosz export window) so
// unresolved entries still render.
function armyReducer(state, action) {
  switch (action.type) {
    case 'SET_POINT_LIMIT': {
      return { ...state, pointLimit: action.payload };
    }
    case 'SET_FACTION':
      return { ...initialState, faction: action.payload };
    case 'ADD_DETACHMENT': {
      const { detachmentId } = action.payload;
      if (state.detachments.some((d) => d.detachmentId === detachmentId)) return state;
      const factionData = getData(state.faction);
      const det = factionData?.detachments?.find((d) => d.id === detachmentId);
      if (!det) return state;
      const currentDp = state.detachments.reduce((s, d) => {
        const dd = factionData?.detachments?.find((x) => x.id === d.detachmentId);
        return s + (dd?.dpCost || 0);
      }, 0);
      if (currentDp + det.dpCost > getDpBudget(state.pointLimit)) return state;
      return {
        ...state,
        detachments: [...state.detachments, { detachmentId, name: det.name }],
      };
    }
    case 'REMOVE_DETACHMENT': {
      // Bearers lose enhancements that came from the removed detachment.
      const det = getData(state.faction)?.detachments?.find((d) => d.id === action.payload);
      const gone = new Set((det?.enhancements || []).map((e) => e.id));
      return {
        ...state,
        detachments: state.detachments.filter((d) => d.detachmentId !== action.payload),
        units: state.units.map((u) => {
          if (!gone.has(u.enhancementId)) return u;
          const { enhancementId, ...rest } = u;
          return rest;
        }),
      };
    }
    case 'DISMISS_NOTICES':
      return { ...state, notices: [] };
    case 'ADD_UNIT':
      return { ...state, units: [...state.units, action.payload] };
    case 'UPDATE_UNIT': {
      const { id, changes } = action.payload;
      return { ...state, units: state.units.map((u) => (u.id === id ? { ...u, ...changes } : u)) };
    }
    case 'SET_WARLORD':
      return { ...state, warlordId: action.payload || undefined };
    case 'REMOVE_UNIT':
      // Characters attached to the removed unit are left unattached; removing
      // the Warlord leaves the army without one.
      return {
        ...state,
        warlordId: state.warlordId === action.payload ? undefined : state.warlordId,
        units: state.units
          .filter((u) => u.id !== action.payload)
          .map((u) => {
            if (u.attachedTo !== action.payload) return u;
            const { attachedTo, ...rest } = u;
            return rest;
          }),
      };
    case 'LOAD_ARMY':
      return { ...initialState, ...action.payload, detachments: action.payload.detachments || [] };
    case 'SET_NAME':
      return { ...state, name: action.payload };
    default:
      return state;
  }
}

// Bring any saved/imported army up to state v3. Returns the input object
// unchanged when it is already current.
//  v1 (no version): name keys, legacy faction keys, MFM-era names → v2 ids.
//    Strict matching only — unresolved entries keep their name and price 0,
//    with a console warning rather than a silent guess.
//  v2: unit.wargear held only priced extras → v3 full loadout (defaults
//    filled in via the package loadout rules).
//  v3: enhancements listed per detachment → v4 carried by units
//    (unit.enhancementId). Picks with no eligible bearer are dropped and
//    surfaced in state.notices.
function migrateArmy(mod, saved, label) {
  let army = saved;
  if (![2, 3, 4].includes(army.version)) {
    const { migrationWarnings, ...migrated } = mod.migrateLegacyArmy(army);
    if (migrationWarnings?.length) console.warn(`${label}:`, migrationWarnings.join('; '));
    army = { ...migrated, version: 2 };
  }
  if (army.version === 2) army = mod.migrateArmyLoadouts(army);
  if (army.version === 3) {
    const { army: migrated, warnings } = mod.migrateEnhancements(army);
    if (warnings.length) console.warn(`${label}:`, warnings.join('; '));
    army = warnings.length ? { ...migrated, notices: [...(migrated.notices || []), ...warnings] } : migrated;
  }
  // Defensive: current states already carry canonical faction ids.
  const faction = mod.resolveFactionKey(army.faction);
  if (faction !== army.faction) army = { ...army, faction };
  return army;
}

const initialState = {
  version: 4,
  faction: 'adeptus-mechanicus',
  pointLimit: 2000,
  name: '',
  detachments: [],
  units: [],
};

const AUTO_KEY = 'army-autosave';

function loadInitial() {
  try {
    const saved = JSON.parse(localStorage.getItem(AUTO_KEY));
    // Saves without a version predate the v2 ID state; mark them v1 so the
    // migration pass runs (the autosave effect persists state before migration).
    return saved ? { ...initialState, ...saved, version: saved.version ?? 1 } : initialState;
  } catch { return initialState; }
}

export function useArmy() {
  const [state, dispatch] = useReducer(armyReducer, undefined, loadInitial);
  useEffect(() => { localStorage.setItem(AUTO_KEY, JSON.stringify(state)); }, [state]);

  const persistAndLoad = (migrated) => {
    try { localStorage.setItem(AUTO_KEY, JSON.stringify(migrated)); } catch { /* storage unavailable */ }
    dispatch({ type: 'LOAD_ARMY', payload: migrated });
  };

  // One-time migration of an older autosave onto the current shape (see
  // migrateArmy). Only re-persists when something actually changed.
  const migrateIfLegacy = () => {
    const mod = loadedModule();
    if (!mod) return;
    let saved;
    try { saved = JSON.parse(localStorage.getItem(AUTO_KEY)); } catch { return; }
    if (!saved) return;
    const migrated = migrateArmy(mod, saved, 'army migration');
    if (migrated !== saved) persistAndLoad(migrated);
  };

  return {
    state,
    setPointLimit: (limit) => dispatch({ type: 'SET_POINT_LIMIT', payload: limit }),
    setFaction: (faction) => dispatch({ type: 'SET_FACTION', payload: faction }),
    addDetachment: (det) => dispatch({ type: 'ADD_DETACHMENT', payload: det }),
    removeDetachment: (detachmentId) => dispatch({ type: 'REMOVE_DETACHMENT', payload: detachmentId }),
    dismissNotices: () => dispatch({ type: 'DISMISS_NOTICES' }),
    addUnit: (unit) => dispatch({ type: 'ADD_UNIT', payload: unit }),
    setWarlord: (id) => dispatch({ type: 'SET_WARLORD', payload: id }),
    updateUnit: (id, changes) => dispatch({ type: 'UPDATE_UNIT', payload: { id, changes } }),
    removeUnit: (id) => dispatch({ type: 'REMOVE_UNIT', payload: id }),
    setName: (n) => dispatch({ type: 'SET_NAME', payload: n }),
    // Imports (JSON/.ros/.rosz/TTS code) may arrive in an older shape;
    // migrate them here so every consumer sees v4 state.
    loadArmy: (s) => {
      const mod = loadedModule();
      dispatch({ type: 'LOAD_ARMY', payload: mod && s ? migrateArmy(mod, s, 'army import migration') : s });
    },
    migrateIfLegacy,
  };
}