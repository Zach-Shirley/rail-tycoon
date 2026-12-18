# Rail Tycoon

Lay track between towns, farms, mines and factories, run trains, and grow a small valley into a railway empire.

Tap **🛤 Build**, then two places: track follows the cheapest route (bridges cost more) and a station is placed at each end. Give the line a train. Trains shuttle back and forth, carrying whatever one end makes that the other end takes:

- passengers between towns
- grain from farms to a mill, which makes food for towns
- ore from mines to a steelworks, which makes steel for factories
- wood from lumber camps to factories, which make goods for towns
- oil from wells to a refinery, which makes fuel for towns, and stone from quarries to towns (in Frontier Lakes)

Deliveries pay by distance. Towns grow when trains bring them passengers, food and goods, and busy farms, mines and camps produce more. Busy lines draw more trade: each extra train on a line makes the places at its stations send 35% more, up to three times as much, so filling a line with trains pays. Spend the money in the **🛒 Shop** on faster engines (Steam, Diesel, Electric, Express), four more regions of the map, and upgrades. Add **passing loops** so more trains can share a line, and **block signals** so each loop holds more. A list of 44 goals (about 4 hours for a simulated player that never waits) leads the way, and there are 24 achievements.

Trains keep earning while you are away, at half the recent rate, for up to 8 hours; the game shows what they made when you come back.

Works on phones (tap, drag to pan, pinch to zoom) and desktop (click, drag, mouse wheel; Space pauses, B builds, Esc closes panels). Progress saves in the browser.

## Develop

```
npm install
npm run dev        # local server
npm test           # rules tests, including a 3-hour simulated-player check
npm run sim -- 1,2,3 8   # simulated player on maps 1-3 for up to 8 hours
```

`src/model.ts` holds every rule and is shared by the game, the tests and the simulated player (`scripts/sim.ts`).

All rights reserved; source is public to read.
