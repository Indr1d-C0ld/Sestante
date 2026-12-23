import type { PlateRef, PlateVersion, StereoSummary } from "../core/types.ts";
import type { StereoInput, StereoResult } from "../vision/stereo.ts";
import type { StereoReply } from "../vision/stereoWorker.ts";
import { fillRing } from "../vision/analyze.ts";
import { FIXED_SOURCES } from "../vision/laser.ts";
import type { Engine } from "../world/engine.ts";
import { readPlate, type Building } from "./load.ts";

/** Side of a cell and of the largest square read at once, metres. Beyond it memory and time grow without better heights. */
const CELL = 0.4;
export const WINDOW = 800;
export const MOST_PLATES = 10;

/** Satellites take the whole box in one look. An aerial mosaic is many looks sewn together, each with a lean of its own. */
const SATELLITE = /^(WV|GE|LG|QB|IK|PHR|PNEO)/;

/** Dated satellite photographs sharp enough to compare, newest first. When there are more than needed, the sharpest stay. */
export function stereoPlates(versions: PlateVersion[], limit = MOST_PLATES) {
  const seen = new Set<string>();
  const dated = versions.filter((row) => {
    const c = row.capture;
    if (!c?.date || !SATELLITE.test(c.sensor ?? "") || (c.resolution ?? 0.5) > 0.7) return false;
    const key = `${c.date}|${c.sensor}`;
    return !seen.has(key) && !!seen.add(key);
  });
  if (dated.length <= limit) return dated;
  const kept = new Set([...dated].sort((a, b) => (a.capture!.resolution ?? 0.5) - (b.capture!.resolution ?? 0.5)).slice(0, limit));
  return dated.filter((row) => kept.has(row));
}

/**
 * Half the band that holds four buildings out of five, measured against the laser where the method calls itself sound.
 * Never narrower than the band of heights which fit the plates almost as well.
 */
export const stereoMargin = (h: number, spread: number) => Math.max(spread, 2 + 0.12 * h);

/** What each building was before the heights from the plates, so that they can be taken off again. */
type Before = Pick<Building, "height" | "top" | "source" | "confidence" | "levels" | "range" | "shots">;
const before = new WeakMap<Building, Before>();

const original = (b: Building): Before => before.get(b) ?? b;

export async function measureStereo(
  engine: Engine,
  versions: PlateVersion[],
  cache: Map<string, HTMLCanvasElement>,
  onStep: (text: string, share: number) => void,
  signal: AbortSignal,
): Promise<StereoSummary> {
  const p = engine.data.projection;
  const rows = stereoPlates(versions);
  const spanX = Math.min(WINDOW, p.halfX * 2);
  const spanZ = Math.min(WINDOW, p.halfZ * 2);
  const west = Math.max(-p.halfX, Math.min(p.halfX - spanX, engine.pos.x - spanX / 2));
  const north = Math.max(-p.halfZ, Math.min(p.halfZ - spanZ, engine.pos.z - spanZ / 2));
  const w = Math.round(spanX / CELL);
  const h = Math.round(spanZ / CELL);
  if (engine.plate.canvas.width / (p.halfX * 2) < 1.4) throw new Error("Il riquadro è troppo grande: le riprese sono sviluppate a più di 70 cm per pixel e i tetti non si riconoscono. Apri una spedizione più piccola, entro un chilometro e mezzo di lato.");
  const small = document.createElement("canvas");
  small.width = w;
  small.height = h;
  const ctx = small.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = "high";
  const plates: StereoInput["plates"] = [];
  for (const [i, row] of rows.entries()) {
    signal.throwIfAborted();
    const date = row.capture!.date!;
    onStep(`Sviluppo la ripresa del ${date} (${i + 1} di ${rows.length})`, (i / rows.length) * 0.3);
    const ref: PlateRef = { kind: "wayback", release: row.release, published: row.published, capture: row.capture };
    const key = `wb-${row.release}`;
    let canvas = cache.get(key);
    if (!canvas) {
      canvas = await readPlate(ref, engine.data.spec, () => undefined);
      cache.set(key, canvas);
    }
    const kx = canvas.width / (p.halfX * 2);
    const kz = canvas.height / (p.halfZ * 2);
    ctx.drawImage(canvas, (west + p.halfX) * kx, (north + p.halfZ) * kz, spanX * kx, spanZ * kz, 0, 0, w, h);
    const px = ctx.getImageData(0, 0, w, h).data;
    const lum = new Uint8Array(w * h);
    for (let k = 0; k < lum.length; k++) lum[k] = (px[k * 4]! + px[k * 4 + 1]! + px[k * 4 + 2]!) / 3;
    plates.push({ key, date, lum });
  }
  const toCell = (ring: number[]) => ring.map((v, i) => (i % 2 ? (v - north) / CELL : (v - west) / CELL));
  const footprints = engine.data.buildings
    .filter((b) => !b.hidden && b.minHeight <= 0)
    .map((b) => ({ id: b.id, rings: b.rings.map(toCell), storeys: Number.parseFloat(b.tags["building:levels"] ?? "") || null }))
    .filter((f) => f.rings[0]!.some((v, i) => i % 2 === 0 && v > 0 && v < w && f.rings[0]![i + 1]! > 0 && f.rings[0]![i + 1]! < h));
  const avoid = new Uint8Array(w * h);
  for (const area of engine.data.waterAreas) fillRing(avoid, { w, h }, area.rings.map(toCell));
  const input: StereoInput = { plates, w, h, cell: CELL, lat: p.lat0, lon: p.lon0, footprints, avoid };
  const result = await runStereo(input, (text, share) => onStep(text, 0.3 + share * 0.7), signal);
  return {
    at: new Date().toISOString(),
    applied: false,
    heights: Object.fromEntries(result.heights.filter((row) => row.sure).map((row) => [row.id, [Number(row.h.toFixed(2)), Number(stereoMargin(row.h, row.spread).toFixed(2))]])),
    roofs: result.heights.length,
    plates: result.plates.map((row, i) => ({
      key: row.key,
      date: row.date,
      sensor: rows[i]!.capture?.sensor ?? null,
      leanX: row.leanX,
      leanZ: row.leanZ,
      shift: Math.hypot(row.shiftX, row.shiftZ),
      ratio: row.ratio,
      state: row.state,
      twin: row.twin ? (result.plates.find((o) => o.key === row.twin)?.date ?? null) : null,
      altitude: row.step?.altitude ?? null,
    })),
    scale: result.scale,
    shadowScale: result.shadowScale,
    floorScale: result.floorScale,
    floorCount: result.floorCount,
    clear: result.clear,
    sound: result.sound,
    agree: result.agree,
    scatter: result.scatter,
    reason: result.reason,
    window: { x: west + spanX / 2, z: north + spanZ / 2, width: spanX, depth: spanZ },
  };
}

function runStereo(input: StereoInput, onStep: (text: string, share: number) => void, signal: AbortSignal) {
  return new Promise<StereoResult>((resolve, reject) => {
    // Its own worker, made for this count and closed with it: stopping is closing it.
    const worker = new Worker(new URL("../vision/stereoWorker.ts", import.meta.url), { type: "module" });
    const stop = () => {
      worker.terminate();
      reject(signal.reason as Error);
    };
    signal.addEventListener("abort", stop, { once: true });
    const close = () => {
      signal.removeEventListener("abort", stop);
      worker.terminate();
    };
    worker.onmessage = (event: MessageEvent<StereoReply>) => {
      const { step, share, result, error } = event.data;
      if (step != null) onStep(step, share ?? 0);
      if (!result && !error) return;
      close();
      if (result) resolve(result);
      else reject(new Error(error));
    };
    worker.onerror = (event) => {
      close();
      reject(new Error(event.message || "Il calcolo si è fermato"));
    };
    worker.postMessage(input, [...input.plates.map((row) => row.lum.buffer as ArrayBuffer), input.avoid!.buffer as ArrayBuffer]);
  });
}

/** Which buildings would change, and by how much. A height written on the map, or read by a laser, stays. */
export function stereoChanges(engine: Engine, summary: StereoSummary) {
  return engine.data.buildings.flatMap((b) => {
    const row = summary.heights[b.id];
    if (!row || b.hidden || FIXED_SOURCES.has(original(b).source)) return [];
    return [{ b, was: original(b), to: row[0] + b.roofHeight / 2, margin: row[1] }];
  });
}

export function applyStereo(engine: Engine, summary: StereoSummary) {
  const rows = stereoChanges(engine, summary).filter((row) => row.to >= 2);
  for (const { b, was, to, margin } of rows) {
    if (!before.has(b)) before.set(b, { height: b.height, top: b.top, source: b.source, confidence: b.confidence, levels: b.levels, range: b.range, shots: b.shots });
    // Measured to the middle of the roof, which on a pitched one lies halfway between eave and ridge.
    b.top = b.top - b.height + to;
    b.height = to;
    b.source = "ombre e parallasse";
    b.range = [Math.max(1, to - margin), to + margin];
    b.shots = summary.plates.length;
    b.confidence = Math.max(0.4, Math.min(0.9, 1 - margin / Math.max(4, to)));
    if (was.levels) b.levels = Math.max(1, Math.round((to - b.roofHeight) / 3.2));
  }
  return rows.length;
}

export function removeStereo(engine: Engine) {
  let back = 0;
  for (const b of engine.data.buildings) {
    const was = before.get(b);
    if (!was) continue;
    before.delete(b);
    if (b.source !== "ombre e parallasse") continue;
    Object.assign(b, was);
    back++;
  }
  return back;
}
