// Canvas view: a soft, toy-like top-down map. Terrain, places and track are painted once into a cached layer;
// trains, effects and selections are drawn every frame on top.
import { type Game, type Station, type Train, type Line, type Place, type Plan, T, TIERS, CARGO, KIND, REGIONS, REGION_COST, BAND, regionOf, lineLen, money, count, type Cargo } from './model';

export const TILE = 28;
const COL = {
  grass: ['#9fd08a', '#a7d690'], forest: '#5f9e5a', forestDark: '#4c8649', hill: '#c9b48a', hillDark: '#b39d72',
  water: '#6fb6e0', waterLight: '#9fd3f0', rock: '#9b9aa3', rockDark: '#7d7c86', tie: '#8a6a4a', rail: '#5b5f6a',
};

type Float = { x: number; y: number; text: string; color: string; t: number };

export class View {
  ctx: CanvasRenderingContext2D;
  layer: HTMLCanvasElement;
  dirty = true;
  cam = { x: 0, y: 0, z: 1 };
  w = 1; h = 1; dpr = 1;
  floats: Float[] = [];
  time = 0;
  hoverPlace: Place | null = null;
  selected: { kind: 'station' | 'place' | 'train'; id: number } | null = null;
  pick: Place | Station | null = null;
  plan: Plan | null = null;
  pulse: Set<number> = new Set(); // place ids to highlight (build hints)
  private houses = new Map<number, number>();

  constructor(public canvas: HTMLCanvasElement, public g: Game) {
    this.ctx = canvas.getContext('2d')!;
    this.layer = document.createElement('canvas');
  }

  resize(w: number, h: number) {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = w; this.h = h;
    this.canvas.width = Math.round(w * this.dpr); this.canvas.height = Math.round(h * this.dpr);
    this.clampCam();
  }

  /** Frame a region so every place in it is on screen, clear of the top bar and the bottom buttons. */
  frame(region = 0) {
    const ps = this.g.places.filter(p => regionOf(p.y) === region);
    const x0 = Math.min(...ps.map(p => p.x)) - 1.6, x1 = Math.max(...ps.map(p => p.x)) + 2.6;
    const y0 = Math.min(...ps.map(p => p.y)) - 1.2, y1 = Math.max(...ps.map(p => p.y)) + 2.2;
    const top = 90, bottom = 100; // screen space taken by the HUD
    const right = this.w >= 900 ? 400 : 0; // the desktop side panel
    const zx = (this.w - right) / ((x1 - x0) * TILE), zy = (this.h - top - bottom) / ((y1 - y0) * TILE);
    this.cam.z = Math.max(0.45, Math.min(2.2, zx, zy));
    this.cam.x = ((x0 + x1) / 2) * TILE + right / 2 / this.cam.z;
    this.cam.y = ((y0 + y1) / 2) * TILE - (top - bottom) / 2 / this.cam.z;
    this.clampCam();
  }

  clampCam() {
    const g = this.g, z = this.cam.z;
    const lastOpen = this.g.regions.lastIndexOf(true);
    const maxY = Math.min(g.h, (lastOpen + 1) * BAND + 4) * TILE;
    const halfW = this.w / 2 / z, halfH = this.h / 2 / z;
    const mw = g.w * TILE;
    this.cam.x = mw < halfW * 2 ? mw / 2 : Math.max(halfW - TILE, Math.min(mw - halfW + TILE, this.cam.x));
    this.cam.y = Math.max(halfH - 100 / z, Math.min(maxY - halfH + 160 / z, this.cam.y));
  }

  toWorld(sx: number, sy: number) { return { x: (sx - this.w / 2) / this.cam.z + this.cam.x, y: (sy - this.h / 2) / this.cam.z + this.cam.y }; }
  toScreen(wx: number, wy: number) { return { x: (wx - this.cam.x) * this.cam.z + this.w / 2, y: (wy - this.cam.y) * this.cam.z + this.h / 2 }; }

  float(st: Station, text: string, color = '#2e7d32') {
    // one label at a time per station: a busy station would otherwise stack them into a smudge
    const x = (st.x + 0.5) * TILE;
    if (this.floats.some(f => f.x === x && f.y === st.y * TILE && f.t < 0.7)) return;
    if (this.floats.length > 40) this.floats.shift();
    this.floats.push({ x: (st.x + 0.5) * TILE, y: st.y * TILE, text, color, t: 0 });
  }

  // ---------- static layer ----------
  private paintLayer() {
    const g = this.g, S = 2; // painted at 2x for crisp zoom
    const L = this.layer;
    L.width = g.w * TILE * S; L.height = g.h * TILE * S;
    const c = L.getContext('2d')!;
    c.scale(S, S);
    const r = (x: number, y: number) => { const v = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return v - Math.floor(v); };
    for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
      const t = g.terrain[y * g.w + x], px = x * TILE, py = y * TILE;
      c.fillStyle = COL.grass[(x + y) & 1]; c.fillRect(px, py, TILE, TILE);
      if (t === T.Forest) {
        for (let k = 0; k < 3; k++) {
          const ox = 6 + r(x, y + k) * 16, oy = 6 + r(x + k, y) * 16, rr = 5 + r(x + k, y + k) * 3;
          c.fillStyle = COL.forestDark; c.beginPath(); c.arc(px + ox + 1, py + oy + 2, rr, 0, 7); c.fill();
          c.fillStyle = COL.forest; c.beginPath(); c.arc(px + ox, py + oy, rr, 0, 7); c.fill();
        }
      } else if (t === T.Hill) {
        c.fillStyle = COL.hillDark; c.beginPath(); c.ellipse(px + 14, py + 18, 13, 8, 0, Math.PI, 0); c.fill();
        c.fillStyle = COL.hill; c.beginPath(); c.ellipse(px + 13, py + 17, 11, 7, 0, Math.PI, 0); c.fill();
      } else if (t === T.Water) {
        c.fillStyle = COL.water; c.fillRect(px, py, TILE, TILE);
        c.strokeStyle = COL.waterLight; c.lineWidth = 1.5; c.lineCap = 'round';
        const o = r(x, y) * 10;
        c.beginPath(); c.moveTo(px + 4 + o, py + 9); c.quadraticCurveTo(px + 8 + o, py + 6, px + 12 + o, py + 9); c.stroke();
        c.beginPath(); c.moveTo(px + 2 + o / 2, py + 19); c.quadraticCurveTo(px + 6 + o / 2, py + 16, px + 10 + o / 2, py + 19); c.stroke();
      } else if (t === T.Rock) {
        c.fillStyle = COL.rockDark; c.beginPath(); c.moveTo(px + 4, py + 24); c.lineTo(px + 12, py + 6); c.lineTo(px + 22, py + 24); c.fill();
        c.fillStyle = COL.rock; c.beginPath(); c.moveTo(px + 6, py + 24); c.lineTo(px + 12, py + 9); c.lineTo(px + 19, py + 24); c.fill();
        c.fillStyle = '#eef'; c.beginPath(); c.moveTo(px + 10, py + 12); c.lineTo(px + 12, py + 7); c.lineTo(px + 14, py + 12); c.fill();
      }
    }
    // track: ties, then rails, joining each tile to its neighbours along every line
    const edges = new Set<string>();
    for (const l of g.lines) for (let i = 1; i < l.path.length; i++) { const [a, b] = [l.path[i - 1], l.path[i]]; edges.add([a, b].sort().join('|')); }
    const seg = (fn: (ax: number, ay: number, bx: number, by: number) => void) => {
      for (const e of edges) { const [a, b] = e.split('|').map(s => s.split(',').map(Number)); fn((a[0] + 0.5) * TILE, (a[1] + 0.5) * TILE, (b[0] + 0.5) * TILE, (b[1] + 0.5) * TILE); }
    };
    // bridges first, under the rails
    for (const l of g.lines) for (const [x, y] of l.path) if (g.terrain[y * g.w + x] === T.Water) { c.fillStyle = '#b98b5c'; c.fillRect(x * TILE + 2, y * TILE + 2, TILE - 4, TILE - 4); c.fillStyle = '#9a6f45'; c.fillRect(x * TILE + 2, y * TILE + 2, TILE - 4, 3); c.fillRect(x * TILE + 2, y * TILE + TILE - 5, TILE - 4, 3); }
    seg((ax, ay, bx, by) => {
      const n = 4, dx = (bx - ax) / n, dy = (by - ay) / n, px = -(by - ay) / TILE * 7, py = (bx - ax) / TILE * 7;
      c.strokeStyle = COL.tie; c.lineWidth = 3; c.lineCap = 'butt';
      for (let k = 0; k <= n; k++) { const x = ax + dx * k, y = ay + dy * k; c.beginPath(); c.moveTo(x - px, y - py); c.lineTo(x + px, y + py); c.stroke(); }
    });
    c.strokeStyle = COL.rail; c.lineWidth = 1.8; c.lineCap = 'round';
    seg((ax, ay, bx, by) => {
      const px = -(by - ay) / TILE * 4.2, py = (bx - ax) / TILE * 4.2;
      for (const s of [-1, 1]) { c.beginPath(); c.moveTo(ax + px * s, ay + py * s); c.lineTo(bx + px * s, by + py * s); c.stroke(); }
    });
    // passing loops: a short siding beside the main line, spread evenly along it
    c.strokeStyle = COL.rail; c.lineWidth = 1.8; c.lineCap = 'round'; c.lineJoin = 'round';
    for (const l of g.lines) for (let k = 1; k <= l.loops; k++) {
      const i = Math.round((l.path.length - 1) * k / (l.loops + 1));
      if (i < 1 || i + 2 > l.path.length - 1) continue;
      const P = (j: number) => ({ x: (l.path[j][0] + 0.5) * TILE, y: (l.path[j][1] + 0.5) * TILE });
      const a = P(i - 1), b = P(i), d = P(i + 1), e = P(i + 2);
      const dx = e.x - a.x, dy = e.y - a.y, n = Math.hypot(dx, dy) || 1, ox = -dy / n * 10, oy = dx / n * 10;
      for (const s of [-3.2, 3.2]) {
        const sx = -dy / n * s, sy = dx / n * s;
        c.beginPath(); c.moveTo(a.x + sx, a.y + sy); c.lineTo(b.x + ox + sx, b.y + oy + sy); c.lineTo(d.x + ox + sx, d.y + oy + sy); c.lineTo(e.x + sx, e.y + sy); c.stroke();
      }
    }
    // places
    for (const p of g.places) this.paintPlace(c, p);
    // stations
    for (const s of g.stations) {
      const px = s.x * TILE, py = s.y * TILE;
      c.fillStyle = 'rgba(0,0,0,0.18)'; rrect(c, px + 3, py + 5, TILE - 4, TILE - 6, 5); c.fill();
      c.fillStyle = '#f4efe4'; rrect(c, px + 2, py + 3, TILE - 4, TILE - 6, 5); c.fill();
      c.fillStyle = '#c94f3d'; rrect(c, px + 2, py + 3, TILE - 4, 8, 4); c.fill();
      c.fillStyle = '#3a3a46'; c.font = 'bold 11px system-ui, sans-serif'; c.textAlign = 'center'; c.fillText('S', px + TILE / 2, py + 22);
    }
    // locked regions
    for (let k = 0; k < g.regions.length; k++) {
      if (g.regions[k]) continue;
      const y0 = k * BAND * TILE, hh = BAND * TILE;
      c.fillStyle = 'rgba(40,46,60,0.55)'; c.fillRect(0, y0, g.w * TILE, hh);
      c.strokeStyle = 'rgba(255,255,255,0.06)'; c.lineWidth = 6;
      for (let d = -hh; d < g.w * TILE; d += 22) { c.beginPath(); c.moveTo(d, y0 + hh); c.lineTo(d + hh, y0); c.stroke(); }
      if (k === g.regions.indexOf(false)) {
        // the top two rows of a region never hold places, so the sign sits there, clear of their labels
        const cx = g.w * TILE / 2;
        c.fillStyle = 'rgba(30,40,32,0.55)'; c.beginPath(); c.roundRect(cx - 150, y0 + 5, 300, 46, 14); c.fill();
        c.fillStyle = '#fff'; c.textAlign = 'center'; c.font = '700 18px system-ui, sans-serif';
        c.fillText(`🔒 ${REGIONS[k]}`, cx, y0 + 25);
        c.font = '500 12.5px system-ui, sans-serif'; c.fillStyle = 'rgba(255,255,255,0.9)';
        c.fillText(`Buy it in the Shop for ${money(REGION_COST[k])}`, cx, y0 + 43);
      }
    }
    this.dirty = false;
  }

  private paintPlace(c: CanvasRenderingContext2D, p: Place) {
    const cx = (p.x + 0.5) * TILE, cy = (p.y + 0.5) * TILE;
    const r = (k: number) => { const v = Math.sin(p.id * 31.7 + k * 12.1) * 9871.3; return v - Math.floor(v); };
    c.save();
    if (p.kind === 'town') {
      const n = Math.max(3, Math.min(22, Math.round(p.pop / 160)));
      this.houses.set(p.id, n);
      const roofs = ['#d65a4a', '#4a78c2', '#e0a03a', '#7a5ab8', '#3f9a77'];
      for (let k = n - 1; k >= 0; k--) {
        const a = k * 2.4, d = k === 0 ? 0 : 6 + Math.sqrt(k) * 6.5;
        const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d * 0.8;
        const big = k === 0 && p.pop > 2000;
        const s = big ? 13 : 8 + r(k) * 2;
        c.fillStyle = 'rgba(0,0,0,0.15)'; c.fillRect(x - s / 2 + 1, y - s / 2 + 2, s, s);
        c.fillStyle = '#fbf3e4'; c.fillRect(x - s / 2, y - s / 2, s, s);
        c.fillStyle = roofs[(k + p.id) % roofs.length]; c.beginPath(); c.moveTo(x - s / 2 - 1.5, y - s / 2 + 2); c.lineTo(x, y - s / 2 - s * 0.5); c.lineTo(x + s / 2 + 1.5, y - s / 2 + 2); c.fill();
      }
    } else {
      c.translate(cx, cy);
      c.fillStyle = 'rgba(0,0,0,0.15)'; c.beginPath(); c.ellipse(1, 9, 13, 5, 0, 0, 7); c.fill();
      if (p.kind === 'farm') {
        for (let k = -2; k <= 2; k++) { c.fillStyle = k % 2 ? '#e8c15a' : '#d9a940'; c.fillRect(-13 + (k + 2) * 5.4, -6, 5, 15); }
        c.fillStyle = '#b8423a'; c.fillRect(-4, -12, 10, 9); c.fillStyle = '#8f2f2a'; c.beginPath(); c.moveTo(-6, -11); c.lineTo(1, -17); c.lineTo(8, -11); c.fill();
      } else if (p.kind === 'mill') {
        c.fillStyle = '#efe3c9'; c.beginPath(); c.moveTo(-7, 9); c.lineTo(-4, -6); c.lineTo(4, -6); c.lineTo(7, 9); c.fill();
        if (!this.g.regions[Math.floor(p.y / 16)]) { c.save(); c.translate(0, -6); c.fillStyle = '#7a5b3c'; for (let k = 0; k < 4; k++) { c.rotate(Math.PI / 2); c.fillRect(-1.5, 0, 3, 13); } c.restore(); }
        // open land: the sails are drawn every frame in draw(), so they turn
      } else if (p.kind === 'mine') {
        c.fillStyle = '#8b7e72'; c.beginPath(); c.ellipse(0, 4, 14, 10, 0, Math.PI, 0); c.fill();
        c.fillStyle = '#2f2a28'; c.beginPath(); c.arc(0, 6, 5, Math.PI, 0); c.fill();
        c.fillStyle = '#5c5f66'; c.fillRect(6, 4, 8, 5);
      } else if (p.kind === 'steelworks') {
        c.fillStyle = '#7f8794'; c.fillRect(-12, -4, 18, 13); c.fillStyle = '#5b626e'; c.fillRect(7, -14, 5, 23);
        c.fillStyle = '#ff9a3c'; c.fillRect(-8, 0, 10, 4);
      } else if (p.kind === 'camp') {
        c.fillStyle = '#3f7d46'; for (const [x, y] of [[-8, -6], [6, -8]]) { c.beginPath(); c.moveTo(x - 6, y + 8); c.lineTo(x, y - 8); c.lineTo(x + 6, y + 8); c.fill(); }
        c.fillStyle = '#a9743f'; for (let k = 0; k < 3; k++) { c.beginPath(); c.arc(-6 + k * 6, 6, 3, 0, 7); c.fill(); }
      } else if (p.kind === 'oilwell') {
        // a pump jack: post, beam and horse head
        c.fillStyle = '#4a4552'; c.fillRect(-12, 7, 24, 3);
        c.strokeStyle = '#4a4552'; c.lineWidth = 2.5; c.beginPath(); c.moveTo(-6, 8); c.lineTo(0, -4); c.lineTo(6, 8); c.stroke();
        c.fillStyle = '#e0533a'; c.save(); c.translate(0, -5); c.rotate(-0.18); c.fillRect(-12, -2, 22, 4); c.fillStyle = '#3f3d4a'; c.fillRect(8, -5, 5, 10); c.restore();
      } else if (p.kind === 'refinery') {
        c.fillStyle = '#c9ccd2'; c.beginPath(); c.ellipse(-6, 3, 7, 6, 0, 0, 7); c.fill(); c.beginPath(); c.ellipse(7, 4, 5, 5, 0, 0, 7); c.fill();
        c.fillStyle = '#8c9099'; c.fillRect(10, -15, 3, 16); c.fillStyle = '#f08a24'; c.beginPath(); c.arc(11.5, -17, 2.5, 0, 7); c.fill();
      } else if (p.kind === 'quarry') {
        c.fillStyle = '#9e978a'; c.beginPath(); c.moveTo(-14, 9); c.lineTo(-8, -6); c.lineTo(4, -9); c.lineTo(14, 9); c.fill();
        c.fillStyle = '#cfc8ba'; c.fillRect(-8, 2, 6, 5); c.fillRect(-1, 3, 6, 5); c.fillRect(-4, -3, 6, 5);
      } else if (p.kind === 'factory') {
        c.fillStyle = '#9c86c4'; c.fillRect(-13, -2, 26, 11);
        c.fillStyle = '#7d68a6'; for (let k = 0; k < 3; k++) { c.beginPath(); c.moveTo(-13 + k * 9, -2); c.lineTo(-13 + k * 9, -9); c.lineTo(-4 + k * 9, -2); c.fill(); }
        c.fillStyle = '#5c4d7a'; c.fillRect(8, -15, 4, 10);
      }
    }
    c.restore();
  }

  /** Place names stay readable at any zoom. Towns come first; a name that would cover another waits until you zoom in. */
  private drawPlaceNames(c: CanvasRenderingContext2D, z: number) {
    const g = this.g, size = Math.max(9.5, 11 / z), pad = size * 0.42, h = size * 1.37;
    const vx0 = this.cam.x - this.w / 2 / z, vx1 = this.cam.x + this.w / 2 / z, vy0 = this.cam.y - this.h / 2 / z, vy1 = this.cam.y + this.h / 2 / z;
    const left = Math.max(0, vx0), right = Math.min(g.w * TILE, vx1);
    const used: [number, number, number, number][] = [];
    c.font = `600 ${size}px system-ui, sans-serif`; c.textAlign = 'center';
    for (const towns of [true, false]) for (const p of g.places) {
      if ((p.kind === 'town') !== towns) continue;
      const cx = (p.x + 0.5) * TILE, top = (p.y + 0.5) * TILE + 15;
      if (cx < vx0 || cx > vx1 || top < vy0 - h || top > vy1) continue;
      const open = g.regions[Math.floor(p.y / BAND)];
      if (!open && z < 0.9) continue; // locked land: names appear once you zoom in
      const label = towns && z >= 0.9 ? `${p.name} · ${count(p.pop)}` : p.name;
      const tw = c.measureText(label).width + pad * 2, lx = Math.max(left + tw / 2 + 2, Math.min(right - tw / 2 - 2, cx));
      const box: [number, number, number, number] = [lx - tw / 2, top, lx + tw / 2, top + h];
      if (z < 0.9 && used.some(u => box[0] < u[2] && box[2] > u[0] && box[1] < u[3] && box[3] > u[1])) continue;
      used.push(box);
      c.globalAlpha = open ? 1 : 0.6;
      c.fillStyle = 'rgba(255,255,255,0.86)'; rrect(c, box[0], top, tw, h, h * 0.46); c.fill();
      c.fillStyle = '#33343c'; c.fillText(label, lx, top + size * 1.05);
    }
    c.globalAlpha = 1;
  }

  /** Towns repaint when they gain a house, the mill sails turn: refresh the cached layer now and then. */
  needsRepaint() {
    for (const p of this.g.places) if (p.kind === 'town' && Math.max(3, Math.min(22, Math.round(p.pop / 160))) !== this.houses.get(p.id)) return true;
    return false;
  }

  // ---------- frame ----------
  draw(dt: number) {
    this.time += dt;
    if (this.dirty || (Math.floor(this.time * 2) !== Math.floor((this.time - dt) * 2) && this.needsRepaint())) this.paintLayer();
    const c = this.ctx, g = this.g, z = this.cam.z;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.fillStyle = '#7fb26c'; c.fillRect(0, 0, this.w, this.h);
    c.setTransform(this.dpr * z, 0, 0, this.dpr * z, this.dpr * (this.w / 2 - this.cam.x * z), this.dpr * (this.h / 2 - this.cam.y * z));
    c.imageSmoothingEnabled = true;
    c.drawImage(this.layer, 0, 0, g.w * TILE, g.h * TILE);
    // windmill sails turn (faster when the mill is busy)
    for (const p of g.places) {
      if (p.kind !== 'mill') continue;
      if (!g.regions[Math.floor(p.y / 16)]) continue; // locked land keeps its still sails in the cached layer
      const busy = p.level > 1.01 || g.stations.some(s => Math.max(Math.abs(s.x - p.x), Math.abs(s.y - p.y)) <= 3) ? 1.6 : 0.5;
      c.save(); c.translate((p.x + 0.5) * TILE, (p.y + 0.5) * TILE - 6); c.rotate(this.time * busy + p.id); c.fillStyle = '#7a5b3c';
      for (let k = 0; k < 4; k++) { c.rotate(Math.PI / 2); c.fillRect(-1.5, 0, 3, 13); }
      c.fillStyle = '#5a4129'; c.beginPath(); c.arc(0, 0, 2.2, 0, 7); c.fill();
      c.restore();
    }
    // build hints
    for (const id of this.pulse) {
      const p = g.places.find(q => q.id === id); if (!p) continue;
      const a = 0.35 + 0.3 * Math.sin(this.time * 5);
      c.strokeStyle = `rgba(255,255,255,${a})`; c.lineWidth = 3;
      c.beginPath(); c.arc((p.x + 0.5) * TILE, (p.y + 0.5) * TILE, 20, 0, 7); c.stroke();
    }
    if (this.pick) {
      c.strokeStyle = '#ffdd55'; c.lineWidth = 3.5; c.setLineDash([6, 4]); c.lineDashOffset = -this.time * 20;
      c.beginPath(); c.arc((this.pick.x + 0.5) * TILE, (this.pick.y + 0.5) * TILE, 20, 0, 7); c.stroke(); c.setLineDash([]);
    }
    if (this.plan?.ok) {
      c.strokeStyle = 'rgba(255,221,85,0.9)'; c.lineWidth = 6; c.lineCap = 'round'; c.lineJoin = 'round'; c.setLineDash([2, 8]); c.lineDashOffset = -this.time * 24;
      c.beginPath(); this.plan.path.forEach(([x, y], i) => (i ? c.lineTo : c.moveTo).call(c, (x + 0.5) * TILE, (y + 0.5) * TILE)); c.stroke(); c.setLineDash([]);
      for (const [x, y] of [this.plan.a, this.plan.b]) { c.fillStyle = 'rgba(255,221,85,0.55)'; rrect(c, x * TILE + 2, y * TILE + 3, TILE - 4, TILE - 6, 5); c.fill(); }
    }
    // station stock: little coloured dots for cargo waiting
    for (const s of g.stations) {
      let k = 0;
      for (const [cg, n] of Object.entries(s.stock) as [Cargo, number][]) {
        if (n < 5) continue;
        const dots = Math.min(5, Math.ceil(n / 60));
        for (let d = 0; d < dots; d++) { c.fillStyle = CARGO[cg].color; c.beginPath(); c.arc(s.x * TILE + 5 + d * 4.5, s.y * TILE + TILE + 2 + k * 5, 2, 0, 7); c.fill(); }
        k++;
      }
    }
    // trains
    // only trains on screen; cars are plain rectangles placed with one setTransform each (hundreds of trains late on)
    const view = { x0: this.cam.x - this.w / 2 / z - 60, x1: this.cam.x + this.w / 2 / z + 60, y0: this.cam.y - this.h / 2 / z - 60, y1: this.cam.y + this.h / 2 / z + 60 };
    const base = c.getTransform(), detail = z >= 0.9 && g.trains.length < 150, far = z < 0.8;
    const lines = new Map(g.lines.map(l => [l.id, l] as const));
    for (const t of g.trains) {
      const l = lines.get(t.line); if (!l) continue;
      const p = this.trainPos(t, 0, l);
      if (!p || p.x < view.x0 || p.x > view.x1 || p.y < view.y0 || p.y > view.y1) continue;
      this.drawTrain(c, t, base, detail, far, l);
    }
    c.setTransform(base);
    this.drawPlaceNames(c, z);
    // station names, once zoomed in enough to read them (zoomed out, the place labels say enough)
    if (z >= 1.05) {
      c.font = '700 8.5px system-ui, sans-serif'; c.textAlign = 'center';
      const vx0 = this.cam.x - this.w / 2 / z, vx1 = this.cam.x + this.w / 2 / z, vy0 = this.cam.y - this.h / 2 / z, vy1 = this.cam.y + this.h / 2 / z;
      for (const s of g.stations) {
        const cx = (s.x + 0.5) * TILE, top = s.y * TILE;
        if (cx < vx0 - 60 || cx > vx1 + 60 || top < vy0 - 20 || top > vy1 + 20) continue;
        const tw = c.measureText(s.name).width + 8;
        c.fillStyle = 'rgba(58,58,70,0.85)'; rrect(c, cx - tw / 2, top - 11, tw, 12, 6); c.fill();
        c.fillStyle = '#fff'; c.fillText(s.name, cx, top - 2);
      }
    }
    // region names on open bands, kept at the left edge of the screen so a phone never cuts them off
    const nameX = Math.max(8, this.cam.x - this.w / 2 / z + 8);
    c.fillStyle = 'rgba(40,70,40,0.45)'; c.font = 'italic 600 13px system-ui, sans-serif'; c.textAlign = 'left';
    for (let k = 1; k < g.regions.length; k++) if (g.regions[k]) c.fillText(REGIONS[k], nameX, k * BAND * TILE + 16);
    // selection ring
    if (this.selected) {
      const at = this.selectedPos();
      if (at) { c.strokeStyle = '#fff'; c.lineWidth = 2.5; c.beginPath(); c.arc(at.x, at.y, 17 + Math.sin(this.time * 4) * 1.5, 0, 7); c.stroke(); }
    }
    // floating pay
    c.textAlign = 'center'; c.font = '800 11px system-ui, sans-serif';
    this.floats = this.floats.filter(f => (f.t += dt) < 1.6);
    for (const f of this.floats) {
      const a = Math.min(1, (1.6 - f.t) * 1.5);
      c.globalAlpha = a; c.fillStyle = '#fff'; c.fillText(f.text, f.x + 0.8, f.y - f.t * 22 + 0.8);
      c.fillStyle = f.color; c.fillText(f.text, f.x, f.y - f.t * 22); c.globalAlpha = 1;
    }
  }

  trainPos(t: Train, back = 0, line?: Line) {
    const l = line ?? this.g.lines.find(q => q.id === t.line); if (!l) return null;
    const len = lineLen(l);
    const p = Math.max(0, Math.min(len, t.pos - back * t.dir));
    const i = Math.min(len - 1, Math.floor(p)), f = p - i;
    const [ax, ay] = l.path[i], [bx, by] = l.path[i + 1] ?? l.path[i];
    return { x: (ax + (bx - ax) * f + 0.5) * TILE, y: (ay + (by - ay) * f + 0.5) * TILE, ang: Math.atan2(by - ay, bx - ax) };
  }

  private drawTrain(c: CanvasRenderingContext2D, t: Train, base: DOMMatrix, detail: boolean, far: boolean, l: Line) {
    // trains sharing a line run on the passing side of the track so they don't overlap visually when they meet
    const side = (t.id % 2 ? 1 : -1) * 3.2, k0 = base.a;
    const at = (back: number) => {
      const p = this.trainPos(t, back, l); if (!p) return false;
      const cs = Math.cos(p.ang), sn = Math.sin(p.ang);
      const x = p.x - sn * side, y = p.y + cs * side;
      c.setTransform(k0 * cs, k0 * sn, -k0 * sn, k0 * cs, base.e + k0 * x, base.f + k0 * y);
      return true;
    };
    const car = (back: number, w: number, h: number, fill: string, top?: string) => {
      if (!at(back)) return;
      if (detail) { c.fillStyle = 'rgba(0,0,0,0.2)'; c.fillRect(-w / 2 + 1, -h / 2 + 2, w, h); }
      // zoomed out, a car is one rectangle in its load colour
      if (far) { c.fillStyle = top ?? fill; c.fillRect(-w / 2, -h / 2, w, h); return; }
      c.fillStyle = fill; c.fillRect(-w / 2, -h / 2, w, h);
      if (top) { c.fillStyle = top; c.fillRect(-w / 2 + 2, -h / 2 + 2, w - 4, h - 4); }
    };
    const loadColor = Object.keys(t.load)[0] as Cargo | undefined;
    for (let k = t.wagons; k >= 1; k--) car(k * 0.52, 12, 9, '#6d6f7a', loadColor ? CARGO[loadColor].color : '#8d909b');
    const tier = TIERS[t.tier];
    car(0, 15, 10, tier.color);
    if (!at(0)) return;
    if (t.dir < 0) c.transform(-1, 0, 0, -1, 0, 0); // face the way it is going
    c.fillStyle = '#fff8d0'; c.fillRect(5, -1.6, 3.2, 3.2);
    if (t.tier === 0 && t.wait <= 0) { c.fillStyle = 'rgba(255,255,255,0.6)'; const puff = (this.time * 3 + t.id) % 1; c.beginPath(); c.arc(-2 - puff * 8, -puff * 3, 2 + puff * 3, 0, 7); c.fill(); }
  }

  selectedPos() {
    const s = this.selected!, g = this.g;
    if (s.kind === 'train') { const t = g.trains.find(q => q.id === s.id); return t ? this.trainPos(t) : null; }
    const o = s.kind === 'station' ? g.stations.find(q => q.id === s.id) : g.places.find(q => q.id === s.id);
    return o ? { x: (o.x + 0.5) * TILE, y: (o.y + 0.5) * TILE } : null;
  }

  /** What is under a screen point: a train first, then a station, then a place. */
  hit(sx: number, sy: number): { kind: 'station' | 'place' | 'train'; id: number } | null {
    const w = this.toWorld(sx, sy), g = this.g, r = Math.max(22, 24 / this.cam.z); // at least ~24 screen px, thumb-sized when zoomed out
    let best: { kind: 'station' | 'place' | 'train'; id: number } | null = null, bd = r;
    for (const t of g.trains) { const p = this.trainPos(t); if (p) { const d = Math.hypot(p.x - w.x, p.y - w.y); if (d < bd * 0.8) { bd = d; best = { kind: 'train', id: t.id }; } } }
    if (best) return best;
    bd = r;
    for (const s of g.stations) { const d = Math.hypot((s.x + 0.5) * TILE - w.x, (s.y + 0.5) * TILE - w.y); if (d < bd) { bd = d; best = { kind: 'station', id: s.id }; } }
    for (const p of g.places) { const d = Math.hypot((p.x + 0.5) * TILE - w.x, (p.y + 0.5) * TILE - w.y) - 4; if (d < bd) { bd = d; best = { kind: 'place', id: p.id }; } }
    return best;
  }
}

function rrect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}

export { KIND, regionOf };
