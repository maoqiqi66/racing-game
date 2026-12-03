// EMBER CIRCUIT — input.js
// One job: keyboard + on-screen buttons, reduced to one plain object:
// { up, down, left, right, any }. No game logic lives here.
export const keys = { up: false, down: false, left: false, right: false, any: false };

const KEYMAP = {
  ArrowUp: 'up', KeyW: 'up',
  ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
};

export function bindInput(onFirstGesture) {
  let gestured = false;
  const gesture = () => {
    if (!gestured) { gestured = true; onFirstGesture(); }
  };
  window.addEventListener('keydown', (e) => {
    const k = KEYMAP[e.code];
    if (k) {
      keys[k] = true;
      keys.any = true;
      e.preventDefault();
      gesture();
    }
    if (e.code === 'Enter' || e.code === 'Space') { keys.any = true; gesture(); }
  });
  window.addEventListener('keyup', (e) => {
    const k = KEYMAP[e.code];
    if (k) keys[k] = false;
  });
  window.addEventListener('blur', () => {
    keys.up = keys.down = keys.left = keys.right = false;
  });
  // On-screen pedals for mouse / touch players.
  document.querySelectorAll('[data-key]').forEach((el) => {
    const k = el.dataset.key;
    const on = (e) => { e.preventDefault(); keys[k] = true; keys.any = true; gesture(); };
    const off = (e) => { e.preventDefault(); keys[k] = false; };
    el.addEventListener('pointerdown', on);
    el.addEventListener('pointerup', off);
    el.addEventListener('pointerleave', off);
    el.addEventListener('pointercancel', off);
  });
}
