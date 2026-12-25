import * as THREE from "three";
import type { AreaFeature, LineFeature, PointFeature } from "../field/load.ts";
import { GROUND_LAYERS, type Paving } from "./ground.ts";
import { CARRIAGE, LOOSE, pavedArea, PavingMap, readPavings, sidewalkPaving, type Laid } from "./paving.ts";
import { U } from "./shading.ts";

/**
 * Streets as crisp surfaces around the observer. At 0.3 m per pixel a plate cannot show a kerb or a painted line from
 * eye height: here the map's own lines, with their widths, become carriageways, pavements, kerbs and markings, each in the
 * material paving.ts reads for it. Where a road runs and how it is classed is mapped; what is painted on it and whether
 * it has a pavement is presumed, unless tagged.
 */

const WALK = new Set(["footway", "pedestrian", "steps", "path", "cycleway"]);
const KERBED = new Set(["primary", "secondary", "tertiary", "unclassified", "residential", "primary_link", "secondary_link", "tertiary_link"]);

export type Street = { pts: number[]; width: number; road: boolean; laid: Laid; pavement: number; side: Laid; verge: number; centre: "none" | "dashed" | "lanes"; lanes: number; edges: boolean; zebra: boolean };

/** A tunnel is not on the ground, and a bridge has a deck of its own. */
const offGround = (tags: Record<string, string>) => (tags.tunnel && tags.tunnel !== "no") || (tags.bridge && tags.bridge !== "no");

/** What to draw for a mapped way; null for what the plate should keep showing: tracks, tunnels, bridges, unpaved paths. */
export function streetOf(line: LineFeature, urban: boolean, read?: Laid): Street | null {
  const { tags } = line;
  const kind = tags.highway ?? "";
  if (offGround(tags) || tags.area === "yes" || line.pts.length < 4) return null;
  const laid = read ?? readPavings([line]).get(line);
  if (laid && LOOSE.has(laid.kind)) return null;
  const side = sidewalkPaving(tags);
  const base = { pts: line.pts, width: line.width, road: false, side, pavement: 0, verge: 0, centre: "none" as const, lanes: 1, edges: false, zebra: false };
  if (WALK.has(kind)) {
    if (kind === "path" && !tags.surface) return null;
    const own: Laid = laid ?? { kind: kind === "cycleway" ? "asfalto" : "lastre", from: "tipo" };
    if (tags.footway === "crossing" || tags.cycleway === "crossing" || tags.path === "crossing") return { ...base, laid: own, width: Math.max(3, line.width), zebra: true };
    if (kind === "footway" && !tags.surface && !urban) return null;
    return { ...base, laid: own };
  }
  if (!CARRIAGE.has(kind)) return null;
  const oneway = tags.oneway === "yes" || tags.oneway === "1" || tags.oneway === "-1" || kind === "motorway";
  const lanes = Number.parseInt(tags.lanes ?? "", 10) || (oneway ? (line.width >= 6.4 ? 2 : 1) : 2);
  const tagged = tags.sidewalk ?? tags["sidewalk:both"] ?? "";
  const pavement = LOOSE.has(side.kind) ? 0 : /both|left|right|yes/.test(tagged) ? 1.8 : /no|none|separate/.test(tagged) ? 0 : urban && KERBED.has(kind) ? 2.4 : 0;
  const major = /^(motorway|trunk|primary|secondary|tertiary)$/.test(kind);
  const painted = tags.lane_markings !== "no" && line.width >= 5.4 && (major || (kind === "unclassified" && line.width >= 6));
  return {
    ...base,
    road: true,
    laid: laid ?? { kind: "asfalto", from: "tipo" },
    pavement,
    verge: pavement && urban ? 4.5 : 0,
    centre: !painted ? "none" : oneway ? (lanes > 1 ? "lanes" : "none") : lanes > 2 ? "lanes" : "dashed",
    lanes,
    edges: painted && (kind === "motorway" || kind === "trunk" || (!urban && major)),
  };
}

/** Points where three or more road ends meet: no line is painted across a junction. */
export function junctions(lines: LineFeature[]) {
  const seen = new Map<string, { x: number; z: number; n: number; width: number }>();
  for (const line of lines) {
    if (!CARRIAGE.has(line.tags.highway ?? "")) continue;
    const last = line.pts.length - 2;
    for (let i = 0; i <= last; i += 2) {
      const key = `${line.pts[i]!.toFixed(1)},${line.pts[i + 1]!.toFixed(1)}`;
      const at = seen.get(key) ?? { x: line.pts[i]!, z: line.pts[i + 1]!, n: 0, width: 0 };
      at.n += i === 0 || i === last ? 1 : 2;
      at.width = Math.max(at.width, line.width);
      seen.set(key, at);
    }
  }
  return [...seen.values()].filter((at) => at.n >= 3);
}

/** The road nearest to a mapped crossing, with its direction there. */
function roadAt(lines: LineFeature[], x: number, z: number) {
  let best: { d: number; ux: number; uz: number; px: number; pz: number; width: number } | null = null;
  for (const line of lines) {
    if (!CARRIAGE.has(line.tags.highway ?? "") || line.tags.highway === "service") continue;
    for (let i = 0; i + 3 < line.pts.length; i += 2) {
      const [ax, az, bx, bz] = [line.pts[i]!, line.pts[i + 1]!, line.pts[i + 2]!, line.pts[i + 3]!];
      const len2 = (bx - ax) ** 2 + (bz - az) ** 2;
      if (len2 < 0.01) continue;
      const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / len2));
      const px = ax + (bx - ax) * t;
      const pz = az + (bz - az) * t;
      const d = Math.hypot(x - px, z - pz);
      const len = Math.sqrt(len2);
      if (d < 3 && (!best || d < best.d)) best = { d, ux: (bx - ax) / len, uz: (bz - az) / len, px, pz, width: line.width };
    }
  }
  return best;
}

const SIZE = 2048;
/** Side of the square drawn, metres: 11 cm to a pixel. */
export const SPAN = 224;
/** Under the mask, at half its scale, two more squares: which layer lies where, and which way its courses run. */
const LOW = SIZE / 2;

/** Four bits number the layer, one to a colour channel, so that a smoothed edge still reads as one layer or the other. */
export const layerCode = (kind: Paving) => GROUND_LAYERS.findIndex((layer) => layer.id === kind) + 1;
const bits = (code: number) => `rgb(${code & 1 ? 255 : 0},${code & 2 ? 255 : 0},${code & 4 ? 255 : 0})`;
/** What is laid in courses has a direction; the rest keeps to one, or every bend would show a seam. */
const COURSED: ReadonlySet<Paving> = new Set<Paving>(["lastre", "selciato", "cemento", "masselli", "legno"]);
/** Twice the angle, since a course has a direction and no sense. */
const course = (kind: Paving, angle: number) => {
  const a = COURSED.has(kind) ? 2 * angle : 0;
  return `rgb(${Math.round(127.5 + 127.5 * Math.cos(a))},${Math.round(127.5 + 127.5 * Math.sin(a))},0)`;
};

type Box = { x0: number; z0: number; x1: number; z1: number };
const boxOf = (pts: number[], pad: number): Box => {
  const box = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };
  for (let i = 0; i < pts.length; i += 2) {
    box.x0 = Math.min(box.x0, pts[i]! - pad);
    box.x1 = Math.max(box.x1, pts[i]! + pad);
    box.z0 = Math.min(box.z0, pts[i + 1]! - pad);
    box.z1 = Math.max(box.z1, pts[i + 1]! + pad);
  }
  return box;
};

/**
 * The mask the ground reads: red the carriageway, green the paint, blue what is paved for walking, half blue what may be.
 * Below it, the material of each surface and the direction of its courses, for loose ground and squares too, whose colour
 * stays the plate's.
 */
export class Streets {
  private canvas = document.createElement("canvas");
  private g: CanvasRenderingContext2D;
  readonly texture: THREE.CanvasTexture;
  private streets: (Street & { box: Box })[] = [];
  private zebras: { x: number; z: number; ux: number; uz: number; width: number }[] = [];
  private knots: { x: number; z: number; width: number }[] = [];
  private grain: { pts: number[]; width: number; kind: Paving; box: Box }[] = [];
  private squares: { rings: number[][]; kind: Paving; angle: number; box: Box }[] = [];
  private at = { x: Infinity, z: Infinity };

  constructor(lines: LineFeature[], areas: AreaFeature[], props: PointFeature[], urban: boolean) {
    this.canvas.width = SIZE;
    this.canvas.height = SIZE + LOW;
    this.g = this.canvas.getContext("2d", { alpha: false })!;
    const read = readPavings(lines);
    for (const line of lines) {
      const laid = read.get(line);
      const street = streetOf(line, urban, laid);
      if (street) this.streets.push({ ...street, box: boxOf(line.pts, street.width / 2 + street.pavement + street.verge) });
      else if (laid && LOOSE.has(laid.kind) && !offGround(line.tags)) this.grain.push({ pts: line.pts, width: line.width, kind: laid.kind, box: boxOf(line.pts, line.width) });
    }
    this.squares = areas
      .map(pavedArea)
      .filter((area) => area !== null)
      .sort((a, b) => b.size - a.size)
      .map((area) => ({ ...area, box: boxOf(area.rings[0]!, 0) }));
    this.knots = junctions(lines);
    const drawn = this.streets.filter((s) => s.zebra);
    for (const prop of props) {
      if (prop.tags.highway !== "crossing" || prop.tags["crossing:markings"] === "no" || prop.tags.crossing === "unmarked") continue;
      // A crossing mapped as a way too is drawn once, from the way.
      if (drawn.some((s) => prop.x > s.box.x0 && prop.x < s.box.x1 && prop.z > s.box.z0 && prop.z < s.box.z1)) continue;
      const road = roadAt(lines, prop.x, prop.z);
      if (road) this.zebras.push({ x: road.px, z: road.pz, ux: road.ux, uz: road.uz, width: road.width });
    }
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.flipY = false;
    this.texture.generateMipmaps = true;
    this.texture.minFilter = THREE.LinearMipmapLinearFilter;
    this.texture.anisotropy = 16;
    U.uStreet.value = this.texture;
  }

  /** Redrawn when the eye has moved a sixth of the way to the edge; the shader fades it out before the border. */
  update(x: number, z: number) {
    if (!(this.streets.length || this.grain.length || this.squares.length) || Math.hypot(x - this.at.x, z - this.at.z) < SPAN / 7) return;
    this.at = { x: Math.round(x), z: Math.round(z) };
    this.draw();
    U.uStreetBox.value.set(this.at.x, this.at.z, SPAN);
    this.texture.needsUpdate = true;
  }

  private draw() {
    const { g } = this;
    const k = SIZE / SPAN;
    const half = SPAN / 2;
    const { x: cx, z: cz } = this.at;
    const near = ({ box }: { box: Box }) => box.x1 > cx - half && box.x0 < cx + half && box.z1 > cz - half && box.z0 < cz + half;
    const here = this.streets.filter(near);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = "source-over";
    g.fillStyle = "#000";
    g.fillRect(0, 0, SIZE, SIZE + LOW);
    this.lay(here, this.grain.filter(near), this.squares.filter(near));
    // World metres, x east and z south, straight onto the canvas.
    g.save();
    g.beginPath();
    g.rect(0, 0, SIZE, SIZE);
    g.clip();
    g.setTransform(k, 0, 0, k, (half - cx) * k, (half - cz) * k);
    g.globalCompositeOperation = "lighten";
    g.lineJoin = "round";
    const path = (pts: number[], off = 0) => {
      g.beginPath();
      const n = pts.length / 2;
      for (let i = 0; i < n; i++) {
        let ox = 0;
        let oz = 0;
        if (off) {
          const a = Math.max(0, i - 1);
          const b = Math.min(n - 1, i + 1);
          const dx = pts[b * 2]! - pts[a * 2]!;
          const dz = pts[b * 2 + 1]! - pts[a * 2 + 1]!;
          const len = Math.hypot(dx, dz) || 1;
          ox = (-dz / len) * off;
          oz = (dx / len) * off;
        }
        if (i === 0) g.moveTo(pts[0]! + ox, pts[1]! + oz);
        else g.lineTo(pts[i * 2]! + ox, pts[i * 2 + 1]! + oz);
      }
    };
    const stroke = (pts: number[], width: number, color: string, cap: CanvasLineCap = "round", dash: number[] = [], off = 0) => {
      g.strokeStyle = color;
      g.lineWidth = width;
      g.lineCap = cap;
      g.setLineDash(dash);
      path(pts, off);
      g.stroke();
    };
    // Fainter, the strip up to the house fronts: paved too, unless the plate shows it planted.
    for (const s of here) if (s.verge) stroke(s.pts, s.width + (s.pavement + s.verge) * 2, "#00006e");
    for (const s of here) if (s.pavement) stroke(s.pts, s.width + s.pavement * 2, "#00f");
    for (const s of here) if (!s.zebra && !s.road) stroke(s.pts, s.width, "#00f");
    for (const s of here) if (s.road) stroke(s.pts, s.width, "#f00");
    for (const s of here) {
      if (s.centre === "dashed") stroke(s.pts, 0.13, "#0f0", "butt", [3, 4.5]);
      if (s.centre === "lanes") for (let i = 1; i < s.lanes; i++) stroke(s.pts, 0.13, "#0f0", "butt", [3, 4.5], -s.width / 2 + (s.width / s.lanes) * i);
      if (s.edges) for (const side of [-1, 1]) stroke(s.pts, 0.15, "#0f0", "butt", [], side * (s.width / 2 - 0.35));
    }
    g.globalCompositeOperation = "multiply";
    g.fillStyle = "#f0f";
    for (const j of this.knots) {
      if (Math.abs(j.x - cx) > half + 20 || Math.abs(j.z - cz) > half + 20) continue;
      g.beginPath();
      g.arc(j.x, j.z, j.width * 0.75 + 3.5, 0, Math.PI * 2);
      g.fill();
    }
    g.globalCompositeOperation = "lighten";
    // Bars half a metre wide and half a metre apart, each as long as the crossing is deep.
    for (const s of here) if (s.zebra) stroke(s.pts, s.width, "#0f0", "butt", [0.5, 0.5]);
    for (const q of this.zebras) {
      if (Math.abs(q.x - cx) > half + 10 || Math.abs(q.z - cz) > half + 10) continue;
      const h = q.width / 2;
      stroke([q.x - q.uz * -h, q.z - q.ux * h, q.x - q.uz * h, q.z + q.ux * h], 3.2, "#0f0", "butt", [0.5, 0.5]);
    }
    g.setLineDash([]);
    g.restore();
  }

  /**
   * The two lower squares, drawn in the order the mask resolves: strips to the fronts, squares, pavements, ways, roads.
   * Three passes: three bits of the material; its direction, spread a little past its edge so that the blurred rim of a
   * stroke falls outside it; the fourth bit, in the direction's spare channel.
   */
  private lay(here: Street[], grain: { pts: number[]; width: number; kind: Paving }[], squares: { rings: number[][]; kind: Paving; angle: number }[]) {
    const { g } = this;
    const k = LOW / SPAN;
    const half = SPAN / 2;
    g.lineCap = g.lineJoin = "round";
    for (const pass of ["layer", "course", "high"] as const) {
      const left = pass === "layer" ? 0 : LOW;
      g.save();
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.beginPath();
      g.rect(left, SIZE, LOW, LOW);
      g.clip();
      g.setTransform(k, 0, 0, k, left + (half - this.at.x) * k, SIZE + (half - this.at.z) * k);
      const ink = (kind: Paving, angle: number) => {
        const code = layerCode(kind);
        if (pass === "high") g.globalCompositeOperation = code & 8 ? "lighten" : "multiply";
        return pass === "layer" ? bits(code) : pass === "course" ? course(kind, angle) : code & 8 ? "#00f" : "#ff0";
      };
      const strip = (pts: number[], width: number, kind: Paving) => {
        g.lineWidth = width + (pass === "course" ? 0.6 : 0);
        const turns = pass === "course" && COURSED.has(kind);
        g.beginPath();
        for (let i = 0; i + 3 < pts.length; i += 2) {
          if (turns) g.beginPath();
          if (turns || i === 0) g.moveTo(pts[i]!, pts[i + 1]!);
          g.lineTo(pts[i + 2]!, pts[i + 3]!);
          if (!turns) continue;
          g.strokeStyle = ink(kind, Math.atan2(pts[i + 3]! - pts[i + 1]!, pts[i + 2]! - pts[i]!));
          g.stroke();
        }
        if (turns) return;
        g.strokeStyle = ink(kind, 0);
        g.stroke();
      };
      for (const s of here) if (s.verge) strip(s.pts, s.width + (s.pavement + s.verge) * 2, s.side.kind);
      for (const a of squares) {
        g.fillStyle = ink(a.kind, a.angle);
        g.beginPath();
        for (const ring of a.rings) {
          for (let i = 0; i < ring.length; i += 2) if (i === 0) g.moveTo(ring[0]!, ring[1]!); else g.lineTo(ring[i]!, ring[i + 1]!);
          g.closePath();
        }
        g.fill("evenodd");
      }
      for (const s of grain) strip(s.pts, s.width, s.kind);
      for (const s of here) if (s.pavement) strip(s.pts, s.width + s.pavement * 2, s.side.kind);
      for (const s of here) if (!s.zebra && !s.road) strip(s.pts, s.width, s.laid.kind);
      for (const s of here) if (s.road) strip(s.pts, s.width, s.laid.kind);
      g.restore();
    }
  }

  dispose() {
    this.texture.dispose();
    U.uStreet.value = null;
    U.uStreetBox.value.set(0, 0, 0);
  }
}

/** The same reading for the instruments and for the sound of a step, whichever engine draws. */
export function pavingMap(lines: LineFeature[], areas: AreaFeature[], urban: boolean) {
  const map = new PavingMap();
  const read = readPavings(lines);
  for (const line of lines) {
    if (offGround(line.tags) || line.tags.area === "yes") continue;
    const laid = read.get(line);
    const street = streetOf(line, urban, laid);
    if (street?.pavement) map.add(line, street.side, street.width + street.pavement * 2, "marciapiede");
    if (street && !street.zebra) map.add(line, street.laid, street.width, street.road ? "carreggiata" : "percorso");
    else if (!street && laid && laid.from !== "zona") map.add(line, laid, line.width, CARRIAGE.has(line.tags.highway ?? "") ? "carreggiata" : "percorso");
  }
  for (const area of areas) {
    const paved = pavedArea(area);
    if (paved) map.addArea(area, paved.kind, paved.size);
  }
  return map;
}
