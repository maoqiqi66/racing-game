// EMBER CIRCUIT — render.js
// One job: everything seen. Canvas world (ground, track, cars, particles,
// speed lines), the minimap, and the DOM HUD text. No simulation here.
import { CONFIG } from './config.js';
import { TRACK_SAMPLES, TRACK_COUNT, TRACK_LENGTH, pointAtAlong, angleAtAlong } from './track.js';
import { mulberry32 } from './cars.js';

const VIEW_W = CONFIG.view.w;
const VIEW_H = CONFIG.view.h;

// Precomputed edge polylines (offset from the centreline by half width).
function offsetPoly(sign) {
  const pts = [];
  for (let i = 0; i < TRACK_COUNT; i++) {
    const p = TRACK_SAMPLES[i];
    const q = TRACK_SAMPLES[(i + 1) % TRACK_COUNT];
    const dx = q[0] - p[0];
    const dy = q[1] - p[1];
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    pts.push([p[0] + nx * sign * CONFIG.trackHalfWidth, p[1] + ny * sign * CONFIG.trackHalfWidth]);
  }
  return pts;
}
const EDGE_L = offsetPoly(-1);
const EDGE_R = offsetPoly(1);

// Curb zones: where the road bends hard, paint red/white curbs.
const CURB = [];
for (let i = 0; i < TRACK_COUNT; i += 3) {
  const a0 = angleAtAlong(i * (TRACK_LENGTH / TRACK_COUNT));
  const a1 = angleAtAlong((i + 6) * (TRACK_LENGTH / TRACK_COUNT));
  let d = a1 - a0;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  if (Math.abs(d) > 0.055) CURB.push(i);
}

// Ambient decoration, fixed seed so every load looks the same.
const decorRng = mulberry32(20261203);
const EMBERS = [];
for (let i = 0; i < 90; i++) {
  EMBERS.push({
    x: decorRng() * CONFIG.world.w,
    y: decorRng() * CONFIG.world.h,
    r: 1 + decorRng() * 2.4,
    a: 0.25 + decorRng() * 0.5,
    ph: decorRng() * Math.PI * 2,
  });
}
const ROCKS = [];
for (let i = 0; i < 26; i++) {
  ROCKS.push({
    x: decorRng() * CONFIG.world.w,
    y: decorRng() * CONFIG.world.h,
    r: 8 + decorRng() * 26,
    a: 0.10 + decorRng() * 0.12,
  });
}

function strokePoly(ctx, pts, close, width, color, dash) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  if (close) ctx.closePath();
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.setLineDash(dash || []);
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.setLineDash([]);
}

function drawCheckerLine(ctx) {
  // Checkered start/finish band across the road at sample 0.
  const p = TRACK_SAMPLES[0];
  const q = TRACK_SAMPLES[1];
  const dx = q[0] - p[0];
  const dy = q[1] - p[1];
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const ux = dx / len;
  const uy = dy / len;
  const half = CONFIG.trackHalfWidth;
  const cols = 10;
  const rows = 2;
  const cw = (half * 2) / cols;
  const rh = 16;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cx = p[0] - nx * half + nx * c * cw + ux * r * rh;
      const cy = p[1] - ny * half + ny * c * cw + uy * r * rh;
      ctx.fillStyle = (r + c) % 2 === 0 ? '#f5f2ea' : '#141518';
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(Math.atan2(dy, dx));
      ctx.fillRect(0, 0, rh, cw + 1);
      ctx.restore();
    }
  }
}

function drawCar(ctx, car) {
  ctx.save();
  ctx.translate(car.x, car.y);
  ctx.rotate(car.angle);
  // Shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(3, 4, 26, 14, 0, 0, Math.PI * 2);
  ctx.fill();
  // Body: nose to the right.
  const grad = ctx.createLinearGradient(-24, 0, 24, 0);
  grad.addColorStop(0, car.dark);
  grad.addColorStop(0.55, car.color);
  grad.addColorStop(1, car.color);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(-24, -11, 48, 22, 7);
  ctx.fill();
  // Nose wedge + rear wing.
  ctx.fillStyle = car.dark;
  ctx.beginPath();
  ctx.moveTo(24, -9); ctx.lineTo(30, 0); ctx.lineTo(24, 9); ctx.closePath();
  ctx.fill();
  ctx.fillRect(-27, -13, 5, 26);
  // Windshield + roof.
  ctx.fillStyle = 'rgba(12,16,22,0.85)';
  ctx.beginPath();
  ctx.roundRect(2, -8, 12, 16, 4);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.beginPath();
  ctx.roundRect(-12, -8, 8, 16, 3);
  ctx.fill();
  // Number.
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(car.number, -2, 0.5);
  // Headlights.
  ctx.fillStyle = '#fff8d0';
  ctx.beginPath();
  ctx.arc(27, -6, 2.2, 0, Math.PI * 2);
  ctx.arc(27, 6, 2.2, 0, Math.PI * 2);
  ctx.fill();
  // Drift flame when boosting.
  if (car.boostTime > 0) {
    ctx.fillStyle = 'rgba(255,140,20,0.85)';
    ctx.beginPath();
    ctx.moveTo(-28, -6); ctx.lineTo(-40, 0); ctx.lineTo(-28, 6); ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

export function drawWorld(ctx, world) {
  const { cam, cars, player, smoke, sparks, skid, time } = world;
  ctx.clearRect(0, 0, VIEW_W, VIEW_H);
  ctx.save();
  // Camera transform: world -> screen.
  const scale = cam.zoom;
  ctx.translate(VIEW_W / 2, VIEW_H / 2);
  ctx.scale(scale, scale);
  ctx.translate(-cam.x, -cam.y);
  // Ground.
  ctx.fillStyle = '#17181c';
  ctx.fillRect(cam.x - VIEW_W / scale / 2 - 40, cam.y - VIEW_H / scale / 2 - 40, VIEW_W / scale + 80, VIEW_H / scale + 80);
  // Rocks + embers (ambient, deterministic positions).
  for (const r of ROCKS) {
    ctx.fillStyle = `rgba(70,74,84,${r.a})`;
    ctx.beginPath();
    ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const e of EMBERS) {
    const tw = 0.6 + 0.4 * Math.sin(time * 1.4 + e.ph);
    ctx.fillStyle = `rgba(255,122,26,${(e.a * tw).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(e.x, e.y + Math.sin(time * 0.5 + e.ph) * 6, e.r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Track: shoulder, asphalt, centre dashes, edge lines.
  strokePoly(ctx, TRACK_SAMPLES, true, CONFIG.trackHalfWidth * 2 + 12, '#101114');
  strokePoly(ctx, TRACK_SAMPLES, true, CONFIG.trackHalfWidth * 2, CONFIG.trackAsphalt);
  strokePoly(ctx, TRACK_SAMPLES, true, CONFIG.trackHalfWidth * 2 - 22, CONFIG.trackInner);
  strokePoly(ctx, TRACK_SAMPLES, true, 3, 'rgba(216,211,200,0.55)', [26, 34]);
  strokePoly(ctx, EDGE_L, true, 4, 'rgba(255,122,26,0.9)');
  strokePoly(ctx, EDGE_R, true, 4, 'rgba(240,240,235,0.75)');
  // Curbs on the hard bends.
  for (let k = 0; k < CURB.length; k++) {
    const i = CURB[k];
    const side = k % 2 === 0 ? EDGE_L : EDGE_R;
    const p = side[i];
    const q = side[(i + 3) % TRACK_COUNT];
    ctx.strokeStyle = k % 4 < 2 ? '#e5484d' : '#f5f2ea';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(p[0], p[1]);
    ctx.lineTo(q[0], q[1]);
    ctx.stroke();
  }
  drawCheckerLine(ctx);
  // Skid marks (fading dark streaks).
  for (const s of skid) {
    ctx.strokeStyle = `rgba(10,10,12,${(s.life * 0.5).toFixed(3)})`;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(s.x1, s.y1);
    ctx.lineTo(s.x2, s.y2);
    ctx.stroke();
  }
  // Cars, sorted so the player draws last (on top).
  const ordered = [...cars].sort((a, b) => (a.isPlayer ? 1 : 0) - (b.isPlayer ? 1 : 0));
  for (const c of ordered) drawCar(ctx, c);
  // Drift smoke.
  for (const s of smoke) {
    ctx.fillStyle = `rgba(200,200,205,${(s.life * 0.4).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r * (1.6 - s.life * 0.6), 0, Math.PI * 2);
    ctx.fill();
  }
  // Scrape sparks.
  for (const s of sparks) {
    ctx.fillStyle = `rgba(255,190,60,${s.life.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(s.x, s.y, 2.4, 0, Math.PI * 2);
    ctx.fill();
  }
  // Speed lines when the player is flat out.
  const sp = Math.abs(player.speed);
  if (sp > 470) {
    ctx.strokeStyle = `rgba(255,255,255,${Math.min(0.35, (sp - 470) / 600).toFixed(3)})`;
    ctx.lineWidth = 2;
    const rng = mulberry32(Math.floor(time * 24) + 7);
    for (let i = 0; i < 10; i++) {
      const a = rng() * Math.PI * 2;
      const d = 90 + rng() * 130;
      const x = player.x + Math.cos(a) * d;
      const y = player.y + Math.sin(a) * d;
      const vx = player.vx;
      const vy = player.vy;
      const vl = Math.hypot(vx, vy) || 1;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - (vx / vl) * 34, y - (vy / vl) * 34);
      ctx.stroke();
    }
  }
  ctx.restore();
}

export function drawMinimap(mctx, cars, player) {
  const W = 220;
  const H = 152;
  mctx.clearRect(0, 0, W, H);
  mctx.fillStyle = 'rgba(10,10,14,0.72)';
  mctx.beginPath();
  mctx.roundRect(0, 0, W, H, 10);
  mctx.fill();
  const sx = (W - 24) / CONFIG.world.w;
  const sy = (H - 24) / CONFIG.world.h;
  const s = Math.min(sx, sy);
  const ox = (W - CONFIG.world.w * s) / 2;
  const oy = (H - CONFIG.world.h * s) / 2;
  mctx.strokeStyle = '#8a8f98';
  mctx.lineWidth = 5;
  mctx.lineJoin = 'round';
  mctx.beginPath();
  TRACK_SAMPLES.forEach((p, i) => {
    const x = ox + p[0] * s;
    const y = oy + p[1] * s;
    if (i === 0) mctx.moveTo(x, y);
    else mctx.lineTo(x, y);
  });
  mctx.closePath();
  mctx.stroke();
  // Start line tick.
  const p0 = TRACK_SAMPLES[0];
  mctx.fillStyle = '#fff';
  mctx.fillRect(ox + p0[0] * s - 3, oy + p0[1] * s - 3, 6, 6);
  for (const c of cars) {
    mctx.fillStyle = c.color;
    mctx.beginPath();
    mctx.arc(ox + c.x * s, oy + c.y * s, c.isPlayer ? 5 : 3.5, 0, Math.PI * 2);
    mctx.fill();
    if (c.isPlayer) {
      mctx.strokeStyle = '#fff';
      mctx.lineWidth = 1.5;
      mctx.beginPath();
      mctx.arc(ox + c.x * s, oy + c.y * s, 7.5, 0, Math.PI * 2);
      mctx.stroke();
    }
  }
}

export function fmtTime(sec) {
  if (!isFinite(sec) || sec <= 0) return '--:--.--';
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, '0')}`;
}

export function updateHUD(els, data) {
  els.lap.textContent = `LAP ${Math.min(data.lap, CONFIG.lapsToWin)}/${CONFIG.lapsToWin}`;
  els.speed.textContent = `${Math.round(Math.abs(data.speedKmh))}`;
  els.speedUnit.textContent = 'km/h';
  els.pos.textContent = `P${data.pos}/5`;
  els.time.textContent = fmtTime(data.time);
  els.best.textContent = `BEST ${fmtTime(data.bestLap)}`;
  els.boost.style.width = `${Math.round(data.boost * 100)}%`;
  els.boostWrap.style.opacity = data.boost > 0.02 || data.boosting ? '1' : '0.35';
  els.msg.textContent = data.msg || '';
  els.wrong.style.display = data.wrongWay ? 'block' : 'none';
  els.drift.style.display = data.drifting ? 'block' : 'none';
}
