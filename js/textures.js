// Procedural canvas textures: pool tiles, water ripples, glow, silhouette.
import * as THREE from 'three';
import { ATLAS_W, ATLAS_H, cellRect } from './levels.js';

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// 1 texture repeat = 1 m = 8×8 small tiles. The grout is a dark recessed line (shadowed on its upper-left lip) and
// each glazed tile carries a small bright highlight, so the floor reads as wet ceramic rather than flat paint
export function makeTileTexture() {
  const t = canvasTex(256, 256, (g, w) => {
    const n = 8, s = w / n;
    g.fillStyle = '#6f858f';
    g.fillRect(0, 0, w, w);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const v = 238 + ((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1 + 1) % 1 * 14;
      const x0 = x * s + 1.5, y0 = y * s + 1.5, sz = s - 3;
      g.fillStyle = `rgb(${v | 0},${(v + 3) | 0},${(v + 5) | 0})`;
      g.fillRect(x0, y0, sz, sz);
      const grad = g.createLinearGradient(x * s, y * s, x * s + s, y * s + s);
      grad.addColorStop(0, 'rgba(255,255,255,0.35)');
      grad.addColorStop(0.5, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.fillRect(x0, y0, sz, sz);
      // recessed seam: a dark inner edge along the top and left, a faint one along the bottom and right
      g.fillStyle = 'rgba(30,52,62,0.38)';
      g.fillRect(x0, y0, sz, 1.5); g.fillRect(x0, y0, 1.5, sz);
      g.fillStyle = 'rgba(30,52,62,0.14)';
      g.fillRect(x0, y0 + sz - 1, sz, 1); g.fillRect(x0 + sz - 1, y0, 1, sz);
      // glaze highlight
      const hx = x0 + sz * 0.3, hy = y0 + sz * 0.3, spot = g.createRadialGradient(hx, hy, 0, hx, hy, sz * 0.34);
      spot.addColorStop(0, 'rgba(255,255,255,0.8)');
      spot.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = spot;
      g.fillRect(x0, y0, sz, sz);
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// seamless pattern from periodic sines on a 2π torus: `shape(k)` maps the 0..1 line strength to a grey value
function torusPattern(shape, srgb) {
  const t = canvasTex(256, 256, (g, w, h) => {
    const img = g.createImageData(w, h);
    const P = Math.PI * 2;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = (x / w) * P, v = (y / h) * P;
      const a = Math.sin(3 * u + 2 * Math.sin(2 * v)) + Math.sin(4 * v + 2 * Math.sin(3 * u + v)) + Math.sin(2 * (u + v) + Math.sin(5 * u));
      const c = shape(Math.max(0, 1 - Math.abs(a) * 0.9));
      const i = (y * w + x) * 4;
      img.data[i] = c * 0.9; img.data[i + 1] = c; img.data[i + 2] = c; img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  });
  if (!srgb) t.colorSpace = THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// the water surface keeps only a faint, soft ripple (the caustics moved down onto the pool floor)
export function makeRippleTexture() {
  return torusPattern((k) => 226 + k * k * 29, true);
}

// thin bright network lines, read as data by the floor shader (linear, not sRGB)
export function makeCausticTexture() {
  return torusPattern((k) => Math.pow(k, 4) * 255, false);
}

// a sunbeam seen from the side: bright through the middle, fading to nothing at both edges
export function makeBeamTexture() {
  const t = canvasTex(64, 4, (g, w, h) => {
    const img = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w, v = Math.pow(Math.sin(Math.PI * u), 1.6) * 255, i = (y * w + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  });
  t.colorSpace = THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

export function makeGlowTexture() {
  return canvasTex(128, 128, (g, w) => {
    const grad = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.25, 'rgba(255,255,255,0.45)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, w);
  });
}

export function makeSilhouetteTexture() {
  // drawn at 2x and blurred inside the texture (no post-process), with room round the figure so the blur is not cut off
  return canvasTex(128, 256, (g) => {
    g.fillStyle = '#000';
    g.filter = 'blur(5px)';
    g.scale(2, 2);
    g.beginPath(); g.ellipse(32, 16, 9, 11, 0, 0, Math.PI * 2); g.fill();          // head
    g.beginPath();
    g.moveTo(18, 30); g.quadraticCurveTo(32, 25, 46, 30);                           // shoulders
    g.lineTo(48, 70); g.lineTo(42, 72); g.lineTo(41, 120); g.lineTo(34, 120); g.lineTo(32, 80);
    g.lineTo(30, 120); g.lineTo(23, 120); g.lineTo(22, 72); g.lineTo(16, 70);
    g.closePath(); g.fill();
  });
}

// Sign atlas, 512×1024: text plates (128×64) and pictures (128×128) placed by cellRect in levels.js; cell order = SIGN there.
// The 8×8 corner at the end of the first 512 rows stays solid white for lamps and windows.
export function makeSignAtlas() {
  const FONT = '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif';
  const t = canvasTex(ATLAS_W, ATLAS_H, (g) => {
    g.clearRect(0, 0, ATLAS_W, ATLAS_H);
    const plate = (i, bg, fg, lines, opt = {}) => {
      const [x, y] = cellRect(i);
      g.save();
      g.translate(x, y);
      if (bg) {
        g.fillStyle = bg; g.fillRect(3, 5, 122, 54);
        g.strokeStyle = fg; g.lineWidth = 2.5; g.strokeRect(6, 8, 116, 48);
      }
      g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
      if (opt.fade) g.globalAlpha = opt.fade;
      lines.forEach(([text, size, dy]) => { g.font = `600 ${size}px ${FONT}`; g.fillText(text, 64, 32 + dy); });
      g.restore();
    };
    const chalk = (draw, i, textCell = false) => {
      const [x, y] = cellRect(i);
      g.save(); g.translate(x, y);
      g.strokeStyle = 'rgba(70,74,80,0.85)'; g.fillStyle = 'rgba(70,74,80,0.85)'; g.lineWidth = 4; g.lineCap = 'round'; g.lineJoin = 'round';
      draw(); g.restore();
    };
    plate(0, '#f3c623', '#1d1d1d', [['小心地滑', 21, -7], ['CAUTION  WET FLOOR', 10, 15]]);
    plate(1, '#f4f6f7', '#1f5fa8', [['水深 0.4M', 22, -4], ['DEPTH', 10, 17]]);
    plate(2, '#f4f6f7', '#c42b25', [['深水區', 20, -10], ['禁止跳水', 18, 13]]);
    plate(3, '#f4f6f7', '#245a8c', [['2F 觀景池', 21, -4], ['↑ UPSTAIRS', 10, 17]]);
    plate(4, '#e9eef0', '#2b3a44', [['淋浴間', 21, -4], ['SHOWER', 10, 17]]);
    plate(5, '#f4f6f7', '#c42b25', [['請勿奔跑', 21, -4], ['NO RUNNING', 10, 17]]);
    plate(6, '#e9eef0', '#2b3a44', [['置物櫃', 21, -4], ['LOCKERS', 10, 17]]);
    plate(7, '#24705a', '#f2f2ee', [['大廳', 22, -4], ['MAIN HALL', 10, 17]]);
    plate(8, '#24705a', '#f2f2ee', [['觀景池', 22, -4], ['TERRACE POOL', 10, 17]]);
    plate(9, '#24705a', '#f2f2ee', [['機房', 22, -4], ['PLANT ROOM', 10, 17]]);
    plate(10, '#24705a', '#f2f2ee', [['深水池', 22, -4], ['DEEP POOL', 10, 17]]);
    plate(11, '#1f8a4c', '#f2f2ee', [['出口', 22, -4], ['EXIT', 11, 17]]);
    plate(12, '#e8ecec', '#1f5fa8', [['水深 9.0M', 22, -4], ['DEPTH', 10, 17]], { fade: 0.85 });
    plate(13, '#e8ecec', '#245a8c', [['3F', 22, -4], ['↑ UPSTAIRS', 10, 17]], { fade: 0.8 });
    plate(14, '#ecebe6', '#3a3a3a', [['請勿回頭', 21, -4], ['DO NOT LOOK BACK', 9, 17]], { fade: 0.75 });
    chalk(() => {   // tally marks + a line of chalk
      for (let k = 0; k < 9; k++) { g.beginPath(); g.moveTo(14 + k * 7, 10); g.lineTo(12 + k * 7, 28); g.stroke(); }
      g.beginPath(); g.moveTo(10, 24); g.lineTo(76, 14); g.stroke();
      g.font = `500 18px ${FONT}`; g.textAlign = 'left'; g.fillText('還有一層', 18, 50);
    }, 15, true);
    // pictures
    const pic = (i) => cellRect(i);
    {   // 16: guide arrow (points right)
      const [x, y] = pic(16);
      g.fillStyle = '#24705a'; g.fillRect(x + 6, y + 6, 116, 116);
      g.fillStyle = '#f2f2ee'; g.beginPath();
      g.moveTo(x + 24, y + 52); g.lineTo(x + 70, y + 52); g.lineTo(x + 70, y + 30); g.lineTo(x + 106, y + 64);
      g.lineTo(x + 70, y + 98); g.lineTo(x + 70, y + 76); g.lineTo(x + 24, y + 76); g.closePath(); g.fill();
    }
    const prohibit = (i, figure) => {
      const [x, y] = pic(i);
      g.save(); g.translate(x + 64, y + 64);
      g.fillStyle = '#f4f6f7'; g.beginPath(); g.arc(0, 0, 58, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#1d1d1d'; g.fillStyle = '#1d1d1d'; g.lineWidth = 6; g.lineCap = 'round';
      figure();
      g.strokeStyle = '#c42b25'; g.lineWidth = 10;
      g.beginPath(); g.arc(0, 0, 50, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.moveTo(-35, -35); g.lineTo(35, 35); g.stroke();
      g.restore();
    };
    prohibit(17, () => {   // no diving: figure arcing into water
      g.beginPath(); g.arc(-14, -22, 7, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.moveTo(-10, -14); g.quadraticCurveTo(10, -10, 16, 12); g.stroke();
      g.beginPath(); g.moveTo(-30, 26); g.quadraticCurveTo(-15, 18, 0, 26); g.quadraticCurveTo(15, 34, 30, 26); g.stroke();
    });
    prohibit(18, () => {   // no running
      g.beginPath(); g.arc(4, -28, 7, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.moveTo(2, -19); g.lineTo(-4, 4); g.lineTo(10, 26); g.moveTo(-4, 4); g.lineTo(-20, 22);
      g.moveTo(0, -12); g.lineTo(-16, -2); g.moveTo(0, -12); g.lineTo(16, -4); g.stroke();
    });
    prohibit(19, () => {   // ??? a head looking back over its shoulder
      g.beginPath(); g.arc(0, -16, 12, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.moveTo(-12, 30); g.lineTo(-10, 2); g.lineTo(10, 2); g.lineTo(12, 30); g.fill();
      g.lineWidth = 4; g.beginPath(); g.arc(0, -16, 22, Math.PI * 0.9, Math.PI * 1.6); g.stroke();
      g.beginPath(); g.moveTo(-22, -30); g.lineTo(-24, -20); g.lineTo(-14, -22); g.stroke();
    });
    chalk(() => { g.beginPath(); g.arc(64, 64, 40, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.arc(50, 54, 4, 0, Math.PI * 2); g.arc(78, 54, 4, 0, Math.PI * 2); g.fill(); g.beginPath(); g.arc(64, 66, 22, 0.2, Math.PI - 0.2); g.stroke(); }, 20);
    chalk(() => {   // duck
      g.beginPath(); g.ellipse(60, 78, 34, 20, 0, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.arc(82, 46, 15, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.moveTo(96, 46); g.lineTo(112, 50); g.lineTo(96, 54); g.stroke();
      g.beginPath(); g.arc(86, 42, 2.5, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.moveTo(14, 104); g.quadraticCurveTo(40, 96, 64, 104); g.quadraticCurveTo(88, 112, 114, 104); g.stroke();
    }, 21);
    chalk(() => {   // three stick figures holding hands
      for (const [cx, s] of [[30, 1], [64, 0.8], [98, 1]]) {
        g.beginPath(); g.arc(cx, 40, 9 * s, 0, Math.PI * 2); g.stroke();
        g.beginPath(); g.moveTo(cx, 50); g.lineTo(cx, 82); g.lineTo(cx - 10, 108); g.moveTo(cx, 82); g.lineTo(cx + 10, 108); g.stroke();
      }
      g.beginPath(); g.moveTo(12, 66); g.lineTo(116, 66); g.stroke();
    }, 22);
    {   // 23: damp handprints
      const [x, y] = pic(23);
      g.save(); g.translate(x, y);
      g.fillStyle = 'rgba(90,110,120,0.75)';
      for (const [hx, hy, rot] of [[44, 70, -0.25], [86, 52, 0.2]]) {
        g.save(); g.translate(hx, hy); g.rotate(rot);
        g.beginPath(); g.ellipse(0, 10, 15, 19, 0, 0, Math.PI * 2); g.fill();
        for (const [fx, fy, l] of [[-13, -10, 14], [-5, -16, 18], [4, -17, 19], [12, -12, 15]]) { g.beginPath(); g.ellipse(fx, fy - l / 2, 3.6, l / 2 + 2, 0, 0, Math.PI * 2); g.fill(); }
        g.beginPath(); g.ellipse(17, 10, 4, 10, -0.7, 0, Math.PI * 2); g.fill();
        g.restore();
      }
      g.fillRect(40, 92, 4, 22); g.fillRect(84, 74, 3, 30);   // drips
      g.restore();
    }
    // ---- batch 4: floors that are not there, odd rules, graffiti ----
    plate(24, '#e9eef0', '#2b3a44', [['B7', 28, -6], ['地下七樓', 11, 16]]);
    plate(25, '#e9eef0', '#2b3a44', [['13F', 26, -6], ['十三樓', 11, 16]], { fade: 0.9 });
    plate(26, '#e8ecec', '#2b3a44', [['9¾', 27, -6], ['九又四分之三樓', 10, 16]], { fade: 0.85 });
    plate(27, '#f4f6f7', '#c42b25', [['請勿回應', 17, -9], ['水中的呼喊', 17, 11]]);
    plate(28, '#f4f6f7', '#245a8c', [['聽見自己的名字', 12, -11], ['請繼續往前走', 12, 4], ['KEEP WALKING', 8, 19]]);
    plate(29, '#f4f6f7', '#1f5fa8', [['池中無人時', 14, -10], ['請勿下水', 17, 10]]);
    plate(30, '#ecebe6', '#3a3a3a', [['救生員目前', 13, -11], ['在水裡', 20, 9]], { fade: 0.8 });
    plate(31, '#ecebe6', '#3a3a3a', [['本池已於', 14, -12], ['1987 年關閉', 14, 4], ['CLOSED', 8, 19]], { fade: 0.75 });
    chalk(() => {   // the same line written over and over
      g.font = `500 11px ${FONT}`; g.textAlign = 'left';
      for (let k = 0; k < 5; k++) g.fillText('我不會再回答了', 10 + (k % 2) * 3, 12 + k * 12);
    }, 32, true);
    chalk(() => {   // half crossed out
      g.font = `500 14px ${FONT}`; g.textAlign = 'left'; g.fillText('我們一直都在這裡', 8, 24);
      g.lineWidth = 3;
      for (const dy of [-2, 3]) { g.beginPath(); g.moveTo(6, 20 + dy); g.lineTo(34, 17 + dy); g.lineTo(62, 22 + dy); g.stroke(); }
      g.font = `500 12px ${FONT}`; g.fillText('(沒有人)', 56, 52);
    }, 33, true);
    chalk(() => { g.font = `500 17px ${FONT}`; g.textAlign = 'left'; g.fillText('不要數階梯', 12, 24); g.font = `500 11px ${FONT}`; g.fillText('已經數到 41', 14, 50); }, 34, true);
    chalk(() => { g.font = `500 14px ${FONT}`; g.textAlign = 'left'; g.fillText('水下面', 14, 20); g.fillText('有人在寫字', 14, 42); g.lineWidth = 3; g.beginPath(); g.moveTo(8, 54); g.quadraticCurveTo(40, 46, 70, 54); g.quadraticCurveTo(100, 62, 120, 54); g.stroke(); }, 35, true);
    {   // 40: children's painted handprints, small and in bright colours
      const [x, y] = pic(40);
      g.save(); g.translate(x, y);
      const hand = (hx, hy, rot, s, col) => {
        g.save(); g.translate(hx, hy); g.rotate(rot); g.scale(s, s); g.fillStyle = col;
        g.beginPath(); g.ellipse(0, 10, 15, 19, 0, 0, Math.PI * 2); g.fill();
        for (const [fx, fy, l] of [[-13, -10, 14], [-5, -16, 18], [4, -17, 19], [12, -12, 15]]) { g.beginPath(); g.ellipse(fx, fy - l / 2, 3.6, l / 2 + 2, 0, 0, Math.PI * 2); g.fill(); }
        g.beginPath(); g.ellipse(17, 10, 4, 10, -0.7, 0, Math.PI * 2); g.fill();
        g.restore();
      };
      hand(30, 36, -0.2, 0.55, '#d84a4a'); hand(66, 30, 0.15, 0.5, '#e8b92e'); hand(98, 40, -0.1, 0.52, '#3c78d8');
      hand(44, 82, 0.2, 0.5, '#4cae6a'); hand(82, 88, -0.25, 0.55, '#b4569c');
      g.restore();
    }
    chalk(() => {   // a tall thin figure with arms down to the floor, and a small one beside it
      g.beginPath(); g.ellipse(48, 22, 11, 14, 0, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.moveTo(48, 36); g.lineTo(48, 82); g.moveTo(48, 44); g.lineTo(26, 74); g.lineTo(22, 112); g.moveTo(48, 44); g.lineTo(70, 74); g.lineTo(74, 112);
      g.moveTo(48, 82); g.lineTo(40, 118); g.moveTo(48, 82); g.lineTo(58, 118); g.stroke();
      g.beginPath(); g.arc(98, 78, 7, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.moveTo(98, 85); g.lineTo(98, 104); g.lineTo(92, 118); g.moveTo(98, 104); g.lineTo(104, 118); g.stroke();
    }, 41);
    chalk(() => {   // rows of tiny figures, every head turned the same way
      g.lineWidth = 3;
      for (let row = 0; row < 3; row++) for (let col = 0; col < 5; col++) {
        const cx = 16 + col * 24 + (row % 2) * 8, cy = 18 + row * 36;
        g.beginPath(); g.arc(cx, cy, 5, 0, Math.PI * 2); g.stroke();
        g.beginPath(); g.moveTo(cx, cy + 5); g.lineTo(cx, cy + 19); g.lineTo(cx - 5, cy + 29); g.moveTo(cx, cy + 19); g.lineTo(cx + 5, cy + 29); g.moveTo(cx, cy + 9); g.lineTo(cx - 7, cy + 17); g.moveTo(cx, cy + 9); g.lineTo(cx + 7, cy + 17); g.stroke();
      }
    }, 42);
    chalk(() => {   // a pool seen from the side, a head just above the water
      g.strokeRect(10, 40, 108, 66);
      g.beginPath(); g.moveTo(14, 60); g.quadraticCurveTo(30, 52, 46, 60); g.quadraticCurveTo(62, 68, 78, 60); g.quadraticCurveTo(94, 52, 114, 60); g.stroke();
      g.beginPath(); g.arc(66, 52, 9, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.moveTo(66, 70); g.lineTo(66, 98); g.stroke();
      g.font = `600 22px ${FONT}`; g.textAlign = 'left'; g.fillText('?', 96, 30);
    }, 43);
    // ---- 2026-10-19: things a pool should not have on its walls ----
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    // a symbol of a script nobody reads: two to four strokes from rings, bars, diamonds, hooks and dots in a box of `s`
    const glyph = (cx, cy, s) => {
      g.save(); g.translate(cx, cy); g.lineWidth = Math.max(1.6, s * 0.12); g.lineCap = 'round';
      const k = 2 + ((rnd() * 3) | 0);
      for (let i = 0; i < k; i++) {
        const t = (rnd() * 6) | 0, a = (rnd() - 0.5) * s * 0.5, b = (rnd() - 0.5) * s * 0.5, q = s * (0.18 + rnd() * 0.22);
        g.beginPath();
        if (t === 0) g.arc(a, b, q, 0, Math.PI * 2);
        else if (t === 1) { g.moveTo(-s / 2.4, b); g.lineTo(s / 2.4, b); }
        else if (t === 2) { g.moveTo(a, b - q); g.lineTo(a + q, b); g.lineTo(a, b + q); g.lineTo(a - q, b); g.closePath(); }
        else if (t === 3) { g.moveTo(a, -s / 2.4); g.lineTo(a, s / 3); g.quadraticCurveTo(a, s / 2.2, a + q, s / 2.4); }
        else if (t === 4) { g.arc(a, b, q * 0.35, 0, Math.PI * 2); g.fill(); continue; }
        else { g.moveTo(a - q, b - q); g.lineTo(a + q, b + q); g.moveTo(a + q, b - q); g.lineTo(a - q, b + q); }
        g.stroke();
      }
      g.restore();
    };
    const glyphRow = (x0, y, n, s, col) => { g.strokeStyle = col; g.fillStyle = col; for (let i = 0; i < n; i++) glyph(x0 + i * s * 1.15, y, s); };
    const big = (i) => cellRect(i);   // 256 × 256
    {   // 48: holes, packed close, in an uneven patch of skin-coloured damp
      const [x, y] = big(48);
      g.save(); g.translate(x + 128, y + 128);
      g.fillStyle = 'rgba(176,150,128,0.55)';
      g.beginPath(); for (let k = 0; k <= 24; k++) { const a = (k / 24) * Math.PI * 2, rr = 104 + Math.sin(a * 5) * 10 + Math.sin(a * 3 + 1) * 8; g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } g.fill();
      const holes = [];
      for (let t = 0; t < 3000 && holes.length < 260; t++) {
        const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * 96, rr = 2.5 + rnd() * rnd() * 9, hx = Math.cos(a) * d, hy = Math.sin(a) * d;
        if (holes.every(([px, py, pr]) => Math.hypot(px - hx, py - hy) > pr + rr + 1.5)) holes.push([hx, hy, rr]);
      }
      for (const [hx, hy, rr] of holes) {
        g.fillStyle = 'rgba(214,190,170,0.9)'; g.beginPath(); g.arc(hx, hy, rr + 1.6, 0, Math.PI * 2); g.fill();
        g.fillStyle = 'rgba(48,28,22,0.95)'; g.beginPath(); g.arc(hx + 0.4, hy + 0.6, rr, 0, Math.PI * 2); g.fill();
      }
      g.restore();
    }
    {   // 49: eyes, dozens of them, all looking the same way
      const [x, y] = big(49);
      g.save(); g.translate(x, y);
      for (let t = 0, n = 0; t < 900 && n < 70; t++) {
        const ex = 18 + rnd() * 220, ey = 18 + rnd() * 220, w = 7 + rnd() * 11;
        if (Math.hypot(ex - 128, ey - 128) > 118) continue;
        n++;
        g.fillStyle = 'rgba(236,232,222,0.92)'; g.strokeStyle = 'rgba(40,40,44,0.9)'; g.lineWidth = 1.6;
        g.beginPath(); g.ellipse(ex, ey, w, w * 0.48, 0, 0, Math.PI * 2); g.fill(); g.stroke();
        g.fillStyle = 'rgba(20,20,24,0.95)'; g.beginPath(); g.arc(ex + w * 0.35, ey, w * 0.32, 0, Math.PI * 2); g.fill();
      }
      g.restore();
    }
    {   // 50: hundreds of small handprints, in damp grey
      const [x, y] = big(50);
      g.save(); g.translate(x, y);
      for (let k = 0; k < 220; k++) {
        const hx = 14 + rnd() * 228, hy = 14 + rnd() * 228;
        g.save(); g.translate(hx, hy); g.rotate((rnd() - 0.5) * 1.4); g.scale(0.22 + rnd() * 0.12, 0.22 + rnd() * 0.12);
        g.fillStyle = `rgba(${60 + rnd() * 30},${70 + rnd() * 30},${78 + rnd() * 30},${0.55 + rnd() * 0.35})`;
        g.beginPath(); g.ellipse(0, 10, 15, 19, 0, 0, Math.PI * 2); g.fill();
        for (const [fx, fy, l] of [[-13, -10, 14], [-5, -16, 18], [4, -17, 19], [12, -12, 15]]) { g.beginPath(); g.ellipse(fx, fy - l / 2, 3.6, l / 2 + 2, 0, 0, Math.PI * 2); g.fill(); }
        g.beginPath(); g.ellipse(17, 10, 4, 10, -0.7, 0, Math.PI * 2); g.fill();
        g.restore();
      }
      g.restore();
    }
    {   // 51: a seed head of pits on a sunflower spiral, the pits growing towards the rim
      const [x, y] = big(51);
      g.save(); g.translate(x + 128, y + 128);
      g.fillStyle = 'rgba(120,128,96,0.6)'; g.beginPath(); g.arc(0, 0, 112, 0, Math.PI * 2); g.fill();
      for (let k = 1; k < 420; k++) {
        const a = k * 2.39996, d = 5.2 * Math.sqrt(k), rr = 1.6 + d / 32;
        if (d > 106) break;
        g.fillStyle = 'rgba(30,26,20,0.92)'; g.beginPath(); g.arc(Math.cos(a) * d, Math.sin(a) * d, rr, 0, Math.PI * 2); g.fill();
      }
      g.restore();
    }
    plate(52, '#e8ecec', '#1f5fa8', [['水深 -4039493M', 15, -4], ['DEPTH', 10, 17]]);
    plate(53, '#e8ecec', '#1f5fa8', [['水深 -0.4M', 22, -4], ['DEPTH', 10, 17]], { fade: 0.9 });
    {   // 54: one depth written over and over until it fills the plate
      const [x, y] = cellRect(54);
      g.save(); g.translate(x, y);
      g.fillStyle = '#e8ecec'; g.fillRect(3, 5, 122, 54);
      g.fillStyle = '#1f5fa8'; g.font = `600 8px ${FONT}`; g.textAlign = 'left'; g.textBaseline = 'middle';
      for (let row = 0; row < 6; row++) for (let col = 0; col < 4; col++) g.fillText('0.4M', 6 + col * 30 + (row % 2) * 6, 10 + row * 9);
      g.restore();
    }
    const glyphPlate = (i, bg, fg, n, s, dy = 0) => {
      const [x, y] = cellRect(i);
      g.save(); g.translate(x, y);
      g.fillStyle = bg; g.fillRect(3, 5, 122, 54);
      g.strokeStyle = fg; g.lineWidth = 2.5; g.strokeRect(6, 8, 116, 48);
      glyphRow(64 - ((n - 1) * s * 1.15) / 2, 32 + dy, n, s, fg);
      g.restore();
    };
    glyphPlate(55, '#f4f6f7', '#1f5fa8', 4, 20);
    {   // 56: a caution plate whose words have turned into symbols
      glyphPlate(56, '#f3c623', '#1d1d1d', 5, 15, -7);
      const [x, y] = cellRect(56);
      g.save(); g.translate(x, y); glyphRow(26, 47, 8, 8, '#1d1d1d'); g.restore();
    }
    glyphPlate(57, '#24705a', '#f2f2ee', 3, 22);
    plate(58, '#e9eef0', '#2b3a44', [['第 -1 層', 22, -6], ['FLOOR -1', 10, 16]]);
    const BLUE = ['#f4f6f7', '#1f5fa8'], GREY = ['#e9eef0', '#2b3a44'], RED = ['#f4f6f7', '#c42b25'];
    [['水深 0.2M', 'DEPTH', BLUE], ['水深 0.7M', 'DEPTH', BLUE], ['水深 1.1M', 'DEPTH', BLUE], ['水深 1.35M', 'DEPTH', BLUE],
      ['淋浴間 02', 'SHOWER 02', GREY], ['淋浴間 07', 'SHOWER 07', GREY], ['置物櫃 001-060', 'LOCKERS', GREY], ['置物櫃 113-180', 'LOCKERS', GREY],
      ['更衣室', 'CHANGING ROOM', GREY], ['失物招領', 'LOST AND FOUND', GREY], ['本池換水中', 'REFILLING', RED], ['請先沖腳', 'RINSE YOUR FEET', BLUE],
      ['救生員休息中', 'NO LIFEGUARD', RED], ['閉館 21:00', 'CLOSING TIME', GREY], ['第 4 泳道', 'LANE 4', BLUE], ['請清點同行人數', 'COUNT YOUR PARTY', RED],
    ].forEach(([text, sub, [bg, fg]], k) => plate(60 + k, bg, fg, [[text, text.length > 5 ? 15 : 20, -5], [sub, 9, 17]]));
    plate(59, '#e9eef0', '#2b3a44', [['B∞', 28, -6], ['地下無限樓', 10, 16]], { fade: 0.9 });
    g.fillStyle = '#ffffff'; g.fillRect(504, 504, 8, 8);
  });
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearFilter;
  return t;
}
