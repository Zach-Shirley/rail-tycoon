// Does it pay to fill a line? From a bot game at a given time, add trains to each busy line and measure the extra earnings.
import { botPlay } from './sim';
import { lineEstimate, serialize, deserialize, tick, buyTrain, lineTrains, capacity, trainCost, TIERS, money, type Game } from '../src/model';
const args = process.argv.slice(2).filter(a => a !== '--');
const seed = Number(args[0] ?? 1), hrs = Number(args[1] ?? 1.3), mins = 10;
const { g } = botPlay(seed, hrs);
const lineEarn = (h: Game, id: number) => h.trains.filter(t => t.line === id).reduce((a, t) => a + t.earned, 0);
const run = (h: Game, id: number) => { const e0 = lineEarn(h, id); for (let i = 0; i < mins * 60; i++) tick(h, 1); return (lineEarn(h, id) - e0) / mins; };
const rows: string[] = [];
let sumPay = 0, n = 0;
for (const l of [...g.lines].sort((a, b) => lineTrains(g, b).length - lineTrains(g, a).length).slice(0, 8)) {
  const base = deserialize(serialize(g))!; const b0 = run(base, l.id);
  const more = deserialize(serialize(g))!; const ml = more.lines.find(q => q.id === l.id)!;
  ml.loops = Math.max(ml.loops, 3); more.money = 1e12;
  const k = lineTrains(more, ml).length;
  let added = 0; while (added < 2 && buyTrain(more, ml)) added++;
  const est = (() => { const h = deserialize(serialize(g))!; const hl = h.lines.find(q => q.id === l.id)!; const ts = h.trains.filter(t => t.line === l.id); return lineEstimate(h, hl, [...ts, { tier: h.tier, wagons: 2 }]) - lineEstimate(h, hl, ts); })();
  const b1 = run(more, l.id);
  const cost = added * trainCost(g.tier);
  const gain = (b1 - b0) / Math.max(1, added);
  const payback = gain > 0 ? trainCost(g.tier) / gain : Infinity;
  if (added) { sumPay += Math.min(payback, 600); n++; }
  rows.push(`line ${l.id}: ${k} trains ${money(b0)}/min -> +${added}: ${money(b1)}/min, each new ${TIERS[g.tier].name} train adds ${money(gain)}/min, preview said ${money(est)}/min, pays back in ${isFinite(payback) ? payback.toFixed(0) + ' min' : 'never'} (cost ${money(cost)})`);
}
console.log(`seed ${seed} at ${hrs}h, ${g.trains.length} trains, ${money(g.rate * 60)}/min`); for (const r of rows) console.log('  ' + r);
console.log(`  mean payback (capped 600) ${(sumPay / Math.max(1, n)).toFixed(0)} min`);
process.exit(0);
