// STAGE 0, pure reckoning
// A finished area (Field.pack() in js/field.js) as bytes and back: what a worker would hand over, kept in a file. Everything comes
// back as it was: typed arrays, maps, sets, NaN, and what two places share is shared again.
//   [length of the text, u32][text: the tree as JSON][the typed arrays, one after another]
// In the tree a plain value is itself; [tag, ...] is all else. Numbers go column by column where they are made of rows (`rows`: array ->
// numbers to a row; else it is all one column). A column of few values is a list of these and a byte for each; any other goes byte
// plane by byte plane. So like stands beside like, and gzip leaves a fortieth of it
/* global TextEncoder, TextDecoder */
const KINDS = [Uint8Array, Uint16Array, Uint32Array, Int32Array, Float32Array, Float64Array];
const ODD = [undefined, NaN, Infinity, -Infinity, -0];

// one column: `from` holds its numbers, `wide` bytes each -> [how many different ones, or 0 where that did not help; its bytes]
function column(from, wide) {
  const n = from.length / wide, known = new Map(), which = new Uint8Array(n), list = [];
  if (wide > 1) for (let i = 0; i < n && list.length <= 256; i++) {
    let key = '';
    for (let b = 0; b < wide; b++) key += String.fromCharCode(from[i * wide + b]);
    if (!known.has(key)) { known.set(key, list.length); list.push(i); }
    which[i] = known.get(key);
  }
  if (list.length && list.length <= 256) {
    const out = new Uint8Array(list.length * wide + n);
    list.forEach((i, k) => out.set(from.subarray(i * wide, (i + 1) * wide), k * wide));
    out.set(which, list.length * wide);
    return [list.length, out];
  }
  const out = new Uint8Array(from.length);
  for (let i = 0; i < n; i++) for (let b = 0; b < wide; b++) out[b * n + i] = from[i * wide + b];
  return [0, out];
}

export function freeze(root, rows = new Map()) {
  const seen = new Map(), blocks = [];
  let size = 0;
  const put = (v) => {
    if (typeof v === 'function' || typeof v === 'symbol' || typeof v === 'bigint') throw new Error(`cannot keep a ${typeof v}`);
    if (typeof v !== 'object' || v === null) { const n = ODD.findIndex((o) => Object.is(o, v)); return n < 0 ? v : ['odd', n]; }
    if (seen.has(v)) return ['same', seen.get(v)];
    seen.set(v, seen.size);
    if (Array.isArray(v)) return ['list', ...Array.from(v, put)];
    if (v instanceof Map) return ['map', ...[...v].flatMap(([k, q]) => [put(k), put(q)])];
    if (v instanceof Set) return ['set', ...[...v].map(put)];
    if (ArrayBuffer.isView(v)) {
      const kind = KINDS.indexOf(v.constructor), row = rows.get(v) ?? 1, wide = v.BYTES_PER_ELEMENT, n = v.length;
      if (kind < 0 || n % row) throw new Error(`cannot keep a ${v.constructor.name} of ${n}`);
      const bytes = new Uint8Array(v.buffer, v.byteOffset, v.byteLength), few = [], m = n / row;
      for (let c = 0; c < row; c++) {
        const own = new Uint8Array(m * wide);
        for (let i = 0; i < m; i++) for (let b = 0; b < wide; b++) own[i * wide + b] = bytes[(i * row + c) * wide + b];
        const [k, out] = column(own, wide);
        few.push(k); blocks.push(out); size += out.length;
      }
      return ['numbers', kind, n, ...few];
    }
    if (Object.getPrototypeOf(v) !== Object.prototype) throw new Error(`cannot keep a ${v.constructor?.name}`);
    return Object.fromEntries(Object.entries(v).map(([k, q]) => [k, put(q)]));
  };
  const text = new TextEncoder().encode(JSON.stringify(put(root))), all = new Uint8Array(4 + text.length + size);
  new DataView(all.buffer).setUint32(0, text.length, true);
  all.set(text, 4);
  let at = 4 + text.length;
  for (const b of blocks) { all.set(b, at); at += b.length; }
  return all;
}

export function thaw(all) {
  const long = new DataView(all.buffer, all.byteOffset, 4).getUint32(0, true), seen = [];
  let at = 4 + long;
  const known = (v) => { seen.push(v); return v; };
  // (each is known before what it holds, in the order in which freeze() met them)
  const take = (v) => {
    if (typeof v !== 'object' || v === null) return v;
    if (!Array.isArray(v)) { const out = known({}); for (const k in v) out[k] = take(v[k]); return out; }
    const [tag, ...rest] = v;
    if (tag === 'odd') return ODD[rest[0]];
    if (tag === 'same') return seen[rest[0]];
    if (tag === 'list') { const out = known([]); for (const q of rest) out.push(take(q)); return out; }
    if (tag === 'map') { const out = known(new Map()); for (let i = 0; i < rest.length; i += 2) { const k = take(rest[i]); out.set(k, take(rest[i + 1])); } return out; }
    if (tag === 'set') { const out = known(new Set()); for (const q of rest) out.add(take(q)); return out; }
    if (tag !== 'numbers') throw new Error(`field-pack: ${tag}?`);
    const [kind, n, ...few] = rest, out = known(new KINDS[kind](n)), wide = out.BYTES_PER_ELEMENT, to = new Uint8Array(out.buffer), row = few.length, m = n / row;
    few.forEach((k, c) => {
      const list = at, which = at + k * wide;
      at += k ? k * wide + m : m * wide;
      if (at > all.length) throw new Error('field-pack: cut short');
      for (let i = 0; i < m; i++) for (let b = 0; b < wide; b++) to[(i * row + c) * wide + b] = k ? all[list + all[which + i] * wide + b] : all[list + b * m + i];
    });
    return out;
  };
  return take(JSON.parse(new TextDecoder().decode(all.subarray(4, 4 + long))));
}
