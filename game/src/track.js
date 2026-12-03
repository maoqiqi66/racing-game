// EMBER CIRCUIT — track.js
// One job: the circuit itself. A closed Catmull-Rom loop through hand-placed
// control points (long straight, tight hairpin, S-bend), sampled into a dense
// polyline; plus the geometry every other module needs: nearest point on the
// centreline, lap progress, curvature ahead, and the start pose.
import { CONFIG } from './config.js';

// Control points, clockwise. Start/finish sits on the long bottom straight,
// heading east. The hairpin bites the left edge; the S-bend wiggles the top.
const CONTROL = [
  [620, 1470], [1850, 1470], [2230, 1330], [2360, 980],
  [2240, 620], [1900, 430], [1560, 560], [1210, 400],
  [820, 430], [520, 640], [400, 980], [470, 1320],
];

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

function buildSamples() {
  const pts = [];
  const n = CONTROL.length;
  const per = 52;
  for (let i = 0; i < n; i++) {
    const p0 = CONTROL[(i - 1 + n) % n];
    const p1 = CONTROL[i];
    const p2 = CONTROL[(i + 1) % n];
    const p3 = CONTROL[(i + 2) % n];
    for (let k = 0; k < per; k++) pts.push(catmull(p0, p1, p2, p3, k / per));
  }
  return pts;
}

const SAMPLES = buildSamples();
const COUNT = SAMPLES.length;
// Cumulative arc length, cum[i] = distance from sample 0 to sample i.
const CUM = new Array(COUNT + 1).fill(0);
for (let i = 0; i < COUNT; i++) {
  const a = SAMPLES[i];
  const b = SAMPLES[(i + 1) % COUNT];
  CUM[i + 1] = CUM[i] + Math.hypot(b[0] - a[0], b[1] - a[1]);
}
export const TRACK_LENGTH = CUM[COUNT];
export const TRACK_SAMPLES = SAMPLES;
export const TRACK_COUNT = COUNT;

function wrapIndex(i) {
  return ((i % COUNT) + COUNT) % COUNT;
}

// Nearest centreline sample to (x, y), searching a window around lastIndex
// so a car can never snap across the loop. Returns { index, dist, along }.
export function nearestOnTrack(x, y, lastIndex) {
  const window = 48;
  let best = lastIndex;
  let bestD = Infinity;
  for (let k = -window; k <= window; k++) {
    const i = wrapIndex(lastIndex + k);
    const p = SAMPLES[i];
    const d = (p[0] - x) * (p[0] - x) + (p[1] - y) * (p[1] - y);
    if (d < bestD) { bestD = d; best = i; }
  }
  return { index: best, dist: Math.sqrt(bestD), along: CUM[best] };
}

export function pointAtAlong(along) {
  const a = ((along % TRACK_LENGTH) + TRACK_LENGTH) % TRACK_LENGTH;
  // Binary search the cumulative table.
  let lo = 0;
  let hi = COUNT;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (CUM[mid] <= a) lo = mid + 1;
    else hi = mid;
  }
  const i = Math.max(0, lo - 1);
  const j = (i + 1) % COUNT;
  const segLen = CUM[i + 1] - CUM[i] || 1;
  const t = (a - CUM[i]) / segLen;
  const p = SAMPLES[i];
  const q = SAMPLES[j];
  return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
}

export function angleAtAlong(along) {
  const a = pointAtAlong(along);
  const b = pointAtAlong(along + 12);
  return Math.atan2(b[1] - a[1], b[0] - a[0]);
}

// Signed curvature ahead of `along`, sampled over `span` px: positive = the
// road bends left. AI brakes on this; the HUD chevron warns the player.
export function curvatureAhead(along, span) {
  const a0 = angleAtAlong(along);
  const a1 = angleAtAlong(along + span);
  let d = a1 - a0;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d / span;
}

export function startPose(slot) {
  // Grid slots behind the line: two columns, staggered.
  const col = slot % 2;
  const row = Math.floor(slot / 2);
  const along = TRACK_LENGTH - 46 - row * 62;
  const p = pointAtAlong(along);
  const ang = angleAtAlong(along);
  const nx = Math.cos(ang + Math.PI / 2);
  const ny = Math.sin(ang + Math.PI / 2);
  const off = (col === 0 ? -42 : 42);
  return { x: p[0] + nx * off, y: p[1] + ny * off, angle: ang };
}

export function trackHalfWidth() {
  return CONFIG.trackHalfWidth;
}

// Progress delta between two `along` readings, wrap-aware (range -L/2..L/2).
export function alongDelta(next, prev) {
  let d = next - prev;
  if (d > TRACK_LENGTH / 2) d -= TRACK_LENGTH;
  if (d < -TRACK_LENGTH / 2) d += TRACK_LENGTH;
  return d;
}
