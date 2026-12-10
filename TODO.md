# TODO

## Done
- MFM points overrides (2026-12-10): scripts/fetch-mfm.js scrapes the new official
  points site (40k-rules.warhammer-community.com, MFM v1.7) via its RSC flight
  stream, matches by MFM UUID (dataset external_refs), and writes only values
  that differ from the package to src/data/mfm-overrides.json; the adapter
  patches them onto raw records at load. First sync: 304 unit tier tables,
  15 wargear costs, 23 enhancements, 8 detachment DP costs, 10 stale chapter
  allied tables dropped.
- MFM unit sizes authoritative (2026-12-10): the scraper rebuilds a unit's tier
  table whenever the MFM's listed sizes differ from the dataset's, not only when
  prices differ. The dataset's ranges ("4-6 models") offered sizes the MFM
  doesn't allow (Kataphron Destroyers 3/4 → 3/6); 164 units corrected, no
  roster unit keeps a range.
- MFM additions (2026-12-10): MFM entries missing from 40kdc are cloned from the
  closest 40kdc record and given MFM name/UUID/points/leader targets: Blood
  Angels Chaplain with Jump Pack (base: Chaplain with Jump Pack), Beacon Angelis
  in Deathwatch Support (base: Black Spear Task Force's Beacon Angelis).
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

### Wargear options + per-character enhancements (planned 2026-12-10)
Build order 0 → 1 → 2 (the enhancement wargear check needs real loadouts).
- [x] Phase 0 — loadout lookup fix (done 2026-12-10): `getLoadoutView` passed the unit view to
  `dataset.loadoutOf`, which keys on `unit.faction_id` (views lack it), so
  every lookup missed. With the raw record all 1014 units resolve to MFM
  loadout rules (1006 with a base loadout). `unit.wargear` becomes the full
  loadout (whole-unit counts incl. defaults; pricing unchanged — only
  `wargear_costs` items charge). State v3: v2 sparse extras are completed via
  `loadout.complete()`. validate.js sends the full loadout to checkRoster.
  Add-form steppers cover optional items only and re-complete on each click
  (taking a chainsword swaps out the knife); lists show changes vs default.
  Every unit's default loadout passes checkRoster at every size.
  scripts/test-loadout.js.
- [x] Phase 1 — wargear editor (done 2026-12-10): `UnitConfigurator` shared
  by the UnitList add form and a new Edit (✎) row in ArmyList. Built on the
  MFM loadout *slots* (composition.loadout), not the wargear option records:
  slots are the same structure loadout.check() validates (spike: 944/1014
  units use plain slots only; limits 148, uniform 24, multi-pick 44,
  alternate 2 — all left to check()). A slot one model fills once is a
  select; otherwise per-choice "models taking it" steppers. Counts are base
  − default + choice per take (no search: Coldstar Commander 54 ms open,
  26 ms per click, was 360/320). `unit.wargearPicks` stores the form state;
  counts-only units (imports, earlier saves) recover picks via `inferPicks`
  (>95% of legal loadouts dataset-wide), else show "Imported loadout" +
  reset. Units with no form at a size keep the priced-item steppers.
- [x] Phase 2 — enhancements on characters (done 2026-12-10): state v4,
  `unit.enhancementId` (one per unit); detachments no longer list them.
  v3 saves migrate most-constrained pick first to the first eligible free
  bearer; picks with none are dropped into `state.notices` (dismissible).
  Picker in UnitConfigurator: `enhancementOptions` (canTakeEnhancement) over
  the selected detachments; picks used up elsewhere (max_targets) are listed
  disabled with their bearer; characters with no detachment get a hint.
  DetachmentSelector lists "enhancement → bearer" read-only. Removing a
  detachment clears its enhancements from bearers. checkRoster validates
  (non-character, keyword groups, over max targets, wrong detachment, …);
  army-level violations with a unitIndex are now attributed to that unit and
  checker ids are replaced by names. Roster JSON carries enhancement +
  enhancement_points both ways. scripts/test-enhancements.js.
- [x] Phase 3 — print sheet (done 2026-12-10): summary rows show the
  bearer's enhancement + loadout changes; each datasheet page shows the
  enhancement, a Loadout section from `loadoutGroups` (per-model lines via
  loadout.groups(), ≤3 ms per unit; one-model units as one line) and weapon
  tables limited to carried weapons (rows now carry weapon ids; falls back
  to all rows when nothing matches, e.g. unresolved imports).
- [ ] Wargear abilities of uncarried items still print (Captain's Relic
  Shield): unit ability_ids don't say which item grants them — needs an
  upstream link before the print sheet can filter them.
- [x] Warlord selection (done 2026-12-10): `army.warlordId` (one per army).
  ♛ toggle on army-list rows `canBeWarlord` allows (Character or a datasheet
  that permits a non-Character Warlord; not `cannot_be_warlord` unless a
  selected detachment names it). checkRoster's `no-warlord` is no longer
  filtered (skipped for an empty army); Supreme Commander, detachment
  mandatory Warlord and `bearer_cannot_be_warlord` come from the checker,
  with datasheet ids named. Removing the Warlord unsets it. Roster
  is_warlord both ways; print sheet marks the Warlord.
  scripts/test-warlord.js.
- [x] Tests: scripts/test-loadout.js, scripts/test-enhancements.js,
  test-yellowscribe.js (enhancements ride on bearers after NR import).
- [x] Leader / support attachment (done 2026-12-10): `unit.attachedTo` (army
  instance id of the bodyguard). "Attached to" picker in UnitConfigurator for
  units with an attachment role (`attachmentRole`, incl. conditional roles);
  options are army units in `bodyguardIds` (leader-attachment data + roster
  conditions + enhancement grants). Support characters show "required";
  checkRoster flags leader-must-attach / leader-attachment-illegal on the
  character's row. Removing a bodyguard detaches its characters. Roster
  leader_attachment both ways (import maps the bodyguard datasheet to the
  first instance not already led). scripts/test-attachments.js.
- [ ] Damned Legionnaires (MFM, all Space Marine pages) has no 40kdc record to
  base it on — needs a datasheet upstream. Local additions (Blood Angels
  Chaplain with Jump Pack, Deathwatch Support Beacon Angelis) should also land
  upstream with real datasheet data.
- [ ] CI job running the scripts/test-*.js suite (no CI set up yet)

## Decisions
- Faction data lives upstream (wn-mitch/40kdc-data); no local faction files.
  Exception (2026-12-10, supersedes "no scrapers"): official points are scraped
  locally into src/data/mfm-overrides.json because upstream lags MFM releases.
  Non-points data problems are still fixed upstream.
- Chapter pricing: overrides fill allied_points (host_faction) correctly, but
  app pricing (unitPoints) still uses native points only. MFM v1.7 has no
  chapter-specific prices, so this is moot until GW adds them again.
- Rules/enhancement/stratagem text comes from the package ability describer;
  Wahapedia is no longer a data source (supersedes the 2026-08 decision).
- Detachment names come from the dataset as-is; the old UPPERCASE convention is
  gone (legacy autosaves migrate via lenient name matching).
- The imperial-agents exclusion decision is moot: the faction list comes from
  the package; local JSON files are deleted.
- Loadouts (2026-12-10, supersedes "loadout API empty"): the dataset carries
  MFM loadout rules for all 1014 units; the earlier "0/1014" was an adapter
  bug (`loadoutOf` needs the raw record — it keys on `faction_id`). State v3
  stores the full loadout in `unit.wargear`. `loadout.complete()` can take
  ~200 ms on large option trees (Tau Commanders), so the UI never calls it
  per render — only per click / size change. `base()`/`bounds()` memoize.
- .rosz export is YellowScribe-format (gameSystemId d6a9, datasheet-only —
  detachments/enhancements don't ride in it); New Recruit acceptance of that id
  is unverified. TTS relay (PROXY) unchanged.