// Item 37: which finish a component mesh takes. Pure. Columns and blocks keep the wall tile (the room's own look), grilles,
// railings and ladders are metal, spiral stairs plain; the material preset (`componentFinish`) and, in format 2, the object
// (`finish`) override. Colours here are sRGB like a preset; main.js turns them to linear.
export const COMPONENT_DEFAULTS = {
  metal: { kind: 'metal', colour: [0.55, 0.57, 0.6], roughness: 0.4 },
  plain: { kind: 'plain', colour: [0.78, 0.76, 0.72], roughness: 0.8 },
};
export const isTile = (f) => (f.kind ?? 'tile') === 'tile';
const BY_CLASS = { column: 'wall', vault: 'wall', prop: 'wall', grille: 'metal', spiralStair: 'plain', railing: 'metal', ladder: 'metal' };
const warned = new Set();

// marks: [first vertex, object, class] per component, in mesh order; the last one ends at end (vertices after it, like wall paths, are no
// component). Returns the finish name per vertex (null: the face keeps
// the rule of its class), or null when no vertex has one.
export function componentFinishes(marks, count, mat, finishes, end = count) {
  const own = new Array(count).fill(null), preset = mat.componentFinish || {};
  let any = false;
  marks.forEach(([first, o, cls], i) => {
    const set = o.finish ?? preset[cls];
    let name = set ?? BY_CLASS[cls === 'prop' && o.kind === 'grille' ? 'grille' : cls];
    if (name === 'wall' && set == null) return; // the room's own look, as before item 37
    if (!Object.hasOwn(finishes, name)) {
      if (!warned.has(name)) { warned.add(name); console.warn(`unknown finish "${name}": the wall finish is used`); }
      name = 'wall';
    }
    own.fill(name, first, i + 1 < marks.length ? marks[i + 1][0] : end);
    any = true;
  });
  return any ? own : null;
}

// the extra vertex attributes: roughness (-1: the material's), mottle strength and size
export const surfaceOf = (f) => (isTile(f) ? [-1, 0, 1] : [f.roughness, f.kind === 'stone' ? f.mottle : 0, f.kind === 'stone' ? f.mottleSize : 1]);

// Format 1 has no finish pass: colour, UV and the attributes are set in place on the component vertices.
export function paintComponents(surf, own, finishes, mat) {
  surf.rough = []; surf.mottle = []; surf.mottleSize = [];
  own.forEach((name, i) => {
    const f = name && finishes[name];
    const [r, m, s] = f ? surfaceOf(f) : [-1, 0, 1];
    surf.rough.push(r); surf.mottle.push(m); surf.mottleSize.push(s);
    if (!f) return;
    surf.col[3 * i] = f.colour[0]; surf.col[3 * i + 1] = f.colour[1]; surf.col[3 * i + 2] = f.colour[2];
    // without a grout: every fragment samples the middle of a tile
    if (!isTile(f)) { surf.uv[2 * i] = 0.5; surf.uv[2 * i + 1] = 0.5; }
    else { surf.uv[2 * i] *= mat.tileSize / f.tileSize; surf.uv[2 * i + 1] *= mat.tileSize / f.tileSize; }
  });
}
