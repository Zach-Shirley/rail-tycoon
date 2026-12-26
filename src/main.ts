import './style.css';
import { type Kind, planEstimate, upgradeAll, upgradeAllCost, lineEstimate, callsAt, busyBonus, BUSY_STEP, BUSY_MAX,
  newGame, tick, checkProgress, planLine, buildLine, buyTrain, addWagon, upgradeTrain, upgradeCost, buyLoop, unlockTier, buyUpgrade, unlockRegion, nextRegion, sellTrain, offline,
  serialize, deserialize, SAVE_KEY, GOALS, ACHIEVEMENTS, UPGRADES, TIERS, REGIONS, REGION_COST, KIND, CARGO, MAX_LOOPS, OFFLINE_CAP_H,
  trainCost, wagonCost, loopCost, lineTrains, capacity, lineLen, catchment, accepts, output, servedBy, lvl, reach, regionOf, perMinute, money, count, duration, trainCap,
  affordableTier, REGION_BLURB, type Game, type Plan, type Endpoint, type Place, type Station, type Line, type Train, type Cargo,
} from './model';
import { View, TILE } from './render';
import { sfx, unlock, isMuted, setMuted, pauseAudio } from './audio';

const $ = (id: string) => document.getElementById(id)!;

// ---------- load ----------
const saved = () => { try { return localStorage.getItem(SAVE_KEY); } catch { return null; /* storage blocked: start fresh */ } };
let g: Game = deserialize(saved() ?? '') ?? newGame();
const fresh = g.time === 0;
const away = offline(g, Date.now());
const save = () => { try { localStorage.setItem(SAVE_KEY, serialize(g)); } catch { /* storage full or blocked: keep playing */ } };

const canvas = $('map') as HTMLCanvasElement;
const view = new View(canvas, g);
const resize = () => { view.resize(window.innerWidth, window.innerHeight); };
window.addEventListener('resize', resize);
resize();
view.frame(fresh ? 0 : Math.max(0, g.regions.lastIndexOf(true)));

let paused = false;
let mode: 'none' | 'build' = 'none';
let pickA: Endpoint | null = null;
let plan: Plan | null = null;

// ---------- small UI helpers ----------
let toastTimer = 0;
function toast(html: string, ms = 2000) {
  const t = $('toast'); t.innerHTML = html; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = window.setTimeout(() => t.classList.remove('show'), ms);
}
function hint(html: string) { const h = $('hint'); h.innerHTML = html; h.classList.toggle('show', !!html); }
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const dot = (c: Cargo) => `<span class="dot" style="background:${CARGO[c].color}"></span>`;
const btn = (act: string, label: string, ok = true, alt = false) => `<button type="button" class="btn${alt ? ' alt' : ''}" data-act="${act}" ${ok ? '' : 'disabled'}>${label}</button>`;
const chipTurn = new Map<string, number>();
const stationOf = (id: number) => g.stations.find(s => s.id === id)!;
const lineName = (l: Line) => `${stationOf(l.a).name} ⇄ ${stationOf(l.b).name}`;

// sheets
let sheetRender: (() => string) | null = null;
let sheetKey = '';
function openSheet(key: string, render: () => string) {
  sheetKey = key; sheetRender = render;
  $('sheet').hidden = false; $('sheet-body').innerHTML = render();
  document.querySelectorAll('.bar button').forEach(b => b.classList.toggle('on', (b as HTMLElement).dataset.tab === key));
}
function refreshSheet() { if (sheetRender && !$('sheet').hidden) { const y = $('sheet').scrollTop; $('sheet-body').innerHTML = sheetRender(); $('sheet').scrollTop = y; } }
function closeSheet() {
  $('sheet').hidden = true; sheetRender = null; sheetKey = '';
  view.selected = null;
  document.querySelectorAll('.bar button').forEach(b => b.classList.remove('on'));
  if (mode === 'build') endBuild();
}
$('sheet-close').addEventListener('click', () => { sfx.ui(); closeSheet(); });
$('hint').addEventListener('click', e => { if ((e.target as HTMLElement).closest('[data-hint="cancel"]')) { sfx.ui(); endBuild(); } });

// ---------- what a line would carry ----------
function placesNear(x: number, y: number): Place[] {
  const R = reach(g);
  return g.places.filter(p => Math.max(Math.abs(p.x - x), Math.abs(p.y - y)) <= R && g.regions[regionOf(p.y)]);
}
function flows(a: Place[], b: Place[]): string[] {
  const out: string[] = [];
  const one = (from: Place[], to: Place[], arrow: string) => {
    const takes = new Set(to.flatMap(p => KIND[p.kind].takes));
    for (const p of from) {
      const k = KIND[p.kind];
      if (k.makes && takes.has(k.makes) && !(k.makes === 'pax' && !to.some(q => q.kind === 'town' && !from.includes(q)))) out.push(`${dot(k.makes)}${CARGO[k.makes].name} ${arrow}`);
      const made = new Map<Cargo, string[]>();
      for (const [inp, m] of Object.entries(k.turns ?? {}) as [Cargo, Cargo][]) if (takes.has(m)) made.set(m, [...(made.get(m) ?? []), CARGO[inp].name.toLowerCase()]);
      for (const [m, ins] of made) out.push(`${dot(m)}${CARGO[m].name} ${arrow} <small>(once it gets ${ins.join(' or ')})</small>`);
    }
  };
  one(a, b, '→'); one(b, a, '←');
  return [...new Set(out)];
}

// ---------- build mode ----------
function startBuild() {
  mode = 'build'; pickA = null; plan = null; view.pick = null; view.plan = null;
  // keep the map clear: the build steps live in a slim hint, not a sheet
  $('sheet').hidden = true; sheetRender = null; sheetKey = 'build';
  document.querySelectorAll('.bar button').forEach(b => b.classList.toggle('on', (b as HTMLElement).dataset.tab === 'build'));
  pulseUseful();
  hint(FIRST);
}
const FIRST = 'Tap a town, farm or mine to start a line <button type="button" data-hint="cancel">Cancel</button>';
function endBuild() { if (sheetKey === 'build') { sheetKey = ''; document.querySelectorAll('.bar button').forEach(b => b.classList.remove('on')); }
  mode = 'none'; pickA = null; plan = null; view.pick = null; view.plan = null; view.pulse.clear(); hint(''); }
function pulseUseful() {
  view.pulse.clear();
  if (g.lines.length < 2) for (const p of g.places) if (p.kind === 'town' && regionOf(p.y) === 0) view.pulse.add(p.id);
}
function buildTap(target: { kind: string; id: number }) {
  const e: Endpoint | null = target.kind === 'station' ? { station: stationOf(target.id) } : target.kind === 'place' ? { place: g.places.find(p => p.id === target.id)! } : null;
  if (!e) return;
  const pos = e.station ?? e.place!;
  if (!g.regions[regionOf(pos.y)]) { sfx.no(); toast(`🔒 ${REGIONS[regionOf(pos.y)]} is locked. Buy it in the Shop.`); return; }
  if (!pickA) {
    pickA = e; view.pick = pos; sfx.ui();
    hint(`From <b>${esc((e.station ?? e.place!).name)}</b>. Now tap where it should go. <button type="button" data-hint="cancel">Cancel</button>`);
    return;
  }
  if ((pickA.station ?? pickA.place) === pos) { pickA = null; view.pick = null; hint(FIRST); return; }
  plan = planLine(g, pickA, e);
  view.plan = plan;
  if (!plan.ok) { sfx.no(); toast(plan.why!); return; }
  sfx.ui();
  const A = pickA, p = plan;
  const fl = flows(placesNear(p.a[0], p.a[1]), placesNear(p.b[0], p.b[1]));
  const nameA = esc(p.nameA ?? ''), nameB = esc(p.nameB ?? '');
  openSheet('build', () => `<h2>${nameA} ⇄ ${nameB}</h2>
    <p>${p.path.length - 1} tiles of track${p.bridges ? `, ${p.bridges} bridge tile${p.bridges > 1 ? 's' : ''}` : ''}${p.newA || p.newB ? `, ${(p.newA ? 1 : 0) + (p.newB ? 1 : 0)} new station${p.newA && p.newB ? 's' : ''}` : ''}.</p>
    <h3>It will carry</h3>${fl.length ? `<div>${fl.map(f => `<div class="chip" style="display:inline-block;margin:2px">${f}</div>`).join('')}</div><p>With one ${TIERS[affordableTier(g)].name} train, about <b>+${money(0.85 * planEstimate(g, p, affordableTier(g)))}/min</b>.</p>` : '<p>Nothing yet: neither end makes what the other end takes. Try joining a farm to a mill, a mine to a steelworks, or two towns.</p>'}
    <p>Track: grass $120 a tile, forest $200, hills $450, bridges $1,600; stations $1,500. Track you already own is free.</p>
    <div class="row" style="margin-top:10px"><div class="grow"><b>${money(p.cost)}</b><small>You have ${money(g.money)}</small></div>${btn('cancel-plan', 'Cancel', true, true)}${btn('build-plan', 'Build line', g.money >= p.cost)}</div>`);
  hint('');
}

// ---------- sheets for things on the map ----------
function stationSheet(s: Station) {
  return () => {
    const here = catchment(g, s), acc = [...accepts(g, s)];
    const lines = g.lines.filter(l => l.a === s.id || l.b === s.id);
    const stock = (Object.entries(s.stock) as [Cargo, number][]).filter(([, n]) => n >= 1);
    return `<h2>🚉 ${esc(s.name)}</h2>
      <p>Serves ${here.length ? here.map(p => esc(p.name)).join(', ') : 'nothing nearby'}.</p>
      <h3>Waiting</h3>${stock.length ? `<div class="chips">${stock.map(([c, n]) => `<span class="chip">${dot(c)}${CARGO[c].name} ${count(n)}</span>`).join('')}</div>` : '<p>Nothing waiting.</p>'}
      <h3>Takes</h3><div class="chips">${acc.length ? acc.map(c => `<span class="chip">${dot(c)}${CARGO[c].name}</span>`).join('') : '<span class="chip">Nothing</span>'}</div>
      <h3>Lines</h3>${lines.map(lineRow).join('') || '<p>No lines yet.</p>'}`;
  };
}
function placeSheet(p: Place) {
  return () => {
    const k = KIND[p.kind];
    const served = servedBy(g, p);
    const locked = !g.regions[regionOf(p.y)];
    // busy stations draw more trade, so show the real figure and why
    const calls = callsAt(g);
    const boost = served.length ? served.reduce((a, s) => a + busyBonus(calls.get(s.id) ?? 0), 0) / served.length : 1;
    const why = [p.kind !== 'town' && p.level > 1.01 ? `well used ×${p.level.toFixed(2)}` : '', boost > 1.01 ? `busy station ×${boost.toFixed(2)}` : ''].filter(Boolean).join(', ');
    const makes = k.makes ? `<b>${count(output(g, p) * boost)}</b> ${CARGO[k.makes].name.toLowerCase()} a minute${why ? ` (${why})` : ''}` : '';
    const turns = Object.entries(k.turns ?? {}).map(([a, b]) => `${dot(a as Cargo)}${CARGO[a as Cargo].name} → ${dot(b as Cargo)}${CARGO[b as Cargo].name}`).join(', ');
    // where what it makes should go, so a pile of steel at a steelworks says "to a factory"
    const outs = [...new Set([k.makes, ...Object.values(k.turns ?? {})].filter(Boolean) as Cargo[])];
    // and if the only taker is still in a locked region, say where, so an ore line's slow start makes sense
    const where = (q: Kind) => {
      if (q === 'town' || g.places.some(x => x.kind === q && g.regions[regionOf(x.y)])) return '';
      const first = g.places.filter(x => x.kind === q).sort((a, b) => a.y - b.y)[0];
      return first ? ` (the first is in ${REGIONS[regionOf(first.y)]}, still locked)` : '';
    };
    const goes = outs.map(c => { const to = (Object.keys(KIND) as Kind[]).filter(q => KIND[q].takes.includes(c)).map(q => (q === 'town' ? 'towns' : `a ${KIND[q].name.toLowerCase()}`) + where(q)); return to.length ? `${dot(c)}${CARGO[c].name} goes to ${to.join(' or ')}.` : ''; }).filter(Boolean).join(' ');
    // what is piled up at its stations, waiting for a train
    const waiting = outs.map(c => [c, served.reduce((a, st) => a + (st.stock[c] ?? 0), 0)] as const).filter(([, n]) => n >= 1).map(([c, n]) => `${dot(c)}${count(n)} ${CARGO[c].name.toLowerCase()}`).join(', ');
    return `<h2>${p.kind === 'town' ? '🏘' : '🏭'} ${esc(p.name)}</h2>
      ${p.kind === 'town' ? `<p><b>${count(p.pop)}</b> people. Towns grow when trains bring passengers, food and goods.</p>` : `<p>${k.name}.</p>`}
      ${makes ? `<p>Makes ${k.makes ? dot(k.makes) : ''}${makes}.</p>` : ''}${turns ? `<p>Turns ${turns}.</p>` : ''}${goes && p.kind !== 'town' ? `<p>${goes}</p>` : ''}${waiting && p.kind !== 'town' ? `<p>Waiting at its station: ${waiting}.</p>` : ''}
      ${k.takes.length ? `<h3>Takes</h3><div class="chips">${k.takes.map(c => `<span class="chip">${dot(c)}${CARGO[c].name}</span>`).join('')}</div>` : ''}
      <h3>Service</h3><p>${locked ? `🔒 In ${REGIONS[regionOf(p.y)]}, still locked.` : served.length ? `Served by ${served.length > 1 ? 'stations' : 'the station'} ${served.map(s => `<b>${esc(s.name)}</b>`).join(', ')}.` : 'No station yet. Tap 🛤 Build to join it to the network.'}</p>`;
  };
}
function trainSheet(t: Train) {
  return () => {
    const l = g.lines.find(q => q.id === t.line)!;
    const tier = TIERS[t.tier], next = TIERS[t.tier + 1];
    const load = (Object.entries(t.load) as [Cargo, number][]).filter(([, n]) => n >= 1);
    return `<h2>🚆 ${tier.name} train</h2><p>${esc(lineName(l))}</p>
      <div class="chips"><span class="chip">${tier.speed} tiles/s</span><span class="chip">${t.wagons} wagons · ${trainCap(t)} cargo</span><span class="chip">Earned ${money(t.earned)}</span></div>
      <h3>Carrying</h3><p>${load.length ? load.map(([c, n]) => `${dot(c)}${count(n)} ${CARGO[c].name.toLowerCase()}`).join(', ') : t.wait > 0 ? 'Loading at the station…' : 'Running empty.'}</p>
      <div class="row"><div class="grow"><b>Add a wagon</b><small>+30 cargo. Up to ${tier.maxWagons} for ${tier.name}.</small></div>${btn(`wagon:${t.id}`, money(wagonCost(t.tier)), t.wagons < tier.maxWagons && g.money >= wagonCost(t.tier))}</div>
      ${next ? `<div class="row"><div class="grow"><b>Upgrade to ${next.name}</b><small>${t.tier + 1 > g.tier ? `Unlock ${next.name} in the Shop first.` : `${next.speed} tiles/s, up to ${next.maxWagons} wagons.`}</small></div>${btn(`upgrade:${t.id}`, money(upgradeCost(t)), t.tier + 1 <= g.tier && g.money >= upgradeCost(t))}</div>` : ''}
      <div class="row"><div class="grow"><b>Sell</b><small>Get back 40% of what it cost.</small></div>${btn(`sell:${t.id}`, money(Math.round(trainCost(t.tier, t.wagons) * 0.4)), true, true)}</div>`;
  };
}
function lineRow(l: Line) {
  const ts = lineTrains(g, l), cap = capacity(l, g);
  const tier = affordableTier(g), tc = trainCost(tier);
  // each train is a chip: tap it to add wagons, upgrade or sell
  // alike trains share one chip ("Express 10w ×4"), so a busy line stays one short row
  const groups = new Map<string, Train[]>();
  for (const t of ts) { const k = `${t.tier}-${t.wagons}`; groups.set(k, [...(groups.get(k) ?? []), t]); }
  const chips = [...groups.values()].map(list => { const t = list[0]; return `<button type="button" class="chip tchip" data-act="pick-train:${list.map(q => q.id).join('.')}" style="border-left:4px solid ${TIERS[t.tier].color}">🚆 ${TIERS[t.tier].name} ${t.wagons}w${list.length > 1 ? ` ×${list.length}` : ''}</button>`; }).join('');
  // this line's own pull: what its trains add at its stations (a busier line sharing a station can lift it further)
  const trade = busyBonus(ts.length);
  // preview: roughly what one more train adds, before you pay for it
  const canGrow = ts.length < cap || l.loops < MAX_LOOPS;
  const gain = canGrow ? 0.85 * (lineEstimate(g, l, [...ts, { tier, wagons: 2 }]) - lineEstimate(g, l, ts)) : 0;
  const preview = canGrow ? ` · ${ts.length < cap ? 'next train' : 'a loop and a train'} about <b>+${money(Math.max(0, gain))}/min</b>` : '';
  return `<div class="row"><div class="grow" data-act="focus:${l.id}"><b>${esc(lineName(l))}</b><small>${lineLen(l)} tiles · ${ts.length}/${cap} trains${trade > 1.01 ? ` · trade ×${trade.toFixed(2)}` : ''}${preview}${l.loops ? ` · ${l.loops} loop${l.loops > 1 ? 's' : ''}` : ''}${ts.length ? ` · earned ${money(lineEarned(l))}` : ''}</small>${chips ? `<div class="chips">${chips}</div>` : ''}</div>
    ${ts.length < cap ? btn(`train:${l.id}`, `+ ${TIERS[tier].name} ${money(tc)}`, g.money >= tc) : l.loops < MAX_LOOPS ? btn(`loop:${l.id}`, `+ Loop ${money(loopCost(lineLen(l), l.loops))}`, g.money >= loopCost(lineLen(l), l.loops)) : lvl(g, 'signals') < 2 ? '<span class="chip">Full: signals in 🛒 fit more</span>' : '<span class="chip">Full</span>'}</div>`;
}
const lineEarned = (l: Line) => lineTrains(g, l).reduce((a, t) => a + t.earned, 0);
function linesSheet() {
  const per = 1 + lvl(g, 'signals');
  // one tap to bring every older engine up to date, busiest lines first, as far as the money goes
  const old = upgradeAllCost(g);
  const upAll = old.trains ? `<div class="row"><div class="grow"><b>Upgrade older trains to ${TIERS[g.tier].name}</b><small>${old.trains} train${old.trains > 1 ? 's' : ''} · ${money(old.cost)} for all. Busiest lines first, as far as your money goes.</small></div>${btn('upgrade-all', 'Upgrade', g.money >= Math.min(...g.trains.filter(t => t.tier < g.tier).map(upgradeCost)))}</div>` : '';
  const pick = g.tier > 0 ? `<div class="chips" style="margin:6px 0">New trains: ${[-1, ...TIERS.slice(0, g.tier + 1).map((_, i) => i)].map(i => `<button type="button" class="chip tchip${(g.buyTier ?? -1) === i ? ' on' : ''}" data-act="buy-tier:${i}">${i < 0 ? 'Best I can afford' : TIERS[i].name}</button>`).join('')}</div>` : '';
  return `<h2>Lines</h2><p>A line runs one train. Each <b>passing loop</b> fits ${per === 1 ? 'one more train' : `${per} more trains (block signals)`}, up to ${MAX_LOOPS} loops; each loop costs twice the last. Busy lines draw trade: every extra train on a line makes the places at its stations send ${Math.round(BUSY_STEP * 100)}% more, up to ×${BUSY_MAX} once block signals let a line run 7 trains. Busiest lines first.</p>${pick}${upAll}
    ${[...g.lines].sort((a, b) => lineEarned(b) - lineEarned(a)).map(lineRow).join('') || '<p>No lines yet. Tap 🛤 Build to lay your first track.</p>'}`;
}
function shopSheet() {
  const nt = TIERS[g.tier + 1], nr = nextRegion(g);
  const ups = UPGRADES.map(u => { const l = lvl(g, u.id); const c = l < u.max ? u.cost(l) : 0;
    return `<div class="row"><div class="grow"><b>${u.name} ${l ? `<small style="display:inline">· level ${l}/${u.max}</small>` : ''}</b><small>${u.desc}</small></div>${l < u.max ? btn(`up:${u.id}`, money(c), g.money >= c) : '<span class="chip">Maxed</span>'}</div>`; }).join('');
  return `<h2>Shop</h2>
    <h3>Engines</h3>${nt ? `<div class="row"><div class="grow"><b>Unlock ${nt.name}</b><small>${nt.speed} tiles/s (now ${TIERS[g.tier].speed}), up to ${nt.maxWagons} wagons. New trains use it; old ones can upgrade.</small></div>${btn('tier', money(nt.unlock), g.money >= nt.unlock)}</div>` : `<p>You have every engine, up to ${TIERS[g.tier].name}.</p>`}
    <h3>Land</h3>${nr !== null ? `<div class="row"><div class="grow"><b>Buy ${REGIONS[nr]}</b><small>${REGION_BLURB[nr]}.</small></div>${btn('region', money(REGION_COST[nr]), g.money >= REGION_COST[nr])}</div>` : '<p>You own the whole map.</p>'}
    <h3>Upgrades</h3>${ups}`;
}
function goalsSheet() {
  const got = g.ach.length;
  const done = (i: number) => g.goalsDone.includes(GOALS[i].id);
  return `<h2>Goals · ${g.goalsDone.filter(id => GOALS.some(q => q.id === id)).length}/${GOALS.length}</h2><ol class="goals-list">${GOALS.map((q, i) => `<li class="${done(i) ? 'done' : i === g.goal ? 'now' : ''}">${done(i) ? '✓ ' : ''}${q.text}${q.reward && !done(i) ? ` <small>(+${money(q.reward)})</small>` : ''}</li>`).filter((_, i) => i < g.goal + 3 || done(i)).join('')}</ol>
    ${GOALS.filter((_, i) => i >= g.goal + 3 && !done(i)).length ? `<p>${GOALS.filter((_, i) => i >= g.goal + 3 && !done(i)).length} more goals after these.</p>` : ''}
    <h3>Achievements · ${got}/${ACHIEVEMENTS.length}</h3><div class="ach">${ACHIEVEMENTS.map(a => `<div class="${g.ach.includes(a.id) ? 'got' : ''}"><b>${g.ach.includes(a.id) ? '🏅 ' : ''}${a.name}</b>${a.desc}</div>`).join('')}</div>
    <h3>Your railway</h3><div class="chips"><span class="chip">${count(g.stats.trips)} trips</span><span class="chip">Earned ${money(g.stats.earned)}</span><span class="chip">Best ${money(g.stats.bestRate)}/min</span><span class="chip">Played ${duration(g.time)}</span></div>
    <p style="margin-top:14px"><button type="button" class="btn alt" data-act="reset">Start a new map</button></p>`;
}

// ---------- actions ----------
$('sheet').addEventListener('click', e => {
  const el = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
  if (!el || (el as HTMLButtonElement).disabled) return;
  unlock();
  const [act, arg] = el.dataset.act!.split(':');
  const id = Number(arg);
  const ok = (good: boolean, msg?: string) => { if (good) { sfx.ui(); if (msg) toast(msg); } else sfx.no(); };
  if (act === 'build-plan' && plan?.ok) {
    const l = buildLine(g, plan);
    if (!l) return ok(false);
    sfx.build(); view.dirty = true;
    endBuild();
    openSheet('lines', () => `<h2>Line built!</h2><p>${esc(lineName(l))}, ${lineLen(l)} tiles. ${lineTrains(g, l).length ? 'Its train is running. A passing loop lets it run another.' : 'Now give it a train.'}</p>${lineRow(l)}<p style="margin-top:12px">${btn('build-more', '🛤 Build another line', true, true)}</p>`);
    progress();
  } else if (act === 'cancel-plan') { sfx.ui(); startBuild(); }
  else if (act === 'build-more') { sfx.ui(); startBuild(); }
  else if (act === 'train') { const l = g.lines.find(q => q.id === id)!; const t = buyTrain(g, l, affordableTier(g)); if (t) { sfx.whistle(); toast(g.trains.length <= 2 ? '🚆 Train bought! Tap a train to add wagons or upgrade it.' : `🚆 New ${TIERS[t.tier].name} train on ${esc(lineName(l))}`); } else sfx.no(); }
  else if (act === 'loop') ok(buyLoop(g, g.lines.find(q => q.id === id)!), 'Passing loop built: one more train fits');
  else if (act === 'wagon') ok(addWagon(g, g.trains.find(q => q.id === id)!));
  else if (act === 'upgrade-all') { const n = upgradeAll(g); ok(n > 0, `${n} engine upgrade${n > 1 ? 's' : ''} done`); }
  else if (act === 'upgrade') ok(upgradeTrain(g, g.trains.find(q => q.id === id)!), 'Engine upgraded');
  else if (act === 'sell') { const t = g.trains.find(q => q.id === id); if (t) { sellTrain(g, t); sfx.ui(); save(); closeSheet(); return; } }
  else if (act === 'tier') ok(unlockTier(g), `${TIERS[g.tier].name} engines unlocked!`);
  else if (act === 'region') { const r = nextRegion(g); if (unlockRegion(g)) { sfx.goal(); view.dirty = true; toast(`🗺 ${REGIONS[r!]} is yours!`); save(); closeSheet(); view.frame(r!); return; } sfx.no(); }
  else if (act === 'up') ok(buyUpgrade(g, arg), 'Upgrade bought');
  else if (act === 'buy-tier') { g.buyTier = id < 0 ? undefined : id; sfx.ui(); }
  else if (act === 'pick-train') {
    // a chip for several alike trains opens the next one each tap
    const ids = arg.split('.').map(Number), key = arg;
    const n = (chipTurn.get(key) ?? -1) + 1; chipTurn.set(key, n);
    const tid = ids[n % ids.length];
    const t = g.trains.find(q => q.id === tid);
    if (t) { sfx.ui(); centerOn(view.trainPos(t)); view.selected = { kind: 'train', id: tid }; if (ids.length > 1) toast(`Train ${(n % ids.length) + 1} of ${ids.length}`, 1200); openSheet('thing', trainSheet(t)); }
    return;
  }
  else if (act === 'focus') { const l = g.lines.find(q => q.id === id)!; const m = l.path[Math.floor(l.path.length / 2)]; view.cam.x = (m[0] + 0.5) * TILE; view.cam.y = (m[1] + 0.5) * TILE; view.clampCam(); sfx.ui(); }
  else if (act === 'reset') {
    showModal(`<h2>Start a new map?</h2><p>Your railway, money and goals start over. Achievements are lost too.</p>
      <div style="display:flex;gap:8px"><button type="button" class="btn alt wide" data-m="no">Keep playing</button><button type="button" class="btn wide" data-m="yes" style="background:#c94f3d;box-shadow:0 3px 0 #8f3125">New map</button></div>`, m => {
      if (m !== 'yes') return;
      g = newGame(); view.g = g; view.dirty = true; view.frame(0); save(); closeSheet(); updateHud(true);
    });
    return;
  }
  progress();
  save(); // a purchase is never lost to a closed tab
  refreshSheet();
  updateHud(true);
});

document.querySelectorAll<HTMLButtonElement>('.bar button').forEach(b => b.addEventListener('click', () => {
  unlock(); sfx.ui();
  const tab = b.dataset.tab!;
  // tapping Build again keeps you building (Cancel is in the hint); other tabs toggle their sheet
  if (tab === 'build' && mode === 'build') return;
  if (sheetKey === tab && !$('sheet').hidden) { closeSheet(); endBuild(); return; }
  endBuild();
  view.selected = null;
  if (tab === 'build') startBuild();
  if (tab === 'lines') openSheet('lines', linesSheet);
  if (tab === 'shop') openSheet('shop', shopSheet);
  if (tab === 'goals') openSheet('goals', goalsSheet);
}));
$('goal').addEventListener('click', () => { unlock(); sfx.ui(); endBuild(); openSheet('goals', goalsSheet); });

// modal
let modalCb: ((m: string) => void) | null = null;
function showModal(html: string, cb?: (m: string) => void) { $('modal-body').innerHTML = html; $('modal').hidden = false; modalCb = cb ?? null; }
$('modal').addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest('[data-m]') as HTMLElement | null;
  if (!b) return;
  unlock(); sfx.ui(); $('modal').hidden = true; modalCb?.(b.dataset.m!); modalCb = null;
});

// pause and mute
const syncMute = () => { $('mute').textContent = isMuted() ? '🔇' : '🔊'; $('mute').setAttribute('aria-label', isMuted() ? 'Unmute' : 'Mute'); };
$('mute').addEventListener('click', () => { unlock(); setMuted(!isMuted()); syncMute(); sfx.ui(); });
syncMute();
const badge = document.createElement('div'); badge.className = 'paused-badge'; badge.textContent = '⏸ Paused'; badge.hidden = true; document.body.appendChild(badge);
function setPaused(p: boolean) { paused = p; badge.hidden = !p; $('pause').textContent = p ? '▶' : '⏸'; $('pause').setAttribute('aria-label', p ? 'Resume' : 'Pause'); }
$('pause').addEventListener('click', () => { unlock(); sfx.ui(); setPaused(!paused); });

// ---------- map input: drag to pan, pinch or wheel to zoom, tap to select ----------
const pts = new Map<number, { x: number; y: number }>();
let downAt: { x: number; y: number; t: number } | null = null;
let moved = 0, pinch0 = 0, z0 = 1;
canvas.addEventListener('pointerdown', e => {
  unlock();
  canvas.setPointerCapture(e.pointerId);
  // a primary pointer means no other finger is down: forget any pointer whose "up" we missed, or this tap would read as a pinch
  if (e.isPrimary) pts.clear();
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pts.size === 1) { downAt = { x: e.clientX, y: e.clientY, t: performance.now() }; moved = 0; }
  if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = Math.hypot(a.x - b.x, a.y - b.y); z0 = view.cam.z; moved = 99; }
});
canvas.addEventListener('pointermove', e => {
  const p = pts.get(e.pointerId); if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX; p.y = e.clientY;
  if (pts.size === 1) { moved += Math.abs(dx) + Math.abs(dy); view.cam.x -= dx / view.cam.z; view.cam.y -= dy / view.cam.z; view.clampCam(); }
  else if (pts.size === 2) { const [a, b] = [...pts.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, (z0 * d) / pinch0 / view.cam.z); }
});
const up = (e: PointerEvent) => {
  if (!pts.has(e.pointerId)) return;
  pts.delete(e.pointerId);
  if (pts.size === 0 && downAt && moved < 10) tap(e.clientX, e.clientY);
  if (pts.size === 0) downAt = null;
};
canvas.addEventListener('pointerup', up);
canvas.addEventListener('pointercancel', e => { pts.delete(e.pointerId); downAt = null; });
canvas.addEventListener('lostpointercapture', e => { if (pts.has(e.pointerId)) up(e); });
canvas.addEventListener('wheel', e => { e.preventDefault(); zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
function zoomAt(sx: number, sy: number, f: number) {
  const before = view.toWorld(sx, sy);
  // never zoom out past the point where the map's width fills the screen
  view.cam.z = Math.max(Math.max(0.45, (view.w / (g.w * TILE)) * 0.95), Math.min(3, view.cam.z * f));
  const after = view.toWorld(sx, sy);
  view.cam.x += before.x - after.x; view.cam.y += before.y - after.y;
  view.clampCam();
}
/** Move the camera so a world point sits in the part of the map the open sheet leaves visible. */
function centerOn(w: { x: number; y: number } | null) {
  if (!w) return;
  const desk = window.innerWidth >= 900;
  view.cam.x = w.x + (desk ? 200 / view.cam.z : 0);
  view.cam.y = w.y + (desk ? 0 : window.innerHeight * 0.22 / view.cam.z);
  view.clampCam();
}
function tap(sx: number, sy: number) {
  const hit = view.hit(sx, sy);
  if (mode === 'build') { if (hit) buildTap(hit); return; }
  if (!hit) { if (!$('sheet').hidden && sheetKey === 'thing') closeSheet(); return; }
  sfx.ui();
  view.selected = hit;
  if (hit.kind === 'station') openSheet('thing', stationSheet(stationOf(hit.id)));
  if (hit.kind === 'place') openSheet('thing', placeSheet(g.places.find(p => p.id === hit.id)!));
  if (hit.kind === 'train') openSheet('thing', trainSheet(g.trains.find(t => t.id === hit.id)!));
}

// keyboard: Space pauses, B builds, Esc closes
window.addEventListener('keydown', e => {
  if (e.key === ' ' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); setPaused(!paused); }
  if (e.key === 'Escape') { if (!$('modal').hidden) return; closeSheet(); }
  if (e.key === 'b' || e.key === 'B') { if (mode !== 'build') startBuild(); }
});

// ---------- progress, HUD ----------
function progress() {
  const r = checkProgress(g);
  for (const q of r.goals) { sfx.goal(); toast(`🎯 Goal done: ${q.text.split(':')[0]}${q.reward ? ` · +${money(q.reward)}` : ''}`, 2600); $('goal').classList.remove('flash'); void $('goal').offsetWidth; $('goal').classList.add('flash'); }
  for (const a of r.ach) setTimeout(() => toast(`🏅 Achievement: <b>${a.name}</b>`, 2200), r.goals.length ? 2400 : 0);
  if (r.goals.length || r.ach.length) save();
  // nudge the first steps
  $('tab-build').classList.toggle('ping', g.lines.length === 0 && mode !== 'build');
}
let hudT = 0;
function updateHud(force = false) {
  hudT -= 1;
  if (!force && hudT > 0) return;
  hudT = 15;
  $('money').textContent = money(g.money);
  $('rate').textContent = `${money(perMinute(g))}/min`;
  const q = GOALS[g.goal];
  const pr = q?.progress?.(g);
  // counts for things like trains and grain; money goals have the bar alone (their text already names the sum)
  const showCount = pr && q && !/\$/.test(q.text);
  $('goal-text').textContent = q ? `🎯 ${q.text}${showCount ? ` (${count(pr![0])}/${count(pr![1])})` : ''}` : '🏆 Every goal done. Keep growing your empire!';
  ($('goal-bar') as HTMLElement).style.width = q ? `${pr ? Math.round((pr[0] / pr[1]) * 100) : 0}%` : '100%';
  if (sheetKey === 'lines' || sheetKey === 'shop' || sheetKey === 'thing') refreshSheet();
}

// ---------- loop ----------
let last = performance.now(), acc = 0, saveT = 0;
function frame(now: number) {
  const dt = Math.min(0.25, (now - last) / 1000);
  last = now;
  if (!paused && $('modal').hidden) {
    acc += dt;
    let steps = 0;
    while (acc >= 0.1 && steps < 30) {
      const ev = tick(g, 0.1);
      for (const d of ev.deliveries) { if (d.pay >= 1) { view.float(d.station, `+${money(d.pay)}`, CARGO[d.cargo].color === '#f2c14e' ? '#2e7d32' : '#2e7d32'); sfx.coin(d.pay > 5000); } }
      acc -= 0.1; steps++;
    }
    if (steps) progress();
  }
  view.draw(dt);
  updateHud();
  saveT += dt;
  if (saveT > 5) { saveT = 0; save(); }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

document.addEventListener('visibilitychange', () => {
  pauseAudio(document.hidden);
  if (document.hidden) save();
  else {
    // came back: credit the time away like a fresh visit
    const r = offline(g, Date.now());
    if (r.money > 0) welcomeBack(r.secs, r.money);
    last = performance.now(); acc = 0;
  }
});
window.addEventListener('pagehide', save);

function welcomeBack(secs: number, m: number) {
  showModal(`<h2>Welcome back!</h2><p>You were away ${duration(secs)}${secs >= OFFLINE_CAP_H * 3600 - 1 ? ` (trains earn for up to ${OFFLINE_CAP_H} hours)` : ''}. Your trains kept working and earned half their usual pay while you were gone.</p>
    <div class="big">+${money(m)}</div><button type="button" class="btn wide" data-m="ok">Collect</button>`);
  sfx.coin(true);
}
if (away.money > 0) welcomeBack(away.secs, away.money);
if (fresh) setTimeout(() => toast('🚂 Welcome, tycoon! Join two towns with track to start earning.', 4200), 400);
progress();
updateHud(true);

// service worker (relative so it works under any base path)
if ('serviceWorker' in navigator && import.meta.env.PROD) window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));

// test hook
(window as unknown as { __rt: unknown }).__rt = {
  get g() { return g; }, view, planLine, buildLine, buyTrain, tick, checkProgress, save,
  speed(secs: number) { for (let i = 0; i < secs * 10; i++) tick(g, 0.1); progress(); updateHud(true); },
  screenOf(x: number, y: number) { return view.toScreen((x + 0.5) * TILE, (y + 0.5) * TILE); },
};
