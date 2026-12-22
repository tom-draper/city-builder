import "@fontsource/jersey-15/400.css";
import "./ui/style.css";
import { MapInput, type Mode, type Tool } from "./input";
import { Camera } from "./render/camera";
import { Painter, paintSwatch } from "./render/painter";
import { Scene } from "./render/scene";
import { SEASONS } from "./sim/clock";
import { describe, milestone } from "./sim/readout";
import { Simulation } from "./sim/simulation";
import { SkyStrip } from "./ui/sky-strip";
import { type Drawing, drawing, type Paints } from "./world/buildings";
import { brighten, type Cell, cell, colourOf, EMPTY, formatColour, materialOf, parseColour, similar, speckle } from "./world/cell";
import { generateLandscape, generateTown } from "./world/generate";
import { History } from "./world/history";
import { Layout } from "./world/layout";
import { M, material, PALETTE } from "./world/materials";
import { pick } from "./world/random";
import { parseSave, readStorage, serialise, writeStorage } from "./world/save";
import { copyStamp, flipStamp, type Stamp, stampCells } from "./world/stamp";
import { World } from "./world/world";

const $ = <E extends HTMLElement>(id: string) => document.getElementById(id) as E;
const MAX_BRUSH = 16;

// World

const world = new World();
const saved = readStorage();
const parsed = saved ? parseSave(saved, world.w, world.h) : null;
// Earlier versions opened on the seaside town and saved it. Left as it was, it
// is not anyone's own work, so it gives way to the blank canvas.
const untouched = (cells: Uint32Array) => generateTown(world.w, world.h).every((c, i) => c === cells[i]);
const restored = parsed && !untouched(parsed.cells) ? parsed : null;
if (restored) world.load(restored.cells);
const history = new History(world);
const layout = new Layout(world);
const sim = new Simulation(world, layout);
if (restored) {
    sim.clock.hour = restored.hour;
    sim.clock.year = restored.year;
    sim.people.populate(restored.people);
}

const painter = new Painter(world);
const scene = new Scene(world, layout, sim, painter);
const camera = new Camera(world.w, world.h);
const view = $<HTMLCanvasElement>("view");
// Desynchronized skips a step of the compositor, so paint appears under the pointer sooner.
const ctx = view.getContext("2d", { alpha: false, desynchronized: true })!;

let seenRevision = world.revision;

/** Brings everything derived from the drawing up to date after an edit. */
function refresh(): void {
    if (world.revision === seenRevision) {
        if (!input.painting) kindBefore = kindAt(input.resting);
        return;
    }
    // Working out the city again takes several milliseconds, too long to do on
    // every frame of a stroke, so it waits until the stroke is finished.
    if (input.painting) {
        $("templates").hidden = true;
        return;
    }
    seenRevision = world.revision;
    layout.update();
    sim.worldChanged();
    const kind = kindAt(input.resting);
    if (kind !== undefined && kind !== kindBefore) {
        rested = REST;
        restedAt = { ...input.resting! };
    }
    showPopulation();
    showTemplates();
    saveSoon();
}

// Saving

let saveTimer = 0;
let storageWorks = true;

function snapshot(): string {
    return serialise(world.w, world.h, world.cells, sim.clock.hour, sim.clock.year, sim.people.count, sim.wild);
}

function saveNow(): void {
    window.clearTimeout(saveTimer);
    saveTimer = 0;
    const ok = writeStorage(snapshot());
    if (!ok && storageWorks) toast("This browser is not keeping your city. Save it to a file from the menu.");
    storageWorks = ok;
}

function saveSoon(): void {
    if (!saveTimer) saveTimer = window.setTimeout(saveNow, 1500);
}

window.addEventListener("pagehide", saveNow);
document.addEventListener("visibilitychange", () => document.hidden && saveNow());

// Tools

const materials = PALETTE.flatMap((g) => g.items);
const ERASER = M.Empty;
const tool: Tool = { ink: null, size: 1, mode: "brush", stamp: null };
let chosen: number = M.Road;
let speckled = false;
/** The colour last used with each material, and any the user has mixed for it. */
const colours = new Map(materials.map((m) => [m.id, parseColour(m.shades[0])]));
const mixed = new Map<number, number[]>(materials.map((m) => [m.id, []]));
const swatches = new Map<number, HTMLButtonElement>();

function press(buttons: Iterable<[unknown, HTMLButtonElement]>, active: unknown): void {
    for (const [key, b] of buttons) b.setAttribute("aria-pressed", String(key === active));
}

function shadesOf(id: number): number[] {
    return [...(material(id)?.shades ?? []).map(parseColour), ...(mixed.get(id) ?? [])];
}

function inkCell(): Cell {
    return chosen === ERASER ? EMPTY : cell(chosen, colours.get(chosen)!);
}

function drawTexture(canvas: HTMLCanvasElement, colour: number): void {
    paintSwatch(canvas, [colour, colour, brighten(colour, 0.92), brighten(colour, 1.07)]);
}

function chooseMaterial(id: number): void {
    chosen = id;
    const group = groupOf.get(id);
    if (group) openGroup(group);
    if (tool.mode === "stamp") setMode("brush");
    showInk();
    swatches.get(id)!.scrollIntoView({ block: "nearest", inline: "nearest" });
}

function chooseColour(colour: number): void {
    if (chosen === ERASER) return;
    colours.set(chosen, colour);
    drawTexture(swatches.get(chosen)!.querySelector("canvas")!, colour);
    showInk();
}

/** Uses a colour that is not in the paintbox, and keeps it to hand. */
function mixColour(colour: number): void {
    if (!shadesOf(chosen).includes(colour)) mixed.set(chosen, [...mixed.get(chosen)!, colour].slice(-4));
    chooseColour(colour);
}

function showInk(): void {
    if (tool.mode === "stamp") return showStamp();
    const colour = colours.get(chosen);
    tool.ink = colour === undefined ? null : formatColour(colour);
    press(swatches, chosen);
    $("hint").textContent = material(chosen)?.hint ?? "Rubs pixels out";
    $("shades").replaceChildren(
        ...shadesOf(chosen).map((shade, i) => {
            const b = document.createElement("button");
            b.className = "shade";
            b.style.setProperty("--shade", formatColour(shade));
            b.title = i < 9 ? `${formatColour(shade)} (${i + 1})` : formatColour(shade);
            b.setAttribute("aria-label", `Colour ${formatColour(shade)}`);
            b.setAttribute("aria-pressed", String(shade === colour));
            b.addEventListener("click", () => {
                chooseColour(shade);
                $("shades").querySelectorAll("button")[i].focus();
            });
            return b;
        }),
    );
    $("mixing").hidden = colour === undefined;
    if (tool.ink) $<HTMLInputElement>("mix").value = tool.ink;
}

$<HTMLInputElement>("mix").addEventListener("change", (e) => mixColour(parseColour((e.target as HTMLInputElement).value)));

function setSpeckle(on: boolean): void {
    speckled = on;
    $("speckle").setAttribute("aria-pressed", String(on));
}

$("speckle").addEventListener("click", () => setSpeckle(!speckled));

function showSize(): void {
    $("size").textContent = String(tool.size);
    $<HTMLButtonElement>("smaller").disabled = tool.size <= 1;
    $<HTMLButtonElement>("larger").disabled = tool.size >= MAX_BRUSH;
}

function resizeBrush(by: number): void {
    tool.size = Math.max(1, Math.min(MAX_BRUSH, tool.size + by));
    showSize();
}

function swatch(label: string, canvas: HTMLCanvasElement, choose: () => void): HTMLButtonElement {
    const button = document.createElement("button");
    button.className = "swatch";
    canvas.setAttribute("aria-hidden", "true");
    button.append(canvas, label);
    button.addEventListener("click", choose);
    return button;
}

function textureSwatch(id: number, label: string, title: string): HTMLButtonElement {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 8;
    if (id === ERASER) paintSwatch(canvas, [0xfffdf5, 0xfffdf5, 0xf0eadb]);
    else drawTexture(canvas, colours.get(id)!);
    const button = swatch(label, canvas, () => chooseMaterial(id));
    button.title = title;
    swatches.set(id, button);
    return button;
}

/** Which group of the paintbox each material is kept in. */
const groupOf = new Map<number, string>();
const groups = new Map<string, HTMLElement>();
for (const group of PALETTE) {
    const div = document.createElement("div");
    div.setAttribute("role", "group");
    div.setAttribute("aria-label", group.label);
    div.append(...group.items.map((m) => textureSwatch(m.id, m.label, m.hint)));
    $("palette").append(div);
    groups.set(group.label, div);
    for (const m of group.items) groupOf.set(m.id, group.label);
}

const showGroup = segments<string>("groups", PALETTE.map((g) => [g.label, g.label]), openGroup);

/** Shows one group of tiles at a time. The eraser stays in every group. */
function openGroup(label: string): void {
    for (const [l, div] of groups) div.hidden = l !== label;
    showGroup(label);
}
openGroup(groupOf.get(chosen)!);
$("palette").append(textureSwatch(ERASER, "Eraser", "Eraser (0)"));
swatches.get(ERASER)!.classList.add("eraser");

// Stamps

const READY: [Drawing, string, Paints][] = [
    ["cottage", "Cottage", { roof: "#c04a3a", wall: "#f0e4c8", door: "#2f6f9f" }],
    ["house", "House", { roof: "#5f6f8f", wall: "#f2b8a0", door: "#6b3f28" }],
    ["villa", "Villa", { roof: "#8a5a3c", wall: "#ffffff", door: "#2f7d4b" }],
    ["shop", "Shop", { roof: "#4f8a78", wall: "#f0e4c8", door: "#b0372f" }],
    ["flats", "Flats", { roof: "#7c7c84", wall: "#c9785a", door: "#2c2c34" }],
    ["tower", "Tower", { roof: "#4c5a77", wall: "#b9c4cc", door: "#2c2c34" }],
    ["church", "Church", { roof: "#5f6f8f", wall: "#dccba6", door: "#6b3f28" }],
    ["barn", "Barn", { roof: "#7c7c84", wall: "#f0e4c8", door: "#5a4230" }],
    ["terminal", "Terminal", { roof: "#e6e1d6", wall: "#b9c4cc", door: "#2f6f9f" }],
];

function stampImage({ w, h, cells }: Stamp): HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const c = canvas.getContext("2d")!;
    cells.forEach((ink, i) => {
        if (ink === EMPTY) return;
        c.fillStyle = formatColour(colourOf(ink));
        c.fillRect(i % w, (i / w) | 0, 1, 1);
    });
    return canvas;
}

const COPIED = "Copied";
let held: string | null = null;
const stampButtons = new Map<string, HTMLButtonElement>();

function addStamp(name: string, piece: Stamp): void {
    const image = stampImage(piece);
    // Whole multiples keep every pixel of the thumbnail the same size.
    const fit = 40 / Math.max(piece.w, piece.h);
    const zoom = fit >= 1 ? Math.floor(fit) : fit;
    image.style.width = `${piece.w * zoom}px`;
    image.style.height = `${piece.h * zoom}px`;
    const button = swatch(name, image, () => holdStamp(name, piece));
    stampButtons.get(name)?.remove();
    stampButtons.set(name, button);
    if (name === COPIED) $("stamps").prepend(button);
    else $("stamps").append(button);
}

for (const [name, label, paints] of READY) {
    const { w, h, cells } = drawing(name, paints);
    addStamp(label, { w, h, cells: Uint32Array.from(cells) });
}

function holdStamp(name: string | null, piece?: Stamp): void {
    held = name;
    tool.stamp = piece ? { piece, image: stampImage(piece) } : null;
    showStamp();
}

function showStamp(): void {
    press(stampButtons, held);
    $<HTMLButtonElement>("flip").disabled = !tool.stamp;
    $("copy").setAttribute("aria-pressed", String(!tool.stamp));
    $("hint").textContent = tool.stamp ? "Click the map to place it" : "Drag around part of the map to copy it";
}

function flip(): void {
    if (tool.stamp) holdStamp(held, flipStamp(tool.stamp.piece));
}

$("flip").addEventListener("click", flip);
$("copy").addEventListener("click", () => holdStamp(null));

/** A row of buttons where one is pressed. */
function segments<K>(id: string, items: [K, string, string?][], choose: (key: K) => void): (active: K) => void {
    const buttons = new Map<K, HTMLButtonElement>();
    for (const [key, label, title] of items) {
        const b = document.createElement("button");
        b.textContent = label;
        if (title) b.title = title;
        b.addEventListener("click", () => choose(key));
        buttons.set(key, b);
        $(id).append(b);
    }
    return (active) => press(buttons, active);
}

const showMode = segments<Mode>("modes", [["brush", "Brush", "Brush (B)"], ["box", "Box", "Box (V)"], ["fill", "Fill", "Fill (F)"], ["stamp", "Stamp", "Stamp (T)"]], setMode);

function setMode(mode: Mode): void {
    tool.mode = mode;
    showMode(mode);
    const stamping = mode === "stamp";
    for (const id of ["inks", "groups", "palette"]) $(id).hidden = stamping;
    for (const id of ["stamping", "stamps"]) $(id).hidden = !stamping;
    showInk();
}

$("smaller").addEventListener("click", () => resizeBrush(-1));
$("larger").addEventListener("click", () => resizeBrush(1));

// Time

let speed = 1;
let lastSpeed = 1;
const showSpeed = segments<number>("speeds", [[0, "Pause", "Pause (P)"], [1, "1x", "Normal speed"], [4, "4x", "Fast"]], setSpeed);

function setSpeed(next: number): void {
    if (next > 0) lastSpeed = next;
    speed = next;
    showSpeed(next);
}

const showSeason = segments<number>("seasons", SEASONS.map((name, i) => [i, name]), (i) => {
    sim.clock.goToSeason(i);
    showSeason((shownSeason = i));
    saveSoon();
});

const strip = new SkyStrip($<HTMLCanvasElement>("strip"));
const hour = $<HTMLInputElement>("hour");
let holdingTime = false;
hour.addEventListener("pointerdown", () => (holdingTime = true));
for (const end of ["pointerup", "pointercancel"]) window.addEventListener(end, () => (holdingTime = false));
hour.addEventListener("input", () => {
    sim.clock.hour = Number(hour.value);
    saveSoon();
});

let shownSeason = sim.clock.season;
let shownMinute = -1;

function showTime(): void {
    const { clock } = sim;
    strip.draw(clock);
    const minute = Math.floor(clock.hour * 6);
    if (minute !== shownMinute) {
        shownMinute = minute;
        if (!holdingTime) hour.value = String(clock.hour);
        const text = `${Math.floor(clock.hour)}:${String((minute % 6) * 10).padStart(2, "0")}`;
        hour.setAttribute("aria-valuetext", text);
        hour.title = text;
    }
    if (!clock.changing && clock.season !== shownSeason) showSeason((shownSeason = clock.season));
}

function showPopulation(): void {
    const n = sim.people.count;
    const text = n === 0 ? "No people yet" : n === 1 ? "1 person" : `${n.toLocaleString()} people`;
    const advice = [sim.people.advice, milestone(sim)].filter(Boolean).join(". ");
    if ($("population").textContent !== text) {
        $("population").textContent = text;
        // Whoever has moved in is still there after a refresh.
        saveSoon();
    }
    if ($("advice").textContent !== advice) $("advice").textContent = advice;
}

// The tag beside the pointer

/** Seconds the pointer has to rest before the tag says what is under it. */
const REST = 0.35;
let restedAt = { x: 0, y: 0 };
let rested = 0;
let named = "";
/** The kind of building under the pointer, to say so at once when a drawing turns into one. */
let kindBefore: string | undefined;

function kindAt(p: { x: number; y: number } | null): string | undefined {
    if (!p) return undefined;
    const { x, y } = camera.toCell(p.x, p.y);
    if (!world.inside(Math.floor(x), Math.floor(y))) return undefined;
    return layout.buildings[layout.buildingAt[Math.floor(y) * world.w + Math.floor(x)]]?.kind;
}

function showTag(real: number): void {
    const p = input.resting;
    const tag = $("tag");
    if (!p) {
        tag.hidden = true;
        rested = 0;
        return;
    }
    if (Math.hypot(p.x - restedAt.x, p.y - restedAt.y) > 3) {
        restedAt = { ...p };
        rested = 0;
    }
    const before = rested;
    rested += real;
    if (rested < REST) {
        tag.hidden = true;
        return;
    }
    // Several times a second is plenty, and people move on.
    if (before >= REST && Math.floor(before * 5) === Math.floor(rested * 5)) return;
    const { x, y } = camera.toCell(p.x, p.y);
    const text = describe(sim, x, y);
    tag.hidden = text === null;
    if (text === null) return;
    if (text !== named) tag.textContent = named = text;
    const dpr = view.width / view.clientWidth;
    const left = Math.min(p.x / dpr + 16, innerWidth - tag.offsetWidth - 8);
    const under = p.y / dpr + 20;
    const top = under + tag.offsetHeight > innerHeight - 8 ? p.y / dpr - tag.offsetHeight - 10 : under;
    tag.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
}

// Undo, maps and files

let toastTimer = 0;

function toast(text: string): void {
    $("toast").textContent = text;
    $("toast").classList.add("on");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => $("toast").classList.remove("on"), 4500);
}

function showHistory(): void {
    $<HTMLButtonElement>("undo").disabled = !history.canUndo;
    $<HTMLButtonElement>("redo").disabled = !history.canRedo;
}

/** Who lived in each city that a new map replaced, so undo brings them back too. */
let known: { cells: Uint32Array; people: number; wild: Record<string, number> }[] = [];

function bringBack(): void {
    refresh();
    const city = known.find((k) => k.cells.every((c, i) => c === world.cells[i]));
    if (city) {
        sim.reset();
        sim.people.populate(city.people);
        sim.warmUp(city.wild);
    }
    showHistory();
}

function undo(): void {
    history.undo();
    bringBack();
}

function redo(): void {
    history.redo();
    bringBack();
}

$("undo").addEventListener("click", undo);
$("redo").addEventListener("click", redo);

const isBlank = () => world.cells.every((c) => c === EMPTY);

function replaceMap(next: Uint32Array, message: string, people = Infinity, wild?: Record<string, number>): void {
    const before = { cells: world.cells.slice(), people: sim.people.count, wild: sim.wild };
    const undoable = !isBlank();
    history.replace(next);
    refresh();
    sim.reset();
    sim.people.populate(people);
    sim.warmUp(wild);
    known = [before, { cells: next, people: sim.people.count, wild: sim.wild }];
    showPopulation();
    showHistory();
    $("menu").hidePopover();
    toast(undoable ? `${message} Undo brings your city back.` : message);
}

const newTown = () => replaceMap(generateTown(world.w, world.h), "Seaside town.");
const newLandscape = (seed: number) => replaceMap(generateLandscape(world.w, world.h, seed), "New landscape.");
const randomSeed = () => Math.floor(Math.random() * 1e6);

$("new-town").addEventListener("click", newTown);
$("new-land").addEventListener("click", () => newLandscape(randomSeed()));
$("new-blank").addEventListener("click", () => replaceMap(new Uint32Array(world.w * world.h), "Blank canvas."));

function addTemplate(label: string, cells: Uint32Array, choose: () => void): void {
    const sample = new World();
    sample.load(cells);
    const picture = new Painter(sample);
    picture.update(sim.clock.year);
    $("template-list").append(swatch(label, picture.canvas, choose));
}

/** Offers the templates for as long as nothing has been drawn. */
function showTemplates(): void {
    const blank = isBlank();
    $("templates").hidden = !blank;
    if (!blank || $("template-list").childElementCount > 0) return;
    const seed = randomSeed();
    addTemplate("Seaside town", generateTown(world.w, world.h), newTown);
    addTemplate("Landscape", generateLandscape(world.w, world.h, seed), () => newLandscape(seed));
}

/** Screen pixels for each drawn pixel in a saved picture. */
const PICTURE_SCALE = 6;

function download(blob: Blob, name: string): void {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

$("save-image").addEventListener("click", () => {
    const canvas = document.createElement("canvas");
    const whole = new Camera(world.w * 8, world.h * 8);
    canvas.width = world.w * PICTURE_SCALE;
    canvas.height = world.h * PICTURE_SCALE;
    whole.resize(canvas.width, canvas.height);
    whole.zoomTo(PICTURE_SCALE);
    painter.update(sim.clock.year);
    scene.draw(canvas.getContext("2d")!, whole, null);
    canvas.toBlob((blob) => {
        if (blob) download(blob, "city.png");
        else toast("The picture could not be made.");
    });
    $("menu").hidePopover();
});

$("save-file").addEventListener("click", () => {
    download(new Blob([snapshot()], { type: "application/json" }), "city.json");
    $("menu").hidePopover();
});

const file = $<HTMLInputElement>("file");
$("open-file").addEventListener("click", () => file.click());
file.addEventListener("change", async () => {
    const picked = file.files?.[0];
    file.value = "";
    if (!picked) return;
    const data = parseSave(await picked.text(), world.w, world.h);
    if (!data) {
        toast("That file is not a saved city. Choose a file made with Save to a file.");
        return;
    }
    replaceMap(data.cells, "City opened.", data.people, data.wild);
    sim.clock.hour = data.hour;
    sim.clock.year = data.year;
});

// Map input

function draw(changes: Map<number, Cell>): void {
    const changed = [...changes].filter(([i, c]) => world.cells[i] !== c);
    if (changed.length === 0) return;
    history.apply(changed);
    for (let k = Math.min(6, changed.length); k > 0; k--) sim.dust(pick(changed)![0]);
}

const input = new MapInput(view, camera, world, tool, {
    paint(cells) {
        const ink = inkCell();
        draw(new Map([...cells].map((i) => [i, speckled ? speckle(ink, i % world.w, Math.floor(i / world.w)) : ink])));
    },
    place: (piece, origin) => draw(stampCells(world, piece, origin)),
    copy(from, to) {
        const piece = copyStamp(world, from, to);
        if (!piece) return;
        addStamp(COPIED, piece);
        holdStamp(COPIED, piece);
        $("stamps").scrollLeft = 0;
    },
    finish() {
        history.commit();
        showHistory();
    },
    abandon: () => history.cancel(),
    pickUp(at) {
        const found = world.cells[at.y * world.w + at.x];
        chooseMaterial(materialOf(found));
        if (found === EMPTY) return;
        // A speckled pixel stands for the plain colour it came from.
        const plain = speckled ? shadesOf(chosen).find((c) => similar(cell(chosen, c), found)) : undefined;
        mixColour(plain ?? colourOf(found));
    },
});

const pressed = new Set<string>();
const PAN: Record<string, [number, number]> = {
    w: [0, 1], arrowup: [0, 1], s: [0, -1], arrowdown: [0, -1],
    a: [1, 0], arrowleft: [1, 0], d: [-1, 0], arrowright: [-1, 0],
};

/** Steps through the paintbox, with the eraser at the end. */
function nextMaterial(by: number): void {
    const ids = [...swatches.keys()];
    chooseMaterial(ids[(ids.indexOf(chosen) + by + ids.length) % ids.length]);
}

window.addEventListener("keydown", (e) => {
    const key = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        if (key === "z") {
            e.preventDefault();
            if (e.shiftKey) redo();
            else undo();
        } else if (key === "y") {
            e.preventDefault();
            redo();
        }
        return;
    }
    const target = e.target as HTMLElement;
    if (target.id === "mix") return;
    // Arrow keys belong to the time slider while it has focus, and space to buttons.
    if (target === hour && key.startsWith("arrow")) return;
    if (key === " ") {
        if (target instanceof HTMLButtonElement) return;
        e.preventDefault();
        input.spaceHeld = true;
        return;
    }
    if (PAN[key]) {
        pressed.add(key);
        return;
    }
    if (key === "escape" && tool.mode === "stamp") holdStamp(null);
    else if (key >= "1" && key <= "9" && tool.mode !== "stamp") {
        const shade = shadesOf(chosen)[Number(key) - 1];
        if (shade !== undefined) chooseColour(shade);
    } else if (key === "0") chooseMaterial(ERASER);
    else if (key === "q") nextMaterial(-1);
    else if (key === "e") nextMaterial(1);
    else if (key === "t") setMode("stamp");
    else if (key === "x") flip();
    else if (key === "g") scene.grid = !scene.grid;
    else if (key === "b") setMode("brush");
    else if (key === "v") setMode("box");
    else if (key === "f") setMode("fill");
    else if (key === "[") resizeBrush(-1);
    else if (key === "]") resizeBrush(1);
    else if (key === "p") setSpeed(speed === 0 ? lastSpeed : 0);
    else if (key === "+" || key === "=") camera.zoomBy(1);
    else if (key === "-") camera.zoomBy(-1);
});
window.addEventListener("keyup", (e) => {
    pressed.delete(e.key.toLowerCase());
    if (e.key === " ") input.spaceHeld = false;
});
window.addEventListener("blur", () => {
    pressed.clear();
    input.spaceHeld = false;
});

function resize(): void {
    const ratio = window.devicePixelRatio || 1;
    view.width = Math.round(view.clientWidth * ratio);
    view.height = Math.round(view.clientHeight * ratio);
    camera.resize(view.width, view.height);
}
window.addEventListener("resize", resize);

// Start

showSize();
setMode("brush");
setSpeed(matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 1);
showSeason(sim.clock.season);
showPopulation();
showTemplates();
showHistory();
sim.warmUp(restored?.wild);
resize();
camera.zoomTo(Math.max(3, Math.round(Math.max(view.width / 300, view.height / 190))));

let last = performance.now();
let lastCount = 0;

function frame(now: number): void {
    const real = Math.min(0.1, (now - last) / 1000);
    last = now;
    for (const key of pressed) camera.panBy(PAN[key][0] * real * 900, PAN[key][1] * real * 900);
    refresh();
    sim.clock.settle(real);
    if (!holdingTime) for (let k = 0; k < speed; k++) sim.update(real);
    sim.updatePuffs(real);
    painter.update(sim.clock.year);
    scene.draw(ctx, camera, input.preview);
    showTime();
    showTag(real);
    if (now - lastCount > 500) {
        lastCount = now;
        showPopulation();
        const news = sim.news.shift();
        if (news) toast(news);
    }
    requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

if (import.meta.env.DEV) Object.assign(window, { city: { world, layout, sim, camera, painter, scene, setSpeed, history } });
