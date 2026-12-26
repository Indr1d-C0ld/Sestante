import { fillGaps as closeGaps } from "../vision/lidar.ts";
import { api, scaleCanvas, stitchPlate } from "../core/api.ts";
import { bestZoom, boxAround, pointInRing, Projection, ringArea, type Bbox } from "../core/geo.ts";
import { joinLand } from "../core/around.ts";
import { piecesOf, poseFor, type FieldSpec, type PlatePose, type PlateRef, type TerrainShift } from "../core/types.ts";
import { fillRing, leafOff, type AnalysisInput, type AnalysisResult, type Footprint, type TreeHeightOrigin } from "../vision/analyze.ts";
import { checkTrees, type CanopyCheck, type CanopyMap } from "../vision/canopy.ts";
import type { WorkerReply } from "../vision/worker.ts";
import { COVERED, monumentOf, partsCover, stackedAt, WORSHIP_RIDGE, WORSHIP_SLOPE, worshipBody, worshipShadow } from "../core/monuments.ts";
import { behind, contacts, fromNeighbours, inCourtyard, isPublicWay, settle, TO_MID_ROOF, type Known } from "../core/neighbours.ts";
import { aboveLevels, STOREY_MIN, storeyHeight } from "../core/storeys.ts";
import { nearRectangle, presumedRise, presumePitched, steepShape, type RoofGrid } from "../core/roofs.ts";
import { straightSkeleton, type Skeleton } from "../core/skeleton.ts";

type LatLon = [number, number];
type OsmFeature = { id: string; tags: Record<string, string>; rings?: LatLon[][]; line?: LatLon[]; at?: LatLon };
type OsmBundle = {
  source: string;
  buildings: OsmFeature[];
  parts: OsmFeature[];
  highways: OsmFeature[];
  railways: OsmFeature[];
  waterAreas: OsmFeature[];
  waterLines: OsmFeature[];
  landcover: OsmFeature[];
  barriers: OsmFeature[];
  structures: OsmFeature[];
  trees: OsmFeature[];
  props: OsmFeature[];
  places: OsmFeature[];
};

export type HeightSource = "OSM height" | "OSM piani" | "laser GEDI" | "ombre e parallasse" | "ombre multi-data" | "ombra" | "quartiere" | "tipo edilizio" | "ripresa" | "LiDAR";

export type Building = {
  id: string;
  rings: number[][];
  tags: Record<string, string>;
  height: number;
  minHeight: number;
  source: HeightSource;
  confidence: number;
  levels: number;
  base: number;
  top: number;
  roofShape: string;
  /** Where the roof's shape comes from: the map, the plate's terracotta, a presumption from size, the laser, or nowhere. */
  roofFrom?: "mappa" | "colore" | "presunta" | "LiDAR" | "nessuna";
  /** Hidden because the laser survey split it into parts of different heights (they carry the id with ":rilievo"). */
  splitBySurvey?: boolean;
  /** The factor GEDI's box-wide correction applied to this estimated height, if any (vision/laser.ts heightScale). */
  scaledBy?: number;
  /** The straight skeleton under a pitched roof that is not a plain rectangle: one plane per side (core/skeleton.ts). */
  skeleton?: Skeleton;
  /** The surveyed roof, heights above the ground, when the laser survey has been applied to this building. */
  roofGrid?: RoofGrid;
  /** The usual guess for a height nobody measured, middle of the roof, before the neighbours have their say (core/neighbours.ts). */
  guess?: number;
  /** Share of the outline with another building right beside it. */
  contact?: number;
  /** Shut in by other buildings, with no street in sight. */
  yard?: boolean;
  roofHeight: number;
  roofTone: [number, number, number];
  isPart: boolean;
  /** Height of the tallest thing standing on this part, when the map gave the part that height too. */
  carries?: number;
  /** The outline this part stands in, when that stays: a church of which the map draws only the tower apart. */
  standsIn?: string;
  hidden: boolean;
  area: number;
  shadowHeight: number | null;
  /** What a shadow stopped by the house opposite still proves: this building is at least this tall. */
  shadowFloor?: number;
  /** Spread of the multi-date reading, when the shots were read together. */
  range?: [number, number];
  shots?: number;
};

export type LineFeature = { id: string; tags: Record<string, string>; pts: number[]; width: number };
export type AreaFeature = { id: string; tags: Record<string, string>; rings: number[][] };
export type PointFeature = { id: string; tags: Record<string, string>; x: number; z: number };
export type TreeInstance = { x: number; z: number; r: number; h: number; origin?: TreeHeightOrigin; plateH?: number; rawH?: number; color: [number, number, number]; kind: number; source: string; species?: string };

export type TerrainData = { size: number; spacing: number; heights: Float32Array; min: number; max: number };
export type FarField = { size: number; span: number; heights: Float32Array; plate: HTMLCanvasElement; attribution: string };

export type PlateState = {
  ref: PlateRef;
  canvas: HTMLCanvasElement;
  analysis: AnalysisResult;
  trees: TreeInstance[];
  masses: Building[];
  /** What the canopy height map changed, and the day of its pictures; absent when it was not read. */
  canopy?: (CanopyCheck & { date: string | null }) | null;
};

export type LiveWeather = {
  timezone: string;
  utc_offset_seconds: number;
  current: Record<string, number | string>;
  hourly: Record<string, (number | string)[]>;
};

export type FieldData = {
  spec: FieldSpec;
  projection: Projection;
  plate: PlateState;
  buildings: Building[];
  highways: LineFeature[];
  railways: LineFeature[];
  barriers: LineFeature[];
  waterLines: LineFeature[];
  waterAreas: AreaFeature[];
  landcover: AreaFeature[];
  structures: AreaFeature[];
  props: PointFeature[];
  places: PointFeature[];
  osmTrees: PointFeature[];
  /** Metres the map was moved to lay it on the plate's roofs. Zero when the plates have a pose, and are moved instead. */
  frame: { x: number; z: number };
  terrain: TerrainData;
  far: FarField | null;
  weather: LiveWeather | null;
  osmSource: string;
  log: string[];
};

export function parseMeters(value: string | undefined) {
  if (!value) return Number.NaN;
  const feet = /(\d+(?:\.\d+)?)\s*(?:ft|')/.exec(value);
  if (feet) return Number(feet[1]) * 0.3048;
  return Number.parseFloat(value.replace(",", "."));
}



export const TYPE_HEIGHTS: Record<string, number> = {
  shed: 3,
  garage: 3,
  garages: 3,
  hut: 3,
  roof: 4,
  carport: 2.8,
  kiosk: 3,
  house: 7,
  detached: 7,
  bungalow: 4,
  terrace: 8,
  semidetached_house: 7.5,
  farm_auxiliary: 5,
  barn: 7,
  greenhouse: 3.5,
  residential: 14,
  apartments: 16,
  commercial: 14,
  office: 22,
  retail: 7,
  industrial: 9,
  warehouse: 9,
  school: 11,
  university: 15,
  hospital: 18,
  church: 20,
  cathedral: 35,
  basilica: 35,
  chapel: 8,
  temple: 15,
  mosque: 14,
  synagogue: 14,
  amphitheatre: 40,
  ruins: 6,
  stadium: 25,
  grandstand: 10,
  train_station: 12,
  hotel: 20,
  civic: 15,
  public: 15,
  palace: 22,
  castle: 18,
  tower: 25,
};

const ROAD_WIDTH: Record<string, number> = {
  motorway: 12,
  trunk: 11,
  primary: 10,
  secondary: 9,
  tertiary: 8,
  unclassified: 6,
  residential: 6,
  living_street: 5,
  service: 4,
  pedestrian: 6,
  footway: 2,
  path: 1.4,
  cycleway: 2,
  steps: 2,
  track: 3,
};

const worker = new Worker(new URL("../vision/worker.ts", import.meta.url), { type: "module" });
let requestId = 0;

function runAnalysis(input: AnalysisInput) {
  return new Promise<AnalysisResult>((resolve, reject) => {
    const id = ++requestId;
    const listener = (event: MessageEvent<WorkerReply>) => {
      if (event.data.id !== id) return;
      worker.removeEventListener("message", listener);
      if (event.data.result) resolve(event.data.result);
      else reject(new Error(event.data.error));
    };
    worker.addEventListener("message", listener);
    worker.postMessage({ id, input }, [input.rgba.buffer]);
  });
}

function sourceOf(ref: PlateRef) {
  if (ref.kind === "wayback") return `wb-${ref.release}`;
  if (ref.kind === "tiles") return ref.source;
  return null;
}

/** The other photographs of a sewn plate, each cut along its seam and read where its own ground shows the box. */
async function layParts(canvas: HTMLCanvasElement, pose: PlatePose, source: string, spec: FieldSpec) {
  const p = new Projection(spec.bbox);
  const pen = canvas.getContext("2d")!;
  const pieces = piecesOf(pose);
  for (const [i, part] of pose.parts!.entries()) {
    const nw = p.toLatLon(-p.halfX + part.x, -p.halfZ + part.z);
    const se = p.toLatLon(p.halfX + part.x, p.halfZ + part.z);
    const own = await stitchPlate({ n: nw.lat, w: nw.lon, s: se.lat, e: se.lon }, source, spec.zoom, () => undefined);
    pen.save();
    pen.beginPath();
    for (const ring of pieces[i + 1]!.rings!) {
      for (let j = 0; j < ring.length; j += 2) {
        const [x, y] = [((ring[j]! + p.halfX) / (p.halfX * 2)) * canvas.width, ((ring[j + 1]! + p.halfZ) / (p.halfZ * 2)) * canvas.height];
        if (j) pen.lineTo(x, y);
        else pen.moveTo(x, y);
      }
      pen.closePath();
    }
    pen.clip("evenodd");
    pen.drawImage(own.canvas, 0, 0, canvas.width, canvas.height);
    pen.restore();
  }
}

/** Develops a plate over the box. One whose pose is known is read where its ground shows that box, so that ground lies on the map. */
export async function readPlate(ref: PlateRef, spec: FieldSpec, onStep: (text: string) => void, known?: HTMLCanvasElement) {
  const source = sourceOf(ref);
  const pose = poseFor(spec, ref);
  if (known && !pose) return known;
  if (source) {
    let bbox = spec.bbox;
    if (pose) {
      const p = new Projection(spec.bbox);
      const nw = p.toLatLon(-p.halfX + pose.x, -p.halfZ + pose.z);
      const se = p.toLatLon(p.halfX + pose.x, p.halfZ + pose.z);
      bbox = { n: nw.lat, w: nw.lon, s: se.lat, e: se.lon };
    }
    const { canvas } = await stitchPlate(bbox, source, spec.zoom, (done, total) => {
      if (done % 8 === 0 || done === total) onStep(`Sviluppo la lastra: ${done}/${total} tessere`);
    });
    if (pose?.parts?.length) await layParts(canvas, pose, source, spec);
    return canvas;
  }
  const upload = ref as Extract<PlateRef, { kind: "upload" }>;
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Lastra caricata non leggibile"));
    el.src = upload.url;
  });
  const limit = 8192 / Math.max(image.naturalWidth, image.naturalHeight);
  const scale = Math.min(1, limit);
  const canvas = scaleCanvas(image, Math.round(image.naturalWidth * scale), Math.round(image.naturalHeight * scale));
  if (!pose) return canvas;
  // An uploaded picture ends at the box: moved, it leaves a strip a few metres wide, where the unmoved picture shows.
  const p = new Projection(spec.bbox);
  const moved = scaleCanvas(canvas, canvas.width, canvas.height);
  moved.getContext("2d")!.drawImage(canvas, (-pose.x / (p.halfX * 2)) * canvas.width, (-pose.z / (p.halfZ * 2)) * canvas.height);
  return moved;
}

/** Reads one plate against the mapped world: same call for the first descent and for every jump through time. */
export async function interpretPlate(
  ref: PlateRef,
  canvas: HTMLCanvasElement,
  ctx: {
    projection: Projection;
    footprints: Footprint[];
    roads: AnalysisInput["roads"];
    water: number[][][];
    osmTrees: AnalysisInput["osmTrees"];
    pxScale: number;
    grid: { width: number; height: number; mpp: number };
    heightAt: (x: number, z: number) => number;
    elevation: Float32Array;
    elevationStep: number;
    /** Where each plate stands, for those whose pose is known, and the bodies its lean carries over the ground. */
    poseOf: (ref: PlateRef) => PlatePose | null;
    bodies: { rings: number[][]; h: number; owner: number }[];
    /** The map is the reference: a plate without a pose is read as it is, and does not move it. */
    still: boolean;
    /** The global canopy height map over the box, when wanted and within reach. */
    canopy: CanopyMap | null;
  },
): Promise<PlateState> {
  const { projection: p, grid } = ctx;
  const pose = ctx.poseOf(ref);
  const small = scaleCanvas(canvas, grid.width, grid.height);
  const rgba = small.getContext("2d")!.getImageData(0, 0, grid.width, grid.height).data;
  const capture = ref.kind === "tiles" ? null : ref.capture;
  const toGrid = (ring: number[]) => ring.map((v, i) => (v + (i % 2 ? p.halfZ : p.halfX)) / grid.mpp);
  // Optional: the server's network, when installed. Asked first, because the analysis takes the raster away to its worker.
  const cover = await api.landcover(new Uint8ClampedArray(rgba), grid.width, grid.height);
  const analysis = await runAnalysis({
    landcover: cover ? { classes: cover.classes, provider: cover.provider, ms: cover.ms } : undefined,
    rgba: new Uint8ClampedArray(rgba),
    width: grid.width,
    height: grid.height,
    mpp: grid.mpp,
    lat: p.lat0,
    lon: p.lon0,
    captureDate: capture?.date ?? null,
    manualSun: ref.kind === "upload" ? ref.manualSun : null,
    footprints: ctx.footprints,
    roads: ctx.roads,
    water: ctx.water,
    osmTrees: ctx.osmTrees,
    elevation: ctx.elevation,
    elevationStep: ctx.elevationStep,
    register: ctx.still ? false : undefined,
    lean: pose && pose.source !== "tetti" ? { x: pose.leanX / grid.mpp, y: pose.leanZ / grid.mpp, bodies: ctx.bodies, pieces: piecesOf(pose).map((row, i) => ({ x: row.x / grid.mpp, y: row.y / grid.mpp, rings: row.rings?.map(toGrid), date: i ? pose.parts![i - 1]!.capture.date : null })) } : null,
  });
  const offX = p.halfX;
  const offZ = p.halfZ;
  const checked = ctx.canopy ? checkTrees(analysis.trees, ctx.canopy, { leafless: leafOff(capture?.date, p.lat0), blocked: blockedOn(ctx.canopy, ctx, analysis.registration) }) : null;
  const trees: TreeInstance[] = (checked?.trees ?? analysis.trees).map((tree) => ({
    x: tree.x - offX,
    z: tree.y - offZ,
    r: tree.r,
    h: tree.h,
    origin: tree.origin,
    plateH: tree.plateH,
    color: tree.color,
    kind: tree.kind,
    source: tree.source,
    species: tree.species,
  }));
  const masses: Building[] = analysis.masses.map((mass, index) => {
    const ring: number[] = [];
    for (let i = 0; i < mass.ring.length; i += 2) ring.push(mass.ring[i]! * grid.mpp - offX, mass.ring[i + 1]! * grid.mpp - offZ);
    const heights = [0, 2, 4, 6].map((i) => ctx.heightAt(ring[i]!, ring[i + 1]!));
    const base = Math.min(...heights);
    const tops = heights.reduce((a, b) => a + b, 0) / 4;
    return {
      id: `dedotto-${index}`,
      rings: [ring],
      tags: { "sestante:origine": "dedotto dalla ripresa" },
      height: mass.h,
      minHeight: 0,
      source: "ripresa",
      confidence: mass.confidence,
      levels: Math.max(1, Math.round(mass.h / 3.2)),
      base,
      top: tops + mass.h,
      roofShape: "flat",
      roofHeight: 0,
      roofTone: mass.color,
      isPart: false,
      hidden: false,
      area: Math.abs(ringArea(ring)),
      shadowHeight: mass.h,
    } satisfies Building;
  });
  return { ref, canvas, analysis, trees, masses, canopy: checked && { ...checked.check, date: ctx.canopy!.date } };
}

/** Cells of the canopy map under a building or on water, where the map stands in this plate's frame. */
function blockedOn(map: CanopyMap, ctx: { footprints: Footprint[]; water: number[][][]; grid: { mpp: number } }, shift: AnalysisResult["registration"]) {
  const blocked = new Uint8Array(map.cells.length);
  const [dx, dy] = shift.applied ? [shift.dx, shift.dy] : [0, 0];
  const toCells = (ring: number[]) => ring.map((v, i) => (i % 2 ? (v * ctx.grid.mpp + dy) / map.cellZ : (v * ctx.grid.mpp + dx) / map.cellX));
  const grid = { w: map.cols, h: map.rows };
  for (const footprint of ctx.footprints) fillRing(blocked, grid, footprint.rings.map(toCells));
  for (const rings of ctx.water) fillRing(blocked, grid, rings.map(toCells));
  return blocked;
}

/** A metre a cell; coarser only on boxes over four kilometres. */
async function loadCanopy(bbox: Bbox, projection: Projection): Promise<CanopyMap | null> {
  const cell = Math.max(1, (Math.max(projection.halfX, projection.halfZ) * 2) / 4096);
  const cols = Math.max(16, Math.round((projection.halfX * 2) / cell));
  const rows = Math.max(16, Math.round((projection.halfZ * 2) / cell));
  const read = await api.canopy(bbox, cols, rows).catch(() => null);
  return read && { ...read, cols, rows, cellX: (projection.halfX * 2) / cols, cellZ: (projection.halfZ * 2) / rows };
}

function sampleTerrarium(bitmaps: Map<string, ImageData>, z: number, lat: number, lon: number) {
  const n = 2 ** z;
  const rad = (lat * Math.PI) / 180;
  const fx = ((lon + 180) / 360) * n;
  const fy = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n;
  const read = (px: number, py: number) => {
    const tx = Math.floor(px / 256);
    const ty = Math.floor(py / 256);
    const img = bitmaps.get(`${tx}/${ty}`);
    if (!img) return Number.NaN;
    const i = ((py - ty * 256) * 256 + (px - tx * 256)) * 4;
    return img.data[i]! * 256 + img.data[i + 1]! + img.data[i + 2]! / 256 - 32768;
  };
  const gx = fx * 256 - 0.5;
  const gy = fy * 256 - 0.5;
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const tx = gx - x0;
  const ty = gy - y0;
  // Catmull-Rom: bilinear DEMs show a visible grid when walked at eye level.
  const cubic = (a: number, b: number, c: number, d: number, t: number) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  const row = (y: number) => cubic(read(x0 - 1, y), read(x0, y), read(x0 + 1, y), read(x0 + 2, y), tx);
  return cubic(row(y0 - 1), row(y0), row(y0 + 1), row(y0 + 2), ty);
}

async function loadDem(bbox: Bbox, z: number) {
  const n = 2 ** z;
  const col = (lon: number) => Math.floor(((lon + 180) / 360) * n);
  const row = (lat: number) => {
    const rad = (lat * Math.PI) / 180;
    return Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n);
  };
  const jobs: [number, number][] = [];
  for (let x = col(bbox.w) - 1; x <= col(bbox.e) + 1; x++) for (let y = row(bbox.n) - 1; y <= row(bbox.s) + 1; y++) jobs.push([x, y]);
  const out = new Map<string, ImageData>();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  let cursor = 0;
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      while (cursor < jobs.length) {
        const [x, y] = jobs[cursor++]!;
        const res = await fetch(`/api/tile/dem/${z}/${x}/${y}`).catch(() => null);
        if (!res?.ok) continue;
        const bitmap = await createImageBitmap(await res.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
        // Elevation is data, not picture: the canvas read must not be colour-managed away from the encoded bytes.
        const local = document.createElement("canvas");
        local.width = local.height = 256;
        const lctx = local.getContext("2d", { willReadFrequently: true })!;
        lctx.drawImage(bitmap, 0, 0);
        out.set(`${x}/${y}`, lctx.getImageData(0, 0, 256, 256));
        bitmap.close();
      }
    }),
  );
  void ctx;
  return out;
}

function fillGaps(heights: Float32Array, size: number) {
  for (let pass = 0; pass < 8; pass++) {
    let missing = 0;
    for (let k = 0; k < heights.length; k++) {
      if (Number.isFinite(heights[k]!)) continue;
      missing++;
      let sum = 0;
      let count = 0;
      for (const q of [k - 1, k + 1, k - size, k + size]) {
        const v = heights[q];
        if (v != null && Number.isFinite(v)) {
          sum += v;
          count++;
        }
      }
      if (count) heights[k] = sum / count;
    }
    if (!missing) break;
  }
  for (let k = 0; k < heights.length; k++) if (!Number.isFinite(heights[k]!)) heights[k] = 0;
}

function blurField(src: Float32Array, size: number, radius: number) {
  const a = new Float32Array(src);
  const b = new Float32Array(src.length);
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < size; y++) {
      let acc = 0;
      for (let x = -radius; x <= radius; x++) acc += a[y * size + Math.max(0, Math.min(size - 1, x))]!;
      for (let x = 0; x < size; x++) {
        b[y * size + x] = acc / (2 * radius + 1);
        acc += a[y * size + Math.min(size - 1, x + radius + 1)]! - a[y * size + Math.max(0, x - radius)]!;
      }
    }
    for (let x = 0; x < size; x++) {
      let acc = 0;
      for (let y = -radius; y <= radius; y++) acc += b[Math.max(0, Math.min(size - 1, y)) * size + x]!;
      for (let y = 0; y < size; y++) {
        a[y * size + x] = acc / (2 * radius + 1);
        acc += b[Math.min(size - 1, y + radius + 1) * size + x]! - b[Math.max(0, y - radius) * size + x]!;
      }
    }
  }
  return a;
}

export function terrainSampler(terrain: TerrainData) {
  const { size, spacing, heights } = terrain;
  const half = ((size - 1) * spacing) / 2;
  return (x: number, z: number) => {
    const gx = Math.max(0, Math.min(size - 1.001, (x + half) / spacing));
    const gz = Math.max(0, Math.min(size - 1.001, (z + half) / spacing));
    const i = Math.floor(gx);
    const j = Math.floor(gz);
    const tx = gx - i;
    const tz = gz - j;
    const k = j * size + i;
    return heights[k]! * (1 - tx) * (1 - tz) + heights[k + 1]! * tx * (1 - tz) + heights[k + size]! * (1 - tx) * tz + heights[k + size + 1]! * tx * tz;
  };
}

function pad(bbox: Bbox, meters: number): Bbox {
  const lat = meters / 111320;
  const lon = lat / Math.cos((((bbox.s + bbox.n) / 2) * Math.PI) / 180);
  return { s: bbox.s - lat, n: bbox.n + lat, w: bbox.w - lon, e: bbox.e + lon };
}

/** A national survey's bare ground, where one covers the whole area. The terrain has a margin beyond the box, so partial coverage is common. */
async function lidarTerrain(box: Bbox, cols: number, rows: number) {
  const offers = await api.lidarCoverage(box).catch(() => []);
  const offer = offers.find((row) => row.share > 0.5);
  if (!offer) return null;
  const raw = await api.lidarGrid(offer.id, "dtm", box, cols, rows).catch(() => null);
  return raw ? closeGaps(raw, cols, rows).heights : null;
}

/** A second elevation model on the terrain grid. Null when the service is out of reach, so the caller keeps its first source. */
async function otherDemGrid(projection: Projection, size: number, spacing: number, half: number, source: "copernicus" | "nasadem" | "lidar") {
  const corners = [projection.toLatLon(-half, -half), projection.toLatLon(half, half)];
  const box: Bbox = { n: corners[0]!.lat, w: corners[0]!.lon, s: corners[1]!.lat, e: corners[1]!.lon };
  const cols = Math.min(1024, size);
  const rows = Math.min(1024, size);
  const grid = source === "lidar" ? await lidarTerrain(box, cols, rows) : await api.demGrid(box, cols, rows, source).catch(() => null);
  if (!grid) return null;
  const out = new Float32Array(size * size);
  let holes = 0;
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const { lat, lon } = projection.toLatLon(-half + i * spacing, -half + j * spacing);
      const fx = ((lon - box.w) / (box.e - box.w)) * cols - 0.5;
      const fy = ((box.n - lat) / (box.n - box.s)) * rows - 0.5;
      const ix = Math.max(0, Math.min(cols - 2, Math.floor(fx)));
      const iy = Math.max(0, Math.min(rows - 2, Math.floor(fy)));
      const tx = Math.max(0, Math.min(1, fx - ix));
      const ty = Math.max(0, Math.min(1, fy - iy));
      const at = (a: number, b: number) => grid[b * cols + a]!;
      const v = at(ix, iy) * (1 - tx) * (1 - ty) + at(ix + 1, iy) * tx * (1 - ty) + at(ix, iy + 1) * (1 - tx) * ty + at(ix + 1, iy + 1) * tx * ty;
      if (!Number.isFinite(v)) holes++;
      out[j * size + i] = v;
    }
  }
  return { heights: out, holes };
}

export async function loadField(spec: FieldSpec, onStep: (text: string) => void, knownCanvas?: HTMLCanvasElement, demSource: "terrarium" | "copernicus" | "nasadem" | "lidar" = "terrarium", terrainShift: TerrainShift | null = null, roofs: Record<string, number[]> = {}, canopyMap = true): Promise<{ data: FieldData; rereadCtx: Parameters<typeof interpretPlate>[2] }> {
  const projection = new Projection(spec.bbox);
  const log: string[] = [];

  // Asked first and awaited last: the canopy map is the slowest answer the first time, and the rest does not need it.
  const canopyAsked = canopyMap ? loadCanopy(spec.bbox, projection) : null;

  onStep("Leggo le quote del terreno");
  const span = Math.max(projection.halfX, projection.halfZ) * 2;
  const margin = 80;
  const spanTotal = span + margin * 2;
  const demZ = spanTotal > 12000 ? 13 : spanTotal > 5000 ? 14 : 15;
  const dem = await loadDem(pad(spec.bbox, margin + 60), demZ);
  const size = Math.max(129, Math.min(641, Math.ceil(spanTotal / 2.2) | 1));
  const spacing = spanTotal / (size - 1);
  const half = spanTotal / 2;
  const raw = new Float32Array(size * size);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const { lat, lon } = projection.toLatLon(-half + i * spacing, -half + j * spacing);
      const h = sampleTerrarium(dem, demZ, lat, lon);
      raw[j * size + i] = h > -500 && h < 9000 ? h : Number.NaN;
    }
  }
  fillGaps(raw, size);
  log.push(`Terreno ${size}×${size} a ${spacing.toFixed(1)} m, quote DEM z${demZ}.`);
  if (demSource !== "terrarium") {
    const demName = demSource === "copernicus" ? "Copernicus GLO-30" : demSource === "lidar" ? "LiDAR nazionale" : "NASADEM";
    onStep(`Leggo le quote ${demName}`);
    const cop = await otherDemGrid(projection, size, spacing, half, demSource);
    if (cop && cop.holes < raw.length * 0.5) {
      let sum = 0;
      let count = 0;
      for (let k = 0; k < raw.length; k++) {
        const v = cop.heights[k]!;
        if (!Number.isFinite(v)) continue;
        sum += v - raw[k]!;
        count++;
        raw[k] = v;
      }
      log.push(`Quote da ${demName}: in media ${(count ? sum / count : 0).toFixed(1)} m rispetto a Terrarium.`);
    } else log.push(`${demName} non raggiunto: restano le quote Terrarium.`);
  }

  // Terrain models of cities stand above the street, the whole box at once: GEDI's ground, on the geoid, says by how much.
  // A laser survey's bare ground needs no such correction.
  if (terrainShift && demSource !== "lidar" && Number.isFinite(terrainShift.metres)) {
    for (let k = 0; k < raw.length; k++) raw[k]! -= terrainShift.metres;
    const seen = terrainShift.source === "ICESat-2" ? `dal laser ICESat-2, su ${terrainShift.shots} tratti di traccia` : `dal laser GEDI, su ${terrainShift.shots} impronte`;
    log.push(`Quote del terreno abbassate di ${terrainShift.metres.toFixed(1)} m: il suolo visto ${seen} riportati al geoide sta più in basso del modello.`);
  }

  onStep("Interrogo OpenStreetMap");
  let bundle: OsmBundle;
  try {
    bundle = await api.osm<OsmBundle>(pad(spec.bbox, margin));
    log.push(`Archivio mappato: ${bundle.source}.`);
  } catch (error) {
    bundle = { source: "nessuno", buildings: [], parts: [], highways: [], railways: [], waterAreas: [], waterLines: [], landcover: [], barriers: [], structures: [], trees: [], props: [], places: [] };
    log.push(`OSM non raggiunto (${(error as Error).message}): resta ciò che si legge dalla ripresa.`);
  }

  const toFlat = (ring: LatLon[]) => {
    const flat: number[] = [];
    const count = ring.length > 1 && ring[0]![0] === ring[ring.length - 1]![0] && ring[0]![1] === ring[ring.length - 1]![1] ? ring.length - 1 : ring.length;
    for (let i = 0; i < count; i++) {
      const { x, z } = projection.toLocal(ring[i]![0], ring[i]![1]);
      flat.push(x, z);
    }
    return flat;
  };
  const inBox = (x: number, z: number, extra = 0) => Math.abs(x) <= projection.halfX + extra && Math.abs(z) <= projection.halfZ + extra;
  const groupRings = (feature: OsmFeature) => {
    const rings = (feature.rings ?? []).map(toFlat);
    const outerCount = Number(feature.tags._outer ?? rings.length);
    const groups: number[][][] = rings.slice(0, outerCount).map((ring) => [ring]);
    for (const hole of rings.slice(outerCount)) {
      const owner = groups.find((group) => pointInRing(hole[0]!, hole[1]!, group[0]!));
      if (owner) owner.push(hole);
    }
    return groups;
  };

  // The analysis grid: fine enough to separate crowns, cheap enough to stay under a few seconds.
  onStep("Sviluppo la lastra");
  const canvas = await readPlate(spec.plate, spec, onStep, knownCanvas);
  const gridMpp = Math.max((projection.halfX * 2) / canvas.width, (span / 2048));
  const analysisMpp = Math.max(0.42, gridMpp);
  const grid = {
    width: Math.max(16, Math.round((projection.halfX * 2) / analysisMpp)),
    height: Math.max(16, Math.round((projection.halfZ * 2) / analysisMpp)),
    mpp: analysisMpp,
  };
  const toPx = (ring: number[]) => ring.map((v, i) => (i % 2 ? (v + projection.halfZ) / grid.mpp : (v + projection.halfX) / grid.mpp));

  // Mapped features.
  type Pending = Omit<Building, "base" | "top" | "height" | "source" | "confidence" | "roofTone" | "shadowHeight"> & { tagHeight: number | null; levelHeight: number | null };
  const pending: Pending[] = [];
  const addBuilding = (feature: OsmFeature, isPart: boolean) => {
    groupRings(feature).forEach((rings, index) => {
      const outer = rings[0]!;
      if (outer.length < 6) return;
      let inside = false;
      for (let i = 0; i < outer.length; i += 2) if (inBox(outer[i]!, outer[i + 1]!, 8)) inside = true;
      if (!inside) return;
      const tags = feature.tags;
      const levelsTag = Number.parseFloat(tags["building:levels"] ?? tags.levels ?? "");
      const roofLevels = Number.parseFloat(tags["roof:levels"] ?? "");
      const tagHeight = parseMeters(tags.height ?? tags["building:height"] ?? tags.est_height);
      const levels = Number.isFinite(levelsTag) ? Math.max(1, levelsTag) : 0;
      const minLevel = Number.parseFloat(tags["building:min_level"] ?? tags.min_level ?? "");
      const minTag = parseMeters(tags.min_height ?? tags["building:min_height"]);
      const roofTag = parseMeters(tags["roof:height"]);
      pending.push({
        id: `${feature.id}${index ? `-${index}` : ""}`,
        rings,
        tags,
        tagHeight: Number.isFinite(tagHeight) && tagHeight > 0 ? tagHeight : null,
        levelHeight: levels ? levels * 3.2 + (Number.isFinite(roofLevels) ? roofLevels * 2.8 + (isPart ? 0 : aboveLevels(levels, tags["roof:shape"], true)) : Number.isFinite(roofTag) ? roofTag : isPart ? 0 : aboveLevels(levels, tags["roof:shape"])) : null,
        minHeight: Number.isFinite(minTag) ? minTag : Number.isFinite(minLevel) ? minLevel * 3.2 : 0,
        levels,
        roofShape: tags["roof:shape"] ?? "",
        roofHeight: Number.isFinite(roofTag) ? roofTag : 0,
        isPart,
        hidden: false,
        area: Math.abs(ringArea(outer)),
      });
    });
  };
  for (const feature of bundle.buildings) addBuilding(feature, false);
  for (const feature of bundle.parts) addBuilding(feature, true);

  const parts = pending.filter((item) => item.isPart);
  /** The plan a place of worship is judged by: the whole church's, also for the parts of it. */
  const worshipArea = new Map<string, number>();
  const mid = (ring: number[]) => {
    let x = 0;
    let z = 0;
    for (let i = 0; i < ring.length; i += 2) {
      x += ring[i]!;
      z += ring[i + 1]!;
    }
    return [x / (ring.length / 2), z / (ring.length / 2)] as const;
  };
  const inherited = ["building", "historic", "historic:civilization", "building:architecture", "building:material", "building:colour", "roof:material", "roof:colour", "ruins", "name"];
  for (const item of pending) {
    if (item.isPart) continue;
    const mine = parts.filter((part) => pointInRing(...mid(part.rings[0]!), item.rings[0]!));
    const worship = monumentOf(item.tags) === "culto";
    if (worship) worshipArea.set(item.id, item.area);
    if (!mine.length) continue;
    // A church of which the map draws only the tower keeps its nave around it.
    item.hidden = !worship || partsCover(item, mine) >= COVERED;
    for (const part of mine) {
      if (worship) worshipArea.set(part.id, item.area);
      for (const key of inherited) if (item.tags[key] && !part.tags[key]) part.tags = { ...part.tags, [key]: item.tags[key]! };
    }
    if (item.hidden) continue;
    for (const part of mine) part.standsIn = item.id;
    // The height written on it is its tower's.
    const tallest = Math.max(0, ...mine.map((part) => part.tagHeight ?? 0));
    if (item.tagHeight != null && tallest >= item.tagHeight - 1) item.tagHeight = null;
  }
  // Read from the map's own heights, before any of them is cut.
  const cuts = parts.map((part) => stackedAt(part, parts));
  for (const [k, cut] of cuts.entries()) {
    if (cut == null) continue;
    const base = parts[k]!;
    Object.assign(base, { carries: base.tagHeight, tagHeight: cut, levels: 0, roofShape: "flat", roofHeight: 0 });
    // What stands on a belfry is belfry too.
    for (const part of parts) {
      if (part.minHeight < cut - 1 || part.tags["tower:type"] || !base.tags["tower:type"] || !pointInRing(...mid(part.rings[0]!), base.rings[0]!)) continue;
      part.tags = { ...part.tags, "tower:type": base.tags["tower:type"]! };
    }
  }

  const highways: LineFeature[] = bundle.highways.map((feature) => {
    const tags = feature.tags;
    const lanes = Number.parseFloat(tags.lanes ?? "");
    const tagged = parseMeters(tags.width);
    const width = Number.isFinite(tagged) ? tagged : Number.isFinite(lanes) ? lanes * 3.2 : (ROAD_WIDTH[tags.highway ?? ""] ?? 4);
    return { id: feature.id, tags, pts: toFlat(feature.line!), width };
  });
  const lineOf = (feature: OsmFeature, width: number): LineFeature => ({ id: feature.id, tags: feature.tags, pts: toFlat(feature.line!), width });
  const waterAreas: AreaFeature[] = bundle.waterAreas.map((feature) => ({ id: feature.id, tags: feature.tags, rings: (feature.rings ?? []).map(toFlat) }));
  const waterLines = bundle.waterLines.map((feature) => {
    const tagged = parseMeters(feature.tags.width);
    const kind = feature.tags.waterway;
    return lineOf(feature, Number.isFinite(tagged) ? tagged : kind === "river" ? 30 : kind === "canal" ? 10 : kind === "stream" ? 2.5 : 1.5);
  });
  const pointOf = (feature: OsmFeature): PointFeature => {
    if (feature.at) {
      const { x, z } = projection.toLocal(feature.at[0], feature.at[1]);
      return { id: feature.id, tags: feature.tags, x, z };
    }
    const ring = toFlat(feature.rings?.[0] ?? []);
    let x = 0;
    let z = 0;
    for (let i = 0; i < ring.length; i += 2) {
      x += ring[i]!;
      z += ring[i + 1]!;
    }
    return { id: feature.id, tags: feature.tags, x: x / Math.max(1, ring.length / 2), z: z / Math.max(1, ring.length / 2) };
  };
  const osmTrees = bundle.trees.map(pointOf).filter((tree) => inBox(tree.x, tree.z));

  // Storey height of this box, where the map gives both a height and a floor count on the same buildings.
  const storey = storeyHeight(pending.filter((item) => !item.isPart && item.levels > 0 && item.tagHeight != null).map((item) => ({ height: item.tagHeight!, levels: item.levels, roof: item.levelHeight! - item.levels * 3.2 })));
  if (storey.samples >= STOREY_MIN) {
    for (const item of pending) if (item.levelHeight != null && item.levels > 0) item.levelHeight += item.levels * (storey.metres - 3.2);
    log.push(`Altezza di un piano in questo riquadro: ${storey.metres.toFixed(2)} m, da ${storey.samples} edifici con altezza e piani mappati (3,2 m altrove).`);
  }

  const footprints: Footprint[] = pending
    .filter((item) => !item.isPart)
    .map((item) => ({
      id: item.id,
      rings: item.rings.map(toPx),
      tagHeight: item.tagHeight ?? item.levelHeight ?? undefined,
    }));
  const roads = highways
    .filter((road) => !["footway", "path", "steps", "cycleway", "track", "corridor", "proposed", "construction"].includes(road.tags.highway ?? "") && road.tags.tunnel !== "yes")
    .map((road) => ({ pts: toPx(road.pts), halfWidth: road.width / 2 / grid.mpp }));
  const waterPx = waterAreas.map((area) => area.rings.map(toPx));

  // Terrain: SRTM is a surface model, so a city's roofs show through as bumps: smooth harder where it is built.
  const built = new Float32Array(size * size);
  for (const item of pending) {
    if (item.isPart) continue;
    const ring = item.rings[0]!;
    for (let i = 0; i < ring.length; i += 2) {
      const gx = Math.round((ring[i]! + half) / spacing);
      const gz = Math.round((ring[i + 1]! + half) / spacing);
      if (gx >= 0 && gz >= 0 && gx < size && gz < size) built[gz * size + gx] = 1;
    }
  }
  const density = blurField(built, size, Math.round(20 / spacing));
  let peak = 0;
  for (const v of density) peak = Math.max(peak, v);
  const soft = blurField(raw, size, Math.max(1, Math.round(9 / spacing)));
  const hard = blurField(raw, size, Math.max(2, Math.round(28 / spacing)));
  const heights = new Float32Array(size * size);
  let min = Infinity;
  let max = -Infinity;
  for (let k = 0; k < heights.length; k++) {
    const t = peak > 0 ? Math.min(1, (density[k]! / peak) * 2.5) : 0;
    const value = soft[k]! * (1 - t) + hard[k]! * t;
    heights[k] = value;
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  const terrain: TerrainData = { size, spacing, heights, min, max };
  const heightAt = terrainSampler(terrain);

  onStep("Leggo ombre, sole, chiome e tetti dalla ripresa");
  const elevationStep = Math.max(2, Math.round(10 / grid.mpp));
  const elevW = Math.ceil(grid.width / elevationStep);
  const elevH = Math.ceil(grid.height / elevationStep);
  const elevation = new Float32Array(elevW * elevH);
  for (let y = 0; y < elevH; y++) {
    for (let x = 0; x < elevW; x++) elevation[y * elevW + x] = heightAt((x + 0.5) * elevationStep * grid.mpp - projection.halfX, (y + 0.5) * elevationStep * grid.mpp - projection.halfZ);
  }
  // What stands over the ground, for the plates that lean: the parts where the map has them, whole outlines elsewhere.
  const outlines = pending.filter((item) => !item.isPart);
  const inside = (ring: number[], outline: number[]) => {
    let x = 0;
    let z = 0;
    for (let i = 0; i < ring.length; i += 2) {
      x += ring[i]!;
      z += ring[i + 1]!;
    }
    return pointInRing(x / (ring.length / 2), z / (ring.length / 2), outline);
  };
  const standing = pending
    .filter((item) => !item.hidden)
    .map((item) => ({ item, h: item.tagHeight ?? roofs[item.id]?.[0] ?? item.levelHeight }));
  const told = standing.flatMap((row) => (row.h == null ? [] : [row.h])).sort((a, b) => a - b);
  const bodies = standing.map(({ item, h }) => ({
    rings: item.rings.map(toPx),
    h: h ?? told[told.length >> 1] ?? 9,
    owner: item.isPart ? outlines.findIndex((row) => inside(item.rings[0]!, row.rings[0]!)) : outlines.indexOf(item),
  }));

  if (canopyAsked) onStep("Leggo la carta mondiale delle chiome");
  const canopy = await canopyAsked;

  // Once any plate has a pose the map is the reference, and stays still.
  const still = Object.keys(spec.poses ?? {}).length > 0;
  const context = {
    elevation,
    elevationStep,
    projection,
    footprints,
    roads,
    water: waterPx,
    osmTrees: osmTrees.map((tree) => ({ x: (tree.x + projection.halfX) / grid.mpp, y: (tree.z + projection.halfZ) / grid.mpp, tags: tree.tags })),
    pxScale: 1 / grid.mpp,
    grid,
    heightAt,
    poseOf: (ref: PlateRef) => poseFor(spec, ref),
    bodies,
    still,
    canopy,
  };
  const plate = await interpretPlate(spec.plate, canvas, context);
  const reading = plate.analysis;
  const shift = reading.registration;
  const pose = context.poseOf(plate.ref);
  if (pose?.source === "tetti") log.push(`Questa ripresa non ha una sola geometria (${pose.detail}): resta appoggiata ai tetti, e il suo suolo può stare qualche metro fuori posto.`);
  else if (pose) log.push(`Ripresa letta ${Math.hypot(pose.x, pose.z).toFixed(1)} m più in là, dove il suo suolo combacia con la mappa (${pose.source}). La striscia di suolo coperta dagli edifici inclinati, ${reading.stats.hiddenGround ?? 0} m², è ricostruita dai dintorni.`);
  if (plate.canopy) {
    const { measured, removed, added, date } = plate.canopy;
    log.push(`Alberi confrontati con la carta mondiale delle chiome${date ? ` (immagini del ${date.slice(0, 4)})` : ""}: ${measured} altezze, ${removed} chiome lette dalla lastra tolte perché la carta non vede nulla in piedi${added ? `, ${added} aggiunte che la lastra, senza foglie, non mostra` : ""}.`);
  } else if (canopyMap) log.push("Carta mondiale delle chiome non raggiunta: gli alberi restano come letti dalla lastra.");
  if (shift.applied) log.push(`Mappa e lastra co-registrate: spostamento ${shift.dx.toFixed(1)} m E, ${(-shift.dy).toFixed(1)} m N.`);

  const applyShift = (ring: number[]) => {
    if (!shift.applied) return ring;
    return ring.map((v, i) => v + (i % 2 ? shift.dy : shift.dx));
  };

  /** What the shadows say of a building, unless no church of that size could cast one so. */
  const believed = (item: Pending) => {
    const read = reading.heights[item.id];
    const area = worshipArea.get(item.id);
    return read?.h != null && area != null && !worshipShadow(read.h, area) ? undefined : read;
  };
  const measured: { x: number; z: number; h: number }[] = [];
  const centroid = (ring: number[]) => {
    let x = 0;
    let z = 0;
    for (let i = 0; i < ring.length; i += 2) {
      x += ring[i]!;
      z += ring[i + 1]!;
    }
    return { x: x / (ring.length / 2), z: z / (ring.length / 2) };
  };
  for (const item of pending) {
    const read = believed(item);
    const known = item.tagHeight ?? item.levelHeight ?? (read?.h != null && read.confidence > 0.2 ? read.h : null);
    if (known != null && !item.isPart) measured.push({ ...centroid(item.rings[0]!), h: known });
  }

  // Whole outlines only: a part stands inside its own building, and says nothing of a neighbour.
  const whole = pending.filter((item) => !item.isPart);
  const beside = contacts(whole.map((item) => item.rings));
  const plans = new Map(whole.map((item, i) => [item.id, { ...centroid(item.rings[0]!), area: item.area, contact: beside[i]! }]));
  const ways = highways.filter((way) => isPublicWay(way.tags));
  // Without a single street the map says nothing of who looks onto one.
  const yards = ways.length ? inCourtyard(whole.map((item) => item.rings), ways) : [];
  const yard = new Map(whole.map((item, i) => [item.id, yards[i] ?? false]));
  const known: Known[] = whole.flatMap((item) => {
    const read = believed(item);
    const mapped = item.tagHeight ?? item.levelHeight;
    const h = mapped != null ? mapped - TO_MID_ROOF : read?.h != null && read.confidence > 0.2 ? read.h : null;
    return h != null && h > 0 ? [{ ...plans.get(item.id)!, h }] : [];
  });

  const buildings: Building[] = pending.map((item) => {
    const rings = item.rings.map(applyShift);
    const read = believed(item);
    const worship = worshipArea.get(item.id);
    const kind = item.tags.building ?? item.tags["building:part"] ?? "yes";
    let height: number;
    let source: HeightSource;
    let confidence: number;
    let guess: number | undefined;
    let toMidRoof = false;
    if (item.tagHeight != null) {
      height = item.tagHeight;
      source = "OSM height";
      confidence = 1;
    } else if (item.levelHeight != null) {
      height = item.levelHeight;
      source = "OSM piani";
      confidence = 0.85;
    } else if (read?.h != null && read.confidence > 0.2) {
      height = Math.max(read.h, read.atLeast ?? 0);
      source = "ombra";
      confidence = read.confidence;
    } else {
      const c = centroid(item.rings[0]!);
      const near = worship != null ? [] : measured.filter((row) => Math.hypot(row.x - c.x, row.z - c.z) < 180).map((row) => row.h).sort((a, b) => a - b);
      if (near.length >= 3 && !TYPE_HEIGHTS[kind]) {
        height = near[near.length >> 1]!;
        source = "quartiere";
        confidence = 0.35;
      } else {
        height = worship != null ? Math.max(item.minHeight + 3, worshipBody(worship) * WORSHIP_RIDGE) : (TYPE_HEIGHTS[kind] ?? 9);
        source = "tipo edilizio";
        confidence = 0.2;
      }
      if (!item.isPart && worship == null) {
        guess = Math.max(2, height - TO_MID_ROOF);
        const said = fromNeighbours(plans.get(item.id)!, known);
        toMidRoof = said != null;
        if (toMidRoof) height = behind(settle(guess, said), yard.get(item.id));
      }
      // A guess may not go below what the shadow proves, even when the shadow could not be measured whole.
      if (!toMidRoof && read?.atLeast != null && read.atLeast > height) height = read.atLeast;
    }
    const outer = rings[0]!;
    let base = Infinity;
    let sum = 0;
    const count = outer.length / 2;
    for (let i = 0; i < outer.length; i += 2) {
      const h = heightAt(outer[i]!, outer[i + 1]!);
      base = Math.min(base, h);
      sum += h;
    }
    const tone = reading.roofTones[item.id] ?? ([0.5, 0.46, 0.42] as [number, number, number]);
    let roofShape = item.roofShape;
    let roofHeight = item.roofHeight;
    const solidKinds = ["pyramid", "tumulus", "mound"];
    if (solidKinds.includes(kind) || item.tags.man_made === "pyramid" || item.tags.historic === "pyramid") {
      roofShape = kind === "tumulus" || kind === "mound" ? "dome" : "pyramidal";
      roofHeight = height;
    }
    let roofFrom: Building["roofFrom"] = roofShape ? "mappa" : "nessuna";
    const rectangle = item.rings.length === 1 && nearRectangle(item.rings[0]!, item.area);
    // Pitched roofs over any other plan stand on the footprint's straight skeleton; when it cannot be built the roof
    // falls back to what it was before (flat for a presumed one).
    let skeleton: Skeleton | null | undefined;
    const skeletonFits = () => {
      if (skeleton === undefined) skeleton = straightSkeleton(rings);
      return skeleton !== null;
    };
    if (!roofShape && worship != null && (!item.isPart || (item.tagHeight == null && item.levelHeight == null && !item.minHeight)) && skeletonFits()) {
      roofShape = "hipped";
      roofFrom = "presunta";
      roofHeight = Math.min(height * 0.45, skeleton!.deepest * WORSHIP_SLOPE);
    } else if (!roofShape && !item.isPart) {
      // Terracotta tones from the plate suggest a pitched roof where the map says nothing; so does being a mid-sized
      // building of some height, which the laser found pitched or uneven far more often than flat.
      const reddish = tone[0] > tone[1] * 1.14 && tone[0] > tone[2] * 1.3;
      if (reddish && item.area < 900 && (rectangle || skeletonFits())) {
        roofShape = "hipped";
        roofFrom = "colore";
      } else if (presumePitched(height, item.area, false, item.isPart) && (rectangle || skeletonFits())) {
        roofShape = "hipped";
        roofFrom = "presunta";
      }
    }
    const slope = Number.parseFloat(item.tags["roof:angle"] ?? "");
    if (!roofHeight && slope > 5 && slope < 88 && ["pyramidal", "cone"].includes(roofShape)) {
      roofHeight = Math.min(height - item.minHeight, (Math.sqrt(item.area) / 2) * Math.tan((slope * Math.PI) / 180));
    }
    if (roofShape && roofShape !== "flat" && !roofHeight) {
      const width = Math.sqrt(item.area);
      roofHeight = roofShape === "dome" || roofShape === "onion" ? width * 0.42 : presumedRise(height, item.area);
    }
    if (item.levels === 0) item.levels = Math.max(1, Math.round((height - roofHeight) / 3.2));
    const hipLike = roofShape === "hipped" || roofShape === "gabled" || roofShape === "half-hipped" || roofShape === "saltbox";
    if (roofShape && ((hipLike && !rectangle) || steepShape(roofShape))) skeletonFits();
    // The presumed rise comes from the footprint's area, which on an L or around a courtyard says little about how wide
    // the wings are: on the skeleton the slope stays under about 39 degrees, unless the map gives the roof's height.
    if (skeleton && hipLike && !rectangle && !item.roofHeight) roofHeight = Math.min(roofHeight, skeleton.deepest * 0.8);
    // The neighbours tell the middle of the roof: half its rise goes above it, half below.
    if (toMidRoof && roofShape && roofShape !== "flat") {
      height = Math.max(height + roofHeight / 2, roofHeight + 2);
      item.levels = Math.max(1, Math.round((height - roofHeight) / 3.2));
    }
    return {
      ...item,
      skeleton: skeleton ?? undefined,
      rings,
      height,
      source,
      confidence,
      guess,
      contact: plans.get(item.id)?.contact,
      yard: yard.get(item.id),
      roofShape: roofShape || "flat",
      roofFrom,
      roofHeight,
      roofTone: tone,
      base,
      top: sum / count + height,
      shadowHeight: read?.h ?? null,
      shadowFloor: read?.atLeast,
    } satisfies Building;
  });

  // Footprints the plate shows but the map does not, once checked against what is mapped.
  plate.masses = plate.masses.filter((mass) => mass.area > 18);

  onStep("Guardo la terra intorno alla ripresa");
  const far = await loadFarField(spec, projection, plate.ref, terrain).catch(() => null);

  onStep("Chiedo il tempo alla stazione");
  const weather = await api.weather<LiveWeather>(projection.lat0, projection.lon0).catch(() => null);
  if (weather) log.push(`Meteo reale ${weather.timezone}, fonte Open-Meteo.`);

  const shiftLine = (line: LineFeature): LineFeature => ({ ...line, pts: applyShift(line.pts) });
  const shiftPoint = (point: PointFeature): PointFeature => (shift.applied ? { ...point, x: point.x + shift.dx, z: point.z + shift.dy } : point);

  return {
    rereadCtx: context,
    data: {
      spec,
      projection,
      plate,
      buildings,
      highways: highways.map(shiftLine),
      railways: bundle.railways.map((feature) => shiftLine(lineOf(feature, 1.6))),
      barriers: bundle.barriers.map((feature) => shiftLine(lineOf(feature, 0.3))),
      waterLines: waterLines.map(shiftLine),
      waterAreas,
      landcover: bundle.landcover.map((feature) => ({ id: feature.id, tags: feature.tags, rings: (feature.rings ?? []).map(toFlat).map(applyShift) })),
      structures: bundle.structures.map((feature) => ({ id: feature.id, tags: feature.tags, rings: (feature.rings ?? []).map(toFlat).map(applyShift) })),
      props: bundle.props.map(pointOf).map(shiftPoint).filter((prop) => inBox(prop.x, prop.z)),
      places: bundle.places.map(pointOf).map(shiftPoint),
      osmTrees,
      frame: shift.applied ? { x: shift.dx, z: shift.dy } : { x: 0, z: 0 },
      terrain,
      far,
      weather,
      osmSource: bundle.source,
      log,
    },
  };
}

/** The tiles a plate's surroundings are drawn from. */
export const plateSource = (ref: PlateRef) => (ref.kind === "wayback" ? `wb-${ref.release}` : ref.kind === "tiles" && ref.source !== "dem" ? ref.source : "esri");

/** Ground heights over a square on the field's centre, on an even grid. */
export async function landGrid(projection: Projection, span: number, size: number, z: number) {
  const dem = await loadDem(boxAround(projection.lat0, projection.lon0, span, span), z);
  const heights = new Float32Array(size * size);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const { lat, lon } = projection.toLatLon(-span / 2 + (i / (size - 1)) * span, -span / 2 + (j / (size - 1)) * span);
      const h = sampleTerrarium(dem, z, lat, lon);
      heights[j * size + i] = h > -500 && h < 9000 ? h : Number.NaN;
    }
  }
  fillGaps(heights, size);
  return heights;
}

async function loadFarField(spec: FieldSpec, projection: Projection, ref: PlateRef, terrain: TerrainData): Promise<FarField> {
  const span = 24000;
  const size = 129;
  const box = boxAround(projection.lat0, projection.lon0, span, span);
  const [{ canvas }, heights] = await Promise.all([stitchPlate(box, plateSource(ref), bestZoom(box, 2048, 15)), landGrid(projection, span, size, 11)]);
  const far: FarField = { size, span, heights, plate: canvas, attribution: spec.name };
  // The near terrain may be another model, or corrected by the laser: no step at the rim.
  joinLand(far, terrainSampler(terrain), ((terrain.size - 1) * terrain.spacing) / 2, 6000);
  return far;
}
