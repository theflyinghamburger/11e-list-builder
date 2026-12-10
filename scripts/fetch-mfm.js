// Munitorum Field Manual scraper → local points overrides.
//
// Scrapes every faction page of the official points site
// (https://40k-rules.warhammer-community.com/en) and writes the values that
// differ from the embedded @alpaca-software/40kdc-data dataset to
// src/data/mfm-overrides.json. The adapter (src/data/40kdc.js) patches those
// values onto the dataset records at load, so every consumer (pricing, unit
// list, validation, print sheet, roster export) sees the official numbers.
//
// Matching is by id, not name: the dataset records carry the site's own UUIDs
// as `external_refs` ({namespace: 'mfm'}), and the site uses the same UUIDs as
// React keys on its unit/detachment/enhancement/wargear rows. Name matching is
// only a fallback.
//
// The site is a Next.js app; requesting a page with `RSC: 1` returns the React
// Server Components flight stream, which we parse into a tree (scripts/lib/rsc.js)
// instead of scraping rendered HTML.
//
// Usage:
//   node scripts/fetch-mfm.js                 # all factions → src/data/mfm-overrides.json
//   node scripts/fetch-mfm.js necrons orks    # only these pages (others' overrides kept)
//   node scripts/fetch-mfm.js --dry-run       # report only, write nothing
//   node scripts/fetch-mfm.js --from-dir DIR  # read DIR/<slug>.flight instead of fetching

import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  units, detachments, enhancements, weapons, wargear, factions, hostPointsTiers,
} from '@alpaca-software/40kdc-data';
import { parseRows, buildTree, walk, text, cls, isNode } from './lib/rsc.js';
import { normName } from '../src/utils/costs.js';

const BASE = 'https://40k-rules.warhammer-community.com';
const LANG = 'en';
const NON_FACTION_PAGES = new Set(['core-rules', 'update-log']);
const OUT = join(dirname(fileURLToPath(import.meta.url)), '../src/data/mfm-overrides.json');

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const fromDirIdx = args.indexOf('--from-dir');
const fromDir = fromDirIdx >= 0 ? args[fromDirIdx + 1] : null;
const onlySlugs = args.filter((a, i) => !a.startsWith('--') && !(fromDirIdx >= 0 && i === fromDirIdx + 1));

// Site slug → 40kdc faction id where they differ. (Not imported from
// src/data/40kdc.js: that module applies the overrides on import, and this
// script must diff against the pristine dataset.)
const SLUG_TO_FACTION = {
  'space-marines': 'adeptus-astartes',
  'imperial-agents': 'agents-of-the-imperium',
  'titan-legions': 'adeptus-titanicus',
  'chaos-titan-legions': 'titanicus-traitoris',
};
const resolveFactionKey = (slug) => SLUG_TO_FACTION[slug] ?? slug;

const UA = { 'User-Agent': 'Mozilla/5.0 (11e-list-builder points sync)' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchText(url, headers = {}) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { headers: { ...UA, ...headers } });
    if (res.ok) return Buffer.from(await res.arrayBuffer());
    if (attempt >= 3) throw new Error(`${url}: HTTP ${res.status}`);
    await sleep(1000 * attempt);
  }
}

async function factionSlugs() {
  if (fromDir) return readdirSync(fromDir).filter((f) => f.endsWith('.flight')).map((f) => f.slice(0, -7)).sort();
  const html = (await fetchText(`${BASE}/${LANG}`)).toString('utf8');
  const slugs = [...html.matchAll(new RegExp(`href="/${LANG}/([a-z0-9-]+)"`, 'g'))].map((m) => m[1]);
  return [...new Set(slugs)].filter((s) => !NON_FACTION_PAGES.has(s)).sort();
}

async function pageFlight(slug) {
  if (fromDir) return readFileSync(join(fromDir, `${slug}.flight`));
  return fetchText(`${BASE}/${LANG}/${slug}`, { RSC: '1' });
}

// --- page parsing -----------------------------------------------------------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const parsePts = (s) => {
  const all = [...String(s).matchAll(/(-?\d+)\s*pts\b/g)];
  return all.length ? parseInt(all.at(-1)[1], 10) : NaN;
};
// "YOUR UNIT COSTS" → any copy; "YOUR 1ST UNIT" → 1..1; "YOUR 1ST TO 2ND UNITS" → 1..2;
// "YOUR 3RD + UNIT" → 3..∞
function parseBand(header) {
  const m = header.toUpperCase().match(/YOUR\s+(\d+)(?:ST|ND|RD|TH)(?:\s*TO\s*(\d+)(?:ST|ND|RD|TH))?\s*(\+)?/);
  if (!m) return { min: 1, max: null };
  const min = parseInt(m[1], 10);
  return { min, max: m[3] ? null : parseInt(m[2] ?? m[1], 10) };
}
function parseModels(s) {
  const one = s.match(/(\d+)\s*models?\b/i);
  if (one && !/,/.test(s)) return parseInt(one[1], 10);
  // composite ("1 Sword Brother, 4 Neophytes, 5 Initiates") → total models
  const nums = s.match(/\d+/g);
  return nums ? nums.reduce((a, n) => a + parseInt(n, 10), 0) : NaN;
}
const leafTexts = (n) => [...walk(n)].filter((x) => x.type === 'span').map(text).map((s) => s.trim());

function parsePage(flight) {
  const rows = parseRows(flight);
  const trees = [...rows.keys()].map((k) => buildTree(rows, k));
  const seen = new Set();
  const cards = [];
  let version = null;
  for (const n of walk(trees)) {
    if (!version) {
      const t = n.children.find((c) => typeof c === 'string' && /^v\d+(\.\d+)*$/.test(c));
      if (t) version = t;
    }
    if (UUID.test(n.key || '') && /\bm-1\b.*flex-col/.test(cls(n)) && !seen.has(n.key)) {
      seen.add(n.key);
      cards.push(n);
    }
  }

  const page = { version, units: [], detachments: [] };
  for (const card of cards) {
    const [header, ...body] = card.children.filter(isNode);
    const headerSpans = leafTexts(header);
    const dp = headerSpans.map((s) => s.match(/^(\d+)\s*DP\b/)).find(Boolean);
    const name = (headerSpans[0] || text(header)).replace(/[▼▲]/g, '').trim();
    if (dp) {
      const det = { uuid: card.key, name, dp: parseInt(dp[1], 10), enhancements: [] };
      for (const n of walk(body)) {
        if (!UUID.test(n.key || '')) continue;
        const row = [...walk(n)].find((x) => /flex-row/.test(cls(x)));
        if (!row) continue;
        const [enhName, ptsText] = leafTexts(row);
        const pts = parsePts(ptsText);
        if (enhName && !isNaN(pts)) det.enhancements.push({ uuid: n.key, name: enhName, pts });
      }
      page.detachments.push(det);
      continue;
    }
    const unit = { uuid: card.key, name, tiers: [], wargear: [] };
    for (const group of body) {
      const head = text(group.children.find(isNode) || '').trim().toUpperCase();
      const lis = [...walk(group)].filter((x) => x.type === 'li');
      if (head === 'LEADER') {
        unit.leaderOf = leafTexts(group).filter((t) => t && t !== 'LEADER')
          .flatMap((t) => t.split(',')).map((t) => t.trim()).filter(Boolean);
      } else if (head.includes('WARGEAR')) {
        for (const li of lis) {
          const spans = leafTexts(li);
          const pts = parsePts(spans.at(-1));
          if (isNaN(pts)) continue;
          unit.wargear.push({ uuid: UUID.test(li.key || '') ? li.key : null, name: spans[0].replace(/^per\s+/i, ''), pts });
        }
      } else if (head.includes('COST')) {
        const band = parseBand(head);
        for (const li of lis) {
          const spans = leafTexts(li);
          const models = parseModels(spans[0] || '');
          const pts = parsePts(spans.at(-1));
          if (isNaN(models) || isNaN(pts)) {
            unit.errors = [...(unit.errors ?? []), `unparsed tier row: ${JSON.stringify(spans)}`];
            continue;
          }
          unit.tiers.push({ models, cost: pts, min: band.min, max: band.max });
        }
      }
    }
    page.units.push(unit);
  }
  return page;
}

// --- dataset indexes ----------------------------------------------------------

const rawOf = (o) => o?.raw ?? o;
// mfm UUID → records. Ids and UUIDs are NOT unique across factions: a shared
// datasheet (Chaos Rhino, Forgefiend, Tech-Priest Enginseer...) has one record
// per faction that fields it, all carrying the same UUID.
function mfmIndex(collection) {
  const idx = new Map();
  for (const r of collection) {
    for (const ref of rawOf(r).external_refs ?? []) {
      if (ref.namespace !== 'mfm') continue;
      if (!idx.has(ref.id)) idx.set(ref.id, []);
      idx.get(ref.id).push(r);
    }
  }
  return idx;
}
const unitByMfm = mfmIndex(units);
const detByMfm = mfmIndex(detachments);
const enhByMfm = mfmIndex(enhancements);
const itemByMfm = new Map([...mfmIndex(wargear), ...mfmIndex(weapons)]);
const factionOf = (r) => rawOf(r).faction_id ?? r.faction?.id;
// Prefer the record owned by the page's faction, else the only/first one.
const pick = (cands, factionId) => cands?.find((r) => factionOf(r) === factionId) ?? cands?.[0] ?? null;

// --- diffing ----------------------------------------------------------------

// Tier band normalised to [min, max|null]; dataset tiers without
// unit_count_min/max apply to every copy.
const bandKey = (min, max) => `${min ?? 1}-${max ?? ''}`;
const tierMatches = (t, s) => t.models === s.models || t.models_max === s.models
  || (t.models_max != null && s.models >= t.models && s.models <= t.models_max);

// New points table for `table` given scraped tiers, or null if unchanged.
function mergeTiers(table, site) {
  const used = new Set();
  const pairs = site.map((s) => {
    const i = table.findIndex((t, j) => !used.has(j)
      && bandKey(t.unit_count_min, t.unit_count_max) === bandKey(s.min, s.max) && tierMatches(t, s));
    if (i >= 0) used.add(i);
    return i;
  });
  const sameShape = pairs.every((i) => i >= 0) && used.size === table.length;
  if (sameShape) {
    if (pairs.every((i, k) => table[i].cost === site[k].cost)) return null;
    const out = table.map((t) => ({ ...t }));
    pairs.forEach((i, k) => { out[i].cost = site[k].cost; });
    return out;
  }
  // Structure changed (new size, new ordinal bands): rebuild from the site,
  // keeping model ranges ("6-10 models") where the dataset knows them — the
  // site only prints the top of a range.
  const tiered = site.some((s) => s.min !== 1 || s.max !== null);
  return site.map((s) => {
    const known = table.find((t) => tierMatches(t, s));
    const t = known?.models_max != null
      ? { models: known.models, models_max: known.models_max, cost: s.cost }
      : { models: s.models, cost: s.cost };
    if (tiered) { t.unit_count_min = s.min; t.unit_count_max = s.max; }
    return t;
  });
}

// --- additions: MFM entries the dataset lacks ----------------------------------
//
// A new record is cloned from the closest 40kdc record (stats, weapons,
// abilities, composition come from it) and then given the MFM name, UUID,
// points and leader targets. E.g. "Blood Angels Chaplain with Jump Pack" is
// based on the generic Chaplain with Jump Pack.

const slugify = (s) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Units a faction's army can field: its own plus its parent's (chapters).
function familyUnits(factionId) {
  const pid = rawOf(factions.find(factionId))?.parent_faction_id;
  return [...units].filter((u) => [factionId, pid].includes(factionOf(u)));
}

function unitAddition(u, factionId) {
  const fac = factions.find(factionId);
  const prefix = normName(fac?.name ?? '');
  let n = normName(u.name);
  if (prefix && n.startsWith(prefix) && n !== prefix) n = n.slice(prefix.length);
  const pool = familyUnits(factionId);
  const base = pick(pool.filter((x) => normName(x.name) === n), factionId);
  if (!base) return null;
  const braw = rawOf(base);
  const owner = factionOf(base);
  const name = n === normName(u.name) ? base.name : `${fac.name} ${base.name}`;
  const id = slugify(name);
  const leaderOf = (u.leaderOf ?? []).map((ln) => pick(pool.filter((x) => normName(x.name) === normName(ln)), factionId)?.id)
    .filter(Boolean);
  return {
    id,
    name,
    faction_id: owner,
    // Chapter variant of a parent datasheet carries the chapter's keywords so
    // the roster rules list it for that chapter only.
    faction_keywords: owner === factionId ? braw.faction_keywords : rawOf(fac).keywords.filter((k) => k !== 'Imperium'),
    mfm: u.uuid,
    base: { faction_id: owner, id: base.id },
    points: mergeTiers([], u.tiers),
    leaderOf: [...new Set(leaderOf)],
  };
}

// Root faction and every faction under it (adeptus-astartes + chapters).
function factionFamily(factionId) {
  const root = rawOf(factions.find(factionId))?.parent_faction_id ?? factionId;
  const ids = new Set([root, ...[...factions].filter((f) => rawOf(f).parent_faction_id === root).map((f) => f.id)]);
  return { root, ids };
}

function enhancementAddition(e, det) {
  const cands = [...enhancements].filter((x) => normName(x.name) === normName(e.name));
  const detFaction = new Map([...detachments].map((d) => [d.id, d.faction_id]));
  const { root, ids } = factionFamily(det.faction_id);
  const base = cands.find((x) => ids.has(detFaction.get(x.detachment_id))) ?? cands[0];
  if (!base) return null;
  // Detachment ids are shared across a family's factions and enhancements
  // attach by detachment_id, so one record serves every chapter.
  return {
    id: slugify(`${e.name}-${det.id}-${root}`),
    name: base.name,
    detachment_id: det.id,
    cost: e.pts,
    mfm: e.uuid,
    base: base.id,
  };
}

// Overrides are keyed by faction id then record id, because record ids repeat
// across factions (see mfmIndex).
function diffPages(pages) {
  const out = { units: {}, allied: {}, wargear: {}, enhancements: {}, detachments: {}, additions: { units: [], enhancements: [] } };
  const report = { unmatched: [], restructured: [], added: [], changes: 0 };
  const addedUuids = new Set();
  const set = (bucket, fid, id, v) => { (out[bucket][fid] ??= {})[id] = v; report.changes++; };
  const seenDet = new Set();
  const seenEnh = new Set(); // enhancement ids are unique; chapter pages repeat them
  const alliedSeen = []; // resolved after every page's native prices are known
  const nativeListed = new Set(); // owner/unitId listed on the owner's own page
  const scraped = new Set(pages.map((p) => p.factionId));

  for (const { slug, factionId, page } of pages) {
    const host = factions.find(factionId) ?? { id: factionId };
    for (const u of page.units) {
      if (u.errors) report.unmatched.push(`${slug}: ${u.name}: ${u.errors.join('; ')}`);
      let rec = pick(unitByMfm.get(u.uuid), factionId);
      if (!rec) {
        const cands = [...units].filter((x) => normName(x.name) === normName(u.name));
        rec = pick(cands, factionId);
      }
      if (!rec) {
        if (addedUuids.has(u.uuid)) continue;
        const add = unitAddition(u, factionId);
        if (add) {
          addedUuids.add(u.uuid);
          out.additions.units.push(add);
          report.added.push(`${slug}: unit ${add.name} (from ${add.base.faction_id}/${add.base.id})`);
        } else {
          addedUuids.add(u.uuid);
          report.unmatched.push(`${slug}: unit ${u.name} (${u.uuid}) — no 40kdc base record`);
        }
        continue;
      }
      if (!u.tiers.length) { report.unmatched.push(`${slug}: unit ${u.name}: no tiers parsed`); continue; }
      const raw = rawOf(rec);
      const owner = factionOf(rec);

      if (owner === factionId) {
        nativeListed.add(`${owner}/${rec.id}`);
        const merged = mergeTiers(raw.points ?? [], u.tiers);
        if (merged) {
          set('units', owner, rec.id, merged);
          if (merged.length !== (raw.points ?? []).length) report.restructured.push(`${slug}: ${rec.id}`);
        }
      } else {
        alliedSeen.push({ rec, raw, owner, host, tiers: u.tiers });
      }

      // Wargear surcharges only for the owner's page (allied pages repeat them).
      if (owner !== factionId) continue;
      for (const w of u.wargear) {
        const costs = raw.wargear_costs ?? [];
        let itemId = pick(itemByMfm.get(w.uuid), owner)?.id;
        if (!itemId || !costs.some((c) => c.item_id === itemId)) {
          const n = normName(w.name);
          const byName = costs.find((c) => {
            const id = normName(c.item_id.replace(/-/g, ' '));
            return id === n || id.startsWith(n) || n.replace(/S$/, '').endsWith(id) || id.endsWith(n.replace(/^TWIN/, '').replace(/S$/, ''));
          });
          itemId = byName?.item_id ?? itemId;
        }
        if (!itemId) { report.unmatched.push(`${slug}: wargear ${u.name} / ${w.name}`); continue; }
        const cur = costs.find((c) => c.item_id === itemId)?.cost;
        if (cur !== w.pts) set('wargear', owner, `${rec.id}/${itemId}`, w.pts);
      }
    }

    for (const d of page.detachments) {
      const det = pick(detByMfm.get(d.uuid), factionId)
        ?? [...detachments].find((x) => x.faction_id === factionId && normName(x.name) === normName(d.name));
      if (!det) { report.unmatched.push(`${slug}: detachment ${d.name} (${d.uuid})`); continue; }
      // Shared detachments (e.g. Deathwatch Support) repeat on every chapter page.
      const dkey = `${det.faction_id}/${det.id}`;
      if (seenDet.has(dkey)) continue;
      seenDet.add(dkey);
      if ((det.detachment_points ?? 0) !== d.dp) set('detachments', det.faction_id, det.id, d.dp);
      for (const e of d.enhancements) {
        const enh = pick(enhByMfm.get(e.uuid)?.filter((x) => x.detachment_id === det.id), factionId)
          ?? [...enhancements].find((x) => x.detachment_id === det.id && normName(x.name) === normName(e.name));
        if (!enh) {
          if (addedUuids.has(e.uuid)) continue;
          const add = enhancementAddition(e, det);
          if (add) {
            addedUuids.add(e.uuid);
            out.additions.enhancements.push(add);
            report.added.push(`${slug}: enhancement ${d.name} / ${add.name} (from ${add.base})`);
          } else report.unmatched.push(`${slug}: enhancement ${d.name} / ${e.name} — no 40kdc base record`);
          continue;
        }
        if (seenEnh.has(enh.id)) continue;
        seenEnh.add(enh.id);
        if ((enh.cost ?? 0) !== e.pts) set('enhancements', det.faction_id, enh.id, e.pts);
      }
    }
  }

  // Datasheets owned by another faction but listed on this page (chapter pages
  // list Adeptus Astartes datasheets). Only a price that differs from the
  // owner's (overridden) native table becomes an allied_points entry for this
  // host; `null` drops a stale package allied entry that now matches native.
  for (const { rec, raw, owner, host, tiers } of alliedSeen) {
    // Chapter-locked datasheets (Mephiston, Logan Grimnar...) are owned by
    // adeptus-astartes but only printed on their chapter's page: that price is
    // their native price.
    const key = `${owner}/${rec.id}`;
    if (scraped.has(owner) && !nativeListed.has(key)) {
      nativeListed.add(key);
      const merged = mergeTiers(raw.points ?? [], tiers);
      if (merged) set('units', owner, rec.id, merged);
    }
    const native = out.units[owner]?.[rec.id] ?? raw.points ?? [];
    const hasHostEntry = (raw.allied_points ?? []).some((t) => t.host_faction === host.id);
    const vsNative = mergeTiers(native, tiers);
    let v;
    if (!vsNative) v = hasHostEntry ? null : undefined;
    else v = hasHostEntry ? mergeTiers(hostPointsTiers(raw, host), tiers) ?? undefined : vsNative;
    if (v === undefined) continue;
    if (v) v = v.map(({ host_faction, ...t }) => t);
    ((out.allied[owner] ??= {})[rec.id] ??= {})[host.id] = v;
    report.changes++;
  }
  return { out, report };
}

// --- main -------------------------------------------------------------------

async function main() {
  const all = await factionSlugs();
  const slugs = onlySlugs.length ? onlySlugs : all;
  const pages = [];
  for (const slug of slugs) {
    const factionId = resolveFactionKey(slug);
    if (!factions.find(factionId)) {
      console.error(`! ${slug}: no 40kdc faction "${factionId}" — skipped`);
      continue;
    }
    const page = parsePage(await pageFlight(slug));
    if (!page.units.length) throw new Error(`${slug}: no unit cards parsed — site format may have changed`);
    console.error(`  ${slug.padEnd(22)} ${page.version ?? '?'}  units ${page.units.length}  detachments ${page.detachments.length}`);
    pages.push({ slug, factionId, page });
    if (!fromDir) await sleep(300);
  }

  const { out, report } = diffPages(pages);

  // Partial runs keep the other factions' existing overrides.
  let prev = null;
  if (onlySlugs.length && existsSync(OUT)) prev = JSON.parse(readFileSync(OUT, 'utf8'));
  const versions = { ...(prev?.versions ?? {}) };
  for (const p of pages) versions[p.factionId] = p.page.version;
  const sortKeys = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
  // Additions are keyed by MFM UUID; a partial run replaces those it re-scraped.
  const mergeAdditions = (old = [], fresh) => {
    const ids = new Set(fresh.map((a) => a.mfm));
    return [...old.filter((a) => !ids.has(a.mfm)), ...fresh].sort((a, b) => a.id.localeCompare(b.id));
  };
  // Partial runs: replace only the scraped factions' entries.
  const scraped = new Set(pages.map((p) => p.factionId));
  const merge = (k) => {
    const kept = Object.fromEntries(Object.entries(prev?.[k] ?? {}).filter(([fid]) => !scraped.has(fid) || k === 'allied'));
    const m = { ...kept };
    for (const [fid, v] of Object.entries(out[k])) m[fid] = k === 'allied' ? { ...(m[fid] ?? {}), ...v } : v;
    return sortKeys(Object.fromEntries(Object.entries(m).map(([f, v]) => [f, sortKeys(v)])));
  };
  const result = {
    source: `${BASE}/${LANG}`,
    fetchedAt: new Date().toISOString(),
    datasetVersion: JSON.parse(readFileSync(new URL('../node_modules/@alpaca-software/40kdc-data/package.json', import.meta.url))).version,
    versions: sortKeys(versions),
    units: merge('units'),
    allied: merge('allied'),
    wargear: merge('wargear'),
    enhancements: merge('enhancements'),
    detachments: merge('detachments'),
    additions: {
      units: mergeAdditions(prev?.additions?.units, out.additions.units),
      enhancements: mergeAdditions(prev?.additions?.enhancements, out.additions.enhancements),
    },
  };

  const count = (k) => Object.values(out[k]).reduce((a, v) => a + Object.keys(v).length, 0);
  console.error(`\nchanges vs dataset: units ${count('units')}, allied ${count('allied')},` +
    ` wargear ${count('wargear')}, enhancements ${count('enhancements')}, detachments ${count('detachments')},` +
    ` additions ${out.additions.units.length + out.additions.enhancements.length}`);
  for (const [label, list] of [['restructured tiers', report.restructured], ['added from a 40kdc base', report.added], ['unmatched (skipped)', report.unmatched]]) {
    if (!list.length) continue;
    console.error(`\n${label} (${list.length}):`);
    for (const l of list) console.error(`  ${l}`);
  }
  if (dryRun) return;
  writeFileSync(OUT, JSON.stringify(result, null, 2) + '\n');
  console.error(`\nwrote ${OUT}`);
}

main().catch((err) => {
  console.error('Error:', err.message);
  process.exit(1);
});
