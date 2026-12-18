import { describe, it, expect } from 'vitest';
import { capacity, busyBonus, upgradeAll, upgradeAllCost, planEstimate, lineEstimate, newGame, planLine, buildLine, buyTrain, tick, offline, serialize, deserialize, checkProgress, money, unlockRegion, REGION_COST, GOALS, ACHIEVEMENTS, OFFLINE_CAP_H, lineLen, type Game } from '../src/model';
import { botPlay } from '../scripts/sim';

const towns = (g: Game) => g.places.filter(p => p.kind === 'town' && g.regions[Math.floor(p.y / 16)]);

describe('map', () => {
  it('is the same for the same seed, and every region has its places', () => {
    const a = newGame(7), b = newGame(7);
    expect(JSON.stringify(a.places)).toBe(JSON.stringify(b.places));
    expect(a.h).toBe(80); expect(a.regions.length).toBe(5);
    for (let r = 0; r < 5; r++) expect(a.places.filter(p => Math.floor(p.y / 16) === r).length).toBeGreaterThanOrEqual(6);
    expect(towns(a).length).toBe(3);
  });
});

describe('names', () => {
  it('no map repeats a place name, and a new station takes the name shown when it was planned', () => {
    for (let seed = 1; seed <= 100; seed++) { const n = newGame(seed).places.map(p => p.name); expect(new Set(n).size).toBe(n.length); }
    const g = newGame(3);
    const [a, b] = towns(g);
    const plan = planLine(g, { place: a }, { place: b });
    buildLine(g, plan);
    expect(g.stations.map(s => s.name)).toEqual([plan.nameA, plan.nameB]);
    expect(plan.nameA).toBe(a.name);
  });
  it('population goals ignore towns on locked land', () => {
    const g = newGame(3);
    for (const p of g.places) if (p.kind === 'town' && Math.floor(p.y / 16) > 0) p.pop = 50_000;
    g.goalsDone = GOALS.slice(0, GOALS.findIndex(q => q.id === 'pop1k')).map(q => q.id);
    checkProgress(g);
    expect(g.goalsDone).not.toContain('pop1k');
  });
});

describe('lines and trains', () => {
  it('plans a route with stations at both ends, charges for it, and refuses a duplicate', () => {
    const g = newGame(3);
    const [a, b] = towns(g);
    const plan = planLine(g, { place: a }, { place: b });
    expect(plan.ok).toBe(true);
    expect(plan.newA && plan.newB).toBe(true);
    const before = g.money;
    const l = buildLine(g, plan)!;
    expect(g.money).toBe(before - plan.cost);
    expect(g.stations.length).toBe(2);
    expect(planLine(g, { station: g.stations[0] }, { station: g.stations[1] }).ok).toBe(false);
    expect(lineLen(l)).toBeGreaterThan(0);
  });
  it('a train carries passengers between two towns and earns money', () => {
    const g = newGame(3);
    const [a, b] = towns(g);
    const l = buildLine(g, planLine(g, { place: a }, { place: b }))!;
    buyTrain(g, l);
    const m = g.money;
    for (let i = 0; i < 1200; i++) tick(g, 0.1);
    expect(g.stats.delivered.pax).toBeGreaterThan(50);
    expect(g.money).toBeGreaterThan(m);
    expect(g.rate).toBeGreaterThan(0);
  });
  it('a line holds one train until it gets a passing loop', () => {
    const g = newGame(3);
    const [a, b] = towns(g);
    const l = buildLine(g, planLine(g, { place: a }, { place: b }))!;
    expect(buyTrain(g, l)).not.toBeNull();
    expect(buyTrain(g, l)).toBeNull();
  });
  it('locked land cannot be built on until the region is bought', () => {
    const g = newGame(3);
    const far = g.places.find(p => Math.floor(p.y / 16) === 1)!;
    expect(planLine(g, { place: towns(g)[0] }, { place: far }).ok).toBe(false);
    g.money = REGION_COST[1];
    expect(unlockRegion(g)).toBe(true);
    expect(planLine(g, { place: towns(g)[0] }, { place: far }).ok).toBe(true);
  });
});

describe('frontier lakes and signals', () => {
  it('a v1 save (64 rows, four regions) gains the fifth region and keeps its own map and ids', () => {
    const g = newGame(9);
    const s = JSON.parse(serialize(g));
    // shape it like v1: drop the fifth band and its places
    s.h = 64; s.terrain = s.terrain.slice(0, 26 * 64); s.regions = s.regions.slice(0, 4);
    s.places = s.places.filter((p: { y: number }) => p.y < 64); s.nextId = 3;
    const back = deserialize(JSON.stringify(s))!;
    expect(back.h).toBe(80);
    expect(back.regions).toEqual([true, false, false, false, false]);
    expect(back.terrain.slice(0, 26 * 64)).toEqual(s.terrain);
    const ids = back.places.map(p => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(back.places.some(p => p.kind === 'refinery' && p.y >= 64)).toBe(true);
    expect(back.nextId).toBeGreaterThan(Math.max(...ids));
  });
  it('block signals let each passing loop hold one more train', () => {
    const g = newGame(3);
    const [a, b] = towns(g);
    const l = buildLine(g, planLine(g, { place: a }, { place: b }))!;
    l.loops = 2;
    expect(capacity(l, g)).toBe(3);
    g.up.signals = 2;
    expect(capacity(l, g)).toBe(7);
  });
  it('previews a planned line without changing the game, close to the built line', () => {
    const g = newGame(3);
    const [a, b] = towns(g);
    const plan = planLine(g, { place: a }, { place: b });
    const before = JSON.stringify(g.stations);
    const guess = planEstimate(g, plan, 0);
    expect(JSON.stringify(g.stations)).toBe(before);
    expect(guess).toBeGreaterThan(0);
    const l = buildLine(g, plan)!;
    expect(lineEstimate(g, l, [{ tier: 0, wagons: 2 }])).toBeCloseTo(guess, 0);
  });
  it('upgrades every older train as far as the money goes', () => {
    const g = newGame(3);
    const [a, b] = towns(g);
    const l = buildLine(g, planLine(g, { place: a }, { place: b }))!;
    l.loops = 2; g.money = 1e9;
    for (let i = 0; i < 3; i++) buyTrain(g, l, 0);
    g.tier = 2;
    const { trains, cost } = upgradeAllCost(g);
    expect(trains).toBe(3);
    g.money = cost;
    expect(upgradeAll(g)).toBe(6);
    expect(g.trains.every(t => t.tier === 2)).toBe(true);
    expect(g.money).toBe(0);
  });
  it('a station draws more trade the more trains call there, so filling a line pays', () => {
    expect(busyBonus(1)).toBe(1);
    expect(busyBonus(3)).toBeCloseTo(1.7);
    expect(busyBonus(50)).toBe(3);
    const stockAfter = (trains: number) => {
      const g = newGame(3);
      const [a, b] = towns(g);
      const l = buildLine(g, planLine(g, { place: a }, { place: b }))!;
      l.loops = 3; g.money = 1e9;
      for (let i = 0; i < trains; i++) buyTrain(g, l);
      for (const t of g.trains) t.wait = 1e9; // parked: measure production alone
      for (let i = 0; i < 30; i++) tick(g, 1);
      return g.stations.find(s => s.id === l.a)!.stock.pax ?? 0;
    };
    expect(stockAfter(3) / stockAfter(1)).toBeCloseTo(1.7, 1);
  });
});

describe('offline, saves, goals', () => {
  it('pays half the recent rate while away, for at most 8 hours', () => {
    const g = newGame(1);
    g.trains.push({} as never); g.rate = 10; g.savedAt = 0;
    const r = offline(g, 100 * 3600 * 1000);
    expect(r.secs).toBe(OFFLINE_CAP_H * 3600);
    expect(r.money).toBe(Math.round(10 * OFFLINE_CAP_H * 3600 * 0.5));
  });
  it('round-trips a save, and fills in fields an older save lacks', () => {
    const g = newGame(5);
    const s = JSON.parse(serialize(g));
    delete s.ach; delete s.up; delete s.stats.bestRate;
    const back = deserialize(JSON.stringify(s))!;
    expect(back.ach).toEqual([]); expect(back.up).toEqual({}); expect(back.stats.bestRate).toBe(0);
    expect(deserialize('not json')).toBeNull();
  });
  it('a v1 save (goal count only) keeps the goals it had done', () => {
    const g = newGame(5);
    const s = JSON.parse(serialize(g));
    delete s.goalsDone; s.goal = 11; // v1: goals 1-11 done, up to "Buy the Iron Hills region"
    const back = deserialize(JSON.stringify(s))!;
    expect(back.goalsDone).toContain('iron');
    expect(back.goalsDone).toContain('loop');
    expect(GOALS[back.goal].id).toBe('trains5'); // the first goal added after v1
  });
  it('has at least 15 achievements and pays goal rewards in order', () => {
    expect(ACHIEVEMENTS.length).toBeGreaterThanOrEqual(15);
    const g = newGame(2);
    const [a, b] = towns(g);
    buildLine(g, planLine(g, { place: a }, { place: b }));
    const m = g.money;
    const r = checkProgress(g);
    expect(r.goals[0]).toBe(GOALS[0]);
    expect(g.money).toBe(m + GOALS[0].reward);
  });
  it('formats big numbers', () => {
    expect(money(1234)).toBe('$1,234');
    expect(money(25_000)).toBe('$25.0k');
    expect(money(3_400_000)).toBe('$3.40M');
    expect(money(2e9)).toBe('$2.00B');
  });
});

describe('the arc', () => {
  it('a greedy simulated player needs more than 3 hours to finish every goal', () => {
    const { g, reached } = botPlay(1, 16);
    expect(reached.length).toBe(GOALS.length);
    expect(reached[reached.length - 1].t).toBeGreaterThan(3 * 3600);
    expect(g.ach.length).toBeGreaterThanOrEqual(15);
  }, 240000);
});
