// Minimal React Server Components (Next.js App Router) payload reader.
//
// Requesting a page with the `RSC: 1` header returns the flight stream. Rows look like
// `<hexId>:<json>` (elements as ["$", type, key, props]), `<hexId>:T<hexLen>,<text>`
// for long text, or `<hexId>:I[...]` for client module refs. Element children
// reference other rows via "$L<id>" / "$<id>". We resolve those references into
// a plain tree: { type, key, props, children } nodes and strings.

// Parse a text/x-component flight stream (fetch the page with `RSC: 1`).
// Length-prefixed rows (`T<hexLen>,` text, `o<hexLen>,` etc.) count UTF-8 bytes,
// so work on a Buffer.
export function parseRows(flight) {
  const buf = Buffer.isBuffer(flight) ? flight : Buffer.from(flight, 'utf8');
  const rows = new Map();
  let i = 0;
  while (i < buf.length) {
    const colon = buf.indexOf(0x3a, i); // ':'
    if (colon < 0) break;
    const id = buf.toString('latin1', i, colon);
    const head = buf.toString('latin1', colon + 1, Math.min(colon + 24, buf.length));
    const lp = head.match(/^([A-Za-z])([0-9a-f]+),/);
    if (lp) {
      const start = colon + 1 + lp[0].length;
      const len = parseInt(lp[2], 16);
      if (lp[1] === 'T') rows.set(id, buf.toString('utf8', start, start + len));
      i = start + len;
      continue;
    }
    let nl = buf.indexOf(0x0a, colon);
    if (nl < 0) nl = buf.length;
    const body = buf.toString('utf8', colon + 1, nl);
    i = nl + 1;
    if (!/^[0-9a-f]+$/.test(id) || /^[A-Z]/.test(body)) continue; // I/HL/E rows, hints
    try {
      rows.set(id, JSON.parse(body));
    } catch {
      /* ignore malformed rows */
    }
  }
  return rows;
}

// Resolve references and convert ["$", type, key, props] into nodes.
export function buildTree(rows, rootId = '0') {
  const seen = new Map();
  const resolveRef = (id) => {
    if (seen.has(id)) return seen.get(id);
    seen.set(id, null); // cycle guard
    const v = conv(rows.get(id));
    seen.set(id, v);
    return v;
  };
  const conv = (v) => {
    if (typeof v === 'string') {
      if (v === '$undefined') return null;
      const m = v.match(/^\$L?([0-9a-f]+)$/);
      if (m && rows.has(m[1])) return resolveRef(m[1]);
      if (v.startsWith('$$')) return v.slice(1);
      return v;
    }
    if (Array.isArray(v)) {
      if (v[0] === '$' && v.length === 4 && typeof v[1] === 'string') {
        const props = v[3] || {};
        const { children, ...rest } = props;
        return { type: v[1], key: v[2], props: rest, children: flat(conv(children)) };
      }
      return v.map(conv);
    }
    if (v && typeof v === 'object') {
      const o = {};
      for (const [k, x] of Object.entries(v)) o[k] = conv(x);
      return o;
    }
    return v;
  };
  return conv(rows.get(rootId));
}

function flat(c) {
  if (c == null || c === false || c === true) return [];
  if (Array.isArray(c)) return c.flatMap(flat);
  return [c];
}

export const isNode = (n) => n && typeof n === 'object' && 'type' in n && Array.isArray(n.children);

export function text(n) {
  if (n == null || n === false || n === true) return '';
  if (typeof n === 'string' || typeof n === 'number') return String(n);
  if (Array.isArray(n)) return n.map(text).join('');
  if (isNode(n)) return n.children.map(text).join('');
  return '';
}

// Depth-first over nodes, descending into children and into props (client
// components receive server-rendered subtrees as props, e.g. tab panels).
export function* walk(n) {
  if (Array.isArray(n)) {
    for (const x of n) yield* walk(x);
    return;
  }
  if (!n || typeof n !== 'object') return;
  if (!isNode(n)) {
    for (const v of Object.values(n)) yield* walk(v);
    return;
  }
  yield n;
  for (const v of Object.values(n.props)) yield* walk(v);
  for (const c of n.children) yield* walk(c);
}

export const cls = (n) => (isNode(n) ? String(n.props.className || '') : '');
