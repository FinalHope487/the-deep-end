import { court } from './trials/court.js';
import { weave } from './trials/weave.js';
import { OPENNESS_LABELS, FLOOR_LABELS } from './trials/weave-v2.js';
import { diagram } from './weave-plans.js';

const EYE_HEIGHT = 1.6;
const layered = new URLSearchParams(location.search).has('weave');
if (layered) {
  document.body.classList.add('weave');
  document.title = document.querySelector('h1').textContent = '立體試走';
  const nav = document.querySelector('nav');
  nav.lastElementChild.href = '#legacy-weave';
  nav.lastElementChild.textContent = '舊版 1–12 ↓';
  const courtLink = nav.children[1];
  courtLink.href = '/courts.html';
  courtLink.textContent = '舊版池庭對照';
  document.querySelector('aside span:nth-child(3)').textContent = '樓板與樓梯';
  document.querySelector('p').textContent = '點照片或樓層圖進入對應視角，虛線標出剖面位置。大場景請用低畫質光照貼圖。';
}

const main = document.querySelector('main');
const views = [['main', '入口'], ['deep', '深入'], ['back', '回望']];

// Pick the camera standing on the given floor level (matching diagram markers).
function cameraAtLevel(room, level, fallback = 'main') {
  const cams = room.objects.filter(o => o.type === 'camera');
  const exact = cams.find(c => Math.abs(c.pos[1] - EYE_HEIGHT - level) <= 0.01);
  if (exact) return exact.name;
  let best = null, bestDiff = Infinity;
  for (const c of cams) {
    const diff = Math.abs(c.pos[1] - EYE_HEIGHT - level);
    if (diff < bestDiff) { bestDiff = diff; best = c.name; }
  }
  return best ?? fallback;
}

function plan(room) {
  const canvas = document.createElement('canvas');
  canvas.width = 800;
  canvas.height = 450;
  canvas.setAttribute('aria-label', '平面圖，從入口試走');
  const ctx = canvas.getContext('2d');
  const { plan: planGrid, floor } = room.grids;
  const w = planGrid[0].length, d = planGrid.length;
  const scale = Math.min(15, Math.floor(414 / d), Math.floor(600 / w));
  ctx.save();
  ctx.translate(Math.round(400 - w * scale / 2), Math.round(225 - d * scale / 2));
  ctx.scale(scale, scale);
  for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) {
    ctx.fillStyle = planGrid[z][x] === '#' ? '#34515c' : { 0: '#42c6c6', 1: '#cdd8d0', 9: '#f1bb73' }[floor[z][x]];
    ctx.fillRect(x, z, 1, 1);
  }
  for (const o of room.objects) {
    if (o.type === 'stairs') {
      for (let x = o.x[0]; x <= o.x[1]; x++) {
        ctx.fillStyle = x % 2 ? '#edbe80' : '#ad7137';
        ctx.fillRect(x, o.z[0], 1, o.z[1] - o.z[0] + 1);
      }
    }
    if (o.type === 'column') {
      ctx.fillStyle = '#34515c';
      ctx.beginPath();
      ctx.arc(...o.center, o.baseSize / 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  for (const [i, [name]] of views.entries()) {
    const { pos: [x, , z], look: [a, , b] } = room.objects.find(o => o.type === 'camera' && o.name === name);
    ctx.save();
    ctx.translate(x, z);
    ctx.scale(1 / scale, 1 / scale);
    ctx.fillStyle = '#10222a';
    ctx.save();
    ctx.rotate(Math.atan2(b - z, a - x));
    ctx.beginPath();
    ctx.moveTo(29, 0);
    ctx.lineTo(9, 10);
    ctx.lineTo(9, -10);
    ctx.fill();
    ctx.restore();
    ctx.beginPath();
    ctx.arc(0, 0, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 22px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText(String(i + 1), 0, 8);
    ctx.restore();
  }
  ctx.restore();
  ctx.fillStyle = '#b0c8cc';
  ctx.fillRect(24, 34, scale * 5, 3);
  ctx.font = '22px system-ui';
  ctx.fillText('5 m', 24, 64);
  return canvas;
}

function buildRow(seed) {
  const model = layered ? weave(seed) : null;
  const room = model?.source ?? court(seed), section = document.createElement('section');
  section.id = 'seed-' + seed;
  if (model && model.openness !== undefined) {
    section.dataset.openness = String(model.openness);
    section.dataset.floors = String(model.floors);
  }
  const w = room.grids.plan[0].length, d = room.grids.plan.length, h = room.ceiling;
  const header = document.createElement('header'), title = document.createElement('h2');
  title.textContent = 'Seed ' + seed;
  if (model) {
    if (model.openness !== undefined) {
      title.textContent += `　${OPENNESS_LABELS[model.openness]} · ${FLOOR_LABELS[model.floors]}`;
    } else {
      title.textContent += '　' + ['水上迴廊', '多層中庭', '錯層建築群'][model.tier];
    }
  }
  const dims = document.createElement('span');
  dims.textContent = `範圍 ${w} × ${d} m　${model ? '總高' : '層高'} ${h} m`;
  header.append(title, dims);
  let strip = document.createElement('div');
  strip.className = 'strip';
  section.append(header, strip);
  const add = (element, name, text) => {
    const link = document.createElement('a'), label = document.createElement('span');
    link.href = '/index.html?sheet=' + room.id + '&camera=' + name;
    label.textContent = text;
    link.setAttribute('aria-label', 'Seed ' + seed + ' ' + text);
    link.append(element, label);
    strip.append(link);
  };
  if (model) {
    const bake = document.createElement('a');
    bake.href = '/index.html?sheet=' + room.id + '&method=m2&quality=low';
    bake.textContent = '試走光照貼圖低畫質版';
    header.append(bake);
    const floors = model.floors ?? (model.tier === 2 ? 3 : 2);
    const groundLevel = room.floorStep;
    add(diagram(model, groundLevel), cameraAtLevel(room, groundLevel, 'main'), floors === 1 ? '水岸平面' : '水岸 · 1F');
    if (floors >= 2) {
      const midLabel = (model.openness !== undefined ? (floors === 3 ? '中層' : '二層') : '迴廊') + ' · ' + model.high + ' m';
      add(diagram(model, model.high), cameraAtLevel(room, model.high, 'deep'), midLabel);
    }
    if (floors === 3) {
      const topLabel = (model.openness !== undefined ? '頂層' : '上層') + ' · ' + model.upper + ' m';
      add(diagram(model, model.upper), cameraAtLevel(room, model.upper, 'back'), topLabel);
    }
    add(diagram(model, null), 'main', '縱剖面');
    strip = document.createElement('div');
    strip.className = 'strip photos';
    section.append(strip);
  } else add(plan(room), 'main', '平面圖');
  for (const [i, [name, label]] of views.entries()) {
    const img = new Image();
    img.alt = label;
    img.src = '/trials/' + room.id + (i ? '-' + name : '') + '.jpg';
    add(img, name, (i + 1) + ' · ' + label);
  }
  return { seed, model, section, w, d, h };
}

function buildMatrixBar(entries, legacyNodes, extraHeading) {
  const bar = document.createElement('div');
  bar.className = 'matrix-bar';
  const filters = document.createElement('div');
  filters.className = 'filters';
  let activeOpen = 'all', activeFloor = 'all';
  const cells = [];
  const groupResetters = [];

  function applyFilter() {
    const filtering = activeOpen !== 'all' || activeFloor !== 'all';
    let anyExtraVisible = false;
    for (const { seed, section } of entries) {
      const okO = activeOpen === 'all' || section.dataset.openness === activeOpen;
      const okF = activeFloor === 'all' || section.dataset.floors === activeFloor;
      const show = okO && okF;
      section.classList.toggle('hidden', !show);
      if (show && seed >= 22) anyExtraVisible = true;
    }
    if (extraHeading) extraHeading.classList.toggle('hidden', !anyExtraVisible);
    for (const node of legacyNodes) node.classList.toggle('hidden', filtering);
    for (const cell of cells) {
      const okO = activeOpen === 'all' || cell.dataset.openness === activeOpen;
      const okF = activeFloor === 'all' || cell.dataset.floors === activeFloor;
      cell.classList.toggle('dim', !(okO && okF));
    }
  }

  function resetFilters() {
    if (activeOpen === 'all' && activeFloor === 'all') return;
    activeOpen = 'all';
    activeFloor = 'all';
    for (const reset of groupResetters) reset();
    applyFilter();
  }

  function revealTarget(hash) {
    if (typeof hash !== 'string' || !/^#(?:seed-[1-9]\d*|walk-diversity|legacy-weave)$/.test(hash)) return;
    const target = document.getElementById(hash.slice(1));
    if (!target) return;
    if (target.classList.contains('hidden')) resetFilters();
    target.scrollIntoView({ block: 'start' });
  }

  function makeGroup(label, options, onPick) {
    const g = document.createElement('div');
    g.className = 'filter-group';
    const span = document.createElement('span');
    span.textContent = label;
    g.append(span);
    const buttons = [];
    const sync = (selectedVal) => {
      for (const b of buttons) {
        const active = b.dataset.value === selectedVal;
        b.classList.toggle('active', active);
        b.setAttribute('aria-pressed', active ? 'true' : 'false');
      }
    };
    for (const [val, text] of options) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = text;
      btn.dataset.value = val;
      btn.addEventListener('click', () => {
        onPick(val);
        sync(val);
        applyFilter();
      });
      buttons.push(btn);
      g.append(btn);
    }
    sync('all');
    groupResetters.push(() => sync('all'));
    return g;
  }

  filters.append(
    makeGroup('開放度：', [['all', '全部'], ['0', '封閉'], ['1', '收放交替'], ['2', '開闊']], (v) => { activeOpen = v; }),
    makeGroup('樓層：', [['all', '全部'], ['1', '單層'], ['2', '雙層'], ['3', '三層']], (v) => { activeFloor = v; }),
  );
  bar.append(filters);

  // Index only Seeds 13-21 from existing section data (no duplicate weave() calls; future 22+ cannot overwrite).
  const byKey = new Map();
  for (const entry of entries) {
    if (entry.seed < 13 || entry.seed > 21) continue;
    const key = `${entry.model.floors}:${entry.model.openness}`;
    if (!byKey.has(key)) byKey.set(key, entry);
  }
  const gridEl = document.createElement('div');
  gridEl.className = 'matrix-grid';
  gridEl.append(document.createElement('div'));
  for (const label of OPENNESS_LABELS) {
    const hd = document.createElement('div');
    hd.className = 'matrix-head';
    hd.textContent = label;
    gridEl.append(hd);
  }
  for (let f = 1; f <= 3; f++) {
    const rl = document.createElement('div');
    rl.className = 'matrix-row-label';
    rl.textContent = FLOOR_LABELS[f];
    gridEl.append(rl);
    for (let o = 0; o <= 2; o++) {
      const info = byKey.get(`${f}:${o}`);
      if (!info) { gridEl.append(document.createElement('div')); continue; }
      const a = document.createElement('a');
      a.className = 'matrix-cell';
      a.href = '#seed-' + info.seed;
      a.dataset.openness = String(o);
      a.dataset.floors = String(f);
      a.innerHTML = `<strong>Seed ${info.seed}</strong><small>${info.w}×${info.d} · 高${info.h}m</small>`;
      a.addEventListener('click', () => {
        if (info.section.classList.contains('hidden')) resetFilters();
        if (location.hash === a.getAttribute('href')) info.section.scrollIntoView({ block: 'start' });
      });
      cells.push(a);
      gridEl.append(a);
    }
  }
  bar.append(gridEl);
  return { bar, revealTarget };
}

try {
  const response = await fetch('/sheets.json');
  if (!response.ok) throw new Error('HTTP ' + response.status);
  const seeds = (await response.json()).filter(r => (layered ? /^trial-weave-\d+$/ : /^trial-court-\d+$/).test(r.id))
    .map(r => Number(r.id.split('-').at(-1))).sort((a, b) => a - b);
  if (!seeds.length) throw new Error('Missing court sheets');
  main.replaceChildren();
  if (layered) {
    const fresh = seeds.filter(s => s >= 13);
    const legacy = seeds.filter(s => s <= 12);
    const freshEntries = fresh.map(seed => buildRow(seed));
    const legacyNodes = [];
    if (legacy.length) {
      const h = document.createElement('h2');
      h.id = 'legacy-weave';
      h.className = 'section-divider';
      h.textContent = '舊版立體試走（Seed 1–12）';
      legacyNodes.push(h, ...legacy.map(seed => buildRow(seed).section));
    }
    if (freshEntries.length) {
      const matrixEntries = freshEntries.filter(e => e.seed <= 21);
      const extraEntries = freshEntries.filter(e => e.seed >= 22);
      let extraHeading = null;
      if (extraEntries.length) {
        extraHeading = document.createElement('h2');
        extraHeading.id = 'walk-diversity';
        extraHeading.className = 'section-divider';
        extraHeading.textContent = '同類路線差異樣本（Seed 22+）';
      }
      const { bar, revealTarget } = buildMatrixBar(freshEntries, legacyNodes, extraHeading);
      main.append(
        bar,
        ...matrixEntries.map(e => e.section),
        ...(extraHeading ? [extraHeading, ...extraEntries.map(e => e.section)] : []),
        ...legacyNodes,
      );
      const legacyNav = document.querySelector('nav a[href="#legacy-weave"]');
      if (legacyNav) legacyNav.addEventListener('click', () => revealTarget('#legacy-weave'));
      window.addEventListener('hashchange', () => revealTarget(location.hash));
      if (location.hash) revealTarget(location.hash);
    } else {
      main.append(...legacyNodes);
    }
  } else {
    for (const seed of seeds) {
      if (seed > 8 && !document.getElementById('contrast')) {
        const h = document.createElement('h2');
        h.id = 'contrast';
        h.textContent = '差異樣本';
        main.append(h);
      }
      main.append(buildRow(seed).section);
    }
  }
} catch (error) {
  console.error(error);
  main.textContent = '無法讀取試走場景，請確認工作臺伺服器已啟動後重新整理。';
}
