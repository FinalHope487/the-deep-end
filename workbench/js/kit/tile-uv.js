// UV in tile units from a world position and a face normal axis (0=x,1=y,2=z). Pure: split from tile.js so Node can load geometry.js.
export function tileUV(x, y, z, axis, tileSize) {
  if (axis === 1) return [x / tileSize, z / tileSize];
  if (axis === 0) return [z / tileSize, y / tileSize];
  return [x / tileSize, y / tileSize];
}
