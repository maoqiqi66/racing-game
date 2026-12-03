// EMBER CIRCUIT — cars.js
// One job: how cars move. Player physics (vector velocity, grip, drift with
// a boost reward) and the AI drivers (follow the centreline, brake for
// curvature, each with its own lane offset and skill).
import { CONFIG } from './config.js';
import {
  TRACK_LENGTH, nearestOnTrack, pointAtAlong, angleAtAlong,
  curvatureAhead, alongDelta, trackHalfWidth,
} from './track.js';

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeCar(def, slot, isPlayer, rng) {
  return {
    name: def.name,
    color: def.color,
    dark: def.dark,
    number: def.number,
    accel: def.accel,
    maxSpeed: def.maxSpeed,
    grip: def.grip ?? CONFIG.player.grip,
    turnRate: def.turnRate ?? CONFIG.player.turnRate,
    skill: def.skill ?? 1,
    isPlayer,
    x: 0, y: 0, angle: 0,
    vx: 0, vy: 0,
    speed: 0,
    lap: 1,
    along: 0,
    trackIndex: 0,
    offTrack: false,
    drifting: false,
    driftCharge: 0,
    boostTime: 0,
    finished: false,
    finishTime: 0,
    bestLap: 0,
    lapStart: 0,
    lastLapTime: 0,
    progress: 0,
    laneOffset: isPlayer ? 0 : (rng() * 90 - 45),
    wobble: rng() * Math.PI * 2,
    scrape: 0,
  };
}

export function placeOnGrid(car, slot, pose) {
  car.x = pose.x;
  car.y = pose.y;
  car.angle = pose.angle;
  car.vx = 0; car.vy = 0;
  car.speed = 0;
  car.lap = 1;
  car.finished = false;
  car.finishTime = 0;
  car.bestLap = 0;
  car.lapStart = 0;
  car.lastLapTime = 0;
  car.boostTime = 0;
  car.drifting = false;
  car.driftCharge = 0;
  const near = nearestOnTrack(car.x, car.y, 0);
  car.trackIndex = near.index;
  car.along = near.along;
  car.progress = car.along;
}

// Shared step: apply an input {up, down, left, right} to a car for dt.
// Returns nothing; mutates the car.
export function stepCar(car, input, dt) {
  const P = CONFIG.physics;
  const fx = Math.cos(car.angle);
  const fy = Math.sin(car.angle);
  let speed = car.vx * fx + car.vy * fy;
  const lateralX = car.vx - fx * speed;
  const lateralY = car.vy - fy * speed;

  // Throttle / brake / reverse.
  if (input.up) {
    const cap = car.maxSpeed * (car.boostTime > 0 ? 1.22 : 1);
    if (speed < cap) speed += car.accel * dt * (car.boostTime > 0 ? 1.35 : 1);
    if (car.boostTime > 0) speed += P.boostAccel * dt;
  }
  if (input.down) {
    if (speed > 12) speed -= P.brake * dt;
    else speed = Math.max(speed - car.accel * 0.55 * dt, -P.reverseMax);
  }
  // Drag + rolling resistance.
  speed -= speed * P.drag * dt;
  if (!input.up && !input.down) speed -= speed * 0.25 * dt;

  // Off-track: soft shoulder, hard slowdown.
  const near = nearestOnTrack(car.x, car.y, car.trackIndex);
  car.trackIndex = near.index;
  car.offTrack = near.dist > trackHalfWidth();
  if (car.offTrack) {
    const over = near.dist - trackHalfWidth();
    speed -= speed * P.offTrackDrag * dt;
    if (Math.abs(speed) > car.maxSpeed * P.offTrackMax) {
      speed = Math.sign(speed) * car.maxSpeed * P.offTrackMax;
    }
    car.scrape = over > 26 ? 1 : 0;
  } else {
    car.scrape = 0;
  }

  // Steering: rate scales with speed, sharper while drifting.
  const steer = (input.left ? -1 : 0) + (input.right ? 1 : 0);
  const speed01 = Math.min(1, Math.abs(speed) / 300);
  const wasDrifting = car.drifting;
  car.drifting = steer !== 0 && Math.abs(speed) > P.driftMinSpeed && !!input.up;
  if (car.drifting) {
    car.driftCharge = Math.min(1, car.driftCharge + dt / P.driftChargeTime);
  } else if (wasDrifting) {
    // Drift released: a charged drift pays out as boost.
    if (car.driftCharge >= P.driftBoostMin) car.boostTime = P.boostTime;
    car.driftCharge = 0;
  }
  if (car.boostTime > 0) car.boostTime -= dt;
  const turn = steer * car.turnRate * speed01 * (car.drifting ? 1.2 : 1) * (speed < 0 ? -1 : 1);
  car.angle += turn * dt;

  // Recompose velocity: forward speed along the new heading, lateral
  // velocity damped by grip (loose while drifting = the slide).
  const nfx = Math.cos(car.angle);
  const nfy = Math.sin(car.angle);
  const grip = car.drifting ? CONFIG.player.driftGrip : car.grip;
  const damp = Math.exp(-grip * dt);
  car.vx = nfx * speed + lateralX * damp;
  car.vy = nfy * speed + lateralY * damp;
  car.x += car.vx * dt;
  car.y += car.vy * dt;
  car.speed = car.vx * nfx + car.vy * nfy;

  // Lap bookkeeping: along wraps past the line once a lap.
  const prevAlong = car.along;
  const after = nearestOnTrack(car.x, car.y, car.trackIndex);
  car.trackIndex = after.index;
  car.along = after.along;
  const d = alongDelta(car.along, prevAlong);
  car.progress += d;
  if (prevAlong > TRACK_LENGTH * 0.85 && car.along < TRACK_LENGTH * 0.15 && d > 0) {
    car.lap += 1;
  } else if (prevAlong < TRACK_LENGTH * 0.15 && car.along > TRACK_LENGTH * 0.85 && d < 0) {
    car.lap = Math.max(1, car.lap - 1);
  }
}

// AI: chase a lookahead point on the centreline, in its own lane, braking
// for the bend ahead. Returns an input object like the player's keys.
export function aiInput(car, dt, time) {
  const look = 130 + Math.abs(car.speed) * 0.42;
  const targetAlong = car.along + look;
  const tp = pointAtAlong(targetAlong);
  const ta = angleAtAlong(targetAlong);
  const nx = Math.cos(ta + Math.PI / 2);
  const ny = Math.sin(ta + Math.PI / 2);
  const wob = Math.sin(time * 0.7 + car.wobble) * 14;
  const tx = tp[0] + nx * (car.laneOffset + wob);
  const ty = tp[1] + ny * (car.laneOffset + wob);
  const want = Math.atan2(ty - car.y, tx - car.x);
  let diff = want - car.angle;
  while (diff > Math.PI) diff -= 2 * Math.PI;
  while (diff < -Math.PI) diff += 2 * Math.PI;
  const curv = Math.abs(curvatureAhead(car.along + 120, 320));
  const cornerCap = car.maxSpeed * Math.max(0.52, 1 - curv * 620) * car.skill;
  const input = { up: false, down: false, left: false, right: false };
  if (Math.abs(car.speed) < cornerCap) input.up = true;
  else if (Math.abs(car.speed) > cornerCap + 40) input.down = true;
  else input.up = true;
  if (diff > 0.06) input.right = true;
  else if (diff < -0.06) input.left = true;
  return input;
}

// Rank by total progress (lap counts first); finished cars keep their order
// by finish time. Returns the cars sorted best-first.
export function rankCars(cars) {
  const total = (c) => (c.lap - 1) * TRACK_LENGTH + c.along;
  return [...cars].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return total(b) - total(a);
  });
}
