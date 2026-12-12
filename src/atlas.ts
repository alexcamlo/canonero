import type { Landscape, Position } from './landscape';
import { SIGHT, type Journal } from './journey';
import { distance, SITE_NAMES, type Site } from './sites';

const ink = '#403b2d', rust = '#ad3f22', paper = '#f2e7cb';
export const metres = (n: number) => n < 1000 ? Math.round(n) + ' m' : (n / 1000).toFixed(1) + ' km';

// Draw only the visible page. Heights and gradients come from the driving world.
// The tinted terrain is clipped to the overlapping sight lines of explored cells.
export function createAtlas(canvas: HTMLCanvasElement, land: Landscape, journal: Journal, report: (text: string) => void) {
  const ctx = canvas.getContext('2d')!;
  const relief = document.createElement('canvas');
  const terrain = relief.getContext('2d')!;
  let focus: Position = { x: 0, z: 0 };
  let position: Position = { x: 0, z: 0 };
  let bearing = 0;
  let nearby: Site[] = [];
  let zoom = 1;
  let width = 1, height = 1;
  let pending = 0;
  const sx = (x: number) => (x - focus.x) * zoom + width / 2;
  const sy = (z: number) => (z - focus.z) * zoom + height / 2;
  const world = (u: number, v: number) => ({ x: (u - width / 2) / zoom + focus.x, z: (v - height / 2) / zoom + focus.z });
  const visible = (x: number, y: number, r: number) => x >= -r && y >= -r && x <= width + r && y <= height + r;

  function drawRelief() {
    // Limit the number of height evaluations on high-DPI screens and small phones.
    const step = Math.max(2, Math.ceil(Math.sqrt(width * height / 132000)));
    const w = relief.width = Math.ceil(width / step) + 1;
    const h = relief.height = Math.ceil(height / step) + 1;
    const pixels = terrain.createImageData(w, h);
    const elevations = new Float32Array(w * h);
    const contours = new Path2D();
    const interval = zoom > 0.6 ? 4 : zoom > 0.24 ? 10 : 24;
    // Interpolate contour crossings on the same pair of triangles as each
    // terrain cell. Drawing lines at page resolution avoids stair-stepped ridges.
    function contour(x: number, y: number, a: number, b: number, c: number, stride: number) {
      const top = Math.max(a, b, c);
      for (let level = Math.ceil(Math.min(a, b, c) / interval) * interval; level < top; level += interval) {
        const ab = (a > level) !== (b > level);
        const ac = (a > level) !== (c > level);
        if (ab) contours.moveTo(x + stride * (level - a) / (b - a), y);
        if (ac) {
          const v = y + stride * (level - a) / (c - a);
          if (ab) contours.lineTo(x, v);
          else contours.moveTo(x, v);
        }
        if (ab !== ac) {
          const t = (level - b) / (c - b);
          contours.lineTo(x + stride * (1 - t), y + stride * t);
        }
      }
    }
    const d = step / zoom;
    const origin = world(0, 0);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const x = origin.x + i * d, z = origin.z + j * d;
      const k = j * w + i;
      const y = elevations[k] = land.height(x, z);
      const west = i ? elevations[k - 1] : y, north = j ? elevations[k - w] : y;
      if (i > 0 && j > 0) {
        contour(i * step, j * step, y, west, north, -step);
        contour((i - 1) * step, (j - 1) * step, elevations[k - w - 1], north, west, step);
      }
      const shade = Math.min(42, Math.max(-65, (2 * y - west - north) / d * 87));
      const { kind, weight } = land.sample(x, z);
      const type = weight < 0.5 ? 0 : kind;
      const base = type === 2 ? [229, 224, 199] : type === 1 ? [199, 144, 99] : type === 3 ? [197, 179, 143] : [220, 184, 128];
      const b = k * 4;
      for (let c = 0; c < 3; c++) pixels.data[b + c] = base[c] + shade;
      pixels.data[b + 3] = 255;
    }
    terrain.putImageData(pixels, 0, 0);
    ctx.save();
    ctx.beginPath();
    for (const [x, z] of journal.explored) {
      const cx = sx(x), cy = sy(z), r = SIGHT * zoom;
      if (!visible(cx, cy, r)) continue;
      ctx.moveTo(cx + r, cy);
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
    }
    ctx.clip();
    ctx.drawImage(relief, 0, 0, w * step, h * step);
    ctx.strokeStyle = '#72431b75';
    ctx.lineWidth = 0.82;
    ctx.stroke(contours);
    ctx.restore();
  }

  function drawGrid() {
    const unit = zoom > 1.3 ? 50 : zoom > 0.6 ? 100 : zoom > 0.22 ? 250 : zoom > 0.115 ? 500 : 1000;
    ctx.beginPath();
    const delta = unit * zoom;
    for (let x = sx(0) % delta; x < width; x += delta) { ctx.moveTo(x, 0); ctx.lineTo(x, height); }
    for (let y = sy(0) % delta; y < height; y += delta) { ctx.moveTo(0, y); ctx.lineTo(width, y); }
    ctx.lineWidth = 0.8;
    ctx.strokeStyle = '#795e3738';
    ctx.stroke();
    ctx.font = 'bold 11px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = ink;
    ctx.fillText(metres(unit), 21 + delta / 2, height - 23);
    ctx.fillRect(21, height - 17, delta, 2);
    ctx.fillRect(21, height - 21, 2, 6);
    ctx.fillRect(19 + delta, height - 21, 2, 6);
    ctx.fillText('N', 32, 24);
    ctx.beginPath();
    ctx.moveTo(32, 29); ctx.lineTo(39, 50); ctx.lineTo(32, 45); ctx.lineTo(25, 50); ctx.closePath();
    ctx.fill();
  }

  function line(color: string, thickness: number) {
    ctx.strokeStyle = color;
    ctx.lineWidth = thickness;
    ctx.stroke();
  }

  function label(text: string, x: number, y: number, color: string) {
    ctx.font = '600 13px system-ui, sans-serif';
    const half = ctx.measureText(text).width / 2 + 5;
    x = Math.max(half, Math.min(width - half, x));
    ctx.strokeStyle = paper;
    ctx.lineWidth = 4;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  function draw() {
    pending = 0;
    const ratio = Math.min(2, devicePixelRatio);
    const rect = canvas.getBoundingClientRect();
    width = rect.width; height = rect.height;
    if (!width || !height) return;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.scale(ratio, ratio);
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, width, height);
    drawRelief();
    drawGrid();
    ctx.lineCap = ctx.lineJoin = 'round';
    const px = sx(position.x), py = sy(position.z);
    ctx.beginPath();
    for (const [x, z] of journal.trail) ctx.lineTo(sx(x), sy(z));
    ctx.lineTo(px, py);
    line(paper, 5);
    line(rust, 2.6);

    const discovered = new Set(journal.discoveries.map((p) => p.id));
    const sites = [...journal.discoveries, ...nearby.filter((s) => !discovered.has(s.id))];
    for (const s of sites) {
      const x = sx(s.x), y = sy(s.z);
      if (!visible(x, y, -6) || (x < 72 && y < 72)) continue;
      const known = discovered.has(s.id);
      ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2);
      ctx.fillStyle = known ? ink : paper;
      ctx.fill();
      if (!known) ctx.setLineDash([2, 3]);
      line(ink, 1.6);
      ctx.setLineDash([]);
      ctx.fillStyle = known ? paper : rust;
      ctx.beginPath(); ctx.arc(x, y, 2.6, 0, Math.PI * 2); ctx.fill();
      if (zoom >= 0.35 && Math.hypot(x - px, y - py) > 31 && (x < width - 122 || y < height - 160)
        && (!journal.pin || distance(s, journal.pin) * zoom > 48)) {
        const name = s.kind === 'summit' ? Math.round(s.y) + ' m summit' : SITE_NAMES[s.kind];
        label(name, x, y > 37 ? y - 15 : y + 24, ink);
      }
    }
    if (journal.pin) {
      const x = sx(journal.pin.x), y = sy(journal.pin.z);
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(x, y);
      ctx.setLineDash([4, 5]); line(rust, 2); ctx.setLineDash([]);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - 28); line(ink, 2);
      ctx.beginPath(); ctx.moveTo(x, y - 28); ctx.lineTo(x + 19, y - 22); ctx.lineTo(x, y - 16);
      ctx.fillStyle = rust; ctx.fill();
      if (journal.pin.name && visible(x, y, 0)) label(journal.pin.name, x, y + 20, rust);
    }
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(bearing);
    ctx.beginPath();
    ctx.moveTo(15, 0); ctx.lineTo(-10, -9); ctx.lineTo(-6, 0); ctx.lineTo(-10, 9); ctx.closePath();
    line(paper, 5);
    ctx.fillStyle = '#173f43'; ctx.fill();
    ctx.restore();
    report(journal.pin ? metres(distance(position, journal.pin)) + ' to ' + (journal.pin.name ?? 'waypoint') : 'Select a point to navigate');
  }

  function requestDraw() { if (!pending) pending = requestAnimationFrame(draw); }
  function center() { focus = { ...position }; requestDraw(); }
  function adjust(scale: number) { zoom = Math.max(0.06, Math.min(3.2, zoom * scale)); requestDraw(); }
  function pan(x: number, y: number) { focus.x -= x / zoom; focus.z -= y / zoom; requestDraw(); }
  function pin(u: number, v: number) {
    const p = world(u, v);
    const site = [...journal.discoveries, ...nearby].find((s) => distance(p, s) * zoom < 25);
    journal.pin = site ? { x: site.x, z: site.z, name: SITE_NAMES[site.kind] } : p;
    requestDraw();
  }
  function choose(place: Position & { name?: string }) {
    journal.pin = place;
    focus = { x: (place.x + position.x) / 2, z: (place.z + position.z) / 2 };
    zoom = Math.max(0.06, Math.min(1.7, (canvas.clientWidth - 142) / Math.max(1, Math.abs(place.x - position.x)),
      (canvas.clientHeight - 114) / Math.max(1, Math.abs(place.z - position.z))));
    requestDraw();
  }
  let drag: { id: number; x: number; y: number; travel: number } | undefined;
  canvas.addEventListener('pointerdown', (e) => {
    if (drag) return;
    canvas.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, travel: 0 };
  });
  canvas.addEventListener('pointermove', (e) => {
    if (drag?.id !== e.pointerId) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.travel += Math.hypot(dx, dy);
    if (drag.travel > 4) pan(dx, dy);
    drag.x = e.clientX; drag.y = e.clientY;
  });
  canvas.addEventListener('pointerup', (e) => {
    if (drag?.id !== e.pointerId) return;
    if (drag.travel <= 4) {
      const r = canvas.getBoundingClientRect();
      pin(e.clientX - r.left, e.clientY - r.top);
    }
    drag = undefined;
  });
  canvas.addEventListener('lostpointercapture', () => { drag = undefined; });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); adjust(Math.exp(-e.deltaY * 0.0025)); }, { passive: false });
  canvas.addEventListener('keydown', (e) => {
    const step = 38;
    if (e.key === 'ArrowUp') pan(0, step);
    else if (e.key === 'ArrowDown') pan(0, -step);
    else if (e.key === 'ArrowLeft') pan(step, 0);
    else if (e.key === 'ArrowRight') pan(-step, 0);
    else if (e.key === 'Enter') pin(width / 2, height / 2);
    else return;
    e.preventDefault();
  });
  addEventListener('resize', () => { if (canvas.clientWidth) requestDraw(); });

  return {
    open(p: Position, angle: number, sites: Site[]) {
      position = { x: p.x, z: p.z };
      bearing = angle;
      nearby = sites;
      zoom = Math.min(1.6, Math.max(0.48, canvas.clientWidth / 840));
      if (journal.pin) choose(journal.pin);
      else center();
    },
    center, adjust, pan, choose,
    pinCenter() { pin(width / 2, height / 2); },
    clear() { journal.pin = undefined; requestDraw(); },
  };
}
