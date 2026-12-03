// EMBER CIRCUIT — main.js
// One job: run the game. State machine (title -> countdown -> racing ->
// finished), the frame loop, the camera, particles, lap timing, the
// ?shot= stills for screenshots and the ?selftest=1 headless checks.
import { CONFIG } from './config.js';
import { TRACK_LENGTH, startPose, alongDelta, pointAtAlong, angleAtAlong, nearestOnTrack } from './track.js';
import { keys, bindInput } from './input.js';
import { unlockAudio, beepCountdown, beepCheckpoint, jingleFinish, updateEngine, startMusic } from './audio.js';
import { makeCar, placeOnGrid, stepCar, aiInput, rankCars, mulberry32 } from './cars.js';
import { drawWorld, drawMinimap, updateHUD, fmtTime } from './render.js';

const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
const SELFTEST = params.get('selftest') === '1';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const mini = document.getElementById('minimap');
const mctx = mini.getContext('2d');
const els = {
  lap: document.getElementById('hud-lap'),
  speed: document.getElementById('hud-speed'),
  speedUnit: document.getElementById('hud-speed-unit'),
  pos: document.getElementById('hud-pos'),
  time: document.getElementById('hud-time'),
  best: document.getElementById('hud-best'),
  boost: document.getElementById('hud-boost-fill'),
  boostWrap: document.getElementById('hud-boost'),
  msg: document.getElementById('hud-msg'),
  wrong: document.getElementById('hud-wrong'),
  drift: document.getElementById('hud-drift'),
  title: document.getElementById('title'),
  finish: document.getElementById('finish'),
  finishBody: document.getElementById('finish-body'),
  count: document.getElementById('countdown'),
  selftest: document.getElementById('selftest'),
  hudTop: document.getElementById('hud-top'),
  pad: document.getElementById('pad'),
  minimap: document.getElementById('minimap'),
};

// Countdown as a pure function of elapsed ms: 3, 2, 1, then GO.
export function countdownPhase(elapsedMs) {
  const step = CONFIG.countdown.stepMs;
  if (elapsedMs < step) return { label: '3', done: false };
  if (elapsedMs < step * 2) return { label: '2', done: false };
  if (elapsedMs < step * 3) return { label: '1', done: false };
  return { label: 'GO!', done: true };
}

const rng = mulberry32(SHOT ? 1337 : (Date.now() % 2147483647));
const player = makeCar(CONFIG.player, 0, true, rng);
const rivals = CONFIG.rivals.map((def, i) => makeCar(def, i + 1, false, rng));
const cars = [player, ...rivals];
const gridOrder = [player, rivals[0], rivals[1], rivals[2], rivals[3]];
gridOrder.forEach((c, i) => placeOnGrid(c, i, startPose(i)));

const world = {
  cam: { x: 1300, y: 900, zoom: CONFIG.camera.zoomTitle },
  cars, player,
  smoke: [], sparks: [], skid: [],
  time: 0,
};

let state = 'title';
let raceTime = 0;
let lapStartTime = 0;
let countdownStart = 0;
let lastBeep = '';
let wrongWayTime = 0;
let frozen = false;
let finishShown = false;

function resetRace() {
  gridOrder.forEach((c, i) => placeOnGrid(c, i, startPose(i)));
  world.cam.zoomLock = null;
  world.cam.lock = null;
  world.smoke.length = 0;
  world.sparks.length = 0;
  world.skid.length = 0;
  raceTime = 0;
  lapStartTime = 0;
  wrongWayTime = 0;
  finishShown = false;
  els.finish.style.display = 'none';
}

function startCountdown() {
  resetRace();
  state = 'countdown';
  countdownStart = performance.now();
  lastBeep = '';
  els.title.style.display = 'none';
  els.count.textContent = '';
  els.count.style.display = 'block';
  unlockAudio();
  startMusic();
}

function finishRace() {
  state = 'finished';
  const order = rankCars(cars);
  const pos = order.indexOf(player) + 1;
  const rows = order.map((c, i) => {
    const t = c.finished ? fmtTime(c.finishTime) : `LAP ${Math.min(c.lap, CONFIG.lapsToWin)}`;
    return `<div class="frow${c.isPlayer ? ' me' : ''}"><span>${i + 1}. ${c.isPlayer ? 'YOU ★' : c.name}</span><span>${t}</span></div>`;
  }).join('');
  els.finishBody.innerHTML =
    `<div class="fpos">P${pos} / 5</div>` +
    `<div class="fstats">TOTAL ${fmtTime(raceTime)} &nbsp;·&nbsp; BEST LAP ${fmtTime(player.bestLap)}</div>` +
    rows +
    `<div class="fagain">按 Enter 再跑一圈 · Press Enter to race again</div>`;
  els.finish.style.display = 'flex';
  els.count.style.display = 'none';
  jingleFinish();
  finishShown = true;
}

function spawnDriftSmoke(car) {
  const back = -20;
  const bx = car.x + Math.cos(car.angle) * back;
  const by = car.y + Math.sin(car.angle) * back;
  for (const side of [-1, 1]) {
    const px = Math.cos(car.angle + Math.PI / 2) * side * 10;
    const py = Math.sin(car.angle + Math.PI / 2) * side * 10;
    world.smoke.push({ x: bx + px, y: by + py, r: 9 + Math.random() * 8, life: 1 });
  }
  // Skid streak at the rear wheels.
  const rx = car.x + Math.cos(car.angle) * -14;
  const ry = car.y + Math.sin(car.angle) * -14;
  world.skid.push({
    x1: rx, y1: ry,
    x2: rx - car.vx * 0.03, y2: ry - car.vy * 0.03,
    life: 1,
  });
  if (world.skid.length > 220) world.skid.splice(0, world.skid.length - 220);
}

function step(dt) {
  world.time += dt;
  if (state === 'countdown') {
    const el = performance.now() - countdownStart;
    const ph = countdownPhase(el);
    if (ph.label !== lastBeep) {
      lastBeep = ph.label;
      els.count.textContent = ph.label;
      beepCountdown(ph.done);
    }
    if (ph.done) {
      state = 'racing';
      els.count.style.display = 'none';
      lapStartTime = 0;
      raceTime = 0;
    }
    return;
  }
  if (state !== 'racing') return;

  raceTime += dt;
  const prevLap = player.lap;
  stepCar(player, keys, dt);
  for (const r of rivals) {
    if (!r.finished) stepCar(r, aiInput(r, dt, world.time), dt);
  }
  // Lap timing + checkpoint beep.
  if (player.lap !== prevLap && player.lap <= CONFIG.lapsToWin + 1) {
    const lapTime = raceTime - lapStartTime;
    lapStartTime = raceTime;
    if (prevLap >= 1 && lapTime > 5) {
      player.lastLapTime = lapTime;
      if (!player.bestLap || lapTime < player.bestLap) player.bestLap = lapTime;
      beepCheckpoint();
    }
  }
  // Finish: player crosses after lap 3.
  if (!player.finished && player.lap > CONFIG.lapsToWin) {
    player.finished = true;
    player.finishTime = raceTime;
  }
  for (const r of rivals) {
    if (!r.finished && r.lap > CONFIG.lapsToWin) {
      r.finished = true;
      r.finishTime = raceTime + (Math.random() * 4 - 2);
    }
  }
  // Wrong way: player progress shrinking for a while.
  const d = alongDelta(player.along, player.prevAlong ?? player.along);
  player.prevAlong = player.along;
  if (d < -2) wrongWayTime += dt;
  else wrongWayTime = Math.max(0, wrongWayTime - dt * 2);
  // Particles.
  for (const c of cars) {
    if (c.drifting) spawnDriftSmoke(c);
    if (c.scrape) {
      world.sparks.push({ x: c.x + (Math.random() - 0.5) * 30, y: c.y + (Math.random() - 0.5) * 30, life: 1 });
    }
  }
  for (const arr of [world.smoke, world.sparks, world.skid]) {
    for (let i = arr.length - 1; i >= 0; i--) {
      arr[i].life -= dt * (arr === world.skid ? 0.25 : 1.4);
      if (arr[i].life <= 0) arr.splice(i, 1);
    }
  }
  if (player.finished && !finishShown) finishRace();
}

function updateCamera(dt) {
  const target = world.cam.lock ?? (state === 'title'
    ? { x: 1300, y: 900, zoom: CONFIG.camera.zoomTitle }
    : { x: player.x, y: player.y, zoom: world.cam.zoomLock ?? CONFIG.camera.zoomRace });
  const k = 1 - Math.exp(-CONFIG.camera.lerp * dt);
  world.cam.x += (target.x - world.cam.x) * k;
  world.cam.y += (target.y - world.cam.y) * k;
  world.cam.zoom += (target.zoom - world.cam.zoom) * k;
}

function renderHUD() {
  const order = rankCars(cars);
  const pos = order.indexOf(player) + 1;
  const speedKmh = Math.abs(player.speed) * 0.32;
  const wrongWay = wrongWayTime > 0.6;
  updateHUD(els, {
    lap: player.lap,
    speedKmh,
    pos,
    time: raceTime,
    bestLap: player.bestLap,
    boost: player.driftCharge,
    boosting: player.boostTime > 0,
    drifting: player.drifting,
    wrongWay,
    msg: state === 'title' ? '' : state === 'countdown' ? '' : '',
  });
}

// HUD chrome (top bar, boost meter, pedals, minimap) belongs to the race
// itself: hide it on the title screen and behind the results card.
let chromeShown = null;
function updateChrome() {
  const show = state === 'countdown' || state === 'racing';
  if (show === chromeShown) return;
  chromeShown = show;
  const disp = show ? '' : 'none';
  els.hudTop.style.display = disp;
  els.boostWrap.style.display = disp;
  els.pad.style.display = disp;
  els.minimap.style.display = disp;
  els.drift.style.display = disp;
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(1 / 30, Math.max(0.0001, (now - last) / 1000));
  last = now;
  if (!frozen) step(dt);
  updateChrome();
  updateCamera(dt);
  drawWorld(ctx, world);
  drawMinimap(mctx, cars, player);
  renderHUD();
  updateEngine(Math.min(1, Math.abs(player.speed) / 640), keys.up ? 1 : 0, player.drifting, state === 'racing');
  requestAnimationFrame(frame);
}

// ---- Screenshot stills: deterministic setups, frozen after placement ----
function applyShot(name) {
  els.title.style.display = 'none';
  if (name === 'title') {
    state = 'title';
    world.cam.x = 1300; world.cam.y = 900; world.cam.zoom = CONFIG.camera.zoomTitle;
    els.title.style.display = 'flex';
    frozen = true;
    return;
  }
  if (name === 'race') {
    state = 'racing';
    raceTime = 84.32;
    lapStartTime = 43.1;
    player.bestLap = 41.2;
    const spots = [
      { along: TRACK_LENGTH * 0.385, speed: 480 },
      { along: TRACK_LENGTH * 0.412, speed: 505 },
      { along: TRACK_LENGTH * 0.368, speed: 462 },
      { along: TRACK_LENGTH * 0.397, speed: 471 },
      { along: TRACK_LENGTH * 0.352, speed: 455 },
    ];
    cars.forEach((c, i) => {
      const s = spots[i];
      const p = pointAtAlong(s.along);
      const a = angleAtAlong(s.along);
      c.x = p[0]; c.y = p[1]; c.angle = a;
      c.vx = Math.cos(a) * s.speed; c.vy = Math.sin(a) * s.speed;
      c.speed = s.speed;
      c.lap = 2; c.along = s.along; c.progress = TRACK_LENGTH + s.along;
      const near = nearestOnTrack(c.x, c.y, 0);
      c.trackIndex = near.index;
    });
    // Player mid-drift through the S-bend: smoke on screen.
    player.drifting = true;
    player.driftCharge = 0.72;
    for (let i = 0; i < 6; i++) spawnDriftSmoke(player);
    player.drifting = false;
    frozen = true;
    return;
  }
  if (name === 'drift') {
    state = 'racing';
    raceTime = 61.05;
    lapStartTime = 20.4;
    player.bestLap = 40.8;
    // Hairpin apex: along at the tight left bend (samples ~520).
    const apex = TRACK_LENGTH * 0.795;
    const spots = [
      { along: apex, speed: 430 },
      { along: apex + 260, speed: 445 },
      { along: apex - 190, speed: 410 },
      { along: apex + 520, speed: 452 },
      { along: apex - 430, speed: 398 },
    ];
    cars.forEach((c, i) => {
      const s = spots[i];
      const p = pointAtAlong(s.along);
      const a = angleAtAlong(s.along);
      c.x = p[0]; c.y = p[1]; c.angle = a + (i === 0 ? 0.35 : 0);
      c.vx = Math.cos(a) * s.speed; c.vy = Math.sin(a) * s.speed;
      c.speed = s.speed;
      c.lap = 2; c.along = s.along; c.progress = TRACK_LENGTH + s.along;
      const near = nearestOnTrack(c.x, c.y, 0);
      c.trackIndex = near.index;
    });
    player.drifting = true;
    player.driftCharge = 0.86;
    for (let i = 0; i < 10; i++) spawnDriftSmoke(player);
    frozen = true;
    return;
  }
  if (name === 'finish') {
    state = 'finished';
    raceTime = 167.31;
    player.bestLap = 52.4;
    player.lap = 4;
    player.finished = true;
    player.finishTime = 167.31;
    rivals[0].finished = true; rivals[0].finishTime = 165.9; rivals[0].lap = 4;
    rivals[1].finished = true; rivals[1].finishTime = 169.4; rivals[1].lap = 4;
    rivals[2].lap = 3; rivals[2].along = TRACK_LENGTH * 0.9;
    rivals[3].lap = 3; rivals[3].along = TRACK_LENGTH * 0.82;
    const p = pointAtAlong(TRACK_LENGTH * 0.02);
    const a = angleAtAlong(TRACK_LENGTH * 0.02);
    player.x = p[0]; player.y = p[1]; player.angle = a;
    player.vx = Math.cos(a) * 120; player.vy = Math.sin(a) * 120; player.speed = 120;
    // Frame the car + chequered line right of the results card.
    world.cam.lock = { x: p[0] - 683, y: p[1], zoom: 0.6 };
    world.cam.x = p[0] - 683; world.cam.y = p[1]; world.cam.zoom = 0.6; world.cam.zoomLock = 0.6;
    finishRace();
    frozen = true;
    return;
  }
}

// ---- Headless self-test: 8 checks on the real modules ----
function runSelfTest() {
  const out = [];
  const t = (name, ok) => out.push(`${ok ? 'PASS' : 'FAIL'} ${name}`);
  const rngT = mulberry32(99);
  // 1. Acceleration raises speed.
  {
    const c = makeCar(CONFIG.player, 0, true, rngT);
    placeOnGrid(c, 0, startPose(0));
    for (let i = 0; i < 30; i++) stepCar(c, { up: true, down: false, left: false, right: false }, 1 / 60);
    t('accelerate raises speed', c.speed > 100);
  }
  // 2. Steering changes heading.
  {
    const c = makeCar(CONFIG.player, 0, true, rngT);
    placeOnGrid(c, 0, startPose(0));
    const a0 = c.angle;
    for (let i = 0; i < 40; i++) stepCar(c, { up: true, down: false, left: true, right: false }, 1 / 60);
    t('steering changes heading', Math.abs(c.angle - a0) > 0.2);
  }
  // 3. Hard steering at speed triggers drift and charges boost.
  {
    const c = makeCar(CONFIG.player, 0, true, rngT);
    placeOnGrid(c, 0, startPose(0));
    c.vx = Math.cos(c.angle) * 500; c.vy = Math.sin(c.angle) * 500;
    let drifted = false;
    for (let i = 0; i < 20; i++) {
      stepCar(c, { up: true, down: false, left: false, right: true }, 1 / 60);
      if (c.drifting) drifted = true;
    }
    t('drift triggers at speed + hard steer', drifted && (c.driftCharge > 0.15 || c.boostTime > 0));
  }
  // 4. Crossing the line advances the lap.
  {
    const c = makeCar(CONFIG.player, 0, true, rngT);
    const p = pointAtAlong(TRACK_LENGTH - 40);
    const a = angleAtAlong(TRACK_LENGTH - 40);
    c.x = p[0]; c.y = p[1]; c.angle = a;
    c.vx = Math.cos(a) * 500; c.vy = Math.sin(a) * 500;
    const near = nearestOnTrack(c.x, c.y, 0);
    c.trackIndex = near.index; c.along = near.along; c.lap = 1;
    for (let i = 0; i < 40 && c.lap === 1; i++) {
      stepCar(c, { up: true, down: false, left: false, right: false }, 1 / 60);
    }
    t('crossing the line advances lap', c.lap === 2);
  }
  // 5. Lap 3 crossing finishes the race.
  {
    const c = makeCar(CONFIG.player, 0, true, rngT);
    const p = pointAtAlong(TRACK_LENGTH - 40);
    const a = angleAtAlong(TRACK_LENGTH - 40);
    c.x = p[0]; c.y = p[1]; c.angle = a;
    c.vx = Math.cos(a) * 500; c.vy = Math.sin(a) * 500;
    const near = nearestOnTrack(c.x, c.y, 0);
    c.trackIndex = near.index; c.along = near.along; c.lap = 3;
    for (let i = 0; i < 40 && c.lap === 3; i++) {
      stepCar(c, { up: true, down: false, left: false, right: false }, 1 / 60);
    }
    t('lap 3 crossing finishes race', c.lap === 4 && c.lap > CONFIG.lapsToWin);
  }
  // 6. AI advances along the track.
  {
    const c = makeCar(CONFIG.rivals[0], 1, false, rngT);
    placeOnGrid(c, 1, startPose(1));
    const a0 = c.along;
    for (let i = 0; i < 240; i++) stepCar(c, aiInput(c, 1 / 60, i / 60), 1 / 60);
    t('AI advances along track', c.along - a0 > 400 || c.lap > 1);
  }
  // 7. Off-track caps speed.
  {
    const c = makeCar(CONFIG.player, 0, true, rngT);
    c.x = 1300; c.y = 900; c.angle = 0;
    c.vx = 600; c.vy = 0;
    const near = nearestOnTrack(c.x, c.y, 0);
    c.trackIndex = near.index; c.along = near.along;
    for (let i = 0; i < 90; i++) stepCar(c, { up: true, down: false, left: false, right: false }, 1 / 60);
    t('off-track caps speed', Math.abs(c.speed) < CONFIG.player.maxSpeed * 0.6);
  }
  // 8. Countdown phases map correctly.
  {
    const p0 = countdownPhase(0);
    const p1 = countdownPhase(800);
    const p2 = countdownPhase(1600);
    const p3 = countdownPhase(2400);
    t('countdown 3-2-1-GO phases', p0.label === '3' && p1.label === '2' && p2.label === '1' && p3.done && p3.label === 'GO!');
  }
  const passed = out.filter((l) => l.startsWith('PASS')).length;
  const text = `SELFTEST ${passed}/8\n` + out.join('\n');
  els.selftest.textContent = text;
  els.selftest.style.display = 'block';
  document.title = `SELFTEST ${passed}/8 ${passed === 8 ? 'PASS' : 'FAIL'}`;
  return passed;
}

bindInput(() => {
  unlockAudio();
  startMusic();
  if (state === 'title') startCountdown();
});
window.addEventListener('keydown', (e) => {
  if (e.code === 'Enter' && state === 'finished') {
    els.finish.style.display = 'none';
    startCountdown();
  }
  if (e.code === 'KeyM') toggleMute();
});
document.getElementById('start-btn').addEventListener('click', () => {
  unlockAudio();
  startMusic();
  if (state === 'title') startCountdown();
});

if (SELFTEST) {
  els.title.style.display = 'none';
  const n = runSelfTest();
  state = 'racing';
  frozen = true;
  document.title = `SELFTEST ${n}/8 ${n === 8 ? 'PASS' : 'FAIL'}`;
} else if (SHOT) {
  applyShot(SHOT);
}
requestAnimationFrame(frame);
