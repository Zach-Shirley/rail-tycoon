// Simulated player: a greedy bot plays the real rules at accelerated time and logs when each goal is reached.
// It measures the length of the arc (the brief asks for at least 3 hours of goals). Usage: npm run sim -- [seed] [hours]
import { newGame, tick, checkProgress, planLine, buildLine, buyTrain, addWagon, upgradeTrain, upgradeCost, upgradeAll, buyLoop, unlockTier, buyUpgrade, unlockRegion, nextRegion,
  GOALS, ACHIEVEMENTS, KIND, TIERS, UPGRADES, REGION_COST, trainCost, lineTrains, capacity, loopCost, lineLen, lvl, output, regionOf, money, duration, perMinute, MAX_LOOPS,
  type Game, type Place, type Cargo } from '../src/model';

export function botPlay(seed: number, hours: number, log = false) {
  const g = newGame(seed);
  const reached: { goal: number; t: number }[] = [];
  const linked = new Set<string>();
  const say = (s: string) => { if (log) console.log(`${duration(g.time).padStart(7)}  ${money(g.money).padStart(8)}  ${s}`); };
  // does an industry produce here? secondaries only once something feeds them
  const makes = (p: Place): Cargo | null => {
    const k = KIND[p.kind];
    if (k.makes) return k.makes;
    const fed = Object.keys(k.turns ?? {}).some(c => g.stats.delivered[c as Cargo] > 0 && g.lines.some(l => [l.a, l.b].some(id => { const s = g.stations.find(q => q.id === id)!; return Math.max(Math.abs(s.x - p.x), Math.abs(s.y - p.y)) <= 2; })));
    return fed ? Object.values(k.turns ?? {})[0]! : null;
  };
  const value = (a: Place, b: Place) => {
    let v = 0;
    for (const [s, t] of [[a, b], [b, a]] as const) {
      const c = makes(s);
      if (c && KIND[t.kind].takes.includes(c) && !(c === 'pax' && s === t)) v += (s.kind === 'town' ? output(g, s) : KIND[s.kind].takes.length ? 30 : output(g, s)) * (c === 'pax' ? 1 : 1.2);
      // feeding a secondary is worth it for what it will make
      if (KIND[t.kind].turns && c && KIND[t.kind].takes.includes(c)) v += 15;
    }
    return v;
  };
  let nextThink = 0;
  for (let step = 0; g.time < hours * 3600; step++) {
    tick(g, 1);
    for (const q of checkProgress(g).goals) { reached.push({ goal: GOALS.indexOf(q), t: g.time }); say(`GOAL ${GOALS.indexOf(q) + 1}: ${q.text}`); }
    if (g.goal >= GOALS.length) break;
    if (g.time < nextThink) continue;
    nextThink = g.time + 20;
    // 1. trains for lines that need them, loops when a line is full and busy
    for (const l of g.lines) {
      const ts = lineTrains(g, l);
      const sa = g.stations.find(s => s.id === l.a)!, sb = g.stations.find(s => s.id === l.b)!;
      const waiting = Math.max(...Object.values(sa.stock).map(Number), ...Object.values(sb.stock).map(Number), 0);
      if (!ts.length || (waiting > 200 && ts.length < capacity(l, g))) { if (buyTrain(g, l)) say(`train on line ${l.id} (${lineLen(l)} tiles)`); }
      else if (waiting > 250 && ts.length >= capacity(l, g) && l.loops < MAX_LOOPS && g.money > loopCost(lineLen(l), l.loops) * 1.5) { buyLoop(g, l); say(`loop on line ${l.id}`); }
      for (const t of ts) if (waiting > 150 && g.money > 20_000) addWagon(g, t);
    }
    // 2. upgrades, engines, regions, when comfortably affordable
    const r = nextRegion(g);
    if (r !== null && g.money >= REGION_COST[r]) { unlockRegion(g); say(`REGION ${r}`); continue; }
    if (g.tier + 1 < TIERS.length && g.money >= TIERS[g.tier + 1].unlock * 1.2) { unlockTier(g); say(`engine tier ${TIERS[g.tier].name}`); }
    // BULK=1 plays like someone who presses "Upgrade older trains" whenever there is money
    if (process.env.BULK) upgradeAll(g);
    else for (const t of g.trains) if (t.tier < g.tier && g.money > upgradeCost(t) * 2) upgradeTrain(g, t);
    for (const u of UPGRADES) if (lvl(g, u.id) < u.max && g.money > u.cost(lvl(g, u.id)) * 1.5) { buyUpgrade(g, u.id); say(`upgrade ${u.name} ${lvl(g, u.id)}`); }
    // 3. the best new line we can afford
    const open = g.places.filter(p => g.regions[regionOf(p.y)]);
    let best: { v: number; plan: ReturnType<typeof planLine>; key: string } | null = null;
    for (let i = 0; i < open.length; i++) for (let j = i + 1; j < open.length; j++) {
      const a = open[i], b = open[j];
      const key = `${a.id}-${b.id}`;
      if (linked.has(key)) continue;
      const d = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
      if (d > 34) continue;
      const v0 = value(a, b);
      if (v0 <= 0) continue;
      const est = v0 * d / (d * 200 + 3000 + trainCost(g.tier));
      if (best && est < best.v) continue;
      const plan = planLine(g, { place: a }, { place: b });
      if (!plan.ok) { linked.add(key); continue; }
      const v = v0 * lineLen({ path: plan.path } as never) / (plan.cost + trainCost(g.tier));
      if (!best || v > best.v) best = { v, plan, key };
    }
    if (best && g.money >= best.plan.cost + trainCost(g.tier)) {
      const l = buildLine(g, best.plan);
      if (l) { linked.add(best.key); say(`line ${l.id}: ${best.key} ${lineLen(l)} tiles, ${money(best.plan.cost)}`); buyTrain(g, l); }
    }
  }
  return { g, reached };
}

if (!process.env.VITEST) {
  const args = process.argv.slice(2).filter(a => a !== '--');
  const seeds = args[0] ? args[0].split(',').map(Number) : [1, 2, 3];
  const hours = Number(args[1] ?? 8);
  for (const seed of seeds) {
    const t0 = Date.now();
    const { g, reached } = botPlay(seed, hours, seeds.length === 1);
    console.log(`seed ${seed}: ${reached.length}/${GOALS.length} goals in ${duration(g.time)} (${((Date.now() - t0) / 1000).toFixed(0)}s real). trains ${g.trains.length}, lines ${g.lines.length}, ${money(perMinute(g))}/min, earned ${money(g.stats.earned)}, achievements ${g.ach.length}/${ACHIEVEMENTS.length}`);
    console.log('   goal times: ' + reached.map(r => `${r.goal + 1}@${duration(r.t)}`).join(' '));
  }
}
