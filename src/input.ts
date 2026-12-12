import { stick } from './touch';

export type Input = { throttle: number; brake: number; steer: number }; // steer: +1 = left

const down = new Set<string>();
addEventListener('keydown', (e) => {
  if (!document.querySelector('dialog[open]') && !e.ctrlKey && !e.altKey && !e.metaKey) down.add(e.code);
});
addEventListener('keyup', (e) => down.delete(e.code));
let pedal = 0;
export function releaseInput() {
  down.clear();
  pedal = stick.x = stick.y = 0;
}
addEventListener('blur', releaseInput);

const key = (...codes: string[]) => (codes.some((c) => down.has(c)) ? 1 : 0);
const stronger = (a: number, b: number) => (Math.abs(a) >= Math.abs(b) ? a : b);

const DEADZONE = 0.12;
const deadzone = (v: number) => (Math.abs(v) < DEADZONE ? 0 : v);

export function readInput(dt: number) {
  const pad = Array.from(navigator.getGamepads?.() ?? []).find((p) => p?.connected && p.mapping === 'standard');
  // Feather the throttle by tapping. Release and change direction immediately
  // so braking never has to fight the last accelerator input.
  const target = key('KeyW', 'KeyI', 'ArrowUp') - key('KeyS', 'KeyK', 'ArrowDown');
  if (pedal * target <= 0) pedal = 0;
  pedal = target * Math.min(1, Math.abs(pedal) + dt / (target < 0 ? 0.24 : 0.68));
  return {
    throttle: Math.max(0, pedal, pad?.buttons[7]?.value ?? 0, deadzone(-stick.y)),
    brake: Math.max(0, -pedal, pad?.buttons[6]?.value ?? 0, deadzone(stick.y)),
    steer: stronger(stronger(key('KeyA', 'KeyJ', 'ArrowLeft') - key('KeyD', 'KeyL', 'ArrowRight'), -deadzone(pad?.axes[0] ?? 0)), -deadzone(stick.x)),
    pad,
  };
}
