import "@fontsource/jersey-15/400.css";
import "./ui/style.css";
import { MapInput, type Mode, type Tool } from "./input";
import { Camera } from "./render/camera";
import { Painter } from "./render/painter";
import { Scene } from "./render/scene";
import { paintSwatch } from "./render/swatch";
import { SEASONS } from "./sim/clock";
import { Simulation } from "./sim/simulation";
import { SkyStrip } from "./ui/sky-strip";
import { generateLandscape, generateTown } from "./world/generate";
import { History } from "./world/history";
import { Layout } from "./world/layout";
import { pick } from "./world/random";
import { parseSave, readStorage, serialise, writeStorage } from "./world/save";
import { PALETTE, T, type TileInfo } from "./world/tiles";
import { World } from "./world/world";

const $ = <E extends HTMLElement>(id: string) => document.getElementById(id) as E;
const MAX_BRUSH = 12;

// World

const world = new World();
const saved = readStorage();
const restored = saved ? parseSave(saved, world.w, world.h) : null;
world.load(restored?.tiles ?? generateTown(world.w, world.h));
const history = new History(world);
const layout = new Layout(world);
const sim = new Simulation(world, layout);
if (restored) {
    sim.clock.hour = restored.hour;
    sim.clock.year = restored.year;
}

const painter = new Painter(world, layout);
painter.paintAll(sim.clock.year);
const scene = new Scene(world, layout, sim, painter);
const camera = new Camera(world.w * 8, world.h * 8);
const view = $<HTMLCanvasElement>("view");
const ctx = view.getContext("2d", { alpha: false })!;

let seenRevision = world.revision;

/** Brings everything derived from the tiles up to date after an edit. */
function refresh(): void {
    if (world.revision === seenRevision) return;
    seenRevision = world.revision;
    layout.update();
    painter.sync(sim.clock.year);
    sim.worldChanged();
    showPopulation();
    saveSoon();
}

// Saving

let saveTimer = 0;
let storageWorks = true;

function snapshot(): string {
    return serialise(world.w, world.h, world.tiles, sim.clock.hour, sim.clock.year);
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

const tiles = PALETTE.flat();
const sizes = new Map(tiles.map((t) => [t.type, t.brush]));
const tool: Tool = { type: T.Road, size: sizes.get(T.Road)!, mode: "brush" };
const swatches = new Map<number, HTMLButtonElement>();

function press(buttons: Iterable<[unknown, HTMLButtonElement]>, active: unknown): void {
    for (const [key, b] of buttons) b.setAttribute("aria-pressed", String(key === active));
}

function selectTile(info: TileInfo): void {
    tool.type = info.type;
    tool.size = sizes.get(info.type)!;
    press(swatches, info.type);
    swatches.get(info.type)!.scrollIntoView({ block: "nearest", inline: "nearest" });
    $("hint").textContent = info.hint;
    showSize();
}

function showSize(): void {
    $("size").textContent = String(tool.size);
    $<HTMLButtonElement>("smaller").disabled = tool.size <= 1;
    $<HTMLButtonElement>("larger").disabled = tool.size >= MAX_BRUSH;
}

function resizeBrush(by: number): void {
    tool.size = Math.max(1, Math.min(MAX_BRUSH, tool.size + by));
    sizes.set(tool.type, tool.size);
    showSize();
}

for (const group of PALETTE) {
    const div = document.createElement("div");
    for (const info of group) {
        const button = document.createElement("button");
        button.className = "swatch";
        button.title = `${info.label} (${info.key.toUpperCase()})`;
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 20;
        canvas.setAttribute("aria-hidden", "true");
        button.append(canvas, info.label);
        button.addEventListener("click", () => selectTile(info));
        swatches.set(info.type, button);
        div.append(button);
    }
    $("palette").append(div);
}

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

const showMode = segments<Mode>("modes", [["brush", "Brush", "Brush (B)"], ["box", "Box", "Box (V)"], ["fill", "Fill", "Fill (F)"]], setMode);

function setMode(mode: Mode): void {
    tool.mode = mode;
    showMode(mode);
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

let swatchYear = -1;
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
    // Repainting the palette is cheap enough to do a few times each season.
    const step = Math.floor(clock.year * 4);
    if (step !== swatchYear) {
        swatchYear = step;
        for (const [type, b] of swatches) paintSwatch(b.querySelector("canvas")!, type, clock.year);
    }
}

function showPopulation(): void {
    const n = layout.population;
    $("population").textContent = n === 0 ? "No people yet" : n === 1 ? "1 person" : `${n.toLocaleString()} people`;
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

function undo(): void {
    history.undo();
    showHistory();
}

function redo(): void {
    history.redo();
    showHistory();
}

$("undo").addEventListener("click", undo);
$("redo").addEventListener("click", redo);

function replaceMap(next: Uint8Array, message: string): void {
    history.replace(next);
    refresh();
    sim.reset();
    sim.warmUp();
    showHistory();
    $("menu").hidePopover();
    toast(message);
}

$("new-town").addEventListener("click", () => replaceMap(generateTown(world.w, world.h), "Back to the seaside town. Undo brings your city back."));
$("new-land").addEventListener("click", () =>
    replaceMap(generateLandscape(world.w, world.h, Math.floor(Math.random() * 1e6)), "New landscape. Undo brings your city back."),
);
$("new-blank").addEventListener("click", () => replaceMap(new Uint8Array(world.w * world.h), "Blank paper. Undo brings your city back."));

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
    canvas.width = world.w * 8 * whole.scale;
    canvas.height = world.h * 8 * whole.scale;
    whole.resize(canvas.width, canvas.height);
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
    const chosen = file.files?.[0];
    file.value = "";
    if (!chosen) return;
    const data = parseSave(await chosen.text(), world.w, world.h);
    if (!data) {
        toast("That file is not a saved city. Choose a file made with Save to a file.");
        return;
    }
    replaceMap(data.tiles, "City opened. Undo brings the last one back.");
    sim.clock.hour = data.hour;
    sim.clock.year = data.year;
});

// Map input

const input = new MapInput(view, camera, world, tool, {
    paint(indices, type) {
        const changed = [...indices].filter((i) => world.tiles[i] !== type);
        if (changed.length === 0) return;
        history.apply(changed, type);
        for (let k = Math.min(8, changed.length); k > 0; k--) sim.dust(pick(changed)!);
    },
    finish() {
        history.commit();
        showHistory();
    },
    abandon: () => history.cancel(),
    pickUp(type) {
        const info = tiles.find((t) => t.type === type);
        if (info) selectTile(info);
    },
});

const held = new Set<string>();
const PAN: Record<string, [number, number]> = {
    w: [0, 1], arrowup: [0, 1], s: [0, -1], arrowdown: [0, -1],
    a: [1, 0], arrowleft: [1, 0], d: [-1, 0], arrowright: [-1, 0],
};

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
    // Arrow keys belong to the time slider while it has focus, and space to buttons.
    if (target === hour && key.startsWith("arrow")) return;
    if (key === " ") {
        if (target instanceof HTMLButtonElement) return;
        e.preventDefault();
        input.spaceHeld = true;
        return;
    }
    if (PAN[key]) {
        held.add(key);
        return;
    }
    const info = tiles.find((t) => t.key === key);
    if (info) selectTile(info);
    else if (key === "b") setMode("brush");
    else if (key === "v") setMode("box");
    else if (key === "f") setMode("fill");
    else if (key === "[") resizeBrush(-1);
    else if (key === "]") resizeBrush(1);
    else if (key === "p") setSpeed(speed === 0 ? lastSpeed : 0);
    else if (key === "+" || key === "=") camera.zoomTo(camera.scale + 1);
    else if (key === "-") camera.zoomTo(camera.scale - 1);
});
window.addEventListener("keyup", (e) => {
    held.delete(e.key.toLowerCase());
    if (e.key === " ") input.spaceHeld = false;
});
window.addEventListener("blur", () => {
    held.clear();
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

selectTile(tiles.find((t) => t.type === tool.type)!);
setMode("brush");
setSpeed(matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 1);
showSeason(sim.clock.season);
showPopulation();
showHistory();
sim.warmUp();
resize();
camera.zoomTo(Math.max(2, Math.round(Math.max(view.width / 760, view.height / 480))));

let last = performance.now();

function frame(now: number): void {
    const real = Math.min(0.1, (now - last) / 1000);
    last = now;
    for (const key of held) camera.panBy(PAN[key][0] * real * 900, PAN[key][1] * real * 900);
    refresh();
    sim.clock.settle(real);
    if (!holdingTime) for (let k = 0; k < speed; k++) sim.update(real);
    sim.updatePuffs(real);
    painter.followSeason(sim.clock.year, 1500);
    scene.draw(ctx, camera, input.preview);
    showTime();
    requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

if (import.meta.env.DEV) Object.assign(window, { city: { world, layout, sim, camera, painter, scene, setSpeed, history } });
