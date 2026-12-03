// EMBER CIRCUIT — config.js
// One job: every tunable number of the game. No logic, no drawing.
export const CONFIG = {
  title: 'EMBER CIRCUIT',
  subtitle: '余烬环道',
  world: { w: 2600, h: 1800 },
  view: { w: 1280, h: 720 },
  lapsToWin: 3,
  // Track
  trackHalfWidth: 95,
  trackAsphalt: '#34383f',
  trackInner: '#3d424b',
  trackEdge: '#ff7a1a',
  // Player car
  player: {
    name: 'YOU',
    color: '#ff7a1a',
    dark: '#c85a08',
    number: '07',
    accel: 470,
    maxSpeed: 640,
    grip: 8.5,
    driftGrip: 1.7,
    turnRate: 2.75,
  },
  // AI field: 4 rivals, each a different silhouette colour and skill
  rivals: [
    { name: 'NOVA', color: '#2fd4c4', dark: '#0f8f84', number: '12', accel: 430, maxSpeed: 606, skill: 0.97 },
    { name: 'VEX', color: '#a78bfa', dark: '#6d4bd0', number: '23', accel: 445, maxSpeed: 614, skill: 0.94 },
    { name: 'JOLT', color: '#a3e635', dark: '#65a30d', number: '34', accel: 415, maxSpeed: 592, skill: 0.90 },
    { name: 'ROSE', color: '#fb7185', dark: '#be123c', number: '45', accel: 425, maxSpeed: 598, skill: 0.86 },
  ],
  physics: {
    brake: 780,
    reverseMax: 230,
    drag: 0.22,
    offTrackDrag: 1.9,
    offTrackMax: 0.45,
    driftMinSpeed: 360,
    driftChargeTime: 1.15,
    driftBoostMin: 0.5,
    boostAccel: 520,
    boostTime: 0.85,
    scrapeSlow: 0.55,
  },
  // Camera
  camera: { zoomRace: 0.78, zoomTitle: 0.44, lerp: 5.0 },
  countdown: { stepMs: 750 },
};
