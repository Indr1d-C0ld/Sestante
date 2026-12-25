import type { TreeReading } from "./analyze.ts";

/**
 * Trees against the global canopy height map (server/canopy.ts). A height read from the plate, by shadow or by crown,
 * says almost nothing about the single tree: national laser surveys of thirteen cities gave a correlation near zero. The
 * canopy map follows the laser, though it reads tall trees low; so its number goes through a line fitted on 4,362 trees
 * of those cities. The figures are in the README, "Alberi", with the cities where it does worse.
 */
export type CanopyMap = { cells: Uint8Array; cols: number; rows: number; /** Metres per cell, eastward and southward. */ cellX: number; cellZ: number; date: string | null };

export const UNKNOWN = 255;
/** Under three metres neither the laser check nor the map calls it a tree. */
export const SEEN = 3;
const BASE = 4.8;
const SLOPE = 0.65;
/** The laser's median over the mapped trees the canopy map does not see: street trees, small and pruned. */
const UNSEEN_HEIGHT = 6.5;

export const heightFromMap = (metres: number) => (metres >= SEEN ? BASE + SLOPE * metres : UNSEEN_HEIGHT);

/** The tallest point within `r` metres of a point; null where the map says nothing. */
export function topWithin(map: CanopyMap, x: number, y: number, r: number): number | null {
  const reach = Math.max(r, map.cellX, map.cellZ);
  let top = -1;
  for (let j = Math.max(0, Math.floor((y - reach) / map.cellZ)); j <= Math.min(map.rows - 1, Math.floor((y + reach) / map.cellZ)); j++) {
    for (let i = Math.max(0, Math.floor((x - reach) / map.cellX)); i <= Math.min(map.cols - 1, Math.floor((x + reach) / map.cellX)); i++) {
      if (((i + 0.5) * map.cellX - x) ** 2 + ((j + 0.5) * map.cellZ - y) ** 2 > reach * reach) continue;
      const v = map.cells[j * map.cols + i]!;
      if (v !== UNKNOWN && v > top) top = v;
    }
  }
  return top < 0 ? null : top;
}

export type CanopyCheck = { measured: number; removed: number; added: number };

/**
 * Heights for the trees nobody measured, in place; then out go the trees read from the plate where the map sees nothing
 * standing, and, on a plate without leaves, in come those only the map shows. `blocked` marks, on the map's own cells,
 * where no tree may be added: buildings, water. A height written on the map stays, and so does every mapped tree.
 */
export function checkTrees(trees: TreeReading[], map: CanopyMap, options: { leafless: boolean; blocked: Uint8Array }): { trees: TreeReading[]; check: CanopyCheck } {
  let measured = 0;
  const kept = trees.filter((tree) => {
    const wide = topWithin(map, tree.x, tree.y, tree.r + 3);
    if (wide == null) return true;
    if (tree.source === "ripresa" && wide < SEEN) return false;
    if (tree.origin === "mappa") return true;
    const top = topWithin(map, tree.x, tree.y, tree.r + 1.5) ?? 0;
    tree.plateH = tree.h;
    // A crown much wider than the tree is tall would read as a mushroom.
    tree.h = Math.max(tree.r * 1.4, heightFromMap(top));
    tree.origin = top >= SEEN ? "carta delle chiome" : "tipica";
    measured++;
    return true;
  });
  const added = options.leafless ? missingTrees(kept, map, options.blocked) : [];
  return { trees: [...kept, ...added], check: { measured, removed: trees.length - kept.length, added: added.length } };
}

const MIN_PEAK = 5;
const MAX_TREES = 9000;

/** One tree for each top of the canopy map that no crown covers yet, tallest first, with a crown sized on its height. */
function missingTrees(trees: TreeReading[], map: CanopyMap, blocked: Uint8Array): TreeReading[] {
  const { cells, cols, rows, cellX, cellZ } = map;
  const height = (k: number) => (cells[k] === UNKNOWN || blocked[k] ? 0 : cells[k]!);
  const taken = new Uint8Array(cells.length);
  const disc = (x: number, y: number, r: number, visit: (k: number) => void) => {
    for (let j = Math.max(0, Math.floor((y - r) / cellZ)); j <= Math.min(rows - 1, Math.floor((y + r) / cellZ)); j++)
      for (let i = Math.max(0, Math.floor((x - r) / cellX)); i <= Math.min(cols - 1, Math.floor((x + r) / cellX)); i++)
        if (((i + 0.5) * cellX - x) ** 2 + ((j + 0.5) * cellZ - y) ** 2 <= r * r) visit(j * cols + i);
  };
  for (const tree of trees) disc(tree.x, tree.y, tree.r, (k) => (taken[k] = 1));
  const near = Math.max(1, Math.round(2 / cellX));
  const peaks: number[] = [];
  for (let j = 4; j < rows - 4; j++) {
    for (let i = 4; i < cols - 4; i++) {
      const k = j * cols + i;
      const v = height(k);
      if (v < MIN_PEAK || taken[k]) continue;
      let top = true;
      for (let b = -near; top && b <= near; b++) for (let a = -near; top && a <= near; a++) if (j + b >= 0 && j + b < rows && i + a >= 0 && i + a < cols && height(k + b * cols + a) > v) top = false;
      if (top) peaks.push(k);
    }
  }
  peaks.sort((a, b) => height(b) - height(a) || a - b);
  const color = typicalColor(trees);
  const out: TreeReading[] = [];
  for (const k of peaks) {
    if (taken[k] || trees.length + out.length >= MAX_TREES) continue;
    const h = heightFromMap(cells[k]!);
    const r = 1.4 + 0.16 * h;
    const x = ((k % cols) + 0.5) * cellX;
    const y = (Math.floor(k / cols) + 0.5) * cellZ;
    let n = 0;
    let busy = 0;
    let green = 0;
    disc(x, y, r, (q) => {
      n++;
      if (taken[q]) busy++;
      if (cells[q] !== UNKNOWN && cells[q]! >= SEEN) green++;
    });
    if (busy > n * 0.35 || green < n * 0.5) continue;
    disc(x, y, r, (q) => (taken[q] = 1));
    out.push({ x, y, r, h, origin: "carta delle chiome", color, kind: 0, source: "carta" });
  }
  return out;
}

/** The plate shows a bare tree as the street under it: an added tree takes the middle colour of those read here. */
function typicalColor(trees: TreeReading[]): [number, number, number] {
  if (trees.length < 10) return [0.2, 0.3, 0.14];
  const middle = (c: 0 | 1 | 2) => trees.map((tree) => tree.color[c]).sort((a, b) => a - b)[trees.length >> 1]!;
  return [middle(0), middle(1), middle(2)];
}
