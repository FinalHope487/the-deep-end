// STAGE 1: windows in the faces of masses
import { HALF } from './field-size.js';

// sun (js/field-plan.js character): capsule, sash, round, lone; row: tall lights side by side right over the water; slit: as thin as a hand, one here and there

const D4 = [[1, 0], [-1, 0], [0, 1], [0, -1]], r1 = (v) => Math.round(v * 10) / 10;

export function cutWindows(F) {
  const single = new Set();
  for (const [dx, dz] of D4) for (let c = -HALF + 4; c < HALF - 4; c++) {
    let run = [];
    const close = () => {
      if (run.length >= 5) {
        const [x, z, lo, t] = run[0], own = F.own[F.at(x, z)], Q = F.reaches[own], kind = Q.sun;
        // the sun stands in one quarter of the sky: a place has windows on one side only, one of the two that face it
        // (storeys of sashes look at each other across the place)
        const quarter = Math.floor(F.u(3, 3, 9972) * 4), side = Q.facing ?? (quarter + (F.u(own, 11, 9972) < 0.5 ? 0 : 1)) % 4, look = D4.findIndex(([a, b]) => a === dx && b === dz), to = [0, 2, 1, 3][side];
        if (kind && (look === to || (kind === 'sash' && look === (to ^ 1)))) {
          const w = F.wl[F.at(x, z)], y = r1(w === w ? Math.max(lo, w) : lo);
          const put = (at, y0, h, shape, wide = 0.9) => { if (y0 + h < t - 0.35) F.windows.push({ x: at[0], z: at[1], dx, dz, w: 1, y0, y1: y0 + h, shape, wide }); };
          const every = kind === 'row' ? 3 : kind === 'slit' ? 6 : 4, cells = run.slice(1, -1).filter(([a, c]) => (((dx ? c : a) % every) + every) % every === 1);
          if (kind === 'lone') { if (cells.length && !single.has(own)) { single.add(own); put(cells[cells.length >> 1], y + 0.6, 1.9, 'sash', 0.96); } } else for (const at of cells) {
            if (kind === 'capsule') { const h = Math.min(2.6, t - y - 1.1); if (h >= 1.5) put(at, y + 0.6, h, 'capsule', 0.84); if (t - y > 5.6) put(at, y + 4, 0.96, 'capsule', 0.96); }
            if (kind === 'round') put(at, y + 1.9, 0.96, 'capsule', 0.96);
            if (kind === 'row') put(at, y + 0.25, Math.min(3.8, t - y - 0.8), 'plain', 1.4);
            if (kind === 'slit') put(at, y + 0.5, Math.min(6, t - y - 1.1), 'plain', 0.3);
            if (kind === 'sash') for (let up = y + 1.2; up < t - 1.7; up += 2.6) put(at, up, 1.35, 'sash');
          }
        }
      }
      run = [];
    };
    for (let s = -HALF + 4; s < HALF - 4; s++) {
      const x = dx ? c : s, z = dx ? s : c, i = F.at(x, z), o = F.at(x - dx, z - dz), S = !F.mass[i] && F.mass[o] === 1 && F.cap[i] !== F.cap[i] ? F.column(x, z)[0] : null;
      let deep = Boolean(S) && S.hi - S.lo >= 3.4;
      for (let k = 1; k <= 3 && deep; k++) deep = F.inside(x - dx * k, z - dz * k) && !F.keep[F.at(x - dx * k, z - dz * k)] && F.mass[F.at(x - dx * k, z - dz * k)] === 1 && F.column(x - dx * k, z - dz * k).every((q) => q.hi <= S.lo || q.lo >= S.hi);
      if (!deep || (run.length && (Math.abs(run[0][2] - S.lo) > 0.01 || Math.abs(run[0][3] - S.hi) > 0.01))) close();
      if (deep) run.push([x, z, S.lo, S.hi]);
    }
    close();
  }
}
