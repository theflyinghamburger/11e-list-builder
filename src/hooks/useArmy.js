import { useReducer, useEffect } from 'react';
import { getDpBudget } from '../utils/dpBudget';
import { getData, loadedModule } from '../data';

// Army state v2: units keyed by 40kdc unitId, detachments by detachmentId,
// enhancements by enhancementId. unitName/name are kept as display fallbacks
// (and for the .rosz export window) so unresolved entries still render.
function armyReducer(state, action) {
  switch (action.type) {
    case 'SET_POINT_LIMIT': {
      return { ...state, pointLimit: action.payload };
    }
    case 'SET_FACTION':
      return { ...initialState, faction: action.payload };
    case 'ADD_DETACHMENT': {
      const { detachmentId, enhancementIds } = action.payload;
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
        detachments: [...state.detachments, { detachmentId, name: det.name, enhancementIds: enhancementIds || [] }],
      };
    }
    case 'REMOVE_DETACHMENT':
      return { ...state, detachments: state.detachments.filter((d) => d.detachmentId !== action.payload) };
    case 'UPDATE_DETACHMENT_ENHANCEMENTS':
      return {
        ...state,
        detachments: state.detachments.map((d) =>
          d.detachmentId === action.payload.detachmentId ? { ...d, enhancementIds: action.payload.enhancementIds } : d
        ),
      };
    case 'ADD_UNIT':
      return { ...state, units: [...state.units, action.payload] };
    case 'REMOVE_UNIT':
      return { ...state, units: state.units.filter((u) => u.id !== action.payload) };
    case 'LOAD_ARMY':
      return { ...initialState, ...action.payload, detachments: action.payload.detachments || [] };
    case 'SET_NAME':
      return { ...state, name: action.payload };
    default:
      return state;
  }
}

const initialState = {
  version: 2,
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

  // One-time migration of a pre-v2 autosave (name keys, legacy faction keys,
  // MFM-era UPPERCASE/renamed names) onto canonical 40kdc IDs. Strict matching
  // only — unresolved entries keep their name and price 0, with a console
  // warning rather than a silent guess.
  const migrateIfLegacy = () => {
    const mod = loadedModule();
    if (!mod) return;
    let saved;
    try { saved = JSON.parse(localStorage.getItem(AUTO_KEY)); } catch { return; }
    if (!saved) return;
    if (saved.version === 2) {
      // Defensive: v2 states already carry canonical faction ids.
      const faction = mod.resolveFactionKey(saved.faction);
      if (faction !== saved.faction) persistAndLoad({ ...saved, faction });
      return;
    }
    const { migrationWarnings, ...migrated } = mod.migrateLegacyArmy(saved);
    if (migrationWarnings?.length) console.warn('army migration:', migrationWarnings.join('; '));
    persistAndLoad({ ...migrated, version: 2 });
  };

  return {
    state,
    setPointLimit: (limit) => dispatch({ type: 'SET_POINT_LIMIT', payload: limit }),
    setFaction: (faction) => dispatch({ type: 'SET_FACTION', payload: faction }),
    addDetachment: (det) => dispatch({ type: 'ADD_DETACHMENT', payload: det }),
    removeDetachment: (detachmentId) => dispatch({ type: 'REMOVE_DETACHMENT', payload: detachmentId }),
    updateDetachmentEnhancements: (detachmentId, enhancementIds) => dispatch({ type: 'UPDATE_DETACHMENT_ENHANCEMENTS', payload: { detachmentId, enhancementIds } }),
    addUnit: (unit) => dispatch({ type: 'ADD_UNIT', payload: unit }),
    removeUnit: (id) => dispatch({ type: 'REMOVE_UNIT', payload: id }),
    setName: (n) => dispatch({ type: 'SET_NAME', payload: n }),
    // Imports (JSON/.ros/.rosz/TTS code) may still arrive in the pre-v2 shape;
    // migrate them onto IDs here so every consumer sees v2 state.
    loadArmy: (s) => {
      const mod = loadedModule();
      if (mod && s && s.version !== 2) {
        const { migrationWarnings, ...migrated } = mod.migrateLegacyArmy(s);
        if (migrationWarnings?.length) console.warn('army import migration:', migrationWarnings.join('; '));
        dispatch({ type: 'LOAD_ARMY', payload: { ...migrated, version: 2 } });
      } else {
        dispatch({ type: 'LOAD_ARMY', payload: s });
      }
    },
    migrateIfLegacy,
  };
}