import { court } from './trials/court.js';

import { weave } from './trials/weave.js';
import { diagram } from './weave-plans.js';

const layered = new URLSearchParams(location.search).has('weave');
if (layered) {
  document.body.classList.add('weave');
  document.title = document.querySelector('h1').textContent = '立體試走';
  const nav = document.querySelector('nav');
  nav.lastElementChild.remove();
  nav.lastElementChild.href = '/courts.html';
  nav.lastElementChild.textContent = '舊版池庭對照';
  document.querySelector('aside span:nth-child(3)').textContent = '樓板與樓梯';
  document.querySelector('p').textContent = '虛線標出剖面位置。點照片或樓層圖進入對應視角。大場景請使用低畫質光照貼圖。';
}

const main = document.querySelector('main');
const views = [['main', '入口'], ['deep', '深入'], ['back', '回望']];

function plan(room) {
  const canvas = document.createElement('canvas');
  canvas.width = 800;
  canvas.height = 450;
  canvas.setAttribute('aria-label', '平面圖，從入口試走');
  const ctx = canvas.getContext('2d');
  const { plan, floor } = room.grids;
  const w = plan[0].length, d = plan.length;
  const scale = Math.min(15, Math.floor(414 / d), Math.floor(600 / w));
  ctx.save();
  ctx.translate(Math.round(400 - w * scale / 2), Math.round(225 - d * scale / 2));
  ctx.scale(scale, scale);
  for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) {
    ctx.fillStyle = plan[z][x] === '#' ? '#34515c' : { 0: '#42c6c6', 1: '#cdd8d0', 9: '#f1bb73' }[floor[z][x]];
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
    const { pos: [x,, z], look: [a,, b] } = room.objects.find(o => o.type === 'camera' && o.name === name);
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

function row(seed) {
  const model = layered ? weave(seed) : null;
  const room = model?.source ?? court(seed), section = document.createElement('section');
  const header = document.createElement('header'), title = document.createElement('h2');
  title.textContent = 'Seed ' + seed;
  if (model) title.textContent += '　' + ['水上迴廊', '多層中庭', '錯層建築群'][model.tier];
  const dims = document.createElement('span');
  dims.textContent = `範圍 ${room.grids.plan[0].length} × ${room.grids.plan.length} m　${model ? '總高' : '層高'} ${room.ceiling} m`;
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
    add(diagram(model, 0.25), 'main', '水岸');
    add(diagram(model, model.high), 'deep', '迴廊 · ' + model.high + ' m');
    if (model.tier === 2) add(diagram(model, model.upper), 'back', '上層 · ' + model.upper + ' m');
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
  return section;
}

try {
  const response = await fetch('/sheets.json');
  if (!response.ok) throw new Error('HTTP ' + response.status);
  const seeds = (await response.json()).filter(r => (layered ? /^trial-weave-\d+$/ : /^trial-court-\d+$/).test(r.id))
    .map(r => Number(r.id.split('-').at(-1))).sort((a, b) => a - b);
  if (!seeds.length) throw new Error('Missing court sheets');
  main.replaceChildren();
  for (const seed of seeds) {
    if (!layered && seed > 8 && !document.getElementById('contrast')) {
      const h = document.createElement('h2');
      h.id = 'contrast';
      h.textContent = '差異樣本';
      main.append(h);
    }
    main.append(row(seed));
  }
} catch (error) {
  console.error(error);
  main.textContent = '無法讀取試走場景，請確認工作臺伺服器已啟動後重新整理。';
}
