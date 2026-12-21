# City Builder

A browser-based pixel city builder. Paint roads, homes, shops, forests and farms, then watch the place come to life. There is no money and no way to lose.

Hosted at: https://tom-draper.github.io/city-builder/

![A town in spring](docs/day.png)

![The same town on a summer night](docs/night.png)

## What happens

- Cars keep to their lane, and people walk the paths and use the crossings
- Boats fish from huts beside open water
- Planes land on any runway at least 14 tiles long
- Sheep and cows graze on grass beside a farm
- Forests spread, crops grow and get harvested
- Day turns to night with street lamps and lit windows, and the four seasons change the landscape

Your city is kept in the browser as you build. The menu can also save it to a file, open one, or export a picture of the whole map.

## Controls

| Action | Input |
| --- | --- |
| Paint | Drag |
| Straight line | Shift and drag |
| Pick the tile under the pointer | Alt and click |
| Move the map | Right-drag, space and drag, WASD or arrow keys |
| Zoom | Wheel, pinch, `+` and `-` |
| Brush, box, fill | `B`, `V`, `F` |
| Brush size | `[` and `]` |
| Pause | `P` |
| Undo, redo | `Ctrl+Z`, `Ctrl+Shift+Z` |

Hover over a tile in the palette to see its key.

## Running locally

```sh
npm install
npm run dev      # start a local server
npm test         # run the tests
npm run build    # type check and build into dist/
```

Pull requests are tested and built automatically. Merging to `main` publishes the site.
