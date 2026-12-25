import { pointInRing } from "../core/geo.ts";
import type { AreaFeature, LineFeature } from "../field/load.ts";
import type { Paving } from "./ground.ts";

/**
 * What the ground is paved with, from the map's `surface` tag: sanpietrini, slabs, blocks, concrete, gravel. The plate
 * cannot tell them apart, a surveyor's note can. Where nobody wrote it down, the streets that share a name or a junction
 * answer for the silent one, failing those the commonest paving of the box, and last the way's type: each reading says
 * which of the four it is. Hiding the tag of 14,243 ways that have one and asking the rest: README, "Pavimentazioni".
 */

/** Where a paving comes from: written on the way itself, taken from the ways around it, the commonest here, or its type's. */
export type PavingSource = "mappa" | "vicini" | "zona" | "tipo";
export type Laid = { kind: Paving; from: PavingSource };

export const CARRIAGE = new Set(["motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "living_street", "service", "motorway_link", "trunk_link", "primary_link", "secondary_link", "tertiary_link", "busway", "road"]);

/** The plate shows these better than any drawing: only their grain is laid, under the plate's own colour. */
export const LOOSE: ReadonlySet<Paving> = new Set<Paving>(["terra", "prato", "ghiaia"]);

const TAGS: [RegExp, Paving][] = [
  [/^(asphalt|tarmac|chipseal|bitumen)/, "asfalto"],
  [/^concrete/, "cemento"],
  [/^unhewn_cobblestone/, "ciottoli"],
  [/^(sett|cobblestone)/, "selciato"],
  [/^bricks?\b/, "masselli"],
  [/^(stone|flagstone)/, "lastre"],
  [/^(gravel|fine_gravel|compacted|pebblestone)/, "ghiaia"],
  [/^(unpaved|ground|dirt|earth|mud|sand|clay|soil|woodchips)/, "terra"],
  [/^grass/, "prato"],
  [/^wood$/, "legno"],
];

/** The paving a `surface` value names; null when it names none we can lay ("paved", metal, rubber). */
export function pavingNamed(surface: string | undefined, driven: boolean): Paving | null {
  if (!surface) return null;
  // One word covers slabs and small blocks alike: wheels break slabs, so a carriageway is taken to be in blocks.
  if (/^paving_stones/.test(surface)) return driven ? "masselli" : "lastre";
  return TAGS.find(([test]) => test.test(surface))?.[1] ?? null;
}

const NAMES: Record<Paving, string> = {
  asfalto: "asfalto",
  lastre: "lastre",
  terra: "terra battuta",
  prato: "erba",
  selciato: "selciato (cubetti di pietra)",
  ciottoli: "acciottolato",
  cemento: "cemento",
  ghiaia: "ghiaia o misto compattato",
  masselli: "masselli",
  legno: "tavolato di legno",
};
export const pavingName = (kind: Paving) => NAMES[kind];
export const PAVING_SOURCES: Record<PavingSource, string> = { mappa: "scritto sulla mappa", vicini: "dedotto dalle vie vicine", zona: "il più comune qui intorno", tipo: "presunto dal tipo di via" };

const lengthOf = (pts: number[]) => {
  let sum = 0;
  for (let i = 2; i < pts.length; i += 2) sum += Math.hypot(pts[i]! - pts[i - 2]!, pts[i + 1]! - pts[i - 1]!);
  return sum;
};

/**
 * The paving of every way that has one written or that its neighbours can answer for. Ways of the same name speak first,
 * then those that share a point, each for its length; carriageways answer for carriageways, footways for footways.
 */
export function readPavings(lines: LineFeature[]): Map<LineFeature, Laid> {
  const driven = (line: LineFeature) => CARRIAGE.has(line.tags.highway ?? "");
  const out = new Map<LineFeature, Laid>();
  const byName = new Map<string, LineFeature[]>();
  const byPoint = new Map<string, LineFeature[]>();
  const add = (map: Map<string, LineFeature[]>, key: string, line: LineFeature) => {
    const list = map.get(key);
    if (!list) map.set(key, [line]);
    else if (list[list.length - 1] !== line) list.push(line);
  };
  for (const line of lines) {
    const kind = pavingNamed(line.tags.surface, driven(line));
    if (!kind) continue;
    out.set(line, { kind, from: "mappa" });
    if (line.tags.name) add(byName, `${driven(line)}|${line.tags.name}`, line);
    for (let i = 0; i < line.pts.length; i += 2) add(byPoint, `${driven(line)}|${line.pts[i]!.toFixed(1)},${line.pts[i + 1]!.toFixed(1)}`, line);
  }
  const vote = (around: Iterable<LineFeature>): Paving | null => {
    const weight = new Map<Paving, number>();
    for (const other of new Set(around)) {
      const kind = pavingNamed(other.tags.surface, driven(other))!;
      weight.set(kind, (weight.get(kind) ?? 0) + Math.max(5, lengthOf(other.pts)));
    }
    let best: Paving | null = null;
    for (const [kind, w] of weight) if (!best || w > weight.get(best)!) best = kind;
    return best;
  };
  const guesses: [LineFeature, Paving][] = [];
  for (const line of lines) {
    if (out.has(line)) continue;
    // Metal, rubber, or a plain "paved": something is written, and it is not for the neighbours to overrule a grate.
    if (line.tags.surface && line.tags.surface !== "paved") continue;
    const same = line.tags.name ? (byName.get(`${driven(line)}|${line.tags.name}`) ?? []) : [];
    let kind = vote(same);
    if (!kind) {
      const met: LineFeature[] = [];
      for (let i = 0; i < line.pts.length; i += 2) met.push(...(byPoint.get(`${driven(line)}|${line.pts[i]!.toFixed(1)},${line.pts[i + 1]!.toFixed(1)}`) ?? []));
      kind = vote(met);
    }
    if (kind && !(line.tags.surface === "paved" && LOOSE.has(kind))) guesses.push([line, kind]);
  }
  for (const [line, kind] of guesses) out.set(line, { kind, from: "vicini" });
  // Where at least ten ways of a sort are written and one paving holds more than half of them, the silent rest get it.
  for (const wheels of [true, false]) {
    const count = new Map<Paving, number>();
    let written = 0;
    for (const [line, laid] of out) {
      if (laid.from !== "mappa" || driven(line) !== wheels) continue;
      written++;
      count.set(laid.kind, (count.get(laid.kind) ?? 0) + 1);
    }
    const usual = written >= 10 ? [...count].find(([kind, n]) => n > written / 2 && !LOOSE.has(kind))?.[0] : undefined;
    if (usual) for (const line of lines) if (driven(line) === wheels && !out.has(line) && !line.tags.surface) out.set(line, { kind: usual, from: "zona" });
  }
  return out;
}

/** The pavement's own material, where the road says it. */
export function sidewalkPaving(tags: Record<string, string>): Laid {
  const kind = pavingNamed(tags["sidewalk:both:surface"] ?? tags["sidewalk:surface"] ?? tags["sidewalk:right:surface"] ?? tags["sidewalk:left:surface"], false);
  return kind ? { kind, from: "mappa" } : { kind: "lastre", from: "tipo" };
}

/** A square, a parking, a pitch: any mapped area whose paving is written. Direction of laying: along its longest side. */
export function pavedArea(area: AreaFeature): { rings: number[][]; kind: Paving; angle: number; size: number } | null {
  const { tags, rings } = area;
  const ring = rings[0];
  if (!ring || ring.length < 6 || (tags.tunnel && tags.tunnel !== "no") || (tags.bridge && tags.bridge !== "no")) return null;
  const kind = pavingNamed(tags.surface, tags.amenity === "parking" || CARRIAGE.has(tags.highway ?? ""));
  if (!kind) return null;
  let longest = 0;
  let angle = 0;
  let twice = 0;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const dx = ring[i]! - ring[j]!;
    const dz = ring[i + 1]! - ring[j + 1]!;
    twice += ring[j]! * ring[i + 1]! - ring[i]! * ring[j + 1]!;
    if (Math.hypot(dx, dz) > longest) {
      longest = Math.hypot(dx, dz);
      angle = Math.atan2(dz, dx);
    }
  }
  return { rings, kind, angle, size: Math.abs(twice) / 2 };
}

export type Underfoot = Laid & { part: "carreggiata" | "marciapiede" | "percorso" | "area"; tags: Record<string, string>; id: string };

type Strip = { pts: number[]; half: number; found: Underfoot; x0: number; z0: number; x1: number; z1: number };

/** What the map lays at a point, in the order the ground draws it: carriageways over footways, pavements over squares. */
export class PavingMap {
  private strips: Strip[] = [];
  private areas: { rings: number[][]; found: Underfoot; size: number }[] = [];

  add(line: LineFeature, laid: Laid, width: number, part: Underfoot["part"]) {
    const half = width / 2;
    const box = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };
    for (let i = 0; i < line.pts.length; i += 2) {
      box.x0 = Math.min(box.x0, line.pts[i]! - half);
      box.x1 = Math.max(box.x1, line.pts[i]! + half);
      box.z0 = Math.min(box.z0, line.pts[i + 1]! - half);
      box.z1 = Math.max(box.z1, line.pts[i + 1]! + half);
    }
    this.strips.push({ pts: line.pts, half, found: { ...laid, part, tags: line.tags, id: line.id }, ...box });
  }

  addArea(area: AreaFeature, kind: Paving, size: number) {
    this.areas.push({ rings: area.rings, found: { kind, from: "mappa", part: "area", tags: area.tags, id: area.id }, size });
    this.areas.sort((a, b) => a.size - b.size);
  }

  at(x: number, z: number): Underfoot | null {
    const rank = { carreggiata: 3, percorso: 2, marciapiede: 1, area: 0 };
    let best: { found: Underfoot; d: number } | null = null;
    for (const s of this.strips) {
      if (x < s.x0 || x > s.x1 || z < s.z0 || z > s.z1) continue;
      if (best && rank[s.found.part] < rank[best.found.part]) continue;
      let d = Infinity;
      for (let i = 0; i + 3 < s.pts.length; i += 2) {
        const ax = s.pts[i]!;
        const az = s.pts[i + 1]!;
        const ex = s.pts[i + 2]! - ax;
        const ez = s.pts[i + 3]! - az;
        const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez + 1e-9)));
        d = Math.min(d, Math.hypot(x - ax - ex * t, z - az - ez * t));
      }
      if (d > s.half) continue;
      if (!best || rank[s.found.part] > rank[best.found.part] || d < best.d) best = { found: s.found, d };
    }
    if (best) return best.found;
    for (const a of this.areas) if (pointInRing(x, z, a.rings[0]!) && !a.rings.slice(1).some((hole) => pointInRing(x, z, hole))) return a.found;
    return null;
  }
}
