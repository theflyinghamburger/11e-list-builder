# TODO

## Done
- 40kdc migration (2026-12-10): all faction data from the @alpaca-software/40kdc-data
  package (lazy ~15 MB chunk, never in the main bundle). Adapter + legacy key
  migration for saved armies; v2 id-based army state; package points-tier pricing;
  checkRoster validation + local DP check; roster pipeline (.ros/.rosz/.json import
  via importBattleScribe/tryImportRoster, .rosz export via the yellowscribe
  serializer with rosterSchema namespace injection so exports round-trip);
  keyword-driven unit sections; loadout-aware wargear steppers (dataset currently
  carries no loadout rules — UI degrades gracefully to wargear_costs options);
  footer credit "Powered by 40kdc-data". Legacy JSON faction files, Wahapedia
  datasheets/rules chunks and the MFM/Wahapedia scrapers deleted; cheerio dropped.
- Purpose-built print sheet (2026-08-23): PrintSheet.jsx — page 1 army summary,
  page 2+ rules/stratagems/enhancements (now from the package ability describer),
  one datasheet page per unit instance (now from unit profiles + weapons).
- Army save/load as JSON file, autosave to localStorage (legacy shapes migrate
  on load).
- Data validation gate (scripts/validate-data.js — package smoke check), mobile
  layout, print stylesheet.

## Next
- [ ] CI job running the scripts/test-*.js suite (no CI set up yet)

## Decisions
- Faction data lives upstream (wn-mitch/40kdc-data); no local faction files or
  scrapers. Data problems are fixed upstream and the package version bumped.
- Rules/enhancement/stratagem text comes from the package ability describer;
  Wahapedia is no longer a data source (supersedes the 2026-08 decision).
- Detachment names come from the dataset as-is; the old UPPERCASE convention is
  gone (legacy autosaves migrate via lenient name matching).
- The imperial-agents exclusion decision is moot: the faction list comes from
  the package; local JSON files are deleted.
- The loadout API is wired into the wargear UI but empty in the 11e dataset
  (0/1014 units carry loadout rules); steppers fall back to 0..modelCount until
  upstream populates it.
- .rosz export is YellowScribe-format (gameSystemId d6a9, datasheet-only —
  detachments/enhancements don't ride in it); New Recruit acceptance of that id
  is unverified. TTS relay (PROXY) unchanged.