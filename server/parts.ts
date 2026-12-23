import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Projection, type Bbox } from "../src/core/geo.ts";
import { clipRing } from "../src/core/parts.ts";
import type { Capture, PlatePart } from "../src/core/types.ts";
import { DATA, UA } from "./sources.ts";

type Row = { layerId: number; attributes: Record<string, string> };

/** What Esri's record says of a photograph. */
export function captureOf(a: Record<string, string | number | null>): Capture {
  const raw = String(a.SRC_DATE ?? "");
  return {
    date: /^\d{8}$/.test(raw) ? `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}` : null,
    sensor: (a.SRC_DESC as string) || null,
    provider: (a.NICE_DESC as string) || null,
    product: (a.NICE_NAME as string) || null,
    resolution: Number(a.SRC_RES) || null,
    accuracy: Number(a.SRC_ACC) || null,
    block: (a.BlockName as string) || null,
  };
}

/** The service answers in one second or in fifty, for the same question: the second try often finds it awake. */
async function ask<T>(url: string): Promise<T> {
  for (let tries = 0; ; tries++) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new Error(`risposta ${res.status}`);
      const data = (await res.json()) as T & { error?: { message?: string } };
      if (data.error) throw new Error(data.error.message ?? "errore del servizio");
      return data;
    } catch (e) {
      if (tries) throw e;
    }
  }
}

const BEYOND = 60;

/**
 * The photographs a plate was sewn from inside a box, the one at its centre first, each with the ground it shows. Empty
 * when it is a single photograph. Esri keeps a polygon for each: tens of thousands of vertices along streets and roofs, cut
 * here to the box. Kept on disk, since a published release never changes.
 */
export async function plateParts(release: number, metaUrl: string, box: Bbox, z: number): Promise<PlatePart[]> {
  const dir = join(DATA, "cache", "parts");
  mkdirSync(dir, { recursive: true });
  const name = [box.w, box.s, box.e, box.n].map((v) => v.toFixed(6)).join(",");
  const file = join(dir, `${release}-${createHash("md5").update(`${name}:${z}`).digest("hex").slice(0, 16)}.json`);
  if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8")) as PlatePart[];
  const p = new Projection(box);
  const identify = async (layers: string, geometry: string, type: string) => {
    const query = new URLSearchParams({ f: "json", geometry, geometryType: type, sr: "4326", tolerance: "0", mapExtent: `${box.w},${box.s},${box.e},${box.n}`, imageDisplay: "400,400,96", layers, returnGeometry: "false" });
    const { results = [] } = await ask<{ results?: Row[] }>(`${metaUrl}/identify?${query}`);
    const fits = results.filter(({ attributes: a }) => Number(a.MinMapLevel) <= z && z <= Number(a.MaxMapLevel));
    return fits.length ? fits : results;
  };
  const centre = (await identify("all", `${p.lon0},${p.lat0}`, "esriGeometryPoint"))[0];
  const parts: PlatePart[] = [];
  if (centre) {
    const rows = await identify(`all:${centre.layerId}`, `${box.w},${box.s},${box.e},${box.n}`, "esriGeometryEnvelope");
    const shot = (a: Row["attributes"]) => `${a.SRC_DATE}|${a.SRC_DESC}`;
    // Strips of one pass count as one photograph.
    const shots = new Map<string, Map<string, Row["attributes"]>>([[shot(centre.attributes), new Map()]]);
    for (const { attributes: a } of [centre, ...rows]) {
      if (!shots.has(shot(a))) shots.set(shot(a), new Map());
      shots.get(shot(a))!.set(a.OBJECTID!, a);
    }
    if (shots.size > 1) {
      for (const objects of shots.values()) {
        const rings: number[][] = [];
        for (const id of objects.keys()) {
          const query = new URLSearchParams({ f: "json", objectIds: id, outSR: "4326", maxAllowableOffset: "0.000005", geometryPrecision: "7", outFields: "OBJECTID" });
          const { features = [] } = await ask<{ features?: { geometry?: { rings: [number, number][][] } }[] }>(`${metaUrl}/${centre.layerId}/query?${query}`);
          for (const ring of features[0]?.geometry?.rings ?? []) {
            const flat = ring.flatMap(([lon, lat]) => {
              const at = p.toLocal(lat, lon);
              return [at.x, at.z];
            });
            const cut = clipRing(flat, -p.halfX - BEYOND, -p.halfZ - BEYOND, p.halfX + BEYOND, p.halfZ + BEYOND);
            if (cut.length >= 6) rings.push(cut.map((v) => Number(v.toFixed(2))));
          }
        }
        parts.push({ capture: captureOf([...objects.values()][0]!), rings });
      }
      if (parts.some((row) => !row.rings.length)) throw new Error("contorni incompleti");
    }
  }
  writeFileSync(`${file}.tmp`, JSON.stringify(parts));
  renameSync(`${file}.tmp`, file);
  return parts;
}
