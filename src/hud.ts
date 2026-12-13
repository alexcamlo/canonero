import type { BoardState } from './truck';

export const HUD = {
  hold: 3, // seconds the indicators stay up after the last change
  sinkWarn: 0.3, // max wheel sinkage that raises the warning
};

// Seconds since something last changed.
export const hudIdle = (idle: number, changed: boolean, dt: number) => (changed ? 0 : idle + dt);

const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

// Compass reading for a forward vector (north = -z, east = +x).
export const compass = (fx: number, fz: number) => {
  const deg = ((Math.atan2(fx, -fz) * 180) / Math.PI + 360) % 360;
  return `${POINTS[Math.round(deg / 45) % 8]} ${Math.round(deg)}°`;
};

type State = { sinkage: number[]; boardState: BoardState };

export function recoveryHint(sinking: boolean, state: BoardState, touch: boolean, seconds = 0) {
  if (state === 'placed') {
    if (seconds >= 7) return 'Still stuck? Pause → Firm ground';
    return touch ? 'Boards down · Drag up to drive or down to reverse' : 'Boards down · Ease forward or reverse';
  }
  if (!sinking) return '';
  if (state === 'moving') {
    if (seconds >= 4) return 'Still sliding? Pause → Firm ground';
    return touch ? 'Sinking · Let go to stop' : 'Sinking · Stop first';
  }
  if (state === 'unsupported') return 'Need both rear tyres down · Pause → Firm ground';
  return 'Sinking';
}

export function createHud(placeBoards: () => void) {
  const make = (id: string) => {
    const el = document.createElement('div');
    el.id = id;
    document.body.append(el);
    return el;
  };
  const panel = make('hud');
  const warning = make('hud-warning');
  const hint = document.createElement('span');
  hint.setAttribute('role', 'status');
  const place = document.createElement('button');
  place.type = 'button';
  place.setAttribute('aria-keyshortcuts', 'B');
  place.innerHTML = 'Place boards <kbd>B</kbd>';
  place.addEventListener('click', placeBoards);
  warning.hidden = true;
  warning.append(hint, place);
  const touch = matchMedia('(pointer: coarse)');
  const compassEl = document.createElement('span');
  panel.append(compassEl);

  let idle = HUD.hold;
  let wasSinking: boolean | undefined;
  let recovery: BoardState | undefined;
  let waiting = 0;
  const set = (el: HTMLElement, text: string) => {
    if (el.textContent !== text) el.textContent = text; // don't touch the DOM every frame
  };

  return {
    // (fx, fz) is the truck's forward vector on the ground plane.
    update(s: State, fx: number, fz: number, dt: number) {
      const sinking = Math.max(...s.sinkage) > HUD.sinkWarn;
      idle = hudIdle(idle, sinking !== wasSinking, dt);
      wasSinking = sinking;
      set(compassEl, compass(fx, fz));
      const current = sinking || s.boardState === 'placed' ? s.boardState : undefined;
      waiting = hudIdle(waiting, current !== recovery, dt);
      recovery = current;
      const message = recoveryHint(sinking, s.boardState, touch.matches, waiting);
      if (hint.textContent !== message) {
        hint.textContent = message;
        warning.hidden = !message;
        place.hidden = s.boardState !== 'ready' && s.boardState !== 'moving';
        place.disabled = s.boardState === 'moving';
      }
      panel.style.opacity = idle < HUD.hold ? '1' : '0';
    },
  };
}
