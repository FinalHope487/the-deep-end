// Item 4: one water surface per distinct level, with the same interface as one water. At most two levels are mirrored per frame:
// the one under the camera, then the one with the most water cells in view. The others take the low-cost form.
import * as THREE from 'three';

export function createWaters(parts) { // parts: [{ level, plan, water }]
  if (parts.length === 1) return parts[0].water;
  const mesh = new THREE.Group();
  for (const p of parts) mesh.add(p.water.mesh);
  const frustum = new THREE.Frustum(), m = new THREE.Matrix4(), v = new THREE.Vector3();
  const centres = parts.map(({ plan }) => Array.from({ length: plan.pos.length / 12 }, (_, q) => [(plan.pos[q * 12] + plan.pos[q * 12 + 9]) / 2, plan.pos[q * 12 + 1], (plan.pos[q * 12 + 2] + plan.pos[q * 12 + 11]) / 2, Math.abs(plan.pos[q * 12 + 9] - plan.pos[q * 12]) / 2, Math.abs(plan.pos[q * 12 + 11] - plan.pos[q * 12 + 2]) / 2]));
  const choose = (camera) => {
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const e = camera.position;
    const score = centres.map((list) => list.reduce((n, [x, y, z, hx, hz]) => n + (Math.abs(e.x - x) <= hx && Math.abs(e.z - z) <= hz ? 1e9 : 0) + (frustum.containsPoint(v.set(x, y, z)) ? 1 : 0), 0));
    return score.map((s, i) => [s, i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, 2).map(([, i]) => i);
  };
  return {
    mesh,
    choose,
    setTime(t) { for (const p of parts) p.water.setTime(t); },
    resize(w, h) { for (const p of parts) p.water.resize(w, h); },
    update(preset, light) { return parts.every((p) => p.water.update(preset, light)); },
    renderReflection(scene, camera) {
      const on = new Set(choose(camera));
      const shown = mesh.visible;
      mesh.visible = false; // no water in any mirror pass
      try {
        parts.forEach((p, i) => { p.water.setReflect(on.has(i)); if (on.has(i)) p.water.renderReflection(scene, camera); });
      } finally { mesh.visible = shown; }
    },
    dispose() { for (const p of parts) p.water.dispose(); },
  };
}
