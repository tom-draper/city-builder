export const T = {
    Empty: 0,
    Grass: 1,
    Water: 2,
    Sand: 3,
    Forest: 4,
    Road: 5,
    Path: 6,
    House: 7,
    Flats: 8,
    Shop: 9,
    Farm: 10,
    Crops: 11,
    Fishing: 12,
    Hedge: 13,
    Fence: 14,
    Runway: 15,
} as const;

/** Returned when reading outside the map. */
export const OFF_MAP = 255;
export const TILE_TYPES = 16;
export const TILE_PX = 8;

export type TileInfo = {
    type: number;
    label: string;
    key: string;
    /** Brush size selected the first time the tile is picked. */
    brush: number;
    hint: string;
};

/** Palette groups, in display order. */
export const PALETTE: TileInfo[][] = [
    [
        { type: T.Grass, label: "Grass", key: "1", brush: 4, hint: "Animals graze here when a farm is close" },
        { type: T.Forest, label: "Forest", key: "2", brush: 3, hint: "Spreads slowly into nearby grass" },
        { type: T.Water, label: "Water", key: "3", brush: 4, hint: "Boats need open water to fish" },
        { type: T.Sand, label: "Sand", key: "4", brush: 3, hint: "People spend sunny days on it" },
    ],
    [
        { type: T.Road, label: "Road", key: "5", brush: 2, hint: "Two tiles wide gives cars a lane each way" },
        { type: T.Path, label: "Path", key: "6", brush: 1, hint: "Paths that meet across a road make a crossing" },
        { type: T.Runway, label: "Runway", key: "7", brush: 3, hint: "Planes land on strips at least 14 tiles long" },
    ],
    [
        { type: T.House, label: "House", key: "8", brush: 2, hint: "Homes send out cars and walkers" },
        { type: T.Flats, label: "Flats", key: "9", brush: 3, hint: "Taller, busier homes" },
        { type: T.Shop, label: "Shop", key: "0", brush: 4, hint: "Everyone wants to visit" },
        { type: T.Farm, label: "Farm", key: "q", brush: 3, hint: "Sheep and cows appear on grass beside it" },
        { type: T.Crops, label: "Crops", key: "e", brush: 4, hint: "Grow and get harvested with the seasons" },
        { type: T.Fishing, label: "Fishing hut", key: "r", brush: 2, hint: "Place beside water to launch boats" },
    ],
    [
        { type: T.Hedge, label: "Hedge", key: "t", brush: 1, hint: "Keeps animals and walkers in or out" },
        { type: T.Fence, label: "Fence", key: "y", brush: 1, hint: "Pens in the animals" },
        { type: T.Empty, label: "Eraser", key: "x", brush: 3, hint: "Back to blank paper" },
    ],
];

export function isBuilding(t: number): boolean {
    return t === T.House || t === T.Flats || t === T.Shop || t === T.Farm || t === T.Fishing;
}
