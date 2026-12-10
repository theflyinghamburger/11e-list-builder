# AGENTS.md

## Project

Warhammer 40k 11e army list builder. 36 factions. Vite + React, no TypeScript.
Faction data comes from the `@alpaca-software/40kdc-data` npm package (embedded
11e dataset, lazy-loaded ~15 MB chunk). Points/DP/enhancement costs are overlaid
with official values scraped from the Munitorum Field Manual
(`src/data/mfm-overrides.json`).

## Commands

| Command | Description |
|---------|-------------|
| `npm run dev` | Dev server |
| `npm run build` | Production build → `dist/` |
| `npm run preview` | Preview production build |
| `node scripts/fetch-mfm.js` | Scrape official points (40k-rules.warhammer-community.com) → `src/data/mfm-overrides.json`. Args: faction slugs, `--dry-run`, `--from-dir DIR` |
| `node scripts/validate-data.js` | Dataset smoke check against the package; fails on unapplied MFM overrides (exit 1 on errors) |
| `node scripts/test-40kdc.js` | Adapter self-check (faction scoping, leader/support oracle) |
| `node scripts/test-attachments.js` | Leader/support attachment self-check: roles, eligibility, validation, roster round trip (assert-based) |
| `node scripts/test-costs.js` | Tiered pricing self-check (assert-based) |
| `node scripts/test-enhancements.js` | Per-bearer enhancements self-check: eligibility, v3→v4 migration, points, validation, roster round trip (assert-based) |
| `node scripts/test-loadout.js` | Loadout views, state-v3 full loadouts, slot form/picks self-check (assert-based) |
| `node scripts/test-sections.js` | Unit section grouping self-check (assert-based) |
| `node scripts/test-warlord.js` | Warlord selection self-check: eligibility, validation, roster round trip (assert-based) |
| `node scripts/test-yellowscribe.js` | Roster import/export self-check vs real NR fixtures (assert-based) |

No lint, typecheck, or test framework configured.

## Structure

- `src/data/40kdc.js` — adapter over the 40kdc package: faction keys (legacy
  aliases resolved), faction-scoped unit/detachment/enhancement lookups,
  chapter roster rules, legacy-shaped `getData`, pricing helpers, legacy
  autosave migration. Patches `mfm-overrides.json` onto the dataset's raw
  records at module load (`applyMfmOverrides`).
- `src/data/mfm-overrides.json` — generated, do not hand-edit. Official values
  that differ from the package, keyed by owning faction id → record id
  (`units` tiers, `allied` host tables, `wargear` `unit/item`, `enhancements`,
  `detachments` DP), plus `additions`: MFM entries the dataset lacks, cloned
  from the closest 40kdc record (stats/weapons/abilities/composition) and given
  the MFM name, UUID, points and leader targets. The adapter inserts them into
  the package's collection indexes (`applyMfmAdditions`).
- `scripts/fetch-mfm.js` + `scripts/lib/rsc.js` — MFM scraper. Fetches each
  faction page as a Next.js RSC flight stream (`RSC: 1` header) and matches
  rows to dataset records by the site's UUIDs (records' `external_refs`
  namespace `mfm`); names are only a fallback.
- `src/data/index.js` — lazy facade: `load()`, `loadedModule()`, sync/async
  accessors. The package is dynamically imported so it stays in its own chunk
  (never statically import it in main-bundle code — go through the facade).
- `src/hooks/useArmy.js` — central state via `useReducer`. Army state v4:
  units/detachments/enhancements referenced by 40kdc ids; `unit.wargear` is
  the unit's full loadout (whole-unit counts, defaults included) and
  `unit.wargearPicks` the editor's slot picks (optional),
  `unit.enhancementId` the carried enhancement (detachments don't list
  them), `unit.attachedTo` the instance id of the unit a Leader/Support
  character is attached to; `army.warlordId` the Warlord's instance id.
  Older autosaves/imports migrate on load (`migrateArmy`: v1 → v2 ids
  → v3 completed loadouts → v4 enhancements on bearers; dropped picks land in
  `state.notices`).
- `src/components/UnitConfigurator.jsx` — model count + wargear + enhancement + attachment editor
  (MFM loadout slots via the adapter's `getLoadoutForm`/`loadoutFromPicks`),
  used by the unit browser's add form and the army list's Edit row.
- `src/components/` — UI components. `App.jsx` wires layout: setup (top),
  unit list (left), army list (right). Footer carries the required
  40kdc-data credit.
- `src/utils/validate.js` — army composition validation (package `checkRoster`
  + local DP check; 3000-pt armies have no package battle size).
- `src/utils/costs.js` — point cost calculation (package points tiers + wargear;
  enhancements via `assignedEnhancements` over the units).
- `src/utils/dpBudget.js` — DP budget by point limit (1000→2, 2000→3, 3000→4).
- `src/utils/roster.js` — roster pipeline: v2 army state ↔ canonical 40kdc
  Roster; .ros/.rosz/.json import and .rosz export (package yellowscribe
  serializer + rosterSchema namespace injection so exports round-trip).
- `src/utils/sections.js` — unit section grouping from dataset keywords.
- `scripts/fixtures/` — real New Recruit .ros/.rosz/.json fixtures for tests.
- `TODO.md` — phased implementation plan. Check before adding features to
  avoid duplicating in-progress work.

## Faction data

Factions, units, detachments, enhancements, stratagems and datasheets come
from the embedded 40kdc dataset. Points are the exception: when GW publishes a
new MFM, run `node scripts/fetch-mfm.js`, then the `scripts/test-*.js` suite
(price-literal assertions follow the official values), and commit the
regenerated `src/data/mfm-overrides.json`. Entries with no 40kdc base record
are reported as "unmatched" and skipped. After bumping the package, re-run
the scraper so overrides shrink to what upstream still lacks. Missing
units/detachments (reported as "unmatched" by the scraper) and other data
problems are fixed upstream at https://github.com/wn-mitch/40kdc-data. Rules
text is generated by the package's ability describer (the dataset stores no
GW rules prose). Licensing: enrichment data is CC BY 4.0 — public deployments
must keep the "Powered by 40kdc-data" footer credit.