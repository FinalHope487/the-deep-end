// Item 2, method 3: screen-space corner shade on the ambient light. A depth pre-pass of the room surfaces; the surface shader then
// compares each pixel with four opposite pairs of neighbours: where the pixel lies behind the plane through a pair, it is a corner.
// 1/depth of a plane is linear on screen, so a flat surface gives nothing at any angle. A fragment that does not match the pre-pass
// depth (the water's mirror pass, a hidden surface) is left alone.
import * as THREE from 'three';

export const CORNER_RADIUS = 0.35; // m

// strength: 1 is method 3's darkest; radius in metres (item 25: methods 1 and 2 take both from the light preset)
export function createCornerShade(renderer, camera, size, geometry, { strength = 1, radius = CORNER_RADIUS } = {}) {
  const target = new THREE.WebGLRenderTarget(size.x, size.y, { depthTexture: new THREE.DepthTexture(size.x, size.y) });
  const only = new THREE.Scene();
  const depthMesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ colorWrite: false }));
  only.add(depthMesh);
  const uniforms = {
    csDepth: { value: target.depthTexture }, csSize: { value: new THREE.Vector2(size.x, size.y) }, csNear: { value: camera.near }, csFar: { value: camera.far },
    csScale: { value: 0 }, csEye: { value: new THREE.Vector3() }, // the pre-pass camera
    csStrength: { value: strength }, csRadius: { value: radius },
  };
  return {
    uniforms,
    // anchor: the term of the room shader to shade; replacement: the same term with cornerShade() in it
    patch(sh, anchor = 'diffuseColor.rgb * vInd;', replacement = 'diffuseColor.rgb * vInd * cornerShade();') {
      if (sh.fragmentShader.split(anchor).length !== 2) throw new Error(`corner shade: the shader does not have exactly one "${anchor}"`);
      Object.assign(sh.uniforms, uniforms);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
uniform sampler2D csDepth; uniform vec2 csSize; uniform float csNear, csFar, csScale, csStrength, csRadius; uniform vec3 csEye;
float csZ(float d) { return csNear * csFar / (csFar - d * (csFar - csNear)); }
float cornerShade() {
  if (distance(cameraPosition, csEye) > 1e-4) return 1.0; // another camera (the water's mirror) has no depth pre-pass
  vec2 uv = gl_FragCoord.xy / csSize;
  float z = csZ(gl_FragCoord.z), seen = csZ(texture2D(csDepth, uv).x);
  if (abs(seen - z) > 0.02 * z) return 1.0;
  float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); // per pixel: grain instead of bands
  float r = clamp(csScale / z, 3.0, 60.0), occ = 0.0;
  for (int i = 0; i < 4; i++) {
    float a = 0.7853981634 * (float(i) + noise);
    vec2 o = vec2(cos(a), sin(a)) * r * (0.25 + 0.75 * fract(noise * 7.0 + 0.25 * float(i))) / csSize;
    float z1 = csZ(texture2D(csDepth, uv + o).x), z2 = csZ(texture2D(csDepth, uv - o).x);
    if (z - z1 > 3.0 * csRadius || z - z2 > 3.0 * csRadius) continue; // a far foreground edge is not a corner
    occ += clamp((z - 2.0 / (1.0 / z1 + 1.0 / z2)) / (0.5 * csRadius), 0.0, 1.0);
  }
  return 1.0 - 0.45 * csStrength * min(1.0, occ / 2.5);
}`).replace(anchor, () => replacement);
    },
    render() {
      camera.getWorldPosition(uniforms.csEye.value);
      uniforms.csScale.value = (radius * 0.5 * size.y) / Math.tan((camera.fov * Math.PI) / 360);
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(only, camera);
      renderer.setRenderTarget(null);
    },
    resize(w, h) { size = { x: w, y: h }; target.setSize(w, h); uniforms.csSize.value.set(w, h); },
    dispose() { target.depthTexture.dispose(); target.dispose(); depthMesh.material.dispose(); },
  };
}
