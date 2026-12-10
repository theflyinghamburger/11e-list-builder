// Unit type → section. Order is priority: a unit appears in the first section
// whose keyword it carries. Keywords come from the 40kdc dataset (unit record
// `keywords`), surfaced on the legacy unit shape by the adapter.
export const SECTIONS = [
  { title: 'EPIC HERO', keywords: ['Epic Hero'] },
  { title: 'CHARACTERS', keywords: ['Character'] },
  { title: 'INFANTRY', keywords: ['Infantry'] },
  { title: 'VEHICLES', keywords: ['Vehicle', 'Aircraft', 'Walker', 'Titanic'] },
  { title: 'MOUNTED', keywords: ['Mounted'] },
];

export const OTHER_SECTION = 'OTHER';

// Groups units into the 5 sections + OTHER. Sections end up in priority order;
// callers drop empty groups (e.g. while searching). Units without a matching
// keyword (Fortification, Daemon-only, unknown) fall through to OTHER.
export function groupUnits(unitList) {
  const groups = SECTIONS.map((s) => ({ ...s, units: [] }));
  const other = { title: OTHER_SECTION, units: [] };
  for (const u of unitList) {
    const keywords = u.keywords || [];
    const target = groups.find((s) => s.keywords.some((k) => keywords.includes(k))) || other;
    target.units.push(u);
  }
  return [...groups, other];
}