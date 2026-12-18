// All drawings use the generated solids. A section goes through the
// longitudinal route, with the same metre scale on both axes.
const wall = '#486775', water = '#42c6c6', land = '#cdd8d0', deck = '#f1bb73';
export function diagram({ source, decks, mid, high, upper }, level) {
  const section = level === null;
  const canvas = document.createElement('canvas');
  canvas.width = 800; canvas.height = 450;
  const c = canvas.getContext('2d');
  const { plan, floor } = source.grids, d = plan.length, w = plan[0].length;
  const scale = Math.min(730 / d, 350 / (section ? source.ceiling : w));
  c.translate(400 - d * scale / 2, 205 + (section ? source.ceiling : w) * scale / 2);
  c.scale(scale, -scale);
  function rect(color, z, y, length, height) {
    c.fillStyle = color;
    c.fillRect(z, y, length, height);
  }
  if (section) {
    for (let z = 0; z < d; z++) {
      if (plan[z][mid] === '#') rect(wall, z, 0, 1, source.ceiling);
      else rect(floor[z][mid] === '0' ? water : land, z, -0.25, 1, 0.5);
      if (!source.objects.some(o => o.type === 'surfaceOpening' && o.x[0] <= mid && o.x[1] >= mid && o.z[0] <= z && o.z[1] >= z))
        rect(wall, z, source.ceiling, 1, 0.4);
    }
    for (const b of decks) if (b.x0 <= mid && mid < b.x1)
      rect(b.walk ? deck : wall, b.z0, b.y0, b.z1 - b.z0, b.y1 - b.y0);
    return canvas;
  }
  for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) {
    if (plan[z][x] === '#') rect(wall, z, x, 1, 1);
    else if (level === source.floorStep) rect(floor[z][x] === '0' ? water : land, z, x, 1, 1);
  }
  for (const b of decks) {
    const color = !b.walk ? wall : b.y1 === level ? deck : '#b78146';
    if (b.walk && b.y1 !== level && (b.y0 !== level || b.y1 === high || b.y1 === upper)) continue;
    if (!b.walk && (b.y0 > level + 1 || b.y1 <= level)) continue;
    rect(color, b.z0, b.x0, b.z1 - b.z0, b.x1 - b.x0);
  }
  c.strokeStyle = '#e76c50'; c.lineWidth = 2 / scale; c.setLineDash([8 / scale, 5 / scale]);
  c.beginPath(); c.moveTo(0, mid + 0.5); c.lineTo(d, mid + 0.5); c.stroke();
  const cameras = source.objects.filter(o => o.type === 'camera');
  cameras.forEach(({pos:[x,y,z]}, i) => {
    if (Math.abs(y - 1.6 - level) > 0.01) return;
    c.save(); c.translate(z, x); c.scale(1 / scale, -1 / scale);
    c.fillStyle = '#10222a'; c.beginPath(); c.arc(0, 0, 16, 0, 2 * Math.PI); c.fill();
    c.fillStyle = '#fff'; c.font = 'bold 22px system-ui'; c.textAlign = 'center';
    c.fillText(String(i + 1), 0, 8); c.restore();
  });
  return canvas;
}
