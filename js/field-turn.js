// STAGE 0, pure reckoning
// a quarter turn t times: points, directions and tiles of a patch w x d -> of the world at (X, Z)
export function turner({ w, d }, X = 0, Z = 0, t = 0) {
  const point = (x, z) => (t === 0 ? [X + x, Z + z] : t === 1 ? [X + d - z, Z + x] : t === 2 ? [X + w - x, Z + d - z] : [X + z, Z + w - x]);
  const way = (x, z) => (t === 0 ? [x, z] : t === 1 ? [-z, x] : t === 2 ? [-x, -z] : [z, -x]).map((v) => v + 0);
  return { point, way, tile: (x, z) => point(x + 0.5, z + 0.5).map(Math.floor), size: t % 2 ? [d, w] : [w, d] };
}
