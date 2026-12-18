// Rail Tycoon game rules. Pure TypeScript: no DOM. The game, the simulated player and the tests all share it.
//
// The map is a grid of tiles split into four bands (regions) from top to bottom; only the first is open at the
// start. Places (towns and industries) produce cargo into the stations whose catchment covers them. A line joins
// two stations with track; trains on a line shuttle between its ends, carrying whatever one end has that the
// other end accepts. Deliveries pay by distance, feed industries that turn cargo into new cargo, and grow towns.

// ---------- cargo and places ----------
export type Cargo = 'pax' | 'grain' | 'ore' | 'wood' | 'food' | 'steel' | 'goods' | 'oil' | 'fuel' | 'stone';
export const CARGOES: Cargo[] = ['pax', 'grain', 'ore', 'wood', 'food', 'steel', 'goods', 'oil', 'fuel', 'stone'];
/** rate: dollars per unit per tile of track travelled. */
export const CARGO: Record<Cargo, { name: string; rate: number; color: string }> = {
  pax: { name: 'Passengers', rate: 1.0, color: '#f2c14e' },
  grain: { name: 'Grain', rate: 0.8, color: '#e8b04a' },
  ore: { name: 'Ore', rate: 0.9, color: '#8a7f8e' },
  wood: { name: 'Wood', rate: 0.8, color: '#a9743f' },
  food: { name: 'Food', rate: 1.4, color: '#e86f5a' },
  steel: { name: 'Steel', rate: 1.6, color: '#7fa7c9' },
  goods: { name: 'Goods', rate: 2.0, color: '#b77fd6' },
  oil: { name: 'Oil', rate: 1.1, color: '#3f3d4a' },
  fuel: { name: 'Fuel', rate: 2.6, color: '#f08a24' },
  stone: { name: 'Stone', rate: 1.0, color: '#b9b3a6' },
};

export type Kind = 'town' | 'farm' | 'mill' | 'mine' | 'steelworks' | 'camp' | 'factory' | 'oilwell' | 'refinery' | 'quarry';
/** makes: cargo produced (per minute at level 1); takes: cargo accepted; turns: what an accepted cargo becomes. */
export const KIND: Record<Kind, { name: string; makes?: Cargo; perMin?: number; takes: Cargo[]; turns?: Partial<Record<Cargo, Cargo>> }> = {
  town: { name: 'Town', makes: 'pax', takes: ['pax', 'food', 'goods', 'fuel', 'stone'] },
  farm: { name: 'Farm', makes: 'grain', perMin: 40, takes: [] },
  mill: { name: 'Mill', takes: ['grain'], turns: { grain: 'food' } },
  mine: { name: 'Mine', makes: 'ore', perMin: 40, takes: [] },
  steelworks: { name: 'Steelworks', takes: ['ore'], turns: { ore: 'steel' } },
  camp: { name: 'Lumber Camp', makes: 'wood', perMin: 40, takes: [] },
  factory: { name: 'Factory', takes: ['steel', 'wood'], turns: { steel: 'goods', wood: 'goods' } },
  oilwell: { name: 'Oil Well', makes: 'oil', perMin: 40, takes: [] },
  refinery: { name: 'Refinery', takes: ['oil'], turns: { oil: 'fuel' } },
  quarry: { name: 'Quarry', makes: 'stone', perMin: 50, takes: [] },
};

export const REGIONS = ['Greenvale', 'Iron Hills', 'Timberland', 'Capital Coast', 'Frontier Lakes'];
export const REGION_COST = [0, 60_000, 400_000, 3_000_000, 12_000_000];
export const REGION_BLURB = ['', 'Mines and a steelworks, and more towns', 'Forests, a factory and more farmland', 'The big Capital and its industry', 'Lakes, oil wells, a refinery and stone quarries. Towns there take fuel and stone'];

// ---------- terrain ----------
export const enum T { Grass = 0, Forest = 1, Hill = 2, Water = 3, Rock = 4 }
export const TILE_COST = [120, 200, 450, 1600, Infinity];
export const STATION_COST = 1500;

// ---------- trains ----------
export const TIERS = [
  { name: 'Steam', speed: 1.3, maxWagons: 3, cost: 4000, unlock: 0, color: '#3d4a5c' },
  { name: 'Diesel', speed: 2.1, maxWagons: 5, cost: 15000, unlock: 25_000, color: '#d9643a' },
  { name: 'Electric', speed: 3.2, maxWagons: 7, cost: 60_000, unlock: 200_000, color: '#2f8f7a' },
  { name: 'Express', speed: 4.8, maxWagons: 10, cost: 250_000, unlock: 2_500_000, color: '#c23b54' },
];
export const WAGON_CAP = 30;
export const wagonCost = (tier: number) => 500 * (tier + 1) * (tier + 1);
export const loopCost = (len: number, loops: number) => Math.round((2500 + len * 180) * Math.pow(2, loops));
export const MAX_LOOPS = 3;

// ---------- shop ----------
export interface UpgradeDef { id: string; name: string; desc: string; max: number; cost: (lvl: number) => number }
export const UPGRADES: UpgradeDef[] = [
  { id: 'contracts', name: 'Better contracts', desc: '+15% pay for every delivery', max: 6, cost: l => 20_000 * Math.pow(5, l) },
  { id: 'platforms', name: 'Longer platforms', desc: 'Stations reach one tile further and hold more cargo', max: 2, cost: l => [40_000, 900_000][l] },
  { id: 'crews', name: 'Quick crews', desc: 'Trains load and unload faster', max: 3, cost: l => [15_000, 250_000, 3_000_000][l] },
  { id: 'signals', name: 'Block signals', desc: 'Each passing loop fits one more train', max: 2, cost: l => [500_000, 8_000_000][l] },
  { id: 'industry', name: 'Industry partners', desc: 'Farms, mines and camps you serve produce 25% more', max: 4, cost: l => 50_000 * Math.pow(6, l) },
];

// ---------- state ----------
export interface Place { id: number; kind: Kind; x: number; y: number; name: string; pop: number; level: number; shipped: number }
export interface Station { id: number; x: number; y: number; name: string; stock: Partial<Record<Cargo, number>> }
export interface Line { id: number; a: number; b: number; path: [number, number][]; loops: number; built: number }
export interface Train { id: number; line: number; tier: number; wagons: number; pos: number; dir: 1 | -1; wait: number; load: Partial<Record<Cargo, number>>; earned: number }
export interface Stats { earned: number; spent: number; delivered: Record<Cargo, number>; trips: number; bridges: number; bestRate: number; longest: number }
export interface Game {
  v: 1;
  seed: number;
  w: number; h: number;
  terrain: number[];
  places: Place[];
  stations: Station[];
  lines: Line[];
  trains: Train[];
  money: number;
  time: number;
  regions: boolean[];
  tier: number; // highest engine tier unlocked
  up: Record<string, number>;
  stats: Stats;
  goal: number; // index of the first goal not yet done
  goalsDone: string[];
  ach: string[];
  rate: number; // smoothed earnings, dollars per second
  buyTier?: number; // engine for new trains the player picked; unset = the best they can afford
  nextId: number;
  savedAt: number;
}

// H0: the first four regions (v1 maps); a fifth region is added below them, also onto older saves
export const W = 26, H0 = 64, H = 80, BAND = 16, NREG = 5;
export const regionOf = (y: number) => Math.min(NREG - 1, Math.floor(y / BAND));

// ---------- random ----------
export function rng(seed: number) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

const TOWN_NAMES = ['Ashby', 'Bramwell', 'Cobble Cross', 'Dunmore', 'Elmstead', 'Fernhill', 'Glenrock', 'Harrowgate', 'Ivyford', 'Juniper', 'Kettle Bay', 'Larkspur', 'Millbrook', 'Northwold', 'Oakhurst', 'Pinecrest', 'Quarry End', 'Redcliff', 'Stonebridge', 'Thornbury', 'Upton Vale', 'Wrenfield'];

// What each region contains, so every band teaches its own production chain.
const REGION_PLAN: Kind[][] = [
  ['town', 'town', 'town', 'farm', 'farm', 'mill'],
  ['town', 'town', 'mine', 'mine', 'steelworks', 'farm'],
  ['town', 'town', 'camp', 'camp', 'factory', 'mine', 'farm', 'mill'],
  ['town', 'town', 'town', 'camp', 'factory', 'steelworks', 'mine', 'farm'],
  ['town', 'town', 'town', 'oilwell', 'oilwell', 'refinery', 'quarry', 'quarry'],
];
const TOWN_POP = [[520, 380, 300], [420, 330], [460, 360], [2400, 900, 640], [1500, 1000, 700]];

export function newGame(seed = Math.floor(Math.random() * 1e9)): Game {
  const r = rng(seed);
  const terrain: number[] = new Array(W * H0).fill(T.Grass);
  // soft noise: forests and hills in blobs
  const blob = (kind: number, n: number, size: number) => {
    for (let i = 0; i < n; i++) {
      const cx = r() * W, cy = r() * H0, rad = 1 + r() * size;
      for (let y = Math.floor(cy - rad); y <= cy + rad; y++) for (let x = Math.floor(cx - rad); x <= cx + rad; x++) {
        if (x < 0 || y < 0 || x >= W || y >= H0) continue;
        if (Math.hypot(x - cx, y - cy) <= rad * (0.7 + r() * 0.4)) terrain[y * W + x] = kind;
      }
    }
  };
  blob(T.Forest, 26, 2.6);
  blob(T.Hill, 12, 2);
  blob(T.Rock, 7, 1.1);
  // a river that winds down the map
  let rx = 4 + r() * (W - 8);
  for (let y = 0; y < H0; y++) {
    rx += (r() - 0.5) * 1.6;
    rx = Math.max(2, Math.min(W - 3, rx));
    terrain[y * W + Math.round(rx)] = T.Water;
    if (r() < 0.35) terrain[y * W + Math.round(rx) + 1] = T.Water;
  }
  const places: Place[] = [];
  let id = 1, ti = Math.floor(r() * TOWN_NAMES.length);
  for (let band = 0; band < 4; band++) { // the fifth band is added by extendMap
    let townK = 0;
    for (const kind of REGION_PLAN[band]) {
      for (let tries = 0; tries < 400; tries++) {
        const x = 2 + Math.floor(r() * (W - 4));
        const y = band * BAND + 2 + Math.floor(r() * (BAND - 4));
        if (terrain[y * W + x] === T.Water || terrain[y * W + x] === T.Rock) continue;
        if (places.some(p => Math.abs(p.x - x) + Math.abs(p.y - y) < (tries < 300 ? 7 : 5))) continue;
        const pop = kind === 'town' ? TOWN_POP[band][townK++] ?? 300 : 0;
        const name = kind === 'town' ? TOWN_NAMES[ti++ % TOWN_NAMES.length] : ''; // industries are named after a nearby town below
        places.push({ id: id++, kind, x, y, name, pop, level: 1, shipped: 0 });
        // clear the ground the place stands on and around it
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const k = (y + dy) * W + x + dx; if (terrain[k] === T.Rock || terrain[k] === T.Hill) terrain[k] = T.Grass; }
        break;
      }
    }
  }
  // industries take the name of the nearest town whose name is still free for that kind ("Ashby Farm")
  const towns = places.filter(p => p.kind === 'town'), used = new Set(towns.map(p => p.name));
  const spare = TOWN_NAMES.filter(n => !used.has(n));
  for (const p of places) {
    if (p.kind === 'town') continue;
    const near = [...towns].sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y));
    const pick = [...near.map(t => t.name), ...spare].map(n => `${n.split(' ')[0]} ${KIND[p.kind].name}`).find(n => !used.has(n)) ?? `${KIND[p.kind].name} ${p.id}`;
    p.name = pick; used.add(pick);
  }
  const g: Game = {
    v: 1, seed, w: W, h: H0, terrain, places, stations: [], lines: [], trains: [],
    money: 20_000, time: 0, regions: [true, false, false, false], tier: 0, up: {},
    stats: { earned: 0, spent: 0, delivered: { pax: 0, grain: 0, ore: 0, wood: 0, food: 0, steel: 0, goods: 0, oil: 0, fuel: 0, stone: 0 }, trips: 0, bridges: 0, bestRate: 0, longest: 0 },
    goal: 0, goalsDone: [], ach: [], rate: 0, nextId: places.length + 1, savedAt: Date.now(),
  };
  extendMap(g);
  return g;
}

/** Add the Frontier Lakes band under a four-region map (new games and v1 saves alike); deterministic per seed. */
export function extendMap(g: Game) {
  if (g.h >= H) return;
  const r = rng((g.seed ^ 0x5a17) + 7);
  g.nextId = Math.max(g.nextId, ...g.places.map(p => p.id + 1)); // v1 place ids started at 1 alongside nextId
  const y0 = g.h, rows = H - g.h;
  const t: number[] = new Array(W * rows).fill(T.Grass);
  const blob = (kind: number, n: number, size: number) => {
    for (let i = 0; i < n; i++) {
      const cx = r() * W, cy = r() * rows, rad = 1 + r() * size;
      for (let y = Math.floor(cy - rad); y <= cy + rad; y++) for (let x = Math.floor(cx - rad); x <= cx + rad; x++) {
        if (x < 0 || y < 0 || x >= W || y >= rows) continue;
        if (Math.hypot(x - cx, y - cy) <= rad * (0.7 + r() * 0.4)) t[y * W + x] = kind;
      }
    }
  };
  blob(T.Forest, 6, 2.4);
  blob(T.Hill, 4, 1.8);
  blob(T.Water, 3, 2.2); // the lakes
  blob(T.Rock, 2, 1);
  // the river carries on from where it left the map above
  let rx = W / 2;
  for (let x = 0; x < W; x++) if (g.terrain[(y0 - 1) * W + x] === T.Water) { rx = x; break; }
  for (let y = 0; y < rows; y++) {
    rx += (r() - 0.5) * 1.6; rx = Math.max(2, Math.min(W - 3, rx));
    t[y * W + Math.round(rx)] = T.Water;
  }
  const usedNames = new Set(g.places.map(p => p.name));
  const freshTown = () => TOWN_NAMES.find(n => !usedNames.has(n)) ?? `New ${TOWN_NAMES[g.places.length % TOWN_NAMES.length]}`;
  const added: Place[] = [];
  let townK = 0;
  for (const kind of REGION_PLAN[4]) {
    for (let tries = 0; tries < 400; tries++) {
      const x = 2 + Math.floor(r() * (W - 4)), y = 2 + Math.floor(r() * (rows - 4));
      if (t[y * W + x] === T.Water || t[y * W + x] === T.Rock) continue;
      if (added.some(p => Math.abs(p.x - x) + Math.abs(p.y - y - y0) < (tries < 300 ? 7 : 5))) continue;
      const name = kind === 'town' ? freshTown() : '';
      usedNames.add(name);
      added.push({ id: g.nextId++, kind, x, y: y + y0, name, pop: kind === 'town' ? TOWN_POP[4][townK++] ?? 600 : 0, level: 1, shipped: 0 });
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const k = (y + dy) * W + x + dx; if (k >= 0 && k < t.length && (t[k] === T.Rock || t[k] === T.Hill || t[k] === T.Water)) t[k] = T.Grass; }
      break;
    }
  }
  const towns = added.filter(p => p.kind === 'town');
  for (const p of added) {
    if (p.kind === 'town') continue;
    const near = [...towns].sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y));
    p.name = near.map(n => `${n.name.split(' ')[0]} ${KIND[p.kind].name}`).find(n => !usedNames.has(n)) ?? `${KIND[p.kind].name} ${p.id}`;
    usedNames.add(p.name);
  }
  g.terrain = g.terrain.concat(t);
  g.places.push(...added);
  g.h = H;
  while (g.regions.length < NREG) g.regions.push(false);
}


// ---------- queries ----------
export const lvl = (g: Game, id: string) => g.up[id] ?? 0;
export const reach = (g: Game) => 2 + lvl(g, 'platforms');
export const stockCap = (g: Game) => 300 + 300 * lvl(g, 'platforms');
export const dwell = (g: Game) => [3, 2, 1.3, 0.8][lvl(g, 'crews')];
export const payMult = (g: Game) => 1 + 0.15 * lvl(g, 'contracts');
export const open = (g: Game, x: number, y: number) => x >= 0 && y >= 0 && x < g.w && y < g.h && g.regions[regionOf(y)];
export const placeAt = (g: Game, x: number, y: number) => g.places.find(p => p.x === x && p.y === y);
export const stationAt = (g: Game, x: number, y: number) => g.stations.find(s => s.x === x && s.y === y);
export const lineTrains = (g: Game, l: Line) => g.trains.filter(t => t.line === l.id);
/** Trains a line can hold: one, plus one per passing loop, plus one more per loop for each level of block signals. */
export const capacity = (l: Line, g?: Game) => 1 + l.loops * (1 + (g ? lvl(g, 'signals') : 0));
export const lineLen = (l: Line) => l.path.length - 1;

export function catchment(g: Game, s: Station): Place[] {
  const R = reach(g);
  return g.places.filter(p => Math.max(Math.abs(p.x - s.x), Math.abs(p.y - s.y)) <= R && g.regions[regionOf(p.y)]);
}
export function accepts(g: Game, s: Station): Set<Cargo> {
  const out = new Set<Cargo>();
  for (const p of catchment(g, s)) for (const c of KIND[p.kind].takes) out.add(c);
  return out;
}
/** Cargo a place makes per minute right now. */
export function output(g: Game, p: Place): number {
  if (p.kind === 'town') return p.pop / 6;
  const base = KIND[p.kind].perMin ?? 0;
  return base * p.level * (1 + 0.25 * lvl(g, 'industry'));
}
export function servedBy(g: Game, p: Place): Station[] {
  const R = reach(g);
  return g.stations.filter(s => Math.max(Math.abs(p.x - s.x), Math.abs(p.y - s.y)) <= R);
}
/** The busiest line at each station: the most trains any one line stopping there runs. Counted per line, so a hub
 *  where many one-train lines meet gains nothing until you fill one of them. */
export function callsAt(g: Game): Map<number, number> {
  const per = new Map<number, number>();
  for (const t of g.trains) per.set(t.line, (per.get(t.line) ?? 0) + 1);
  const m = new Map<number, number>();
  for (const l of g.lines) { const n = per.get(l.id) ?? 0; for (const id of [l.a, l.b]) m.set(id, Math.max(m.get(id) ?? 0, n)); }
  return m;
}
/** Busy stations draw more trade: each train after the first that calls there adds BUSY_STEP to the output of the places it serves. */
export const BUSY_STEP = 0.35, BUSY_MAX = 3;
export const busyBonus = (trains: number) => Math.min(BUSY_MAX, 1 + BUSY_STEP * Math.max(0, trains - 1));
/** A rough guess at a line's income per minute with the given trains: what both ends make for each other (with this
 *  line's trade boost), limited by what the trains can carry, paid by distance. Ignores cargo made by industries from
 *  deliveries and other lines sharing the stock, so it is a preview, not a promise. */
export function lineEstimate(g: Game, l: Line, trains: { tier: number; wagons: number }[]): number {
  if (!trains.length) return 0;
  const len = lineLen(l), boost = busyBonus(trains.length), calls = callsAt(g);
  const sa = g.stations.find(s => s.id === l.a), sb = g.stations.find(s => s.id === l.b);
  if (!sa || !sb) return 0;
  // units a minute the trains can move one way
  const carry = trains.reduce((a, t) => a + t.wagons * WAGON_CAP * 60 / (2 * (len / TIERS[t.tier].speed + dwell(g))), 0);
  let total = 0;
  for (const [from, to] of [[sa, sb], [sb, sa]] as const) {
    const want = accepts(g, to), here = catchment(g, from), there = catchment(g, to);
    const bonus = Math.max(boost, busyBonus(calls.get(from.id) ?? 0));
    const supply: { c: Cargo; n: number }[] = [];
    for (const p of here) {
      const c = KIND[p.kind].makes;
      if (!c || !want.has(c)) continue;
      if (c === 'pax' && !there.some(q => q.kind === 'town' && !here.includes(q))) continue;
      supply.push({ c, n: output(g, p) * bonus / Math.max(1, servedBy(g, p).length) });
    }
    supply.sort((x, y) => CARGO[y.c].rate - CARGO[x.c].rate);
    let room = carry;
    for (const { c, n } of supply) { const k = Math.min(room, n); room -= k; total += k * CARGO[c].rate * Math.max(6, len) * payMult(g); }
  }
  return total;
}
/** The same rough guess for a planned line with one new train, before it is built. Leaves the game unchanged. */
export function planEstimate(g: Game, p: Plan, tier = g.tier): number {
  if (!p.ok) return 0;
  const temp: Station[] = [];
  const at = (xy: [number, number], id: number) => stationAt(g, xy[0], xy[1]) ?? (temp.push({ id, x: xy[0], y: xy[1], name: '', stock: {} }), temp[temp.length - 1]);
  const sa = at(p.a, -1), sb = at(p.b, -2);
  g.stations.push(...temp);
  try { return lineEstimate(g, { id: -1, a: sa.id, b: sb.id, path: p.path, loops: 0 } as Line, [{ tier, wagons: 2 }]); }
  finally { g.stations.splice(g.stations.length - temp.length, temp.length); }
}
export const trainCap = (t: Train) => t.wagons * WAGON_CAP;
export const trainCost = (tier: number, wagons = 2) => TIERS[tier].cost + wagons * wagonCost(tier);
export const totalTrains = (g: Game) => g.trains.length;
export const trackTiles = (g: Game) => { const m = new Map<number, number>(); for (const l of g.lines) for (const [x, y] of l.path) m.set(y * g.w + x, (m.get(y * g.w + x) ?? 0) + 1); return m; };
export const perMinute = (g: Game) => g.rate * 60;

// ---------- planning a line ----------
export interface Endpoint { station?: Station; place?: Place }
export interface Plan { ok: boolean; why?: string; path: [number, number][]; cost: number; a: [number, number]; b: [number, number]; newA: boolean; newB: boolean; bridges: number; nameA?: string; nameB?: string }

/** Where to put a new station for place p. Avoids spots that would also serve the far end, so the two ends stay apart and passengers have somewhere to go. */
function stationSpot(g: Game, p: Place, toward: [number, number], taken: [number, number][], avoid: Place[] = []): [number, number] | null {
  // reuse a station that already serves this place
  // reuse a station only when it was built for this place or stands right beside it, so lines keep sensible names
  const near = servedBy(g, p).filter(s => s.name === p.name || s.name.startsWith(p.name + ' ') || Math.max(Math.abs(s.x - p.x), Math.abs(s.y - p.y)) <= 1)
    .sort((s, t) => Math.hypot(s.x - toward[0], s.y - toward[1]) - Math.hypot(t.x - toward[0], t.y - toward[1]));
  if (near.length) return [near[0].x, near[0].y];
  let best: [number, number] | null = null, bd = Infinity;
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    const x = p.x + dx, y = p.y + dy;
    if ((dx === 0 && dy === 0) || !open(g, x, y)) continue;
    const t = g.terrain[y * g.w + x];
    if (t === T.Water || t === T.Rock || placeAt(g, x, y) || stationAt(g, x, y) || taken.some(q => q[0] === x && q[1] === y)) continue;
    const R = reach(g), overlap = avoid.some(q => Math.max(Math.abs(q.x - x), Math.abs(q.y - y)) <= R);
    const d = Math.hypot(x - toward[0], y - toward[1]) + (Math.abs(dx) + Math.abs(dy)) * 0.6 + (t === T.Hill ? 2 : 0) + (overlap ? 100 : 0) + (dy === 1 && Math.abs(dx) <= 1 ? 1.5 : 0); // the tile under a place holds its name label
    if (d < bd) { bd = d; best = [x, y]; }
  }
  return best;
}

function endpointPos(e: Endpoint): [number, number] { return e.station ? [e.station.x, e.station.y] : [e.place!.x, e.place!.y]; }

/** Cheapest track between two endpoints (a place gets a station placed next to it). Existing track is reused for free. */
export function planLine(g: Game, A: Endpoint, B: Endpoint): Plan {
  const fail = (why: string): Plan => ({ ok: false, why, path: [], cost: 0, a: [0, 0], b: [0, 0], newA: false, newB: false, bridges: 0 });
  const pa = endpointPos(A), pb = endpointPos(B);
  if (!open(g, pa[0], pa[1]) || !open(g, pb[0], pb[1])) return fail('That area is still locked. Buy the region in the Shop.');
  const farA = B.station ? catchment(g, B.station) : [B.place!], farB = A.station ? catchment(g, A.station) : [A.place!];
  const sa = A.station ? pa : stationSpot(g, A.place!, pb, [], farA);
  if (!sa) return fail('No room for a station there.');
  const sb = B.station ? pb : stationSpot(g, B.place!, sa, [sa], farB);
  if (!sb) return fail('No room for a station there.');
  if (sa[0] === sb[0] && sa[1] === sb[1]) return fail('Those two share a station already. Pick somewhere further away.');
  if (g.lines.some(l => { const s1 = g.stations.find(s => s.id === l.a)!, s2 = g.stations.find(s => s.id === l.b)!; const k = [s1.x, s1.y, s2.x, s2.y].join(); return k === [...sa, ...sb].join() || k === [...sb, ...sa].join(); }))
    return fail('Those stations are already joined. Add trains to that line instead.');
  const track = trackTiles(g);
  // Dijkstra on the grid
  const N = g.w * g.h, dist = new Float64Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1);
  const src = sa[1] * g.w + sa[0], dst = sb[1] * g.w + sb[0];
  const cost = (k: number) => {
    const x = k % g.w, y = (k / g.w) | 0;
    if (!open(g, x, y)) return Infinity;
    if (k === dst) return 1;
    if (placeAt(g, x, y)) return Infinity;
    if (track.has(k)) return 1; // existing track: free to share
    const st = stationAt(g, x, y); if (st) return 1;
    return TILE_COST[g.terrain[k]] / 100;
  };
  dist[src] = 0;
  const heap: [number, number][] = [[0, src]];
  const push = (e: [number, number]) => { heap.push(e); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop()!; if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  while (heap.length) {
    const [d, k] = pop();
    if (d > dist[k]) continue;
    if (k === dst) break;
    const x = k % g.w, y = (k / g.w) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= g.w || ny >= g.h) continue;
      const n = ny * g.w + nx, c = cost(n); if (c === Infinity) continue;
      const nd = d + c + 0.01; // tiny step cost keeps routes short when sharing track
      if (nd < dist[n]) { dist[n] = nd; prev[n] = k; push([nd, n]); }
    }
  }
  if (dist[dst] === Infinity) return fail('No way through. Rocks or locked land are in the way.');
  const path: [number, number][] = [];
  for (let k = dst; k !== -1; k = prev[k]) path.push([k % g.w, (k / g.w) | 0]);
  path.reverse();
  let money = 0, bridges = 0;
  for (const [x, y] of path) {
    const k = y * g.w + x;
    if (track.has(k) || stationAt(g, x, y)) continue;
    if (g.terrain[k] === T.Water) bridges++;
    money += TILE_COST[g.terrain[k]];
  }
  const newA = !stationAt(g, sa[0], sa[1]), newB = !stationAt(g, sb[0], sb[1]);
  money += (newA ? STATION_COST : 0) + (newB ? STATION_COST : 0);
  const nameA = stationAt(g, sa[0], sa[1])?.name ?? freeName(g, A.place?.name ?? 'Junction');
  const nameB = stationAt(g, sb[0], sb[1])?.name ?? freeName(g, B.place?.name ?? 'Junction', [nameA]);
  return { ok: true, path, cost: Math.round(money), a: sa, b: sb, newA, newB, bridges, nameA, nameB };
}

/** A station is named after the place it was built for; a second station there gets a compass word. */
function freeName(g: Game, base: string, also: string[] = []) {
  const used = new Set([...g.stations.map(s => s.name), ...also]);
  for (const n of [base, ...['East', 'West', 'North', 'South'].map(w => `${base} ${w}`)]) if (!used.has(n)) return n;
  let k = 2; while (used.has(`${base} ${k}`)) k++;
  return `${base} ${k}`;
}

export function buildLine(g: Game, plan: Plan): Line | null {
  if (!plan.ok || g.money < plan.cost) return null;
  const mk = (p: [number, number], name: string) => stationAt(g, p[0], p[1]) ?? (g.stations.push({ id: g.nextId++, x: p[0], y: p[1], name: freeName(g, name), stock: {} }), g.stations[g.stations.length - 1]);
  const a = mk(plan.a, plan.nameA ?? 'Junction'), b = mk(plan.b, plan.nameB ?? 'Junction');
  const line: Line = { id: g.nextId++, a: a.id, b: b.id, path: plan.path, loops: 0, built: g.time };
  g.lines.push(line);
  spend(g, plan.cost);
  g.stats.bridges += plan.bridges;
  g.stats.longest = Math.max(g.stats.longest, lineLen(line));
  return line;
}

function spend(g: Game, n: number) { g.money -= n; g.stats.spent += n; }

// ---------- buying ----------
/** The best unlocked engine you can afford now (falls back to the newest, for showing its price). */
export function affordableTier(g: Game) { if (g.buyTier !== undefined && g.buyTier <= g.tier) return g.buyTier; for (let t = g.tier; t > 0; t--) if (g.money >= trainCost(t)) return t; return 0; }
export function buyTrain(g: Game, l: Line, tier = g.tier, wagons = 2): Train | null {
  const cost = trainCost(tier, wagons);
  if (g.money < cost || lineTrains(g, l).length >= capacity(l, g) || tier > g.tier) return null;
  spend(g, cost);
  const n = lineTrains(g, l).length;
  // a second train on a line starts from the other end, so they meet at the passing loop
  const t: Train = { id: g.nextId++, line: l.id, tier, wagons, pos: n % 2 ? lineLen(l) : 0, dir: n % 2 ? -1 : 1, wait: 1 + n * 2, load: {}, earned: 0 };
  g.trains.push(t);
  return t;
}
export function addWagon(g: Game, t: Train): boolean {
  const c = wagonCost(t.tier);
  if (t.wagons >= TIERS[t.tier].maxWagons || g.money < c) return false;
  spend(g, c); t.wagons++; return true;
}
export const upgradeCost = (t: Train) => (t.tier + 1 < TIERS.length ? TIERS[t.tier + 1].cost - Math.round(TIERS[t.tier].cost / 2) : Infinity);
export function upgradeTrain(g: Game, t: Train): boolean {
  if (t.tier + 1 > g.tier) return false;
  const c = upgradeCost(t);
  if (g.money < c) return false;
  spend(g, c); t.tier++; return true;
}
/** Older trains and what it costs to bring every one up to the best unlocked engine. */
export function upgradeAllCost(g: Game): { trains: number; cost: number } {
  let trains = 0, cost = 0;
  for (const t of g.trains) if (t.tier < g.tier) { trains++; for (let k = t.tier; k < g.tier; k++) cost += upgradeCost({ ...t, tier: k }); }
  return { trains, cost };
}
/** Upgrade older trains one engine at a time, busiest lines first, while the money lasts. Returns how many upgrades were bought. */
export function upgradeAll(g: Game): number {
  const earned = new Map<number, number>();
  for (const t of g.trains) earned.set(t.line, (earned.get(t.line) ?? 0) + t.earned);
  const order = [...g.trains].sort((a, b) => (earned.get(b.line) ?? 0) - (earned.get(a.line) ?? 0));
  let n = 0;
  for (let more = true; more;) { more = false; for (const t of order) if (t.tier < g.tier && upgradeTrain(g, t)) { n++; more = true; } }
  return n;
}
export function buyLoop(g: Game, l: Line): boolean {
  const c = loopCost(lineLen(l), l.loops);
  if (l.loops >= MAX_LOOPS || g.money < c) return false;
  spend(g, c); l.loops++; return true;
}
export function unlockTier(g: Game): boolean {
  const n = g.tier + 1;
  if (n >= TIERS.length || g.money < TIERS[n].unlock) return false;
  spend(g, TIERS[n].unlock); g.tier = n; return true;
}
export function buyUpgrade(g: Game, id: string): boolean {
  const u = UPGRADES.find(q => q.id === id)!; const l = lvl(g, id);
  if (l >= u.max || g.money < u.cost(l)) return false;
  spend(g, u.cost(l)); g.up[id] = l + 1; return true;
}
export function nextRegion(g: Game) { const i = g.regions.indexOf(false); return i < 0 ? null : i; }
export function unlockRegion(g: Game): boolean {
  const i = nextRegion(g);
  if (i === null || g.money < REGION_COST[i]) return false;
  spend(g, REGION_COST[i]); g.regions[i] = true; return true;
}
export function sellTrain(g: Game, t: Train) {
  g.money += Math.round(trainCost(t.tier, t.wagons) * 0.4);
  g.trains = g.trains.filter(q => q !== t);
}

// ---------- simulation ----------
export interface Delivery { station: Station; train: Train; cargo: Cargo; n: number; pay: number }
export type Events = { deliveries: Delivery[] };

/** Advance the world by dt seconds. Returns what happened, for effects and sound. */
export function tick(g: Game, dt: number): Events {
  const ev: Events = { deliveries: [] };
  g.time += dt;
  // production into station stock
  const cap = stockCap(g);
  const calls = callsAt(g);
  for (const p of g.places) {
    const k = KIND[p.kind];
    if (!k.makes || !g.regions[regionOf(p.y)]) continue;
    const ss = servedBy(g, p);
    if (!ss.length) continue;
    const n = output(g, p) * dt / 60 / ss.length;
    for (const s of ss) s.stock[k.makes] = Math.min(cap, (s.stock[k.makes] ?? 0) + n * busyBonus(calls.get(s.id) ?? 0));
  }
  let earned = 0;
  for (const t of g.trains) {
    const l = g.lines.find(q => q.id === t.line);
    if (!l) continue;
    const len = lineLen(l);
    if (t.wait > 0) { t.wait -= dt; continue; }
    t.pos += TIERS[t.tier].speed * dt * t.dir;
    const atEnd = t.dir > 0 ? t.pos >= len : t.pos <= 0;
    if (!atEnd) continue;
    t.pos = t.dir > 0 ? len : 0;
    const here = g.stations.find(s => s.id === (t.dir > 0 ? l.b : l.a))!;
    const there = g.stations.find(s => s.id === (t.dir > 0 ? l.a : l.b))!;
    earned += unload(g, t, here, there, len, ev);
    loadUp(g, t, here, there);
    t.dir = t.dir > 0 ? -1 : 1;
    t.wait = dwell(g);
    g.stats.trips++;
  }
  g.money += earned;
  g.stats.earned += earned;
  // smoothed earnings rate, about a two-minute window
  const a = Math.min(1, dt / 120);
  g.rate += (earned / dt - g.rate) * a;
  g.stats.bestRate = Math.max(g.stats.bestRate, g.rate * 60);
  return ev;
}

function unload(g: Game, t: Train, here: Station, from: Station, len: number, ev: Events): number {
  let pay = 0;
  const places = catchment(g, here);
  for (const c of CARGOES) {
    const n = t.load[c] ?? 0;
    if (n < 0.5) { delete t.load[c]; continue; }
    const p = Math.round(n * CARGO[c].rate * Math.max(6, len) * payMult(g));
    pay += p;
    g.stats.delivered[c] += n;
    ev.deliveries.push({ station: here, train: t, cargo: c, n, pay: p });
    // towns grow from what they receive; industries turn input into output
    const takers = places.filter(q => KIND[q.kind].takes.includes(c));
    for (const q of takers) {
      const share = n / takers.length;
      // towns grow more slowly as they get big, so even a capital tops out in the tens of thousands
      if (q.kind === 'town') q.pop += share * (c === 'pax' ? 0.06 : c === 'stone' ? 0.5 : 0.35) / (1 + q.pop / 25_000);
      const out = KIND[q.kind].turns?.[c];
      if (out) here.stock[out] = Math.min(stockCap(g), (here.stock[out] ?? 0) + share);
    }
    delete t.load[c];
  }
  void from;
  t.earned += pay;
  return pay;
}

function loadUp(g: Game, t: Train, here: Station, there: Station) {
  const want = accepts(g, there);
  const sources = catchment(g, here);
  let room = trainCap(t);
  // pay-rich cargo first
  const order = CARGOES.filter(c => want.has(c) && (here.stock[c] ?? 0) >= 1).sort((a, b) => CARGO[b].rate - CARGO[a].rate);
  for (const c of order) {
    if (room <= 0) break;
    // passengers only go to another town
    if (c === 'pax' && !catchment(g, there).some(q => q.kind === 'town' && !sources.includes(q))) continue;
    const n = Math.min(room, Math.floor(here.stock[c] ?? 0));
    if (n <= 0) continue;
    here.stock[c] = (here.stock[c] ?? 0) - n;
    t.load[c] = n;
    room -= n;
    for (const q of sources) if (KIND[q.kind].makes === c && q.kind !== 'town') q.shipped += n / Math.max(1, sources.filter(s => KIND[s.kind].makes === c).length);
  }
  for (const q of sources) if (q.kind !== 'town' && KIND[q.kind].makes) q.level = Math.min(3, 1 + q.shipped / 6000);
}

// ---------- offline ----------
export const OFFLINE_CAP_H = 8;
export const OFFLINE_SHARE = 0.5;
/** Money earned while away: half the recent rate, for at most 8 hours. */
export function offline(g: Game, now: number): { secs: number; money: number } {
  const secs = Math.max(0, Math.min(OFFLINE_CAP_H * 3600, (now - g.savedAt) / 1000));
  if (secs < 60 || g.trains.length === 0) return { secs, money: 0 };
  const money = Math.round(g.rate * secs * OFFLINE_SHARE);
  g.money += money; g.stats.earned += money;
  return { secs, money };
}

// ---------- goals and achievements ----------
export interface Goal { id: string; text: string; reward: number; done: (g: Game) => boolean; progress?: (g: Game) => [number, number] }
// only towns on land you own count, so a big town in a locked region doesn't finish a goal for you
const maxPop = (g: Game) => Math.max(0, ...g.places.filter(p => p.kind === 'town' && g.regions[regionOf(p.y)]).map(p => p.pop));
const del = (c: Cargo) => (g: Game) => g.stats.delivered[c];
const prog = (f: (g: Game) => number, n: number) => (g: Game): [number, number] => [Math.min(n, f(g)), n];
export const GOALS: Goal[] = [
  { id: 'line', text: 'Join two towns with a line: tap 🛤 Build, then two towns', reward: 1500, done: g => g.lines.length >= 1 },
  { id: 'train', text: 'Buy a train for your line', reward: 1500, done: g => g.trains.length >= 1 },
  { id: 'earn3k', text: 'Earn your first $3,000', reward: 2000, done: g => g.stats.earned >= 3000, progress: prog(g => g.stats.earned, 3000) },
  { id: 'grain', text: 'Carry 100 grain from a farm to a mill', reward: 3000, done: g => g.stats.delivered.grain >= 100, progress: prog(del('grain'), 100) },
  { id: 'food', text: 'Bring 80 food from the mill to a town', reward: 4000, done: g => g.stats.delivered.food >= 80, progress: prog(del('food'), 80) },
  { id: 'lines3', text: 'Run 3 lines', reward: 5000, done: g => g.lines.length >= 3, progress: prog(g => g.lines.length, 3) },
  { id: 'rate1k', text: 'Earn $2,000 a minute', reward: 6000, done: g => perMinute(g) >= 2000, progress: prog(perMinute, 2000) },
  { id: 'diesel', text: 'Unlock diesel engines in the Shop', reward: 5000, done: g => g.tier >= 1 },
  { id: 'pop1k', text: 'Grow a town to 1,000 people', reward: 8000, done: g => maxPop(g) >= 1000, progress: prog(maxPop, 1000) },
  { id: 'trains5', text: 'Run 5 trains', reward: 8000, done: g => g.trains.length >= 5, progress: prog(g => g.trains.length, 5) },
  { id: 'loop', text: 'Add a passing loop so a line can run 2 trains', reward: 8000, done: g => g.lines.some(l => l.loops > 0) },
  { id: 'rate2500', text: 'Earn $3,500 a minute', reward: 10_000, done: g => perMinute(g) >= 3500, progress: prog(perMinute, 3500) },
  { id: 'wagons', text: 'Give a train 5 wagons', reward: 12_000, done: g => g.trains.some(t => t.wagons >= 5) },
  { id: 'iron', text: 'Buy the Iron Hills region', reward: 15_000, done: g => g.regions[1] },
  { id: 'ore1k', text: 'Deliver 600 ore to a steelworks', reward: 20_000, done: g => g.stats.delivered.ore >= 600, progress: prog(del('ore'), 600) },
  { id: 'trains8', text: 'Run 8 trains', reward: 20_000, done: g => g.trains.length >= 8, progress: prog(g => g.trains.length, 8) },
  { id: 'rate5k', text: 'Earn $5,000 a minute', reward: 30_000, done: g => perMinute(g) >= 5000, progress: prog(perMinute, 5000) },
  { id: 'pop2500', text: 'Grow a town to 2,500 people', reward: 40_000, done: g => maxPop(g) >= 2500, progress: prog(maxPop, 2500) },
  { id: 'electric', text: 'Unlock electric engines', reward: 50_000, done: g => g.tier >= 2 },
  { id: 'timber', text: 'Buy the Timberland region', reward: 80_000, done: g => g.regions[2] },
  { id: 'goods1k', text: 'Deliver 1,000 goods from a factory', reward: 120_000, done: g => g.stats.delivered.goods >= 1000, progress: prog(del('goods'), 1000) },
  { id: 'rate20k', text: 'Earn $20,000 a minute', reward: 150_000, done: g => perMinute(g) >= 20_000, progress: prog(perMinute, 20_000) },
  { id: 'trains16', text: 'Run 16 trains', reward: 200_000, done: g => g.trains.length >= 16, progress: prog(g => g.trains.length, 16) },
  { id: 'steel', text: 'Bring 2,000 steel to a factory', reward: 150_000, done: g => g.stats.delivered.steel >= 2000, progress: prog(del('steel'), 2000) },
  { id: 'bank1m', text: 'Have $1 million in the bank', reward: 100_000, done: g => g.money >= 1e6, progress: prog(g => g.money, 1e6) },
  { id: 'pop6k', text: 'Grow a town to 10,000 people', reward: 300_000, done: g => maxPop(g) >= 10_000, progress: prog(maxPop, 10_000) },
  { id: 'rate50k', text: 'Earn $50,000 a minute', reward: 300_000, done: g => perMinute(g) >= 50_000, progress: prog(perMinute, 50_000) },
  { id: 'trains30', text: 'Run 30 trains', reward: 400_000, done: g => g.trains.length >= 30, progress: prog(g => g.trains.length, 30) },
  { id: 'contracts4', text: 'Raise Better contracts to level 3 in the Shop', reward: 300_000, done: g => lvl(g, 'contracts') >= 3 },
  { id: 'bank3m', text: 'Have $3 million in the bank', reward: 0, done: g => g.money >= 3e6, progress: prog(g => g.money, 3e6) },
  { id: 'rate100k', text: 'Earn $100,000 a minute', reward: 2_000_000, done: g => perMinute(g) >= 100_000, progress: prog(perMinute, 100_000) },
  { id: 'coast', text: 'Buy the Capital Coast region', reward: 800_000, done: g => g.regions[3] },
  { id: 'express', text: 'Unlock Express engines', reward: 1_000_000, done: g => g.tier >= 3 },
  { id: 'pop50k', text: 'Grow a town to 20,000 people', reward: 3_000_000, done: g => maxPop(g) >= 20_000, progress: prog(maxPop, 20_000) },
  { id: 'trains60', text: 'Run 60 trains', reward: 5_000_000, done: g => g.trains.length >= 60, progress: prog(g => g.trains.length, 60) },
  { id: 'rate1m', text: 'Earn $1 million a minute', reward: 10_000_000, done: g => perMinute(g) >= 1e6, progress: prog(perMinute, 1e6) },
  { id: 'frontier', text: 'Buy the Frontier Lakes region', reward: 10_000_000, done: g => g.regions[4] },
  { id: 'fuel2k', text: 'Bring 2,000 fuel from a refinery to towns', reward: 15_000_000, done: g => g.stats.delivered.fuel >= 2000, progress: prog(del('fuel'), 2000) },
  { id: 'stone3k', text: 'Deliver 3,000 stone to towns', reward: 15_000_000, done: g => g.stats.delivered.stone >= 3000, progress: prog(del('stone'), 3000) },
  { id: 'signals', text: 'Buy block signals in the Shop', reward: 10_000_000, done: g => lvl(g, 'signals') >= 1 },
  { id: 'total500m', text: 'Earn $250 million in total', reward: 20_000_000, done: g => g.stats.earned >= 250e6, progress: prog(g => g.stats.earned, 250e6) },
  { id: 'trains100', text: 'Run 100 trains', reward: 30_000_000, done: g => g.trains.length >= 100, progress: prog(g => g.trains.length, 100) },
  { id: 'rate5m', text: 'Earn $3 million a minute', reward: 50_000_000, done: g => perMinute(g) >= 3e6, progress: prog(perMinute, 3e6) },
  { id: 'total1b', text: 'Earn $400 million in total: a true rail tycoon', reward: 0, done: g => g.stats.earned >= 400e6, progress: prog(g => g.stats.earned, 400e6) },
];

export interface Achievement { id: string; name: string; desc: string; done: (g: Game) => boolean }
const t5 = (n: number) => (g: Game) => g.trains.length >= n;
export const ACHIEVEMENTS: Achievement[] = [
  { id: 'first-line', name: 'Groundbreaking', desc: 'Build your first line', done: g => g.lines.length >= 1 },
  { id: 'first-train', name: 'All Aboard', desc: 'Buy your first train', done: t5(1) },
  { id: 'trains-5', name: 'Timetable', desc: 'Run 5 trains', done: t5(5) },
  { id: 'trains-15', name: 'Rush Hour', desc: 'Run 15 trains', done: t5(15) },
  { id: 'trains-30', name: 'Rail Empire', desc: 'Run 30 trains', done: t5(30) },
  { id: 'lines-10', name: 'Network', desc: 'Build 10 lines', done: g => g.lines.length >= 10 },
  { id: 'bridge', name: 'Over the River', desc: 'Build a bridge', done: g => g.stats.bridges >= 1 },
  { id: 'long', name: 'Long Haul', desc: 'Build a line 30 tiles long', done: g => g.stats.longest >= 30 },
  { id: 'loops-max', name: 'Double Track', desc: `Give a line ${MAX_LOOPS} passing loops`, done: g => g.lines.some(l => l.loops >= MAX_LOOPS) },
  { id: 'express', name: 'Full Steam Ahead', desc: 'Run an Express train', done: g => g.trains.some(t => t.tier === 3) },
  { id: 'wagons', name: 'Long Train', desc: 'Pull 10 wagons', done: g => g.trains.some(t => t.wagons >= 10) },
  { id: 'regions', name: 'Coast to Coast', desc: 'Own every region', done: g => g.regions.every(Boolean) },
  { id: 'all-cargo', name: 'Mixed Freight', desc: 'Deliver every kind of cargo', done: g => CARGOES.every(c => g.stats.delivered[c] >= 1) },
  { id: 'pax-10k', name: 'Commuter Belt', desc: 'Carry 10,000 passengers', done: g => g.stats.delivered.pax >= 10_000 },
  { id: 'steel-5k', name: 'Man of Steel', desc: 'Deliver 5,000 steel', done: g => g.stats.delivered.steel >= 5000 },
  { id: 'million', name: 'Millionaire', desc: 'Earn $1 million in total', done: g => g.stats.earned >= 1e6 },
  { id: 'billion', name: 'Tycoon', desc: 'Earn $1 billion in total', done: g => g.stats.earned >= 1e9 },
  { id: 'trips-1k', name: 'Clockwork', desc: 'Complete 1,000 trips', done: g => g.stats.trips >= 1000 },
  { id: 'city-10k', name: 'Metropolis', desc: 'Grow a town to 10,000 people', done: g => maxPop(g) >= 10_000 },
  { id: 'contracts', name: 'Silver Tongue', desc: 'Max out Better contracts', done: g => lvl(g, 'contracts') >= 6 },
  { id: 'fuel-1k', name: 'Oil Baron', desc: 'Deliver 1,000 fuel', done: g => g.stats.delivered.fuel >= 1000 },
  { id: 'stone-5k', name: 'Rock Solid', desc: 'Deliver 5,000 stone', done: g => g.stats.delivered.stone >= 5000 },
  { id: 'signals', name: 'Green Light', desc: 'Buy both levels of block signals', done: g => lvl(g, 'signals') >= 2 },
  { id: 'trains-100', name: 'Grand Central', desc: 'Run 100 trains', done: t5(100) },
];

/** Check goals and achievements; returns what was just completed (rewards are paid). */
export function checkProgress(g: Game): { goals: Goal[]; ach: Achievement[] } {
  // any goal already met pays out now, even if an earlier one is still open, so nothing you've done waits behind a slow goal
  const goals: Goal[] = [];
  for (const q of GOALS) if (!g.goalsDone.includes(q.id) && q.done(g)) { g.money += q.reward; g.goalsDone.push(q.id); goals.push(q); }
  g.goal = GOALS.findIndex(q => !g.goalsDone.includes(q.id));
  if (g.goal < 0) g.goal = GOALS.length;
  const ach: Achievement[] = [];
  for (const a of ACHIEVEMENTS) if (!g.ach.includes(a.id) && a.done(g)) { g.ach.push(a.id); ach.push(a); }
  return { goals, ach };
}

// ---------- save ----------
export const SAVE_KEY = 'rail-tycoon.save';
export function serialize(g: Game, now = Date.now()) { g.savedAt = now; return JSON.stringify(g); }
const V1_GOALS = ['line', 'train', 'earn3k', 'grain', 'food', 'lines3', 'rate1k', 'diesel', 'pop1k', 'loop', 'iron', 'ore1k', 'trains8', 'rate5k', 'pop2500', 'electric', 'timber', 'goods1k', 'rate20k', 'trains16', 'pop6k', 'coast', 'express', 'rate100k', 'capital', 'total100m'];
export function deserialize(s: string): Game | null {
  try {
    const g = JSON.parse(s) as Game;
    if (!g || g.v !== 1 || !Array.isArray(g.terrain)) return null;
    // fields added after v1 get defaults here
    g.up ??= {}; g.ach ??= []; g.stats.delivered ??= {} as Game['stats']['delivered'];
    for (const c of CARGOES) g.stats.delivered[c] ??= 0;
    g.stats.bestRate ??= 0; g.stats.longest ??= 0; g.stats.bridges ??= 0;
    // v1 saves kept only how many goals were done, in the first goal order
    g.goalsDone ??= V1_GOALS.slice(0, g.goal);
    g.goal = GOALS.findIndex(q => !g.goalsDone.includes(q.id));
    if (g.goal < 0) g.goal = GOALS.length;
    extendMap(g); // v1 maps gain the Frontier Lakes band
    return g;
  } catch { return null; }
}

// ---------- number formatting ----------
export function money(n: number): string {
  const neg = n < 0; n = Math.abs(n);
  const units = [[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'k']] as const;
  let s = '';
  if (n < 10_000) s = Math.round(n).toLocaleString('en-US');
  else for (const [v, u] of units) if (n >= v) { const x = n / v; s = (x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2)) + u; break; }
  return (neg ? '-$' : '$') + s;
}
export function count(n: number): string { return n < 10_000 ? Math.round(n).toLocaleString('en-US') : money(n).replace('$', ''); }
export function duration(secs: number): string {
  const h = Math.floor(secs / 3600), m = Math.floor((secs % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m}m`;
}
