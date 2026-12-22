/** What a pixel is made of. The material decides how it behaves, its colour is entirely up to you. */
export const M = {
    Empty: 0,
    Grass: 1,
    Tree: 2,
    Flower: 3,
    Water: 4,
    Sand: 5,
    Soil: 6,
    Road: 7,
    Crossing: 8,
    Path: 9,
    Runway: 10,
    Roof: 11,
    Wall: 12,
    Window: 13,
    Door: 14,
    Chimney: 15,
    Lamp: 16,
    Barn: 17,
    Jetty: 18,
    Hedge: 19,
    Fence: 20,
    Paint: 21,
} as const;

export const OFF_MAP = 255;
export const MATERIALS = 22;

export type Material = {
    id: number;
    label: string;
    /** What the pixel does, in a few words. */
    hint: string;
    shades: string[];
};

export const PALETTE: { label: string; items: Material[] }[] = [
    {
        label: "Land",
        items: [
            { id: M.Grass, label: "Grass", hint: "People stroll here, animals graze, rabbits like it with flowers", shades: ["#7cc04b", "#6bb03f", "#8fce5c", "#5b9c38", "#a5d96a", "#4d8a35", "#b7c95a"] },
            { id: M.Tree, label: "Tree", hint: "A wood brings songbirds, a big quiet one brings deer", shades: ["#2f7d3b", "#3f9447", "#23632f", "#57a94f", "#1b4d2a", "#6d8f2f", "#e79bb8", "#7a5232"] },
            { id: M.Flower, label: "Flowers", hint: "Good for rabbits, gardens and walks, gone in winter", shades: ["#f2c230", "#e8505b", "#f59ac0", "#a06cd5", "#ffffff", "#f08a2c", "#d9b84a", "#9fc13d"] },
            { id: M.Water, label: "Water", hint: "Boats sail on big water, ducks like a pond with plants round it", shades: ["#3d9be0", "#2f86cf", "#5cb3ec", "#2470b5", "#86cdf2", "#1c5a99", "#3fb8b0"] },
            { id: M.Sand, label: "Sand", hint: "People walk here on nice days", shades: ["#f1dc9c", "#e5cb84", "#f8e9b9", "#d6b76d", "#c9a65e"] },
            { id: M.Soil, label: "Soil", hint: "Bare earth, rock or rubble", shades: ["#9a6b41", "#7f5533", "#b5875a", "#5f4028", "#8d8d86", "#70716c", "#aeaea6"] },
        ],
    },
    {
        label: "Ways",
        items: [
            { id: M.Road, label: "Road", hint: "Cars drive on the left, whatever the colour", shades: ["#4b4e57", "#3f424a", "#5a5d66", "#2f3138", "#f4f1e4", "#f4c531", "#d8453e", "#8a6f55"] },
            { id: M.Crossing, label: "Crossing", hint: "People cross, cars wait", shades: ["#f4f1e4", "#4b4e57", "#f4c531", "#d8453e", "#5a5d66"] },
            { id: M.Path, label: "Path", hint: "People prefer to walk here", shades: ["#d3cab6", "#bdb39c", "#e4dccb", "#a49b88", "#c98f6a", "#b0744f", "#8f8f8f"] },
            { id: M.Runway, label: "Runway", hint: "A strip 30 pixels or longer, with a building beside it and people to fly", shades: ["#5d6068", "#4f5259", "#f4f1e4", "#f4c531", "#6d7078"] },
        ],
    },
    {
        label: "Buildings",
        items: [
            { id: M.Roof, label: "Roof", hint: "Touching building pixels make one building", shades: ["#c04a3a", "#a43b2f", "#d9674e", "#5f6f8f", "#4c5a77", "#8a5a3c", "#d8a33f", "#4f8a78", "#e6e1d6", "#7c7c84"] },
            { id: M.Wall, label: "Wall", hint: "Part of a building", shades: ["#f0e4c8", "#dccba6", "#ffffff", "#c9785a", "#a85a42", "#b9c4cc", "#8f9ba6", "#f2b8a0", "#9ccac4", "#5b6470"] },
            { id: M.Window, label: "Window", hint: "Lights up at night", shades: ["#7fc4dd", "#5ba3c4", "#a9dcea", "#3f7f9f", "#2c4a63", "#f6d77a"] },
            { id: M.Door, label: "Door", hint: "Someone moves in once a building has one", shades: ["#6b3f28", "#2f6f9f", "#b0372f", "#2f7d4b", "#f2c230", "#2c2c34", "#ffffff"] },
            { id: M.Chimney, label: "Chimney", hint: "Smokes, most of all in winter", shades: ["#7a4434", "#5a3228", "#9a9a9a", "#3f3f46"] },
            { id: M.Barn, label: "Barn", hint: "Someone who works here keeps animals, and better land brings better ones", shades: ["#a8352c", "#8c2a24", "#c74b3b", "#f4f1e4", "#7b5a3c", "#5a4230"] },
        ],
    },
    {
        label: "Details",
        items: [
            { id: M.Lamp, label: "Lamp", hint: "Glows in its own colour at night", shades: ["#ffe08a", "#ffffff", "#ff9d4d", "#ff5f7a", "#7ae0ff", "#9dff8a", "#c58aff"] },
            { id: M.Jetty, label: "Jetty", hint: "People who live here keep their boats beside it", shades: ["#a9794c", "#8d6239", "#c4966a", "#6f4c2c"] },
            { id: M.Hedge, label: "Hedge", hint: "Keeps people and animals out", shades: ["#3b7a34", "#2f652a", "#4d8f42", "#255222"] },
            { id: M.Fence, label: "Fence", hint: "Keeps animals in when it runs all the way round", shades: ["#c79c64", "#a67c48", "#ffffff", "#7a5a34", "#55585f"] },
            { id: M.Paint, label: "Plain", hint: "Does nothing, looks however you like", shades: ["#1f1f27", "#ffffff", "#e8505b", "#f08a2c", "#f2c230", "#5bb04a", "#3d8fe0", "#8a5fd0", "#f59ac0", "#8f8f96"] },
        ],
    },
];

const INFO = new Map(PALETTE.flatMap((g) => g.items).map((m) => [m.id, m]));

export function material(id: number): Material | undefined {
    return INFO.get(id);
}

export function isBuilding(id: number): boolean {
    return (id >= M.Roof && id <= M.Chimney) || id === M.Barn;
}
