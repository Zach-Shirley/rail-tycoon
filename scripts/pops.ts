import { botPlay } from './sim';
const { g } = botPlay(2, 8);
const t = g.places.filter(p => p.kind === 'town').sort((a, b) => b.pop - a.pop).slice(0, 6);
console.log(t.map(p => `${p.name} r${Math.floor(p.y / 16)} ${Math.round(p.pop)}`).join(' | '));
