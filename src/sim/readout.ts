import { M } from "../world/materials";
import type { Building, Strip } from "../world/layout";
import { type Animal, type Bird, DUCKS, PASTURE, SONGBIRDS } from "./wildlife";
import { DOG_TOWN, GARDEN } from "./pets";
import { DEER, FOX, meadowReady, RABBITS, type WildKind, woodReady } from "./wilds";
import { BOATS, FERRY_TOWN, FISHING_TOWN, SHIP_TOWN, type Boat } from "./boats";
import { AIRFIELD_TOWN, AIRPORT_TOWN, PILOT_TOWN, PLANES, type Plane } from "./planes";
import type { Simulation } from "./simulation";
import { BUS_TOWN } from "./traffic";

const NAMES: Record<Building["kind"], string> = {
    home: "House", flats: "Flats", shop: "Shop", office: "Office", factory: "Factory", hall: "Hall", barn: "Barn", terminal: "Terminal",
};
const ANIMALS: Record<Animal["kind"], string> = { sheep: "sheep", cow: "cows", horse: "horses" };
const YOUNG: Record<Animal["kind"], string> = { sheep: "Lamb", cow: "Calf", horse: "Foal" };
const BIRDS: Record<Bird["kind"], string> = { songbird: "Songbird", gull: "Gull", goose: "Goose", duck: "Duck" };

const WILD: Record<WildKind, [string, string]> = { rabbit: ["Rabbit", "Young rabbit"], deer: ["Deer", "Fawn"], fox: ["Fox", "Fox cub"] };

const people = (n: number) => (n === 1 ? "1 person" : `${n} people`);
const work = (n: number) => (n === 1 ? "works" : "work");
const live = (n: number) => (n === 1 ? "lives" : "live");

/** What is at a point on the map, and what it is up to. Moving things come before what they are on. */
export function describe(sim: Simulation, x: number, y: number): string | null {
    const near = <T extends { x: number; y: number }>(things: readonly T[], reach: (t: T) => number): T | undefined => {
        let best: T | undefined;
        let least = Infinity;
        for (const t of things) {
            const d = Math.hypot(t.x - x, t.y - y) / reach(t);
            if (d < 1 && d < least) [best, least] = [t, d];
        }
        return best;
    };
    const plane = near(sim.planes, (p) => (p.kind === "jet" || p.kind === "airliner" ? 6 : 4));
    if (plane) return planeText(plane);
    const boat = near(sim.boats, (b) => BOATS[b.kind].half + 1);
    if (boat) return boatText(boat);
    const walker = sim.walkers.find((p) => Math.abs(p.mover.x - x) < 1.2 && Math.abs(p.mover.y - y) < 1.4);
    if (walker) return sim.people.describe(walker);
    for (const c of sim.cars) {
        for (let k = 0; k < c.length; k++) {
            const at = c.mover.trail(k);
            if (Math.hypot(at.x + c.mover.dy * c.side * 0.9 - x, at.y - c.mover.dx * c.side * 0.9 - y) < 1.3) return c.task || null;
        }
    }
    const animal = near(sim.animals.filter((a) => !a.indoors), () => 2);
    if (animal) return `${animal.young > 0 ? YOUNG[animal.kind] : { sheep: "Sheep", cow: "Cow", horse: "Horse" }[animal.kind]}${animal.lying ? ". Lying down, so rain is on the way" : ""}`;
    const wild = near(sim.wilds.animals.filter((a) => !a.indoors), () => 2);
    if (wild) return `${WILD[wild.kind][wild.young > 0 ? 1 : 0]}${wild.fright > 0 ? ". Something scared it" : ""}`;
    const cat = near(sim.pets.cats.filter((c) => !c.indoors), () => 1.5);
    if (cat) return "Cat. Lives in a house nearby";
    const bird = near(sim.birds.filter((b) => b.height < 1), () => 1.5);
    if (bird) return BIRDS[bird.kind];

    const [cx, cy] = [Math.floor(x), Math.floor(y)];
    if (!sim.world.inside(cx, cy)) return null;
    const { layout } = sim;
    const building = layout.buildingAt[cy * sim.world.w + cx];
    if (building >= 0) return buildingText(sim, building);
    const here = sim.world.at(cx, cy);
    if (here === M.Runway) {
        const strip = layout.strips.find((s) => {
            const [w, h] = s.horizontal ? [s.length, s.width] : [s.width, s.length];
            return cx >= s.x && cx < s.x + w && cy >= s.y && cy < s.y + h;
        });
        return stripText(sim, strip);
    }
    if (here === M.Jetty) return jettyText(sim);
    if (here === M.Tree) return woodText(sim, cx, cy);
    if (here === M.Flower) return meadowText(sim, cx, cy);
    return here === M.Water ? pondText(sim, cx, cy) : null;
}

/** The first thing on a list that there is not enough of yet. */
const short = (needs: [have: number, want: number, what: string][]) => needs.find(([have, want]) => have < want);

function woodText(sim: Simulation, x: number, y: number): string | null {
    const wood = sim.habitat.woods.find((w) => w.plots.includes(sim.habitat.plot(x, y)));
    if (!wood) return null;
    if (wood.trees < SONGBIRDS) return `Trees. Songbirds want ${SONGBIRDS} pixels of them together, and there are ${wood.trees}`;
    const { deer, fox } = { deer: sim.wilds.living("deer", wood.plots), fox: sim.wilds.living("fox", wood.plots) };
    const here = [deer > 0 && "deer", fox > 0 && (fox > 1 ? "foxes" : "a fox")].filter(Boolean).join(" and ");
    if (here) return `Wood. Home to ${here}`;
    if (woodReady(wood)) return "Wood. Quiet enough for deer, if it stays that way";
    const need = short([[wood.quiet, DEER.trees, "pixels of trees away from roads and buildings"], [wood.grazing, DEER.grazing, "pixels of quiet grass beside it"]]);
    return need ? `Wood. Deer want ${need[1]} ${need[2]}, and there are ${need[0]}` : "Wood";
}

function meadowText(sim: Simulation, x: number, y: number): string | null {
    const meadow = sim.habitat.meadows.find((m) => m.plots.includes(sim.habitat.plot(x, y)));
    if (!meadow) return null;
    const rabbits = sim.wilds.count("rabbit", meadow.plots);
    if (rabbits > 0) {
        const fox = rabbits >= FOX.rabbits && sim.wilds.count("fox") === 0 ? `. A fox would come if there were a wood of ${FOX.trees} pixels nearby` : "";
        return `Meadow. ${rabbits === 1 ? "1 rabbit lives" : `${rabbits} rabbits live`} here${fox}`;
    }
    if (meadowReady(meadow)) return "Meadow. Just right for rabbits, if it is left alone";
    const need = short([[meadow.flowers, RABBITS.flowers, "pixels of flowers"], [meadow.grass, RABBITS.grass, "pixels of grass"], [meadow.cover, RABBITS.cover, "pixels of trees or hedge to hide in"]]);
    return need ? `Flowers. Rabbits want ${need[1]} ${need[2]}, and there are ${need[0]}` : null;
}

function pondText(sim: Simulation, x: number, y: number): string | null {
    const cell = y * sim.world.w + x;
    const pond = sim.habitat.ponds.find((p) => p.cells.includes(cell));
    if (!pond) return null;
    const ducks = sim.birds.filter((b) => b.kind === "duck" && pond.cells.includes(Math.floor(b.y) * sim.world.w + Math.floor(b.x))).length;
    if (ducks > 0) return `Pond. ${ducks === 1 ? "1 duck lives" : `${ducks} ducks live`} here`;
    if (pond.cells.length < DUCKS.water) return `Pond. Ducks want ${DUCKS.water} pixels of water, and there are ${pond.cells.length}`;
    if (pond.green < DUCKS.green) return "Pond. Ducks want grass or plants most of the way round";
    if (pond.planted < DUCKS.planted) return "Pond. Ducks want more trees, flowers or hedge along the bank to nest in";
    return sim.clock.season === 3 ? "Pond. Ducks stay away until spring" : "Pond. Just right for ducks";
}

/** What the animals at a barn would need to be something better. */
function farmText(sim: Simulation, barn: number): string {
    const farm = sim.wildlife.farm(barn);
    const n = farm?.cells.length ?? 0;
    const kind = farm ? sim.wildlife.suits(farm) : null;
    if (!farm || kind === null) return `. Sheep want ${PASTURE.sheep.least} pixels of grass beside it, and there are ${n}`;
    if (kind === "sheep") return n < PASTURE.cow.least ? `. Cows want ${PASTURE.cow.least} pixels of grass, and there are ${n}` : ". Cows want water near the grass";
    if (kind === "cow") return farm.fenced ? `. Horses want ${PASTURE.horse.least} pixels of paddock, and there are ${n}` : ". Horses want a paddock fenced all the way round";
    return "";
}

function buildingText(sim: Simulation, k: number): string {
    const b = sim.layout.buildings[k];
    const { living, working, inside, count, limit } = sim.people;
    const name = NAMES[b.kind];
    if (b.doors.length === 0) return `${name}. Needs a door`;
    const [lives, works, home] = [living[k] ?? 0, working[k] ?? 0, inside[k] ?? 0];
    if (b.kind === "barn" && works > 0) {
        const herd = sim.animals.filter((a) => a.barn === b.key);
        if (herd.length > 0) return `${name}. ${people(works)} ${work(works)} here with ${herd.length} ${herd.length === 1 ? herd[0].kind : ANIMALS[herd[0].kind]}${farmText(sim, b.key)}`;
        return `${name}. ${people(works)} ${work(works)} here${farmText(sim, b.key) || ", and the first horse is on its way"}`;
    }
    if (b.people > 0 && b.jobs === 0) {
        if (lives === 0) return count < limit ? `${name}. Empty, but someone will move in soon` : `${name}. Empty until there is more work or a road out of town`;
        return `${name}. ${people(lives)} ${live(lives)} here, ${home === 0 ? "all out" : home >= lives ? "all in" : `${home} in now`}${petText(sim, b)}`;
    }
    if (works === 0) return `${name}. Room for ${b.jobs} to work, but nobody does yet`;
    return `${name}. ${works} of ${b.jobs} jobs filled${home > 0 ? `, ${home} inside` : ""}`;
}

/** The pets in a house, or the first thing that would bring one. */
function petText(sim: Simulation, b: Building): string {
    const { pets, people } = sim;
    const cat = pets.cats.some((c) => c.home === b.key);
    const family = people.residents.filter((r) => r.home === b.key);
    const dogs = family.filter((r) => r.dog).length;
    const own = [cat && "a cat", dogs > 0 && (dogs === 1 ? "a dog" : `${dogs} dogs`)].filter(Boolean).join(" and ");
    if (own) return `, with ${own}`;
    const garden = pets.garden(b);
    if (b.kind === "home" && garden < GARDEN) return `. A cat wants ${GARDEN} pixels of flowers, trees or hedge by the door, and there are ${garden}`;
    if (people.count < DOG_TOWN) return `. Dogs come once ${DOG_TOWN} people live in town`;
    return family.some((r) => !r.child && r.walks > 0) ? "" : ". Somewhere pretty to walk nearby might bring a dog";
}

function stripText(sim: Simulation, strip: Strip | undefined): string {
    if (!strip) return "Runway. Needs to be a straight strip 30 pixels or longer";
    const { count, working } = sim.people;
    const name = { airstrip: "Airstrip", airfield: "Airfield", airport: "Airport" }[strip.service];
    if (count < PILOT_TOWN) return `${name}. Nobody to fly from it until ${PILOT_TOWN} people live here`;
    if (strip.service === "airstrip") return `${name}. A building beside it would bring visitors`;
    if (count < AIRFIELD_TOWN) return `${name}. Visitors start flying in at ${AIRFIELD_TOWN} people`;
    if (strip.service === "airfield") return `${name}. A longer runway and a bigger building would bring airliners`;
    if (count < AIRPORT_TOWN) return `${name}. Airlines come at ${AIRPORT_TOWN} people`;
    if (!working[strip.building]) return `${name}. Airlines are waiting for somebody to work in the terminal`;
    return `${name}. Airlines fly from here`;
}

function jettyText(sim: Simulation): string {
    const { count } = sim.people;
    if (sim.harbour.berths.length === 0) return "Jetty. Needs deeper water beside it";
    if (count === 0) return "Jetty. Nobody lives here to own a boat";
    if (count < FISHING_TOWN) return `Jetty. Fishing boats start work at ${FISHING_TOWN} people`;
    return "Jetty";
}

function planeText(p: Plane): string {
    const { name } = PLANES[p.kind];
    if (p.stage === "parked") return p.local ? `${name}. Belongs to somebody in town` : `${name}. Waiting to leave`;
    if (p.pilot) return `${name}. Somebody from town is flying it`;
    return `${name}. ${p.then === "land" ? "Coming in to land" : "Heading off"}`;
}

function boatText(b: Boat): string {
    const { name } = BOATS[b.kind];
    if (!b.berth) return `${name}. Passing through`;
    if (b.kind === "ferry") return b.stage === "moored" ? `${name}. Waiting for passengers` : `${name}. ${people(b.aboard.length)} aboard`;
    if (b.stage === "moored") return `${name}. Tied up`;
    if (b.homeward) return `${name}. Heading home`;
    if (b.kind === "fishing") return `${name}. ${b.stage === "stopped" ? "Nets are out" : "Off to the fishing grounds"}`;
    return `${name}. Out for the ${b.stage === "stopped" ? "view" : "day"}`;
}

/** The next thing a bigger population would bring, given what has been drawn. */
export function milestone(sim: Simulation): string {
    const { count } = sim.people;
    const { strips, jetties, buildings } = sim.layout;
    const flies = (...services: Strip["service"][]) => strips.some((s) => services.includes(s.service));
    const steps: [number, string, boolean][] = [
        [PILOT_TOWN, "someone buys a plane", strips.length > 0],
        [FISHING_TOWN, "fishing boats go out", jetties.length > 0],
        [AIRFIELD_TOWN, "visitors fly in", flies("airfield", "airport")],
        [BUS_TOWN, "a bus starts running", buildings.length > 0],
        [FERRY_TOWN, "a ferry starts running", jetties.length > 1],
        [AIRPORT_TOWN, "airlines come", flies("airport")],
        [SHIP_TOWN, "ships sail past", sim.layout.waters.some((w) => w.open && w.depth >= 7 && w.cells >= 3000)],
    ];
    const next = steps.find(([at, , ready]) => ready && count < at);
    return next && count > 0 ? `At ${next[0]} people ${next[1]}` : "";
}
