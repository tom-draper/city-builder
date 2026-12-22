# City Builder

A browser-based pixel city builder. Draw your city one pixel at a time, in any colours you like, then watch the place come to life. There is no money and no way to lose.

Hosted at: https://tom-draper.github.io/city-builder/

![A town in spring](docs/day.png)

![The same town on a summer night](docs/night.png)

## Drawing

You start with a blank canvas. If you would rather begin with something, pick a template: a seaside town or a random landscape. Both are also in the menu.

Every pixel is yours: nothing is tidied, joined up or decorated for you. A pixel has a colour, which is only for looks, and a material, which decides how the city treats it. A pink road is still a road.

- **Land:** grass, tree, flowers, water, sand, soil
- **Ways:** road, crossing, path, runway
- **Buildings:** roof, wall, window, door, chimney, barn. Touching building pixels make one building, and the more windows it has, the more people live there
- **Details:** lamp, jetty, hedge, fence, and plain colour that does nothing at all

The paintbox shows one group of materials at a time, with a tab for each. Pick from the shades, mix any other colour, and turn on Speckle to vary each pixel slightly. The stamp tool copies any part of the map to place again, and has a few ready-made buildings to start from.

## What happens

- Cars keep to their lane on roads of any shape, and people walk the paths and use the crossings
- Windows light up after dark, and lamps glow in the colour you drew them
- Chimneys smoke, most of all in winter
- Boats set off from the water beside a jetty
- Planes land on any straight runway at least 30 pixels long
- Sheep and cows graze on grass near a barn
- Plants turn in autumn and catch the snow in winter. In spring and summer they show exactly the colours you drew

Your city is kept in the browser as you build. The menu can also save it to a file, open one, or export a picture of the whole map.

## Controls

| Action | Input |
| --- | --- |
| Draw | Drag |
| Straight line | Shift and drag |
| Pick up the material and colour under the pointer | Alt and click |
| Move the map | Right-drag, space and drag, WASD or arrow keys |
| Zoom | Wheel, pinch, `+` and `-` |
| Brush, box, fill, stamp | `B`, `V`, `F`, `T` |
| Previous or next material | `Q`, `E` |
| Choose a colour | `1` to `9` |
| Eraser | `0` |
| Brush size | `[` and `]` |
| Flip the stamp, copy another | `X`, `Esc` |
| Show or hide the grid when close up | `G` |
| Pause | `P` |
| Undo, redo | `Ctrl+Z`, `Ctrl+Shift+Z` |

## Running locally

```sh
pnpm install
pnpm dev        # start a local server
pnpm test       # run the tests
pnpm build      # type check and build into dist/
```

Pull requests are tested and built automatically. Merging to `main` publishes the site.
