// Room parser. Pure functions: JSON text in, plain object out. No I/O, no ids beyond the room's own.
// Format: blueprint section 5. One file `rooms/<id>.room.json`: scalars, `grids` (named arrays of row strings), `objects` (typed entries).
// Plan symbols: # wall, . floor, = opening to outside.

import { parseFog } from './kit/fog.js';
import { roomLamp, roomLampProblem } from './kit/lamp-math.js';
import { createWorld } from './move/world.js';
import { columnFootprintCells, columnMaxHalf, columnsOverlap, flareProfile } from './column.js';
import { mouthKey } from './window-row.js';
import { makeArchProfile } from './door-profile.js';
import { buildSpiral } from './spiral-stair.js';
import { ellipseOf, cellVsEllipse, ROUND_MIN_CELLS } from './round-hole.js';
import { slantOf, prepareLoops } from './wall-path.js';
import { makeVaultProfile, vaultMinOver } from './vault.js';
import { preparePath, pathShape, pathCells, footprintContains, footprintProblem, pathSampleCount, MAX_TURN, ARC_TURN, MAX_SAMPLES } from './wall-path.js';

const WALLS = ['N', 'E', 'S', 'W'];
// names of the face classes, in the order of FACE in geometry.js (checked in feel-check)
export const FACE_NAMES = ['floor', 'ramp', 'wall', 'ceiling', 'riser', 'soffit', 'lintel', 'reveal', 'column', 'railing', 'ladder', 'spiralStair', 'prop'];

// Top-level scalars: key -> { kind, required, default }. A key that is not here (and is not `grids` or `objects`) is an error.
const SCALARS = {
  format: { kind: 'format', default: 1 }, // 2: the keys of room format 2 are allowed
  id: { kind: 'string', required: true },
  note: { kind: 'string', default: '' },
  ref: { kind: 'string', default: null },
  unit: { kind: 'positive', default: 1 },
  ceiling: { kind: 'positive', default: 4 },
  waterLevel: { kind: 'number', default: 0 },
  floorStep: { kind: 'positive', default: 0.15 },
};

// Named grids: name -> { required }. Every row is a string; all rows of all grids have the plan's width and count.
const GRIDS = { plan: { required: true }, floor: { required: false }, water: { required: false, format: 2 } };

// Object types: ONE table. type -> { store, fields, build }.
//   store: the list (or map, for `camera`) on the parsed room that receives the object.
//   fields: name -> { kind, required, default }. Kinds: number, positive, vec2, vec3, int, cell (two ints), range (two ints a <= b), wall (N E S W), name.
//   build(o): the stored shape (the shape the consumers read).
// A new object type needs one new entry here plus its consumer.
export const OBJECTS = {
  sun: {
    store: 'sources',
    fields: { dir: { kind: 'vec3', required: true } },
    build: (o) => ({ type: 'sun', dir: o.dir }),
  },
  opening: {
    store: 'sources',
    fields: { wall: { kind: 'wall', required: true }, from: { kind: 'number', required: true }, to: { kind: 'number', required: true }, sill: { kind: 'number', required: true }, head: { kind: 'number', required: true } },
    build: (o) => ({ type: 'opening', wall: o.wall, from: o.from, to: o.to, sill: o.sill, head: o.head }),
  },
  camera: {
    store: 'cameras',
    fields: { name: { kind: 'name', required: true }, pos: { kind: 'vec3', required: true }, look: { kind: 'vec3', required: true } },
    build: (o) => ({ pos: o.pos, look: o.look }),
  },
  ramp: {
    store: 'ramps',
    fields: { x: { kind: 'range', required: true }, z: { kind: 'range', required: true }, dir: { kind: 'wall', required: true }, from: { kind: 'number', required: true }, to: { kind: 'number', required: true } },
    build: (o) => ({ x0: o.x[0], x1: o.x[1], z0: o.z[0], z1: o.z[1], dir: o.dir, from: o.from, to: o.to }),
  },
  // A solid, flat-topped block of floor: a raised platform, or an island when the water stands around it (pictures/pool12, pool20).
  // `x` and `z` are inclusive cell ranges. `top` is the absolute height of its top face in metres (no floorStep rounding), at least
  // 0.001 m above every floor cell it covers. It only overrides the floor height: mesh, solid, water and walking all follow from that.
  platform: {
    store: 'platforms',
    fields: { x: { kind: 'range', required: true }, z: { kind: 'range', required: true }, top: { kind: 'positive', required: true } },
    build: (o) => ({ x0: o.x[0], x1: o.x[1], z0: o.z[0], z1: o.z[1], top: o.top }),
  },
  // Straight solid stairs into (or out of) the water: `steps` equal treads that rise from `from` to `to` (absolute metres). `dir` is the
  // way UP (N E S W), the footprint x and z (inclusive cells) is the treads only: the low landing is the row of cells just beyond the low end,
  // the high landing the row just beyond the high end, and both must already be floor of height `from` / `to`. The last tread is at `to`.
  // The footprint length along `dir` is a whole number of cells per tread. It writes into the same height map as `platform`.
  stairs: {
    store: 'stairs',
    fields: { x: { kind: 'range', required: true }, z: { kind: 'range', required: true }, dir: { kind: 'wall', required: true }, from: { kind: 'number', required: true }, to: { kind: 'number', required: true }, steps: { kind: 'int', required: true } },
    build: (o) => ({ x0: o.x[0], x1: o.x[1], z0: o.z[0], z1: o.z[1], dir: o.dir, from: o.from, to: o.to, steps: o.steps }),
  },
  // An opening through an inner wall (pictures/pool15.jpg: doorways in a row). `cell` is the first wall cell, `side` is the face of that
  // cell that you enter by (its neighbour on that side must be floor). The opening runs straight through the wall cells to the far floor,
  // is `width` m wide (a whole number of cells, toward +x for N/S, toward +z for E/W) and `height` m high above the local floor.
  // archRise 0 (default): a flat top at `height`. archRise above 0: the head is a circular arc whose crown is at `height`; the arc rises
  // archRise m from the spring line (height - archRise) to the crown. archRise = width / 2 is a semicircle, less is a shallower arch.
  doorway: {
    store: 'doorways',
    fields: { cell: { kind: 'cell', required: true }, side: { kind: 'wall', required: true }, width: { kind: 'positive', required: true }, height: { kind: 'positive', required: true }, archRise: { kind: 'number', default: 0 } },
    build: (o) => ({ cell: o.cell, side: o.side, width: o.width, height: o.height, archRise: o.archRise }),
  },
  // A solid upright column (pictures: round and square columns, a funnel column that widens toward the ceiling). `center` is [x, z] in
  // metres; baseSize and topSize are full diameters (round, funnel) or side lengths (square); height is above the local floor.
  // round and square: topSize equals baseSize. funnel: topSize is larger than baseSize. It stands on flat floor and nothing else.
  column: {
    store: 'columns',
    fields: { finish: { kind: 'name', default: null, format: 2 }, center: { kind: 'vec2', required: true }, shape: { kind: 'columnShape', required: true }, baseSize: { kind: 'positive', required: true }, topSize: { kind: 'positive', required: true }, height: { kind: 'positive', required: true }, flare: { kind: 'number', default: null, format: 2 } },
    build: (o) => ({ ...(o.finish ? { finish: o.finish } : null), ...(o.flare !== null ? { flare: o.flare } : null), center: o.center, shape: o.shape, baseSize: o.baseSize, topSize: o.topSize, height: o.height, baseY: 0 }),
  },
  // A straight open railing (pictures: iron rails along stairs, balconies and pool edges): a top bar on square posts. `from` and `to` are the two
  // outer end faces [x, z] in metres and must differ in exactly one coordinate (the rail runs along x or along z). height is above the local
  // floor to the top of the bar; thickness is the square section of both bar and posts; postSpacing is the most the post centres may be apart.
  // Light passes between the posts, a body does not: walking collision is the whole bar-high envelope. It stands on one flat height of floor.
  railing: {
    store: 'railings',
    fields: { finish: { kind: 'name', default: null, format: 2 }, from: { kind: 'vec2', required: true }, to: { kind: 'vec2', required: true }, height: { kind: 'positive', required: true }, thickness: { kind: 'positive', required: true }, postSpacing: { kind: 'positive', required: true } },
    build: (o) => ({ ...(o.finish ? { finish: o.finish } : null), from: o.from, to: o.to, height: o.height, thickness: o.thickness, postSpacing: o.postSpacing }),
  },
  // Format 2, K2: a sloped handrail that follows a stair (pictures/pool2, pool11, pool16). It is stored with the railings (collision, overlap and light read the same
  // lists) and runs along x or z like `railing`. heightFrom and heightTo are the heights of the top of the bar above the floor under the post at each end; the bar is
  // straight between them. Each post stands on the lowest floor it covers (a stairs tread, a platform or plain floor) and reaches up to the bar, so the posts get
  // longer where the floor steps down. Walking collision is the whole envelope from the lowest floor to the highest bar top. Not a curved rail, not a turning flight.
  stairRailing: {
    store: 'railings',
    format: 2,
    fields: { finish: { kind: 'name', default: null, format: 2 }, from: { kind: 'vec2', required: true }, to: { kind: 'vec2', required: true }, heightFrom: { kind: 'positive', required: true }, heightTo: { kind: 'positive', required: true }, thickness: { kind: 'positive', required: true }, postSpacing: { kind: 'positive', required: true } },
    build: (o) => ({ ...(o.finish ? { finish: o.finish } : null), sloped: true, from: o.from, to: o.to, heightFrom: o.heightFrom, heightTo: o.heightTo, height: Math.max(o.heightFrom, o.heightTo), thickness: o.thickness, postSpacing: o.postSpacing }),
  },
  // A pool ladder (pictures: the metal ladder on a pool wall): two uprights and `rungs` rungs of square section, hung on the riser by two brackets.
  // `edge` is the middle [x, z] of the line where the high floor meets the low floor; its coordinate across the edge must lie on a cell boundary.
  // `side` is the way toward the LOW floor (N E S W). The heights come from the floor itself (floor grid, platform or a flat stairs tread): the
  // ladder runs from the low floor up to handHeight above the high floor. width is across the outside of the uprights; thickness is the square
  // section of every part; standOff is the clear distance from the riser to the uprights. It is a shape that blocks a body; it cannot be climbed.
  ladder: {
    store: 'ladders',
    fields: { finish: { kind: 'name', default: null, format: 2 }, edge: { kind: 'vec2', required: true }, side: { kind: 'wall', required: true }, width: { kind: 'positive', required: true }, thickness: { kind: 'positive', required: true }, standOff: { kind: 'positive', required: true }, handHeight: { kind: 'positive', required: true }, grab: { kind: 'positive', default: undefined }, rungs: { kind: 'int', required: true } },
    build: (o) => ({ ...(o.finish ? { finish: o.finish } : null), edge: o.edge, side: o.side, width: o.width, thickness: o.thickness, standOff: o.standOff, handHeight: o.handHeight, rungs: o.rungs, ...(o.grab ? { grab: o.grab } : null) }),
  },
  // A spiral stair (pictures: the spiral stair at the pool): a central core and `steps` treads that wind round it, stepsPerTurn to a turn (so 12 steps at 8 a turn
  // are one and a half turns). The first tread's top is rise above the floor it stands on; every tread is `thickness` thick and the gaps between turns are open
  // (light passes). direction CW turns from +x toward +z, CCW the other way; startAngle (degrees, 0 = +x) is where the first tread begins. radius is to the
  // outer edge of the treads. It is a shape that blocks a body (a cylinder of `radius` from the floor to the top); it cannot be climbed or walked under.
  spiralStair: {
    store: 'spiralStairs',
    fields: { finish: { kind: 'name', default: null, format: 2 }, center: { kind: 'vec2', required: true }, radius: { kind: 'positive', required: true }, coreRadius: { kind: 'positive', required: true }, stepsPerTurn: { kind: 'int', required: true }, steps: { kind: 'int', required: true }, rise: { kind: 'positive', required: true }, thickness: { kind: 'positive', required: true }, startAngle: { kind: 'number', default: 0 }, direction: { kind: 'spiralDirection', default: 'CW' } },
    build: (o) => ({ ...(o.finish ? { finish: o.finish } : null), center: o.center, radius: o.radius, coreRadius: o.coreRadius, stepsPerTurn: o.stepsPerTurn, steps: o.steps, rise: o.rise, thickness: o.thickness, startAngle: o.startAngle, direction: o.direction }),
  },
  // A rectangular hole through the ceiling (a skylight: the sky shows through and the sun comes in) or through the floor (no floor there: a body cannot enter it).
  // `depth` (m, format 2) on a floor hole (item 19) gives it a bottom: a shaft that can hold water, its walls down from the floor and a floor `depth` m below.
  // On a ceiling hole it is a light well: walls `depth` m up from the ceiling round the hole, open at the top, so a skylight reads as a hole and not as a lamp panel (user, 2026-12-13).
  // K1, format 2: `round` true makes a CEILING hole the ellipse inscribed in the x / z cell rectangle (a circle when it is square; at least 3 x 3 cells; no `depth`). Cells wholly inside
  // are ordinary opening cells, cells it cuts are `ceilingEdgeCells`; mesh, sun lid and sky tests use the exact shape (js/round-hole.js). Floor holes are not round yet.
  // x and z are cell ranges (inclusive). One object cuts one surface; two objects at the same place cut both. A floor hole sits on plain flat floor with one cell of the
  // same floor all round it, and nothing is built below it; the water stays one flat plane. It is not a second storey and nobody falls.
  surfaceOpening: {
    store: 'surfaceOpenings',
    fields: { surface: { kind: 'surfaceKind', required: true }, x: { kind: 'range', required: true }, z: { kind: 'range', required: true }, depth: { kind: 'positive', default: null, format: 2 }, round: { kind: 'boolean', default: false, format: 2 } },
    build: (o) => ({ surface: o.surface, x0: o.x[0], x1: o.x[1], z0: o.z[0], z1: o.z[1], ...(o.depth !== null ? { depth: o.depth } : null), ...(o.round ? { round: true } : null) }),
  },
  // A small fixed prop (item 20), one of two kinds. block: a solid box standing on flat floor, any size in metres (not a platform: it never becomes floor). width is along x, depth
  // along z, height up, `center` the middle of its footprint. grille: horizontal slats fixed to a solid wall (a wall vent, not a hole: the wall stays whole). `side` is the way from
  // the wall into the room (N E S W); center[1-axis] is the wall plane (on a cell boundary) and the other coordinate the middle along the wall; width runs along the wall, depth is how
  // far it stands out; the slats are `slats` bars of `thickness` m spread over `height` m (first at the bottom, last at the top), the bottom `lift` m above the floor. Both are solid
  // to the light as the real boxes; a body is blocked by the whole envelope. They cannot be pushed, climbed or stood on.
  prop: {
    store: 'props',
    fields: { finish: { kind: 'name', default: null, format: 2 }, kind: { kind: 'propKind', required: true }, center: { kind: 'vec2', required: true }, width: { kind: 'positive', required: true }, depth: { kind: 'positive', required: true }, height: { kind: 'positive', required: true }, side: { kind: 'wall', default: null }, lift: { kind: 'number', default: null }, slats: { kind: 'int', default: null }, thickness: { kind: 'positive', default: null } },
    build: (o) => ({ ...o }),
  },
  // A row of `count` rectangular openings cut into a wall (pictures: window rows, niches). The wall stays `#` in the plan; nobody can walk in.
  // `cell` is the first wall cell and `side` the face of it that you look at (its neighbour on that side is floor), as for `doorway`.
  // mode "through": the openings run through the whole wall (to the floor on the far side, or to the outside).
  // mode "niche": each opening is `depth` m deep and has a solid back wall.
  // width and gap are whole numbers of cells (m); the row runs toward +x for N/S, toward +z for E/W. sill and head are heights above 0 (m).
  // Format 2. A port is a way out through the outer wall, from cell `from` to cell `to` (excluded) along `wall`, `height` m above the local
  // floor. It is carved like a doorway. The parsed port also holds facts computed from the room (portsMatch reads them), never stored in the file.
  port: {
    store: 'ports',
    format: 2,
    fields: { name: { kind: 'name', required: true }, wall: { kind: 'wall', required: true }, from: { kind: 'int', required: true }, to: { kind: 'int', required: true }, height: { kind: 'positive', required: true } },
    build: (o) => ({ ...o }),
  },
  // Format 2, item 3: where a finish goes (the material preset says what it looks like). Later objects win; band and rim win over finish.
  finish: {
    store: 'finishRules',
    format: 2,
    fields: { x: { kind: 'range', required: true }, z: { kind: 'range', required: true }, classes: { kind: 'classes', required: true }, name: { kind: 'name', required: true } },
    build: (o) => ({ type: 'finish', x0: o.x[0], x1: o.x[1], z0: o.z[0], z1: o.z[1], classes: o.classes, name: o.name }),
  },
  band: {
    store: 'finishRules',
    format: 2,
    fields: { classes: { kind: 'classes', required: true }, from: { kind: 'number', required: true }, to: { kind: 'number', required: true }, name: { kind: 'name', required: true } },
    build: (o) => ({ type: 'band', classes: o.classes, from: o.from, to: o.to, name: o.name }),
  },
  rim: {
    store: 'finishRules',
    format: 2,
    fields: { width: { kind: 'positive', required: true }, name: { kind: 'name', required: true } },
    build: (o) => ({ type: 'rim', width: o.width, name: o.name }),
  },
  // Format 2, item 4: a water body, named by one letter of grid "water". Body "a" is the default one and has level waterLevel.
  water: {
    store: 'waterObjects',
    format: 2,
    fields: { id: { kind: 'name', required: true }, level: { kind: 'number', required: true } },
    build: (o) => ({ id: o.id, level: o.level }),
  },
  // Format 2, item 25: a lamp (a glowing panel or point that lights the room) or a mark that only glows ("lights": false).
  lamp: {
    store: 'lamps',
    format: 2,
    fields: { kind: { kind: 'lampKind', required: true }, pos: { kind: 'vec3', required: true }, colour: { kind: 'colour', required: true }, strength: { kind: 'positive', required: true }, range: { kind: 'positive', required: true }, dir: { kind: 'vec3', default: null }, size: { kind: 'lampSize', default: null }, glow: { kind: 'number', default: 2.5 }, lights: { kind: 'boolean', default: true } },
    check: roomLampProblem,
    build: roomLamp,
  },
  // Format 2, item 16: a wall with an exact shape standing on floor cells (a slanted wall, a curved wall, a ring, a rounded wall end).
  // `points` [[x, z], ...] in metres is the centre line; `bulge` one number per segment, tan(arc angle / 4), 0 straight, a positive value
  // turns the path to the left seen from above, at most 1 (a half circle); `thickness` m; `height` m above the floor under it (default up
  // to the ceiling); `caps` "flat" or "round" for the two ends. The first point repeated as the last closes a ring, which has no caps.
  wallPath: {
    store: 'wallPaths',
    format: 2,
    fields: { points: { kind: 'points', required: true }, bulge: { kind: 'numbers', default: null }, thickness: { kind: 'positive', required: true }, height: { kind: 'positive', default: null }, heightTo: { kind: 'positive', default: null, format: 2 }, caps: { kind: 'capKind', default: null } },
    check: (o) => {
      const segs = o.points.length - 1, closed = o.points.length > 2 && o.points[0][0] === o.points[segs][0] && o.points[0][1] === o.points[segs][1];
      if (o.bulge !== null && o.bulge.length !== segs) return `field "bulge" must have one number per segment (${segs}), got ${o.bulge.length}`;
      if (o.bulge !== null && o.bulge.some((b) => Math.abs(b) > 1)) return 'field "bulge": every number must be from -1 to 1 (1 is a half circle)';
      if (closed && o.caps !== null) return 'field "caps": a closed ring (first point = last point) has no ends';
      if (!(o.thickness >= 0.01)) return `field "thickness" must be at least 0.01 m, got ${o.thickness}`;
      if (o.heightTo !== null) { // K3: a straight wall whose top slants from `height` at the first point to `heightTo` at the last
        if (o.height === null) return 'field "heightTo" needs field "height" (the height at the first point)';
        if (segs !== 1 || (o.bulge !== null && o.bulge[0] !== 0)) return 'field "heightTo" is for a straight wall of two points (no bulge)';
        if (o.heightTo < 0.001 || o.height < 0.001) return 'fields "height" and "heightTo" must each be at least 0.001 m';
      }
      return null;
    },
    build: (o) => {
      const segs = o.points.length - 1, closed = o.points.length > 2 && o.points[0][0] === o.points[segs][0] && o.points[0][1] === o.points[segs][1];
      return { points: o.points, bulge: o.bulge ?? new Array(segs).fill(0), thickness: o.thickness, height: o.height, ...(o.heightTo !== null ? { heightTo: o.heightTo } : null), caps: o.caps ?? 'flat', closed };
    },
  },
  // Format 2, K7: a raised block of floor whose corners are rounded in plan (pictures/pool14). `x` and `z` are the inclusive cell ranges of the bounding rectangle, `top` the absolute
  // height of its top face, `radius` the corner radius in metres (at most half the shorter side), `corners` which corners are round: any of "NE" "SE" "SW" "NW" (N is -z, E is +x; default all four).
  // Unlike `platform` it is not made of cells: it is an exact solid on one flat floor (mesh, light and walking read the same polygon), and a body steps onto it when its height is within
  // the feel preset's step height. The floor under it stays as it is. Not for stairs or ramps to meet; it must not touch other components.
  roundPlatform: {
    store: 'slabs',
    format: 2,
    fields: { x: { kind: 'range', required: true }, z: { kind: 'range', required: true }, top: { kind: 'positive', required: true }, radius: { kind: 'positive', required: true }, corners: { kind: 'cornerList', default: null } },
    build: (o) => ({ x0: o.x[0], x1: o.x[1], z0: o.z[0], z1: o.z[1], top: o.top, radius: o.radius, corners: o.corners ?? ['NE', 'SE', 'SW', 'NW'] }),
  },
  // Format 2, K5: a small round object standing on flat floor. kind "ball" (a sphere of radius `radius`), "pot" (a flower pot, wider at the top: top radius `radius`, `height` default 1.2 x radius, bottom 0.7 x radius,
  // a flat soil top), "ring" (a life ring lying flat: outer radius `radius`, tube radius `tube` default a quarter of it). `lift` raises it off the floor (floating). A ball or pot blocks the body like a post;
  // a ring is low enough to step over. Light and shadow read the same footprint as a cylinder.
  roundProp: {
    store: 'roundProps',
    format: 2,
    fields: { finish: { kind: 'name', default: null }, kind: { kind: 'roundPropKind', required: true }, center: { kind: 'vec2', required: true }, radius: { kind: 'positive', required: true }, height: { kind: 'positive', default: null }, tube: { kind: 'positive', default: null }, lift: { kind: 'number', default: 0 } },
    build: (o) => ({ ...o }),
  },
  // Format 2, K6: a pipe that sticks out of a wall at height `y` (its axis), with an optional stream of water (`fall`, default on) falling from its end to the floor. `cell` is the floor cell beside the wall and `side` the wall
  // it leans on; the pipe comes out of the middle of that cell's edge, `length` m (default 0.6) into the room. The stream is a plain thin column (no water simulation), radius `stream` (default 0.4 x pipe radius).
  wallPipe: {
    store: 'pipes',
    format: 2,
    fields: { finish: { kind: 'name', default: null }, side: { kind: 'wall', required: true }, cell: { kind: 'cell', required: true }, y: { kind: 'positive', required: true }, radius: { kind: 'positive', required: true }, length: { kind: 'positive', default: null }, fall: { kind: 'boolean', default: true }, stream: { kind: 'positive', default: null } },
    build: (o) => ({ ...o }),
  },
  // Format 2, K4: a vault ceiling. Inside the cell rectangle `x` `z` the ceiling drops from room.ceiling to a fixed profile that does not change along one axis. `profile`: "slope" (straight),
  // "cove" (a quarter ellipse, nearly vertical at the low edge, level where it meets the ceiling), "barrel" (a half ellipse, highest in the middle). `spring` is the ceiling height at the low edge (under room.ceiling);
  // `side` (N E S W) is where the low edge is, for a cove or a slope; `axis` ("x" or "z") is the direction a barrel runs along. Everything inside must stay under the ceiling; no skylight, no column.
  vault: {
    store: 'vaults',
    format: 2,
    fields: { finish: { kind: 'name', default: null }, x: { kind: 'range', required: true }, z: { kind: 'range', required: true }, profile: { kind: 'vaultProfile', required: true }, spring: { kind: 'positive', required: true }, side: { kind: 'wall', default: null }, axis: { kind: 'vaultAxis', default: null } },
    build: (o) => ({ x0: o.x[0], x1: o.x[1], z0: o.z[0], z1: o.z[1], profile: o.profile, spring: o.spring, side: o.side, axis: o.axis, finish: o.finish }),
  },
  windowRow: {
    store: 'windowRows',
    fields: { cell: { kind: 'cell', required: true }, side: { kind: 'wall', required: true }, mode: { kind: 'windowMode', required: true }, count: { kind: 'int', required: true }, width: { kind: 'positive', required: true }, gap: { kind: 'number', default: 0 }, sill: { kind: 'number', required: true }, head: { kind: 'positive', required: true }, depth: { kind: 'positive', default: null }, slant: { kind: 'number', default: 0, format: 2 } },
    build: (o) => ({ ...o }),
  },
};

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const CHECK = {
  string: (v) => typeof v === 'string' && v.length > 0,
  name: (v) => typeof v === 'string' && v.length > 0,
  number: isNum,
  positive: (v) => isNum(v) && v > 0,
  int: (v) => Number.isInteger(v),
  cell: (v) => Array.isArray(v) && v.length === 2 && v.every(Number.isInteger),
  vec2: (v) => Array.isArray(v) && v.length === 2 && v.every(isNum),
  vec3: (v) => Array.isArray(v) && v.length === 3 && v.every(isNum),
  windowMode: (v) => v === 'through' || v === 'niche',
  columnShape: (v) => ['round', 'square', 'funnel'].includes(v),
  surfaceKind: (v) => v === 'ceiling' || v === 'floor',
  spiralDirection: (v) => v === 'CW' || v === 'CCW',
  lampKind: (v) => v === 'point' || v === 'rect',
  colour: (v) => Array.isArray(v) && v.length === 3 && v.every((c) => isNum(c) && c >= 0 && c <= 1),
  lampSize: (v) => Array.isArray(v) && (v.length === 1 || v.length === 2) && v.every(isNum),
  boolean: (v) => typeof v === 'boolean',
  points: (v) => Array.isArray(v) && v.length >= 2 && v.length <= 256 && v.every((p) => Array.isArray(p) && p.length === 2 && p.every(isNum)),
  numbers: (v) => Array.isArray(v) && v.every(isNum),
  capKind: (v) => v === 'flat' || v === 'round',
  cornerList: (v) => Array.isArray(v) && v.length >= 1 && v.length <= 4 && new Set(v).size === v.length && v.every((c) => ['NE', 'SE', 'SW', 'NW'].includes(c)),
  propKind: (v) => v === 'block' || v === 'grille',
  vaultProfile: (v) => v === 'barrel' || v === 'cove' || v === 'slope',
  vaultAxis: (v) => v === 'x' || v === 'z',
  roundPropKind: (v) => v === 'ball' || v === 'pot' || v === 'ring',
  range: (v) => Array.isArray(v) && v.length === 2 && v.every(Number.isInteger) && v[0] <= v[1],
  wall: (v) => WALLS.includes(v),
  format: (v) => v === 1 || v === 2,
  classes: (v) => Array.isArray(v) && v.length > 0 && v.every((n) => FACE_NAMES.includes(n)),
};
const EXPECT = { string: 'a non-empty string', name: 'a non-empty string', number: 'a finite number', positive: 'a number above 0', int: 'an integer', cell: 'a list [x, z] of 2 integers', vec2: 'a list [x, z] of 2 numbers', vec3: 'a list of 3 numbers', windowMode: 'one of "through", "niche"', columnShape: 'one of "round", "square", "funnel"', range: 'a list [a, b] of 2 integers with a <= b', wall: 'one of "N", "E", "S", "W"', surfaceKind: 'one of "ceiling", "floor"', spiralDirection: 'one of "CW", "CCW"', propKind: 'one of "block", "grille"', format: '1 or 2', lampKind: 'one of "point", "rect"', colour: 'a list of 3 numbers from 0 to 1', lampSize: 'a list of 1 or 2 numbers', boolean: 'true or false', points: 'a list of 2 to 256 points [x, z]', numbers: 'a list of numbers', capKind: 'one of "flat", "round"', cornerList: 'a list of different corners from "NE", "SE", "SW", "NW"', roundPropKind: '"ball", "pot" or "ring"', vaultProfile: '"barrel", "cove" or "slope"', vaultAxis: '"x" or "z"', classes: `a non-empty list of face classes (${FACE_NAMES.join(', ')})` };

export function parseRoom(text) {
  let src;
  try { src = JSON.parse(text); } catch (e) { throw new Error(`room: not valid JSON (${e.message})`); }
  if (!src || typeof src !== 'object' || Array.isArray(src)) throw new Error('room: the file must hold one JSON object');
  const name = typeof src.id === 'string' && src.id ? src.id : '(no id)';
  const fail = (msg) => { throw new Error(`room "${name}": ${msg}`); };

  const room = { format: 1, lamps: [], ports: [], finishRules: [], waterObjects: [], waterBodies: null, waterGrid: null, fog: null, id: null, note: '', ref: null, unit: 1, ceiling: 4, waterLevel: 0, floorStep: 0.15, sources: [], cameras: {}, plan: [], floor: null, ramps: [], platforms: [], stairs: [], platformHeights: new Map(), doorways: [], arches: [], archCells: new Map(), columns: [], railings: [], railingCells: new Map(), ladders: [], ladderCells: new Map(), surfaceOpenings: [], spiralStairs: [], spiralCells: new Map(), props: [], propCells: new Map(), wallPaths: [], wallPathCells: new Map(), slabs: [], roundProps: [], pipes: [], vaults: [], vaultCells: new Map(), ceilingOpeningCells: new Map(), ceilingEdgeCells: new Map(), floorOpeningCells: new Map(), windowRows: [], windowApertures: [], windowCells: new Map(), windowMouths: new Map(), doorHeights: new Map() };

  for (const key of Object.keys(src)) {
    if (key !== 'grids' && key !== 'objects' && key !== 'fog' && !(key in SCALARS)) fail(`unknown top-level key "${key}"`);
  }
  for (const [key, spec] of Object.entries(SCALARS)) {
    if (src[key] === undefined) {
      if (spec.required) fail(`missing necessary key "${key}"`);
      room[key] = spec.default;
    } else if (!CHECK[spec.kind](src[key])) fail(`key "${key}" must be ${EXPECT[spec.kind]}`);
    else room[key] = src[key];
  }

  if (Object.hasOwn(src, 'fog')) { try { room.fog = parseFog(src.fog); } catch (e) { fail(e.message); } }

  // grids
  const grids = src.grids;
  if (!grids || typeof grids !== 'object' || Array.isArray(grids)) fail('missing necessary key "grids" (an object of named grids)');
  for (const g of Object.keys(grids)) if (!(g in GRIDS)) fail(`unknown grid "${g}" (known: ${Object.keys(GRIDS).join(', ')})`);
  for (const [g, spec] of Object.entries(GRIDS)) {
    if (grids[g] === undefined) { if (spec.required) fail(`missing necessary grid "${g}"`); continue; }
    if (spec.format > room.format) fail(`grid "${g}" needs format ${spec.format}`);
    if (!Array.isArray(grids[g]) || !grids[g].length || grids[g].some((r) => typeof r !== 'string')) fail(`grid "${g}" must be a non-empty array of row strings`);
  }
  room.plan = grids.plan;
  const w = room.plan[0].length;
  room.plan.forEach((r, i) => {
    if (r.length !== w) fail(`grid "plan" row ${i} has width ${r.length}, row 0 has width ${w}`);
    if (/[^#.=]/.test(r)) fail(`grid "plan" row ${i} has a symbol outside # . =`);
  });
  if (grids.floor) {
    room.floor = grids.floor;
    if (room.floor.length !== room.plan.length) fail(`grid "floor" has ${room.floor.length} rows, plan has ${room.plan.length}`);
    room.floor.forEach((r, i) => {
      if (r.length !== w) fail(`grid "floor" row ${i} has width ${r.length}, plan has width ${w}`);
      if (/[^0-9]/.test(r)) fail(`grid "floor" row ${i} may hold digits only`);
    });
  }
  room.w = w;
  room.d = room.plan.length;
  if (grids.water) {
    room.waterGrid = grids.water;
    if (grids.water.length !== room.d || grids.water.some((r) => r.length !== w || /[^.a-zA-Z]/.test(r))) fail(`grid "water" must have ${room.d} rows of ${w} characters, each "." or a letter`);
  }

  // objects
  // fileIndex[store][n] = index in the file's `objects` list of the n-th stored object: later rules name the object as the file does
  const fileIndex = { ports: [], doorways: [], ramps: [], platforms: [], stairs: [], columns: [], railings: [], ladders: [], surfaceOpenings: [], spiralStairs: [], props: [], windowRows: [], wallPaths: [], slabs: [], roundProps: [], pipes: [], vaults: [] };
  if (src.objects !== undefined && !Array.isArray(src.objects)) fail('key "objects" must be an array');
  (src.objects || []).forEach((o, i) => {
    const at = `object ${i}`;
    if (!o || typeof o !== 'object' || Array.isArray(o)) fail(`${at} must be an object`);
    const spec = OBJECTS[o.type];
    if (!spec) fail(`${at}: unknown type "${o.type}" (known: ${Object.keys(OBJECTS).join(', ')})`);
    if (spec.format > room.format) fail(`${at}: type "${o.type}" needs format ${spec.format}`);
    for (const key of Object.keys(o)) if (key !== 'type' && !(key in spec.fields)) fail(`${at} (${o.type}): unknown field "${key}"`);
    const v = {};
    for (const [f, fs] of Object.entries(spec.fields)) {
      if (o[f] !== undefined && fs.format > room.format) fail(`${at} (${o.type}): field "${f}" needs format ${fs.format}`);
      if (o[f] === undefined) {
        if (fs.required) fail(`${at} (${o.type}): missing necessary field "${f}"`);
        v[f] = fs.default;
      } else if (!CHECK[fs.kind](o[f])) fail(`${at} (${o.type}): field "${f}" must be ${EXPECT[fs.kind]}`);
      else v[f] = o[f];
    }
    const wrong = spec.check?.(v);
    if (wrong) fail(`${at} (${o.type}): ${wrong}`);
    if (spec.store === 'cameras') {
      if (room.cameras[v.name]) fail(`${at} (camera): name "${v.name}" is used twice`);
      room.cameras[v.name] = spec.build(v);
    } else {
      room[spec.store].push(spec.build(v));
      if (spec.store in fileIndex) fileIndex[spec.store].push(i);
    }
  });

  // doorways: carve their cells out of the wall. room.plan becomes the plan that the consumers see (carved cells are floor);
  // room.doorHeights maps a carved cell index to the opening height above the local floor. The file's own grid is not changed.
  if (room.doorways.length) {
    const rows = room.plan.map((r) => r.split(''));
    const DIR = { N: [0, 1, 1, 0], S: [0, -1, 1, 0], E: [-1, 0, 0, 1], W: [1, 0, 0, 1] }; // [pass x, pass z, across x, across z]; enter from the side
    const NB = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] };
    const cellsAcross = (dw, i) => { const k = dw.width / room.unit; if (!(Math.abs(k - Math.round(k)) <= 1e-6) || Math.round(k) < 1) fail(`object ${fileIndex.doorways[i]} (doorway): field "width" must be a whole number of cells (unit ${room.unit} m), got ${dw.width}`); return Math.round(k); };
    const arches = [];
    room.doorways.forEach((dw, i) => {
      const [px, pz, ax, az] = DIR[dw.side];
      if (dw.cell[0] < 0 || dw.cell[1] < 0 || dw.cell[0] >= w || dw.cell[1] >= room.d) fail(`object ${fileIndex.doorways[i]} (doorway): field "cell" ${JSON.stringify(dw.cell)} is outside the plan`);
      const k = cellsAcross(dw, i);
      const inside = (x, z) => x >= 0 && z >= 0 && x < w && z < room.d;
      const [bx, bz] = NB[dw.side];
      const ctx = `object ${fileIndex.doorways[i]} (doorway)`, remain = ax === 1 ? w - dw.cell[0] : room.d - dw.cell[1];
      if (k > remain) fail(`${ctx}: field "width" (${k} cells) is wider than the ${remain} cells left in the plan from "cell"`);
      if (dw.archRise < 0) fail(`${ctx}: field "archRise" must not be negative, got ${dw.archRise}`);
      if (dw.archRise > 0) { // the arch rules that need no walls: sizes, before any cell is visited
        const W = k * room.unit;
        if (W < 0.001) fail(`${ctx}: field "width" must be at least 0.001 m for an arch, got ${W}`);
        if (dw.archRise < 0.001) fail(`${ctx}: field "archRise" must be 0 or at least 0.001 m, got ${dw.archRise}`);
        if (dw.archRise > W / 2 + 1e-9) fail(`${ctx}: fields "archRise" and "width": the rise ${dw.archRise} is more than half the width ${W}`);
        if (dw.height - dw.archRise < 0.001) fail(`${ctx}: fields "height" and "archRise": the spring line (height - archRise = ${+(dw.height - dw.archRise).toFixed(6)}) must be at least 0.001 m above the floor`);
      }
      const carved = [], runs = [], floors = new Set();
      for (let a = 0; a < k; a++) {
        let x = dw.cell[0] + ax * a, z = dw.cell[1] + az * a, run = 0;
        if (!inside(x + bx, z + bz) || rows[z + bz][x + bx] !== '.') fail(`${ctx}: fields "cell" and "side": the cell on side "${dw.side}" of (${x},${z}) is not floor`);
        for (; inside(x, z) && rows[z][x] === '#'; x += px, z += pz) {
          if (room.doorHeights.has(z * w + x)) fail(`${ctx}: fields "cell" and "width": cell (${x},${z}) belongs to two doorways`);
          const floorY = room.floor ? Number(room.floor[z][x]) * room.floorStep : 0;
          if (floorY + dw.height > room.ceiling + 1e-6) fail(`object ${fileIndex.doorways[i]} (doorway): field "height" reaches above the ceiling at cell (${x},${z}): floor ${+floorY.toFixed(3)} + height ${dw.height} > ceiling ${room.ceiling}`);
          rows[z][x] = '.'; room.doorHeights.set(z * w + x, dw.height); run++;
          carved.push([x, z]); floors.add(floorY);
        }
        if (!run) fail(`${ctx}: fields "cell" and "width": cell (${dw.cell[0] + ax * a},${dw.cell[1] + az * a}) is not a wall`);
        if (!inside(x, z) || rows[z][x] !== '.') fail(`${ctx}: fields "cell" and "side": the opening does not end on a floor cell`);
        runs.push(run);
      }
      if (dw.archRise > 0) {
        if (runs.some((r) => r !== runs[0])) fail(`${ctx}: fields "cell" and "width": the wall is not equally thick across the arch (runs ${runs.join(', ')} cells)`);
        if (floors.size !== 1) fail(`${ctx}: fields "cell" and "width": the floor under the arch is not flat (${[...floors].map((f) => +f.toFixed(3)).join(', ')} m)`);
        for (let a = 0; a < k; a++) { // the mouths: neither may be a ramp cell
          const ex = dw.cell[0] + ax * a, ez = dw.cell[1] + az * a;
          for (const [mx, mz] of [[ex + bx, ez + bz], [ex + px * runs[0], ez + pz * runs[0]]]) {
            if (room.ramps.some((r) => mx >= r.x0 && mx <= r.x1 && mz >= r.z0 && mz <= r.z1)) fail(`${ctx}: fields "cell" and "side": a ramp cell at a mouth of the arch (x=${mx} z=${mz}); the floor at a mouth is flat`);
          }
        }
        arches.push({ dw, i, ctx, carved, k, run: runs[0], floorY: [...floors][0], ax, az, px, pz, bx, bz });
      }
    });
    room.plan = rows.map((r) => r.join(''));
    // rules that need every doorway carved first, so that no result depends on the order of the objects
    for (const A of arches) {
      const { dw, ctx, carved, k, run, ax, az, px, pz, bx, bz } = A;
      for (let a = 0; a < k; a++) {
        const ex = dw.cell[0] + ax * a, ez = dw.cell[1] + az * a;
        for (const [mx, mz] of [[ex + bx, ez + bz], [ex + px * run, ez + pz * run]]) {
          if (room.plan[mz][mx] !== '.' || room.doorHeights.has(mz * w + mx)) fail(`${ctx}: fields "cell" and "side": the arch must open on plain floor at both mouths (x=${mx} z=${mz} is not)`);
        }
      }
      for (let r = 0; r < run; r++) {
        for (const lat of [-1, k]) {
          const jx = dw.cell[0] + ax * lat + px * r, jz = dw.cell[1] + az * lat + pz * r;
          if (jx < 0 || jz < 0 || jx >= w || jz >= room.d || room.plan[jz][jx] !== '#') fail(`${ctx}: fields "cell" and "width": an arch needs a solid wall beside it on both sides (x=${jx} z=${jz} is not wall)`);
        }
      }
      const W = k * room.unit;
      let profile;
      try { profile = makeArchProfile(W, Math.min(dw.height, room.ceiling - A.floorY), dw.archRise); } catch (e) { fail(`${ctx}: fields "width", "height" and "archRise": ${e.message}`); }
      let bx0 = Infinity, bx1 = -Infinity, bz0 = Infinity, bz1 = -Infinity; // bounds by a loop: no argument spread over a large wall
      for (const [x, z] of carved) { bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); bz0 = Math.min(bz0, z); bz1 = Math.max(bz1, z); }
      const arch = { axis: ax === 1 ? 'x' : 'z', x0: bx0 * room.unit, x1: (bx1 + 1) * room.unit, z0: bz0 * room.unit, z1: (bz1 + 1) * room.unit, baseY: Math.fround(A.floorY), profile, cells: carved.map(([x, z]) => z * w + x) };
      room.arches.push(arch);
      for (const c of arch.cells) room.archCells.set(c, arch);
    }
  }

  // ports: carve their cells out of the outer wall; to every later rule they are doorway cells
  if (room.ports.length) {
    const rows = room.plan.map((r) => r.split(''));
    const level = (x, z) => (room.floor ? Number(room.floor[z][x]) : 0);
    const names = new Set();
    room.ports.forEach((p, i) => {
      const at = `object ${fileIndex.ports[i]} (port)`;
      if (names.has(p.name)) fail(`${at}: field "name": "${p.name}" is used twice`);
      names.add(p.name);
      const alongX = p.wall === 'N' || p.wall === 'S', len = alongX ? w : room.d;
      if (!(p.from >= 1 && p.from < p.to && p.to <= len - 1)) fail(`${at}: fields "from" and "to" must name cells of wall ${p.wall} between the corners (1..${len - 1})`);
      const out = p.wall === 'N' || p.wall === 'W' ? 0 : (alongX ? room.d : w) - 1, inward = out === 0 ? 1 : out - 1;
      let floorDigit = null;
      for (let c = p.from; c < p.to; c++) {
        const [x, z] = alongX ? [c, out] : [out, c], [ix, iz] = alongX ? [c, inward] : [inward, c];
        if (rows[z][x] !== '#' || room.doorHeights.has(z * w + x)) fail(`${at}: cell (${x},${z}) is not outer wall`);
        if (room.plan[iz][ix] !== '.' || room.doorHeights.has(iz * w + ix) || room.ramps.some((r) => ix >= r.x0 && ix <= r.x1 && iz >= r.z0 && iz <= r.z1)) fail(`${at}: the cell inside (${x},${z}) is not plain flat floor`);
        floorDigit ??= level(ix, iz);
        if (level(ix, iz) !== floorDigit || level(x, z) !== floorDigit) fail(`${at}: grid "floor": the port cells and the cells inside them must share one floor height (differs at (${x},${z}))`);
        const top = floorDigit * room.floorStep + p.height;
        if (top > room.ceiling + 1e-6) fail(`${at}: field "height" reaches above the ceiling (floor ${+(floorDigit * room.floorStep).toFixed(3)} + height ${p.height} > ${room.ceiling})`);
        rows[z][x] = '.'; room.doorHeights.set(z * w + x, p.height);
      }
    });
    room.plan = rows.map((r) => r.join(''));
  }
  for (const r of room.finishRules) {
    if (r.type === 'finish' && (r.x0 < 0 || r.z0 < 0 || r.x1 >= w || r.z1 >= room.d)) fail(`a finish object reaches outside the plan (x ${r.x0}..${r.x1}, z ${r.z0}..${r.z1})`);
    if (r.type === 'band' && !(r.from >= 0 && r.from < r.to)) fail(`a band object needs 0 <= "from" < "to", got ${r.from} and ${r.to}`);
  }
  // water bodies
  room.waterBodies = new Map([['a', room.waterLevel]]);
  const given = new Set();
  for (const b of room.waterObjects) {
    if (!/^[a-zA-Z]$/.test(b.id)) fail(`water object: field "id" must be one letter, got "${b.id}"`);
    if (given.has(b.id)) fail(`water object: id "${b.id}" is used twice`);
    given.add(b.id); room.waterBodies.set(b.id, b.level);
  }
  room.waterLevel = room.waterBodies.get('a');
  room.waterGrid?.forEach((r, z) => { for (const c of r) if (c !== '.' && !room.waterBodies.has(c)) fail(`grid "water" row ${z}: letter "${c}" has no object of type "water"`); });
  // rules across the room
  if (!room.cameras.main) fail('no object of type "camera" with name "main"');
  for (const [i, r] of room.ramps.entries()) {
    if (r.x0 < 0 || r.z0 < 0 || r.x1 >= w || r.z1 >= room.d) fail(`ramp object (ramp ${i}) lies outside the plan`);
    for (let z = r.z0; z <= r.z1; z++) for (let x = r.x0; x <= r.x1; x++) {
      if (room.plan[z][x] !== '.') fail(`ramp ${i} covers a cell that is not floor (x=${x} z=${z})`);
      // a doorway's top is flat (floor of the cell + height); a slope inside it is not supported
      if (room.doorHeights.has(z * w + x)) fail(`object ${fileIndex.ramps[i]} (ramp): fields "x" and "z" cover a doorway cell (x=${x} z=${z}); a ramp may stand next to a doorway, not in it`);
    }
  }
  // platforms: each lifts a block of plain floor to an absolute height; floorAt is the floor height every later rule sees
  const rawFloor = (x, z) => (room.floor ? Number(room.floor[z][x]) * room.floorStep : 0);
  const floorAt = (x, z) => room.platformHeights.get(z * w + x) ?? rawFloor(x, z);
  const onRampCell = (x, z) => room.ramps.some((r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1);
  const owner = new Map(); // cell index -> { type, index } of the platform or stairs that holds it
  // the rules every raised block shares: its range sits inside the plan (and off the outermost cells) before any loop runs over it
  const raisedBounds = (p, at) => {
    if (p.x0 < 0 || p.z0 < 0 || p.x1 >= w || p.z1 >= room.d) fail(`${at}: fields "x" and "z" reach outside the plan (x ${p.x0}..${p.x1}, z ${p.z0}..${p.z1}, plan ${w} x ${room.d} cells)`);
    if (p.x0 === 0 || p.z0 === 0 || p.x1 === w - 1 || p.z1 === room.d - 1) fail(`${at}: fields "x" and "z" must not cover the outermost plan cells (a raised block needs a wall or floor around it to close its sides)`);
    const fw = (p.x1 - p.x0 + 1) * room.unit, fd = (p.z1 - p.z0 + 1) * room.unit;
    if (!Number.isFinite(fw) || !Number.isFinite(fd) || fw < 0.001 || fd < 0.001) fail(`${at}: fields "x" and "z" must cover at least 0.001 m each way`);
  };
  // lift one cell to `top`; the same rules for a platform and for a tread of stairs
  const raiseCell = (x, z, top, at, type, index, heightFields) => {
    const kind = type === 'platform' ? 'a platform' : 'stairs';
    if (room.plan[z][x] !== '.') fail(`${at}: fields "x" and "z" cover a cell that is not floor (x=${x} z=${z}, plan symbol "${room.plan[z][x]}")`);
    if (room.doorHeights.has(z * w + x)) fail(`${at}: fields "x" and "z" cover a doorway cell (x=${x} z=${z}); ${kind} may not touch a doorway`);
    if (onRampCell(x, z)) fail(`${at}: fields "x" and "z" cover a ramp cell (x=${x} z=${z})`);
    const held = owner.get(z * w + x);
    if (held) fail(`${at}: fields "x" and "z" overlap ${held.type} object ${held.index} (x=${x} z=${z})`);
    if (!(top - rawFloor(x, z) >= 0.001 - 1e-9)) fail(`${at}: ${heightFields} must put the top at least 0.001 m above the floor it covers (floor ${+rawFloor(x, z).toFixed(3)} at x=${x} z=${z}, top ${+top.toFixed(4)})`);
    owner.set(z * w + x, { type, index });
    room.platformHeights.set(z * w + x, top);
    // a doorway, an arch, a "=" opening or a ramp beside it would need a joint this version does not build
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, nz = z + dz;
      if (nx < 0 || nz < 0 || nx >= w || nz >= room.d) continue;
      if (room.doorHeights.has(nz * w + nx)) fail(`${at}: fields "x" and "z" touch a doorway cell (x=${nx} z=${nz}); leave one cell of floor between ${kind} and a doorway`);
      if (room.plan[nz][nx] === '=') fail(`${at}: fields "x" and "z" touch a "=" opening cell (x=${nx} z=${nz})`);
      if (onRampCell(nx, nz)) fail(`${at}: fields "x" and "z" touch a ramp cell (x=${nx} z=${nz}); ${kind} and a ramp may meet only at a corner`);
    }
  };
  room.platforms.forEach((p, i) => {
    const at = `object ${fileIndex.platforms[i]} (platform)`;
    raisedBounds(p, at);
    if (!(p.top <= room.ceiling - 0.001 + 1e-9)) fail(`${at}: field "top" leaves less than 0.001 m below the ceiling (top ${p.top}, ceiling ${room.ceiling})`);
    for (let z = p.z0; z <= p.z1; z++) for (let x = p.x0; x <= p.x1; x++) raiseCell(x, z, p.top, at, 'platform', fileIndex.platforms[i], 'field "top"');
  });
  // stairs: every number is checked before the tread heights or the cell loop exist
  room.stairs.forEach((st, i) => {
    const at = `object ${fileIndex.stairs[i]} (stairs)`, FT = 'fields "from", "to" and "steps"';
    raisedBounds(st, at);
    if (!Number.isSafeInteger(st.steps) || st.steps < 1) fail(`${at}: field "steps" must be a whole number of at least 1, got ${st.steps}`);
    if (!(st.from >= 0)) fail(`${at}: field "from" must not be negative, got ${st.from}`);
    if (!(st.to > st.from)) fail(`${at}: fields "from" and "to": "to" must be above "from" (from ${st.from}, to ${st.to})`);
    if (!(st.to <= room.ceiling - 0.001 + 1e-9)) fail(`${at}: field "to" leaves less than 0.001 m below the ceiling (to ${st.to}, ceiling ${room.ceiling})`);
    const rise = (st.to - st.from) / st.steps;
    if (!Number.isFinite(rise) || !(rise >= 0.001 - 1e-9)) fail(`${at}: ${FT}: each step would rise ${rise} m; it must be at least 0.001 m`);
    const alongX = st.dir === 'E' || st.dir === 'W', lengthCells = alongX ? st.x1 - st.x0 + 1 : st.z1 - st.z0 + 1;
    if (st.steps > lengthCells) fail(`${at}: fields "steps" and ${alongX ? '"x"' : '"z"'}: ${st.steps} steps do not fit in ${lengthCells} cells along "${st.dir}"`);
    if (lengthCells % st.steps !== 0) fail(`${at}: fields "steps" and ${alongX ? '"x"' : '"z"'}: ${lengthCells} cells along "${st.dir}" do not divide into ${st.steps} equal steps`);
    const treadCells = lengthCells / st.steps;
    if (!(treadCells * room.unit >= 0.001)) fail(`${at}: fields "steps" and ${alongX ? '"x"' : '"z"'}: a step would be ${treadCells * room.unit} m deep; it must be at least 0.001 m`);
    const heights = Array.from({ length: st.steps }, (_, k) => (k === st.steps - 1 ? st.to : st.from + (k + 1) * rise));
    let previous = st.from; // the generated heights, not just the theory, must rise by at least 0.001 m
    for (const h of heights) {
      if (!Number.isFinite(h) || h <= previous || h - previous < 0.001 - 1e-9) fail(`${at}: ${FT}: the generated step heights must rise by at least 0.001 m each (${previous} then ${h})`);
      previous = h;
    }
    for (let z = st.z0; z <= st.z1; z++) for (let x = st.x0; x <= st.x1; x++) {
      const offset = st.dir === 'E' ? x - st.x0 : st.dir === 'W' ? st.x1 - x : st.dir === 'S' ? z - st.z0 : st.z1 - z;
      raiseCell(x, z, heights[Math.floor(offset / treadCells)], at, 'stairs', fileIndex.stairs[i], FT);
    }
  });
  // landings, checked once every block is placed (so the order of the objects does not matter): a whole row of floor across the stairs
  // at each end, as high as `from` (low end) and `to` (high end)
  room.stairs.forEach((st, i) => {
    const at = `object ${fileIndex.stairs[i]} (stairs)`;
    const [lx, lz, hx, hz] = { E: [-1, 0, 1, 0], W: [1, 0, -1, 0], S: [0, -1, 0, 1], N: [0, 1, 0, -1] }[st.dir];
    const lowEdge = st.dir === 'E' ? st.x0 : st.dir === 'W' ? st.x1 : st.dir === 'S' ? st.z0 : st.z1, highEdge = st.dir === 'E' ? st.x1 : st.dir === 'W' ? st.x0 : st.dir === 'S' ? st.z1 : st.z0;
    for (const [end, dx, dz, edge, want, label] of [['low', lx, lz, lowEdge, st.from, 'from'], ['high', hx, hz, highEdge, st.to, 'to']]) {
      for (let z = st.z0; z <= st.z1; z++) for (let x = st.x0; x <= st.x1; x++) {
        if ((st.dir === 'E' || st.dir === 'W' ? x : z) !== edge) continue;
        const cx = x + dx, cz = z + dz;
        if (cx < 0 || cz < 0 || cx >= w || cz >= room.d || room.plan[cz][cx] !== '.' || room.doorHeights.has(cz * w + cx)) fail(`${at}: fields "dir", "x" and "z": the ${end} landing cell (x=${cx} z=${cz}) is not plain floor; stairs need a row of floor across their width at each end`);
        const held = owner.get(cz * w + cx);
        if (held && held.type === 'stairs') fail(`${at}: fields "dir", "x" and "z": the ${end} landing cell (x=${cx} z=${cz}) is a tread of stairs object ${held.index}; put a floor cell or a platform between two flights`);
        const landingY = room.platformHeights.get(cz * w + cx) ?? Math.fround(rawFloor(cx, cz)); // the height the world really stands on: platforms exact, grid floor as Float32
        if (!(Math.abs(landingY - want) <= 1e-6)) fail(`${at}: fields "${label}", "dir", "x" and "z": ${label} is ${want} but the ${end} landing cell (x=${cx} z=${cz}) is ${+landingY.toFixed(4)} m high`);
      }
    }
  });
  // columns: each stands on flat floor, clear of walls, openings, doorways and ramps, below the ceiling, apart from every other column
  room.columns.forEach((c, i) => {
    const at = `object ${fileIndex.columns[i]} (column)`;
    if (c.shape === 'funnel' ? !(c.topSize > c.baseSize) : c.topSize !== c.baseSize) fail(`${at}: field "topSize" must ${c.shape === 'funnel' ? 'exceed baseSize for a funnel' : `equal baseSize for a ${c.shape} column`} (baseSize ${c.baseSize}, topSize ${c.topSize})`);
    if (c.flare !== undefined) { // K4: the exponent of a funnel's radius curve
      if (!Number.isFinite(c.flare) || c.flare < 1) fail(`${at}: field "flare" must be a number of at least 1, got ${c.flare}`);
      if (c.shape !== 'funnel') fail(`${at}: field "flare" is only for a funnel column`);
      if (c.flare > 1) { try { flareProfile(c); } catch (e) { fail(`${at}: field "flare": ${e.message}`); } }
    }
    // work bounds first: huge or tiny numbers must not reach the cell enumeration
    for (const f of ['baseSize', 'topSize', 'height']) if (c[f] < 0.001) fail(`${at}: field "${f}" must be at least 0.001 m, got ${c[f]}`);
    const half = columnMaxHalf(c);
    if (c.center[0] - half < 0 || c.center[1] - half < 0 || c.center[0] + half > w * room.unit || c.center[1] + half > room.d * room.unit) fail(`${at}: field "center" with the widest size ${half * 2} reaches outside the plan`);
    let floorY = null;
    for (const [x, z] of columnFootprintCells(c, room.unit)) {
      if (x < 0 || z < 0 || x >= w || z >= room.d) fail(`${at}: field "center" with the widest size ${Math.max(c.baseSize, c.topSize)} reaches outside the plan at cell (${x},${z})`);
      if (room.plan[z][x] !== '.') fail(`${at}: fields "center" and "baseSize"/"topSize" cover a cell that is not floor (x=${x} z=${z}, plan symbol "${room.plan[z][x]}")`);
      if (room.doorHeights.has(z * w + x)) fail(`${at}: field "center" covers a doorway cell (x=${x} z=${z}); a column may stand next to a doorway, not in it`);
      if (room.ramps.some((r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1)) fail(`${at}: field "center" covers a ramp cell (x=${x} z=${z}); a column stands on flat floor`);
      const fy = floorAt(x, z);
      if (floorY !== null && Math.abs(fy - floorY) > 1e-9) fail(`${at}: field "center" covers floor of two heights (${+floorY.toFixed(3)} and ${+fy.toFixed(3)} at cell (${x},${z})); a column stands on one flat floor`);
      floorY = fy;
    }
    if (floorY === null) fail(`${at}: fields "baseSize" and "topSize" cover no floor cell`);
    c.baseY = floorY;
    if (floorY + c.height > room.ceiling + 1e-6) fail(`${at}: field "height" reaches above the ceiling: floor ${+floorY.toFixed(3)} + height ${c.height} > ceiling ${room.ceiling}`);
    for (let j = 0; j < i; j++) if (columnsOverlap(c, room.columns[j])) fail(`${at}: field "center" overlaps column object ${fileIndex.columns[j]}`);
  });
  // railings: validated and expanded into a top bar and posts (boxes), standing on one flat height of floor, clear of walls, doorways, ramps, columns and each other
  const RAIL_MAX_POSTS = 4096, RAIL_MAX_QUADS = 100000, EPS = 1e-9;
  // candidate cells for a metre range: deliberately generous (one cell more each side, inside the plan); the exact overlap is decided separately
  const cellSpan = (a0, a1, count) => [Math.max(0, Math.floor(a0 / room.unit) - 1), Math.min(count - 1, Math.floor(a1 / room.unit) + 1)];
  // the shape pass of a sloped rail (stairRailing, K2): the same fields as a flat one (axis, bounds, bar, posts), but the floor may change under it and the bar leans
  const slopeRail = (r, i) => {
    const at = `object ${fileIndex.railings[i]} (stairRailing)`, u = room.unit, t = r.thickness;
    for (const f of ['heightFrom', 'heightTo', 'thickness', 'postSpacing']) if (r[f] < 0.001) fail(`${at}: field "${f}" must be at least 0.001 m, got ${r[f]}`);
    const [fx, fz] = r.from, [tx, tz] = r.to;
    if ((fx === tx) === (fz === tz)) fail(`${at}: fields "from" and "to" must differ in exactly one coordinate (the rail runs along x or along z), got ${JSON.stringify(r.from)} and ${JSON.stringify(r.to)}`);
    const axis = fz === tz ? 'x' : 'z', sF = axis === 'x' ? fx : fz, sT = axis === 'x' ? tx : tz, lo = Math.min(sF, sT), hi = Math.max(sF, sT), mid = axis === 'x' ? fz : fx, len = hi - lo;
    const across = [mid - t / 2, mid + t / 2], lim = axis === 'x' ? [w * u, room.d * u] : [room.d * u, w * u];
    if (!(lo >= 0 && hi <= lim[0] && across[0] >= 0 && across[1] <= lim[1])) fail(`${at}: fields "from", "to" and "thickness" reach outside the plan (the rail with its thickness covers ${axis} ${lo}..${hi}, plan ${w * u} x ${room.d * u} m)`);
    if (!(across[1] - across[0] >= 0.001 - EPS) || !(len >= 0.001 - EPS) || !Number.isFinite(across[1] - across[0] + len)) fail(`${at}: fields "from", "to" and "thickness": at these coordinates the rail is ${+(across[1] - across[0]).toPrecision(6)} m thick and ${+len.toPrecision(6)} m long, under 0.001 m`);
    const span = len - t, intervals = Math.max(1, Math.ceil(span / r.postSpacing - EPS)), spacing = span / intervals, postCount = intervals + 1;
    if (!(span > 0) || !Number.isSafeInteger(intervals) || postCount > RAIL_MAX_POSTS) fail(`${at}: fields "from", "to", "thickness" and "postSpacing": the rail would need ${Number.isSafeInteger(intervals) ? postCount : 'too many'} posts (at most ${RAIL_MAX_POSTS}), or is not longer than its own thickness`);
    if (!(spacing - t >= 0.001)) fail(`${at}: fields "from", "to", "thickness" and "postSpacing": posts would be ${+spacing.toFixed(6)} m apart centre to centre, leaving under 0.001 m between posts of ${t} m`);
    // posts are long and the bar leans: its section is split in short steps so the box budget stays honest
    if (!(postCount * 12 + 6 <= RAIL_MAX_QUADS)) fail(`${at}: the rail would need too many quads`);
    // the floor under every cell the footprint overlaps: plain floor, no doorway, no ramp; the height may differ from cell to cell
    const [cx0, cx1] = cellSpan(axis === 'x' ? lo : across[0], axis === 'x' ? hi : across[1], w), [cz0, cz1] = cellSpan(axis === 'x' ? across[0] : lo, axis === 'x' ? across[1] : hi, room.d);
    const fx0 = axis === 'x' ? lo : across[0], fx1 = axis === 'x' ? hi : across[1], fz0 = axis === 'x' ? across[0] : lo, fz1 = axis === 'x' ? across[1] : hi;
    const cellsUnder = []; // [along0, along1, floorY] of every overlapped cell
    for (let z = cz0; z <= cz1; z++) for (let x = cx0; x <= cx1; x++) {
      if (!(Math.min(fx1, (x + 1) * u) - Math.max(fx0, x * u) > EPS && Math.min(fz1, (z + 1) * u) - Math.max(fz0, z * u) > EPS)) continue;
      if (room.plan[z][x] !== '.') fail(`${at}: fields "from", "to" and "thickness" cover a cell that is not floor (x=${x} z=${z}, plan symbol "${room.plan[z][x]}")`);
      if (room.doorHeights.has(z * w + x)) fail(`${at}: fields "from" and "to" cover a doorway cell (x=${x} z=${z})`);
      if (onRampCell(x, z)) fail(`${at}: fields "from" and "to" cover a ramp cell (x=${x} z=${z}); a stair rail stands on stairs or flat floor`);
      cellsUnder.push([(axis === 'x' ? x : z) * u, (axis === 'x' ? x + 1 : z + 1) * u, room.platformHeights.get(z * w + x) ?? Math.fround(rawFloor(x, z))]);
    }
    if (!cellsUnder.length) fail(`${at}: fields "from", "to" and "thickness" cover no floor cell`);
    const floorUnder = (a0, a1) => Math.min(...cellsUnder.filter((c) => Math.min(a1, c[1]) - Math.max(a0, c[0]) > EPS).map((c) => c[2])); // the lowest floor under an along range
    const endPost = (atFrom) => (atFrom === (sF <= sT) ? [lo, lo + t] : [hi - t, hi]); // the along range of the post at the `from` / `to` end
    const topF = floorUnder(...endPost(true)) + r.heightFrom, topT = floorUnder(...endPost(false)) + r.heightTo;
    const topAt = (s) => topF + (topT - topF) * (s - sF) / (sT - sF);
    const box = (a0, a1, b0, b1, y0, y1) => (axis === 'x' ? { x0: a0, x1: a1, z0: b0, z1: b1, y0, y1 } : { x0: b0, x1: b1, z0: a0, z1: a1, y0, y1 });
    const posts = [];
    for (let k = 0; k < postCount; k++) {
      const a0 = k === 0 ? lo : k === postCount - 1 ? hi - t : lo + t / 2 + k * spacing - t / 2, a1 = k === 0 ? lo + t : k === postCount - 1 ? hi : a0 + t;
      const y0 = floorUnder(a0, a1), y1 = Math.min(Math.max(topAt(a0), topAt(a1)) - t, Math.min(topAt(a0), topAt(a1)));
      if (!(y1 - y0 >= 0.001 - EPS)) fail(`${at}: fields "heightFrom", "heightTo" and "thickness": post ${k} would be ${+(y1 - y0).toFixed(4)} m long (floor ${+y0.toFixed(4)}, bar underside ${+y1.toFixed(4)}); at least 0.001 m is needed`);
      posts.push(box(a0, a1, across[0], across[1], y0, y1));
    }
    const lowTop = Math.min(topF, topT), highTop = Math.max(topF, topT), lowFloor = Math.min(...posts.map((p) => p.y0));
    for (const [c0, c1, fy] of cellsUnder) { // the bar must clear every floor under it, not only the floor at the posts
      const a0 = Math.max(c0, lo), a1 = Math.min(c1, hi), under = Math.min(topAt(a0), topAt(a1)) - t;
      if (a1 - a0 > EPS && !(fy <= under + EPS)) fail(`${at}: fields "heightFrom" and "heightTo": the floor ${+fy.toFixed(4)} at ${axis} ${+a0.toFixed(3)}..${+a1.toFixed(3)} rises above the bar underside ${+under.toFixed(4)} between the posts`);
    }
    if (!(highTop <= room.ceiling - 0.001) || !(Number.isFinite(highTop))) fail(`${at}: fields "heightFrom" and "heightTo" reach the ceiling: the highest bar top ${+highTop.toFixed(4)} must stay 0.001 m under ceiling ${room.ceiling}`);
    r.axis = axis; r.baseY = lowFloor; r.topY = highTop; r.barY = lowTop - t; r.postCount = postCount; r.topFrom = topF; r.topTo = topT;
    r.bounds = box(lo, hi, across[0], across[1], lowFloor, highTop);
    r.bar = { ...box(lo, hi, across[0], across[1], lowTop - t, highTop), slope: { axis, s0: sF, top0: topF, s1: sT, top1: topT, t } }; // the bar leans: its box is the envelope, `slope` the real shape
    r.posts = posts;
  };
  const flatRail = (r, i) => {
    const at = `object ${fileIndex.railings[i]} (railing)`, u = room.unit, t = r.thickness;
    // work bounds first: sizes, direction and the plan limits are checked before any count or cell loop
    for (const f of ['height', 'thickness', 'postSpacing']) if (r[f] < 0.001) fail(`${at}: field "${f}" must be at least 0.001 m, got ${r[f]}`);
    const [fx, fz] = r.from, [tx, tz] = r.to;
    if ((fx === tx) === (fz === tz)) fail(`${at}: fields "from" and "to" must differ in exactly one coordinate (the rail runs along x or along z), got ${JSON.stringify(r.from)} and ${JSON.stringify(r.to)}`);
    const axis = fz === tz ? 'x' : 'z', lo = axis === 'x' ? Math.min(fx, tx) : Math.min(fz, tz), hi = axis === 'x' ? Math.max(fx, tx) : Math.max(fz, tz), mid = axis === 'x' ? fz : fx, len = hi - lo;
    const along = [lo, hi], across = [mid - t / 2, mid + t / 2], lim = axis === 'x' ? [w * u, room.d * u] : [room.d * u, w * u];
    if (!(lo >= 0 && hi <= lim[0] && across[0] >= 0 && across[1] <= lim[1])) fail(`${at}: fields "from", "to" and "thickness" reach outside the plan (the rail with its thickness covers ${axis === 'x' ? 'x' : 'z'} ${lo}..${hi}, ${axis === 'x' ? 'z' : 'x'} ${+across[0].toFixed(6)}..${+across[1].toFixed(6)}, plan ${w * u} x ${room.d * u} m)`);
    if (!(r.height - t >= 0.001)) fail(`${at}: fields "height" and "thickness": the height ${r.height} leaves less than 0.001 m of post under a bar ${t} thick`);
    // the sizes the floating-point coordinates really give (far from the origin a thin rail can collapse): checked before any count or cell loop
    if (!(across[1] - across[0] >= 0.001 - EPS) || !(len >= 0.001 - EPS) || !Number.isFinite(across[1] - across[0] + len)) fail(`${at}: fields "from", "to" and "thickness": at these coordinates the rail is ${+(across[1] - across[0]).toPrecision(6)} m thick and ${+len.toPrecision(6)} m long, under 0.001 m`);
    const span = len - t, intervals = Math.max(1, Math.ceil(span / r.postSpacing - EPS)), spacing = span / intervals, postCount = intervals + 1;
    if (!(span > 0) || !Number.isSafeInteger(intervals) || postCount > RAIL_MAX_POSTS) fail(`${at}: fields "from", "to", "thickness" and "postSpacing": the rail would need ${Number.isSafeInteger(intervals) ? postCount : 'too many'} posts (at most ${RAIL_MAX_POSTS}), or is not longer than its own thickness`);
    if (!(spacing - t >= 0.001)) fail(`${at}: fields "from", "to", "thickness" and "postSpacing": posts would be ${+spacing.toFixed(6)} m apart centre to centre, leaving under 0.001 m between posts of ${t} m`);
    const sub = (v) => Math.max(1, Math.ceil(v / 0.5)), quads = (a, b, c) => 2 * (sub(a) * sub(b) + sub(a) * sub(c) + sub(b) * sub(c));
    const budget = quads(len, t, t) + postCount * (quads(t, r.height - t, t) + sub(t));
    if (!(budget <= RAIL_MAX_QUADS)) fail(`${at}: fields "from", "to" and "height": the rail would need about ${budget} quads (at most ${RAIL_MAX_QUADS})`);
    // the floor under the whole footprint: plain floor, no doorway, no ramp, one height. Candidates are generous; only a cell the footprint really overlaps counts.
    const [cx0, cx1] = cellSpan(axis === 'x' ? lo : across[0], axis === 'x' ? hi : across[1], w), [cz0, cz1] = cellSpan(axis === 'x' ? across[0] : lo, axis === 'x' ? across[1] : hi, room.d);
    const fx0 = axis === 'x' ? lo : across[0], fx1 = axis === 'x' ? hi : across[1], fz0 = axis === 'x' ? across[0] : lo, fz1 = axis === 'x' ? across[1] : hi;
    let baseY = null, lowY = null;
    for (let z = cz0; z <= cz1; z++) for (let x = cx0; x <= cx1; x++) {
      if (!(Math.min(fx1, (x + 1) * u) - Math.max(fx0, x * u) > EPS && Math.min(fz1, (z + 1) * u) - Math.max(fz0, z * u) > EPS)) continue;
      if (room.plan[z][x] !== '.') fail(`${at}: fields "from", "to" and "thickness" cover a cell that is not floor (x=${x} z=${z}, plan symbol "${room.plan[z][x]}")`);
      if (room.doorHeights.has(z * w + x)) fail(`${at}: fields "from" and "to" cover a doorway cell (x=${x} z=${z})`);
      if (onRampCell(x, z)) fail(`${at}: fields "from" and "to" cover a ramp cell (x=${x} z=${z}); a railing stands on flat floor`);
      const fy = room.platformHeights.get(z * w + x) ?? Math.fround(rawFloor(x, z)); // the height the world stands on
      if (baseY === null) { baseY = lowY = fy; } else { baseY = Math.max(baseY, fy); lowY = Math.min(lowY, fy); }
    }
    if (baseY === null) fail(`${at}: fields "from", "to" and "thickness" cover no floor cell`);
    if (!(baseY - lowY <= 1e-6)) fail(`${at}: fields "from", "to" and "thickness" cover floor of two heights (${+lowY.toFixed(4)} and ${+baseY.toFixed(4)}); a railing stands on one flat floor`);
    const topY = baseY + r.height, barY = topY - t;
    if (!(Number.isFinite(topY) && topY - barY >= 0.001 - EPS && barY - baseY >= 0.001 - EPS) || topY > room.ceiling - 0.001) fail(`${at}: field "height" reaches the ceiling: floor ${+baseY.toFixed(4)} + height ${r.height} must stay 0.001 m under ceiling ${room.ceiling}`);
    const box = (a0, a1, b0, b1, y0, y1) => (axis === 'x' ? { x0: a0, x1: a1, z0: b0, z1: b1, y0, y1 } : { x0: b0, x1: b1, z0: a0, z1: a1, y0, y1 });
    const posts = [];
    for (let k = 0; k < postCount; k++) {
      const a0 = k === 0 ? lo : k === postCount - 1 ? hi - t : lo + t / 2 + k * spacing - t / 2, a1 = k === 0 ? lo + t : k === postCount - 1 ? hi : a0 + t; // the end faces are exactly `lo` and `hi`
      posts.push(box(a0, a1, across[0], across[1], baseY, barY));
    }
    for (let k = 0; k < postCount; k++) { // the sizes the posts really have, and the gaps between them
      const p = posts[k], a = axis === 'x' ? [p.x0, p.x1] : [p.z0, p.z1], nx = posts[k + 1], g = nx ? (axis === 'x' ? nx.x0 : nx.z0) - a[1] : 1;
      if (!(a[1] - a[0] >= 0.001 - EPS) || !(g >= 0.001 - EPS)) fail(`${at}: fields "from", "to", "thickness" and "postSpacing": post ${k} is ${+(a[1] - a[0]).toPrecision(6)} m wide with a gap of ${+g.toPrecision(6)} m after it, under 0.001 m`);
    }
    r.axis = axis; r.baseY = baseY; r.topY = topY; r.barY = barY; r.postCount = postCount;
    r.bounds = box(lo, hi, across[0], across[1], baseY, topY);
    r.bar = box(lo, hi, across[0], across[1], barY, topY);
    r.posts = posts;
  };
  room.railings.forEach((r, i) => (r.sloped ? slopeRail(r, i) : flatRail(r, i)));
  room.railings.forEach((r, i) => {
    const at = `object ${fileIndex.railings[i]} (${r.sloped ? 'stairRailing' : 'railing'})`, posts = r.posts;
    // no overlap with an earlier railing or with a column's widest section (positive area only; touching is fine)
    for (let j = 0; j < i; j++) {
      const o = room.railings[j].bounds;
      if (Math.min(r.bounds.x1, o.x1) - Math.max(r.bounds.x0, o.x0) > EPS && Math.min(r.bounds.z1, o.z1) - Math.max(r.bounds.z0, o.z0) > EPS) fail(`${at}: fields "from" and "to" overlap railing object ${fileIndex.railings[j]}`);
    }
    room.columns.forEach((c, j) => {
      const half = columnMaxHalf(c), b = r.bounds, [cx, cz] = c.center;
      const hit = c.shape === 'square' ? Math.min(b.x1, cx + half) - Math.max(b.x0, cx - half) > EPS && Math.min(b.z1, cz + half) - Math.max(b.z0, cz - half) > EPS
        : (cx - Math.max(b.x0, Math.min(b.x1, cx))) ** 2 + (cz - Math.max(b.z0, Math.min(b.z1, cz))) ** 2 < half * half - EPS;
      if (hit) fail(`${at}: fields "from" and "to" overlap column object ${fileIndex.columns[j]}`);
    });
    // light: every post and the bar are registered per cell they cover; the gaps stay free
    for (const b of [r.bar, ...posts]) {
      const [x0, x1] = cellSpan(b.x0, b.x1, w), [z0, z1] = cellSpan(b.z0, b.z1, room.d); // a generous index: makeSolid compares the real box
      for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) { const k = z * w + x; (room.railingCells.get(k) ?? room.railingCells.set(k, []).get(k)).push(b); }
    }
  });
  // ladders: heights from the floor on both sides of an edge; the boxes (uprights, rungs, brackets) are worked out once and shared by mesh, light and collision
  room.ladders.forEach((r, i) => {
    const at = `object ${fileIndex.ladders[i]} (ladder)`, u = room.unit, t = r.thickness, W = r.width, D = r.standOff;
    // work bounds first: sizes, rung count and the edge position are checked before any cell or rung loop
    for (const f of ['width', 'thickness', 'standOff', 'handHeight']) if (r[f] < 0.001) fail(`${at}: field "${f}" must be at least 0.001 m, got ${r[f]}`);
    if (!(W - 2 * t >= 0.001 - EPS)) fail(`${at}: fields "width" and "thickness": the width ${W} leaves less than 0.001 m between two uprights ${t} thick`);
    if (!Number.isSafeInteger(r.rungs) || r.rungs < 1 || r.rungs > RAIL_MAX_POSTS) fail(`${at}: field "rungs" must be a whole number from 1 to ${RAIL_MAX_POSTS}, got ${r.rungs}`);
    const ns = r.side === 'N' || r.side === 'S', sg = r.side === 'S' || r.side === 'E' ? 1 : -1; // ns: the edge runs along x (across axis z); sg: the sign of "toward the low floor" on the across axis
    const c = ns ? r.edge[0] : r.edge[1], nc = ns ? r.edge[1] : r.edge[0], cells = ns ? room.d : w, k = Math.round(nc / u);
    if (!(k >= 1 && k <= cells - 1) || !(Math.abs(nc - k * u) <= EPS)) fail(`${at}: field "edge" must lie on a cell boundary across the edge (a multiple of ${u} m between 1 and ${cells - 1} cells), got ${nc}`);
    // a local box: s along the edge, d from the riser toward the low floor, y up
    const box = (s0, s1, d0, d1, y0, y1) => { const sa = c + s0, sb = c + s1, da = nc + sg * d0, db = nc + sg * d1, dl = Math.min(da, db), dh = Math.max(da, db); return ns ? { x0: sa, x1: sb, z0: dl, z1: dh, y0, y1 } : { x0: dl, x1: dh, z0: sa, z1: sb, y0, y1 }; };
    const sizeOf = (b) => [b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0];
    const bad = (b) => !sizeOf(b).every((v) => v >= 0.001 - EPS) || ![b.x0, b.x1, b.z0, b.z1, b.y0, b.y1].every(Number.isFinite);
    const env0 = box(-W / 2, W / 2, 0, D + t, 0, 1);
    if (!(env0.x0 >= 0 && env0.x1 <= w * u && env0.z0 >= 0 && env0.z1 <= room.d * u)) fail(`${at}: fields "edge", "width" and "standOff" reach outside the plan`);
    if (bad(env0)) fail(`${at}: fields "edge", "width", "thickness" and "standOff": at these coordinates the ladder footprint is ${sizeOf(env0).filter((_, n) => n !== 1).map((v) => +v.toPrecision(6)).join(' x ')} m, under 0.001 m`);
    const sub = (v) => Math.max(1, Math.ceil(v / 0.5)), quads = (a, b2, c2) => 2 * (sub(a) * sub(b2) + sub(a) * sub(c2) + sub(b2) * sub(c2));
    // the floor on one side: the cells the rectangle really overlaps must be plain floor of one height
    const support = (b, which) => {
      let hi = null, lo = null;
      const [x0, x1] = cellSpan(b.x0, b.x1, w), [z0, z1] = cellSpan(b.z0, b.z1, room.d);
      for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
        if (!(Math.min(b.x1, (x + 1) * u) - Math.max(b.x0, x * u) > EPS && Math.min(b.z1, (z + 1) * u) - Math.max(b.z0, z * u) > EPS)) continue;
        if (room.plan[z][x] !== '.') fail(`${at}: fields "edge", "side" and "width" cover a cell that is not floor on the ${which} side (x=${x} z=${z}, plan symbol "${room.plan[z][x]}")`);
        if (room.doorHeights.has(z * w + x)) fail(`${at}: fields "edge", "side" and "width" cover a doorway cell on the ${which} side (x=${x} z=${z})`);
        if (onRampCell(x, z)) fail(`${at}: fields "edge", "side" and "width" cover a ramp cell on the ${which} side (x=${x} z=${z})`);
        const fy = room.platformHeights.get(z * w + x) ?? Math.fround(rawFloor(x, z));
        if (hi === null) { hi = lo = fy; } else { hi = Math.max(hi, fy); lo = Math.min(lo, fy); }
      }
      if (hi === null) fail(`${at}: fields "edge", "side" and "width" cover no floor cell on the ${which} side`);
      if (!(hi - lo <= 1e-6)) fail(`${at}: fields "edge", "side" and "width" cover floor of two heights on the ${which} side (${+lo.toFixed(4)} and ${+hi.toFixed(4)})`);
      return hi;
    };
    const highY = support(box(-W / 2, W / 2, -u, 0, 0, 1), 'high'), lowY = support(env0, 'low');
    const drop = highY - lowY, pitch = drop / (r.rungs + 1), topY = highY + r.handHeight;
    if (!(drop >= 0.001 - EPS)) fail(`${at}: fields "edge" and "side": the floor on the "${r.side}" side (${+lowY.toFixed(4)}) must be at least 0.001 m lower than the floor behind the edge (${+highY.toFixed(4)})`);
    if (!(pitch - t >= 0.001 - EPS)) fail(`${at}: fields "rungs" and "thickness": the rungs would be ${+pitch.toFixed(6)} m apart centre to centre, leaving under 0.001 m between rungs of ${t} m`);
    if (!(Number.isFinite(topY) && topY - highY >= 0.001 - EPS) || topY > room.ceiling - 0.001) fail(`${at}: field "handHeight" reaches the ceiling: floor ${+highY.toFixed(4)} + handHeight ${r.handHeight} must stay 0.001 m under ceiling ${room.ceiling}`);
    const budget = 2 * quads(t, topY - lowY, t) + r.rungs * quads(W - 2 * t, t, t) + 2 * quads(t, t, D) + 2 * (r.rungs + 2) * 2;
    if (!(budget <= RAIL_MAX_QUADS)) fail(`${at}: fields "rungs" and "handHeight": the ladder would need about ${budget} quads (at most ${RAIL_MAX_QUADS})`);
    // the shared boundaries, worked out once: uprights, rungs and brackets meet on exactly these numbers
    const SL1 = -W / 2 + t, SR0 = W / 2 - t;
    const uprights = [box(-W / 2, SL1, D, D + t, lowY, topY), box(SR0, W / 2, D, D + t, lowY, topY)];
    const brackets = [box(-W / 2, SL1, 0, D, highY - t, highY), box(SR0, W / 2, 0, D, highY - t, highY)];
    const steps = [];
    for (let n = 1; n <= r.rungs; n++) { const yk = lowY + n * pitch; steps.push(box(SL1, SR0, D, D + t, yk - t / 2, yk + t / 2)); }
    let prev = lowY;
    for (const b of steps) { if (!(b.y0 - prev >= 0.001 - EPS)) fail(`${at}: fields "rungs" and "thickness": a rung leaves less than 0.001 m under it at these heights`); prev = b.y1; }
    if (!(highY - prev >= 0.001 - EPS)) fail(`${at}: fields "rungs" and "thickness": the top rung leaves less than 0.001 m under the high floor`);
    for (const b of [...uprights, ...brackets, ...steps]) if (bad(b)) fail(`${at}: fields "width", "thickness", "standOff" and "rungs": a part of the ladder is thinner than 0.001 m at these coordinates`);
    r.ns = ns; r.sg = sg; r.lowY = lowY; r.highY = highY; r.topY = topY; r.pitch = pitch;
    r.bounds = box(-W / 2, W / 2, 0, D + t, lowY, topY);
    r.uprights = uprights; r.brackets = brackets; r.steps = steps;
    r.legs = []; r.hoop = null;
    if (r.grab !== undefined) { // item 38: each upright bends back over the deck in a half circle and stands on it with a short leg
      const dc = D + t / 2, R = r.grab / 2, leg = dc - r.grab;
      if (!(r.grab >= D + t + 0.001 - EPS && r.grab <= u + D + EPS)) fail(`${at}: field "grab" must be from ${+(D + t + 0.001).toFixed(4)} m (the leg stands behind the edge) to ${+(u + D).toFixed(4)} m (one cell of deck), got ${r.grab}`);
      if (topY + R + t / 2 > room.ceiling - 0.001) fail(`${at}: field "grab": the bend reaches the ceiling`);
      r.legs = [box(-W / 2, SL1, leg - t / 2, leg + t / 2, highY, topY), box(SR0, W / 2, leg - t / 2, leg + t / 2, highY, topY)];
      r.hoop = { c, nc, sg, dc, R, t, y: topY, spans: [[-W / 2, SL1], [SR0, W / 2]] };
      r.bounds = box(-W / 2, W / 2, leg - t / 2, D + t, lowY, topY + R + t / 2);
    }
    // no overlap (positive area) with a railing, a column's widest section or an earlier ladder
    const over = (a, b) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > EPS && Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) > EPS;
    room.railings.forEach((o, j) => { if (over(r.bounds, o.bounds)) fail(`${at}: fields "edge" and "width" overlap railing object ${fileIndex.railings[j]}`); });
    for (let j = 0; j < i; j++) if (over(r.bounds, room.ladders[j].bounds)) fail(`${at}: fields "edge" and "width" overlap ladder object ${fileIndex.ladders[j]}`);
    room.columns.forEach((cl, j) => {
      const half = columnMaxHalf(cl), b = r.bounds, [cx, cz] = cl.center;
      const hit = cl.shape === 'square' ? Math.min(b.x1, cx + half) - Math.max(b.x0, cx - half) > EPS && Math.min(b.z1, cz + half) - Math.max(b.z0, cz - half) > EPS
        : (cx - Math.max(b.x0, Math.min(b.x1, cx))) ** 2 + (cz - Math.max(b.z0, Math.min(b.z1, cz))) ** 2 < half * half - EPS;
      if (hit) fail(`${at}: fields "edge" and "width" overlap column object ${fileIndex.columns[j]}`);
    });
    // the grab bend as small boxes, one per drawn segment, so the light is stopped by it too
    const bend = [];
    if (r.hoop) for (const [s0, s1] of r.hoop.spans) for (let k = 0; k < 10; k++) {
      const { dc, R, y } = r.hoop, pts = [k, k + 1].flatMap((i) => [R - t / 2, R + t / 2].map((rad) => [dc - R + rad * Math.cos((Math.PI * i) / 10), y + rad * Math.sin((Math.PI * i) / 10)]));
      const ds = pts.map((p) => p[0]), hs = pts.map((p) => p[1]);
      bend.push(box(s0, s1, Math.min(...ds), Math.max(...ds), Math.min(...hs), Math.max(...hs)));
    }
    for (const b of [...uprights, ...steps, ...brackets, ...r.legs, ...bend]) {
      const [x0, x1] = cellSpan(b.x0, b.x1, w), [z0, z1] = cellSpan(b.z0, b.z1, room.d); // a generous index: makeSolid compares the real box
      for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) { const k2 = z * w + x; (room.ladderCells.get(k2) ?? room.ladderCells.set(k2, []).get(k2)).push(b); }
    }
  });
  // window rows: resolve each opening into a cavity box and register its wall cells and its mouths (faces that look at a floor cell)
  const WIN = { N: [0, 1, 1, 0], S: [0, -1, 1, 0], E: [-1, 0, 0, 1], W: [1, 0, 0, 1] }; // [inward x, inward z, across x, across z]
  const claimed = new Map(), laterals = [], derived = [];
  const inPlan = (x, z) => x >= 0 && z >= 0 && x < w && z < room.d;
  const onRamp = onRampCell;
  room.windowRows.forEach((row, i) => {
    const at = `object ${fileIndex.windowRows[i]} (windowRow)`, u = room.unit;
    // work bounds first: every number is checked before any loop that depends on it
    if (!Number.isSafeInteger(row.count) || row.count < 1) fail(`${at}: field "count" must be a whole number of at least 1`);
    const toCells = (m, f) => { const k = m / u; if (!(Math.abs(k - Math.round(k)) < 1e-6) || !(k < 1e9)) fail(`${at}: field "${f}" must be a whole number of cells (unit ${u} m), got ${m}`); return Math.round(k); };
    if (row.width < 0.001) fail(`${at}: field "width" must be at least 0.001 m, got ${row.width}`);
    const wc = toCells(row.width, 'width');
    if (row.gap < 0) fail(`${at}: field "gap" must not be negative`);
    const gc = row.count > 1 ? toCells(row.gap, 'gap') : 0;
    if (wc < 1) fail(`${at}: field "width" must be at least one cell`);
    if (row.count > 1 && (gc < 1 || row.gap < 0.001)) fail(`${at}: field "gap" must be at least one cell when count is above 1 (a solid post between openings)`);
    if (!(row.sill >= 0) || !(row.head - row.sill >= 0.001)) fail(`${at}: fields "sill" and "head" must satisfy 0 <= sill and head - sill >= 0.001 (sill ${row.sill}, head ${row.head})`);
    if (row.head > room.ceiling + 1e-6) fail(`${at}: field "head" reaches above the ceiling (${row.head} > ${room.ceiling})`);
    if (row.mode === 'through' && row.depth !== null) fail(`${at}: field "depth" is for a niche; a through opening runs through the whole wall`);
    if (row.mode === 'niche' && row.depth === null) fail(`${at}: field "depth" is necessary for a niche`);
    if (row.mode === 'niche' && row.depth < 0.001) fail(`${at}: field "depth" must be at least 0.001 m, got ${row.depth}`);
    if (row.slant !== 0 && (row.mode !== 'niche' || !(row.slant > 0) || !(2 * row.slant <= row.width - 0.001))) fail(`${at}: field "slant" (K8) is for a niche, above 0 and under half of "width" (${row.width} m), got ${row.slant}`);
    if (!Number.isSafeInteger(row.cell[0]) || !Number.isSafeInteger(row.cell[1]) || !inPlan(row.cell[0], row.cell[1])) fail(`${at}: field "cell" lies outside the plan`);
    const span = row.count * wc + (row.count - 1) * gc;
    const [ix, iz, ax, az] = WIN[row.side];
    const room_left = ax === 1 ? w - row.cell[0] : room.d - row.cell[1]; // cells from the first wall cell to the end of the plan along the row
    if (!(span <= room_left)) fail(`${at}: fields "cell", "count", "width" and "gap" make a row of ${span} cells but the plan has ${room_left} cells left along it`);
    for (let j = 0; j < row.count; j++) {
      const k = j * (wc + gc), runs = [];
      let exterior = false, exitFloor = false;
      for (let a = 0; a < wc; a++) {
        const ex = row.cell[0] + ax * (k + a), ez = row.cell[1] + az * (k + a);
        if (!inPlan(ex, ez) || room.plan[ez][ex] !== '#') fail(`${at}: field "cell" or "width" covers a cell that is not wall (x=${ex} z=${ez})`);
        const fx = ex - ix, fz = ez - iz;
        if (!inPlan(fx, fz) || room.plan[fz][fx] !== '.' || room.doorHeights.has(fz * w + fx)) fail(`${at}: the cell on side "${row.side}" of (${ex},${ez}) is not plain floor`);
        if (onRamp(fx, fz)) fail(`${at}: field "cell" has a ramp cell in front of the opening (x=${fx} z=${fz}); the floor in front of an opening is flat`);
        if (floorAt(fx, fz) > row.sill + 1e-6) fail(`${at}: field "sill" is below the floor at the opening (floor ${+floorAt(fx, fz).toFixed(3)}, sill ${row.sill})`);
        let x = ex, z = ez, run = 0;
        while (inPlan(x, z) && room.plan[z][x] === '#') { x += ix; z += iz; run++; }
        if (inPlan(x, z)) {
          if (room.plan[z][x] !== '.' || room.doorHeights.has(z * w + x)) fail(`${at}: the wall run from (${ex},${ez}) ends in a cell that is not plain floor (x=${x} z=${z}); check fields "cell" and "side"`);
          if (row.mode === 'through') { // a niche has no far mouth
            if (onRamp(x, z)) fail(`${at}: field "cell" has a ramp cell on the far side of the wall (x=${x} z=${z}); the floor at a mouth is flat`);
            if (floorAt(x, z) > row.sill + 1e-6) fail(`${at}: field "sill" is below the floor on the far side (floor ${+floorAt(x, z).toFixed(3)}, sill ${row.sill})`);
          }
          exitFloor = true;
        } else exterior = true;
        runs.push(run);
      }
      if (runs.some((r) => r !== runs[0]) ) fail(`${at}: fields "cell" and "width": the wall is not equally thick behind the opening (runs ${runs.join(', ')} cells)`);
      const run = runs[0], thick = run * u;
      let depth = thick;
      if (row.mode === 'niche') {
        depth = row.depth;
        if (depth > thick - (exterior ? 0.35 : 0.001) + 1e-9) fail(`${at}: field "depth" leaves no solid back wall (depth ${depth}, wall ${thick} m${exterior ? ', at least 0.35 m must stay on an outside wall' : ''})`);
      }
      const e0 = [row.cell[0] + ax * k, row.cell[1] + az * k];
      const range = (e, i, a, span) => (a === 1 ? [e * u, (e + span) * u] : i === 1 ? [e * u, e * u + depth] : [(e + 1) * u - depth, (e + 1) * u]);
      const [x0, x1] = range(e0[0], ix, ax, wc), [z0, z1] = range(e0[1], iz, az, wc);
      const ap = { slant: row.slant, mode: row.mode, side: row.side, x0, x1, z0, z1, sill: row.sill, head: row.head, inward: [ix, iz], across: [ax, az], cells: [], water: null, near: [], far: [], exterior, obj: fileIndex.windowRows[i] };
      for (let a = 0; a < wc; a++) {
        ap.near.push([e0[0] + ax * a - ix, e0[1] + az * a - iz]);
        if (row.mode === 'through' && exitFloor) ap.far.push([e0[0] + ax * a + ix * run, e0[1] + az * a + iz * run]);
      }
      for (let a = 0; a < wc; a++) {
        for (let r = 0; r < run; r++) {
          const x = e0[0] + ax * a + ix * r, z = e0[1] + az * a + iz * r, idx = z * w + x;
          if (claimed.has(idx)) fail(`${at}: wall cell (${x},${z}) already belongs to another opening (object ${claimed.get(idx)})`);
          claimed.set(idx, fileIndex.windowRows[i]);
          ap.cells.push(idx);
          if (!room.windowCells.has(idx)) room.windowCells.set(idx, []);
          room.windowCells.get(idx).push(ap);
        }
        room.windowMouths.set(mouthKey((e0[1] + az * a) * w + e0[0] + ax * a, ix, iz), ap);
        if (row.mode === 'through' && exitFloor) room.windowMouths.set(mouthKey((e0[1] + az * a + iz * (run - 1)) * w + e0[0] + ax * a + ix * (run - 1), -ix, -iz), ap);
      }
      for (let r = 0; r < run; r++) for (const s of [-1, wc]) laterals.push([e0[0] + ax * s + ix * r, e0[1] + az * s + iz * r, ap, fileIndex.windowRows[i]]);
      room.windowApertures.push(ap);
      if (row.mode === 'through' && exterior) { // light comes in through it: declare it as an opening of the outer wall it leaves by
        const from = ax === 1 ? e0[0] : e0[1];
        derived.push({ type: 'opening', wall: ix === 1 ? 'E' : ix === -1 ? 'W' : iz === 1 ? 'S' : 'N', from, to: from + wc, sill: row.sill, head: row.head, derived: true }); // derived: no "=" cells (item 36 tells it from a declared opening)
      }
    }
  });
  // each opening has a solid post on both sides (after all rows are known, so the order of objects does not matter)
  for (const [x, z, , obj] of laterals) {
    if (!inPlan(x, z) || room.plan[z][x] !== '#') fail(`object ${obj} (windowRow): an opening has no solid wall beside it at (${x},${z})`);
    if (claimed.has(z * w + x)) fail(`object ${obj} (windowRow): an opening touches another opening at (${x},${z}); leave a solid post`);
  }
  // surface openings (item 17): checked after every other component is known, so the order of objects never changes the verdict
  room.surfaceOpenings.forEach((o, i) => {
    const at = `object ${fileIndex.surfaceOpenings[i]} (surfaceOpening)`, u = room.unit, E = 1e-9;
    if (![o.x0, o.x1, o.z0, o.z1].every(Number.isSafeInteger)) fail(`${at}: fields "x" and "z" must be whole cell numbers`);
    if (o.x0 < 0 || o.z0 < 0 || o.x1 >= w || o.z1 >= room.d) fail(`${at}: fields "x" and "z" reach outside the plan (x ${o.x0}..${o.x1}, z ${o.z0}..${o.z1}, plan ${w} x ${room.d} cells)`);
    if (o.x0 === 0 || o.z0 === 0 || o.x1 === w - 1 || o.z1 === room.d - 1) fail(`${at}: fields "x" and "z" must not cover the outermost plan cells`);
    o.bounds = { x0: o.x0 * u, x1: (o.x1 + 1) * u, z0: o.z0 * u, z1: (o.z1 + 1) * u };
    const bw = o.bounds.x1 - o.bounds.x0, bd = o.bounds.z1 - o.bounds.z0;
    if (!Number.isFinite(bw) || !Number.isFinite(bd) || !(bw >= 0.001 - E) || !(bd >= 0.001 - E) || !(u >= 0.001 - E)) fail(`${at}: fields "x" and "z" make a hole under 0.001 m across at these coordinates (${bw} x ${bd} m, cell ${u} m)`);
    const floor = o.surface === 'floor', cells = [], edgeCells = [];
    if (o.round) {
      if (floor) fail(`${at}: field "round" is only for a ceiling hole (round floor holes are not made yet)`);
      if (o.depth !== undefined) fail(`${at}: fields "round" and "depth" cannot be used together (a round light well is not made yet)`);
      if (o.x1 - o.x0 + 1 < ROUND_MIN_CELLS || o.z1 - o.z0 + 1 < ROUND_MIN_CELLS) fail(`${at}: field "round" needs at least ${ROUND_MIN_CELLS} x ${ROUND_MIN_CELLS} cells, got ${o.x1 - o.x0 + 1} x ${o.z1 - o.z0 + 1}`);
      o.ellipse = ellipseOf(o.bounds);
    }
    // a floor hole needs one cell of the same plain floor all round it (the rim that the reveal stands on); a ceiling hole only its own cells
    const m = floor ? 1 : 0;
    let rimY = null;
    for (let z = o.z0 - m; z <= o.z1 + m; z++) for (let x = o.x0 - m; x <= o.x1 + m; x++) {
      const inside = x >= o.x0 && x <= o.x1 && z >= o.z0 && z <= o.z1, where = `x=${x} z=${z}`;
      if (room.plan[z][x] !== '.') fail(`${at}: fields "x" and "z" ${inside ? 'cover' : 'touch'} a cell that is not floor (${where}, plan symbol "${room.plan[z][x]}")`);
      if (room.doorHeights.has(z * w + x) || room.archCells.has(z * w + x)) fail(`${at}: fields "x" and "z" ${inside ? 'cover' : 'touch'} a doorway or arch cell (${where})`);
      if (floor) {
        if (onRampCell(x, z)) fail(`${at}: fields "x" and "z" ${inside ? 'cover' : 'touch'} a ramp cell (${where})`);
        if (room.platformHeights.has(z * w + x)) fail(`${at}: fields "x" and "z" ${inside ? 'cover' : 'touch'} a platform or stairs cell (${where})`);
        const fy = Math.fround(rawFloor(x, z));
        if (rimY === null) rimY = fy; else if (fy !== rimY) fail(`${at}: fields "x" and "z" cover floor of two heights (${+rimY.toFixed(4)} and ${+fy.toFixed(4)} at ${where}); a floor hole and its rim must be one flat height`);
      }
      if (inside) {
        const kind = o.round ? cellVsEllipse(o.ellipse, x * u, (x + 1) * u, z * u, (z + 1) * u) : 'inside';
        if (kind === 'inside') cells.push(z * w + x); else if (kind === 'edge') edgeCells.push(z * w + x);
      }
    }
    if (floor) {
      if (!(Number.isFinite(rimY) && rimY >= 0) || (rimY !== 0 && !(rimY >= 0.001 - E))) fail(`${at}: fields "x" and "z": the floor round the hole is ${rimY} m high; it must be 0 or at least 0.001 m`);
      o.floorY = rimY;
    }
    if (o.depth !== undefined) {
      if (!(o.depth <= 20)) fail(`${at}: field "depth" must be at most 20 m, got ${o.depth}`);
      if (!floor) o.topY = room.ceiling + o.depth;
    }
    if (floor && o.depth !== undefined) {
      o.bottomY = o.floorY - o.depth;
      if (new Set(cells.map((k) => waterBodyAtCell(room, k % w, Math.floor(k / w)))).size > 1) fail(`${at}: fields "x" and "z": the cells of one shaft must be one water body`);
    }
    // the same surface: leave one whole cell between two holes
    for (let j = 0; j < i; j++) {
      const p = room.surfaceOpenings[j];
      if (p.surface === o.surface && o.x0 - 1 <= p.x1 && p.x0 - 1 <= o.x1 && o.z0 - 1 <= p.z1 && p.z0 - 1 <= o.z1) fail(`${at}: fields "x" and "z" overlap or touch ${o.surface} opening object ${fileIndex.surfaceOpenings[j]}; leave one cell between two holes in the same surface`);
    }
    const over = (a, b) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > E && Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) > E;
    room.columns.forEach((cl, j) => { const half = columnMaxHalf(cl), [cx, cz] = cl.center; if (over(o.bounds, { x0: cx - half, x1: cx + half, z0: cz - half, z1: cz + half })) fail(`${at}: fields "x" and "z" meet column object ${fileIndex.columns[j]}`); });
    if (floor) {
      room.railings.forEach((r, j) => { if (over(o.bounds, r.bounds)) fail(`${at}: fields "x" and "z" meet railing object ${fileIndex.railings[j]}`); });
      // a ladder may stand off its edge by any distance, so its envelope can reach into a hole whose rim ends at the edge
      room.ladders.forEach((r, j) => { if (over(o.bounds, r.bounds)) fail(`${at}: fields "x" and "z" meet ladder object ${fileIndex.ladders[j]}`); });
      // a camera is where a walker starts: it must not stand over a place with no floor
      for (const [name, cam] of Object.entries(room.cameras)) {
        const cx = Math.floor(cam.pos[0] / u), cz = Math.floor(cam.pos[2] / u);
        if (cx >= o.x0 && cx <= o.x1 && cz >= o.z0 && cz <= o.z1) fail(`${at}: fields "x" and "z" remove the floor under camera "${name}"`);
      }
    }
    const map = floor ? room.floorOpeningCells : room.ceilingOpeningCells;
    for (const k of cells) map.set(k, o);
    for (const k of edgeCells) room.ceilingEdgeCells.set(k, o);
  });
  // spiral stairs: plain numbers first, then the floor under the footprint, the neighbours, and last the generated geometry (which checks its own work before it allocates)
  room.spiralStairs.forEach((s, i) => {
    const at = `object ${fileIndex.spiralStairs[i]} (spiralStair)`, u = room.unit, R = s.radius, [cx, cz] = s.center;
    for (const f of ['radius', 'coreRadius', 'rise', 'thickness']) if (s[f] < 0.001) fail(`${at}: field "${f}" must be at least 0.001 m, got ${s[f]}`);
    if (!(R - s.coreRadius >= 0.001 - EPS)) fail(`${at}: fields "radius" and "coreRadius": the treads would be ${+(R - s.coreRadius).toPrecision(6)} m wide (at least 0.001 m)`);
    if (!(s.rise - s.thickness >= 0.001 - EPS)) fail(`${at}: fields "rise" and "thickness": the gap between two turns would be ${+(s.rise - s.thickness).toPrecision(6)} m (at least 0.001 m)`);
    if (!Number.isSafeInteger(s.stepsPerTurn) || s.stepsPerTurn < 4 || s.stepsPerTurn > 64) fail(`${at}: field "stepsPerTurn" must be a whole number from 4 to 64, got ${s.stepsPerTurn}`);
    if (!Number.isSafeInteger(s.steps) || s.steps < 1 || s.steps > 256) fail(`${at}: field "steps" must be a whole number from 1 to 256, got ${s.steps}`);
    if (!(s.startAngle >= -360 && s.startAngle <= 360)) fail(`${at}: field "startAngle" must be from -360 to 360 degrees, got ${s.startAngle}`);
    const bb = { x0: cx - R, x1: cx + R, z0: cz - R, z1: cz + R };
    if (![bb.x0, bb.x1, bb.z0, bb.z1].every(Number.isFinite)) fail(`${at}: fields "center" and "radius" do not give a finite footprint`);
    if (!(bb.x1 - bb.x0 >= 0.001 - EPS) || !(bb.z1 - bb.z0 >= 0.001 - EPS)) fail(`${at}: fields "center" and "radius": the footprint is under 0.001 m across at these coordinates`);
    if (!(bb.x0 >= 0 && bb.x1 <= w * u && bb.z0 >= 0 && bb.z1 <= room.d * u)) fail(`${at}: fields "center" and "radius" reach outside the plan`);
    // the floor under the footprint's box: plain floor of one height (a platform or a flat tread is fine)
    let hi = null, lo = null;
    const [x0, x1] = cellSpan(bb.x0, bb.x1, w), [z0, z1] = cellSpan(bb.z0, bb.z1, room.d);
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      if (!(Math.min(bb.x1, (x + 1) * u) - Math.max(bb.x0, x * u) > EPS && Math.min(bb.z1, (z + 1) * u) - Math.max(bb.z0, z * u) > EPS)) continue;
      if (room.plan[z][x] !== '.') fail(`${at}: fields "center" and "radius" cover a cell that is not floor (x=${x} z=${z}, plan symbol "${room.plan[z][x]}")`);
      if (room.doorHeights.has(z * w + x) || room.archCells.has(z * w + x)) fail(`${at}: fields "center" and "radius" cover a doorway or arch cell (x=${x} z=${z})`);
      if (onRampCell(x, z)) fail(`${at}: fields "center" and "radius" cover a ramp cell (x=${x} z=${z})`);
      if (room.floorOpeningCells.has(z * w + x)) fail(`${at}: fields "center" and "radius" cover a floor opening (x=${x} z=${z})`);
      const fy = room.platformHeights.get(z * w + x) ?? Math.fround(rawFloor(x, z));
      if (hi === null) { hi = lo = fy; } else { hi = Math.max(hi, fy); lo = Math.min(lo, fy); }
    }
    if (hi === null) fail(`${at}: fields "center" and "radius" cover no floor cell`);
    if (!(hi - lo <= 1e-6)) fail(`${at}: fields "center" and "radius" cover floor of two heights (${+lo.toFixed(4)} and ${+hi.toFixed(4)})`);
    const baseY = hi, topY = baseY + s.steps * s.rise;
    if (!Number.isFinite(topY) || !(room.ceiling - topY >= 0.001 - EPS)) fail(`${at}: fields "rise" and "steps" reach the ceiling: floor ${+baseY.toFixed(4)} + ${s.steps} x ${s.rise} must stay 0.001 m under ceiling ${room.ceiling}`);
    // the neighbours: no overlap (positive area) of the footprint's box with a column's widest section, a railing, a ladder or an earlier spiral (a floor hole is caught by the floor check above)
    const over = (a, b) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > EPS && Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) > EPS;
    room.columns.forEach((cl, j) => {
      const half = columnMaxHalf(cl), [ox, oz] = cl.center;
      const hit = cl.shape === 'square' ? Math.min(bb.x1, ox + half) - Math.max(bb.x0, ox - half) > EPS && Math.min(bb.z1, oz + half) - Math.max(bb.z0, oz - half) > EPS
        : (ox - Math.max(bb.x0, Math.min(bb.x1, ox))) ** 2 + (oz - Math.max(bb.z0, Math.min(bb.z1, oz))) ** 2 < half * half - EPS;
      if (hit) fail(`${at}: fields "center" and "radius" overlap column object ${fileIndex.columns[j]}`);
    });
    room.railings.forEach((o, j) => { if (over(bb, o.bounds)) fail(`${at}: fields "center" and "radius" overlap railing object ${fileIndex.railings[j]}`); });
    room.ladders.forEach((o, j) => { if (over(bb, o.bounds)) fail(`${at}: fields "center" and "radius" overlap ladder object ${fileIndex.ladders[j]}`); });
    for (let j = 0; j < i; j++) if (over(bb, room.spiralStairs[j].bounds)) fail(`${at}: fields "center" and "radius" overlap spiralStair object ${fileIndex.spiralStairs[j]}`);
    // a camera is where a walker starts: not inside the cylinder
    for (const [name, cam] of Object.entries(room.cameras)) if (Math.hypot(cam.pos[0] - cx, cam.pos[2] - cz) < R) fail(`${at}: fields "center" and "radius" put camera "${name}" inside the stair`);
    let desc;
    try { desc = buildSpiral(s, baseY); } catch (e) { fail(`${at}: ${e.message}`); }
    Object.assign(s, desc);
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) { const k2 = z * w + x; (room.spiralCells.get(k2) ?? room.spiralCells.set(k2, []).get(k2)).push(s); } // a generous index: makeSolid tests the real shape
  });
  // small props (item 20): checked last, after every other component is known. A block or a grille is a few AABBs (parts) that mesh, light and collision all share.
  const PROP_MAX_SLATS = 64, GAP = 0.001;
  room.props.forEach((p, i) => {
    const at = `object ${fileIndex.props[i]} (prop)`, u = room.unit, grille = p.kind === 'grille', [cx, cz] = p.center;
    for (const f of ['side', 'lift', 'slats', 'thickness']) {
      if (grille && p[f] === null) fail(`${at}: field "${f}" is necessary for a grille`);
      if (!grille && p[f] !== null) fail(`${at}: field "${f}" is for a grille; a block has only center, width, depth and height`);
    }
    for (const f of ['width', 'depth', 'height']) if (p[f] < GAP) fail(`${at}: field "${f}" must be at least 0.001 m, got ${p[f]}`);
    let gap = 0;
    if (grille) {
      if (p.thickness < GAP) fail(`${at}: field "thickness" must be at least 0.001 m, got ${p.thickness}`);
      if (!(p.lift >= 0)) fail(`${at}: field "lift" must be 0 or more, got ${p.lift}`);
      if (!Number.isSafeInteger(p.slats) || p.slats < 2 || p.slats > PROP_MAX_SLATS) fail(`${at}: field "slats" must be a whole number from 2 to ${PROP_MAX_SLATS}, got ${p.slats}`);
      gap = (p.height - p.slats * p.thickness) / (p.slats - 1);
      if (!(Number.isFinite(gap) && gap >= GAP - EPS)) fail(`${at}: fields "height", "slats" and "thickness": the gaps between slats would be ${+gap.toPrecision(6)} m (at least 0.001 m)`);
    }
    // the footprint: a block is centred on `center`; a grille has its back on the wall plane and stands out by depth
    const ns = p.side === 'N' || p.side === 'S', sgn = p.side === 'S' || p.side === 'E' ? 1 : -1; // ns: the wall runs along x; sgn: the sign, on the axis across the wall, of the way into the room
    let bb, plane = null;
    if (grille) {
      const nc = ns ? cz : cx, ac = ns ? cx : cz, cells = ns ? room.d : w, k = Math.round(nc / u);
      if (!(k >= 1 && k <= cells - 1) || !(Math.abs(nc - k * u) <= EPS)) fail(`${at}: field "center" must put the wall plane (${ns ? 'z' : 'x'}) on a cell boundary between 1 and ${cells - 1} cells, got ${nc}`);
      plane = k * u;
      const n0 = sgn > 0 ? plane : plane - p.depth, n1 = sgn > 0 ? plane + p.depth : plane;
      bb = ns ? { x0: ac - p.width / 2, x1: ac + p.width / 2, z0: n0, z1: n1 } : { x0: n0, x1: n1, z0: ac - p.width / 2, z1: ac + p.width / 2 };
    } else bb = { x0: cx - p.width / 2, x1: cx + p.width / 2, z0: cz - p.depth / 2, z1: cz + p.depth / 2 };
    if (![bb.x0, bb.x1, bb.z0, bb.z1].every(Number.isFinite)) fail(`${at}: fields "center", "width" and "depth" do not give a finite footprint`);
    if (!(bb.x0 >= 0 && bb.x1 <= w * u && bb.z0 >= 0 && bb.z1 <= room.d * u)) fail(`${at}: fields "center", "width" and "depth" reach outside the plan`);
    if (!(bb.x1 - bb.x0 >= 0.001 - EPS) || !(bb.z1 - bb.z0 >= 0.001 - EPS)) fail(`${at}: fields "center", "width" and "depth": the footprint is ${+(bb.x1 - bb.x0).toPrecision(6)} x ${+(bb.z1 - bb.z0).toPrecision(6)} m at these coordinates, under 0.001 m`);
    const sub = (v) => Math.max(1, Math.ceil(v / 0.5)), quads = (a, b2, c2) => 2 * (sub(a) * sub(b2) + sub(a) * sub(c2) + sub(b2) * sub(c2));
    const budget = grille ? p.slats * quads(bb.x1 - bb.x0, p.thickness, bb.z1 - bb.z0) : quads(bb.x1 - bb.x0, p.height, bb.z1 - bb.z0);
    if (!(budget <= RAIL_MAX_QUADS)) fail(`${at}: fields "width", "depth" and "height": the prop would need about ${budget} quads (at most ${RAIL_MAX_QUADS})`);
    // the rectangle that must stand on plain floor: a block keeps 0.001 m from walls and risers; a grille keeps it at the sides and the front, and touches its wall at the back
    const gx = 0.001, sup = grille ? (ns ? { x0: bb.x0 - gx, x1: bb.x1 + gx, z0: sgn > 0 ? bb.z0 : bb.z0 - gx, z1: sgn > 0 ? bb.z1 + gx : bb.z1 } : { x0: sgn > 0 ? bb.x0 : bb.x0 - gx, x1: sgn > 0 ? bb.x1 + gx : bb.x1, z0: bb.z0 - gx, z1: bb.z1 + gx }) : { x0: bb.x0 - gx, x1: bb.x1 + gx, z0: bb.z0 - gx, z1: bb.z1 + gx };
    let hi = null, lo = null;
    const [x0, x1] = cellSpan(sup.x0, sup.x1, w), [z0, z1] = cellSpan(sup.z0, sup.z1, room.d);
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      if (!(Math.min(sup.x1, (x + 1) * u) - Math.max(sup.x0, x * u) > EPS && Math.min(sup.z1, (z + 1) * u) - Math.max(sup.z0, z * u) > EPS)) continue;
      const k2 = z * w + x, where = `x=${x} z=${z}`;
      if (room.plan[z][x] !== '.') fail(`${at}: fields "center", "width" and "depth" cover a cell that is not floor (${where}, plan symbol "${room.plan[z][x]}")`);
      if (room.doorHeights.has(k2) || room.archCells.has(k2)) fail(`${at}: fields "center", "width" and "depth" cover a doorway or arch cell (${where})`);
      if (onRampCell(x, z)) fail(`${at}: fields "center", "width" and "depth" cover a ramp cell (${where})`);
      if (room.floorOpeningCells.has(k2)) fail(`${at}: fields "center", "width" and "depth" cover a floor opening (${where})`);
      const fy = room.platformHeights.get(k2) ?? Math.fround(rawFloor(x, z));
      if (hi === null) { hi = lo = fy; } else { hi = Math.max(hi, fy); lo = Math.min(lo, fy); }
    }
    if (hi === null) fail(`${at}: fields "center", "width" and "depth" cover no floor cell`);
    if (!(hi - lo <= 1e-6)) fail(`${at}: fields "center", "width" and "depth" cover floor of two heights (${+lo.toFixed(4)} and ${+hi.toFixed(4)})`);
    const baseY = hi;
    if (grille) { // the whole wall behind it is solid wall that no doorway, arch or window opens
      const [ix, iz] = ns ? [0, sgn] : [sgn, 0], k = Math.round(plane / u), wn = sgn > 0 ? k - 1 : k, rn = sgn > 0 ? k : k - 1;
      const [a0, a1] = ns ? [bb.x0, bb.x1] : [bb.z0, bb.z1], [c0, c1] = cellSpan(a0, a1, ns ? w : room.d);
      for (let a = c0; a <= c1; a++) {
        if (!(Math.min(a1, (a + 1) * u) - Math.max(a0, a * u) > EPS)) continue;
        const [wx, wz] = ns ? [a, wn] : [wn, a], [rx, rz] = ns ? [a, rn] : [rn, a], wi = wz * w + wx;
        if (room.plan[wz][wx] !== '#' || room.plan[rz][rx] !== '.') fail(`${at}: fields "center", "side" and "width": the grille's back is not on a solid wall facing the room at cell (${wx},${wz})`);
        if (room.windowMouths.has(mouthKey(wi, ix, iz)) || room.windowMouths.has(mouthKey(wi, -ix, -iz)) || room.windowCells.has(wi)) fail(`${at}: fields "center", "side" and "width": the wall behind the grille has a window opening at cell (${wx},${wz})`);
      }
    }
    const parts = [];
    let lowY = baseY, highY = baseY + p.height;
    if (grille) {
      lowY = baseY + p.lift; highY = lowY + p.height;
      if (p.lift > 0 && !(lowY > baseY)) fail(`${at}: field "lift" is lost against the floor height at these coordinates`);
      const pitch = p.thickness + gap;
      for (let k = 0; k < p.slats; k++) {
        const y0 = k === p.slats - 1 ? highY - p.thickness : lowY + k * pitch, y1 = k === p.slats - 1 ? highY : y0 + p.thickness;
        parts.push({ ...bb, y0, y1 });
      }
    } else parts.push({ ...bb, y0: baseY, y1: highY });
    const sizeOf = (b) => [b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0];
    if (!Number.isFinite(highY) || !(highY - lowY >= GAP - EPS)) fail(`${at}: fields "height" and "lift": the prop is under 0.001 m high at these heights (${+lowY.toPrecision(8)} to ${+highY.toPrecision(8)})`);
    if (!(room.ceiling - highY >= GAP - EPS)) fail(`${at}: fields "height" and "lift" reach the ceiling: top ${+highY.toFixed(4)} must stay 0.001 m under ceiling ${room.ceiling}`);
    for (const b of parts) if (![b.x0, b.x1, b.y0, b.y1, b.z0, b.z1].every(Number.isFinite) || !sizeOf(b).every((v) => v >= GAP - EPS)) fail(`${at}: fields "height", "slats" and "thickness": a part of the prop is thinner than 0.001 m at these coordinates`);
    for (let k = 0; k + 1 < parts.length; k++) if (!(parts[k + 1].y0 - parts[k].y1 >= GAP - EPS)) fail(`${at}: fields "height", "slats" and "thickness": two slats leave less than 0.001 m between them at these heights`);
    const actualBudget = parts.reduce((sum, b) => sum + quads(...sizeOf(b)), 0); // the work the rounded boxes really need (the first check used the numbers as typed)
    if (!Number.isFinite(actualBudget) || actualBudget > RAIL_MAX_QUADS) fail(`${at}: fields "width", "depth" and "height": the generated prop would need ${actualBudget} quads (at most ${RAIL_MAX_QUADS})`);
    Object.assign(p, { ns, sgn, baseY, lowY, topY: highY, bounds: { ...bb, y0: lowY, y1: highY }, parts });
    // the neighbours: no overlap (positive area) of the rectangle with a column's widest section, a railing, a ladder, a spiral stair or an earlier prop
    const over = (a, b) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > EPS && Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) > EPS;
    room.columns.forEach((cl, j) => {
      const half = columnMaxHalf(cl), [ox, oz] = cl.center;
      const hit = cl.shape === 'square' ? over(sup, { x0: ox - half, x1: ox + half, z0: oz - half, z1: oz + half })
        : (ox - Math.max(sup.x0, Math.min(sup.x1, ox))) ** 2 + (oz - Math.max(sup.z0, Math.min(sup.z1, oz))) ** 2 < half * half - EPS;
      if (hit) fail(`${at}: fields "center", "width" and "depth" overlap column object ${fileIndex.columns[j]}`);
    });
    room.railings.forEach((o, j) => { if (over(sup, o.bounds)) fail(`${at}: fields "center", "width" and "depth" overlap railing object ${fileIndex.railings[j]}`); });
    room.ladders.forEach((o, j) => { if (over(sup, o.bounds)) fail(`${at}: fields "center", "width" and "depth" overlap ladder object ${fileIndex.ladders[j]}`); });
    room.spiralStairs.forEach((o, j) => { if (over(sup, o.bounds)) fail(`${at}: fields "center", "width" and "depth" overlap spiralStair object ${fileIndex.spiralStairs[j]}`); });
    for (let j = 0; j < i; j++) if (over(sup, room.props[j].bounds)) fail(`${at}: fields "center", "width" and "depth" overlap prop object ${fileIndex.props[j]}`);
    // a camera is where a walker starts: not inside the footprint
    for (const [name, cam] of Object.entries(room.cameras)) if (cam.pos[0] >= bb.x0 && cam.pos[0] <= bb.x1 && cam.pos[2] >= bb.z0 && cam.pos[2] <= bb.z1) fail(`${at}: fields "center", "width" and "depth" put camera "${name}" inside the prop`);
    for (const b of parts) { // a generous index: makeSolid tests the real box
      const [px0, px1] = cellSpan(b.x0, b.x1, w), [pz0, pz1] = cellSpan(b.z0, b.z1, room.d);
      for (let z = pz0; z <= pz1; z++) for (let x = px0; x <= px1; x++) { const k2 = z * w + x; (room.propCells.get(k2) ?? room.propCells.set(k2, []).get(k2)).push(b); }
    }
  });
  // wall paths (item 16): exact shapes on flat floor of one height, inside the plan, no camera inside
  room.wallPaths.forEach((p, i) => {
    const at = `object ${fileIndex.wallPaths[i]} (wallPath)`, u = room.unit, W = w * u, D = room.d * u;
    for (const [x, z] of p.points) if (!(x > 0 && x < W && z > 0 && z < D)) fail(`${at}: field "points": (${x}, ${z}) is outside the plan (0..${W} x 0..${D} m)`);
    const shape = pathShape(p);
    if (!(shape.shortest >= 0.001)) fail(`${at}: field "points": two neighbouring points are less than 0.001 m apart`);
    if (shape.turn > MAX_TURN + 1e-9) fail(`${at}: fields "points" and "bulge": the path turns by ${+(shape.turn * 180 / Math.PI).toFixed(1)} degrees at a joint (at most 150)`);
    const minR = p.thickness / 2 / Math.cos(ARC_TURN / 2) + 0.001; // the inner mitre of one arc step stays short of the centre
    if (!(shape.radius >= minR)) fail(`${at}: fields "bulge" and "thickness": an arc of radius ${+shape.radius.toPrecision(6)} m is too tight for a wall ${p.thickness} m thick (radius at least ${+minR.toFixed(4)} m)`);
    if (!(p.thickness < Math.min(W, D))) fail(`${at}: field "thickness": ${p.thickness} m does not fit in the plan`);
    const samples = pathSampleCount(p); // counted before any point is made
    if (!(samples <= MAX_SAMPLES)) fail(`${at}: fields "points", "bulge" and "caps": the path would need ${samples} samples (at most ${MAX_SAMPLES})`);
    const prep = preparePath(p);
    if (![prep.box.x0, prep.box.x1, prep.box.z0, prep.box.z1].every(Number.isFinite) || prep.box.x0 <= 0 || prep.box.z0 <= 0 || prep.box.x1 >= W || prep.box.z1 >= D) fail(`${at}: fields "points" and "thickness": the wall reaches outside the plan`);
    const wrongShape = footprintProblem(prep);
    if (wrongShape) fail(`${at}: fields "points", "bulge" and "thickness": ${wrongShape}`);
    let baseY = null;
    for (const [cx, cz] of pathCells(prep, u)) {
      const k = cz * w + cx, where = `x=${cx} z=${cz}`;
      if (room.plan[cz]?.[cx] !== '.') fail(`${at}: the wall stands on a cell that is not floor (${where}, plan symbol "${room.plan[cz]?.[cx]}")`);
      if (onRampCell(cx, cz)) fail(`${at}: the wall stands on a ramp cell (${where})`);
      if (room.floorOpeningCells.has(k)) fail(`${at}: the wall stands on a floor opening (${where})`);
      if (room.doorHeights.has(k) || room.archCells.has(k)) fail(`${at}: the wall stands in a doorway or arch cell (${where})`);
      const fy = room.platformHeights.get(k) ?? rawFloor(cx, cz);
      if (baseY === null) baseY = fy; else if (Math.abs(fy - baseY) > 1e-9) fail(`${at}: the wall stands on floor of two heights (${+baseY.toFixed(4)} and ${+fy.toFixed(4)} at ${where}); it needs one flat floor`);
      (room.wallPathCells.get(k) ?? room.wallPathCells.set(k, []).get(k)).push(p);
    }
    const topY = p.height === null ? room.ceiling : baseY + Math.max(p.height, p.heightTo ?? 0); // a slanted top (K3): the envelope takes the higher end
    if (topY > room.ceiling + 1e-9) fail(`${at}: field "height": the top ${+topY.toFixed(4)} m is above the ceiling ${room.ceiling} m`);
    for (const [name, cam] of Object.entries(room.cameras)) if (cam.pos[1] > baseY && cam.pos[1] < topY && footprintContains(prep, cam.pos[0], cam.pos[2])) fail(`${at}: camera "${name}" is inside the wall`);
    Object.assign(p, { prep, baseY, topY });
    if (p.heightTo !== undefined) p.slant = slantOf(p, baseY); // the line, its length and the two top heights
  });
  // rounded platforms (K7): an exact polygon on one flat floor, stored like a wall path for the solid test (baseY, topY, prep) and meshed and walked by its own code
  const SLAB_ARC = 12; // segments per round corner
  room.slabs.forEach((sl, i) => {
    const at = `object ${fileIndex.slabs[i]} (roundPlatform)`, u = room.unit, EPSL = 1e-9;
    if (![sl.x0, sl.x1, sl.z0, sl.z1].every(Number.isSafeInteger)) fail(`${at}: fields "x" and "z" must be whole cell numbers`);
    if (sl.x0 < 1 || sl.z0 < 1 || sl.x1 > w - 2 || sl.z1 > room.d - 2) fail(`${at}: fields "x" and "z" must stay inside the plan, off the outermost cells (x ${sl.x0}..${sl.x1}, z ${sl.z0}..${sl.z1}, plan ${w} x ${room.d} cells)`);
    const X0 = sl.x0 * u, X1 = (sl.x1 + 1) * u, Z0 = sl.z0 * u, Z1 = (sl.z1 + 1) * u, r = sl.radius;
    if (!(X1 - X0 >= 0.001) || !(Z1 - Z0 >= 0.001)) fail(`${at}: fields "x" and "z" make a block under 0.001 m across`);
    if (!(r >= 0.001) || r > Math.min(X1 - X0, Z1 - Z0) / 2 + EPSL) fail(`${at}: field "radius" must be from 0.001 m to half the shorter side (${+(Math.min(X1 - X0, Z1 - Z0) / 2).toFixed(4)} m), got ${r}`);
    let baseY = null;
    for (let z = sl.z0; z <= sl.z1; z++) for (let x = sl.x0; x <= sl.x1; x++) {
      const k = z * w + x, where = `x=${x} z=${z}`;
      if (room.plan[z][x] !== '.') fail(`${at}: fields "x" and "z" cover a cell that is not floor (${where}, plan symbol "${room.plan[z][x]}")`);
      if (onRampCell(x, z)) fail(`${at}: fields "x" and "z" cover a ramp cell (${where})`);
      if (room.floorOpeningCells.has(k) || room.ceilingOpeningCells.has(k) || room.ceilingEdgeCells.has(k)) fail(`${at}: fields "x" and "z" cover a floor or ceiling opening (${where})`);
      if (room.doorHeights.has(k) || room.archCells.has(k)) fail(`${at}: fields "x" and "z" cover a doorway or arch cell (${where})`);
      if (room.platformHeights.has(k)) fail(`${at}: fields "x" and "z" cover a platform or stairs cell (${where})`);
      const fy = rawFloor(x, z);
      if (baseY === null) baseY = fy; else if (Math.abs(fy - baseY) > 1e-9) fail(`${at}: fields "x" and "z" cover floor of two heights (${+baseY.toFixed(4)} and ${+fy.toFixed(4)} at ${where}); it needs one flat floor`);
    }
    const topY = sl.top;
    if (!(topY - baseY >= 0.001) || !(topY <= room.ceiling - 0.001)) fail(`${at}: field "top" ${topY} must be at least 0.001 m above the floor ${+baseY.toFixed(4)} and 0.001 m under the ceiling ${room.ceiling}`);
    // the polygon: the rectangle with the chosen corners cut by a quarter circle each
    const pts = [], arc = (cx, cz, a0) => { for (let k = 0; k <= SLAB_ARC; k++) { const a = a0 + (Math.PI / 2) * (k / SLAB_ARC); pts.push([cx + r * Math.cos(a), cz + r * Math.sin(a)]); } };
    const rd = (c) => sl.corners.includes(c);
    if (rd('NW')) arc(X0 + r, Z0 + r, Math.PI); else pts.push([X0, Z0]);
    if (rd('NE')) arc(X1 - r, Z0 + r, 1.5 * Math.PI); else pts.push([X1, Z0]);
    if (rd('SE')) arc(X1 - r, Z1 - r, 0); else pts.push([X1, Z1]);
    if (rd('SW')) arc(X0 + r, Z1 - r, 0.5 * Math.PI); else pts.push([X0, Z1]);
    for (let k = pts.length - 1; k >= 0; k--) { const q = pts[(k + 1) % pts.length]; if (pts.length > 3 && Math.hypot(pts[k][0] - q[0], pts[k][1] - q[1]) < 1e-9) pts.splice(k, 1); } // a radius of half the short side makes neighbouring arcs meet: drop the repeated point
    const prep = prepareLoops([pts]);
    const bounds = { x0: X0, x1: X1, z0: Z0, z1: Z1 };
    const over = (b) => Math.min(X1, b.x1) - Math.max(X0, b.x0) > EPSL && Math.min(Z1, b.z1) - Math.max(Z0, b.z0) > EPSL;
    room.columns.forEach((cl, j) => { const half = columnMaxHalf(cl), [cx, cz] = cl.center; if (over({ x0: cx - half, x1: cx + half, z0: cz - half, z1: cz + half })) fail(`${at}: fields "x" and "z" meet column object ${fileIndex.columns[j]}`); });
    room.railings.forEach((o, j) => { if (over(o.bounds)) fail(`${at}: fields "x" and "z" meet railing object ${fileIndex.railings[j]}`); });
    room.ladders.forEach((o, j) => { if (over(o.bounds)) fail(`${at}: fields "x" and "z" meet ladder object ${fileIndex.ladders[j]}`); });
    room.props.forEach((o, j) => { if (over(o.bounds)) fail(`${at}: fields "x" and "z" meet prop object ${fileIndex.props[j]}`); });
    room.spiralStairs.forEach((o, j) => { if (over(o.bounds)) fail(`${at}: fields "x" and "z" meet spiral stair object ${fileIndex.spiralStairs[j]}`); });
    room.wallPaths.forEach((o, j) => { if (over(o.prep.box)) fail(`${at}: fields "x" and "z" meet wall path object ${fileIndex.wallPaths[j]}`); });
    for (let j = 0; j < i; j++) { const o = room.slabs[j]; if (Math.min(X1, (o.x1 + 1) * u) - Math.max(X0, o.x0 * u) > EPSL && Math.min(Z1, (o.z1 + 1) * u) - Math.max(Z0, o.z0 * u) > EPSL) fail(`${at}: fields "x" and "z" overlap roundPlatform object ${fileIndex.slabs[j]}`); }
    for (const [name, cam] of Object.entries(room.cameras)) if (cam.pos[1] > baseY && cam.pos[1] < topY && footprintContains(prep, cam.pos[0], cam.pos[2])) fail(`${at}: camera "${name}" is inside the block`);
    Object.assign(sl, { prep, baseY, topY, bounds, walkable: true });
    for (const [cx, cz] of pathCells(prep, u)) { const k = cz * w + cx; (room.wallPathCells.get(k) ?? room.wallPathCells.set(k, []).get(k)).push(sl); }
  });
  // K5 (roundProp) and K6 (wallPipe): small solids with a plan footprint of their own. Each becomes a prism (polygon footprint, y range) that collision, light and shadow read like a wall path.
  const EPR = 1e-9;
  const flatFloorUnder = (at, x0, x1, z0, z1, f) => { // the one flat plain floor under a rectangle (metres); returns its height
    if (!(x0 >= 0 && z0 >= 0 && x1 <= w * room.unit && z1 <= room.d * room.unit)) fail(`${at}: ${f} reach outside the plan`);
    const [cx0, cx1] = cellSpan(x0, x1, w), [cz0, cz1] = cellSpan(z0, z1, room.d);
    let baseY = null;
    for (let z = cz0; z <= cz1; z++) for (let x = cx0; x <= cx1; x++) {
      const u = room.unit;
      if (!(Math.min(x1, (x + 1) * u) - Math.max(x0, x * u) > EPR && Math.min(z1, (z + 1) * u) - Math.max(z0, z * u) > EPR)) continue;
      const k = z * w + x, where = `x=${x} z=${z}`;
      if (room.plan[z][x] !== '.') fail(`${at}: ${f} cover a cell that is not floor (${where}, plan symbol "${room.plan[z][x]}")`);
      if (onRampCell(x, z)) fail(`${at}: ${f} cover a ramp cell (${where})`);
      if (room.floorOpeningCells.has(k) || room.ceilingOpeningCells.has(k) || room.ceilingEdgeCells.has(k)) fail(`${at}: ${f} cover a floor or ceiling opening (${where})`);
      if (room.doorHeights.has(k) || room.archCells.has(k) || room.platformHeights.has(k)) fail(`${at}: ${f} cover a doorway, arch, platform or stairs cell (${where})`);
      const fy = rawFloor(x, z);
      if (baseY === null) baseY = fy; else if (Math.abs(fy - baseY) > 1e-9) fail(`${at}: ${f} cover floor of two heights (${+baseY.toFixed(4)} and ${+fy.toFixed(4)} at ${where}); it needs one flat floor`);
    }
    if (baseY === null) fail(`${at}: ${f} cover no floor cell`);
    return baseY;
  };
  const prismOver = (at, f, bb, prep, self) => { // no overlap of the footprint's box with another component, and no camera inside it
    const over = (b) => Math.min(bb.x1, b.x1) - Math.max(bb.x0, b.x0) > EPR && Math.min(bb.z1, b.z1) - Math.max(bb.z0, b.z0) > EPR;
    room.columns.forEach((cl, j) => { const half = columnMaxHalf(cl), [cx, cz] = cl.center; if (over({ x0: cx - half, x1: cx + half, z0: cz - half, z1: cz + half })) fail(`${at}: ${f} meet column object ${fileIndex.columns[j]}`); });
    for (const [list, name] of [[room.railings, 'railings'], [room.ladders, 'ladders'], [room.props, 'props'], [room.spiralStairs, 'spiralStairs']]) list.forEach((o, j) => { if (over(o.bounds)) fail(`${at}: ${f} meet ${name === 'railings' ? 'railing' : name === 'ladders' ? 'ladder' : name === 'props' ? 'prop' : 'spiral stair'} object ${fileIndex[name][j]}`); });
    room.wallPaths.forEach((o, j) => { if (over(o.prep.box)) fail(`${at}: ${f} meet wall path object ${fileIndex.wallPaths[j]}`); });
    room.slabs.forEach((o, j) => { if (over(o.bounds)) fail(`${at}: ${f} meet roundPlatform object ${fileIndex.slabs[j]}`); });
    for (const o of [...room.roundProps, ...room.pipes]) if (o !== self && o.bounds && over(o.bounds)) fail(`${at}: ${f} overlap another roundProp or wallPipe`);
    for (const [name, cam] of Object.entries(room.cameras)) if (cam.pos[1] > self.baseY && cam.pos[1] < self.topY && footprintContains(prep, cam.pos[0], cam.pos[2])) fail(`${at}: camera "${name}" is inside it`);
  };
  const addPrism = (o, prep) => { for (const [cx, cz] of pathCells(prep, room.unit)) { const k = cz * w + cx; (room.wallPathCells.get(k) ?? room.wallPathCells.set(k, []).get(k)).push(o); } };
  const PROP_SEG = 24;
  room.roundProps.forEach((o, i) => {
    const at = `object ${fileIndex.roundProps[i]} (roundProp)`, [cx, cz] = o.center, r = o.radius, kind = o.kind;
    if (!(r >= 0.001)) fail(`${at}: field "radius" must be at least 0.001 m, got ${r}`);
    if (kind !== 'pot' && o.height !== null) fail(`${at}: field "height" is for a pot`);
    if (kind !== 'ring' && o.tube !== null) fail(`${at}: field "tube" is for a ring`);
    if (!(o.lift >= 0)) fail(`${at}: field "lift" must not be negative, got ${o.lift}`);
    const tube = kind === 'ring' ? (o.tube ?? 0.25 * r) : 0, tall = kind === 'ball' ? 2 * r : kind === 'pot' ? (o.height ?? 1.2 * r) : 2 * tube;
    if (kind === 'ring' && !(tube >= 0.001 && tube <= 0.45 * r)) fail(`${at}: field "tube" must be from 0.001 m to 0.45 of the radius (${+(0.45 * r).toFixed(4)} m), got ${tube}`);
    if (!(tall >= 0.001)) fail(`${at}: the prop is under 0.001 m high`);
    const bb = { x0: cx - r, x1: cx + r, z0: cz - r, z1: cz + r };
    const floorY = flatFloorUnder(at, bb.x0, bb.x1, bb.z0, bb.z1, 'fields "center" and "radius"'), y0 = floorY + o.lift, topY = y0 + tall;
    if (!(topY <= room.ceiling - 0.001)) fail(`${at}: the top ${+topY.toFixed(4)} must stay 0.001 m under the ceiling ${room.ceiling}`);
    const pts = []; for (let k = 0; k < PROP_SEG; k++) { const a = (2 * Math.PI * k) / PROP_SEG; pts.push([cx + r * Math.cos(a), cz + r * Math.sin(a)]); }
    const prep = prepareLoops([pts]);
    Object.assign(o, { prep, floorY, baseY: y0, topY, bounds: bb, tube, tall, stepOver: kind === 'ring', walkable: false });
    prismOver(at, 'fields "center" and "radius"', bb, prep, o);
    addPrism(o, prep);
  });
  const DIR = { N: [0, -1], S: [0, 1], W: [-1, 0], E: [1, 0] };
  room.pipes.forEach((o, i) => {
    const at = `object ${fileIndex.pipes[i]} (wallPipe)`, u = room.unit, [cx, cz] = o.cell, r = o.radius, [dx, dz] = DIR[o.side], len = o.length ?? 0.6;
    if (!Number.isSafeInteger(cx) || !Number.isSafeInteger(cz) || cx < 0 || cz < 0 || cx >= w || cz >= room.d) fail(`${at}: field "cell" lies outside the plan`);
    if (!(r >= 0.001)) fail(`${at}: field "radius" must be at least 0.001 m, got ${r}`);
    if (!(len >= 0.01) || len > 2 * u) fail(`${at}: field "length" must be from 0.01 m to two cells (${2 * u} m), got ${len}`);
    const nx = cx + dx, nz = cz + dz;
    if (nx < 0 || nz < 0 || nx >= w || nz >= room.d || room.plan[nz][nx] !== '#') fail(`${at}: the cell on side "${o.side}" of (${cx},${cz}) is not wall`);
    const sr = o.fall ? (o.stream ?? 0.4 * r) : 0;
    if (o.fall && !(sr >= 0.001 && sr <= r)) fail(`${at}: field "stream" must be from 0.001 m to the pipe radius ${r}, got ${sr}`);
    if (o.fall && len < r + sr - 1e-9) fail(`${at}: the stream (radius ${sr}) would reach into the wall: "length" must be at least radius + stream = ${+(r + sr).toFixed(4)} m, got ${len}`);
    // the wall face and the footprint: a rectangle 2r across and `len` out from the face
    const wallX = dx === 1 ? (cx + 1) * u : dx === -1 ? cx * u : (cx + 0.5) * u, wallZ = dz === 1 ? (cz + 1) * u : dz === -1 ? cz * u : (cz + 0.5) * u;
    const ix = -dx, iz = -dz, ax = Math.abs(iz), az = Math.abs(ix); // inward (out of the wall) and across
    const tipX = wallX + ix * len, tipZ = wallZ + iz * len;
    const bb = {};
    bb.x0 = Math.min(wallX, tipX) - ax * r; bb.x1 = Math.max(wallX, tipX) + ax * r; bb.z0 = Math.min(wallZ, tipZ) - az * r; bb.z1 = Math.max(wallZ, tipZ) + az * r;
    const floorY = flatFloorUnder(at, bb.x0, bb.x1, bb.z0, bb.z1, 'the pipe and its fall'), lowY = o.y - r, topY = o.y + r;
    if (!(lowY - floorY >= 0.001) || !(topY <= room.ceiling - 0.001)) fail(`${at}: field "y" ${o.y}: the pipe (radius ${r}) must clear the floor ${+floorY.toFixed(4)} by 0.001 m and stay 0.001 m under the ceiling ${room.ceiling}`);
    const prep = prepareLoops([[[bb.x0, bb.z0], [bb.x1, bb.z0], [bb.x1, bb.z1], [bb.x0, bb.z1]]]);
    Object.assign(o, { prep, floorY, baseY: lowY, topY, bounds: bb, wall: [wallX, wallZ], inward: [ix, iz], length: len, streamR: sr, stepOver: false, walkable: false });
    prismOver(at, 'fields "cell", "side" and "length"', bb, prep, o);
    addPrism(o, prep);
  });
  if (!room.sources.length && !derived.length && room.ceilingOpeningCells.size === 0) fail('no light source (add an object of type "sun" or "opening", or a ceiling surfaceOpening)');
  // every "=" cell must belong to a declared opening object
  room.openings = new Map();
  for (let z = 0; z < room.d; z++) {
    for (let x = 0; x < w; x++) {
      if (room.plan[z][x] !== '=') continue;
      const op = room.sources.find((s) => s.type === 'opening' && wallCoord(s.wall, x, z, w, room.d) !== null &&
        wallCoord(s.wall, x, z, w, room.d) >= s.from && wallCoord(s.wall, x, z, w, room.d) < s.to);
      if (!op) fail(`"=" cell at x=${x} z=${z} has no matching object of type "opening"`);
      room.openings.set(z * w + x, op);
    }
  }
  room.sources.push(...derived); // after the "=" cells are matched, so a derived opening never takes part in that
  if (room.format === 2) waterRules(room, fail);

  // K4: vault ceilings. The cells of each vault take the ceiling of its profile; everything inside must stay under it (checked here, once every other object is known).
  if (room.vaults.length) {
    const u = room.unit, EPV = 1e-9, world = createWorld(room);
    room.vaults.forEach((v, i) => {
      const at = `object ${fileIndex.vaults[i]} (vault)`;
      if (![v.x0, v.x1, v.z0, v.z1].every(Number.isSafeInteger)) fail(`${at}: fields "x" and "z" must be whole cell numbers`);
      if (v.x0 < 1 || v.z0 < 1 || v.x1 > w - 2 || v.z1 > room.d - 2) fail(`${at}: fields "x" and "z" must stay inside the plan, off the outermost cells (x ${v.x0}..${v.x1}, z ${v.z0}..${v.z1}, plan ${w} x ${room.d} cells)`);
      if (v.profile === 'barrel') {
        if (v.side !== null) fail(`${at}: field "side" is for a cove or a slope; a barrel has an "axis"`);
        if (v.axis === null) fail(`${at}: field "axis" is necessary for a barrel`);
      } else {
        if (v.axis !== null) fail(`${at}: field "axis" is for a barrel; a ${v.profile} takes its direction from "side"`);
        if (v.side === null) fail(`${at}: field "side" is necessary for a ${v.profile}`);
      }
      const X0 = v.x0 * u, X1 = (v.x1 + 1) * u, Z0 = v.z0 * u, Z1 = (v.z1 + 1) * u;
      const latAxis = v.profile === 'barrel' ? (v.axis === 'x' ? 'z' : 'x') : (v.side === 'N' || v.side === 'S' ? 'z' : 'x');
      const lo = latAxis === 'x' ? X0 : Z0, hi = latAxis === 'x' ? X1 : Z1, dir = v.profile !== 'barrel' && (v.side === 'S' || v.side === 'E') ? -1 : 1;
      let kind;
      try { kind = makeVaultProfile(v.profile, v.spring, room.ceiling, hi - lo); } catch (e) { fail(`${at}: fields "spring" and "profile": ${e.message}`); }
      Object.assign(v, { latAxis, L0: dir === 1 ? lo : hi, dir, W: hi - lo, X0, X1, Z0, Z1, profile: kind, kindName: v.profile, bounds: { x0: X0, x1: X1, z0: Z0, z1: Z1 } });
      for (let z = v.z0; z <= v.z1; z++) for (let x = v.x0; x <= v.x1; x++) {
        const k = z * w + x, where = `x=${x} z=${z}`;
        if (room.plan[z][x] !== '.') fail(`${at}: fields "x" and "z" cover a cell that is not plain floor (${where}, plan symbol "${room.plan[z][x]}")`);
        if (room.doorHeights.has(k) || room.archCells.has(k)) fail(`${at}: fields "x" and "z" cover a doorway or arch cell (${where})`);
        if (room.ceilingOpeningCells.has(k) || room.ceilingEdgeCells.has(k) || room.floorOpeningCells.has(k)) fail(`${at}: fields "x" and "z" cover a ceiling or floor opening (${where}); a vault has no skylight`);
        if (room.vaultCells.has(k)) fail(`${at}: fields "x" and "z" overlap vault object ${fileIndex.vaults[room.vaults.indexOf(room.vaultCells.get(k))]} (${where})`);
        room.vaultCells.set(k, v);
      }
    });
    // the neighbours of a vault: a vault is a region, anything else must lie under its ceiling
    const lateral = (v, b) => { const a = v.latAxis === 'x' ? [b.x0, b.x1] : [b.z0, b.z1], s = [Math.max(0, v.dir * (a[0] - v.L0)), Math.max(0, v.dir * (a[1] - v.L0))]; return [Math.min(...s), Math.min(v.W, Math.max(...s))]; };
    const under = (at, what, b, topY) => { // b: { x0, x1, z0, z1 } in metres, topY: the highest point
      for (const v of room.vaults) {
        if (!(Math.min(b.x1, v.X1) - Math.max(b.x0, v.X0) > EPV && Math.min(b.z1, v.Z1) - Math.max(b.z0, v.Z0) > EPV)) continue;
        const [s0, s1] = lateral(v, { x0: Math.max(b.x0, v.X0), x1: Math.min(b.x1, v.X1), z0: Math.max(b.z0, v.Z0), z1: Math.min(b.z1, v.Z1) }), low = vaultMinOver(v, s0, s1);
        if (!(topY <= low - 0.001)) fail(`${at}: ${what} reaches ${+topY.toFixed(4)} m, but the vault ceiling over it is ${+low.toFixed(4)} m (vault object ${fileIndex.vaults[room.vaults.indexOf(v)]}); it must stay 0.001 m under it`);
      }
    };
    for (let z = 1; z < room.d - 1; z++) for (let x = 1; x < w - 1; x++) { // floor, platforms, ramps, stairs and water: the highest point of each vault cell
      const v = room.vaultCells.get(z * w + x);
      if (v === undefined) continue;
      let top = -Infinity;
      for (const fx of [0.001, 0.5, 0.999]) for (const fz of [0.001, 0.5, 0.999]) top = Math.max(top, world.groundHeight((x + fx) * u, (z + fz) * u));
      const wl = waterLevelAt(room, (x + 0.5) * u, (z + 0.5) * u);
      if (wl > top) top = wl;
      under(`vault cell (${x},${z})`, wl > -Infinity && wl >= top ? 'the water' : 'the floor', { x0: x * u, x1: (x + 1) * u, z0: z * u, z1: (z + 1) * u }, top);
    }
    room.columns.forEach((c, j) => { for (const [cx, cz] of columnFootprintCells(c, u)) if (room.vaultCells.has(cz * w + cx)) fail(`object ${fileIndex.columns[j]} (column): the column stands in a vault (cell x=${cx} z=${cz})`); });
    for (const [list, store, type] of [[room.railings, 'railings', 'railing'], [room.ladders, 'ladders', 'ladder'], [room.spiralStairs, 'spiralStairs', 'spiralStair'], [room.props, 'props', 'prop'], [room.slabs, 'slabs', 'roundPlatform'], [room.roundProps, 'roundProps', 'roundProp'], [room.pipes, 'pipes', 'wallPipe']]) {
      list.forEach((o, j) => under(`object ${fileIndex[store][j]} (${type})`, 'the object', o.bounds, o.topY ?? o.bounds.y1));
    }
    room.wallPaths.forEach((o, j) => under(`object ${fileIndex.wallPaths[j]} (wallPath)`, 'the wall', o.prep.box, o.topY));
    room.lamps.forEach((l, j) => { const p = l.pos; under(`lamp ${j}`, 'the lamp', { x0: p[0] - 1e-6, x1: p[0] + 1e-6, z0: p[2] - 1e-6, z1: p[2] + 1e-6 }, p[1]); });
    for (const [name, cam] of Object.entries(room.cameras)) under(`camera "${name}"`, 'the camera', { x0: cam.pos[0] - 1e-6, x1: cam.pos[0] + 1e-6, z0: cam.pos[2] - 1e-6, z1: cam.pos[2] + 1e-6 }, cam.pos[1]);
    // openings in the cells around a vault: their tops must not rise above the ceiling where they touch it
    for (const v of room.vaults) {
      for (let z = v.z0 - 1; z <= v.z1 + 1; z++) for (let x = v.x0 - 1; x <= v.x1 + 1; x++) {
        if (x >= v.x0 && x <= v.x1 && z >= v.z0 && z <= v.z1) continue;
        const k = z * w + x, edge = { x0: Math.max(x * u, v.X0), x1: Math.min((x + 1) * u, v.X1), z0: Math.max(z * u, v.Z0), z1: Math.min((z + 1) * u, v.Z1) };
        if (!(edge.x1 - edge.x0 >= -EPV && edge.z1 - edge.z0 >= -EPV) || (edge.x1 - edge.x0 < EPV && edge.z1 - edge.z0 < EPV)) continue; // a corner touch only
        const [s0, s1] = lateral(v, edge), low = vaultMinOver(v, s0, s1), where = `cell x=${x} z=${z} beside vault object ${fileIndex.vaults[room.vaults.indexOf(v)]}`;
        let top = -Infinity, what = '';
        if (room.doorHeights.has(k)) { top = world.cellHeight(x, z, (x + 0.5) * u, (z + 0.5) * u) + room.doorHeights.get(k); what = 'a doorway'; }
        else if (room.openings.has(k)) { top = room.openings.get(k).head; what = 'an opening'; }
        else for (const ap of room.windowCells.get(k) ?? []) if (ap.head > top) { top = ap.head; what = 'a window or niche'; }
        if (top > low + 1e-9) fail(`${what} in ${where} rises to ${+top.toFixed(4)} m, above the vault ceiling ${+low.toFixed(4)} m where it touches it`);
      }
    }
  }
  // what a loader needs to place the room: its outer rectangle (m) and the outer cells that are wall in the file
  const u = room.unit, outer = src.grids.plan;
  room.footprint = { x0: 0, z0: 0, x1: w * u, z1: room.d * u, walls: [] };
  outer.forEach((r, z) => { for (let x = 0; x < w; x++) if (r[x] !== '.' && (x === 0 || z === 0 || x === w - 1 || z === room.d - 1)) room.footprint.walls.push(z * w + x); });
  // port facts. Floor and water level are computed, so they cannot disagree with the grids.
  room.ports = room.ports.map((p) => {
    const alongX = p.wall === 'N' || p.wall === 'S', side = p.wall === 'S' ? room.d * u : p.wall === 'E' ? w * u : 0, mid = (p.from + p.to) / 2 * u;
    const ix = alongX ? p.from : p.wall === 'W' ? 1 : w - 2, iz = alongX ? (p.wall === 'N' ? 1 : room.d - 2) : p.from;
    const floor = floorHeight(room, ix, iz), water = waterLevelAt(room, (ix + 0.5) * u, (iz + 0.5) * u);
    const dir = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] }[p.wall];
    return { ...p, centre: alongX ? [mid, side] : [side, mid], width: (p.to - p.from) * u, dir, floor, water: water === -Infinity ? null : water };
  });
  return room;
}

// the water body of a floor cell, or null. Without grid "water" every floor cell belongs to body "a".
export function waterBodyAtCell(room, cx, cz) {
  if (cellAt(room, cx, cz) !== '.') return null;
  const c = room.waterGrid ? room.waterGrid[cz][cx] : 'a';
  return c === '.' ? null : c;
}

// format 2 only: no cliff of water between two bodies, and the water in window openings below the level (ap.water)
function waterRules(room, fail) {
  const u = room.unit, floor = createWorld(room).cellHeight;
  const wet = (x, z) => { const l = waterLevelAt(room, (x + 0.5) * u, (z + 0.5) * u); return l === -Infinity ? null : { body: waterBodyAtCell(room, x, z), level: l }; };
  for (let z = 0; z < room.d; z++) {
    for (let x = 0; x < room.w; x++) {
      for (const [dx, dz] of [[1, 0], [0, 1]]) {
        const p = wet(x, z), q = x + dx < room.w && z + dz < room.d ? wet(x + dx, z + dz) : null;
        if (!p || !q || p.body === q.body || p.level === q.level) continue;
        const hi = Math.max(p.level, q.level);
        const ends = [0, 1].map((t) => [(x + (dx || t)) * u, (z + (dz || t)) * u]);
        const a = ends.map(([ex, ez]) => floor(x, z, ex, ez)), b = ends.map(([ex, ez]) => floor(x + dx, z + dz, ex, ez));
        const d0 = a[0] - b[0], d1 = a[1] - b[1], tops = [Math.max(a[0], b[0]), Math.max(a[1], b[1])];
        if (d0 * d1 < 0) tops.push(a[0] + (a[1] - a[0]) * d0 / (d0 - d1)); // the two floors cross along the edge
        if (Math.min(...tops) < hi - 1e-9) fail(`water: cells (${x},${z}) and (${x + dx},${z + dz}) hold water of bodies "${p.body}" and "${q.body}" at ${p.level} and ${q.level} with no floor up to ${hi} between them`);
      }
    }
  }
  for (const ap of room.windowApertures) {
    const at = `object ${ap.obj} (windowRow)`;
    const side = (cells) => {
      const bodies = new Set(cells.map(([x, z]) => waterBodyAtCell(room, x, z)));
      if (bodies.size > 1) fail(`${at}: the cells in front of one opening belong to different water bodies`);
      const body = [...bodies][0] ?? null;
      return { body, level: body === null ? -Infinity : room.waterBodies.get(body) };
    };
    const near = side(ap.near);
    let w = near;
    if (ap.far.length) { // through to a floor inside the room: the same rule from either side
      const far = side(ap.far);
      if (Math.max(near.level, far.level) <= ap.sill) continue;
      if (near.body !== far.body) fail(`${at}: the water above the sill would end in a cliff: the two sides of the opening are not one water body`);
    } else if (ap.mode === 'through' && ap.exterior && near.level > ap.sill) fail(`${at}: field "sill": water above the sill of an opening to the outside would end in a cliff (level ${near.level}, sill ${ap.sill})`);
    if (w.level > ap.sill) ap.level = w.level; // the opening is wet up to here, also when fully under water
    if (w.level > ap.sill && w.level < ap.head) ap.water = { body: w.body, level: w.level };
  }
}

// floor height of a flat cell (platforms and stair treads override the floor grid)
export function floorHeight(room, x, z) {
  return room.platformHeights.get(z * room.w + x) ?? (room.floor ? Number(room.floor[z][x]) * room.floorStep : 0);
}

// water level over the point (x, z) in metres, or -Infinity: the cell is not floor, or its lowest floor point is not below the water
export function waterLevelAt(room, x, z) {
  const cx = Math.floor(x / room.unit), cz = Math.floor(z / room.unit);
  const body = waterBodyAtCell(room, cx, cz);
  if (body === null) return -Infinity;
  const level = body === 'a' ? room.waterLevel : room.waterBodies.get(body);
  const ramp = room.ramps.findLast((r) => cx >= r.x0 && cx <= r.x1 && cz >= r.z0 && cz <= r.z1); // the last one wins, as in world.js
  let low = ramp ? 0 : room.floorOpeningCells?.get(cz * room.w + cx)?.bottomY ?? floorHeight(room, cx, cz);
  if (ramp) { // the lower of the two edges of this cell along the slope
    const x = ramp.dir === 'E' || ramp.dir === 'W', n = x ? ramp.x1 - ramp.x0 + 1 : ramp.z1 - ramp.z0 + 1;
    const k = ramp.dir === 'E' ? cx - ramp.x0 : ramp.dir === 'W' ? ramp.x1 - cx : ramp.dir === 'S' ? cz - ramp.z0 : ramp.z1 - cz;
    low = ramp.from + (ramp.to - ramp.from) * (ramp.to > ramp.from ? k : k + 1) / n;
  }
  return level > low ? level : -Infinity;
}

// May two parsed ports be joined? Width, height and floor equal within 1 cm, facing each other, and the same water level (exactly) or none.
export function portsMatch(a, b) {
  const reasons = [], near = (p, q) => Math.abs(p - q) <= 0.01 + 1e-9;
  if (!near(a.width, b.width)) reasons.push(`width ${a.width} and ${b.width}`);
  if (!near(a.height, b.height)) reasons.push(`height ${a.height} and ${b.height}`);
  if (!near(a.floor, b.floor)) reasons.push(`floor ${a.floor} and ${b.floor}`);
  if (a.dir[0] !== -b.dir[0] || a.dir[1] !== -b.dir[1]) reasons.push(`walls ${a.wall} and ${b.wall} do not face each other`);
  if (!(a.water === null && b.water === null) && !(a.water !== null && b.water !== null && a.water === b.water)) reasons.push(`water ${a.water} and ${b.water}`);
  return { ok: reasons.length === 0, reasons };
}

// position along a wall for a cell on that wall, or null if the cell is not on the wall
function wallCoord(wall, x, z, w, d) {
  if (wall === 'W') return x === 0 ? z : null;
  if (wall === 'E') return x === w - 1 ? z : null;
  if (wall === 'N') return z === 0 ? x : null;
  return z === d - 1 ? x : null;
}

export function cellAt(room, x, z) {
  if (x < 0 || z < 0 || x >= room.w || z >= room.d) return 'out';
  return room.plan[z][x];
}
