// Layer 3 (shell): keyboard, mouse and touch become one intent {moveX, moveZ, lookDX, lookDY, run} (run: a Shift key is held).
// moveX +1 = right, moveZ +1 = forward; look in radians (+x = turn right, +y = look down), summed until read.
// Mouse look has two ways: a click without a drag asks for pointer lock (then plain mouse moves look; Esc ends it),
// and a left-button drag looks without the lock. The built-in browser of the Claude app refuses pointer lock,
// so the drag is the way there.
export function createIntent(canvas) {
  const keys = new Set();
  let enabled = false, lookX = 0, lookY = 0;
  let stick = null, look = null, sx = 0, sy = 0, drag = null;
  const STICK = 60; // px of drag for full speed
  const MOUSE = 0.004; // radians per px of mouse drag
  const DRAG_MIN = 4; // px: a press that moves less than this is a click (asks for pointer lock)
  const locked = () => document.pointerLockElement === canvas;
  const kd = (e) => keys.add(e.code), ku = (e) => keys.delete(e.code);
  const blur = () => keys.clear(); // a key let go while the page has no focus sends no keyup here
  // pointer lock: plain mouse moves look while the lock holds
  const mm = (e) => { if (locked()) { lookX += e.movementX * 0.0022; lookY += e.movementY * 0.0022; } };
  // drag: hold the left button on the picture and drag to look (touch has its own handlers below)
  const pDown = (e) => {
    if (e.pointerType === 'touch' || e.button !== 0 || locked()) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0 };
    canvas.setPointerCapture(e.pointerId); // keeps the drag when the cursor leaves the picture
  };
  const pMove = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!(e.buttons & 1)) { drag = null; return; } // the release was missed (e.g. Alt+Tab mid-drag): end the drag
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.moved += Math.abs(dx) + Math.abs(dy);
    lookX += dx * MOUSE; lookY += dy * MOUSE; drag.x = e.clientX; drag.y = e.clientY;
  };
  const pUp = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const click = e.type === 'pointerup' && drag.moved < DRAG_MIN;
    drag = null;
    if (click) { try { canvas.requestPointerLock?.()?.catch?.(() => {}); } catch { /* refused: the drag still works */ } }
  };
  const MOUSE_EV = [['pointerdown', pDown], ['pointermove', pMove], ['pointerup', pUp], ['pointercancel', pUp]];
  // touch: a touch that starts on the left half is a move stick, the right half drags to look
  const tStart = (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (t.clientX < innerWidth / 2) { if (!stick) stick = { id: t.identifier, x: t.clientX, y: t.clientY }; }
      else if (!look) look = { id: t.identifier, x: t.clientX, y: t.clientY };
    }
  };
  const tMove = (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (stick && t.identifier === stick.id) {
        sx = Math.max(-1, Math.min(1, (t.clientX - stick.x) / STICK)); sy = Math.max(-1, Math.min(1, (t.clientY - stick.y) / STICK));
      } else if (look && t.identifier === look.id) {
        lookX += (t.clientX - look.x) * 0.005; lookY += (t.clientY - look.y) * 0.005; look.x = t.clientX; look.y = t.clientY;
      }
    }
  };
  const tEnd = (e) => {
    for (const t of e.changedTouches) {
      if (stick && t.identifier === stick.id) { stick = null; sx = 0; sy = 0; }
      if (look && t.identifier === look.id) look = null;
    }
  };
  const TO = { passive: false };
  const TOUCH = [['touchstart', tStart], ['touchmove', tMove], ['touchend', tEnd], ['touchcancel', tEnd]];
  return {
    enable() {
      enabled = true; addEventListener('keydown', kd); addEventListener('keyup', ku); addEventListener('blur', blur); addEventListener('mousemove', mm);
      for (const [n, f] of MOUSE_EV) canvas.addEventListener(n, f);
      for (const [n, f] of TOUCH) canvas.addEventListener(n, f, TO);
    },
    disable() {
      enabled = false; removeEventListener('keydown', kd); removeEventListener('keyup', ku); removeEventListener('blur', blur); removeEventListener('mousemove', mm);
      for (const [n, f] of MOUSE_EV) canvas.removeEventListener(n, f);
      for (const [n, f] of TOUCH) canvas.removeEventListener(n, f, TO);
      keys.clear(); stick = look = drag = null; sx = sy = 0; lookX = lookY = 0;
    },
    // held movement, plus the look since the last read
    read() {
      const k = (a, b) => (keys.has(a) ? 1 : 0) - (keys.has(b) ? 1 : 0);
      let moveZ = k('KeyW', 'KeyS') + k('ArrowUp', 'ArrowDown') - sy, moveX = k('KeyD', 'KeyA') + k('ArrowRight', 'ArrowLeft') + sx;
      moveZ = Math.max(-1, Math.min(1, moveZ)); moveX = Math.max(-1, Math.min(1, moveX));
      if (Math.abs(moveZ) < 0.15 && Math.abs(moveX) < 0.15) { moveZ = 0; moveX = 0; }
      const out = { moveX, moveZ, lookDX: lookX, lookDY: lookY, run: keys.has('ShiftLeft') || keys.has('ShiftRight') };
      lookX = 0; lookY = 0;
      return out;
    },
    // give back look that the simulation did not use this frame
    unread(rest) { lookX += rest.lookDX; lookY += rest.lookDY; },
    get enabled() { return enabled; },
  };
}
