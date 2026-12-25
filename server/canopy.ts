import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fromUrl } from "geotiff";
import type { Box } from "./earth.ts";
import { DATA, UA } from "./sources.ts";

/**
 * How tall the trees are, everywhere: CHMv2, the 1 m global canopy height maps by Meta and the World Resources Institute
 * (2026, CC BY 4.0), read by a neural network from Vantor's satellite pictures of 2016 to 2020. No key: cloud-optimised
 * files on AWS Open Data, of which only the few blocks under the box are asked for.
 */
const HOME = "https://dataforgood-fb-data.s3.amazonaws.com/forests/v2/global/dinov3_global_chm_v2_ml3";
const CACHE = join(DATA, "cache", "chiome");
const ZOOM = 10;
/** Cloud in the source picture, or no file there. */
export const UNKNOWN = 255;

const R = 6378137;
const mercatorX = (lon: number) => (R * lon * Math.PI) / 180;
const mercatorY = (lat: number) => R * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));

/** The files are named by quadkey: one digit a level, east and south. */
export function quadkey(x: number, y: number, z: number) {
  let key = "";
  for (let bit = z - 1; bit >= 0; bit--) key += ((x >> bit) & 1) + ((y >> bit) & 1) * 2;
  return key;
}

const HALF = Math.PI * R;
const SIDE = (2 * HALF) / 2 ** ZOOM;

/** The network closes idle connections now and then: a second and a third asking cost little. */
async function again<T>(job: () => Promise<T>): Promise<T> {
  for (let left = 2; ; left--) {
    try {
      return await job();
    } catch (error) {
      if (!left || /404/.test(String(error))) throw error;
      await new Promise((resolve) => setTimeout(resolve, 600));
    }
  }
}

type Rings = number[][][];
type Geometry = { type: string; coordinates?: unknown; geometries?: Geometry[] } | null;
const polygons = (g: Geometry): Rings[] => (!g ? [] : g.type === "Polygon" ? [g.coordinates as Rings] : g.type === "MultiPolygon" ? (g.coordinates as Rings[]) : (g.geometries ?? []).flatMap(polygons));

/** Days of the pictures under the middle of the box; empty when the file of dates does not say. */
async function datesOf(key: string, lat: number, lon: number): Promise<string[]> {
  const res = await fetch(`${HOME}/metadata/${key}.geojson`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) return [];
  const { features } = (await res.json()) as { features: { properties: { acq_date?: string }; geometry: Geometry }[] };
  const holds = (ring: number[][]) => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi, xj, yj] = [ring[i]![0]!, ring[i]![1]!, ring[j]![0]!, ring[j]![1]!];
      if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
  return features.filter((f) => f.properties.acq_date && polygons(f.geometry).some((p) => p[0] && holds(p[0]))).map((f) => f.properties.acq_date!);
}

export type Canopy = { cells: Uint8Array; date: string | null };

/** Canopy height in whole metres on a grid over the box, north to south, 255 where unknown. A coarse cell holds its tallest point. */
export async function canopyGrid(box: Box, cols: number, rows: number): Promise<Canopy> {
  mkdirSync(CACHE, { recursive: true });
  const file = join(CACHE, createHash("md5").update(JSON.stringify({ v: 1, box, cols, rows })).digest("hex"));
  if (existsSync(`${file}.bin`)) return { cells: readFileSync(`${file}.bin`), date: (JSON.parse(readFileSync(`${file}.json`, "utf8")) as { date: string | null }).date };
  const cells = new Uint8Array(cols * rows).fill(UNKNOWN);
  const [x0, x1, yTop, yBottom] = [mercatorX(box.w), mercatorX(box.e), mercatorY(box.n), mercatorY(box.s)];
  const tileX = (x: number) => Math.floor((x + HALF) / SIDE);
  const tileY = (y: number) => Math.floor((HALF - y) / SIDE);
  const middle = { lat: (box.s + box.n) / 2, lon: (box.w + box.e) / 2 };
  let date: string | null = null;
  for (let ty = tileY(yTop); ty <= tileY(yBottom); ty++) {
    for (let tx = tileX(x0); tx <= tileX(x1); tx++) {
      const key = quadkey(tx, ty, ZOOM);
      const found = await again(async () => {
        const tiff = await fromUrl(`${HOME}/chm/${key}.tif`);
        const image = await tiff.getImage(0);
        const [left, , , top] = image.getBoundingBox() as [number, number, number, number];
        const mpp = SIDE / image.getWidth();
        const window: [number, number, number, number] = [
          Math.max(0, Math.floor((x0 - left) / mpp)),
          Math.max(0, Math.floor((top - yTop) / mpp)),
          Math.min(image.getWidth(), Math.ceil((x1 - left) / mpp)),
          Math.min(image.getHeight(), Math.ceil((top - yBottom) / mpp)),
        ];
        const [heights] = (await image.readRasters({ window, interleave: false })) as unknown as [Uint8Array];
        // The second image is the mask of what the picture shows: zero under a cloud.
        const second = (await tiff.getImageCount()) > 1 ? await tiff.getImage(1) : null;
        const [seen] = second && second.getWidth() === image.getWidth() ? ((await second.readRasters({ window, interleave: false })) as unknown as [Uint8Array]) : [null];
        return { heights, seen, window, left, top, mpp };
      }).catch((error: unknown) => {
        // Sea, ice, desert: tiles that were never made.
        if (/404/.test(String(error))) return null;
        throw error;
      });
      if (!found) continue;
      const { heights, seen, window, left, top, mpp } = found;
      const width = window[2] - window[0];
      for (let j = window[1]; j < window[3]; j++) {
        const lat = (2 * Math.atan(Math.exp((top - (j + 0.5) * mpp) / R)) - Math.PI / 2) * (180 / Math.PI);
        const row = Math.floor(((box.n - lat) / (box.n - box.s)) * rows);
        if (row < 0 || row >= rows) continue;
        for (let i = window[0]; i < window[2]; i++) {
          const col = Math.floor(((left + (i + 0.5) * mpp - x0) / (x1 - x0)) * cols);
          if (col < 0 || col >= cols) continue;
          const from = (j - window[1]) * width + i - window[0];
          if (seen && !seen[from]) continue;
          const k = row * cols + col;
          const v = Math.min(UNKNOWN - 1, heights[from]!);
          if (cells[k] === UNKNOWN || v > cells[k]!) cells[k] = v;
        }
      }
      if (tx === tileX(mercatorX(middle.lon)) && ty === tileY(mercatorY(middle.lat))) date = (await datesOf(key, middle.lat, middle.lon).catch(() => [])).sort().at(-1) ?? null;
    }
  }
  // Where the asked grid is finer than the map, the cells no pixel fell into take their neighbour's.
  for (let j = 0; j < rows; j++) for (let i = 1; i < cols; i++) if (cells[j * cols + i] === UNKNOWN && (i + 1 >= cols || cells[j * cols + i + 1] !== UNKNOWN)) cells[j * cols + i] = cells[j * cols + i - 1]!;
  for (let j = 1; j < rows; j++) for (let i = 0; i < cols; i++) if (cells[j * cols + i] === UNKNOWN && (j + 1 >= rows || cells[(j + 1) * cols + i] !== UNKNOWN)) cells[j * cols + i] = cells[(j - 1) * cols + i]!;
  writeFileSync(`${file}.bin`, cells);
  writeFileSync(`${file}.json`, JSON.stringify({ date }));
  return { cells, date };
}
