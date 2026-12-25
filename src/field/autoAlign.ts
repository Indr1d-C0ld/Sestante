import { poseFor, shotOf, type Expedition, type PlatePose, type PlateVersion } from "../core/types.ts";

/** Below this the ground already lies on the map, as far as the comparison can tell. */
export const WORTH_ALIGNING = 0.8;

/**
 * Whether an expedition should compare its plates by itself. Once per expedition: whoever measured, aligned or took the
 * alignment off has already decided.
 */
export const shouldMeasure = (e: Pick<Expedition, "spec" | "stereo" | "alignment">, wanted: boolean) =>
  wanted && !e.alignment && !e.stereo && !Object.keys(e.spec.poses ?? {}).length;

/**
 * Whether the plate the expedition opens on is one of those compared, under its own release or another. An aerial mosaic
 * or an uploaded picture never is, and the world in use would not move.
 */
export function comesIn(e: Pick<Expedition, "spec">, rows: PlateVersion[]) {
  const { plate } = e.spec;
  if (plate.kind !== "wayback") return false;
  const shot = shotOf(plate.capture);
  return rows.some((row) => row.release === plate.release || (!!shot && shotOf(row.capture) === shot));
}

/**
 * Metres the ground of the plate the expedition opens on would move with these poses, or null where aligning is not worth
 * a proposal. With any pose the map leaves the roofs of the plate: one that has no ground of its own would only get worse.
 */
export function gainOf(e: Pick<Expedition, "spec">, poses: Record<string, PlatePose>, frame: { x: number; z: number }) {
  if (Object.keys(e.spec.poses ?? {}).length) return null;
  const pose = poseFor({ poses }, e.spec.plate);
  if (pose?.source !== "parallasse") return null;
  const gap = Math.hypot(pose.x - frame.x, pose.z - frame.z);
  return gap > WORTH_ALIGNING ? gap : null;
}
