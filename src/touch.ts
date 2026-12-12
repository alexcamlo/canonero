const RADIUS = 60; // px of drag for full throttle/steer

// Read by input.ts; x: -1 left .. 1 right, y: -1 up .. 1 down.
export const stick = { x: 0, y: 0 };

export function createTouchControls() {
  const root = document.createElement('div');
  root.id = 'touch';
  document.body.append(root);

  function shortcut(id: string, label: string, title: string, code: string) {
    const button = document.createElement('button');
    button.id = id;
    button.innerHTML = label;
    button.title = title;
    button.setAttribute('aria-label', title);
    button.addEventListener('click', () => dispatchEvent(new KeyboardEvent('keydown', { code })));
    root.append(button);
  }
  shortcut('map-button', 'Map <kbd>M</kbd>', 'Trail map (M)', 'KeyM');
  shortcut('view', 'View <kbd>V</kbd>', 'Chase, bonnet or driver view (V)', 'KeyV');
  shortcut('flip', 'Flip <kbd>F</kbd>', 'Flip upright (F)', 'KeyF');
  shortcut('pause', '<svg viewBox="0 0 24 24"><path d="M8 5v14m8-14v14" stroke-width="3.5"/></svg>', 'Pause and controls (Escape)', 'Escape');
  let timer = 0;
  const show = () => {
    root.classList.remove('quiet');
    clearTimeout(timer);
    timer = window.setTimeout(() => root.classList.add('quiet'), 4800);
  };
  show();
  addEventListener('pointermove', show);
  addEventListener('pointerdown', show);
  addEventListener('keydown', show);
  if (!matchMedia('(pointer: coarse)').matches) return; // mouse/keyboard: no drag stick

  addEventListener('contextmenu', (e) => e.preventDefault());
  const ring = document.createElement('div');
  ring.className = 'ring';
  const knob = document.createElement('div');
  knob.className = 'knob';
  ring.append(knob);
  document.body.append(ring);

  let finger: number | null = null; // one drag at a time; other fingers can tap Flip or View
  let ox = 0;
  let oy = 0;
  addEventListener('pointerdown', (e) => {
    if (finger !== null || document.querySelector('dialog[open]') || (e.target as Element).closest('button, a, input')) return;
    finger = e.pointerId;
    [ox, oy] = [e.clientX, e.clientY];
    ring.style.transform = `translate(${ox}px, ${oy}px)`;
    ring.style.opacity = '1';
  });
  addEventListener('pointermove', (e) => {
    if (e.pointerId !== finger) return;
    let dx = e.clientX - ox;
    let dy = e.clientY - oy;
    const k = Math.min(1, RADIUS / Math.hypot(dx, dy)); // clamp to the ring
    dx *= k;
    dy *= k;
    stick.x = dx / RADIUS;
    stick.y = dy / RADIUS;
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
  });
  const release = (e?: PointerEvent) => {
    if (e && e.pointerId !== finger) return;
    finger = null;
    stick.x = stick.y = 0;
    knob.style.transform = '';
    ring.style.opacity = '0';
  };
  addEventListener('blur', () => release());
  addEventListener('drivepause', () => release());
  addEventListener('pointerup', release);
  addEventListener('pointercancel', release);
}
