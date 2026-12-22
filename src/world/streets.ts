import * as THREE from "three";
import type { LineFeature, PointFeature } from "../field/load.ts";
import { U } from "./shading.ts";

/**
 * Streets as crisp surfaces around the observer. At 0.3 m per pixel a plate cannot show a kerb or a painted line from
 * eye height: here the map's own lines, with their widths, become asphalt, pavements, kerbs and markings. Where a road
 * runs and how it is classed is mapped; what is painted on it and whether it has a pavement is presumed, unless tagged.
 */

const CARRIAGE = new Set(["motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "living_street", "service", "motorway_link", "trunk_link", "primary_link", "secondary_link", "tertiary_link", "busway", "road"]);
const WALK = new Set(["footway", "pedestrian", "steps", "path", "cycleway"]);
const LOOSE = /unpaved|gravel|ground|dirt|earth|grass|sand|mud|compacted|fine_gravel|pebblestone|woodchips/;
const KERBED = new Set(["primary", "secondary", "tertiary", "unclassified", "residential", "primary_link", "secondary_link", "tertiary_link"]);

export type Street = { pts: number[]; width: number; surface: "asphalt" | "paving"; pavement: number; verge: number; centre: "none" | "dashed" | "lanes"; lanes: number; edges: boolean; zebra: boolean };

/** What to draw for a mapped way; null for what the plate should keep showing: tracks, tunnels, bridges, unpaved paths. */
export function streetOf(line: LineFeature, urban: boolean): Street | null {
  const { tags } = line;
  const kind = tags.highway ?? "";
  // A bridge has a deck of its own, and a tunnel is not on the ground.
  if ((tags.tunnel && tags.tunnel !== "no") || (tags.bridge && tags.bridge !== "no") || tags.area === "yes" || line.pts.length < 4) return null;
  if (LOOSE.test(tags.surface ?? "")) return null;
  const base = { pts: line.pts, width: line.width, pavement: 0, verge: 0, centre: "none" as const, lanes: 1, edges: false, zebra: false };
  if (WALK.has(kind)) {
    if (kind === "path" && !tags.surface) return null;
    if (tags.footway === "crossing" || tags.cycleway === "crossing" || tags.path === "crossing") return { ...base, width: Math.max(3, line.width), surface: "paving", zebra: true };
    if (kind === "footway" && !tags.surface && !urban) return null;
    return { ...base, surface: kind === "cycleway" || tags.surface === "asphalt" ? "asphalt" : "paving" };
  }
  if (!CARRIAGE.has(kind)) return null;
  const oneway = tags.oneway === "yes" || tags.oneway === "1" || tags.oneway === "-1" || kind === "motorway";
  const lanes = Number.parseInt(tags.lanes ?? "", 10) || (oneway ? (line.width >= 6.4 ? 2 : 1) : 2);
  const tagged = tags.sidewalk ?? tags["sidewalk:both"] ?? "";
  const side = /both|left|right|yes/.test(tagged) ? 1.8 : /no|none|separate/.test(tagged) ? 0 : urban && KERBED.has(kind) ? 2.4 : 0;
  const major = /^(motorway|trunk|primary|secondary|tertiary)$/.test(kind);
  const painted = tags.lane_markings !== "no" && line.width >= 5.4 && (major || (kind === "unclassified" && line.width >= 6));
  return {
    ...base,
    surface: /paving|sett|cobble/.test(tags.surface ?? "") ? "paving" : "asphalt",
    pavement: side,
    verge: side && urban ? 4.5 : 0,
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

/** The mask the ground reads: red the carriageway, green the paint, blue what is paved for walking, half blue what may be. */
export class Streets {
  private canvas = document.createElement("canvas");
  private g: CanvasRenderingContext2D;
  readonly texture: THREE.CanvasTexture;
  private streets: (Street & { box: Box })[] = [];
  private zebras: { x: number; z: number; ux: number; uz: number; width: number }[] = [];
  private knots: { x: number; z: number; width: number }[] = [];
  private at = { x: Infinity, z: Infinity };

  constructor(lines: LineFeature[], props: PointFeature[], urban: boolean) {
    this.canvas.width = this.canvas.height = SIZE;
    this.g = this.canvas.getContext("2d", { alpha: false })!;
    for (const line of lines) {
      const street = streetOf(line, urban);
      if (street) this.streets.push({ ...street, box: boxOf(line.pts, street.width) });
    }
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
    if (!this.streets.length || Math.hypot(x - this.at.x, z - this.at.z) < SPAN / 7) return;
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
    const here = this.streets.filter((s) => s.box.x1 > cx - half && s.box.x0 < cx + half && s.box.z1 > cz - half && s.box.z0 < cz + half);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = "source-over";
    g.fillStyle = "#000";
    g.fillRect(0, 0, SIZE, SIZE);
    // World metres, x east and z south, straight onto the canvas.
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
    for (const s of here) if (!s.zebra && s.surface === "paving") stroke(s.pts, s.width, "#00f");
    for (const s of here) if (s.surface === "asphalt") stroke(s.pts, s.width, "#f00");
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
  }

  dispose() {
    this.texture.dispose();
    U.uStreet.value = null;
    U.uStreetBox.value.set(0, 0, 0);
  }
}
