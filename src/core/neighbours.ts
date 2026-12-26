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

const STEP = 0.5;
const BESIDE = 1.2;
const BIN = 24;

/** Share of each outline with another building right beside it. Rings in metres, the outer one first. */
export function contacts(plans: number[][][]) {
  const boxes = plans.map(([outer = []]) => {
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < outer.length; i += 2) {
      box[0] = Math.min(box[0]!, outer[i]!);
      box[1] = Math.min(box[1]!, outer[i + 1]!);
      box[2] = Math.max(box[2]!, outer[i]!);
      box[3] = Math.max(box[3]!, outer[i + 1]!);
    }
    return box as [number, number, number, number];
  });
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
  const covered = (x: number, z: number, own: number) =>
    (bins.get(`${Math.floor(x / BIN)},${Math.floor(z / BIN)}`) ?? []).some((k) => {
      if (k === own) return false;
      const box = boxes[k]!;
      if (x < box[0] || z < box[1] || x > box[2] || z > box[3]) return false;
      const [outer, ...holes] = plans[k]!;
      return pointInRing(x, z, outer!) && !holes.some((hole) => pointInRing(x, z, hole));
    });
  return plans.map(([outer = []], own) => {
    const n = outer.length / 2;
    let twice = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      twice += outer[i * 2]! * outer[j * 2 + 1]! - outer[j * 2]! * outer[i * 2 + 1]!;
    }
    const side = twice > 0 ? BESIDE : -BESIDE;
    let steps = 0;
    let touching = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ax = outer[i * 2]!;
      const az = outer[i * 2 + 1]!;
      const ux = outer[j * 2]! - ax;
      const uz = outer[j * 2 + 1]! - az;
      const length = Math.hypot(ux, uz);
      if (length < 1e-6) continue;
      const count = Math.max(1, Math.floor(length / STEP));
      for (let s = 0; s < count; s++) {
        const t = (s + 0.5) / count;
        if (covered(ax + ux * t + (uz / length) * side, az + uz * t - (ux / length) * side, own)) touching++;
      }
      steps += count;
    }
    return steps ? touching / steps : 0;
  });
}
