import { bodyOf, type BodyPart, type Marks } from "./bodyModel.ts";
import { carveHand, edgeGrip, fistGrip, flatGrip, overGrip, pointGrip, restingHand, watchArm, type HandLook, type HandParts, type HandShape } from "./handModel.ts";
import type { Solid, V } from "./sculpt.ts";

/** How a hand is closed, in numbers: enough to carve it, short enough to be its own name in the cache. */
export type Grip =
  | { kind: "flat"; w: number; d: number; y: number; over?: number; round?: number }
  | { kind: "edge"; w: number; d: number; y: number; reach?: number }
  | { kind: "fist"; r: number; roll: number; elbow: V; z?: number; post?: V }
  | { kind: "over"; r: number; x: number; z: number; elbow: V }
  | { kind: "point" }
  | { kind: "watch" }
  | { kind: "rest" };

export type Job = { what: "hand"; grip: Grip } | { what: "body"; half: number; build: number; part: BodyPart } | { what: "marks"; half: number; build: number };
export type JobResult<J extends Job> = J extends { what: "hand" } ? HandParts : J extends { what: "body" } ? Solid : Marks;

export function shapeOf(grip: Grip): [HandShape, HandLook] {
  switch (grip.kind) {
    case "flat":
      return [flatGrip(grip.w, grip.d, grip.y, grip.over, grip.round), { press: [0.001, 0.0015, 0.0062] }];
    case "edge":
      return [edgeGrip(grip.w, grip.d, grip.y, grip.reach), { press: [0.001, 0.001, 0.0062] }];
    case "fist":
      return [fistGrip(grip.r, grip.roll, grip.elbow, grip.z, grip.post), { press: [0.0045 * Math.cos(grip.roll + 1.9), 0.0045 * Math.sin(grip.roll + 1.9), 0] }];
    case "over":
      return [overGrip(grip.r, grip.x, grip.z, grip.elbow), { press: [0, -0.004, 0] }];
    case "point":
      return [pointGrip(), {}];
    case "watch":
      return [watchArm(), { gloved: false, sleeve: 0.085 }];
    case "rest":
      return [restingHand(), { sleeve: null, steps: [0.003, 0.0032, 0.004] }];
  }
}

let last: { key: string; body: ReturnType<typeof bodyOf> } | null = null;

export function runJob<J extends Job>(job: J): JobResult<J> {
  if (job.what === "hand") return carveHand(...shapeOf(job.grip)) as JobResult<J>;
  const key = `${job.half}|${job.build}`;
  if (last?.key !== key) last = { key, body: bodyOf(job.half, job.build) };
  return (job.what === "marks" ? last.body.marks() : last.body.parts[job.part]()) as JobResult<J>;
}

/** The arrays of a result, handed over to the page rather than copied. */
export function buffersOf(result: unknown): ArrayBuffer[] {
  const out: ArrayBuffer[] = [];
  const walk = (v: unknown) => {
    if (ArrayBuffer.isView(v)) out.push(v.buffer as ArrayBuffer);
    else if (v && typeof v === "object" && !Array.isArray(v)) Object.values(v).forEach(walk);
  };
  walk(result);
  return out;
}
