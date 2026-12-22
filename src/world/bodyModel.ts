import { ball, between, brick, dot, ease, egg, fold, grow, landing, limb, meet, melt, mix, noise, plane, plus, sculpt, sub, unit, within, type Field, type Solid, TILE, type V } from "./sculpt.ts";

/**
 * The explorer, 1.75 m tall in this space, feet on y = 0, facing −Z; the figure is scaled to its owner afterwards.
 * Bones carry the cloth; what does not bend (head, hands, boots, pack) hangs whole from one of them.
 */
export const REF = 1.75;

export type Rig = { hip: V; spine: V; chest: V; head: V; legX: number; knee: number; ankle: V; shoulder: V; elbow: V; wrist: V; spread: number };

/** Joints for a body with these shoulders (half breadth, at 1.75 m). Right side; the left mirrors it. */
export function rigOf(half: number): Rig {
  const spread = 0.3;
  const shoulder: V = [half - 0.046, 1.432, 0.012];
  const down: V = [Math.sin(spread), -Math.cos(spread), 0];
  const elbow = plus(shoulder, down, 0.288);
  return { hip: [0, 0.93, 0], spine: [0, 1.04, 0.005], chest: [0, 1.2, 0.01], head: [0, 1.515, 0.014], legX: 0.092, knee: 0.49, ankle: [0.098, 0.1, 0.026], shoulder, elbow, wrist: plus(elbow, down, 0.252), spread };
}

/** In the order the skeleton lists them. */
export const BONE = { hips: 0, spine: 1, chest: 2, thighL: 3, thighR: 4, shinL: 5, shinR: 6, armL: 7, armR: 8, foreL: 9, foreR: 10 } as const;

export type BodyPart = "shirt" | "collar" | "trousers" | "belt" | "straps" | "boot" | "sole" | "head" | "features" | "hair" | "pack" | "roll";

/** Where small things are sewn or screwed: buttons, buckles, the lace of a boot. */
export type Marks = { buttons: V[]; buckle: V; clasps: V[]; laces: V[][]; webs: V[][]; eyes: V[] };

const flank = (a: V): V => [-a[0], a[1], a[2]];
/** 1 inside a rectangle drawn on the cloth, 0 outside, soft over the edge. */
const patch = (u: number, v: number, cu: number, cv: number, hu: number, hv: number, soft = 0.003) => 1 - ease(-soft, soft, Math.max(Math.abs(u - cu) - hu, Math.abs(v - cv) - hv));
const rim = (u: number, v: number, cu: number, cv: number, hu: number, hv: number) => Math.exp(-((Math.max(Math.abs(u - cu) - hu, Math.abs(v - cv) - hv) / 0.0035) ** 2));

/** Each part is carved only when asked for: they do not depend on each other and can go to different threads. */
export function bodyOf(half: number, build: number): { parts: Record<BodyPart, () => Solid>; marks: () => Marks } {
  const rig = rigOf(half);
  const b = Math.sqrt(build) * 0.4 + build * 0.6;
  const deep = 0.118 * b;

  // --- Trunk, bare of folds: straps, pockets and belt all measure themselves from it.
  const trunk = grow(
    0.05,
    egg([0, 1.315, 0.012], [half * 0.76, 0.19, deep]),
    limb([0, 1.05, 0.008], [0, 1.24, 0.01], 0.146 * b, half * 0.66, 0.76, [0, 0, 1]),
    ...[-1, 1].flatMap((s) => [
      limb([s * 0.028, 1.505, 0.026], [s * (half - 0.066), 1.45, 0.014], 0.04, 0.05),
      egg([s * 0.078, 1.37, deep * 0.72], [0.074, 0.095, 0.036]),
      egg([s * 0.072, 1.345, -deep * 0.62], [0.076, 0.062, 0.042]),
    ]),
  );
  const sleeveOf = (s: number): Field => {
    const m = (v: V): V => (s < 0 ? flank(v) : v);
    return within(m(rig.elbow), 0.36, grow(0.022, limb(m(rig.shoulder), m(rig.elbow), 0.061 * b, 0.05 * b), limb(m(rig.elbow), m(between(rig.elbow, rig.wrist, 0.97)), 0.0505 * b, 0.0405)), 0.04);
  };
  const sleeves = [sleeveOf(-1), sleeveOf(1)];
  const forearm = unit(sub(rig.wrist, rig.elbow));
  const mouth = plane(between(rig.elbow, rig.wrist, 0.93), forearm);
  const hollow = limb(between(rig.elbow, rig.wrist, 0.86), plus(rig.wrist, forearm, 0.03), 0.031, 0.0335);
  const upper = unit(sub(rig.elbow, rig.shoulder));

  const neckline = limb([0, 1.45, 0.02], [0, 1.6, 0.012], 0.058, 0.066);
  const shirtField: Field = (x, y, z) => {
    const ax = Math.abs(x);
    const arm = sleeves[x < 0 ? 0 : 1]!(x, y, z);
    const body = Math.max(trunk(x, y, z) - 0.006, 1.046 - y);
    let d = melt(body, arm, 0.034);
    if (d < 0.03 && d > -0.03) {
      const t = dot([ax - rig.shoulder[0], y - rig.shoulder[1], z - rig.shoulder[2]], upper);
      const onArm = ease(-0.02, 0.02, body - arm) * ease(0.02, 0.08, t);
      const waist = Math.exp(-(((y - 1.085) / 0.045) ** 2));
      const pit = Math.exp(-(((ax - half + 0.055) / 0.05) ** 2) - ((y - 1.36) / 0.06) ** 2);
      const bend = Math.exp(-(((t - 0.288) / 0.06) ** 2));
      const cuff = ease(0.488, 0.482, t);
      const run = mix(0.0042 + waist * 0.0075 + pit * 0.006, 0.0058 + bend * 0.007, onArm);
      const pleat = mix(fold(x * 11 + y * 3, y * 13, z * 11), fold(t * 19 + z * 8, (ax - t * 0.3) * 14, z * 14), onArm);
      d += ((1 - pleat) * run * 1.5 - run * 0.5) * mix(1, cuff, onArm);
      // The cloth hangs over the belt it is tucked in.
      d -= 0.009 * Math.exp(-(((y - 1.075) / 0.017) ** 2)) * (1 - onArm);
      d -= 0.003 * (1 - cuff) * onArm;
      d += 0.003 * Math.exp(-(((t - 0.485) / 0.004) ** 2)) * onArm;
      if (onArm < 0.5) {
        if (z < 0) {
          d -= 0.0028 * patch(x, y, 0, 1.28, 0.0165, 0.24);
          // Chest pockets, each with a flap.
          d -= 0.0042 * patch(ax, y, 0.082, 1.318, 0.047, 0.056) + 0.003 * patch(ax, y, 0.082, 1.358, 0.049, 0.019) - 0.0022 * rim(ax, y, 0.082, 1.318, 0.05, 0.06);
        } else d += 0.0026 * Math.exp(-(((y - 1.425 + ax * 0.12) / 0.004) ** 2));
        d += 0.0022 * Math.exp(-(((z - 0.012) / 0.004) ** 2)) * ease(0.1, 0.14, ax);
      }
    }
    return meet(meet(Math.max(d, 1.04 - y - ease(half - 0.02, half + 0.02, ax)), mouth(ax, y, z), 0.004), Math.max(-hollow(ax, y, z), -neckline(x, y, z)), 0.004);
  };
  const hipBox = half + 0.23;
  const boneFields: Field[] = [];
  const side = (f: (s: number) => Field, l: number, r: number) => ((boneFields[l] = f(-1)), (boneFields[r] = f(1)));
  boneFields[BONE.hips] = limb([0, 0.9, 0], [0, 1.0, 0], 0.13 * b, 0.13 * b);
  boneFields[BONE.spine] = limb([0, 1.06, 0], [0, 1.17, 0], 0.13 * b, 0.13 * b);
  boneFields[BONE.chest] = grow(0.04, limb([0, 1.24, 0], [0, 1.44, 0.01], 0.13 * b, 0.1), limb([0, 1.42, 0.01], [half - 0.07, 1.44, 0.01], 0.06, 0.05), limb([0, 1.42, 0.01], [0.07 - half, 1.44, 0.01], 0.06, 0.05));
  side((s) => limb([s * rig.legX, 0.86, 0], [s * 0.095, 0.52, 0], 0.09 * b, 0.062), BONE.thighL, BONE.thighR);
  side((s) => limb([s * 0.095, 0.46, 0], [s * 0.098, 0.12, 0.02], 0.062, 0.05), BONE.shinL, BONE.shinR);
  side((s) => { const m = (v: V): V => (s < 0 ? flank(v) : v); return limb(m(plus(rig.shoulder, upper, 0.02)), m(plus(rig.elbow, upper, -0.02)), 0.055, 0.05); }, BONE.armL, BONE.armR);
  side((s) => { const m = (v: V): V => (s < 0 ? flank(v) : v); return limb(m(plus(rig.elbow, forearm, 0.02)), m(rig.wrist), 0.05, 0.04); }, BONE.foreL, BONE.foreR);

  const worn = (k: number) => (x: number, y: number, z: number, c: V) => (c[0] = c[1] = c[2] = 1 - k / 2 + noise(x * 14, y * 14, z * 14) * k * 0.6 + noise(x * 45, y * 45, z * 45) * k * 0.4);
  const shirt = () => sculpt(shirtField, {
    min: [-hipBox, 0.86, -0.22 * b], max: [hipBox, 1.58, 0.22 * b], step: 0.0084, tile: TILE.twill * 1.4, ao: 0.05, bones: boneFields, joint: 0.024,
    paint: (x, y, z, c) => {
      worn(0.16)(x, y, z, c);
      // Sweat and dust: darker under the arms, paler on the shoulders.
      const pit = Math.exp(-(((Math.abs(x) - half + 0.05) / 0.04) ** 2) - ((y - 1.33) / 0.05) ** 2) * 0.16;
      const sun = ease(1.4, 1.47, y) * 0.07;
      for (let i = 0; i < 3; i++) c[i]! *= 1 - pit + sun;
    },
  });

  // The collar climbs the neck and folds back onto the shirt, open at the throat and pointed in front.
  const shirtSkin: Field = (x, y, z) => melt(trunk(x, y, z) - 0.006, Math.min(sleeves[0]!(x, y, z), sleeves[1]!(x, y, z)), 0.034);
  const collarField: Field = (x, y, z) => {
    const h = y - (z - 0.02) * 0.3;
    const r = Math.hypot(x, (z - 0.016) * 0.94);
    const ax = Math.abs(x);
    const cone = (r - mix(0.0755, 0.0685, ease(1.5, 1.555, h))) * 0.97;
    const over = melt(shirtSkin(x, y, z) - 0.0065, Math.max(cone, h - 1.6), 0.014);
    const point = z < 0 ? Math.exp(-(((ax - 0.062) / 0.03) ** 2)) * ease(-0.02, -0.06, z) : 0;
    const flap = meet(Math.max(Math.abs(over) - 0.0042, h - 1.556, 1.415 - y), r - 0.101 - point * 0.035, 0.004);
    const stand = Math.max(Math.abs(r - 0.0645) - 0.0032, 1.48 - h, h - 1.551);
    const gap = z < 0.02 ? 0.01 + Math.max(0, h - 1.462) * 0.5 - ax : -1;
    return meet(melt(flap, stand, 0.006), gap, 0.005);
  };
  const collar = () => sculpt(collarField, { min: [-0.15, 1.39, -0.16], max: [0.15, 1.6, 0.15], step: 0.0044, tile: TILE.twill * 1.4, ao: 0.014, paint: worn(0.14) });

  // --- Legs.
  const legOf = (s: number) =>
    grow(
      0.03,
      limb([s * 0.086, 0.905, 0.006], [s * 0.095, 0.5, -0.006], 0.09 * b, 0.0625 * b),
      limb([s * 0.095, 0.5, -0.006], [s * 0.098, 0.15, 0.03], 0.061 * b, 0.0685),
      egg([s * 0.092, 0.73, -0.022], [0.066 * b, 0.13, 0.062 * b]),
      egg([s * 0.097, 0.36, 0.036], [0.05 * b, 0.1, 0.05 * b]),
    );
  const legs = [legOf(-1), legOf(1)];
  const seat = grow(0.04, egg([0, 0.965, 0.008], [0.162 * b, 0.12, 0.119 * b]), ball([-0.07, 0.912, 0.052], 0.083 * b), ball([0.07, 0.912, 0.052], 0.083 * b), limb([0, 0.98, 0.006], [0, 1.06, 0.008], 0.15 * b, 0.142 * b, 0.76, [0, 0, 1]));
  const slack: Field = (x, y, z) => melt(melt(legs[0]!(x, y, z), legs[1]!(x, y, z), 0.014), seat(x, y, z), 0.05);
  const trouserField: Field = (x, y, z) => {
    let d = slack(x, y, z);
    if (d < 0.03 && d > -0.03) {
      const ax = Math.abs(x);
      const knee = Math.exp(-(((y - 0.49) / 0.065) ** 2));
      const hem = Math.exp(-(((y - 0.225) / 0.055) ** 2));
      const groin = Math.exp(-(((y - 0.86) / 0.06) ** 2));
      const run = 0.0036 + knee * 0.0068 + hem * 0.0115 + groin * 0.006;
      d += (1 - fold(x * 9 + (x < 0 ? 5 : 0), y * 19 + ax * 10, z * 9 + y * 3)) * run * 1.5 - run * 0.55;
      if (ax > 0.1) {
        // Side pockets with a flap, sewn on the seam.
        d -= 0.0105 * patch(z, y, 0.004, 0.66, 0.062, 0.08, 0.006) + 0.0042 * patch(z, y, 0.004, 0.722, 0.065, 0.023) - 0.003 * rim(z, y, 0.004, 0.66, 0.068, 0.086);
        d += 0.0022 * Math.exp(-(((z - 0.002) / 0.004) ** 2));
      }
      if (z < -0.02) d -= 0.0032 * patch(x, y, x < 0 ? -0.095 : 0.095, 0.495, 0.05, 0.085, 0.004);
      if (z < 0) d -= 0.0024 * patch(x, y, 0.008, 0.965, 0.014, 0.075);
      if (z > 0.02) d -= 0.0032 * patch(ax, y, 0.078, 0.945, 0.047, 0.055);
    }
    return Math.max(meet(d, 0.158 - y, 0.005), y - 1.05);
  };
  const trousers = () => sculpt(trouserField, {
    min: [-0.24 * b, 0.1, -0.2 * b], max: [0.24 * b, 1.07, 0.21 * b], step: 0.0088, tile: TILE.twill * 1.6, ao: 0.05, bones: boneFields, joint: 0.022,
    paint: (x, y, z, c) => {
      worn(0.2)(x, y, z, c);
      const dust = ease(0.42, 0.12, y) * 0.16;
      const rubbed = z < -0.02 ? Math.exp(-(((y - 0.5) / 0.07) ** 2)) * 0.12 : 0;
      c[0]! *= 1 + dust + rubbed;
      c[1]! *= 1 + dust * 0.8 + rubbed;
      c[2]! *= 1 + dust * 0.45 + rubbed;
    },
  });

  const waist: Field = (x, y, z) => Math.min(slack(x, y, z), trunk(x, y, z) - 0.004);
  const pouch = grow(0.004, brick([-0.158 * b, 0.985, -0.035], [0.024, 0.05, 0.038], 0.012), brick([-0.161 * b, 1.013, -0.035], [0.0265, 0.026, 0.042], 0.01));
  const beltField: Field = (x, y, z) => melt(meet(waist(x, y, z) - 0.0105, Math.abs(y - 1.036 + z * 0.03) - 0.0195, 0.006), pouch(x, y, z), 0.002);
  const belt = () => sculpt(beltField, { min: [-0.25 * b, 0.91, -0.2 * b], max: [0.22 * b, 1.08, 0.2 * b], step: 0.0056, tile: TILE.leather, ao: 0.02, paint: worn(0.34) });

  // --- Pack.
  const push = (b - 1) * 0.12;
  const sack = grow(
    0.008,
    brick([0, 1.27, 0.205 + push], [0.134, 0.2, 0.076], 0.055),
    brick([0, 1.468, 0.2 + push], [0.142, 0.042, 0.093], 0.036),
    brick([0, 1.195, 0.292 + push], [0.096, 0.092, 0.033], 0.027),
    brick([0, 1.262, 0.297 + push], [0.1, 0.03, 0.034], 0.022),
    brick([-0.15, 1.155, 0.205 + push], [0.034, 0.082, 0.056], 0.028),
    brick([0.15, 1.155, 0.205 + push], [0.034, 0.082, 0.056], 0.028),
  );
  const packField: Field = (x, y, z) => {
    let d = sack(x, y, z);
    if (d < 0.02 && d > -0.02) {
      d += (1 - fold(x * 8, y * 12 + 3, z * 9)) * 0.0085 - 0.003;
      d += 0.004 * Math.exp(-(((Math.abs(x) - 0.07) / 0.014) ** 2)) * ease(0.24, 0.27, z - push);
    }
    return d;
  };
  const pack = () => sculpt(packField, {
    min: [-0.205, 1.05, 0.1 + push], max: [0.205, 1.54, 0.35 + push], step: 0.0085, tile: TILE.canvas * 1.3, ao: 0.035,
    paint: (x, y, z, c) => {
      worn(0.3)(x, y, z, c);
      const stain = ease(0.55, 0.8, noise(x * 9 + 4, y * 9, z * 9)) * 0.2 + ease(1.16, 1.07, y) * 0.2;
      for (let i = 0; i < 3; i++) c[i]! *= 1 - stain;
    },
  });
  // A blanket rolled on top: its end shows the turns.
  const rc: V = [0, 1.563, 0.2 + push];
  const rollField: Field = (x, y, z) => {
    const r = Math.hypot(y - rc[1], z - rc[2]);
    const turn = Math.atan2(y - rc[1], z - rc[2]) / (Math.PI * 2);
    const tied = 0.0055 * Math.exp(-(((Math.abs(x) - 0.105) / 0.016) ** 2));
    const spiral = Math.abs((((r / 0.0125 + turn) % 1) + 1) % 1 - 0.5) * 2;
    return meet(r - 0.054 + tied + (1 - fold(x * 14, y * 16, z * 16)) * 0.0035, Math.abs(x) - 0.196 + spiral * 0.007 + r * 0.12, 0.012);
  };
  const roll = () => sculpt(rollField, { min: [-0.21, 1.49, 0.125 + push], max: [0.21, 1.635, 0.275 + push], step: 0.0052, tile: TILE.felt, ao: 0.016, paint: worn(0.22) });

  // Everything of leather on the back: shoulder straps, lid straps, the ties of the roll.
  const strapField: Field = (x, y, z) => {
    const ax = Math.abs(x);
    const cx = mix(0.128, 0.104, ease(1.18, 1.44, y));
    const front = z < 0.03 ? 1.165 - y : 1.36 - y;
    const quilt = 0.0014 * Math.exp(-(((ax - cx) / 0.004) ** 2));
    const shoulder = meet(meet(shirtSkin(x, y, z) - 0.0145 + quilt, Math.abs(ax - cx) - 0.0245, 0.006), front, 0.006);
    const lid = Math.max(meet(sack(x, y, z) - 0.0042, Math.abs(ax - 0.07) - 0.0115, 0.003), 0.17 + push - z, 1.165 - y);
    const tie = Math.max(Math.abs(Math.hypot(y - rc[1], z - rc[2]) - 0.0535) - 0.0038, Math.abs(ax - 0.105) - 0.0095);
    const sternum = Math.max(meet(shirtSkin(x, y, z) - 0.0115, Math.abs(y - 1.325) - 0.0085, 0.003), z + 0.02, ax - 0.115);
    return Math.min(shoulder, lid, tie, sternum);
  };
  const straps = () => sculpt(strapField, { min: [-0.21, 1.05, -0.21 * b], max: [0.21, 1.64, 0.345 + push], step: 0.0062, tile: TILE.leather, ao: 0.016, paint: worn(0.36) });
  // From the end of each shoulder strap a webbing runs round the ribs to the foot of the pack.
  const ribs: Field = (x, y, z) => trunk(x, y, z) - 0.006;
  const webs = () => [-1, 1].map((s) => [landing(strapField, [s * 0.126, 1.175, -0.32], [0, 0, 1]), ...[[0.2, 0.62], [0.55, 0.05], [0.9, -0.55]].map(([t, a]) => plus(landing(ribs, [s * 0.4 * Math.cos(a!), mix(1.165, 1.1, t!), -0.4 * Math.sin(a!)], [-s * Math.cos(a!), 0, Math.sin(a!)]), [s * Math.cos(a!), 0, -Math.sin(a!)], 0.005)), [s * 0.125, 1.095, 0.15 + push] as V]);

  // --- Boots: the right one, the other mirrors it.
  const upperBoot = grow(
    0.02,
    limb([0.098, 0.205, 0.028], [0.098, 0.105, 0.027], 0.0515, 0.0485),
    ball([0.098, 0.064, 0.058], 0.0405),
    limb([0.098, 0.088, 0.018], [0.103, 0.064, -0.074], 0.0465, 0.0385),
    egg([0.105, 0.053, -0.112], [0.0465, 0.0345, 0.058]),
  );
  const bootField: Field = (x, y, z) => {
    let d = upperBoot(x, y, z);
    if (d < 0.015 && d > -0.015) {
      d -= 0.003 * Math.exp(-(((y - 0.192) / 0.011) ** 2));
      const cap = ease(-0.088, -0.094, z);
      d -= 0.0026 * cap;
      d -= 0.0024 * ease(0.075, 0.068, y) * ease(0.02, 0.028, z);
      // The vamp creases where the foot bends, the tongue swells between the laces.
      d += (0.0026 * Math.exp(-(((z + 0.062) / 0.0045) ** 2)) + 0.002 * Math.exp(-(((z + 0.046) / 0.004) ** 2))) * ease(0.055, 0.07, y);
      const top = z < 0.012 ? 1 : 0;
      d -= top * 0.0036 * (Math.exp(-(((Math.abs(x - 0.1) - 0.024) / 0.0065) ** 2)) + 0.6 * Math.exp(-(((x - 0.1) / 0.012) ** 2))) * ease(-0.075, -0.06, z);
      d += (1 - fold(x * 30, y * 30, z * 30)) * 0.0022 - 0.0007;
    }
    return Math.max(meet(d, 0.026 - y, 0.004), y - 0.207);
  };
  const boot = () => sculpt(bootField, {
    min: [0.03, 0.01, -0.19], max: [0.17, 0.22, 0.115], step: 0.004, tile: TILE.leather, ao: 0.018,
    paint: (x, y, z, c) => {
      worn(0.36)(x, y, z, c);
      const dust = ease(0.085, 0.03, y) * 0.5;
      const scuffed = ease(-0.1, -0.15, z) * noise(x * 60, y * 60, z * 60) * 0.5;
      c[0]! *= 1 + dust + scuffed;
      c[1]! *= 1 + dust * 0.95 + scuffed;
      c[2]! *= 1 + dust * 0.9 + scuffed;
    },
  });
  const outline = (x: number, z: number) => {
    const at = (ax: number, az: number, bx: number, bz: number, ra: number, rb: number) => {
      const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
      return Math.hypot(x - ax - (bx - ax) * t, z - az - (bz - az) * t) - mix(ra, rb, t);
    };
    return melt(at(0.098, 0.058, 0.101, -0.01, 0.0425, 0.037), at(0.101, -0.01, 0.106, -0.118, 0.037, 0.0495), 0.02);
  };
  const soleField: Field = (x, y, z) => {
    const o = outline(x, z);
    const lug = y < 0.0095 ? Math.max(0, Math.cos(z * 330 + Math.abs(x - 0.1) * 160) - 0.35) * 0.0075 : 0;
    const arch = Math.exp(-(((z - 0.004) / 0.012) ** 2)) * 0.012;
    const welt = 0.0022 * Math.exp(-(((y - 0.0235) / 0.0035) ** 2)) - 0.0016 * Math.exp(-(((y - 0.0165) / 0.002) ** 2));
    const spring = ease(-0.1, -0.17, z) * 0.008;
    return meet(meet(o - welt, y - 0.0285 - spring, 0.003), lug + arch + spring - y, 0.003);
  };
  const sole = () => sculpt(soleField, { min: [0.035, -0.01, -0.19], max: [0.175, 0.05, 0.12], step: 0.0034, tile: TILE.rubber, ao: 0.012, paint: worn(0.3) });
  const laces: V[][] = [];
  const holes = [0, 1, 2, 3, 4].map((i) => {
    const t = i / 4;
    const from: V = [0, mix(0.13, 0.18, t), mix(-0.16, -0.12, t)];
    const to: V = [0, mix(0.075, 0.136, t), mix(-0.052, 0.015, t)];
    return [-1, 1].map((s) => plus(landing(bootField, [0.1 + s * 0.021, from[1], from[2]], sub(to, from), 0.2), unit(sub(from, to)), 0.0014)) as [V, V];
  });
  holes.forEach(([l, r], i) => {
    const mid = (p: V, q: V): V => plus(between(p, q, 0.5), unit([0, 0.7, -0.7]), 0.0042);
    if (i === 0) laces.push([l, mid(l, r), r]);
    const next = holes[i + 1];
    if (next) laces.push([l, mid(l, next[1]), next[1]], [r, plus(mid(r, next[0]), unit([0, 0.7, -0.7]), 0.0022), next[0]]);
  });
  const [kl, kr] = holes[4]!;
  const knot = plus(between(kl, kr, 0.5), [0, 0.3, -0.95], 0.007);
  for (const s of [-1, 1]) laces.push([s < 0 ? kl : kr, knot], [knot, plus(knot, [s * 0.024, 0.004, -0.012]), plus(knot, [s * 0.036, -0.013, -0.009]), plus(knot, [s * 0.018, -0.011, -0.006]), knot], [knot, plus(knot, [s * 0.012, -0.022, -0.007]), plus(knot, [s * 0.02, -0.045, -0.004])]);

  // --- Head and neck. The crown of the skull is at the declared height; the hat stands above it.
  const U = 0.014;
  const eyes = [-1, 1].map((s): V => [s * 0.0312, 1.628 + U, -0.0725]);
  const skull = egg([0, 1.648 + U, 0.018], [0.0745, 0.088, 0.0945]);
  const flesh = grow(
    0.022,
    skull,
    egg([0, 1.6 + U, -0.026], [0.063, 0.083, 0.0585]),
    ...[-1, 1].flatMap((s) => [
      limb([s * 0.054, 1.592 + U, 0.012], [s * 0.0475, 1.562 + U, -0.012], 0.016, 0.0145),
      limb([s * 0.0475, 1.562 + U, -0.012], [s * 0.014, 1.535 + U, -0.066], 0.0145, 0.0125),
      ball([s * 0.0405, 1.602 + U, -0.0545], 0.0225),
      egg([s * 0.036, 1.572 + U, -0.048], [0.0245, 0.026, 0.0255]),
    ]),
    egg([0, 1.533 + U, -0.0695], [0.0165, 0.0135, 0.0135]),
    limb([-0.034, 1.6465 + U, -0.0655], [0.034, 1.6465 + U, -0.0655], 0.0115, 0.0115),
  );
  const neck = grow(0.02, limb([0, 1.45, 0.026], [0, 1.575 + U, 0.014], 0.0585, 0.0525, 0.94, [0, 0, 1]), limb([-0.03, 1.49, -0.012], [-0.056, 1.6, 0.026], 0.014, 0.012), limb([0.03, 1.49, -0.012], [0.056, 1.6, 0.026], 0.014, 0.012), ball([0, 1.518, -0.034], 0.0115));
  const nose = grow(0.007, limb([0, 1.637 + U, -0.0805], [0, 1.603 + U, -0.0985], 0.0068, 0.0082), ball([0, 1.5975 + U, -0.1005], 0.0092), ball([-0.0112, 1.594 + U, -0.0915], 0.0074), ball([0.0112, 1.594 + U, -0.0915], 0.0074));
  const lipsUp = grow(0.004, ball([0, 1.5695 + U, -0.0838], 0.0043), limb([-0.022, 1.5655 + U, -0.0745], [-0.005, 1.5702 + U, -0.0838], 0.0034, 0.0046), limb([0.022, 1.5655 + U, -0.0745], [0.005, 1.5702 + U, -0.0838], 0.0034, 0.0046));
  const lipsLow = limb([-0.017, 1.5615 + U, -0.0765], [0.017, 1.5615 + U, -0.0765], 0.0046, 0.0046);
  const lipsMid = egg([0, 1.5605 + U, -0.0815], [0.014, 0.0064, 0.0062]);
  const mouthLine = grow(0.002, limb([-0.023, 1.5655 + U, -0.0765], [0, 1.5655 + U, -0.0905], 0.0008, 0.001), limb([0.023, 1.5655 + U, -0.0765], [0, 1.5655 + U, -0.0905], 0.0008, 0.001));
  const ear = (s: number) => {
    const c: V = [s * 0.0775, 1.617 + U, 0.014];
    const shell = grow(0.006, egg(c, [0.0085, 0.031, 0.0185]), egg(plus(c, [s * 0.002, -0.024, -0.003]), [0.0065, 0.0105, 0.009]));
    const bowl = egg(plus(c, [s * 0.0095, 0.002, -0.002]), [0.0085, 0.0165, 0.0095]);
    const groove = egg(plus(c, [s * 0.0085, 0.014, 0.002]), [0.005, 0.0125, 0.0115]);
    return within(c, 0.036, (x, y, z) => meet(meet(shell(x, y, z), -bowl(x, y, z), 0.004), -groove(x, y, z), 0.003), 0.02);
  };
  const ears = [ear(-1), ear(1)];
  const headField: Field = (x, y, z) => {
    let d = melt(flesh(x, y, z), neck(x, y, z), 0.016);
    d = melt(d, ears[x < 0 ? 0 : 1]!(x, y, z), 0.007);
    if (z < -0.03 && y > 1.52 && y < 1.7) {
      const e = eyes[x < 0 ? 0 : 1]!;
      d = meet(d, -(Math.hypot((x - e[0]) * 0.86, (y - e[1] - 0.001) * 1.12, z + 0.0985) - 0.0172), 0.013);
      d = melt(d, nose(x, y, z), 0.0085);
      // Eyelids: a skin over the ball, slit to leave the eye showing.
      const lidded = Math.hypot(x - e[0], y - e[1], z - e[2]) - 0.0136;
      const u = (x - e[0]) / 0.0135;
      const open = 0.0044 * Math.max(0, 1 - u * u);
      const v = y - e[1] + 0.0004;
      const slit = Math.max(v > 0 ? v - open : -v - open * 0.95, z - e[2] + 0.003);
      d = melt(d, meet(lidded, -slit, 0.0012), 0.0045);
      d = Math.max(d, -Math.max(slit, Math.hypot(x - e[0], y - e[1], z - e[2]) - 0.02));
      d = melt(d, lipsUp(x, y, z), 0.005);
      d = melt(d, melt(lipsLow(x, y, z), lipsMid(x, y, z), 0.006), 0.005);
      d += 0.0013 * Math.exp(-((Math.max(0, mouthLine(x, y, z)) / 0.0017) ** 2));
      d += 0.0012 * Math.exp(-((x / 0.004) ** 2) - ((y - 1.582 - U) / 0.007) ** 2);
      for (const s of [-1, 1]) d = meet(d, -(Math.hypot((x - s * 0.0062) * 1.1, (y - 1.5885 - U) * 1.3, (z + 0.0945) * 0.8) - 0.0036), 0.002);
      // Eyebrows stand a little off the skin.
      const brow = browAt(x, y, U);
      d -= 0.0014 * brow;
    }
    return Math.max(d, 1.462 - y);
  };
  // Eyelids and lips are finer than the rest of the face: they are carved apart, on a closer grid, and fill the windows left for them.
  const window: Field = (x, y, z) =>
    Math.min(egg([Math.sign(x) * 0.0312, 1.628 + U, -0.079], [0.0215, 0.0145, 0.021])(x, y, z), egg([0, 1.5655 + U, -0.082], [0.03, 0.0135, 0.018])(x, y, z));
  const flush = (x: number, y: number, z: number, c: V) => {
      const m = 0.95 + noise(x * 60, y * 60, z * 60) * 0.07 + noise(x * 190, y * 190, z * 190) * 0.04;
      let red = Math.exp(-(((Math.abs(x) - 0.045) / 0.02) ** 2) - ((y - 1.597 - U) / 0.02) ** 2) * (z < 0 ? 0.55 : 0);
      red = Math.max(red, 0.75 * (1 - ease(0.004, 0.014, Math.hypot(x, y - 1.5975 - U, z + 0.1005) - 0.004)), 0.6 * (1 - ease(0, 0.006, ears[x < 0 ? 0 : 1]!(x, y, z) + 0.003)));
      const lip = z < -0.05 ? 1 - ease(-0.0006, 0.0018, Math.min(lipsUp(x, y, z), lipsLow(x, y, z), lipsMid(x, y, z))) : 0;
      const e = eyes[x < 0 ? 0 : 1]!;
      const lash = z < -0.05 ? Math.exp(-(((Math.hypot((x - e[0]) * 0.36, y - e[1] - 0.0006) - 0.0052) / 0.0014) ** 2)) * 0.6 : 0;
      const seam = z < -0.05 ? 0.6 * Math.exp(-((Math.max(0, mouthLine(x, y, z)) / 0.0011) ** 2)) : 0;
      const dark = z < -0.05 ? Math.max(browAt(x, y, U) * 0.8, lash, seam) : 0;
      c[0] = m * (1 - lip * 0.18) * (1 - dark * 0.85);
      c[1] = m * (1 - red * 0.16 - lip * 0.42) * (1 - dark * 0.88);
      c[2] = m * (1 - red * 0.17 - lip * 0.4) * (1 - dark * 0.9);
  };
  const head = () => sculpt((x, y, z) => { const d = headField(x, y, z); return z < -0.045 ? Math.max(d, -window(x, y, z) - 0.0012) : d; }, { min: [-0.1, 1.45, -0.125], max: [0.1, 1.77, 0.13], step: 0.0031, tile: TILE.skin, ao: 0.016, whole: headField, paint: flush });
  const features = () => sculpt((x, y, z) => { const w = window(x, y, z) - 0.0006; return w > 0.004 ? w : Math.max(headField(x, y, z), w); }, { min: [-0.056, 1.55 + U, -0.105], max: [0.056, 1.647 + U, -0.054], step: 0.00115, tile: TILE.skin, ao: 0.016, whole: headField, paint: flush });
  const hairField: Field = (x, y, z) => {
    const strands = noise(x * 150 + y * 30, y * 26, z * 70) * 0.0045 + noise(x * 60, y * 14, z * 40) * 0.0035;
    const line = mix(-0.004, -0.066, ease(1.6 + U, 1.69 + U, y));
    const nape = 1.552 + U + Math.abs(x) * 0.25 + Math.max(0, 0.05 - z) * 0.55;
    const d = melt(skull(x, y, z), egg([0, 1.6 + U, 0.045], [0.06, 0.05, 0.055])(x, y, z), 0.02) - 0.0045 - strands;
    const free = Math.hypot((Math.abs(x) - 0.08) * 0.8, y - 1.618 - U, z - 0.012) - 0.0285;
    return Math.max(d, meet(line - z, nape - y, 0.012), -free);
  };
  const hair = () => sculpt(hairField, { min: [-0.1, 1.54, -0.1], max: [0.1, 1.79, 0.14], step: 0.0044, tile: TILE.hair, ao: 0.012, paint: (x, y, z, c) => (c[0] = c[1] = c[2] = 0.7 + noise(x * 130 + y * 20, y * 20, z * 60) * 0.6) });

  const marks = (): Marks => ({
    laces, eyes, webs: webs(),
    buttons: [1.42, 1.355, 1.29, 1.225, 1.16, 1.105].map((y) => landing(shirtField, [0, y, -0.32], [0, 0, 1])).concat([-1, 1].map((s) => landing(shirtField, [s * 0.082, 1.349, -0.32], [0, 0, 1]))),
    buckle: landing(beltField, [0, 1.041, -0.32], [0, 0, 1]),
    clasps: [-1, 1].flatMap((s) => [landing(strapField, [s * 0.07, 1.33, 0.5 + push], [0, 0, -1]), landing(strapField, [s * 0.121, 1.23, -0.32], [0, 0, 1])]),
  });
  return { parts: { shirt, collar, trousers, belt, straps, boot, sole, head, features, hair, pack, roll }, marks };
}

const browAt = (x: number, y: number, up: number) => {
  const a = Math.abs(x);
  const arch = 1.6515 + up + 0.0045 * Math.sin(Math.max(0, Math.min(1, (a - 0.012) / 0.036)) * Math.PI * 0.72);
  return ease(0.011, 0.016, a) * ease(0.05, 0.042, a) * Math.exp(-(((y - arch) / (0.0034 - (a - 0.012) * 0.03)) ** 2));
};
