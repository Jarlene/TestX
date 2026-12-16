export const keyboardKeys = ['left', 'right', 'jump'];
export const keyMap = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'jump', KeyW: 'jump', Space: 'jump' };

export function createInput(windowRef, root, onAction = () => {}) {
  const keys = { left: false, right: false, jump: false };
  const touchPointers = new Map();
  let pendingJump = false;
  const dispatch = action => onAction({ ...keys, button: action });
  windowRef.addEventListener('keydown', event => {
    const action = keyMap[event.code];
    if (action) {
      if (event.target.tagName !== 'INPUT') event.preventDefault();
      if (!event.repeat && !keys[action]) {
        keys[action] = true;
        if (action === 'jump') pendingJump = true;
        dispatch(action);
      }
    }
    if (event.code === 'KeyP' || event.code === 'Escape') { event.preventDefault(); windowRef.dispatchEvent(new CustomEvent('game-toggle-pause')); }
    if (event.code === 'KeyM' && !event.repeat) windowRef.dispatchEvent(new CustomEvent('game-toggle-sound'));
  });
  windowRef.addEventListener('keyup', event => {
    const action = keyMap[event.code];
    if (action) { event.preventDefault(); keys[action] = false; }
  });
  const clear = () => {
    keys.left = false; keys.right = false; keys.jump = false; pendingJump = false; touchPointers.clear();
    root.querySelectorAll('.touch-controls button').forEach(button => button.classList.remove('held'));
  };
  windowRef.addEventListener('blur', clear);
  document.addEventListener('visibilitychange', () => { if (document.hidden) clear(); });
  root.querySelectorAll('.touch-controls [data-key]').forEach(button => {
    const action = button.dataset.key;
    button.addEventListener('pointerdown', event => {
      event.preventDefault();
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      try { button.setPointerCapture(event.pointerId); } catch { /* synthetic pointer has no capture target */ }
      touchPointers.set(event.pointerId, action);
      button.classList.add('held');
      keys[action] = true;
      if (action === 'jump') pendingJump = true;
      dispatch(action);
    });
    const release = event => {
      if (touchPointers.get(event.pointerId) !== action) return;
      touchPointers.delete(event.pointerId);
      keys[action] = [...touchPointers.values()].includes(action);
      button.classList.toggle('held', keys[action]);
    };
    button.addEventListener('pointerup', release);
    button.addEventListener('pointercancel', release);
    button.addEventListener('lostpointercapture', release);
    button.addEventListener('contextmenu', event => event.preventDefault());
  });
  return { keys, clear, consumeJump: () => { const pressed = pendingJump; pendingJump = false; return pressed; } };
}
