export const keyboardKeys = ['left', 'right', 'jump'];
export const keyMap = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'jump', KeyW: 'jump', Space: 'jump' };

export function createInput(windowRef, canvas, onAction = () => {}) {
  const keys = { left: false, right: false, jump: false };
  let touchPointer = new Map();
  const dispatch = action => onAction({ ...keys, jump: keys.jump, button: action });
  windowRef.addEventListener('keydown', event => {
    const action = keyMap[event.code];
    if (action) {
      if (event.target.tagName !== 'INPUT') event.preventDefault();
      if (!keys[action]) { keys[action] = true; dispatch(action); }
    }
    if (event.code === 'KeyP' || event.code === 'Escape') { event.preventDefault(); windowRef.dispatchEvent(new CustomEvent('game-toggle-pause')); }
    if (event.code === 'KeyM') windowRef.dispatchEvent(new CustomEvent('game-toggle-sound'));
  });
  windowRef.addEventListener('keyup', event => {
    const action = keyMap[event.code];
    if (!action) return;
    event.preventDefault(); keys[action] = false;
  });
  const clear = () => {
    keys.left = false; keys.right = false; keys.jump = false; touchPointer = new Map();
    canvas.querySelectorAll('.touch-controls button').forEach(button => button.classList.remove('held'));
  };
  windowRef.addEventListener('blur', () => { clear(); windowRef.dispatchEvent(new CustomEvent('game-blur')); });
  canvas.addEventListener('pointerleave', clear);
  document.addEventListener('visibilitychange', () => { if (document.hidden) clear(); });
  canvas.querySelectorAll('[data-key]').forEach(button => {
    const action = button.dataset.key;
    button.addEventListener('pointerdown', event => {
      event.preventDefault();
      if (button.setPointerCapture && event.pointerId != null) {
        try { button.setPointerCapture(event.pointerId); } catch { /* synthetic pointer does not have capture */ }
      }
      touchPointer.set(event.pointerId, action); keys[action] = true; button.classList.add('held'); dispatch(action);
    });
    const release = event => {
      touchPointer.delete(event.pointerId); button.classList.remove('held');
      keys[action] = [...touchPointer.values()].includes(action);
    };
    button.addEventListener('pointerup', release); button.addEventListener('pointercancel', release);
    button.addEventListener('contextmenu', event => event.preventDefault());
  });
  return { keys, clear };
}
