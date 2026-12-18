// How does the very first line (the two closest towns) do in its first 10 minutes?
import { newGame, planLine, buildLine, buyTrain, tick, lineLen, catchment } from '../src/model';
const lows: string[] = []; for (let seed = 1; seed <= 200; seed++) {
  const g = newGame(seed);
  const t = g.places.filter(p => p.kind === 'town' && p.y < 16);
  let best: [typeof t[0], typeof t[0], number] | null = null;
  for (const a of t) for (const b of t) if (a !== b) { const d = Math.abs(a.x - b.x) + Math.abs(a.y - b.y); if (!best || d < best[2]) best = [a, b, d]; }
  const plan = planLine(g, { place: best![0] }, { place: best![1] });
  const l = buildLine(g, plan)!; buyTrain(g, l);
  for (let i = 0; i < 6000; i++) tick(g, 0.1);
  const [sa, sb] = g.stations;
  const line = `seed ${seed}: len ${lineLen(l)} cost ${plan.cost} pops ${Math.round(best![0].pop)}/${Math.round(best![1].pop)} catch ${catchment(g, sa).map(p => p.kind).join('+')} | ${catchment(g, sb).map(p => p.kind).join('+')} earned10m ${Math.round(g.stats.earned)} rate/min ${Math.round(g.rate * 60)} trips ${g.stats.trips} d ${best![2]}`; if (g.rate * 60 < 500) lows.push(line);
}
console.log(lows.length, "of 200 under $500/min"); console.log(lows.slice(0, 8).join("\n"));
