// 深水區 The Deep End — game loop and flow: title → playing ⇄ paused → ending → ended.
import * as THREE from 'three';
import { hash2 } from './rng.js';
import { World, SPAWN, ZONE_NAMES, ZONE_COLORS, EXIT_COLOR, layoutHash } from './world.js';
import { CHUNK, FLOOR, WALL, SHALLOW, RAMP, DIRS, LEVEL_H } from './tiles.js';
import { makeTileTexture, makeRippleTexture, makeCausticTexture, makeBeamTexture, makeGlowTexture, makeSignAtlas } from './textures.js';
import { ChunkManager } from './chunks.js';
import { Player, RUN_SPEED } from './player.js';
import { Input } from './input.js';
import { ItemSet } from './items.js';
import { Atmosphere, tensionTarget } from './atmosphere.js';
import { Presence } from './presence.js';
import { WetScreen } from './wet.js';
import { AudioSys } from './audio.js';
import { loadGame, saveGame, clearGame, loadSettings, saveSettings } from './save.js';
import { Quality, QUALITY_LEVELS } from './quality.js';
import { PATCH, patchOf } from './levelmap.js';
import { MEGA_FOG } from './mega.js';
import { UI } from './ui.js';
import { buildGuidePath, sampleGuideBeads, GUIDE_MAX_BEADS, GUIDE_REFRESH_SEC } from './path-guide.js';
import { World2, primaryHall } from './gen2.js';
import { CellManager2 } from './cells2.js';
import { S2Planner, s2TileAt, s2TilesNear, s2ReadyDistance } from './gen2-s2-client.js';
import { parseEmbeddedSnapshot, snapshotToWorldOpts, SNAPSHOT_KINDS } from './default-snapshot.js';
import { resolveRegionLook } from './region-looks.js';

const PARAMS = new URLSearchParams(location.search);
const TEST_MODE = PARAMS.has('test');
const GEN = PARAMS.get('gen') === 'v2' ? 2 : 1;
const NS = window.__deependVersion?.ns ?? ''; // save namespace: set only by an archived page, empty on the default game
let s2Busy=GEN===2,s2Pending=null,s2Failure=null,s2Epoch=0,s2LoadStarted=0,s2SpawnPending=false,flowPending=false;
const s2Status=GEN===2?document.createElement('div'):null;
if(s2Status){
  s2Status.id='s2-loading';s2Status.setAttribute('role','status');s2Status.setAttribute('aria-live','polite');
  Object.assign(s2Status.style,{position:'fixed',left:'50%',bottom:'28px',transform:'translateX(-50%)',padding:'12px 20px',borderRadius:'12px',border:'1px solid rgba(190,225,222,.25)',background:'rgba(12,30,35,.88)',color:'#e7f4ef',font:'13px system-ui',zIndex:'10000',textAlign:'center',backdropFilter:'blur(12px)'});
  s2Status.textContent='正在準備探索區域…';document.body.append(s2Status);
}
const s2Planner=GEN===2?new S2Planner(()=>{
  if(s2Busy&&!s2Failure){
    const ready=s2TilesNear(player.x,player.z,1).every(t=>game.world.s2Tiles.has(t));
    s2Status.textContent=`正在準備${ready?'周邊':'探索'}區域… ${Math.floor((performance.now()-s2LoadStarted)/1000)} 秒`;
  }
},seed=>{if(game.world?.seed===seed)activateS2(seed);}):null;
// first guess from the primary pointer; the input actually used decides afterwards (touch laptops, tablets with keyboards)
let touchMode = matchMedia('(pointer: coarse)').matches;
const SAVE_EVERY = 10;
const EXIT_RADIUS = 1.3;
const END_FADE = 2.2;

const canvas = document.getElementById('view');

function bootFail(msg) {
  const b = document.getElementById('btn-start');
  b.textContent = msg;
  b.disabled = true;
}

const EMBEDDED_SNAP = parseEmbeddedSnapshot(window.__DEEPEND_DEFAULT_SNAPSHOT__);
if (EMBEDDED_SNAP.present && !EMBEDDED_SNAP.ok) {
  const snapErr = `預設快照格式錯誤：${EMBEDDED_SNAP.errors.slice(0, 4).join('; ')}`;
  console.error(snapErr);
  bootFail(snapErr);
  throw new Error(snapErr);
}
const ACTIVE_SNAPSHOT = EMBEDDED_SNAP.ok ? EMBEDDED_SNAP.snapshot : null;

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
} catch (e) {
  bootFail('需要支援 WebGL2 的瀏覽器（新版 Chrome、Safari、Edge）');
  throw e;
}
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 60);
camera.rotation.order = 'YXZ';

const tileTex = makeTileTexture();
tileTex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
const rippleTex = makeRippleTexture();
const causticTex = makeCausticTexture();
const glowTex = makeGlowTexture();
// caustics are painted onto submerged surfaces by the static material: the chunk meshes mark every vertex with how
// far it sits under water (`wetDepth`), a scrolling line pattern is added there and fades out with depth
const caustics = { time: { value: 0 }, amount: { value: 1 } };
function withCaustics(mat) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uCaus = { value: causticTex };
    sh.uniforms.uTime = caustics.time;
    sh.uniforms.uAmt = caustics.amount;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute float wetDepth;
varying float vWetD;
varying vec3 vWpos;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vWetD = wetDepth; vWpos = position;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying float vWetD;
varying vec3 vWpos;
uniform sampler2D uCaus;
uniform float uTime;
uniform float uAmt;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      if (vWetD > -0.5) {
        // floors take the pattern from above; walls from the side (no vertical streaks)
        vec3 nrm = normalize(cross(dFdx(vWpos), dFdy(vWpos)));
        vec2 q = (abs(nrm.y) > 0.5 ? vWpos.xz : vec2(vWpos.x + vWpos.z, vWpos.y)) * 0.31;
        float a = texture2D(uCaus, q + vec2(uTime * 0.021, uTime * 0.014)).r;
        float b = texture2D(uCaus, q * 1.43 + vec2(0.5 - uTime * 0.017, uTime * 0.023)).r;
        float c = clamp((a + b) * 0.85, 0.0, 1.0);
        // under water the pattern fades with depth; at the water line it is half strength and dies 0.5 m above it
        float fade = vWetD > 0.0 ? mix(0.5, 1.0, smoothstep(0.0, 0.2, vWetD)) * (1.0 - smoothstep(0.6, 3.2, vWetD))
          : 0.5 * (1.0 - smoothstep(0.0, 0.5, -vWetD));
        diffuseColor.rgb += vec3(0.28, 0.56, 0.62) * c * fade * uAmt;
      }`);
  };
  return mat;
}
const mats = {
  static: withCaustics(new THREE.MeshBasicMaterial({ map: tileTex, vertexColors: true })),
  // ceiling panels, windows and wall signs share the sign atlas (panels sample its white corner)
  lamp: new THREE.MeshBasicMaterial({ map: makeSignAtlas(), vertexColors: true, alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }),
  water: new THREE.MeshBasicMaterial({ map: rippleTex, vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }),   // per-vertex alpha
  sun: new THREE.MeshBasicMaterial({ map: makeBeamTexture(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }),
  prop: new THREE.MeshBasicMaterial({ vertexColors: true }),
  abyss: new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }),   // pit walls fade to real black, the fog colour never touches them
};

const settings = loadSettings();
const game = {
  mode: 'title', world: null, visited: [false, false, false, false], found: new Set(), lastZone: -1,
  elapsed: 0, saveTimer: 0, exitUnlocked: false, endTimer: 0, lastInWater: false, zoneNow: -1,
  runs: 0, redraw: 0, wayKey: '', fogK: 1, megaK: 0,
};
const player = new Player();
if (ACTIVE_SNAPSHOT) player.walkSpeedOverride = ACTIVE_SNAPSHOT.presets.feel.values.walkSpeed;
const atmos = new Atmosphere(scene, mats);
const quality = new Quality(settings.quality, touchMode);
const chunks = GEN === 2 ? new CellManager2(scene, mats) : new ChunkManager(scene, mats, chunkContext);
if (ACTIVE_SNAPSHOT && GEN === 1) chunks.visState = { ...ACTIVE_SNAPSHOT.vis };
const items = new ItemSet(scene, glowTex);
const presence = new Presence(scene);
const wet = new WetScreen();
const audio = new AudioSys();
audio.volume = settings.volume;

// overhead guide beads: a trail of small depth-tested points following walkable paths ahead
// (keeps walls occluding them; replaces the old single distant light orb)
const guideBeads = [];
for (let i = 0; i < GUIDE_MAX_BEADS; i++) {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTex, transparent: true, depthTest: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, opacity: 0,
  }));
  sp.renderOrder = 10;
  scene.add(sp);
  guideBeads.push(sp);
}
const guide = guideBeads[0];
const guideCache = { key: '', px: NaN, pz: NaN, pts: [], nextAt: -Infinity };
const door = new THREE.Group();
{
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 2.4), new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false, side: THREE.DoubleSide }));
  glow.position.y = 1.2;
  const frameMat = new THREE.MeshBasicMaterial({ color: 0x9aa3a8 });
  for (const [w, h, x, y] of [[0.15, 2.6, -0.78, 1.3], [0.15, 2.6, 0.78, 1.3], [1.71, 0.15, 0, 2.55]]) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.2), frameMat);
    b.position.set(x, y, 0);
    door.add(b);
  }
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffffff, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, opacity: 0.8 }));
  halo.scale.set(6, 6, 1);
  halo.position.y = 1.2;
  door.add(glow, halo);
  door.visible = false;
  scene.add(door);
}

const ui = new UI({
  onStart: startNew, onContinue: continueGame, onPause: pause, onResume: resume, onToTitle: toTitle,
  onAgain: startNew, onSettings: changeSettings,
});
ui.setHint(touchMode);
function setTouchMode(on) {
  if (on === touchMode) return;
  touchMode = on;
  ui.setHint(on);
}
addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && (e.movementX || e.movementY)) setTouchMode(false); }, true);
addEventListener('pointerdown', (e) => setTouchMode(e.pointerType === 'touch'), true);
addEventListener('keydown', () => setTouchMode(false), true);
ui.applySettings(settings);

const input = new Input(canvas, {
  onJoy: (j) => ui.setJoy(j),
  onTap: (x, y) => {
    if (game.mode !== 'playing') return;
    const m = items.pick(camera, x, y, player.x, player.z, player.floorH);
    if (m) pickup(m);
  },
  onInteract: () => {
    if (game.mode !== 'playing') return;
    const m = items.nearest(player.x, player.z, player.floorH);
    if (m) pickup(m);
  },
  onPauseKey: () => { if (game.mode === 'playing') pause(); else if (game.mode === 'paused' && ui.menuInGame) resume(); },
  onLockLost: () => { if (game.mode === 'playing') pause(); },
  onClickCanvas: () => { if (game.mode === 'playing' && !touchMode && !TEST_MODE) input.requestLock(); },
});

// ---------- world / targets ----------

// ?seed=N fixes the first world only; "再玩一次" always rolls a new one
function randomSeed(fromUrl = true) {
  if (fromUrl && PARAMS.has('seed')) return Number(PARAMS.get('seed')) >>> 0;
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0];
}

function setWorld(seed) {
  if (game.world && game.world.seed === seed >>> 0) return;
  const worldOpts = ACTIVE_SNAPSHOT ? snapshotToWorldOpts(ACTIVE_SNAPSHOT.gen) : undefined;
  game.world = GEN === 2 ? new World2(seed) : new World(seed, worldOpts);
  if(GEN===2){
    s2Epoch++;s2Failure=null;s2Busy=true;s2SpawnPending=true;
    game.world.s2Tiles=new Set();game.world.cellReady=()=>false;
  }
  chunks.setWorld(game.world);
  const ex = game.world.exit;
  if (!ex) return;   // the v2 prototype has no landmarks or exit yet
  door.position.set(ex.x, game.world.hAt(Math.floor(ex.x), Math.floor(ex.z)), ex.z);
  door.rotation.y = ex.yaw;
}

function activateS2(seed){
  const options=s2Planner.worldOptions(seed),world=new World2(seed,options);
  world.s2Tiles=options.tiles;
  world.cellReady=(i,j)=>options.tiles.has(s2TileAt((i+.5)*64,(j+.5)*64));
  game.world=world;chunks.setWorld(world,true);
  if(s2SpawnPending){const sp=spawnOf();player.reset(sp.x,sp.z,sp.yaw,sp.h);s2SpawnPending=false;}
  player.settle(world,0);
}

async function prepareS2At(x,z,requiredOnly=false){
  if(!s2Planner)return true;
  if(s2Failure)return false;
  const seed=game.world.seed,epoch=s2Epoch,tiles=s2TilesNear(x,z,quality.cfg.radius*CHUNK+14);
  s2Planner.pin(seed,[...new Set([...tiles,...s2TilesNear(player.x,player.z,quality.cfg.radius*CHUNK+14)])]);
  const owner=s2TileAt(x,z);tiles.sort((a,b)=>(b===owner)-(a===owner)||a.localeCompare(b));
  if(requiredOnly){
    const required=s2TilesNear(x,z,1),release=s2Planner.hold(seed,required);
    const ready=Promise.all(required.map(tile=>s2Planner.request(seed,tile,true)));
    void prepareS2At(x,z);
    try{
      await ready;
      if(epoch!==s2Epoch||s2Failure)return false;
      if(required.some(t=>!game.world.s2Tiles.has(t)))activateS2(seed);
      if(required.some(t=>!game.world.s2Tiles.has(t)))throw new Error('S2 required region was not activated');
      return true;
    }
    catch(error){console.error('S2 required region failed',error);return false;}
    finally{release();}
  }
  if(tiles.every(t=>game.world.s2Tiles.has(t)))return true;
  if(s2Pending){await s2Pending;return epoch===s2Epoch?prepareS2At(x,z):false;}
  s2Busy=true;s2LoadStarted=performance.now();s2Status.hidden=false;s2Status.textContent='正在準備探索區域…';
  const pending=s2Planner.prepare(seed,tiles).then(()=>{
    if(epoch!==s2Epoch)return false;
    if(tiles.some(t=>!game.world.s2Tiles.has(t)))activateS2(seed);
    s2Busy=false;s2Status.hidden=true;return true;
  }).catch(error=>{
    if(epoch!==s2Epoch)return false;
    console.error('S2 preparation failed',error);s2Failure=error;s2Busy=true;
    s2Status.textContent='探索區域準備失敗，請重新整理重試。';input.setEnabled(false);return false;
  }).finally(()=>{if(s2Pending===pending)s2Pending=null;});
  s2Pending=pending;return pending;
}

const visitedCount = () => game.visited.filter(Boolean).length;
const explorePct = () => visitedCount() * 15 + game.found.size * (40 / 12);

// the middle chunks of a patch's four sides: where its stairs are
const stairSpots = (pi, pj) => [[-1, 1], [3, 1], [1, -1], [1, 3]].map(([a, b]) => ({ x: (pi * PATCH + a) * CHUNK + 8, z: (pj * PATCH + b) * CHUNK + 8 }));
const nearestSpot = (spots) => spots.reduce((a, b) => (Math.hypot(b.x - player.x, b.z - player.z) < Math.hypot(a.x - player.x, a.z - player.z) ? b : a));

// what the glow, the sound and the door signs lead to: the next zone (or the exit), or, when it is on another floor,
// the stairs that get there (and the stairs back down when the player is on the wrong floor)
function currentTarget() {
  const w = game.world;
  if (!w || !w.zones.length) return null;
  const k = game.visited.indexOf(false);
  const g = k >= 0 ? { ...w.zones[k], zone: k, color: ZONE_COLORS[k] } : { ...w.exit, zone: -1, color: EXIT_COLOR };
  const pi = patchOf(Math.floor(player.x / CHUNK)), pj = patchOf(Math.floor(player.z / CHUNK));
  const plv = w.lm.patchLevel(pi, pj);
  let way = null;
  if (plv !== 0 && !(pi === g.pi && pj === g.pj)) way = nearestSpot(stairSpots(pi, pj));
  else if (g.level !== 0 && plv === 0) way = nearestSpot(stairSpots(g.pi, g.pj));
  if (way) return { x: way.x, z: way.z, y: 0, zone: g.zone, color: g.color };
  return { x: g.x, z: g.z, y: g.level * LEVEL_H, zone: g.zone, color: g.color };
}

const guideColor = new THREE.Color();
const WHITE = new THREE.Color(1, 1, 1);
function chunkContext(cx, cz, L) {
  const ceil = L.ceilFixed || Math.max(3.5, L.minCeil, atmos.ceiling() + L.ceilVar * (1 - atmos.T));
  let guide = null;
  const tgt = currentTarget();
  if (tgt && L.kind !== 'zone' && L.kind !== 'mega') {
    const dx = tgt.x - (cx * CHUNK + 8), dz = tgt.z - (cz * CHUNK + 8), d = Math.hypot(dx, dz);
    const density = Math.min(0.8, Math.max(0.12, 1 - d / 220));
    if (d > 12 && hash2(game.world.seed, cx, cz, 4242) / 4294967296 < density) {
      // a sign by the door that leads on, and a lamp just inside it faintly in the target's colour
      guideColor.setHex(tgt.color).lerp(WHITE, 0.35);
      guide = { x: tgt.x, z: tgt.z, zone: tgt.zone, color: [guideColor.r, guideColor.g, guideColor.b] };
    }
  }
  return { ceil, T: atmos.T, guide };
}

function stats() {
  return {
    explore: explorePct(), distance: player.distance, elapsed: game.elapsed, found: game.found.size,
    zones: game.visited.map((v, i) => (v ? ZONE_NAMES[i] : null)).filter(Boolean),
  };
}

function persist() {
  game.saveTimer = 0;
  if ((game.mode !== 'playing' && game.mode !== 'paused') || !game.world || player.riding) return;
  saveGame({
    seed: game.world.seed, x: player.x, z: player.z, h: player.floorH, yaw: player.yaw, visited: game.visited,
    found: [...game.found], elapsed: game.elapsed, distance: player.distance, last: game.lastZone, gen: GEN,
  }, NS);
}

// ---------- flow ----------

function beginPlaying() {
  game.mode = 'playing';
  ui.showPlaying();
  input.setEnabled(true);
  audio.unlock();
  audio.resume();
  if (!touchMode && !TEST_MODE) input.requestLock();
  if (touchMode && !TEST_MODE) { try { document.documentElement.requestFullscreen?.().catch(() => {}); } catch { /* unsupported */ } }
}

const spawnOf = () => game.world.spawn || { x: SPAWN.x, z: SPAWN.z, yaw: 0, h: 0 };

function resetProgress() {
  game.visited = [false, false, false, false];
  game.found = new Set();
  game.lastZone = -1;
  game.elapsed = 0;
  game.exitUnlocked = false;
  game.zoneNow = -1;
  game.lastInWater = false;
  door.visible = false;
  presence.reset();
  atmos.T = 0;
  wet.wet = 0;
  const sp = spawnOf();
  player.reset(sp.x, sp.z, sp.yaw, sp.h);
  player.settle(game.world, 0);
  items.setItems(game.world.items, game.found);
}

// the first run uses the world already behind the title; every later "開始" / "再玩一次" rolls a new one
async function startNew() {
  if(flowPending)return;
  flowPending=true;
  const previousGame={...game},previousWorld=game.world,previousPlayer={...player};
  const releasePrevious=GEN===2?s2Planner.hold(previousWorld.seed,[...(previousWorld.s2Tiles??[])]):()=>{};
  const rollback=()=>{
    s2Epoch++;s2Failure=null;s2Busy=false;s2SpawnPending=false;
    s2Planner?.fail(new Error('New-game preparation aborted'));
    s2Planner?.pin(previousWorld.seed,s2TilesNear(previousPlayer.x,previousPlayer.z,quality.cfg.radius*CHUNK+14));
    Object.assign(game,previousGame);Object.assign(player,previousPlayer);chunks.setWorld(previousWorld);
    items.setItems(previousWorld.items,game.found);
    chunks.flush(player.x,player.z,quality.cfg.radius);
    game.mode='title';input.setEnabled(false);ui.showTitle(!!loadGame(GEN, NS));game.redraw=2;
    if(s2Status){s2Status.hidden=false;s2Status.textContent='新區域準備失敗，原存檔已保留。請重試或繼續。';}
  };
  try{
    const fresh = game.runs > 0;
    if (fresh) setWorld(randomSeed(false));
    const sp=spawnOf();
    if(GEN===2&&!await prepareS2At(sp.x,sp.z,true)){rollback();return;}
    resetProgress();
    if(fresh)chunks.flush(player.x,player.z,quality.cfg.radius);
    beginPlaying();game.runs++;clearGame(NS);persist();
  }catch(error){console.error('New-game activation failed',error);rollback();}
  finally{releasePrevious();flowPending=false;}
}

async function continueGame() {
  if(flowPending)return;
  flowPending=true;
  try{
  const s = loadGame(GEN, NS);
  if (!s) { ui.showTitle(false); return; }
  setWorld(s.seed);
  if(GEN===2&&!await prepareS2At(s.pos?.x??game.world.spawn.x,s.pos?.z??game.world.spawn.z,true))return;
  resetProgress();   // stands the player at the start: where a save with no usable position and no last landmark goes back to
  game.visited = s.visited;
  game.found = new Set(s.found);
  game.lastZone = s.last;
  game.elapsed = s.elapsed;
  items.setItems(game.world.items, game.found);
  const standing = () => player.canStand(game.world, player.x, player.z, player.floorH);
  const p = s.pos;
  if (p) {
    player.teleport(game.world, p.x, p.z, p.yaw, p.h);
    if (!standing() && GEN === 1) {   // saved inside a wall: nearest floor
      const t = game.world.findTile(FLOOR, p.x, p.z, 40);
      if (t) player.teleport(game.world, t.x, t.z, p.yaw, game.world.hAt(Math.floor(t.x), Math.floor(t.z)));
    }
  }
  if (!p || !standing()) {   // the position is lost: back to the landmark visited last, else the start
    const safe = s.last >= 0 ? game.world.safePoint(s.last) : null;
    if (safe) player.teleport(game.world, safe.x, safe.z, safe.yaw, safe.h);
    if (!safe || !standing()) { const sp = spawnOf(); player.teleport(game.world, sp.x, sp.z, sp.yaw, sp.h); }
  }
  player.distance = s.distance;
  game.runs++;
  game.exitUnlocked = !!game.world.exit && visitedCount() === 4;   // a v1 run carried into v2 has no exit to open yet
  door.visible = game.exitUnlocked;
  atmos.T = tensionTarget(visitedCount(), game.elapsed);
  chunks.setWorld(game.world);
  chunks.flush(player.x, player.z, quality.cfg.radius);
  beginPlaying();
  }finally{flowPending=false;}
}

function pause() {
  if (game.mode !== 'playing') return;
  game.mode = 'paused';
  input.setEnabled(false);
  input.exitLock();
  audio.suspend();
  persist();
  ui.showMenu(true, stats());
  game.redraw = 2;
}

function resume() {
  if (game.mode === 'title') { ui.hideMenu(); return; }   // settings opened from the title
  if (game.mode !== 'paused') return;
  ui.hideMenu();
  beginPlaying();
}

function toTitle() {
  persist();
  game.mode = 'title';
  input.setEnabled(false);
  presence.reset();
  audio.suspend();
  ui.showTitle(!!loadGame(GEN, NS));
}

function changeSettings(patch) {
  Object.assign(settings, patch);
  saveSettings(settings);
  if ('volume' in patch) audio.setVolume(settings.volume);
  if ('quality' in patch) { quality.set(settings.quality); applyQuality(); }
  ui.applySettings(settings);
  game.redraw = 2;
}

function pickup(mesh) {
  const it = mesh.userData.item;
  if (game.found.has(it.id) || game.mode !== 'playing') return;
  game.found.add(it.id);
  mesh.visible = false;
  ui.toast('item', it.name);
  audio.pickup();
  persist();
}

function startEnding() {
  game.mode = 'ending';
  game.endTimer = 0;
  input.setEnabled(false);
  input.exitLock();
  clearGame(NS);
  presence.reset();
  ui.startEnding();
}

// ---------- per frame ----------

const proj = new THREE.Vector3();

function updatePlaying(dt) {
  const w = game.world;
  const [lx, ly] = input.consumeLook();
  player.look(lx, ly);
  const move=input.move();
  if(GEN===2){
    const n=Math.max(1,Math.hypot(move.x,move.z)),s=Math.sin(player.yaw),c=Math.cos(player.yaw);
    const x=player.x+(-s*move.z+c*move.x)*RUN_SPEED*dt/n,z=player.z+(-c*move.z-s*move.x)*RUN_SPEED*dt/n;
    if(!s2TilesNear(x,z,1).every(t=>w.s2Tiles.has(t))){move.x=0;move.z=0;}
  }
  player.update(w, dt, move);
  if (player.inWater && !game.lastInWater) audio.splash();   // the lens only gets wet in water 0.9 m deep and more (WetTrigger)
  game.lastInWater = player.inWater;
  game.elapsed += dt;

  // zones: show big title ONLY on first entry when player floor matches zone level; queue exit-unlock notice after 4th zone title
  const z = w.zoneAtChunk(Math.floor(player.x / CHUNK), Math.floor(player.z / CHUNK));
  const zi = z ? z.index : -1;
  const pLv = Math.round(player.floorH / LEVEL_H);
  const zKey = z && pLv === z.level ? zi : -1;
  if (zKey !== game.zoneNow) {
    game.zoneNow = zKey;
    if (zKey >= 0) {
      const was = game.lastZone;
      game.lastZone = zKey;   // every visit, not just the first: a broken save goes back to the landmark seen most recently
      if (!game.visited[zKey]) {
        game.visited[zKey] = true;
        const unlocked = visitedCount() === 4;
        if (unlocked) { game.exitUnlocked = true; door.visible = true; }
        ui.toast('zone', ZONE_NAMES[zKey], unlocked ? '出口已解鎖' : null);
        chunks.refreshGuides();   // door signs and lamps now point at the next target
        persist();
      } else if (was !== zKey) persist();
    }
  }

  if (game.exitUnlocked && Math.hypot(player.x - w.exit.x, player.z - w.exit.z) < EXIT_RADIUS) { startEnding(); return; }

  if (GEN === 1) presence.update(dt, w, player, atmos.T >= 0.5, visitedCount() >= 3 ? 2 : 1, hFovHalf());
  const tgt = currentTarget();
  const wayKey = tgt ? tgt.x + ',' + tgt.z : '';
  if (wayKey !== game.wayKey) { game.wayKey = wayKey; chunks.refreshGuides(); }   // the way on changed (floor or patch)
  if (!settings.bgm || !tgt) audio.setGuide('', 1);
  else if (tgt.zone < 0) audio.setGuide('music', 0.75);
  else if (tgt.zone < 2) audio.setGuide('music', 1);
  else audio.setGuide('sad', 0.85);
  audio.update(dt, player, atmos.T, tgt);
  game.saveTimer += dt;
  if (game.saveTimer >= SAVE_EVERY) persist();
}

function hFovHalf() {
  return Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect);
}

function updateGuide() {
  const tgt = currentTarget();
  if (!tgt || GEN === 2 || !game.world || game.mode === 'title' || (game.exitUnlocked && Math.hypot(player.x - game.world.exit.x, player.z - game.world.exit.z) < EXIT_RADIUS * 2)) {
    for (const sp of guideBeads) sp.material.opacity = 0;
    return;
  }
  const key = `${tgt.x.toFixed(1)},${tgt.z.toFixed(1)},${tgt.zone},${Math.round(player.floorH / LEVEL_H)}`;
  if (guideCache.key !== key || simTime >= guideCache.nextAt) {
    // Refresh the trail at most once every GUIDE_REFRESH_SEC (3 s), or immediately on target/floor change.
    guideCache.key = key;
    guideCache.nextAt = simTime + GUIDE_REFRESH_SEC;
    guideCache.px = player.x;
    guideCache.pz = player.z;
    guideCache.pts = buildGuidePath(game.world, player.x, player.z, tgt);
    const beads = sampleGuideBeads(game.world, guideCache.pts, player.x, player.z, player.y, tgt, GUIDE_MAX_BEADS);
    for (let i = 0; i < guideBeads.length; i++) {
      const sp = guideBeads[i];
      const b = beads[i];
      if (!b) { sp.material.opacity = 0; sp.userData.baseOpacity = 0; continue; }
      sp.position.set(b.x, b.y, b.z);
      sp.scale.set(b.scale, b.scale, 1);
      sp.material.color.setHex(tgt.color);
      sp.userData.baseOpacity = b.opacity;
      sp.material.opacity = b.opacity;
    }
  }
  for (const sp of guideBeads) {
    if (!sp.userData.baseOpacity) continue;
    const d = Math.hypot(sp.position.x - player.x, sp.position.z - player.z);
    sp.material.opacity = d < 1.2 ? 0 : sp.userData.baseOpacity;
  }
}

// film grain: a fixed noise tile, high quality only (a full-screen blend layer costs fill rate)
const grainEl = document.getElementById('grain');
{
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d'), im = x.createImageData(128, 128);
  for (let i = 0; i < im.data.length; i += 4) { const v = 90 + Math.random() * 165; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; }
  x.putImageData(im, 0, 0);
  grainEl.style.backgroundImage = `url(${c.toDataURL()})`;
}

function applyQuality() {
  grainEl.hidden = !quality.cfg.grain;
  renderer.setPixelRatio(quality.pixelRatio);
  renderer.setSize(innerWidth, innerHeight, false);
  ui.setQualityLabel(`${QUALITY_LEVELS[quality.level].name}・解析度 ×${quality.pixelRatio.toFixed(1)}`);
  game.redraw = 2;
}

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.fov = camera.aspect < 1 ? 80 : 70;
  camera.updateProjectionMatrix();
  game.redraw = 2;
}
addEventListener('resize', resize);
// mobile browsers can suspend audio behind our back (calls, other apps): any touch or key wakes it
const wakeAudio = () => { if (game.mode === 'playing') audio.resume(); };
addEventListener('pointerdown', wakeAudio, true);
addEventListener('keydown', wakeAudio, true);
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (game.mode === 'playing') pause(); else persist(); } });

const frameStats = { frames: 0, sum: 0, max: 0, work: 0, slow: 0 };
let last = performance.now(), simTime = 0, fpsTimer = 0, fpsFrames = 0, started = false;

function frame(now) {
  requestAnimationFrame(frame);
  const raw = (now - last) / 1000;
  last = now;
  const dt = Math.min(Math.max(raw, 0), 0.1);
  // the pause menu and the white end screen show a still image: stop drawing (battery, heat)
  if ((game.mode === 'paused' || game.mode === 'ended') && game.redraw <= 0) return;
  if (game.redraw > 0) game.redraw--;
  const t0 = performance.now();
  if (game.mode === 'playing' && quality.sample(raw)) applyQuality();
  const cfg = quality.cfg;
  if(GEN===2)renderer.domElement.setAttribute('aria-busy',String(!s2TilesNear(player.x,player.z,1).every(t=>game.world.s2Tiles.has(t))));
  if(GEN===2&&!s2Failure&&!s2Pending)void prepareS2At(player.x,player.z);

  if (game.mode !== 'paused') simTime += dt;
  if (game.mode === 'playing'&&(GEN!==2||game.world.s2Tiles.has(s2TileAt(player.x,player.z)))) updatePlaying(dt);
  else if (game.mode === 'title') player.yaw += dt * 0.04;
  else if (game.mode === 'ending') {
    game.endTimer += dt;
    if (game.endTimer >= END_FADE) { game.mode = 'ended'; audio.suspend(); ui.showEnd(stats()); game.redraw = 1; }
  }
  if (game.mode !== 'playing' && game.mode !== 'paused') wet.update(dt, 0, false, false);
  else if (game.mode === 'playing') wet.update(dt, player.waterDepth, player.moving, player.running);

  const here = GEN === 2 ? { lv: game.world.levelAt(player.floorH), kind: '' } : game.world.layout(Math.floor(player.x / CHUNK), Math.floor(player.z / CHUNK));
  const playerLv = here.lv;
  chunks.setLevel(playerLv);
  chunks.update(player.x, player.z, cfg.radius);
  const target = game.mode === 'title' ? 0 : tensionTarget(visitedCount(), game.elapsed);
  // the view shortens smoothly down in B1 (the fog colour itself never changes)
  game.fogK += ((playerLv < 0 ? 0.6 : 1) - game.fogK) * Math.min(1, dt * 1.5);
  // inside a mega room the fog closes in to 40 m, and eases back out of it
  game.megaK += ((here.kind === 'mega' ? 1 : 0) - game.megaK) * Math.min(1, dt * 1.5);
  const fogCap = GEN===2?Math.max(1,Math.min(cfg.radius*CHUNK-6,s2ReadyDistance(player.x,player.z,game.world.s2Tiles,cfg.radius*CHUNK)-2)):cfg.radius*CHUNK-6;
  game.world.tension = atmos.T;
  atmos.update(game.mode === 'paused' ? 0 : dt, target, fogCap + (Math.min(fogCap, MEGA_FOG) - fogCap) * game.megaK, cfg.fogMul * game.fogK);
  // the far plane follows the fog but never cuts off the presence (it ignores fog and stands up to 34 m away)
  const far = Math.max(atmos.fogFar + 4, 40);
  if (Math.abs(camera.far - far) > 0.5) { camera.far = far; camera.updateProjectionMatrix(); }
  rippleTex.offset.set(simTime * 0.02, simTime * 0.013);
  caustics.time.value = simTime;
  caustics.amount.value = 1 - 0.7 * atmos.T;
  camera.position.set(player.x, player.y, player.z);
  camera.rotation.set(player.pitch, player.yaw, 0);
  items.update(simTime, player.x, player.z, player.floorH);
  chunks.animate(simTime);
  updateGuide();
  wet.render(renderer, scene, camera, ACTIVE_SNAPSHOT ? (ACTIVE_SNAPSHOT.wet.distort && cfg.distort) : cfg.distort);

  if (raw > 0 && raw <= 0.25) {
    frameStats.frames++; frameStats.sum += raw; frameStats.max = Math.max(frameStats.max, raw);
    if (raw > 0.04) frameStats.slow++;   // a slow frame missed two vsyncs (acceptance: ≥ 50 fps, ≤ 2% slow; batch 6)
    frameStats.work += performance.now() - t0;
  }
  fpsTimer += raw; fpsFrames++;
  if (fpsTimer >= 0.5) { if (settings.showFps) ui.setFps(`${Math.round(fpsFrames / fpsTimer)} fps · ${QUALITY_LEVELS[quality.level].name}`); fpsTimer = 0; fpsFrames = 0; }
  if (!started && chunks.pending() === 0&&!s2Failure&&(GEN!==2||s2TilesNear(player.x,player.z,1).every(t=>game.world.s2Tiles.has(t)))) {
    started = true;
    warmUp();
    ui.enableStart();
    window.__deepEndBooted = true;
    if (TEST_MODE) window.__deepend.ready = true;
  }
}

// compile every shader variant while the title covers the canvas, instead of stalling the first time
// the player wades in (render-target variants), sees an item, the door or the presence
function warmUp() {
  const hidden = [door, presence.mesh, ...items.meshes].filter((o) => !o.visible);
  for (const o of hidden) o.visible = true;
  // sunbeams and floating toys may not be on screen yet: stand-ins so their shaders compile now too
  const probe = new THREE.BufferGeometry();
  probe.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0], 3));
  probe.setAttribute('color', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0], 3));
  const stand = [new THREE.Mesh(probe, mats.sun), new THREE.Mesh(probe, mats.prop)];
  for (const m of stand) scene.add(m);
  renderer.compile(scene, camera);
  renderer.compile(wet.scene, wet.cam);
  for (const m of stand) scene.remove(m);
  probe.dispose();
  for (const o of hidden) o.visible = false;
}

// ---------- boot ----------

setWorld(randomSeed());
resetProgress();
resize();
applyQuality();
ui.showTitle(!!loadGame(1, NS));
if (ACTIVE_SNAPSHOT) {
  const snapIds = {}, snapLook = {};
  for (const k of SNAPSHOT_KINDS) { snapIds[k] = ACTIVE_SNAPSHOT.presets[k].id; snapLook[k] = ACTIVE_SNAPSHOT.presets[k].values; }
  window.__deependDefaults = {
    fromSnapshot: true,
    ids: snapIds,
    look: snapLook,
    regionOverrides: ACTIVE_SNAPSHOT.regionOverrides,
    genState: ACTIVE_SNAPSHOT.gen,
    visState: ACTIVE_SNAPSHOT.vis,
    wetState: { distort: ACTIVE_SNAPSHOT.wet.distort },
    resolvedGlobal: resolveRegionLook(ACTIVE_SNAPSHOT.regionOverrides, 'global', snapLook),
    resolvedB1: resolveRegionLook(ACTIVE_SNAPSHOT.regionOverrides, 'b1', snapLook),
  };
} else {
  window.__deependDefaults = { fromSnapshot: false };
}
requestAnimationFrame(frame);

if (TEST_MODE) {
  window.__deepend = {
    ready: false,
    scene,
    state: () => ({
      gen: GEN, mode: game.mode, runs: game.runs, x: player.x, z: player.z, y: player.y, yaw: player.yaw, inWater: player.inWater, wet: wet.wet,
      tension: atmos.T, fogFar: scene.fog.far, explore: explorePct(), visited: [...game.visited], found: [...game.found],
      elapsed: game.elapsed, distance: player.distance, exitUnlocked: game.exitUnlocked, doorVisible: door.visible,
      loadedChunks: chunks.count, pendingChunks: chunks.pending(), seed: game.world.seed, floorH: player.floorH, riding: player.riding, climbing: player.climbing,
      guideOpacity: guide.material.opacity, guideDepthTest: guide.material.depthTest,
      quality: { level: quality.level, scale: quality.pixelRatio, setting: quality.setting },
      audio: { ready: audio.ready, sounds: Object.keys(audio.buf).length, state: audio.ctx ? audio.ctx.state : 'none', failed: audio.failed },
      presence: { count: presence.appearances, active: presence.active, visible: presence.mesh.visible,
        dist: Math.hypot(presence.mesh.position.x - player.x, presence.mesh.position.z - player.z) },
      cameraFar: camera.far, renders: renderer.info.render.frame, programs: renderer.info.programs.length,
      lamp: mats.lamp.color.getHexString(), lampNominal: atmos.lampNominal(new THREE.Color()).getHexString(),
      tile: mats.static.color.getHexString(), tileNominal: atmos.staticNominal(new THREE.Color()).getHexString(),
      presenceCooldown: presence.cooldown, maxChunkBuildsPerFrame: chunks.maxPerFrame,
      draw: { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles },
      buildMs: { avg: chunks.buildMs.reduce((a, b) => a + b, 0) / Math.max(1, chunks.buildMs.length), max: Math.max(0, ...chunks.buildMs), n: chunks.buildMs.length,
        geo: chunks.geoMs.reduce((a, b) => a + b, 0) / Math.max(1, chunks.geoMs.length) },
    }),
    megas: (patches = 10) => game.world.megasNear(player.x, player.z, patches).map((m) => ({ ...m, ports: game.world.lm.megaPorts(m) })),
    // the middle of the nearest ordinary chunk on a floor (-1: B1), outside the zones
    findLevelChunk(level, x = player.x, z = player.z) {
      const pcx = Math.floor(x / CHUNK), pcz = Math.floor(z / CHUNK), w = game.world;
      for (let r = 0; r <= 40; r++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const cx = pcx + dx, cz = pcz + dz;
        if (w.lm.levelOf(cx, cz) === level && !w.lm.stairOf(cx, cz) && !w.zoneAtChunk(cx, cz) && !w.lm.megaChunk(cx, cz)) return { x: cx * CHUNK + 8.5, z: cz * CHUNK + 8.5 };
      }
      return null;
    },
    // draw cost of the scene as it stands: calls, triangles, visible transparent meshes
    drawInfo() {
      let transparent = 0, meshes = 0;
      scene.traverseVisible((o) => { if (o.isMesh) { meshes++; if (o.material.transparent) transparent++; } });
      return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, meshes, transparent, programs: renderer.info.programs.length };
    },
    guideTargets: () => [...chunks.loaded.values()].map((c) => c.guideZone).filter((z) => z !== null && z !== undefined),
    // the nearest rideable slide: where to stand and which way to push
    findSlide(x = player.x, z = player.z) {
      let best = null, bd = Infinity;
      const pcx = Math.floor(x / CHUNK), pcz = Math.floor(z / CHUNK);
      for (let dz = -6; dz <= 6; dz++) for (let dx = -6; dx <= 6; dx++) {
        for (const s of game.world.layout(pcx + dx, pcz + dz).slides) {
          if (!s.entry) continue;
          const d = Math.hypot(s.entry.x - x, s.entry.z - z);
          if (d < bd) { bd = d; best = s; }
        }
      }
      if (!best) return null;
      const e = best.entry;
      return { x: e.x - e.nx * 0.45, z: e.z - e.nz * 0.45, h: e.h, yaw: Math.atan2(-e.nx, -e.nz), land: best.land };
    },
    // a stair room near (x, z) of the given variant
    stairRoom(variant, x = player.x, z = player.z) {
      const pcx = Math.floor(x / CHUNK), pcz = Math.floor(z / CHUNK);
      for (let r = 0; r <= 12; r++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const L = game.world.layout(pcx + dx, pcz + dz);
        if (L.kind === 'stairs' && (!variant || L.variant === variant)) return L;
      }
      return null;
    },
    // one tile before the foot of a straight flight, facing up it
    findFlight(x, z) {
      const L = this.stairRoom('straight', x, z);
      if (!L) return null;
      let foot = -1;
      for (let i = 0; i < 256; i++) if (L.tiles[i] === RAMP && (foot < 0 || L.h[i] < L.h[foot])) foot = i;
      const [dx, dz] = DIRS[L.rdir[foot]];
      const fx = L.ox + (foot % 16) + 0.5 - dx, fz = L.oz + (foot >> 4) + 0.5 - dz;
      return { x: fx, z: fz, yaw: Math.atan2(-dx, -dz), h: game.world.floorAt(fx, fz) };
    },
    // the middle of an open stretch of upper floor in a stair room
    findUpper(x, z) {
      const L = this.stairRoom(null, x, z);
      if (!L) return null;
      for (let i = 0; i < 256; i++) {
        const tx = i % 16, tz = i >> 4;
        if (tx < 2 || tz < 2 || tx > 13 || tz > 13) continue;
        const ok = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].every(([a, b2]) => L.up.tiles[(tz + b2) * 16 + tx + a] === FLOOR);
        if (ok) return { x: L.ox + tx + 0.5, z: L.oz + tz + 0.5, h: L.up.h[i], ground: game.world.floorAt(L.ox + tx + 0.5, L.oz + tz + 0.5) };
      }
      return null;
    },
    // an item's screen position (for tapping it)
    itemScreen(id) {
      const m = items.meshes.find((mm) => mm.userData.item.id === id);
      if (!m) return null;
      proj.copy(m.position).project(camera);
      return { x: (proj.x * 0.5 + 0.5) * innerWidth, y: (-proj.y * 0.5 + 0.5) * innerHeight, onScreen: proj.z < 1 && Math.abs(proj.x) < 1 && Math.abs(proj.y) < 1 };
    },
    itemGlint(id) { const m = items.meshes.find((mm) => mm.userData.item.id === id); return m ? m.userData.glint.material.opacity : -1; },
    forcePresence() { presence.cooldown = 0; },
    // how wide the silhouette's edge is: the share of the texture width over which the figure's left edge goes from 10% to 90% opaque
    presenceEdge() {
      const img = presence.mesh.material.map.image, g = img.getContext('2d'), w = img.width, row = Math.floor(img.height * 0.5);
      const a = g.getImageData(0, row, w, 1).data;
      let lo = -1, hi = -1;
      for (let x = 0; x < w; x++) { const al = a[x * 4 + 3] / 255; if (lo < 0 && al >= 0.1) lo = x; if (hi < 0 && al >= 0.9) { hi = x; break; } }
      return (hi - lo) / w;
    },
    forceFlicker() { atmos.flicker = 5; },
    audioSuspend() { audio.ctx?.suspend(); },
    async teleport(x, z, yaw, flush = true, h) {
      if(GEN===2&&!s2TilesNear(x,z,1).every(t=>game.world.s2Tiles.has(t))&&!await prepareS2At(x,z,true))throw new Error('S2 destination is unavailable');
      player.teleport(game.world, x, z, yaw ?? player.yaw, h ?? (GEN === 2 ? 0 : game.world.hAt(Math.floor(x), Math.floor(z))));
      if (flush) chunks.flush(player.x, player.z, quality.cfg.radius);
    },
    setElapsed(s) { game.elapsed = s; },
    setPitch(p) { player.pitch = p; },
    lookAt(x,z) { player.look(player.yaw-Math.atan2(player.x-x,player.z-z),0); },
    findTile(kind, x = player.x, z = player.z, r = 40) { return game.world.findTile({ shallow: SHALLOW, wall: WALL }[kind] ?? FLOOR, x, z, r); },
    // a tile of `kind` with `len` more tiles of the same kind straight ahead; returns position + yaw
    findRun(kind, len, x = player.x, z = player.z, r = 40) {
      // 'deep': shallow-pool tiles with 0.9 m of water and more over them (the lens gets wet there)
      const type = kind === 'shallow' || kind === 'deep' ? SHALLOW : FLOOR, w = game.world;
      const deepOk = (ax, az) => kind !== 'deep' || w.waterAt(ax, az) - w.hAt(ax, az) >= 0.9;
      const dirs = [[0, -1, 0], [1, 0, -Math.PI / 2], [0, 1, Math.PI], [-1, 0, Math.PI / 2]];
      for (let rr = 0; rr <= r; rr++) for (let dz = -rr; dz <= rr; dz++) for (let dx = -rr; dx <= rr; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== rr) continue;
        const tx = Math.floor(x) + dx, tz = Math.floor(z) + dz;
        for (const [ux, uz, yaw] of dirs) {
          let ok = true;
          for (let i = 0; i <= len && ok; i++) {
            for (const s of [-1, 0, 1]) {   // keep a 3-tile-wide lane
              const ax = tx + ux * i + (uz ? s : 0), az = tz + uz * i + (ux ? s : 0);
              if (w.typeAt(ax, az) !== type || Math.abs(w.hAt(ax, az) - w.hAt(tx, tz)) > 0.01 || !deepOk(ax, az)) ok = false;
            }
          }
          if (ok) return { x: tx + 0.5, z: tz + 0.5, yaw };
        }
      }
      return null;
    },
    layoutAt: (cx, cz) => game.world.layout(cx, cz),
    safePoint: (k) => game.world.safePoint(k),
    // v2: a dry spot in cell (i, j)'s hall
    gen2Rest: (i, j) => game.world.restPoint(i, j),
    gen2S2: () => ({busy:GEN===2&&!s2TilesNear(player.x,player.z,1).every(t=>game.world.s2Tiles.has(t)),prefetching:s2Busy,error:s2Failure?.message??null,active:[...(game.world.s2Tiles??[])],tiles:s2Planner?.results(game.world.seed)??[]}),
    async gen2Prepare(x,z){return await prepareS2At(x,z);},
    async gen2Bridge(tile='zt:1,-1'){
      if(GEN!==2)return null;
      await s2Planner.prepare(game.world.seed,[tile]);
      if(!game.world.s2Tiles.has(tile))activateS2(game.world.seed);
      return s2Planner.results(game.world.seed).find(r=>r.tile===tile)?.snapshot??null;
    },
    // v2: one metre before the hall end of the nearest flight to floor lv, facing in; how long to walk to its far room
    gen2Flight(lv) {
      const w = game.world, ci = Math.floor(player.x / 64), cj = Math.floor(player.z / 64);
      for (let r = 0; r <= 6; r++) for (let j = cj - r; j <= cj + r; j++) for (let i = ci - r; i <= ci + r; i++) {
        if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r) continue;
        const f = w.plan(i, j).flights.find((ff) => !ff.turn && (lv > 0 ? ff.hi === lv : ff.lo === lv));
        if (!f) continue;
        const e = f.hallEntry, x = (e.x0 + e.x1) / 2, z = (e.z0 + e.z1) / 2;
        const dx = Math.sign((f.x0 + f.x1) / 2 - x) * (f.axis === 'x'), dz = Math.sign((f.z0 + f.z1) / 2 - z) * (f.axis === 'z');
        const len = f.axis === 'x' ? f.x1 - f.x0 : f.z1 - f.z0;
        return { x, z, yaw: Math.atan2(-dx, -dz), y: w.Y[lv], ms: Math.round(((len + 2.5) / 3.3) * 1000) };
      }
      return null;
    },
    // v2: the nearest switchback to floor lv, walked with forward / sideways / backward keys only (the body keeps facing along the legs):
    // where to stand (the hall floor in front of leg A), the yaw, how long each stretch takes, and the far floor
    gen2Switch(lv) {
      const w = game.world, ci = Math.floor(player.x / 64), cj = Math.floor(player.z / 64);
      for (let r = 0; r <= 8; r++) for (let j = cj - r; j <= cj + r; j++) for (let i = ci - r; i <= ci + r; i++) {
        if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r) continue;
        const f = w.plan(i, j).flights.find((ff) => ff.turn && (lv > 0 ? ff.hi === lv : ff.lo === lv));
        if (!f) continue;
        const ax = f.axis === 'x', a0 = ax ? f.x0 : f.z0, a1 = ax ? f.x1 : f.z1, c0 = ax ? f.z0 : f.x0, at = (d) => (f.dir > 0 ? a0 + d : a1 - d), cA = c0 + 1.75;
        const xz = (a, c) => (ax ? [a, c] : [c, a]), [x, z] = xz(at(-1), cA), ms = (m) => Math.round((m / 3.3) * 1400);
        return { x, z, yaw: Math.atan2(ax ? -f.dir : 0, ax ? 0 : -f.dir), half: (f.yF - f.yE) / 2, farY: w.Y[lv], crossAxis: ax ? 'z' : 'x', crossDir: 1,
          fwdMs: ms(f.Lg + 2), crossMs: ms(3.5), backMs: ms(f.Lg + 2.5) };
      }
      return null;
    },
    // v2: the nearest giant hall and a dry straight lane along it, from its west end across the cell edge to its east end:
    // where to stand, which way to face, how long to walk, and the cell edge's x
    gen2Giant() {
      const w = game.world, ci = Math.floor(player.x / 64), cj = Math.floor(player.z / 64);
      for (let r = 0; r <= 8; r++) for (let j = cj - r; j <= cj + r; j++) for (let i = ci - r; i <= ci + r; i++) {
        if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r || !w.plan(i, j).mega?.west) continue;
        const ha = primaryHall(w.plan(i, j)), hb = primaryHall(w.plan(i + 1, j)), x0 = ha.x0 + 1.25, x1 = hb.x1 - 1.25;
        for (let z = ha.z0 + 1.25; z <= ha.z1 - 1.25; z += 0.5) {
          let ok = true;
          for (let x = x0; x <= x1 && ok; x += 0.5) ok = !w.blockedAt(x - 0.4, z - 0.4, 0) && !w.blockedAt(x + 0.4, z + 0.4, 0) && w.surfaceAt(x, z, 0)?.h === 0;
          if (ok) return { x: x0, z, yaw: -Math.PI / 2, seam: ha.x1, end: x1, i, j, ms: Math.round(((x1 - x0 + 1) / 3.3) * 1000) };
        }
      }
      return null;
    },
    // v2: the nearest connector room and a dry straight lane through it on the corridors' middle line, from just inside hall A
    // down its corridor, across the room and the cell edge, up the other corridor to 2 m inside hall B: where to stand, which
    // way to face (towards +axis), how long to walk, the two hall walls and the room's middle (to load both cells from)
    gen2Connector() {
      const w = game.world, ci = Math.floor(player.x / 64), cj = Math.floor(player.z / 64);
      const dry = (x, z) => !w.blockedAt(x - 0.4, z - 0.4, 0) && !w.blockedAt(x + 0.4, z + 0.4, 0) && w.surfaceAt(x, z, 0)?.h === 0;
      for (let r = 0; r <= 6; r++) for (let j = cj - r; j <= cj + r; j++) for (let i = ci - r; i <= ci + r; i++) {
        if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r) continue;
        for (const axis of ['x', 'z']) {
          const c = w.connectionOf(i, j, axis);
          if (c.mode !== 'connector-room') continue;
          const X = axis === 'x', [A, B] = c.parts, hA = primaryHall(w.plan(A.i, A.j)), hB = primaryHall(w.plan(B.i, B.j));
          const mid = (X ? A.z0 + A.z1 : A.x0 + A.x1) / 2, a0 = (X ? hA.x1 : hA.z1) - 1.25, a1 = (X ? hB.x0 : hB.z0) + 2, at = (a) => (X ? [a, mid] : [mid, a]);
          let ok = true;
          for (let a = a0; a <= a1 && ok; a += 0.5) ok = dry(...at(a));
          if (!ok) continue;
          const [x, z] = at(a0), [rx, rz] = at((X ? A.x1 : A.z1));
          return { x, z, yaw: X ? -Math.PI / 2 : Math.PI, axis, hallA: X ? hA.x1 : hA.z1, hallB: X ? hB.x0 : hB.z0, roomX: rx, roomZ: rz,
            ms: Math.round(((a1 - a0) / 3.3) * 1000), cells: [{ i: A.i, j: A.j }, { i: B.i, j: B.j }], spaceId: c.connectorSpaceId };
        }
      }
      return null;
    },
    // v2: the nearest L hall and a dry way through it: from the far end of arm A straight to a turn in the corner part (crossing
    // seam A), then straight along arm B to its far end (crossing seam B). Where to stand, the two headings, the turn and the
    // walking times, the seams, and the three cells. The way in is an ordinary corridor (no route, no connector room, 2.5 m or
    // wider: the narrower ones leave no lane to walk three abreast); throws when 8 districts out hold none
    gen2L() {
      const w = game.world, ci = Math.floor(player.x / 128), cj = Math.floor(player.z / 128);
      const dry = (x, z) => !w.blockedAt(x - 0.4, z - 0.4, 0) && !w.blockedAt(x + 0.4, z + 0.4, 0) && w.surfaceAt(x, z, 0)?.h === 0;
      const lane = (x0, z0, x1, z1) => { const n = Math.round(Math.hypot(x1 - x0, z1 - z0) / 0.5); for (let k = 0; k <= n; k++) if (!dry(x0 + ((x1 - x0) * k) / n, z0 + ((z1 - z0) * k) / n)) return false; return true; };
      // offset and turning corridors and the narrow ones leave few straight lanes into an arm: look up to 8 districts out
      for (let r = 0; r <= 8; r++) for (let b = cj - r; b <= cj + r; b++) for (let a = ci - r; a <= ci + r; a++) {
        if (Math.max(Math.abs(a - ci), Math.abs(b - cj)) !== r) continue;
        const sp = w.lOf(a, b);
        if (!sp) continue;
        const [C, A, B] = sp.parts, X = (2 * a + 1) * 64, Z = (2 * b + 1) * 64, dx = A.x0 >= X ? 1 : -1, dz = B.z0 >= Z ? 1 : -1;
        // start outside the hall: in the ordinary corridor through the district's edge beyond the far end of arm A
        const edge = X + dx * 64, xs = edge - dx * 0.75, ze = dz > 0 ? B.z1 - 1.25 : B.z0 + 1.25;
        const link = w.connectionOf(dx > 0 ? A.i : A.i - 1, A.j, 'x');
        if (link.mode !== 'corridor' || link.route || link.corridor.w < 2.5) continue;
        const cor = w.plan(A.i, A.j).rooms.find((o) => o.kind === 'corridor' && o.lv === 0 && !o.diagId && !o.routeId && (dx > 0 ? o.x1 === edge : o.x0 === edge) && o.z1 - o.z0 === link.corridor.w);
        if (!cor) continue;
        for (let z = Math.max(A.z0, cor.z0) + 1.25; z <= Math.min(A.z1, cor.z1) - 1.25; z += 0.5) for (let xt = B.x0 + 2.75; xt <= B.x1 - 2.75; xt += 0.5) {
          // the turn may land up to 0.5 m off, and the walk back along x may drift a few cm: every way from there must be dry too
          if (![-0.5, 0, 0.5].every((o) => lane(xs, z + o, xt, z + o)) || ![-0.5, 0, 0.5].every((o) => lane(xt + o, z, xt + o, ze))) continue;
          const ms = (m) => Math.round((m / 3.3) * 1000);
          return { x: xs, z, yawA: Math.atan2(dx, 0), yawB: Math.atan2(0, -dz), turnX: xt, endZ: ze, seamX: X, seamZ: Z, hallX: dx > 0 ? A.x1 : A.x0, dx, dz,
            msA: ms(Math.abs(xs - xt)), msB: ms(Math.abs(ze - z)), cells: sp.cells, spaceId: sp.spaceId, corridorW: link.corridor.w, routed: !!link.route };
        }
      }
      throw new Error('gen2L: no non-route corridor with width >= 2.5 m in 8 district rings');
    },
    // v2: is the cell (i, j) built and in the scene
    gen2Loaded: (i, j) => chunks.loaded.has(i + ',' + j),
    // v2: a wading spot (water up to 1.25 m) in the nearest 1F pool: where to stand and the floor height there
    gen2Wade() {
      const w = game.world, ci = Math.floor(player.x / 64), cj = Math.floor(player.z / 64);
      for (let r = 0; r <= 6; r++) for (let j = cj - r; j <= cj + r; j++) for (let i = ci - r; i <= ci + r; i++) {
        for (const p of w.plan(i, j).pools) {
          if (p.lv !== 0) continue;
          const s = p.shape;
          for (const t of [-0.6, 0.6, 0]) {
            const x = p.axis === 'x' ? s.cx + t * s.hw : s.cx, z = p.axis === 'z' ? s.cz + t * s.hd : s.cz;
            const f = w.surfaceNear(x, z, -0.4);
            if (f && f.wl === f.wl && f.h < 0 && f.h > -1.3 && w.surfaceAt(x, z, f.h)) return { x, z, h: f.h };
          }
        }
      }
      return null;
    },
    // mean brightness (0-255) of this frame drawn with a dry lens and with a lens just wet enough to go through the drops
    // pass (almost no drop shows): the two must match
    zones: () => game.world.zones.map((z) => ({ index: z.index, x: z.x, z: z.z, level: z.level, name: ZONE_NAMES[z.index] })),
    // the 1F plaza of the stair on a zone's west side (it leads straight into the zone), facing the flight
    stairInto(i) {
      const z = game.world.zones[i], cx = z.cx0 - 1, cz = z.cz0 + 1;
      return { x: cx * CHUNK + 4.5, z: cz * CHUNK + 8.5, yaw: -Math.PI / 2, h: 0, stair: game.world.lm.stairOf(cx, cz) };
    },
    items: () => game.world.items.map((i) => ({ id: i.id, zone: i.zone, name: i.name, x: i.x, z: i.z, h: i.h, up: i.up })),
    exit: () => ({ x: game.world.exit.x, z: game.world.exit.z }),
    layoutHash: (cx, cz, seed) => layoutHash(new World(seed ?? game.world.seed).layout(cx, cz)),
    resetFrameStats() { Object.assign(frameStats, { frames: 0, sum: 0, max: 0, work: 0, slow: 0 }); },
    frameStats: () => ({
      frames: frameStats.frames, avgMs: (frameStats.sum / Math.max(1, frameStats.frames)) * 1000,
      maxMs: frameStats.max * 1000, workMs: frameStats.work / Math.max(1, frameStats.frames),
      slowPct: (frameStats.slow / Math.max(1, frameStats.frames)) * 100,
    }),
  };
}
