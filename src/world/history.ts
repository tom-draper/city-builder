import type { World } from "./world";

type Edit = Map<number, { before: number; after: number }>;

const LIMIT = 200;

/** Undo and redo, one step per stroke. */
export class History {
    private undoStack: Edit[] = [];
    private redoStack: Edit[] = [];
    private open: Edit = new Map();

    constructor(private world: World) {}

    apply(indices: Iterable<number>, type: number): void {
        for (const i of indices) {
            const before = this.world.tiles[i];
            if (before === type) continue;
            const existing = this.open.get(i);
            this.open.set(i, { before: existing?.before ?? before, after: type });
            this.world.setIndex(i, type);
        }
    }

    /** Ends the current stroke. Returns true if it changed anything. */
    commit(): boolean {
        if (this.open.size === 0) return false;
        this.undoStack.push(this.open);
        if (this.undoStack.length > LIMIT) this.undoStack.shift();
        this.redoStack = [];
        this.open = new Map();
        return true;
    }

    /** Abandons the current stroke, for example when a second finger turns it into a pinch. */
    cancel(): void {
        for (const [i, e] of this.open) this.world.setIndex(i, e.before);
        this.open = new Map();
    }

    /** Replaces the whole map as a single undoable step. */
    replace(tiles: ArrayLike<number>): void {
        this.commit();
        for (let i = 0; i < this.world.tiles.length; i++) this.apply([i], tiles[i]);
        this.commit();
    }

    undo(): boolean {
        this.commit();
        const edit = this.undoStack.pop();
        if (!edit) return false;
        for (const [i, e] of edit) this.world.setIndex(i, e.before);
        this.redoStack.push(edit);
        return true;
    }

    redo(): boolean {
        const edit = this.redoStack.pop();
        if (!edit) return false;
        for (const [i, e] of edit) this.world.setIndex(i, e.after);
        this.undoStack.push(edit);
        return true;
    }

    get canUndo(): boolean {
        return this.undoStack.length > 0;
    }

    get canRedo(): boolean {
        return this.redoStack.length > 0;
    }
}
