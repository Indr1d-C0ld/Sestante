import { pointInRing } from "./geo.ts";

/**
 * The height of a building nobody measured, from those around it and from its own plan. The buildings next door say how
 * tall the block is; how much of that a building reaches depends on its plan and on how much of its outline leans on other
 * buildings: a small body alone in a courtyard stands at about a third, a narrow house wedged in a terrace at the full
 * height. Values fitted on eleven city centres against airborne laser and judged on others (README, "Edifici non misurati").
 */
const HALF_PLAN = 70;
const FADE = 60;
const FULL = 0.9;
export const NEIGHBOUR_REACH = 180;
export const NEIGHBOURS_LEAST = 3;
/** From a ridge, which is what the map's and the presumed heights reach, to the middle of the roof. */
export const TO_MID_ROOF = 1.2;
const LOWEST = 2.5;

export type Plan = { x: number; z: number; area: number; contact: number };
export type Known = Plan & { h: number };

/** Share of the block's height a building of this plan usually reaches. */
export const shareOf = ({ area, contact }: Pick<Plan, "area" | "contact">) => {
  const held = Math.min(1, contact);
  return held + (1 - held) * (area / (area + HALF_PLAN));
};

/** Height at the middle of the roof told by the neighbours alone, or null with too few of them. */
export function fromNeighbours(plan: Plan, known: Known[]) {
  const near: { level: number; weight: number }[] = [];
  let total = 0;
  for (const row of known) {
    const d = Math.hypot(row.x - plan.x, row.z - plan.z);
    if (d >= NEIGHBOUR_REACH || d <= 0.01) continue;
    const weight = Math.exp(-d / FADE);
    near.push({ level: row.h / shareOf(row), weight });
    total += weight;
  }
  if (near.length < NEIGHBOURS_LEAST) return null;
  near.sort((a, b) => a.level - b.level);
  let sum = 0;
  const middle = near.find((row) => (sum += row.weight) >= total / 2) ?? near[near.length - 1]!;
  return Math.max(LOWEST, middle.level * shareOf(plan) * FULL);
}

/** Half way, by ratio, between the usual guess and the neighbours' word: either alone goes further wrong in some cities. */
export const settle = (guess: number, near: number | null) => (near == null ? guess : Math.sqrt(guess * near));

/** A body in the courtyard, by ratio to what its neighbours, plan and contact would give it. */
const INNER = 0.6;

/** What a guessed height becomes when the building stands in a courtyard. A shed already lower than the floor stays as it is. */
export const behind = (h: number, yard: boolean | undefined) => (yard ? Math.max(Math.min(h, LOWEST), h * INNER) : h);

const STEP = 0.5;
const BESIDE = 1.2;
const BIN = 24;

type Box = [number, number, number, number];

const boxOf = (points: number[], margin = 0): Box => {
  const box: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < points.length; i += 2) {
    box[0] = Math.min(box[0], points[i]! - margin);
    box[1] = Math.min(box[1], points[i + 1]! - margin);
    box[2] = Math.max(box[2], points[i]! + margin);
    box[3] = Math.max(box[3], points[i + 1]! + margin);
  }
  return box;
};

/** Things by the squares their boxes touch, so that a point asks only what is near it. */
function binned(boxes: Box[]) {
  const bins = new Map<string, number[]>();
  for (const [k, box] of boxes.entries()) {
    if (!Number.isFinite(box[0])) continue;
    for (let i = Math.floor(box[0] / BIN); i <= Math.floor(box[2] / BIN); i++)
      for (let j = Math.floor(box[1] / BIN); j <= Math.floor(box[3] / BIN); j++) {
        const key = `${i},${j}`;
        const list = bins.get(key);
        if (list) list.push(k);
        else bins.set(key, [k]);
      }
  }
  return (x: number, z: number) => bins.get(`${Math.floor(x / BIN)},${Math.floor(z / BIN)}`) ?? [];
}

function coveredBy(plans: number[][][]) {
  const boxes = plans.map(([outer = []]) => boxOf(outer));
  const near = binned(boxes);
  return (x: number, z: number, own: number) =>
    near(x, z).some((k) => {
      if (k === own) return false;
      const box = boxes[k]!;
      if (x < box[0] || z < box[1] || x > box[2] || z > box[3]) return false;
      const [outer, ...holes] = plans[k]!;
      return pointInRing(x, z, outer!) && !holes.some((hole) => pointInRing(x, z, hole));
    });
}

/** Points along an outline, with the direction that leads away from the building. */
function* along(outer: number[], step: number) {
  const n = outer.length / 2;
  let twice = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    twice += outer[i * 2]! * outer[j * 2 + 1]! - outer[j * 2]! * outer[i * 2 + 1]!;
  }
  const out = twice > 0 ? 1 : -1;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = outer[i * 2]!;
    const az = outer[i * 2 + 1]!;
    const ux = outer[j * 2]! - ax;
    const uz = outer[j * 2 + 1]! - az;
    const length = Math.hypot(ux, uz);
    if (length < 1e-6) continue;
    const count = Math.max(1, Math.floor(length / step));
    for (let s = 0; s < count; s++) {
      const t = (s + 0.5) / count;
      yield { x: ax + ux * t, z: az + uz * t, dx: (uz / length) * out, dz: (-ux / length) * out };
    }
  }
}

/** Share of each outline with another building right beside it. Rings in metres, the outer one first. */
export function contacts(plans: number[][][]) {
  const covered = coveredBy(plans);
  return plans.map(([outer = []], own) => {
    let steps = 0;
    let touching = 0;
    for (const p of along(outer, STEP)) {
      steps++;
      if (covered(p.x + p.dx * BESIDE, p.z + p.dz * BESIDE, own)) touching++;
    }
    return steps ? touching / steps : 0;
  });
}

const CARRIAGE = new Set(["motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "living_street", "pedestrian", "road", "trunk_link", "primary_link", "secondary_link", "tertiary_link"]);
const NAMED_ONLY = new Set(["footway", "path", "steps", "service", "cycleway"]);

/** Streets a house may front. Paths and service ways run through courtyards too: only those with a name count. */
export const isPublicWay = (tags: Record<string, string>) =>
  !["yes", "building_passage"].includes(tags.tunnel ?? "") && (CARRIAGE.has(tags.highway ?? "") || (NAMED_ONLY.has(tags.highway ?? "") && !!tags.name));

export type Way = { pts: number[]; width: number };
const SIGHT = 15;
const NARROWEST = 3;
/** A house set back in open ground sees no street either, but nothing shuts it in. */
const SHUT_IN = 0.4;

/**
 * Whether each building stands in a courtyard: no point of its outline, looking straight out, meets a street before
 * another building, and buildings shut in a good part of it.
 */
export function inCourtyard(plans: number[][][], ways: Way[]) {
  const covered = coveredBy(plans);
  const pieces = ways.flatMap(({ pts, width }) => {
    const half = Math.max(width, NARROWEST) / 2;
    const out: { ax: number; az: number; ux: number; uz: number; half: number }[] = [];
    for (let i = 0; i + 3 < pts.length; i += 2) out.push({ ax: pts[i]!, az: pts[i + 1]!, ux: pts[i + 2]! - pts[i]!, uz: pts[i + 3]! - pts[i + 1]!, half });
    return out;
  });
  const near = binned(pieces.map((p) => boxOf([p.ax, p.az, p.ax + p.ux, p.az + p.uz], p.half)));
  const onStreet = (x: number, z: number) =>
    near(x, z).some((k) => {
      const p = pieces[k]!;
      const long = p.ux * p.ux + p.uz * p.uz;
      const t = long ? Math.max(0, Math.min(1, ((x - p.ax) * p.ux + (z - p.az) * p.uz) / long)) : 0;
      return Math.hypot(x - p.ax - p.ux * t, z - p.az - p.uz * t) <= p.half;
    });
  return plans.map(([outer = []], own) => {
    let steps = 0;
    let shut = 0;
    for (const p of along(outer, 1)) {
      steps++;
      for (let d = BESIDE; d <= SIGHT; d += STEP) {
        const x = p.x + p.dx * d;
        const z = p.z + p.dz * d;
        if (covered(x, z, own)) {
          shut++;
          break;
        }
        if (onStreet(x, z)) return false;
      }
    }
    return steps > 0 && shut / steps >= SHUT_IN;
  });
}
