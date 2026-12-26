import { api, stitchPlate } from "../core/api.ts";
import { aroundHeights, joinLand, landSampler, saidHeight, type Outline } from "../core/around.ts";
import { bestZoom, boxAround } from "../core/geo.ts";
import { TO_MID_ROOF, type Known } from "../core/neighbours.ts";
import { nearRectangle } from "../core/roofs.ts";
import { landGrid, parseMeters, plateSource, terrainSampler, TYPE_HEIGHTS, type Building, type FarField, type FieldData } from "./load.ts";

/** Side of the square drawn with its buildings, metres. */
const SPAN = 5000;
/** How far past the rim the picture stays sharp, metres, and the most pixels a side it may take. */
const HEM = 350;
const HEM_PIXELS = 4096;
const GUESSED = new Set(["quartiere", "tipo edilizio", "ripresa"]);

/** `hem`: a sharp strip right past the edge. `land`: the wider square around it. */
export type Around = { hem: FarField; land: FarField; buildings: Building[] };

type Row = { id: string; tags: Record<string, string>; rings: [number, number][][] };

function middle(ring: number[]) {
  let x = 0;
  let z = 0;
  let twice = 0;
  const n = ring.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    twice += ring[i * 2]! * ring[j * 2 + 1]! - ring[j * 2]! * ring[i * 2 + 1]!;
    x += ring[i * 2]! / n;
    z += ring[i * 2 + 1]! / n;
  }
  return { x, z, area: Math.abs(twice / 2) };
}

/** Lets a frame through whenever the work has gone on for longer than one can wait. */
function pauses(ms = 10) {
  let since = performance.now();
  return async () => {
    if (performance.now() - since < ms) return;
    await new Promise((resolve) => setTimeout(resolve));
    since = performance.now();
  };
}

/** The city past the edge of the field: finer land than the horizon's, and the map's buildings on it. Null when the field is already as wide. */
export async function loadAround(data: FieldData): Promise<Around | null> {
  const { projection, terrain } = data;
  const rim = ((terrain.size - 1) * terrain.spacing) / 2;
  if (rim * 2 > SPAN - 1000) return null;
  const box = boxAround(projection.lat0, projection.lon0, SPAN, SPAN);
  const hemSpan = (rim + HEM) * 2;
  const hemBox = boxAround(projection.lat0, projection.lon0, hemSpan, hemSpan);
  const [rows, plate, heights, hemPlate, hemHeights] = await Promise.all([
    api.osmAround<Row[]>(box).catch(() => []),
    stitchPlate(box, plateSource(data.plate.ref), 16),
    landGrid(projection, SPAN, 129, 13),
    stitchPlate(hemBox, plateSource(data.plate.ref), bestZoom(hemBox, HEM_PIXELS, 18)),
    landGrid(projection, hemSpan, 129, 15),
  ]);
  const land: FarField = { size: 129, span: SPAN, heights, plate: plate.canvas, attribution: "" };
  const hem: FarField = { size: 129, span: hemSpan, heights: hemHeights, plate: hemPlate.canvas, attribution: "" };
  const inner = terrainSampler(terrain);
  joinLand(hem, inner, rim, 700);
  const middling = landSampler(hem);
  joinLand(land, middling, hemSpan / 2, 700);
  const outer = landSampler(land);
  const ground = (x: number, z: number) => {
    const out = Math.max(Math.abs(x), Math.abs(z));
    return (out < rim ? inner : out < hemSpan / 2 ? middling : outer)(x, z);
  };

  const taken = new Set(data.buildings.map((b) => b.id.split(":")[0]!));
  const outlines: (Outline & { id: string; rings: number[][] })[] = [];
  const breathe = pauses();
  for (const row of rows) {
    await breathe();
    if (taken.has(row.id) || row.tags.location === "underground") continue;
    const flat = row.rings.map((ring) => {
      const out: number[] = [];
      for (const [lat, lon] of ring.slice(0, -1)) {
        const p = projection.toLocal(lat, lon);
        out.push(p.x + data.frame.x, p.z + data.frame.z);
      }
      return out;
    });
    const outers = Number(row.tags._outer ?? 1);
    for (let k = 0; k < outers; k++) {
      const m = middle(flat[k]!);
      // Small bodies are lost at this distance, and there are thousands of them: the farther, the larger.
      const far = Math.max(Math.abs(m.x), Math.abs(m.z));
      if (m.area < (far < 1000 ? 30 : far < 1700 ? 55 : 80) || (Math.abs(m.x) < projection.halfX && Math.abs(m.z) < projection.halfZ) || far > SPAN / 2) continue;
      outlines.push({ ...m, id: outers > 1 ? `${row.id}:${k}` : row.id, rings: outers > 1 ? [flat[k]!] : flat, tags: row.tags, said: saidHeight(row.tags, parseMeters), kind: TYPE_HEIGHTS[row.tags.building ?? ""] ?? 9 });
    }
  }
  const known: Known[] = data.buildings
    .filter((b) => !b.hidden && !b.isPart && !GUESSED.has(b.source))
    .map((b) => ({ ...middle(b.rings[0]!), contact: b.contact ?? 0.4, h: Math.max(2, b.height - (b.roofHeight ? b.roofHeight / 2 : TO_MID_ROOF)) }));
  const tall = aroundHeights(outlines, known);
  const buildings: Building[] = [];
  for (const outline of outlines) {
    await breathe();
    const { id, rings, tags, area, x, z, said } = outline;
    const height = tall(outline);
    const ring = rings[0]!;
    let base = Infinity;
    for (let k = 0; k < ring.length; k += 2) base = Math.min(base, ground(ring[k]!, ring[k + 1]!));
    // Only plain rectangles are pitched: a roof over any other plan costs more than it shows from here.
    const pitched = area < 400 && tags["roof:shape"] !== "flat" && rings.length === 1 && nearRectangle(ring, area);
    const roofHeight = pitched ? Math.min(height * 0.4, Math.sqrt(area) * 0.22) : 0;
    buildings.push({
      id, rings, tags, height, area, base, roofHeight,
      top: Math.max(base, ground(x, z)) + height,
      minHeight: 0,
      source: said > 0 ? (tags.height ? "OSM height" : "OSM piani") : "quartiere",
      confidence: said > 0 ? 0.6 : 0.2,
      levels: Math.max(1, Math.round((height - roofHeight) / 3.2)),
      roofShape: pitched ? "gabled" : "flat",
      roofTone: [0.5, 0.46, 0.42],
      isPart: false, hidden: false, shadowHeight: null,
    });
  }
  return { hem, land, buildings };
}
