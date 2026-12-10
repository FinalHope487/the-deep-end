// Layer views (item 28): show one factor of the picture. Viewer only: rooms and components never import this.
// The surface views change the last lines of the room material's shader; the other views are switches in main.js.
import { FACE } from './geometry.js';

// sRGB, one colour per face class
export const FACE_COLORS = {
  floor: [0.55, 0.36, 0.22], ramp: [0.95, 0.60, 0.10], wall: [0.25, 0.45, 0.90], ceiling: [0.85, 0.85, 0.85], riser: [0.60, 0.20, 0.70],
  soffit: [0.10, 0.80, 0.80], lintel: [0.95, 0.90, 0.20], reveal: [0.90, 0.30, 0.55], column: [0.10, 0.60, 0.20], railing: [0.90, 0.10, 0.10],
  ladder: [0.45, 0.90, 0.30], spiralStair: [0.10, 0.20, 0.45], prop: [0.35, 0.35, 0.35],
};

// the views that draw only the room surfaces (no water, sky, fog or finish) and need their own shader
export const surfaceView = (view) => (view === 'faces' || view === 'surface' || view === 'direct' || view === 'indirect' ? view : null);

const TERMS = {
  direct: 'outgoingLight = reflectedLight.directDiffuse + reflectedLight.directSpecular;',
  indirect: 'outgoingLight = reflectedLight.indirectDiffuse + reflectedLight.indirectSpecular;',
  surface: 'outgoingLight = diffuseColor.rgb;',
};

export function patchLayerView(sh, view) {
  if (surfaceView(view) === null) return;
  const put = (key, anchor, text) => {
    if (sh[key].split(anchor).length !== 2) throw new Error(`layer view "${view}": the shader does not have exactly one ${anchor}`);
    sh[key] = sh[key].replace(anchor, () => text);
  };
  if (view === 'faces') {
    const pick = Object.entries(FACE).map(([name, id]) => `if (abs(vLayerFace - ${id}.0) < 0.5) faceCol = vec3(${FACE_COLORS[name].map((c) => c.toFixed(2)).join(', ')});`).join('\n');
    put('vertexShader', '#include <common>', '#include <common>\nattribute float aFace; varying float vLayerFace;');
    put('vertexShader', '#include <begin_vertex>', '#include <begin_vertex>\nvLayerFace = aFace;');
    put('fragmentShader', '#include <common>', '#include <common>\nvarying float vLayerFace;');
    put('fragmentShader', '#include <colorspace_fragment>', `#include <colorspace_fragment>\n{ vec3 faceCol = vec3(1.0, 0.0, 1.0);\n${pick}\ngl_FragColor = vec4(faceCol, 1.0); }`); // magenta: an unknown id
    return;
  }
  put('fragmentShader', '#include <opaque_fragment>', `${TERMS[view]}\n#include <opaque_fragment>`);
  if (view === 'surface') put('fragmentShader', '#include <tonemapping_fragment>', ''); // exposure must not change the colour on show
}
