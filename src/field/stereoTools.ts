import { plateKey, poseFor, shotOf, type PlatePart, type PlatePose, type PlateRef, type PlateVersion, type StereoSummary } from "../core/types.ts";
import { canPlace, LEAST_PART, wholePlate, type StereoInput, type StereoResult } from "../vision/stereo.ts";
import type { RoofsInput, StereoAsk, StereoReply } from "../vision/stereoWorker.ts";
import { api, scaleCanvas } from "../core/api.ts";
import { behind, fromNeighbours, settle, TO_MID_ROOF, type Known } from "../core/neighbours.ts";
import { fillRing } from "../vision/analyze.ts";
import { FIXED_SOURCES } from "../vision/laser.ts";
import type { Engine } from "../world/engine.ts";
import { readPlate, type Building, type interpretPlate } from "./load.ts";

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
/** The height given to a building the plates could not measure, from its measured neighbours. */
const followed = new WeakMap<Building, number>();

const original = (b: Building): Before => before.get(b) ?? b;

/** Seams of the plates, three questions at a time: the service slows down with more. A plate whose answer never comes stays whole. */
async function seamsOf(engine: Engine, rows: PlateVersion[], onDone: (done: number) => void, signal: AbortSignal) {
  const out = new Array<PlatePart[] | null>(rows.length).fill(null);
  let [next, done] = [0, 0];
  const ask = async () => {
    while (next < rows.length && !signal.aborted) {
      const i = next++;
      out[i] = await api.parts(rows[i]!.release, engine.data.spec.bbox, engine.data.spec.zoom).catch(() => null);
      onDone(++done);
    }
  };
  await Promise.all([ask(), ask(), ask()]);
  signal.throwIfAborted();
  return out;
}

/** Which photograph each cell of a grid shows, as the plate is published. Cells no contour claims get the number after the last. */
function labelParts(parts: PlatePart[], west: number, north: number, cell: number, w: number, h: number) {
  const label = new Uint8Array(w * h).fill(parts.length);
  parts.forEach((part, i) => {
    const mask = new Uint8Array(w * h);
    fillRing(mask, { w, h }, part.rings.map((ring) => ring.map((v, j) => (v - (j % 2 ? north : west)) / cell)));
    for (let k = 0; k < label.length; k++) if (mask[k]) label[k] = i;
  });
  return label;
}

/** Whether two releases were sewn from the same photographs along the same lines. */
function sameSeams(a: PlatePart[], b: PlatePart[], halfX: number, halfZ: number) {
  if (a.length !== b.length || a.some((part, i) => shotOf(part.capture) !== shotOf(b[i]!.capture))) return false;
  const [one, two] = [a, b].map((parts) => labelParts(parts, -halfX, -halfZ, 4, Math.ceil(halfX / 2), Math.ceil(halfZ / 2)));
  return one!.reduce((s, v, k) => s + (v === two![k] ? 1 : 0), 0) > one!.length * 0.98;
}

export async function measureStereo(
  engine: Engine,
  versions: PlateVersion[],
  cache: Map<string, HTMLCanvasElement>,
  /** The map as it came, and the grid the plates are analysed on. */
  ctx: Pick<Parameters<typeof interpretPlate>[2], "footprints" | "grid"> | null,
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
  const pen = small.getContext("2d", { willReadFrequently: true })!;
  pen.imageSmoothingQuality = "high";
  const plates: StereoInput["plates"] = [];
  // A plate may already be read shifted, and the map may lie on the roofs: what a pose needs is the ground against the map itself.
  const moved: { x: number; z: number }[] = [];
  const poses: (PlatePose | null)[] = [];
  const canvases = new Map<string, HTMLCanvasElement>();
  onStep("Chiedo a Esri se le riprese sono cucite da più fotografie", 0);
  const seams = await seamsOf(engine, rows, (done) => onStep(`Chiedo a Esri se le riprese sono cucite da più fotografie: ${done} di ${rows.length}`, (done / rows.length) * 0.1), signal);
  // The same photograph is published again and again: the plate in use may be another release of the one compared, and has
  // the same parts only if it was sewn the same way.
  const same = await Promise.all(rows.map(async (row, i) => {
    if (!seams[i]?.length) return [];
    const releases = new Set([engine.data.plate.ref, engine.plate.ref].flatMap((ref) => (ref.kind === "wayback" && ref.release !== row.release && shotOf(ref.capture) === shotOf(row.capture) ? [ref.release] : [])));
    const out: number[] = [];
    for (const release of releases) {
      const other = await api.parts(release, engine.data.spec.bbox, engine.data.spec.zoom).catch(() => null);
      if (other && sameSeams(seams[i]!, other, p.halfX, p.halfZ)) out.push(release);
    }
    return out;
  }));
  signal.throwIfAborted();
  /** Share of the box in photographs the square does not reach. */
  const unseen = new Array<number>(rows.length).fill(0);
  for (const [i, row] of rows.entries()) {
    signal.throwIfAborted();
    const date = row.capture!.date!;
    onStep(`Sviluppo la ripresa del ${date} (${i + 1} di ${rows.length})`, 0.1 + (i / rows.length) * 0.2);
    const ref: PlateRef = { kind: "wayback", release: row.release, published: row.published, capture: row.capture };
    const key = `wb-${row.release}`;
    const parts = seams[i]?.length ? seams[i]! : null;
    // A sewn plate is measured as it was published, even when it is already read with every part at its place.
    const usual = poseFor(engine.data.spec, ref);
    const pose = parts ? null : usual;
    poses.push(pose);
    moved.push({ x: engine.data.frame.x + (pose?.x ?? 0), z: engine.data.frame.z + (pose?.z ?? 0) });
    let canvas = pose === usual ? cache.get(key) : undefined;
    if (!canvas) {
      canvas = await readPlate(ref, pose === usual ? engine.data.spec : { ...engine.data.spec, poses: undefined }, () => undefined);
      if (pose === usual) cache.set(key, canvas);
    }
    canvases.set(key, canvas);
    const kx = canvas.width / (p.halfX * 2);
    const kz = canvas.height / (p.halfZ * 2);
    pen.drawImage(canvas, (west + p.halfX) * kx, (north + p.halfZ) * kz, spanX * kx, spanZ * kz, 0, 0, w, h);
    const px = pen.getImageData(0, 0, w, h).data;
    const lum = new Uint8Array(w * h);
    for (let k = 0; k < lum.length; k++) lum[k] = (px[k * 4]! + px[k * 4 + 1]! + px[k * 4 + 2]!) / 3;
    if (!parts) {
      plates.push({ key, date, lum });
      continue;
    }
    const label = labelParts(parts, west, north, CELL, w, h);
    const box = labelParts(parts, -p.halfX, -p.halfZ, 4, Math.ceil(p.halfX / 2), Math.ceil(p.halfZ / 2));
    const share = (map: Uint8Array, part: number) => map.reduce((s, v) => s + (v === part ? 1 : 0), 0) / map.length;
    parts.forEach((_, part) => {
      const all = share(box, part);
      if (all >= LEAST_PART && share(label, part) < LEAST_PART) unseen[i]! += all;
    });
    plates.push({ key, date, lum, parts: { label, dates: parts.map((part) => part.capture.date) } });
  }
  const toCell = (ring: number[]) => ring.map((v, i) => (i % 2 ? (v - north) / CELL : (v - west) / CELL));
  const footprints = engine.data.buildings
    .filter((b) => !b.hidden && b.minHeight <= 0)
    .map((b) => ({ id: b.id, rings: b.rings.map(toCell), storeys: Number.parseFloat(b.tags["building:levels"] ?? "") || null, now: b.height }))
    .filter((f) => f.rings[0]!.some((v, i) => i % 2 === 0 && v > 0 && v < w && f.rings[0]![i + 1]! > 0 && f.rings[0]![i + 1]! < h));
  const avoid = new Uint8Array(w * h);
  for (const area of engine.data.waterAreas) fillRing(avoid, { w, h }, area.rings.map(toCell));
  const input: StereoInput = { plates, w, h, cell: CELL, lat: p.lat0, lon: p.lon0, footprints, avoid };
  const result = await ask<StereoResult>({ stereo: input }, [...plates.map((row) => row.lum.buffer as ArrayBuffer), avoid.buffer as ArrayBuffer], (text, share) => onStep(text, 0.3 + share * 0.7), signal);
  /** One photograph only if Esri says so of this release and of the others that show the same one. */
  const isSingle = (row: StereoResult["plates"][number]) =>
    row.part == null && result.plates.filter((o) => o.key === row.key || o.key === row.twin || o.twin === row.key).every((o) => seams[plates.findIndex((plate) => plate.key === o.key)]?.length === 0);
  const roofs = new Map<string, { roofX: number; roofZ: number }>();
  const loose = ctx ? [...new Set(result.plates.filter((row) => !wholePlate({ found: row.found, single: isSingle(row) })).map((row) => row.key))] : [];
  if (ctx && loose.length) {
    onStep("Appoggio ai tetti le riprese incerte", 1);
    const { width: w, height: h, mpp } = ctx.grid;
    const input: RoofsInput = { footprints: ctx.footprints, mpp, plates: loose.map((key) => ({ rgba: scaleCanvas(canvases.get(key)!, w, h).getContext("2d")!.getImageData(0, 0, w, h).data, w, h })) };
    const at = await ask<{ x: number; z: number }[]>({ roofs: input }, input.plates.map((row) => row.rgba.buffer as ArrayBuffer), () => undefined, signal);
    loose.forEach((key, i) => {
      const pose = poses[plates.findIndex((plate) => plate.key === key)];
      roofs.set(key, { roofX: at[i]!.x + (pose?.x ?? 0), roofZ: at[i]!.z + (pose?.z ?? 0) });
    });
  }
  return {
    at: new Date().toISOString(),
    applied: false,
    heights: Object.fromEntries(result.heights.filter((row) => row.sure).map((row) => [row.id, [Number(row.h.toFixed(2)), Number(stereoMargin(row.h, row.spread).toFixed(2))]])),
    roofs: result.heights.length,
    plates: result.plates.map((row) => {
      const i = plates.findIndex((plate) => plate.key === row.key);
      const own = rows[i]!.capture;
      // The same mosaic under another release has no contours of its own: those of its twin, with its own date.
      const seam = row.part == null ? undefined : seams[row.seam ? plates.findIndex((plate) => plate.key === row.seam) : i]?.[row.part];
      const single = isSingle(row);
      const piece = seam && (row.seam ? { capture: { ...own!, date: row.date }, rings: seam.rings } : seam);
      return {
      key: row.key,
      ...(piece ? { part: row.part, piece } : {}),
      ...(single ? { single } : {}),
      ...(unseen[i] ? { unseen: unseen[i] } : {}),
      ...(piece && same[i]!.length ? { same: same[i] } : {}),
      date: row.date,
      sensor: (piece ? piece.capture : own)?.sensor ?? null,
      leanX: row.leanX,
      leanZ: row.leanZ,
      shift: Math.hypot(row.shiftX, row.shiftZ),
      groundX: row.shiftX + moved[i]!.x,
      groundZ: row.shiftZ + moved[i]!.z,
      found: row.found,
      ...(!wholePlate({ found: row.found, single }) ? roofs.get(row.key) : {}),
      ratio: row.ratio,
      state: row.state,
      twin: row.twin ? (result.plates.find((o) => o.key === row.twin)?.date ?? null) : null,
      altitude: row.step?.altitude ?? null,
      };
    }),
    unasked: seams.filter((row) => !row).length,
    scale: result.scale,
    shadowScale: result.shadowScale,
    floorScale: result.floorScale,
    floorCount: result.floorCount,
    clear: result.clear,
    sound: result.sound,
    placed: result.placed,
    ...(result.borrowed ? { borrowed: true } : {}),
    agree: result.agree,
    scatter: result.scatter,
    reason: result.reason,
    window: { x: west + spanX / 2, z: north + spanZ / 2, width: spanX, depth: spanZ },
  };
}

function ask<T extends NonNullable<StereoReply["result"]>>(what: StereoAsk, hand: ArrayBuffer[], onStep: (text: string, share: number) => void, signal: AbortSignal) {
  return new Promise<T>((resolve, reject) => {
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
    worker.onmessage = (event: MessageEvent<StereoReply<T>>) => {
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
    worker.postMessage(what, hand);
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

const GUESSED = new Set<Building["source"]>(["quartiere", "tipo edilizio"]);

const planOf = (b: Building) => {
  const ring = b.rings[0]!;
  let x = 0;
  let z = 0;
  for (let i = 0; i < ring.length; i += 2) {
    x += ring[i]!;
    z += ring[i + 1]!;
  }
  return { x: x / (ring.length / 2), z: z / (ring.length / 2), area: b.area, contact: b.contact ?? 0 };
};

/** Buildings with a guessed height that the plates could not measure: their neighbours, now measured, say more than before. */
export function stereoFollowers(engine: Engine, summary: StereoSummary) {
  const whole = engine.data.buildings.filter((b) => !b.isPart);
  const known: Known[] = whole.flatMap((b) => {
    const row = summary.heights[b.id];
    const was = original(b);
    const h = row ? row[0] : was.source === "OSM height" || was.source === "OSM piani" ? was.height - TO_MID_ROOF : 0;
    return h > 0 ? [{ ...planOf(b), h }] : [];
  });
  return whole.flatMap((b) => {
    // A height the laser has scaled already answers to a better judge.
    if (b.hidden || b.guess == null || b.scaledBy || summary.heights[b.id] || !GUESSED.has(original(b).source)) return [];
    const near = fromNeighbours(planOf(b), known);
    if (near == null) return [];
    // The roof's rise is drawn as it was: walls of two metres at least stay under it.
    return [{ b, to: Math.max(behind(settle(b.guess, near), b.yard) + b.roofHeight / 2, b.roofHeight + 2) }];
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
    b.shots = countPlates(summary);
    b.confidence = Math.max(0.4, Math.min(0.9, 1 - margin / Math.max(4, to)));
    if (was.levels) b.levels = Math.max(1, Math.round((to - b.roofHeight) / 3.2));
  }
  for (const { b, to } of stereoFollowers(engine, summary)) {
    if (!before.has(b)) before.set(b, { height: b.height, top: b.top, source: b.source, confidence: b.confidence, levels: b.levels, range: b.range, shots: b.shots });
    b.top = b.top - b.height + to;
    b.height = to;
    if (b.levels) b.levels = Math.max(1, Math.round((to - b.roofHeight) / 3.2));
    followed.set(b, to);
  }
  return rows.length;
}

export function removeStereo(engine: Engine) {
  let back = 0;
  for (const b of engine.data.buildings) {
    const was = before.get(b);
    if (!was) continue;
    before.delete(b);
    // Something else has set the height since: the laser, or a correction of its own.
    if (b.source !== "ombre e parallasse" && followed.get(b) !== b.height) continue;
    Object.assign(b, was);
    back++;
  }
  return back;
}

/** The pose of every plate compared, to be read by from now on. Only where the comparison tells the roofs apart. */
export function stereoPoses(summary: StereoSummary, versions: PlateVersion[]): Record<string, PlatePose> {
  if (!canPlace(summary)) return {};
  const out: Record<string, PlatePose> = {};
  for (const row of summary.plates) {
    if (row.groundX == null || row.groundZ == null || row.found == null) continue;
    // The photograph at the centre gives the plate its pose and its date; the others hang from it.
    if (row.part) continue;
    const others = summary.plates.filter((o) => o.key === row.key && o !== row);
    const whole = [row, ...others].every(wholePlate) && (row.unseen ?? 0) < LEAST_PART;
    const release = Number(row.key.replace("wb-", ""));
    const version = versions.find((v) => v.release === release);
    const ref: PlateRef = { kind: "wayback", release, published: version?.published ?? "", capture: version?.capture ?? null };
    const pose: PlatePose = {
      ...(whole ? { x: row.groundX, z: row.groundZ, leanX: row.leanX, leanZ: row.leanZ, source: "parallasse" } : { x: row.roofX ?? 0, z: row.roofZ ?? 0, leanX: 0, leanZ: 0, source: "tetti" }),
      detail: `${countPlates(summary)} riprese a confronto, ${Math.round(row.found * 100)}% dei tetti ritrovati al loro posto${summary.borrowed ? "; inclinazione in metri presa dalle altezze in uso" : ""}${others.length ? `; cucita da ${others.length + 1} fotografie, le altre: ${others.map((o) => `${o.date ?? "senza data"} ${Math.round((o.found ?? 0) * 100)}%`).join(", ")}` : (row.unseen ?? 0) >= LEAST_PART ? "; una parte del riquadro viene da un'altra fotografia, fuori dalla zona misurata" : ""}`,
      at: summary.at,
      shot: shotOf(ref.capture),
      ...(whole && others.length ? { parts: others.map((o) => ({ ...o.piece!, x: o.groundX!, z: o.groundZ!, leanX: o.leanX, leanZ: o.leanZ })) } : {}),
    };
    for (const one of [release, ...(row.same ?? [])]) out[plateKey({ ...ref, release: one })] = pose;
  }
  return out;
}

/** Plates compared: the parts of a sewn one count once. */
export const countPlates = (summary: StereoSummary) => new Set(summary.plates.map((row) => row.key)).size;

/** Metres between a compared plate's ground and the world's, as things stand now. */
export function groundGap(engine: Engine, row: StereoSummary["plates"][number], versions: PlateVersion[]) {
  if (row.groundX == null || row.groundZ == null) return row.shift;
  const release = Number(row.key.replace("wb-", ""));
  const plate = poseFor(engine.data.spec, { kind: "wayback", release, published: "", capture: versions.find((v) => v.release === release)?.capture ?? null });
  const pose = (row.part && plate?.parts?.find((o) => shotOf(o.capture) === shotOf(row.piece?.capture))) || plate;
  return Math.hypot(row.groundX - engine.data.frame.x - (pose?.x ?? 0), row.groundZ - engine.data.frame.z - (pose?.z ?? 0));
}

export const metres = (v: number | null) => (v == null ? "—" : `${v.toFixed(1)} m`);

/** Plates sewn from more photographs. */
export const countSeamed = (summary: StereoSummary) => new Set(summary.plates.filter((row) => row.piece).map((row) => row.key)).size;

/** Plates compared that stay on the roofs, having no single geometry. */
export const laidOnRoofs = (summary: StereoSummary, poses: Record<string, PlatePose>) => summary.plates.filter((row) => !row.part && poses[row.key.replace("wb-", "wayback:")]?.source === "tetti");

/** What the journal says of a comparison. */
export function stereoNote(found: StereoSummary) {
  const twins = found.plates.filter((row) => row.twin && row.state === "data");
  return {
    title: found.sound ? "Altezze da ombre e parallasse" : found.placed ? "Riprese confrontate: suolo sì, altezze no" : "Ombre e parallasse: qui non bastano",
    text: `${countPlates(found)} riprese confrontate, ${Object.keys(found.heights).length} tetti su ${found.roofs} con un'altezza netta. ${found.sound ? `Scala dalle ombre di ${found.agree} fotografie, d'accordo entro il ${(found.scatter * 100).toFixed(0)}%.` : (found.reason ?? "")}${twins.map((row) => ` La ripresa del ${row.date} è la stessa fotografia di quella del ${row.twin}, e le ombre smentiscono la prima data.`).join("")}`,
    values: { riprese: String(countPlates(found)), "tetti netti": `${(found.clear * 100).toFixed(0)}%`, "edificio mediano": metres(found.scale) },
  };
}

/** What the journal says of an alignment. `was`: how far the ground was out of place. */
export function alignText(summary: StereoSummary, poses: Record<string, PlatePose>, was: string) {
  const laid = laidOnRoofs(summary, poses);
  return `${new Set(Object.values(poses).filter((row) => row.source === "parallasse")).size} riprese si leggono ora dove il loro suolo combacia con la mappa${countSeamed(summary) ? `, e quelle cucite da più fotografie parte per parte` : ""}: ${was}. I tetti leggono la foto più in là, secondo l'inclinazione di ogni ripresa, e la striscia di suolo che gli edifici inclinati coprono è ricostruita dai dintorni.${laid.length ? ` Restano appoggiate ai tetti, perché non hanno una sola geometria, quelle del ${laid.map((row) => row.date).join(", ")}.` : ""}`;
}
