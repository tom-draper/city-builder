# City Builder

A browser-based pixel city builder. Draw your city one pixel at a time, then watch the place slowly come to life.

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

Everything starts with people, and they have to be earned. A runway or a jetty with nobody living nearby stays empty.

- **People** move in a household at a time when there are homes with doors. A small village gets by on its own, but a bigger one needs jobs and a road to the edge of the map. Each person has a home, and most have work to go to, by day or by night
- **Buildings** are recognised by how you draw them: houses, flats, shops, offices, factories, halls and barns. A building beside a runway becomes its terminal
- **Roads** carry the cars of people who live there, with visitors and deliveries once the town has a reason for them. A bus starts at 70 people
- **Runways** need a straight strip 30 pixels or longer. A bare one gets a light aircraft at 15 people. With a terminal, visitors fly in at 45. A longer runway with a big, staffed terminal brings airliners at 100
- **Jetties** get rowing boats and sails first, fishing boats at 40 people, and a ferry between two jetties at 90. Ships pass through large, deep water at 150
- **Barns** with somebody working in them keep sheep, cows or horses, which stay inside a fenced paddock if the barn opens on to one
- Windows light up when somebody is in, lamps glow in the colour you drew them, and chimneys smoke most in winter
- Plants turn in autumn and catch the snow in winter. In spring and summer they show exactly the colours you drew

Rest the pointer on anything to see what it is and what it needs. The panel at the top says what would help the town grow, and what comes next.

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
