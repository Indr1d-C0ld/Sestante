import assert from "node:assert/strict";
import { test } from "node:test";
import { BONE, REF, rigOf, type BodyPart } from "../src/world/bodyModel.ts";
import { CROWN, EYES, touch } from "../src/world/headModel.ts";
import { buffersOf, runJob, shapeOf, type Grip } from "../src/world/carveJobs.ts";
import { ball, brick, egg, sculpt, turned, type Solid, type V } from "../src/world/sculpt.ts";

const bounds = (s: Solid) => {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  s.position.forEach((v, i) => {
    lo[i % 3] = Math.min(lo[i % 3]!, v);
    hi[i % 3] = Math.max(hi[i % 3]!, v);
  });
  return { lo, hi };
};
/** Volume by the divergence theorem: positive only if the faces look outwards; right only if nothing is missing. */
const volume = (s: Solid) => {
  const p = s.position;
  let sum = 0;
  for (let t = 0; t < s.index.length; t += 3) {
    const [a, b, c] = [s.index[t]! * 3, s.index[t + 1]! * 3, s.index[t + 2]! * 3];
    sum += p[a]! * (p[b + 1]! * p[c + 2]! - p[b + 2]! * p[c + 1]!) - p[a + 1]! * (p[b]! * p[c + 2]! - p[b + 2]! * p[c]!) + p[a + 2]! * (p[b]! * p[c + 1]! - p[b + 1]! * p[c]!);
  }
  return sum / 6;
};
/** Edges met by one face only, on places rather than on numbers: seams of the texture split a point in two. */
const open = (s: Solid) => {
  const name = (i: number) => `${s.position[i * 3]!.toFixed(7)},${s.position[i * 3 + 1]!.toFixed(7)},${s.position[i * 3 + 2]!.toFixed(7)}`;
  const edges = new Map<string, number>();
  for (let t = 0; t < s.index.length; t += 3)
    for (let k = 0; k < 3; k++) {
      const [a, b] = [name(s.index[t + k]!), name(s.index[t + ((k + 1) % 3)]!)];
      if (a === b) continue;
      const [key, way] = a < b ? [`${a}|${b}`, 1] : [`${b}|${a}`, -1];
      edges.set(key, (edges.get(key) ?? 0) + way);
    }
  return [...edges.values()].filter((n) => n !== 0).length;
};

test("a carved ball is closed, faces outwards and has its volume", () => {
  const r = 0.05;
  const s = sculpt(ball([0.01, 0.02, -0.01], r), { min: [-0.06, -0.05, -0.08], max: [0.08, 0.09, 0.06], step: 0.003, tile: 0.02 });
  assert.equal(open(s), 0);
  assert.ok(Math.abs(volume(s) / ((4 / 3) * Math.PI * r ** 3) - 1) < 0.01, `volume ${volume(s)}`);
  for (let i = 0; i < s.normal.length; i += 3) {
    const out = [0.01, 0.02, -0.01].reduce((sum, c, a) => sum + (s.position[i + a]! - c) * s.normal[i + a]!, 0);
    assert.ok(out > r * 0.98, "a normal looks the wrong way");
  }
});

test("rotations agree with the renderer's Euler angles", async () => {
  const { Euler, Matrix4 } = await import("three");
  const angles: V = [0.4, -0.7, 1.1];
  const m = new Matrix4().makeRotationFromEuler(new Euler(...angles)).elements;
  [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]].forEach((v, i) => assert.ok(Math.abs(v! - turned(angles)[i]!) < 1e-12, `element ${i}`));
  const s = sculpt(brick([0, 0, 0], [0.04, 0.02, 0.01], 0.002, [0, 0, Math.PI / 2]), { min: [-0.06, -0.06, -0.06], max: [0.06, 0.06, 0.06], step: 0.002, tile: 0.02 });
  assert.ok(Math.abs(bounds(s).hi[1]! - 0.04) < 0.001 && Math.abs(bounds(s).hi[0]! - 0.02) < 0.001);
});

test("two pieces cut from one surface share slope and shade along the cut", () => {
  const whole = egg([0, 0, 0], [0.05, 0.04, 0.03]);
  const o = { min: [-0.06, -0.05, -0.04] as V, max: [0.06, 0.05, 0.04] as V, step: 0.003, tile: 0.02, whole };
  const left = sculpt((x, y, z) => Math.max(whole(x, y, z), x), o);
  for (let i = 0; i < left.position.length; i += 3) {
    const [x, y, z] = [left.position[i]!, left.position[i + 1]!, left.position[i + 2]!];
    if (Math.abs(whole(x, y, z)) > 0.0002) continue;
    const g = [x / 0.05 ** 2, y / 0.04 ** 2, z / 0.03 ** 2];
    const l = Math.hypot(...g);
    assert.ok(g.reduce((sum, v, a) => sum + (v / l) * left.normal[i + a]!, 0) > 0.985, "the slope bends at the cut");
  }
});

const carved = (name: BodyPart, half = 0.225, build = 1) => runJob({ what: "body", half, build, part: name });
// Several tests look at the same piece: it is carved once.
const kept = new Map<string, ReturnType<typeof carved>>();
const part = (name: BodyPart, half = 0.225, build = 1) => {
  const key = `${name} ${half} ${build}`;
  const known = kept.get(key) ?? carved(name, half, build);
  kept.set(key, known);
  return known;
};

test("the skull's crown is at the declared height, the soles on the ground", () => {
  const head = bounds(part("head"));
  const sole = bounds(part("sole"));
  assert.ok(Math.abs(head.hi[1]! - REF) < 0.004, `crown at ${head.hi[1]}`);
  assert.ok(Math.abs(sole.lo[1]!) < 0.004, `sole at ${sole.lo[1]}`);
});

test("the head has the measures of an adult head", () => {
  const wide = (y: number, z: number) => 2 * touch([0.2, y, z], [-1, 0, 0])[0];
  const front = (y: number, x = 0) => touch([x, y, -0.3], [0, 0, 1])[2];
  const near = (value: number, is: number, off: number, what: string) => assert.ok(Math.abs(value - is) < off, `${what}: ${(value * 1000).toFixed(1)} mm instead of ${is * 1000}`);
  near(CROWN - touch([0, 1.5, -0.07], [0, 1, 0])[1], 0.225, 0.006, "chin to crown");
  near(wide(1.685, 0.02), 0.152, 0.006, "breadth of the skull");
  near(touch([0, 1.665, 0.4], [0, 0, -1])[2] - front(1.657), 0.192, 0.006, "length of the skull");
  near(wide(1.619, -0.022), 0.135, 0.008, "cheekbones");
  near(EYES[1]![0] - EYES[0]![0], 0.063, 0.002, "between the pupils");
  // Narrower at the jaw than at the cheekbones, the nose ahead of the lips, the lips ahead of the groove above the chin.
  assert.ok(wide(1.566, -0.003) < wide(1.619, -0.022) - 0.01);
  assert.ok(front(1.6) < front(1.571) - 0.008 && front(1.561) < front(1.5525) - 0.004);
});

test("hair is made of closed locks, the same at every visit, and leaves the face free", () => {
  const [a, b] = [part("hair"), carved("hair")];
  assert.deepEqual(a.position, b.position);
  assert.ok(volume(a) > 0 && open(a) < a.index.length / 3 / 200, `${open(a)} open edges`);
  let over = 0;
  for (let i = 0; i < a.position.length; i += 3) {
    const [x, y, z] = [a.position[i]!, a.position[i + 1]!, a.position[i + 2]!];
    if (z < -0.06 && y < 1.625 && Math.abs(x) < 0.05) over++;
  }
  assert.equal(over, 0, "hair over nose or mouth");
});

test("clothes follow their bones: weights sum to one, a sleeve belongs to its arm", () => {
  const shirt = part("shirt");
  const w = shirt.skinWeight!;
  for (let i = 0; i < w.length; i += 4) assert.ok(Math.abs(w[i]! + w[i + 1]! + w[i + 2]! + w[i + 3]! - 1) < 1e-4);
  const wrist = rigOf(0.225).wrist;
  let seen = 0;
  for (let i = 0; i < shirt.position.length / 3; i++) {
    const d = Math.hypot(shirt.position[i * 3]! - wrist[0], shirt.position[i * 3 + 1]! - wrist[1], shirt.position[i * 3 + 2]! - wrist[2]);
    if (d > 0.06) continue;
    seen++;
    const main = [0, 1, 2, 3].reduce((best, k) => (w[i * 4 + k]! > w[i * 4 + best]! ? k : best), 0);
    assert.equal(shirt.skinIndex![i * 4 + main], 10, "the right cuff moves with the right forearm");
  }
  assert.ok(seen > 50);
});

test("the webbing runs unbroken from the chest to the pack, on top of the shirt", () => {
  const reach = (name: BodyPart, turn: number) => {
    const p = part(name).position;
    let far = 0;
    for (let i = 0; i < p.length; i += 3) {
      const [x, z] = [Math.abs(p[i]!), p[i + 2]!];
      const out = Math.hypot(x, z);
      if (out < 0.2 && Math.abs(p[i + 1]! - 1.154 - turn * 0.062) < 0.011 && Math.abs(Math.atan2(-z, x) - turn) < 0.05) far = Math.max(far, out);
    }
    return far;
  };
  for (let turn = 0.25; turn > -0.6; turn -= 0.1) assert.ok(reach("straps", turn) > reach("shirt", turn) + 0.002, `gap at ${turn.toFixed(2)} rad`);
});

test("the waist of the shirt does not follow the arms", () => {
  const shirt = part("shirt");
  const arms = new Set<number>([BONE.armL, BONE.armR, BONE.foreL, BONE.foreR]);
  let seen = 0;
  for (let i = 0; i < shirt.position.length / 3; i++) {
    const [x, y, z] = [shirt.position[i * 3]!, shirt.position[i * 3 + 1]!, shirt.position[i * 3 + 2]!];
    if (y < 1.1 || y > 1.25 || Math.hypot(x, z) > 0.155) continue;
    seen++;
    let arm = 0;
    for (let q = 0; q < 4; q++) if (arms.has(shirt.skinIndex![i * 4 + q]!)) arm += shirt.skinWeight![i * 4 + q]!;
    assert.ok(arm < 0.05, `${arm.toFixed(2)} at ${[x, y, z].map((v) => v.toFixed(3))}`);
  }
  assert.ok(seen > 500);
});

test("wider shoulders and a heavier build make a wider, deeper body", () => {
  const plain = bounds(part("belt"));
  const heavy = bounds(part("belt", 0.225, 1.3));
  assert.ok(heavy.hi[2]! - heavy.lo[2]! > (plain.hi[2]! - plain.lo[2]!) * 1.1);
  assert.ok(rigOf(0.27).shoulder[0] > rigOf(0.225).shoulder[0] + 0.04);
});

/** Lengths between the joints of an adult finger, metres: a grip may cheat a little, not grow another hand. */
const REAL = [[0.043, 0.026, 0.0225], [0.047, 0.03, 0.0235], [0.043, 0.028, 0.0235], [0.034, 0.0205, 0.021]];

test("every grip is a right-sized hand, and its glove and skin are closed shells", () => {
  const grips: Grip[] = [
    { kind: "flat", w: 0.077, d: 0.027, y: -0.034 }, { kind: "edge", w: 0.21, d: 0.0165, y: -0.012 }, { kind: "over", r: 0.0262, x: 0.034, z: -0.035, elbow: [0.12, -0.3, 0.1] },
    { kind: "point" }, { kind: "watch" }, { kind: "rest" },
  ];
  for (const grip of grips) {
    const [shape] = shapeOf(grip);
    shape.fingers.forEach((f, i) => {
      for (let k = 0; k < 3; k++) {
        const l = Math.hypot(...([0, 1, 2] as const).map((a) => f[k + 1]![a] - f[k]![a]));
        assert.ok(l > REAL[i]![k]! * 0.55 && l < REAL[i]![k]! * 1.6, `${grip.kind}: finger ${i}, bone ${k} is ${(l * 1000).toFixed(1)} mm`);
      }
    });
  }
  const hand = runJob({ what: "hand", grip: { kind: "rest" } });
  for (const name of ["skin", "glove"] as const) {
    assert.ok(volume(hand[name]!) > 0, `${name} inside out`);
    assert.ok(open(hand[name]!) < hand[name]!.index.length / 3 / 200, `${name} has holes`);
  }
  // Position, normal, colour, uv, index and the pressing thumb, for each of the two.
  assert.equal(buffersOf(hand).length, 12);
});

test("on a round-faced instrument the thumb closes from the right and the fingers from the left", () => {
  const [shape] = shapeOf({ kind: "flat", w: 0.08, d: 0.02, y: -0.02, over: 0.0045, round: 0.044 });
  assert.ok(shape.thumb[0][0] > 0.03 && shape.fingers.every((f) => f[1][0] < 0));
  // Nor may the thumb lie over the face: it hid the very figure the needle pointed at.
  for (const r of [0.044, 0.047, 0.064]) {
    const [on] = shapeOf({ kind: "flat", w: r * 1.8, d: 0.02, y: -0.02, over: 0.0045, round: r });
    for (const p of on.thumb.slice(1)) assert.ok(Math.hypot(p[0], p[1]) > r * 0.98, `thumb ${Math.hypot(p[0], p[1])} inside a dial of ${r}`);
  }
  // The watch is on a left wrist: seen from the back with the fingers to the right, the thumb is below.
  const [left] = shapeOf({ kind: "watch" });
  assert.ok(left.fingers[1]![0][0] > left.wrist[0] && left.thumb[2][1] < left.wrist[1] - 0.02);
});

test("turned and milled pieces face outwards, whichever end the drawing starts from", async () => {
  const { Kit } = await import("../src/world/kit.ts");
  const { MeshStandardMaterial, Mesh } = await import("three");
  const steel = new MeshStandardMaterial();
  const solid = (kit: InstanceType<typeof Kit>) => {
    let sum = 0;
    kit.build().traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const position = o.geometry.attributes.position.array as Float32Array;
      sum += volume({ position, index: Uint32Array.from({ length: position.length / 3 }, (_, i) => i) } as Solid);
    });
    return sum;
  };
  const cylinder = Math.PI * 0.01 ** 2 * 0.05;
  const up: [number, number][] = [[0, 0], [0.01, 0], [0.01, 0.05], [0, 0.05]];
  for (const profile of [up, [...up].reverse()]) assert.ok(Math.abs(solid(new Kit().turned(steel, profile)) / cylinder - 1) < 0.01);
  assert.ok(Math.abs(solid(new Kit().plate(steel, [0.04, 0.03, 0.002], 0.01, 0.0005)) / (0.04 * 0.03 * 0.01) - 1) < 0.02);
  const window = solid(new Kit().plate(steel, [0.04, 0.03, 0.002], 0.01, 0.0005, undefined, undefined, [[0, 0, 0.02, 0.01, 0.001]]));
  assert.ok(window > 0.0095e-3 && window < 0.0105e-3, `a plate with a window: ${window}`);
});
