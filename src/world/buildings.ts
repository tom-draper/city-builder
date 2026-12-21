import { brighten, cell, parseColour, type Cell } from "./cell";
import { M } from "./materials";

export type Paints = { roof: string; wall: string; door: string };

const BRICK = "#7a4434";

/** What each letter in the drawings below stands for. */
function letter(c: string, p: Paints): Cell {
    const tint = (material: number, colour: string, f = 1) => cell(material, brighten(parseColour(colour), f));
    switch (c) {
        case "l": return tint(M.Roof, p.roof, 1.18);
        case "r": return tint(M.Roof, p.roof);
        case "R": return tint(M.Roof, p.roof, 0.82);
        case "k": return tint(M.Roof, p.roof, 0.62);
        case "w": return tint(M.Wall, p.wall);
        case "W": return tint(M.Wall, p.wall, 0.86);
        case "g": return tint(M.Window, "#7fc4dd");
        case "G": return tint(M.Window, "#5ba3c4");
        case "d": return tint(M.Door, p.door);
        case "c": return tint(M.Chimney, BRICK);
        case "C": return tint(M.Chimney, BRICK, 0.7);
        case "s": return tint(M.Wall, "#fbf6e6");
        case "a": return tint(M.Roof, p.door);
        case "b": return tint(M.Barn, "#a8352c");
        case "B": return tint(M.Barn, "#8c2a24");
        case "D": return tint(M.Barn, "#5a4230");
        case "o": return tint(M.Barn, "#f4f1e4");
        case "L": return tint(M.Lamp, "#ffe08a");
        default: return 0;
    }
}

export const DRAWINGS = {
    cottage: [
        ".......c..",
        ".lllllllC.",
        "lrrrrrrrrl",
        "rRrrRrrRrr",
        "rrrRrrRrrR",
        "kkkkkkkkkk",
        ".wwwwwwww.",
        ".wggwdwgw.",
        ".wGGwdwGw.",
    ],
    house: [
        "..c.........",
        "..Cllllllll.",
        ".lrrrrrrrrrl",
        ".rRrrRrrRrrr",
        ".rrrRrrRrrRr",
        ".kkkkkkkkkkk",
        "..wwwwwwwwW.",
        "..wggwggwgW.",
        "..wGGwGGwGW.",
        "..wwwwwwwwW.",
        "..wggwddwgW.",
        "..wGGwddwGW.",
    ],
    villa: [
        "...........c....",
        "..lllllll..C....",
        ".lrrrrrrrllllll.",
        "lrRrrRrrrrrrrrrl",
        "rrrrRrrRrrrRrrRr",
        "rrRrrRrrkkkkkkkk",
        "kkkkkkkkwwwwwwwW",
        ".wwwwwwwwggwggwW",
        ".wggwggwwGGwGGwW",
        ".wGGwGGwwwwwwwwW",
        ".wwwwwwwwggwddwW",
        ".wggwggwwGGwddwW",
    ],
    shop: [
        "RRRRRRRRRRRRRRRR",
        "RlrrrrrrrrrrrrrR",
        "RrrrkkrrrrrrlrrR",
        "RrrrkkrrrrrrrrrR",
        "RrrrrrrrrrrrrrrR",
        "RRRRRRRRRRRRRRRR",
        "wsssssssssssssww",
        "asasasasasasasas",
        "asasasasasasasas",
        "wGggggwddwggggGw",
        "wGGgggwddwgggGGw",
    ],
    flats: [
        "kkkkkkkkkkkkkk",
        "krrrrrrrrccrrk",
        "krllrrrrrCCrrk",
        "krllrrrrrrrrrk",
        "krrrrrrrrrrrrk",
        "kkkkkkkkkkkkkk",
        "wwwwwwwwwwwwwW",
        "wggwggwggwggwW",
        "wGGwGGwGGwGGwW",
        "wwwwwwwwwwwwwW",
        "wggwggwggwggwW",
        "wGGwGGwGGwGGwW",
        "wwwwwwwwwwwwwW",
        "wggwggwggwggwW",
        "wGGwGGwGGwGGwW",
        "wwwwwwwwwwwwwW",
        "wggwggwggwggwW",
        "wGGwGGwGGwGGwW",
        "wwwwwwwwwwwwwW",
        "wggwggddwggwwW",
        "wGGwGGddwGGwwW",
    ],
    tower: [
        ".....LL.....",
        "kkkkkkkkkkkk",
        "krrrrrrrrrrk",
        "krlrrrrrrRrk",
        "krrrrrrrrrrk",
        "kkkkkkkkkkkk",
        "wgGgGgGgGgGW",
        "wgGgGgGgGgGW",
        "wwwwwwwwwwwW",
        "wgGgGgGgGgGW",
        "wgGgGgGgGgGW",
        "wwwwwwwwwwwW",
        "wgGgGgGgGgGW",
        "wgGgGgGgGgGW",
        "wwwwwwwwwwwW",
        "wgGgGgGgGgGW",
        "wgGgGgGgGgGW",
        "wwwwwwwwwwwW",
        "wgGgGgGgGgGW",
        "wgGgGgGgGgGW",
        "wwwwwwwwwwwW",
        "wgGgGgGgGgGW",
        "wgGgGgGgGgGW",
        "wwwwwwwwwwwW",
        "wgGgwddwgGgW",
        "wgGgwddwgGgW",
    ],
    church: [
        "....ll..............",
        "....lr..............",
        "...lrrR.............",
        "...lrrR.............",
        "..lrrrrRlllllllllll.",
        "..wwwwwWrrrrrrrrrrrl",
        "..wwggwWrRrrRrrRrrRr",
        "..wwGGwWrrrRrrRrrRrr",
        "..wwwwwWkkkkkkkkkkkk",
        "..wwwwwWwwwwwwwwwww.",
        "..wwwwwWwgwwgwwgwwg.",
        "..wwddwWwGwwGwwGwwG.",
        "..wwddwWwwwwwwwwwww.",
    ],
    barn: [
        "...bbbbbbbbbbbb...",
        ".bbbbbbbbbbbbbbbb.",
        "bbbBbbbBbbbBbbbBbb",
        "BBBBBBBBBBBBBBBBBB",
        "bbbbbbbbbbbbbbbbbb",
        "bBbbbooooooobbbbBb",
        "bBbbboDDoDDobbbbBb",
        "bBbbboDoDoDobbbbBb",
        "bBbbboDDoDDobbbbBb",
    ],
    terminal: [
        "kkkkkkkkkkkkkkkkkkkkkkkkkkkk",
        "krrrrrrrrrrrrrrrrrrrrrrrrrrk",
        "krllrrrrrrllrrrrrrllrrrrrrrk",
        "krrrrrrrrrrrrrrrrrrrrrrrrrrk",
        "kkkkkkkkkkkkkkkkkkkkkkkkkkkk",
        "wggggggggggggggggggggggggggW",
        "wGgGgGgGgGgGgGgGgGgGgGgGgGgW",
        "wwwwwwwwwwwwwwwwwwwwwwwwwwwW",
        "wggggwggggwdddwggggwggggwggW",
        "wGgGgwGgGgwdddwGgGgwGgGgwGgW",
    ],
} satisfies Record<string, string[]>;

export type Drawing = keyof typeof DRAWINGS;

export function drawing(name: Drawing, paints: Paints): { w: number; h: number; cells: Cell[]; door: number } {
    const rows: string[] = DRAWINGS[name];
    const last = rows[rows.length - 1];
    return {
        w: rows[0].length,
        h: rows.length,
        cells: rows.flatMap((row) => [...row].map((c) => letter(c, paints))),
        door: Math.max(last.indexOf("d"), last.indexOf("D")),
    };
}
