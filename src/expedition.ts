import type { createCameraRig } from './camera';
import { createAtlas, metres } from './atlas';
import { releaseInput } from './input';
import { loadVolume, saveVolume, type Journal } from './journey';
import { LAND, type Landscape } from './landscape';
import { destinations, distance, type Site } from './sites';
import type { createTruck } from './truck';

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
type Mode = 'drive' | 'menu' | 'map' | 'photo';

type Options = {
  land: Landscape; seed: string; journal: Journal;
  survey: (center: { x: number; z: number }, radius: number) => Site[];
  rig: ReturnType<typeof createCameraRig>; truck: ReturnType<typeof createTruck>;
  save: () => boolean; reset: () => void; volume: (value: number) => void;
  vehicle: 'canonero' | 'dreadnought'; switchVehicle: () => boolean;
};

export function createExpedition({ land, seed, journal, rig, truck, save, reset, volume, survey, vehicle, switchVehicle }: Options) {
  const menu = el<HTMLDialogElement>('menu');
  const map = el<HTMLDialogElement>('map');
  const places = el<HTMLSelectElement>('places');
  const photo = el<HTMLDialogElement>('photo');
  const orbit = el('orbit');
  const status = el('photo-status');
  const pin = el('bearing');
  const arrow = pin.querySelector('span')!;
  const range = pin.querySelector('strong')!;
  const message = el('notice');
  const atlas = createAtlas(el<HTMLCanvasElement>('atlas'), land, journal, (text) => {
    el('map-status').textContent = text;
    el('clear-pin').hidden = !journal.pin;
  });
  const panels = { menu, map, photo };
  el('switch-vehicle').querySelector('span')!.textContent =
    'Switch to ' + (vehicle === 'canonero' ? 'Aston Martin Dreadnought' : 'Cañonero');
  addEventListener('pointerdown', () => {
    menu.classList.remove('pad');
    map.classList.remove('pad');
  });
  let mode: Mode = 'drive';
  let notification = 0;
  let bearing = 0;
  let nearby: Site[] = [];
  let capturing = false;
  let shutter = false;
  let destination = 0;

  function notify(text: string) {
    clearTimeout(notification);
    message.textContent = text;
    message.style.opacity = '1';
    notification = window.setTimeout(() => { message.style.opacity = '0'; }, 3400);
  }

  function show(next: Mode) {
    if (mode !== 'drive') panels[mode].close();
    releaseInput();
    dispatchEvent(new Event('drivepause'));
    mode = next;
    if (next === 'drive') {
      save();
      return;
    }
    const p = truck.mesh.position;
    const region = LAND[land.region(p.x, p.z)];
    if (next === 'menu') {
      el('drive-info').textContent = 'Paused · ' + region;
      el('save-status').textContent = save() ? 'Saved on this device' : 'Device storage unavailable';
      el('boards').querySelector('span')!.textContent = truck.boards.length ? 'Stow boards' : 'Place boards';
    }
    if (next === 'photo') {
      rig.framePhoto();
      status.textContent = 'Drag to orbit · tap the shutter to save';
    }
    panels[next].showModal();
    if (next === 'map') {
      el('map-caption').textContent = region + ' · ' + seed.slice(0, 24);
      atlas.open(p, bearing, nearby);
      const routes = destinations(p, land, survey(p, 1650));
      destination = 0;
      places.replaceChildren(new Option('Find a place', ''));
      routes.forEach((route, i) => places.add(new Option(route.name + ' · ' + metres(distance(p, route)), String(i))));
      places.onchange = () => {
        destination = places.selectedIndex;
        if (places.value !== '') atlas.choose(routes[Number(places.value)]);
        places.selectedIndex = 0;
        el('atlas').focus();
      };
    }
  }

  const level = el<HTMLInputElement>('effects-level');
  const percent = document.querySelector<HTMLOutputElement>('output[for="effects-level"]')!;
  function applyVolume(value: number) {
    volume(value);
    level.value = String(Math.round(value * 100));
    percent.value = level.value + '%';
  }
  applyVolume(loadVolume());
  level.addEventListener('input', () => {
    const value = level.valueAsNumber / 100;
    applyVolume(value);
    saveVolume(value);
  });

  function capture() {
    if (mode !== 'photo' || capturing) return;
    capturing = shutter = true;
    status.textContent = 'Saving photo…';
  }
  function afterRender(canvas: HTMLCanvasElement) {
    if (!shutter) return;
    shutter = false;
    canvas.toBlob((blob) => {
      capturing = false;
      if (!blob) { status.textContent = 'Could not save this frame. Try again.'; return; }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'canonero-' + seed.replace(/[^a-z0-9_-]/gi, '').slice(0, 24) + '-' + Date.now() + '.png';
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      status.textContent = 'PNG ready · ' + canvas.width + ' × ' + canvas.height;
    }, 'image/png');
  }

  const click = (id: string, fn: () => void) => el(id).addEventListener('click', fn);
  const close = () => show('drive');
  for (const btn of document.querySelectorAll('[data-close]')) btn.addEventListener('click', close);
  for (const panel of Object.values(panels)) panel.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  click('open-map', () => show('map'));
  click('open-photo', () => show('photo'));
  function useBoards() {
    const result = truck.deploy();
    if (mode === 'menu') close();
    notify(result);
  }
  click('boards', useBoards);
  click('reset', () => { reset(); close(); notify('Moved to firmer ground'); });
  function saveBeforeLeaving(saved: boolean) {
    if (!saved) el('save-status').textContent = 'Unable to save this drive. Free some storage first.';
    return saved;
  }
  click('switch-vehicle', () => { saveBeforeLeaving(switchVehicle()); });
  click('new-drive', () => {
    if (!saveBeforeLeaving(save())) return;
    const url = new URL(location.href);
    url.searchParams.set('seed', Math.random().toString(36).slice(2, 8));
    url.searchParams.delete('time');
    location.assign(url);
  });
  click('map-in', () => atlas.adjust(1.35));
  click('map-out', () => atlas.adjust(1 / 1.35));
  click('locate', atlas.center);
  click('clear-pin', atlas.clear);
  click('photo-in', () => rig.orbitBy(0, 0, -0.15));
  click('photo-out', () => rig.orbitBy(0, 0, 0.15));
  click('capture', capture);
  let pointer: { id: number; x: number; y: number } | undefined;
  orbit.addEventListener('pointerdown', (e) => {
    orbit.setPointerCapture(e.pointerId);
    pointer = { id: e.pointerId, x: e.clientX, y: e.clientY };
  });
  orbit.addEventListener('pointermove', (e) => {
    if (!pointer || e.pointerId !== pointer.id) return;
    rig.orbitBy((e.clientX - pointer.x) * 0.008, (e.clientY - pointer.y) * 0.006);
    pointer.x = e.clientX; pointer.y = e.clientY;
  });
  orbit.addEventListener('lostpointercapture', () => { pointer = undefined; });
  orbit.addEventListener('wheel', (e) => {
    e.preventDefault(); rig.orbitBy(0, 0, Math.max(-0.2, Math.min(0.2, e.deltaY * 0.0014)));
  }, { passive: false });

  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
    if (e.code === 'Escape') {
      e.preventDefault();
      if (!e.repeat) show(mode === 'drive' ? 'menu' : 'drive');
      return;
    }
    if (mode === 'photo' && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.code)) {
      e.preventDefault();
      rig.orbitBy(e.code === 'ArrowLeft' ? -0.095 : e.code === 'ArrowRight' ? 0.095 : 0,
        e.code === 'ArrowDown' ? -0.049 : e.code === 'ArrowUp' ? 0.049 : 0);
      return;
    }
    if (mode !== 'drive' && (e.key === '+' || e.key === '=' || e.key === '-')) {
      const dir = e.key === '-' ? -1 : 1;
      if (mode === 'map') atlas.adjust(Math.pow(1.21, dir));
      if (mode === 'photo') rig.orbitBy(0, 0, -0.1 * dir);
      return;
    }
    if (e.repeat) return;
    if (e.code === 'KeyM') show(mode === 'map' ? 'drive' : 'map');
    else if (e.code === 'KeyP') show(mode === 'photo' ? 'drive' : 'photo');
    else if (mode === 'photo' && (e.code === 'Enter' || e.code === 'Space') && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      capture();
    } else if (mode === 'menu' && e.code === 'KeyB') el('boards').click();
    else if (mode === 'menu' && e.code === 'KeyT') el('reset').click();
    else if (mode === 'drive') {
      if (e.code === 'KeyB') useBoards();
      if (e.code === 'KeyV') notify(rig.cycle() + ' view');
      if (e.code === 'KeyF') truck.flip();
      if (e.code === 'KeyT') { reset(); notify('Moved to firmer ground'); }
    }
  });

  function navigate(sites: Site[], heading: number) {
    nearby = sites;
    bearing = heading;
    pin.hidden = !journal.pin;
    if (!journal.pin) return;
    const p = truck.mesh.position;
    const relative = Math.atan2(journal.pin.z - p.z, journal.pin.x - p.x) - heading;
    arrow.style.transform = 'rotate(' + relative + 'rad)';
    const text = (journal.pin.name ? journal.pin.name + ' · ' : '') + metres(distance(p, journal.pin));
    if (range.textContent !== text) range.textContent = text;
  }

  const controls = Array.from(menu.querySelectorAll<HTMLElement>('button, input, summary'));
  function menuButton(index: number) {
    const active = document.activeElement;
    if (index === 0 && active instanceof HTMLElement && menu.contains(active)) return active.click();
    if (index < 12 || index > 15) return;
    const horizontal = index >= 14;
    const step = index === 12 || index === 14 ? -1 : 1;
    if (horizontal && active instanceof HTMLInputElement) {
      active.valueAsNumber += 5 * step;
      active.dispatchEvent(new Event('input'));
      return;
    }
    // The four action buttons form two rows. The other controls span both columns.
    const current = controls.indexOf(active as HTMLElement);
    const next = controls[current + step];
    const jump = !horizontal && active?.closest('.tools') && next?.closest('.tools');
    const target = current + step * (jump ? 2 : 1);
    controls[(target + controls.length) % controls.length].focus();
  }

  function button(index: number) {
    if (index === 9 || (index === 1 && mode !== 'drive')) return show(mode === 'drive' ? 'menu' : 'drive');
    if (index === 3) return show(mode === 'map' ? 'drive' : 'map');
    if (mode === 'menu') return menuButton(index);
    if (mode === 'map') {
      if (index === 0) atlas.pinCenter();
      if (index === 14) atlas.clear();
      if (index === 15) atlas.center();
      const count = places.options.length - 1;
      if (count && (index === 12 || index === 13)) {
        const previous = destination <= 1 ? count : destination - 1;
        const next = destination === count ? 1 : destination + 1;
        places.selectedIndex = index === 12 ? previous : next;
        places.dispatchEvent(new Event('change'));
      }
      return;
    }
    if (mode === 'photo') {
      if (index === 0) capture();
      return;
    }
    if (index === 0) show('photo');
    if (index === 1) truck.flip();
    if (index === 2) useBoards();
    if (index === 8) notify(rig.cycle() + ' view');
  }

  // Dispatch once per physical press, even when that press opens a new dialog.
  const held = new Set<number>();
  function controller(pad: Gamepad | null | undefined, dt: number) {
    if (!pad) { if (held.size) held.clear(); return; }
    for (let i = 0; i < pad.buttons.length; i++) {
      if (!pad.buttons[i].pressed) held.delete(i);
      else if (!held.has(i)) {
        held.add(i);
        button(i);
        if (mode === 'menu' || mode === 'map') panels[mode].classList.add('pad');
      }
    }
    const x = pad.axes[0], y = pad.axes[1];
    const zoom = (pad.buttons[7]?.value ?? 0) - (pad.buttons[6]?.value ?? 0);
    if (mode === 'photo') {
      if (Math.hypot(x, y) > 0.16 || Math.abs(zoom) > 0.05) rig.orbitBy(x * dt * 2.4, -y * dt * 1.6, -zoom * dt);
    }
    if (mode === 'map') {
      if (Math.hypot(x, y) > 0.16) atlas.pan(-x * dt * 420, -y * dt * 420);
      if (Math.abs(zoom) > 0.05) atlas.adjust(Math.exp(zoom * dt));
    }
  }
  return { notify, navigate, controller, afterRender, useBoards, mode: () => mode };
}
