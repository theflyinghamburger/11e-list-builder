import { useReducer, useEffect } from 'react';
import { getDpBudget } from '../utils/dpBudget';
import { getData, loadedModule } from '../data';

function armyReducer(state, action) {
  switch (action.type) {
    case 'SET_POINT_LIMIT': {
      return { ...state, pointLimit: action.payload };
    }
    case 'SET_FACTION':
      return { ...initialState, faction: action.payload };
    case 'ADD_DETACHMENT': {
      const { name, enhancements } = action.payload;
      if (state.detachments.some((d) => d.name === name)) return state;
      const factionData = getData(state.faction);
      const det = factionData?.detachments?.find((d) => d.name === name);
      if (!det) return state;
      const currentDp = state.detachments.reduce((s, d) => {
        const dd = factionData?.detachments?.find((x) => x.name === d.name);
        return s + (dd?.dpCost || 0);
      }, 0);
      if (currentDp + det.dpCost > getDpBudget(state.pointLimit)) return state;
      return { ...state, detachments: [...state.detachments, { name, enhancements: enhancements || [] }] };
    }
    case 'REMOVE_DETACHMENT':
      return { ...state, detachments: state.detachments.filter((d) => d.name !== action.payload) };
    case 'UPDATE_DETACHMENT_ENHANCEMENTS':
      return {
        ...state,
        detachments: state.detachments.map((d) =>
          d.name === action.payload.name ? { ...d, enhancements: action.payload.enhancements } : d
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
    return saved ? { ...initialState, ...saved } : initialState;
  } catch { return initialState; }
}

export function useArmy() {
  const [state, dispatch] = useReducer(armyReducer, undefined, loadInitial);
  useEffect(() => { localStorage.setItem(AUTO_KEY, JSON.stringify(state)); }, [state]);

  // One-time normalization of a pre-migration autosave: legacy faction keys and
  // MFM-era UPPERCASE/renamed detachment, enhancement and unit names are mapped
  // onto the canonical 40kdc names. Strict matching only — an unresolved name
  // is left as-is (the UI will show it at cost 0) rather than guessed.
  const migrateIfLegacy = () => {
    const mod = loadedModule();
    if (!mod) return;
    let saved;
    try { saved = JSON.parse(localStorage.getItem(AUTO_KEY)); } catch { return; }
    if (!saved) return;
    const faction = mod.resolveFactionKey(saved.faction);
    const data = mod.getData(faction);
    if (!data) return;
    let changed = faction !== saved.faction;
    const units = (saved.units || []).map((u) => {
      const unit = mod.resolveUnit(faction, u.unitName, false);
      if (unit && unit.name !== u.unitName) { changed = true; return { ...u, unitName: unit.name }; }
      return u;
    });
    const detachments = (saved.detachments || []).map((d) => {
      const det = mod.resolveDetachment(faction, d.name, false);
      if (!det) return d;
      const enhancements = (d.enhancements || []).map((en) => {
        const e = mod.resolveEnhancement(faction, en, det.id, false);
        return e && e.name !== en ? e.name : en;
      });
      if (det.name !== d.name || JSON.stringify(enhancements) !== JSON.stringify(d.enhancements || [])) {
        changed = true;
        return { ...d, name: det.name, enhancements };
      }
      return d;
    });
    if (!changed) return;
    const migrated = { ...saved, faction, units, detachments };
    try { localStorage.setItem(AUTO_KEY, JSON.stringify(migrated)); } catch { /* storage unavailable */ }
    dispatch({ type: 'LOAD_ARMY', payload: migrated });
  };

  return {
    state,
    setPointLimit: (limit) => dispatch({ type: 'SET_POINT_LIMIT', payload: limit }),
    setFaction: (faction) => dispatch({ type: 'SET_FACTION', payload: faction }),
    addDetachment: (det) => dispatch({ type: 'ADD_DETACHMENT', payload: det }),
    removeDetachment: (name) => dispatch({ type: 'REMOVE_DETACHMENT', payload: name }),
    updateDetachmentEnhancements: (name, enhancements) => dispatch({ type: 'UPDATE_DETACHMENT_ENHANCEMENTS', payload: { name, enhancements } }),
    addUnit: (unit) => dispatch({ type: 'ADD_UNIT', payload: unit }),
    removeUnit: (id) => dispatch({ type: 'REMOVE_UNIT', payload: id }),
    setName: (n) => dispatch({ type: 'SET_NAME', payload: n }),
    loadArmy: (s) => dispatch({ type: 'LOAD_ARMY', payload: s }),
    migrateIfLegacy,
  };
}
