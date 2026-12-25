import { api, type LidarOffer } from "../core/api.ts";
import type { BenchReport, LidarReport } from "../core/types.ts";
import { castShadows, fitSunAltitude, maskScore, resampleMask, type SurfaceGrid } from "../vision/bench.ts";
import { leanFromSurface, type Lean } from "../vision/lean.ts";
import { distanceToRings, insideRings, nearRectangle, roofSurfaceAt, smoothRoof, STEEP_REACH, steepShape, steepShare } from "../core/roofs.ts";
import { familyId, SURVEY_PART, surveyedParts, towerCells } from "../core/lidarParts.ts";
import { heightBelongsTo, monumentOf } from "../core/monuments.ts";
import { skeletonDepth } from "../core/skeleton.ts";

const median = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b);
  return s[s.length >> 1] ?? 0;
};
import { errorStats } from "../vision/laser.ts";
import { fillGaps, hillshade, localRelief, standingHeight, type ReliefGrid, type StandingHeight } from "../vision/lidar.ts";
import { cellCentre, cellsInside, cellUnder, laySurvey, mapOffset, ownCells, readBeside, riseOf, roofPatch, type Survey } from "../vision/survey.ts";
import type { Building } from "./load.ts";
import type { Engine } from "../world/engine.ts";

/** Output size for a box: never finer than the survey, and never beyond what a browser holds comfortably. */
export function lidarSize(engine: Engine, offer: LidarOffer) {
  const p = engine.data.projection;
  const step = Math.max(offer.resolution, (Math.max(p.halfX, p.halfZ) * 2) / 2048);
  return { cols: Math.round((p.halfX * 2) / step), rows: Math.round((p.halfZ * 2) / step), cellX: (p.halfX * 2) / Math.round((p.halfX * 2) / step), cellZ: (p.halfZ * 2) / Math.round((p.halfZ * 2) / step) };
}

/**
 * The survey where this world stands: carried along with the map, so that an outline finds its own building. The plate
 * alone (`onPlate`) is another matter: what it shows on the ground is off by less than its roofs, and by an unknown amount.
 */
const surveyUnder = (engine: Engine, dsm: ArrayLike<number>, ground: ArrayLike<number>, cols: number, rows: number, onPlate = false) =>
  laySurvey(dsm, ground, cols, rows, engine.data.projection.halfX, engine.data.projection.halfZ, onPlate ? undefined : engine.data.frame);

export async function bareGround(engine: Engine, offer: LidarOffer): Promise<ReliefGrid & { filled: number }> {
  const { cols, rows, cellX, cellZ } = lidarSize(engine, offer);
  const raw = await api.lidarGrid(offer.id, "dtm", engine.data.spec.bbox, cols, rows);
  const { heights, filled } = fillGaps(raw, cols, rows);
  return { heights, cols, rows, cellX, cellZ, filled };
}

export function shadedCanvas(grid: ReliefGrid) {
  const shade = hillshade(grid);
  const out = document.createElement("canvas");
  out.width = grid.cols;
  out.height = grid.rows;
  const ctx = out.getContext("2d")!;
  const image = ctx.createImageData(grid.cols, grid.rows);
  for (let k = 0; k < shade.length; k++) {
    image.data[k * 4] = image.data[k * 4 + 1] = image.data[k * 4 + 2] = shade[k]!;
    image.data[k * 4 + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return out;
}

/** Blue rises above its surroundings, orange sinks below, grey is the land's own shape. Full colour at one metre. */
export function reliefCanvas(grid: ReliefGrid, radius = 15) {
  const relief = localRelief(grid, radius);
  const out = document.createElement("canvas");
  out.width = grid.cols;
  out.height = grid.rows;
  const ctx = out.getContext("2d")!;
  const image = ctx.createImageData(grid.cols, grid.rows);
  for (let k = 0; k < relief.length; k++) {
    const t = Math.max(-1, Math.min(1, relief[k]!));
    const a = Math.abs(t);
    const pole = t > 0 ? [57, 135, 229] : [217, 89, 38];
    image.data[k * 4] = 128 + (pole[0]! - 128) * a;
    image.data[k * 4 + 1] = 128 + (pole[1]! - 128) * a;
    image.data[k * 4 + 2] = 128 + (pole[2]! - 128) * a;
    image.data[k * 4 + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return out;
}

/** Of a roof no single eave and ridge explain, the share of steep steps up to which its surface is still drawn. */
const STEEP_ENOUGH = 0.05;

/**
 * A roof read from some of its cells: the ridge (95th percentile), the eave (median of what stands), and whether they make
 * one roof: ridge within 5 m of the median, median at least 60% of the ridge. A low annex beside a tall wing, or a crane,
 * turned into a rock.
 */
function readRoof(survey: Survey, cells: number[]) {
  const rises = cells.map((k) => riseOf(survey, k)).filter(Number.isFinite).sort((x, y) => x - y);
  const standing = rises.filter((v) => v > 1);
  const height = rises[Math.floor((rises.length - 1) * 0.95)] ?? 0;
  const eave = standing[Math.floor(standing.length * 0.5)] ?? 0;
  return { height, eave, cells: standing.length, sound: height - eave <= 5 && eave >= height * 0.6 };
}

/**
 * Heights from a surface model minus a ground model, footprint by footprint. A height written on the map is kept: the
 * comparison is what tells which of the two to trust. Surveys have their own date, which may be years from the plate's.
 */
export async function applyLidar(engine: Engine, offer: LidarOffer): Promise<LidarReport> {
  const { cols, rows } = lidarSize(engine, offer);
  const box = engine.data.spec.bbox;
  const [dsm, dtm] = await Promise.all([api.lidarGrid(offer.id, "dsm", box, cols, rows), api.lidarGrid(offer.id, "dtm", box, cols, rows)]);
  // Parts made by an earlier run of this, and the outlines they replaced, start over.
  engine.data.buildings = engine.data.buildings.filter((b) => !b.id.includes(SURVEY_PART));
  for (const b of engine.data.buildings) if (b.splitBySurvey) {
    b.hidden = false;
    b.splitBySurvey = false;
  }
  const laid = surveyUnder(engine, dsm, fillGaps(dtm, cols, rows).heights, cols, rows);
  const beside = mapOffset(laid, engine.data.buildings);
  const survey = readBeside(laid, beside);
  const differences = new Map<string, number[]>();
  const tallest: LidarReport["tallest"] = [];
  let changed = 0;
  let seen = 0;
  const built = new Uint8Array(cols * rows);
  const added: Building[] = [];
  for (const { b, row, cells } of standingBuildings(engine, survey)) {
    for (const k of cells) built[k] = 1;
    if (row.coverage < 0.5 || row.height < 2) continue;
    const given = b.source === "OSM height" || b.source === "ripresa";
    let roof = readRoof(survey, cells);
    // A mostly empty outline says little: what stands in it may be the neighbour's wall and nothing else.
    if (roof.cells * 2 < row.cells) roof.sound = false;
    // An outline holding bodies of different heights, or a courtyard, gives way to the parts the survey sees. So does one
    // whose roof would pass for sound with a one-storey shop under it, raised to the eave of the rest.
    const parts = !given && roof.cells >= 12 && !b.isPart && (!roof.sound || hasLowBody(survey, b, cells, roof.eave) || monumentOf(b.tags) === "culto") ? splitByParts(b, survey, roof.sound ? roof.eave : Infinity).parts : [];
    // Else the mismatch is mostly the wall next door, along the edge: the roof is read again from the cells further in.
    if (!roof.sound && !parts.length) {
      const inner = readRoof(survey, ownCells(survey, b.rings, cells));
      if (inner.cells >= 3 || inner.height < 2) roof = { ...inner, cells: roof.cells };
      // Only the neighbours stand here: whatever the map means was not there when the laser passed.
      if (roof.height < 2) continue;
    }
    seen++;
    differences.set(b.source, [...(differences.get(b.source) ?? []), b.height - roof.height]);
    tallest.push({ name: b.tags.name ?? "edificio", measured: roof.height, mapped: b.height, source: b.source });
    if (given) {
      // One height for a nave and its tower: it is kept by the body it belongs to, and the survey gives the other.
      const alone = b.source === "OSM height" && !b.isPart && monumentOf(b.tags) === "culto";
      const { whose, bodies } = alone && roof.cells >= 12 ? besideMapped(b, survey, engine.data.buildings.filter((part) => part.standsIn === b.id)) : { whose: null, bodies: [] };
      if (!whose) continue;
      changed++;
      added.push(...bodies);
      if (whose === "torre") {
        b.hidden = true;
        b.splitBySurvey = true;
      }
      continue;
    }
    changed++;
    const base = b.top - b.height;
    b.source = "LiDAR";
    b.confidence = 0.95;
    b.height = roof.height;
    b.top = base + roof.height;
    if (parts.length) {
      b.hidden = true;
      b.splitBySurvey = true;
      added.push(...parts);
      continue;
    }
    // The roof too: the eave at the roof's median height, the surface above it as surveyed. A lower eave pulled the walls
    // down to unmapped courtyards and low annexes inside the outline, and the roofs hung over them like curtains.
    const patch = roof.cells >= 12 ? smoothRoof(roofPatch(survey, b.rings[0]!)) : null;
    if (patch && (roof.sound || steepShare(patch, b.rings, roof.eave, roof.height) <= STEEP_ENOUGH)) {
      b.roofHeight = Math.max(0, roof.height - roof.eave);
      b.roofGrid = patch;
      b.roofShape = "rilevato";
      b.roofFrom = "LiDAR";
    } else if (!roof.sound && !(b.roofFrom === "mappa" && b.roofShape !== "flat")) {
      // Wells, walls and terraces no single roof explains: a flat top at the level most of it has. At the height of its
      // tallest corner it stood 5 to 9 m above the rest of itself. A dome or a spire the map draws keeps its shape.
      b.height = roof.eave;
      b.top = base + roof.eave;
      b.roofHeight = 0;
      b.roofGrid = undefined;
      b.roofShape = "flat";
      b.roofFrom = "LiDAR";
    }
    if (b.levels) b.levels = Math.max(1, Math.round((b.height - b.roofHeight) / 3.2));
  }
  engine.data.buildings.push(...added);
  engine.refreshBuildings();
  // Where the plate shows the roofs, too: a tree is read there, and the wall of a tower is not its crown.
  const onPlate = surveyUnder(engine, dsm, survey.ground, cols, rows, true);
  for (const b of engine.data.buildings) if (!b.hidden) for (const k of cellsInside(onPlate, b.rings)) built[k] = 1;
  const trees = surveyTrees(engine, onPlate, built);
  tallest.sort((a, b) => b.measured - a.measured);
  return {
    provider: offer.id,
    name: offer.name,
    at: new Date().toISOString(),
    seen,
    changed,
    bySource: [...differences].map(([label, errors]) => errorStats(label, errors)).sort((a, b) => b.n - a.n),
    tallest: tallest.slice(0, 8),
    trees,
    map: beside ?? undefined,
    parts: added.length ? { outlines: new Set(added.map((b) => familyId(b.id))).size, parts: added.length } : undefined,
  };
}

/** Taller than this over a town it is a tower or a crane, not a crown. */
const TALLEST_TREE = 40;

/**
 * Trees against the survey: each takes the highest point the laser saw under the inner part of its crown, away from
 * buildings. A tree read from the plate where the laser sees nothing taller than 3 m goes: per-tree heights read from
 * the plate had almost no relation to the laser's (correlation 0.0 to 0.4), and half of those trees stood on lawns,
 * hedges or shadows. Mapped trees stay, with the laser's height when it has one.
 */
function surveyTrees(engine: Engine, survey: Survey, built: Uint8Array) {
  let measured = 0;
  let removed = 0;
  const keep = engine.plate.trees.filter((tree) => {
    const top = tallestUnder(survey, tree, built);
    // Outside the survey, or all under buildings: nothing to say.
    if (top === -Infinity || top > TALLEST_TREE) return true;
    // As tall as a belfry and beside a building: more likely the belfry, a metre off its outline.
    if (top > 25 && besideBuilt(survey, tree, built)) return true;
    if (top > 3) {
      tree.h = top;
      tree.origin = "laser";
      tree.rawH = undefined;
      measured++;
      return true;
    }
    if (tree.source === "osm") return true;
    removed++;
    return false;
  });
  engine.plate.trees.splice(0, engine.plate.trees.length, ...keep);
  engine.refreshTrees();
  return { measured, removed };
}

/** Whether anything built stands within three metres of the inner part of a crown. */
function besideBuilt(survey: Survey, tree: { x: number; z: number; r: number }, built: Uint8Array) {
  const r = Math.max(survey.cellX, tree.r * 0.7) + 3;
  for (let z = tree.z - r; z <= tree.z + r; z += survey.cellZ) {
    for (let x = tree.x - r; x <= tree.x + r; x += survey.cellX) {
      const k = (x - tree.x) ** 2 + (z - tree.z) ** 2 > r * r ? -1 : cellUnder(survey, x, z);
      if (k >= 0 && built[k]) return true;
    }
  }
  return false;
}

/** The highest point the laser saw under the inner part of a crown, away from the cells in `skip`; -Infinity for none. */
function tallestUnder(survey: Survey, tree: { x: number; z: number; r: number }, skip?: Uint8Array) {
  const r = Math.max(survey.cellX, tree.r * 0.7);
  let top = -Infinity;
  for (let z = tree.z - r; z <= tree.z + r; z += survey.cellZ) {
    for (let x = tree.x - r; x <= tree.x + r; x += survey.cellX) {
      if ((x - tree.x) ** 2 + (z - tree.z) ** 2 > r * r) continue;
      const k = cellUnder(survey, x, z);
      if (k < 0 || skip?.[k]) continue;
      const v = riseOf(survey, k);
      if (Number.isFinite(v)) top = Math.max(top, v);
    }
  }
  return top;
}

/**
 * Cells at least `reach` cells from any mapped building. Next to a wall the survey's tall cells are often the building
 * itself (eaves, a misplaced outline, the plate's lean): only away from them is "tall" mostly trees.
 */
function clearOf(built: Uint8Array, cols: number, rows: number, reach: number) {
  const near = new Uint8Array(built.length);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      if (!built[j * cols + i]) continue;
      for (let dj = -reach; dj <= reach; dj++) {
        const jj = j + dj;
        if (jj < 0 || jj >= rows) continue;
        for (let di = -reach; di <= reach; di++) {
          const ii = i + di;
          if (ii >= 0 && ii < cols) near[jj * cols + ii] = 1;
        }
      }
    }
  }
  for (let k = 0; k < near.length; k++) near[k] = near[k] ? 0 : 1;
  return near;
}

/** Trees read from the plate or the canopy map that stand on something the survey sees taller than 3 m, anywhere under their crown. */
function treesOnTall(engine: Engine, survey: Survey) {
  const read = engine.plate.trees.filter((tree) => tree.source !== "osm");
  return read.length ? { n: read.length, onTall: read.filter((tree) => tallestUnder(survey, tree) > 3).length / read.length } : null;
}

/** Lower than the eave by a storey and by two fifths: another body, not the foot of a slope. */
const isLow = (height: number, eave: number) => height < 2.5 || (height < eave - 3 && height < eave * 0.6);

/** Whether an outline could hold a low body or a courtyard of 12 m2 or more, away from its edges. */
function hasLowBody(survey: Survey, b: Building, cells: number[], eave: number) {
  const low = cells.filter((k) => isLow(riseOf(survey, k), eave));
  const cell = survey.cellX * survey.cellZ;
  return low.length * cell >= 12 && ownCells(survey, b.rings, cells).filter((k) => isLow(riseOf(survey, k), eave)).length * cell >= 12;
}

/**
 * One footprint split into the parts the survey sees: wings, annexes, with courtyards left open. None when the split says
 * nothing new: a single part with no courtyard, or, under a roof sound as it is, no body much lower than its `eave`. Each part stands as a
 * building of its own (a part, as OpenStreetMap's building:part), with the parent's colour and tags, its own height, and
 * the surveyed roof when its roof is coherent, else a flat top at its median height.
 */
function splitByParts(b: Building, survey: Survey, eave: number): { parts: Building[]; towers: Building[] } {
  const none = { parts: [], towers: [] };
  const patch = roofPatch(survey, b.rings[0]!);
  const inside = new Uint8Array(patch.cols * patch.rows);
  for (let j = 0; j < patch.rows; j++) {
    for (let i = 0; i < patch.cols; i++) inside[j * patch.cols + i] = insideRings(patch.x0 + i * patch.cell, patch.z0 + j * patch.cell, b.rings) ? 1 : 0;
  }
  const own = new Uint8Array(patch.cols * patch.rows);
  for (const k of ownCells(survey, b.rings, cellsInside(survey, b.rings))) {
    const { x, z } = cellCentre(survey, k);
    own[Math.round((z - patch.z0) / survey.cellZ) * patch.cols + Math.round((x - patch.x0) / survey.cellX)] = 1;
  }
  const grid = { heights: patch.heights, inside, own, outline: b.rings, cols: patch.cols, rows: patch.rows, x0: patch.x0 - patch.cell / 2, z0: patch.z0 - patch.cell / 2, cell: patch.cell };
  const { towers, count } = monumentOf(b.tags) === "culto" ? towerCells(grid) : { towers: undefined, count: 0 };
  const { parts, open } = surveyedParts({ ...grid, towers: count ? towers : undefined });
  if (!parts.length || (parts.length < 2 && open < 12)) return none;
  if (!count && Number.isFinite(eave) && open < 12 && !parts.some((part) => isLow(part.median, eave))) return none;
  const ground0 = b.top - b.height;
  const smooth = smoothRoof(patch);
  const bodies = parts.map((part, index) => {
    const coherent = part.height - part.median <= 5;
    const area = part.cells * patch.cell * patch.cell;
    const height = part.tower?.top ?? (coherent ? part.height : part.median);
    return {
      ...b,
      id: `${b.id}${SURVEY_PART}${index}`,
      rings: part.rings,
      height,
      top: ground0 + height,
      source: "LiDAR",
      confidence: 0.95,
      levels: Math.max(1, Math.round(part.median / 3.2)),
      roofShape: coherent || part.tower ? "rilevato" : "flat",
      roofFrom: "LiDAR",
      roofHeight: part.tower ? height - part.tower.eave : coherent ? Math.max(0, part.height - part.median) : 0,
      // A spire's tip is one cell: smoothing would blunt it.
      roofGrid: part.tower ? patch : coherent ? smooth : undefined,
      isPart: true,
      hidden: false,
      area,
      minHeight: 0,
      splitBySurvey: false,
      skeleton: undefined,
    } satisfies Building;
  });
  return { parts: bodies, towers: bodies.filter((_, index) => parts[index]!.tower) };
}

/**
 * What the survey adds to a church the map draws as one outline with one height. If that is the nave's, the towers, which
 * stand in it as it is; if it is the tower's, which raised the whole church to its spires, every body as surveyed. Not
 * the towers `drawn` on the map as parts of their own, nor the house next door reaching into the outline.
 */
function besideMapped(b: Building, survey: Survey, drawn: Building[]): { whose: "navata" | "torre" | null; bodies: Building[] } {
  const { parts, towers: seen } = splitByParts(b, survey, Infinity);
  const nave = parts.filter((part) => !seen.includes(part)).sort((x, y) => y.area - x.area)[0];
  const towers = nave ? seen.filter((part) => !drawn.some((other) => other.area >= part.area / 2 && overlaps(other, part, survey)) && !reachesOut(part, nave.height, b, survey)) : [];
  if (!nave || !towers.length) return { whose: null, bodies: [] };
  const whose = heightBelongsTo(b.height, nave.height, Math.max(...towers.map((part) => part.height)));
  return { whose, bodies: whose === "navata" ? towers.map((part) => ({ ...part, standsIn: b.id })) : whose ? parts : [] };
}

/** Whether two outlines share a cell of the survey. */
function overlaps(a: Building, b: Building, survey: Survey) {
  const mine = new Set(cellsInside(survey, a.rings));
  return cellsInside(survey, b.rings).some((k) => mine.has(k));
}

/** Whether what rises above the nave goes on outside the church for more than it covers inside: then it is a neighbour. */
function reachesOut(tower: Building, nave: number, church: Building, survey: Survey) {
  const inside = new Set(cellsInside(survey, church.rings));
  const queue = cellsInside(survey, tower.rings);
  const most = queue.length;
  const over = (nave + tower.height - tower.roofHeight) / 2;
  const seen = new Set(queue);
  let out = 0;
  for (let at = 0; at < queue.length && out <= most; at++) {
    const k = queue[at]!;
    const i = k % survey.cols;
    for (const n of [i < survey.cols - 1 ? k + 1 : -1, i > 0 ? k - 1 : -1, k + survey.cols < survey.cols * survey.rows ? k + survey.cols : -1, k - survey.cols]) {
      if (n < 0 || seen.has(n) || inside.has(n) || !(riseOf(survey, n) > over)) continue;
      seen.add(n);
      queue.push(n);
      out++;
    }
  }
  return out > most;
}

/** Every visible building with what the survey saw inside its outline, and the cells it covers. */
function standingBuildings(engine: Engine, survey: Survey) {
  const out: { b: Building; row: StandingHeight; cells: number[] }[] = [];
  for (const b of engine.data.buildings) {
    if (b.hidden) continue;
    const cells = cellsInside(survey, b.rings);
    const row = standingHeight(survey.dsm, survey.ground, cells);
    if (row) out.push({ b, row, cells });
  }
  return out;
}

/**
 * Scores what the plate analysis found against the survey, and changes nothing in the world: shadows against the ones the
 * surveyed shapes would cast, canopy against what stands above three metres, heights source by source.
 */
export async function benchmark(engine: Engine, offer: LidarOffer): Promise<BenchReport> {
  const p = engine.data.projection;
  // A metre is enough to judge a 0.3 m plate's shadows, and keeps the sun search to a few seconds.
  const step = Math.max(offer.resolution, 1, (Math.max(p.halfX, p.halfZ) * 2) / 1024);
  const cols = Math.round((p.halfX * 2) / step);
  const rows = Math.round((p.halfZ * 2) / step);
  const box = engine.data.spec.bbox;
  const [dsm, dtm] = await Promise.all([api.lidarGrid(offer.id, "dsm", box, cols, rows), api.lidarGrid(offer.id, "dtm", box, cols, rows)]);
  const ground = fillGaps(dtm, cols, rows).heights;
  const surface = new Float32Array(dsm.length);
  for (let k = 0; k < surface.length; k++) surface[k] = Number.isFinite(dsm[k]!) ? Math.max(dsm[k]!, ground[k]!) : ground[k]!;
  const grid: SurfaceGrid = { surface, ground, cols, rows, cellX: (p.halfX * 2) / cols, cellZ: (p.halfZ * 2) / rows };

  const laid = surveyUnder(engine, dsm, ground, cols, rows);
  const survey = readBeside(laid, mapOffset(laid, engine.data.buildings));
  const onPlate = surveyUnder(engine, dsm, ground, cols, rows, true);
  // Out of the ground's scores: where a building really is, and where the plate shows its roof.
  const built = new Uint8Array(cols * rows);
  const bySource = new Map<string, number[]>();
  const fromShadows: number[] = [];
  const fromShadowsRoof: number[] = [];
  let floors = 0;
  const roofModel: number[] = [];
  const roofFlat: number[] = [];
  const roofGroups = new Map<string, { model: number[]; flat: number[] }>();
  let floorsHeld = 0;
  for (const { b, row, cells } of standingBuildings(engine, survey)) {
    for (const k of cells) built[k] = 1;
    for (const k of cellsInside(onPlate, b.rings)) built[k] = 1;
    if (row.coverage < 0.5 || row.height < 2 || b.source === "LiDAR") continue;
    bySource.set(b.source, [...(bySource.get(b.source) ?? []), b.height - row.height]);
    if (b.shadowHeight != null) {
      fromShadows.push(b.shadowHeight - row.height);
      fromShadowsRoof.push(b.shadowHeight - row.roofMedian);
    }
    if (b.shadowFloor != null) {
      floors++;
      if (b.shadowFloor <= row.height + 1.5) floorsHeld++;
    }
    // The roof as a surface, cell by cell: the model's against the survey's, and a flat top at the same height beside it.
    if (b.isPart || row.coverage < 0.7) continue;
    // Heights above the building's own ground, as the survey's are.
    const top = b.height;
    // As buildings.ts draws it: flat roofs, and steep ones over a complex plan, at the top.
    const skeleton = b.roofGrid ? undefined : b.skeleton;
    const flatTop = b.roofShape === "flat" || (steepShape(b.roofShape) && !(b.rings.length === 1 && nearRectangle(b.rings[0]!, b.area)) && !skeleton);
    const eave = flatTop ? top : top - b.roofHeight;
    const rise = top - eave;
    let deepest = 0;
    const at: { x: number; z: number; h: number }[] = [];
    for (const k of cells) {
      const h = riseOf(survey, k);
      if (!Number.isFinite(h) || h < 2) continue;
      const { x, z } = cellCentre(survey, k);
      at.push({ x, z, h });
      if (rise > 0) deepest = Math.max(deepest, distanceToRings(x, z, b.rings));
    }
    if (at.length < 10) continue;
    if (steepShape(b.roofShape)) deepest = Math.min(deepest, STEEP_REACH);
    // As drawn: on the straight skeleton where the building has one, else rising with the distance from the edge.
    const reach = skeleton ? Math.min(skeleton.deepest, steepShape(b.roofShape) ? STEEP_REACH : Infinity) : 0;
    const surface = (x: number, z: number) => {
      if (!skeleton || !(reach > 0) || !(rise > 0)) return roofSurfaceAt(x, z, b.rings, eave, rise, deepest);
      const d = skeletonDepth(skeleton, x, z);
      return eave + (Number.isFinite(d) ? (rise * Math.min(reach, d)) / reach : 0);
    };
    let model = 0;
    let flat = 0;
    for (const c of at) {
      model += Math.abs(c.h - surface(c.x, c.z));
      flat += Math.abs(c.h - top);
    }
    roofModel.push(model / at.length);
    roofFlat.push(flat / at.length);
    const group = roofGroups.get(b.roofFrom ?? "nessuna") ?? { model: [], flat: [] };
    group.model.push(model / at.length);
    group.flat.push(flat / at.length);
    roofGroups.set(b.roofFrom ?? "nessuna", group);
  }

  const a = engine.data.plate.analysis;
  const at = (channel: number, from: ArrayLike<number>) => resampleMask(from, a.width, a.height, cols, rows, channel, 4, 127);
  const shadowFound = at(3, a.gainMap);
  const canopyFound = at(0, a.classMap);
  const water = at(2, a.classMap);
  // Shadows are judged on open ground: on roofs and crowns the plate's own lean moves them.
  const open = new Uint8Array(cols * rows);
  const unbuilt = new Uint8Array(cols * rows);
  const tall = new Uint8Array(cols * rows);
  for (let k = 0; k < open.length; k++) {
    const rise = surface[k]! - ground[k]!;
    unbuilt[k] = built[k] || water[k] ? 0 : 1;
    open[k] = unbuilt[k] && rise < 0.7 ? 1 : 0;
    tall[k] = rise > 3 ? 1 : 0;
  }
  const expected = castShadows(grid, a.sun.sunAzimuth, a.sun.altitude);
  const shadow = maskScore(shadowFound, expected, open);
  const fit = fitSunAltitude(grid, a.sun.sunAzimuth, shadowFound, open);
  return {
    provider: offer.id,
    name: offer.name,
    at: new Date().toISOString(),
    cell: step,
    plateDate: engine.data.plate.ref.kind === "tiles" ? (engine.data.plate.ref.date ?? null) : (engine.data.plate.ref.capture?.date ?? null),
    heights: [...bySource].map(([label, errors]) => errorStats(label, errors)).sort((x, y) => y.n - x.n),
    shadowHeights: fromShadows.length ? errorStats("ombra", fromShadows) : null,
    shadowRoof: fromShadowsRoof.length ? errorStats("ombra", fromShadowsRoof) : null,
    shadowFloors: floors ? { n: floors, held: floorsHeld } : null,
    trees: treesOnTall(engine, onPlate),
    roofSurface: roofModel.length ? { n: roofModel.length, model: median(roofModel), flat: median(roofFlat), byFrom: Object.fromEntries([...roofGroups].map(([k, g]) => [k, { n: g.model.length, model: median(g.model), flat: median(g.flat) }])) } : null,
    shadow,
    canopy: maskScore(canopyFound, tall, unbuilt),
    canopyClear: maskScore(canopyFound, tall, clearOf(built, cols, rows, Math.max(1, Math.round(4 / step)))),
    sun: { used: a.sun.altitude, method: a.sun.method, best: fit.altitude, iouUsed: shadow.iou, iouBest: fit.iou, reliable: !a.shadowsWeak && !fit.atEdge },
  };
}

/**
 * The plate's lean from the survey: surface steps projected with each candidate lean onto the plate's edges. One metre
 * cells at most, as in the benchmark; the search takes some fifteen seconds on a 600 m box.
 */
export async function measureLean(engine: Engine, offer: LidarOffer): Promise<Lean | null> {
  const p = engine.data.projection;
  const step = Math.max(offer.resolution, 1, (Math.max(p.halfX, p.halfZ) * 2) / 1024);
  const cols = Math.round((p.halfX * 2) / step);
  const rows = Math.round((p.halfZ * 2) / step);
  const box = engine.data.spec.bbox;
  const [dsm, dtm] = await Promise.all([api.lidarGrid(offer.id, "dsm", box, cols, rows), api.lidarGrid(offer.id, "dtm", box, cols, rows)]);
  const ground = fillGaps(dtm, cols, rows).heights;
  const heights = new Float32Array(cols * rows);
  for (let k = 0; k < heights.length; k++) heights[k] = Number.isFinite(dsm[k]!) ? Math.max(0, dsm[k]! - ground[k]!) : 0;
  // The plate on the same grid: drawn small, then read as luminance.
  const small = document.createElement("canvas");
  small.width = cols;
  small.height = rows;
  const ctx = small.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(engine.plate.canvas, 0, 0, cols, rows);
  const px = ctx.getImageData(0, 0, cols, rows).data;
  const lum = new Float32Array(cols * rows);
  for (let k = 0; k < lum.length; k++) lum[k] = (0.299 * px[k * 4]! + 0.587 * px[k * 4 + 1]! + 0.114 * px[k * 4 + 2]!) / 255;
  // Out of the event loop's way: the search is plain arithmetic, a pause lets the panel show that it started.
  await new Promise((resolve) => setTimeout(resolve, 30));
  return leanFromSurface(lum, { heights, cols, rows, cell: (p.halfX * 2) / cols });
}
