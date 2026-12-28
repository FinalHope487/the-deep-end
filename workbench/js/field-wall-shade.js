// STAGE 4, showing
// What makes a wall look even or not: how its tiles are laid and how it is shaded by floor, ceiling and corners. Kept by itself
// because workbench/field-face-check.mjs does the same sums without a picture, to find where two pieces of one wall do not match.
// Whoever changes this brings look() there in line; the check fails until that is done.
// vAO: foot, top (field-mesh.js LIP: the lip of a step), the wall's two ends. vEx: band, sea, bits of its ends, length over which shadows run out / 2.5
export const WALL_TILES = 'vec2(3.0, 2.5)', COVE = '0.34';   // tiles to a metre along and up; how far the plaster comes down (m)
export const WALL_SHADE = `
    // how much there is of the floor's (x) and the ceiling's (y) shadow here: it runs out where they end (field-mesh.js, ends of a run)
    vec2 runsOut() {
      int e = int(vEx.z + 0.5); vec2 k = vec2(1.0);
      if ((e & 15) == 0) return k;
      vec2 end = smoothstep(0.0, max(0.05, vEx.w * 2.5), vec2(vUv.x - vAO.z, vAO.w - vUv.x));
      if (has(e, 0)) k.x *= end.x; if (has(e, 1)) k.y *= end.x; if (has(e, 2)) k.x *= end.y; if (has(e, 3)) k.y *= end.y;
      return k;
    }
    float coveOfWall(float high) { return vAO.y < 9000.0 && high > 0.004 ? 1.0 - clamp((vAO.y - vWorld.y) / high, 0.0, 1.0) : 0.0; }
    float wallShade() {
      float s = 1.0; vec2 there = runsOut(); int e = int(vEx.z + 0.5);
      if (vAO.x > -9000.0) s *= 1.0 - there.x * 0.45 * near(vWorld.y - vAO.x, 0.75);
      float top = vAO.y > 15000.0 ? vAO.y - 20000.0 : vAO.y;   // (of a riser: field-mesh.js LIP)
      if (top < 9000.0) s *= 1.0 - there.y * 0.38 * near(top - vWorld.y, 0.9);
      if (has(e, 4)) s *= 1.0 - 0.3 * near(vUv.x - vAO.z, 0.6);
      if (has(e, 5)) s *= 1.0 - 0.3 * near(vAO.w - vUv.x, 0.6);
      return s;
    }`;
