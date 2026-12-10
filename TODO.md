# TODO

## Done
- Wahapedia rules & stratagems (2026-08-23): scraper (scripts/fetch-wahapedia-rules.js), 23
  folder chunks (src/data/rules/) with army rules, detachment rules, stratagems, enhancement
  text, errata; lazy getRules loader; DetachmentSelector shows army-rules panel, per-detachment
  rules & stratagems, Wahapedia-sourced enhancement tooltips. Coverage enforced by validate-data.js.
- Wahapedia datasheets (2026-08-23): scraper (scripts/fetch-wahapedia.js), 23 folder chunks
  covering all 1439 MFM units (src/data/datasheets/), lazy loader + DatasheetModal with info
  buttons in unit browser and army list. Coverage enforced by validate-data.js.
- 29 factions scraped from MFM (scripts/fetch-mfm.js), prices current at 2026-08-22 re-scrape
- Detachments, DP budget, enhancements, leader/support validation
- Per-instance tiered pricing (tiered.split recorded at scrape time)
- Army save/load as JSON file, autosave to localStorage
- Data validation gate (scripts/validate-data.js), mobile layout, print stylesheet
- Purpose-built print sheet (2026-08-23): PrintSheet.jsx replaces the old right-panel
  print CSS — page 1 army summary (detachments + doctrine + enhancements, units with
  wargear + tier markers, grand total), page 2+ army rules + per-detachment rules/
  stratagems/enhancements, then one datasheet page per unit instance. Verified via
  headless Chrome CDP matrix (scripts run ad hoc, not committed). Known quirk:
  titan-legions resolves to rules/adeptus-titanicus.json whose armyRules are polluted
  with core-rules text and a "Disable Ads" block — printed verbatim, re-scrape later.
- YellowScribe import/export (2026-08-23; rebuilt 2026-12-10 on the 40kdc package):
  src/utils/roster.js converts army state to/from canonical 40kdc Roster objects.
  .ros/.rosz import via the package's importBattleScribe, .json via tryImportRoster
  (New Recruit JSON, ListForge, GW app); .rosz export via the package yellowscribe
  serializer with the rosterSchema namespace injected so exports round-trip.
  Phase 2 helpers for 8-hex TTS codes via a user-deployed relay (proxy/
  yellowscribe-worker.js, CORS relay to yellowscribe.link; PROXY constant in
  yellowscribe.js, code buttons hidden while empty). Known limits: the yellowscribe
  format is datasheet-only — detachments/enhancements don't ride in the .rosz (the
  TTS contract carries neither) — and its gameSystemId is d6a9 (YellowScribe's
  requirement); New Recruit acceptance of that id is unverified. Self-check: node
  scripts/test-yellowscribe.js against real NR fixtures in scripts/fixtures/.

## Next
- [ ] CI job running node scripts/validate-data.js (optional; no CI set up yet)
- [ ] Custom factions UI (would need addFaction in src/data/index.js)
- [ ] Imperial Agents: imperial-agents.json has every unit twice with conflicting
      costs (MFM page duplication). Left as-is deliberately — resolve against the
      codex only if someone actually plays the faction.

## Decisions
- imperial-agents.json is excluded from re-scrapes (duplicate data, faction unused).
- Detachment names stay UPPERCASE (changing casing orphans saved army files).
- Rules data comes from Wahapedia (only source with per-detachment stratagems + rule text);
  Crusade Rules and Boarding Actions are out of scope by design.
- MFM↔Wahapedia name drift (e.g. "The Ephemeral Tome", "(Aura)") resolved with bidirectional
  normalized-substring matching in both validator and UI. Three Wahapedia typos left as-is
  (tooltip only): orks "Gitfinder Googlez", votann "Dêlvwerke Navigator",
  astra-militarum "Sharp eyes, Light fingers".
- rules file keyed by MFM detachment name where the two sources disagree (DET_OVERRIDES in
  the scraper; genestealer-cults "Brood Brothers Auxilia").
