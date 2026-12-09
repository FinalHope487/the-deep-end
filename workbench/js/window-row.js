// Window rows and niches (components-plan item 9): a cavity cut into a wall that stays `#` in the plan. Pure: no three.js, no DOM.
// The parser (room.js) turns each windowRow object into one aperture per opening:
//   { mode, side, x0, x1, z0, z1, sill, head, inward: [dx, dz], across: [dx, dz], cells: [wall cell indices of the run] }
// The cavity is the box [x0, x1] x [sill, head] x [z0, z1]. The player cannot enter it: the wall cells keep blocking.

export const windowContains = (a, x, y, z) => x > a.x0 && x < a.x1 && y > a.sill && y < a.head && z > a.z0 && z < a.z1;

// Key of a wall face that looks at a floor cell: the wall cell and the direction from that floor cell to the wall cell.
export const mouthKey = (cellIndex, dx, dz) => `${cellIndex}:${dx},${dz}`;
