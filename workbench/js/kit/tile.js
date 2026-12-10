// K1: tile material. World-metre UVs so the grout grid lines up across surfaces.
import * as THREE from 'three';

// perFace (room format 2): no textures; patchGrout draws the grout from the vertex attributes
export function createTileMaterial(p, perFace = false) {
  if (perFace) {
    const flat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: p.roughness, metalness: 0 });
    flat.defines = { USE_UV: '' };
    flat.shadowSide = THREE.DoubleSide;
    return flat;
  }
  const N = 256;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d');
  const grout = Math.max(2, Math.round((p.groutWidth / p.tileSize) * N));
  const gc = p.groutColor.map((v) => Math.round(v * 255));
  g.fillStyle = `rgb(${gc})`;
  g.fillRect(0, 0, N, N);
  g.fillStyle = '#fff';
  g.fillRect(grout / 2, grout / 2, N - grout, N - grout);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;
  map.generateMipmaps = true;
  const bump = new THREE.CanvasTexture(c);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.anisotropy = 8;

  const mat = new THREE.MeshStandardMaterial({
    map, bumpMap: bump, bumpScale: p.bump, vertexColors: true,
    roughness: p.roughness, metalness: 0,
  });
  mat.shadowSide = THREE.DoubleSide;
  return mat;
}

// vUv counts tiles, so the grout line is where its fraction is near 0 or 1. Far away the lines are thinner than a pixel and the
// mask turns into its mean. The same mask is the height of the grout relief (bump as in the textured material).
export function patchGrout(sh, bump) {
  sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
attribute float aGrout; attribute vec3 aGroutCol; varying float vGrout; varying vec3 vGroutCol;
#ifdef TILE_VAR
attribute float aTileVar, aTileSeed; flat varying float vTileVar, vTileSeed;
#endif`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>
vGrout = aGrout; vGroutCol = aGroutCol;
#ifdef TILE_VAR
vTileVar = aTileVar; vTileSeed = aTileSeed;
#endif`);
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying float vGrout; varying vec3 vGroutCol;
float tileMask(vec2 uv, float width) {
  float h = max(width, 2.0 / 256.0) * 0.5;
  vec2 fw = max(fwidth(uv), vec2(1e-5)), d = 0.5 - abs(fract(uv) - 0.5);
  vec2 line = smoothstep(vec2(h) - fw * 0.5, vec2(h) + fw * 0.5, d);
  vec2 m = mix(line, vec2(1.0 - 2.0 * h), clamp(fw - 0.5, 0.0, 1.0));
  return m.x * m.y;
}
#ifdef TILE_VAR
flat varying float vTileVar, vTileSeed;
// item 40: one shade per tile (PCG 3D hash of the tile and its plane); fades to 1 where a tile is smaller than a pixel
float tileShade(vec2 uv) {
  ivec2 cell = ivec2(floor(uv));
  uvec3 h = uvec3(uint(cell.x), uint(cell.y), uint(int(vTileSeed))) * 1664525u + 1013904223u;
  h.x += h.y * h.z; h.y += h.z * h.x; h.z += h.x * h.y;
  h ^= h >> 16u;
  h.x += h.y * h.z; h.y += h.z * h.x; h.z += h.x * h.y;
  float s = 1.0 + vTileVar * (float(h.x & 0xffffu) / 65535.0 - 0.5);
  vec2 fw = fwidth(uv);
  return mix(s, 1.0, clamp(max(fw.x, fw.y) - 0.5, 0.0, 1.0));
}
#endif`)
    .replace('#include <color_fragment>', '#include <color_fragment>\nfloat tileM = tileMask(vUv, vGrout);\n#ifdef TILE_VAR\ndiffuseColor.rgb *= mix(vGroutCol, vec3(tileShade(vUv)), tileM);\n#else\ndiffuseColor.rgb *= mix(vGroutCol, vec3(1.0), tileM);\n#endif')
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{ vec2 dH = vec2(dFdx(tileM), dFdy(tileM)) * ${bump.toFixed(3)};
  vec3 sx = normalize(dFdx(-vViewPosition)), sy = normalize(dFdy(-vViewPosition)), r1 = cross(sy, normal), r2 = cross(normal, sx);
  float det = dot(sx, r1);
  normal = normalize(abs(det) * normal - sign(det) * (dH.x * r1 + dH.y * r2)); }`);
}

// item 37: component finishes. Roughness per vertex where it is not -1, and a stone mottle (value noise in world space).
export function patchComponent(sh) {
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aRough, aMottle, aMottleSize; varying float vRough, vMottle, vMottleSize; varying vec3 vMottleAt;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRough = aRough; vMottle = aMottle; vMottleSize = aMottleSize; vMottleAt = position;');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying float vRough, vMottle, vMottleSize; varying vec3 vMottleAt;
float mHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float mNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(mHash(i), mHash(i + vec3(1,0,0)), f.x), mix(mHash(i + vec3(0,1,0)), mHash(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(mHash(i + vec3(0,0,1)), mHash(i + vec3(1,0,1)), f.x), mix(mHash(i + vec3(0,1,1)), mHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}`)
    .replace('#include <color_fragment>', '#include <color_fragment>\nif (vMottle > 0.0) { vec3 q = vMottleAt / max(vMottleSize, 0.01); diffuseColor.rgb *= 1.0 + vMottle * (0.67 * mNoise(q) + 0.33 * mNoise(q * 2.7) - 0.5); }')
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (vRough > -0.5) roughnessFactor = vRough;');
}

export { tileUV } from './tile-uv.js';
