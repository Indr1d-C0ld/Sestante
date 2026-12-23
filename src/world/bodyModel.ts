import { EYES, headParts } from "./headModel.ts";
import { ball, between, brick, clamp01, dot, ease, egg, fold, grow, landing, limb, meet, melt, mix, noise, plane, plus, sculpt, sub, unit, within, type Field, type Solid, TILE, type V } from "./sculpt.ts";

/**
 * The explorer, 1.75 m tall in this space, feet on y = 0, facing −Z; the figure is scaled to its owner afterwards.
 * Bones carry the cloth; what does not bend (head, hands, boots, pack) hangs whole from one of them.
 */
export const REF = 1.75;

export type Rig = { hip: V; spine: V; chest: V; head: V; legX: number; knee: number; ankle: V; shoulder: V; elbow: V; wrist: V; spread: number };

/** Joints for a body with these shoulders (half breadth, at 1.75 m). Right side; the left mirrors it. */
export function rigOf(half: number): Rig {
  const spread = 0.3;
  const shoulder: V = [half - 0.046, 1.404, 0.012];
  const down: V = [Math.sin(spread), -Math.cos(spread), 0];
  const elbow = plus(shoulder, down, 0.288);
  return { hip: [0, 0.93, 0], spine: [0, 1.04, 0.005], chest: [0, 1.2, 0.01], head: [0, 1.515, 0.014], legX: 0.092, knee: 0.49, ankle: [0.098, 0.1, 0.026], shoulder, elbow, wrist: plus(elbow, down, 0.252), spread };
}

/** In the order the skeleton lists them. */
export const BONE = { hips: 0, spine: 1, chest: 2, thighL: 3, thighR: 4, shinL: 5, shinR: 6, armL: 7, armR: 8, foreL: 9, foreR: 10 } as const;

export type BodyPart = "shirt" | "collar" | "trousers" | "belt" | "straps" | "boot" | "sole" | "head" | "features" | "hair" | "scarf" | "pack" | "roll";

/** Where small things are sewn or screwed: buttons, buckles, the lace of a boot. */
export type Marks = { buttons: V[]; buckle: V; clasps: V[]; laces: V[][]; eyes: V[]; bottle: V; coil: V };

/** A crease drawn by its phase: rounded backs, a narrow valley each half turn. */
const crease = (phase: number) => (1 - Math.abs(Math.sin(phase))) ** 2;
const bell = (v: number, width: number) => Math.exp(-((v / width) ** 2));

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
    egg([0, 1.3, 0.012], [half * 0.71, 0.185, deep]),
    limb([0, 1.05, 0.008], [0, 1.24, 0.01], 0.142 * b, half * 0.63, 0.76, [0, 0, 1]),
    ...[-1, 1].flatMap((s) => [
      limb([s * 0.026, 1.492, 0.03], [s * (half - 0.07), 1.415, 0.014], 0.036, 0.044),
      egg([s * 0.076, 1.355, deep * 0.72], [0.074, 0.095, 0.036]),
      egg([s * 0.068, 1.335, -deep * 0.62], [0.072, 0.06, 0.04]),
    ]),
  );
  const forearm = unit(sub(rig.wrist, rig.elbow));
  const sleeveOf = (s: number): Field => {
    const m = (v: V): V => (s < 0 ? flank(v) : v);
    return within(m(rig.elbow), 0.36, grow(0.02, limb(m(rig.shoulder), m(rig.elbow), 0.0535 * b, 0.0465 * b), limb(m(rig.elbow), m(between(rig.elbow, rig.wrist, 0.97)), 0.0465 * b, 0.0385), egg(m(plus(rig.elbow, forearm, 0.06)), [0.047 * b, 0.075, 0.046 * b])), 0.04);
  };
  const sleeves = [sleeveOf(-1), sleeveOf(1)];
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
      const p: V = [ax - rig.shoulder[0], y - rig.shoulder[1], z - rig.shoulder[2]];
      const t = dot(p, upper);
      const onArm = ease(-0.02, 0.02, body - arm) * ease(0.015, 0.07, t);
      const cuff = ease(0.488, 0.482, t);
      const wander = noise(x * 13 + 7, y * 13, z * 13);
      let run = 0;
      if (onArm > 0) {
        // Cloth on a tube creases in spirals; it bunches at the elbow and where the cuff stops it.
        const round = Math.atan2(p[0] * upper[1] * -1 + p[1] * upper[0], p[2]);
        const bend = bell(t - 0.288, 0.05);
        const stop = bell(t - 0.455, 0.035);
        const often = ease(0.32, 0.72, noise(x * 11, y * 8 + 3, z * 11));
        run += onArm * cuff * (crease((Math.PI * t) / 0.085 + round * 2 + wander * 4.5) * (0.0006 + 0.0042 * often) + crease((Math.PI * t) / 0.041 - round + wander * 4.6) * often * (0.0052 * bend + 0.003 * stop) + crease((Math.PI * t) / 0.03 + wander * 3) * 0.004 * bell(t - 0.288, 0.035) * ease(0.012, -0.03, z));
      }
      if (onArm < 1) {
        const off = 1 - onArm;
        // Pulled from the armpit across chest and back, and gathered where the belt takes it in.
        const [ox, oy] = [half - 0.058 - ax, y - 1.345];
        const far = Math.hypot(ox, oy);
        run += off * crease(Math.atan2(oy, ox) * 4.2 + wander * 2.6) * 0.0058 * bell(far - 0.06, 0.055) * ease(0.012, 0.05, far);
        run += off * crease(Math.atan2(x, z) * 9 + wander * 3.4 + y * 9) * 0.0085 * bell(y - 1.1, 0.055) * (0.35 + 0.65 * ease(0.3, 0.65, noise(x * 11, 3, z * 11)));
        run += off * (1 - fold(x * 6 + y * 5, y * 3.4, z * 7)) * 0.0042;
      }
      d += run - 0.0012;
      // The cloth hangs over the belt it is tucked in.
      d -= 0.009 * bell(y - 1.075, 0.017) * (1 - onArm);
      d -= 0.0028 * (1 - cuff) * onArm;
      d += 0.0028 * bell(t - 0.485, 0.004) * onArm;
      // The seam that joins the sleeve to the yoke.
      d += 0.0022 * bell(t - 0.022, 0.004) * bell(Math.max(0, 0.02 - (body - arm)), 0.03) * ease(1.36, 1.4, y);
      if (onArm < 0.5) {
        if (z < 0) {
          d -= 0.0028 * patch(x, y, 0, 1.28, 0.0165, 0.24);
          // Chest pockets, each with a flap.
          d -= 0.0034 * patch(ax, y, 0.074, 1.292, 0.04, 0.05) + 0.003 * patch(ax, y, 0.074, 1.326 - Math.max(0, 0.012 - Math.abs(ax - 0.074) * 0.4), 0.042, 0.02) - 0.0022 * rim(ax, y, 0.074, 1.292, 0.043, 0.054);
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
  boneFields[BONE.chest] = grow(0.04, limb([0, 1.24, 0], [0, 1.42, 0.01], 0.13 * b, 0.1), limb([0, 1.4, 0.01], [half - 0.07, 1.412, 0.01], 0.06, 0.05), limb([0, 1.4, 0.01], [0.07 - half, 1.412, 0.01], 0.06, 0.05));
  side((s) => limb([s * rig.legX, 0.86, 0], [s * 0.095, 0.52, 0], 0.09 * b, 0.062), BONE.thighL, BONE.thighR);
  side((s) => limb([s * 0.095, 0.46, 0], [s * 0.098, 0.12, 0.02], 0.062, 0.05), BONE.shinL, BONE.shinR);
  side((s) => { const m = (v: V): V => (s < 0 ? flank(v) : v); return limb(m(plus(rig.shoulder, upper, 0.02)), m(plus(rig.elbow, upper, -0.02)), 0.055, 0.05); }, BONE.armL, BONE.armR);
  side((s) => { const m = (v: V): V => (s < 0 ? flank(v) : v); return limb(m(plus(rig.elbow, forearm, 0.02)), m(rig.wrist), 0.05, 0.04); }, BONE.foreL, BONE.foreR);

  const worn = (k: number) => (x: number, y: number, z: number, c: V) => (c[0] = c[1] = c[2] = 1 - k / 2 + noise(x * 14, y * 14, z * 14) * k * 0.6 + noise(x * 45, y * 45, z * 45) * k * 0.4);
  // Below the armpit the cloth of the trunk goes with the trunk and that of a sleeve with its arm, however close they hang.
  let seen: V = [9, 9, 9];
  let onTrunk = 0;
  const parted = boneFields.map((f, i): Field => {
    if (i !== BONE.hips && i !== BONE.spine && i !== BONE.chest && i !== BONE.armL && i !== BONE.armR && i !== BONE.foreL && i !== BONE.foreR) return f;
    const core = i === BONE.hips || i === BONE.spine || i === BONE.chest;
    return (x, y, z) => {
      const low = ease(1.36, 1.29, y);
      if (!low) return f(x, y, z);
      if (seen[0] !== x || seen[1] !== y || seen[2] !== z) {
        seen = [x, y, z];
        onTrunk = ease(-0.01, 0.01, Math.min(sleeves[0]!(x, y, z), sleeves[1]!(x, y, z)) - trunk(x, y, z));
      }
      return f(x, y, z) + 0.2 * low * (core ? 1 - onTrunk : onTrunk);
    };
  });
  const shirt = () => sculpt(shirtField, {
    min: [-hipBox, 0.82, -0.22 * b], max: [hipBox, 1.56, 0.22 * b], step: 0.0078, tile: TILE.twill * 1.4, ao: 0.05, bones: parted, joint: 0.024,
    paint: (x, y, z, c) => {
      worn(0.16)(x, y, z, c);
      // Sweat and dust: darker under the arms, paler on the shoulders.
      const pit = Math.exp(-(((Math.abs(x) - half + 0.05) / 0.04) ** 2) - ((y - 1.305) / 0.05) ** 2) * 0.16;
      const sun = ease(1.37, 1.44, y) * 0.07;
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
    const flap = meet(Math.max(Math.abs(over) - 0.0036, h - 1.546, 1.395 - y), r - 0.099 - point * 0.036, 0.006);
    const stand = Math.max(Math.abs(r - 0.0645) - 0.0032, 1.46 - h, h - 1.541);
    const gap = z < 0.02 ? 0.01 + Math.max(0, h - 1.462) * 0.5 - ax : -1;
    return meet(melt(flap, stand, 0.006), gap, 0.007);
  };
  const collar = () => sculpt(collarField, { min: [-0.15, 1.37, -0.16], max: [0.15, 1.58, 0.15], step: 0.0037, tile: TILE.twill * 1.4, ao: 0.014, paint: worn(0.14) });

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
      const wander = noise(x * 12 + (x < 0 ? 9 : 0), y * 12, z * 12);
      const around = Math.atan2(ax - 0.097, z - 0.012);
      const leg = ease(0.86, 0.78, y);
      // Drawn from the fork over the thighs; bunched behind the knee; stacked on the boot.
      const [ox, oy] = [ax - 0.018, y - 0.862];
      let run = crease(Math.atan2(oy, ox) * 4.4 + wander * 2.4) * 0.0046 * bell(Math.hypot(ox, oy) - 0.075, 0.05) * ease(0.025, 0.065, Math.hypot(ox, oy)) * (z < 0.03 ? 1 : 0.6);
      run += leg * crease((Math.PI * y) / 0.036 + around + wander * 2.8) * 0.0072 * bell(y - 0.495, 0.045) * ease(-0.02, 0.05, z);
      run += crease((Math.PI * y) / 0.05 - around + wander * 5) * 0.0092 * bell(y - 0.215, 0.045) * (0.35 + 0.65 * ease(0.3, 0.65, noise(x * 13, y * 8, z * 13)));
      run += leg * crease((Math.PI * y) / 0.11 + around * 2 + wander * 3) * 0.0042 * ease(0.3, 0.7, noise(x * 5, y * 6 + 2, z * 5));
      run += (1 - fold(x * 6, y * 5 + ax * 6, z * 6)) * 0.0036;
      d += run - 0.0016 - 0.003 * bell(y - 0.5, 0.05) * ease(0, -0.04, z);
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
    min: [-0.24 * b, 0.1, -0.2 * b], max: [0.24 * b, 1.07, 0.21 * b], step: 0.0084, tile: TILE.twill * 1.6, ao: 0.05, bones: boneFields, joint: 0.022,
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
  // Each shoulder strap comes over from the pack, runs down the chest and turns under the arm; a webbing takes it back to the foot of the pack.
  const ribs: Field = (x, y, z) => trunk(x, y, z) - 0.006;
  const bearing: Field = (x, y, z) => { const k = ease(1.27, 1.34, y); return k <= 0 ? ribs(x, y, z) : k >= 1 ? shirtSkin(x, y, z) : mix(ribs(x, y, z), shirtSkin(x, y, z), k); };
  const about = (a: number, y: number) => landing(ribs, [0.42 * Math.cos(a), y, -0.42 * Math.sin(a)], [-Math.cos(a), 0, Math.sin(a)]);
  const stations: [V, number, number][] = [
    [[0.082, 1.44, 0.135 + push], 0.021, 0.013],
    [landing(shirtSkin, [0.088, 1.7, 0.062], [0, -1, 0]), 0.0225, 0.0135],
    [landing(shirtSkin, [0.094, 1.7, 0.012], [0, -1, 0]), 0.023, 0.0135],
    ...([[0.0985, 1.415], [0.1015, 1.36], [0.107, 1.305], [0.117, 1.25]] as const).map(([x, y]): [V, number, number] => [landing(ribs, [x, y, -0.4], [0, 0, 1]), 0.0225, 0.0135]),
    [about(0.62, 1.2), 0.0215, 0.0125],
    [about(0.3, 1.174), 0.0135, 0.0095],
  ];
  // The webbing lies on the shirt as far as the back, then leaves it for the foot of the pack.
  const girth = (a: number, y: number) => {
    const [foot, out]: [V, V] = [about(a, y), [Math.cos(a), 0, -Math.sin(a)]];
    // Over the highest fold it crosses, half the ribbon's width up and down.
    let top = 0;
    for (const dy of [-0.009, 0, 0.009]) for (let t = 0; t < 0.024; t += 0.001) if (shirtField(foot[0] + out[0] * t, y + dy, foot[2] + out[2] * t) < 0) top = Math.max(top, t);
    return plus(foot, out, top + 0.0012);
  };
  const webbing: V[] = [about(0.36, 1.177), ...[0.2, 0.08, -0.04, -0.16, -0.28, -0.4, -0.52, -0.62].map((a) => girth(a, 1.154 + a * 0.062)), [0.125, 1.1, 0.165 + push]];
  // Corners cut once: leather bends, it does not turn at an angle.
  const course = stations.flatMap((p, i): [V, number, number][] => {
    const next = stations[i + 1];
    if (!next) return [p];
    const at = (t: number): [V, number, number] => [between(p[0], next[0], t), mix(p[1], next[1], t), mix(p[2], next[2], t)];
    return i === 0 ? [p, at(0.75)] : i === stations.length - 2 ? [at(0.25)] : [at(0.25), at(0.75)];
  });
  const strapField: Field = (x, y, z) => {
    const ax = Math.abs(x);
    let shoulder = Infinity;
    let inner = 0;
    let thick = 0;
    for (let i = 1; i < course.length; i++) {
      const [a, ra, ta] = course[i - 1]!;
      const [c, rc2, tc] = course[i]!;
      const d = sub(c, a);
      const k = clamp01(dot(sub([ax, y, z], a), d) / dot(d, d));
      const o = Math.hypot(ax - a[0] - d[0] * k, y - a[1] - d[1] * k, z - a[2] - d[2] * k) - mix(ra, rc2, k);
      if (o < shoulder) [shoulder, inner, thick] = [o, o, mix(ta, tc, k)];
    }
    if (shoulder < 0.03) {
      // Padded, with a bound edge.
      const pad = thick * (0.72 + 0.28 * ease(0, -0.012, inner)) + 0.0016 * bell(inner + 0.0035, 0.0022);
      shoulder = meet(bearing(ax, y, z) - pad, shoulder, 0.004);
    }
    // A flat ribbon: thin along the way out of the body, wide across its own run.
    for (let i = 1; i < webbing.length; i++) {
      const [a, c] = [webbing[i - 1]!, webbing[i]!];
      const d = sub(c, a);
      const p = sub([ax, y, z], a);
      const k = clamp01(dot(p, d) / dot(d, d));
      const r: V = [p[0] - d[0] * k, p[1] - d[1] * k, p[2] - d[2] * k];
      const away = dot(r, r);
      // From afar the plain distance will do, but it has to be told: the carver skips what it is told is far.
      if (away > 0.0009) {
        shoulder = Math.min(shoulder, Math.sqrt(away) - 0.012);
        continue;
      }
      const flat = Math.hypot(d[0], d[2]);
      const out = (r[0] * d[2] - r[2] * d[0]) / flat;
      shoulder = Math.min(shoulder, meet(Math.abs(out) - 0.0043, Math.sqrt(Math.max(0, away - out * out)) - 0.0112, 0.002));
    }
    const lid = Math.max(meet(sack(x, y, z) - 0.0042, Math.abs(ax - 0.07) - 0.0115, 0.003), 0.17 + push - z, 1.165 - y);
    const tie = Math.max(Math.abs(Math.hypot(y - rc[1], z - rc[2]) - 0.0535) - 0.0038, Math.abs(ax - 0.105) - 0.0095);
    const sternum = Math.max(meet(shirtSkin(x, y, z) - 0.0085, Math.abs(y - 1.345) - 0.0078, 0.003), z + 0.02, ax - 0.095);
    return Math.min(shoulder, lid, tie, sternum);
  };
  // Low down the webbing goes with the waist of the shirt, and with the pack where it is sewn to it.
  const pull = boneFields.map((f, i): Field => (i === BONE.spine || i === BONE.hips ? f : i === BONE.chest ? (x, y, z) => Math.min(f(x, y, z), sack(x, y, z)) : () => 9));
  const straps = () => sculpt(strapField, { min: [-0.24, 1.05, -0.21 * b], max: [0.24, 1.64, 0.345 + push], step: 0.0064, tile: TILE.leather, ao: 0.016, bones: pull, joint: 0.024, paint: worn(0.36) });

  // A kerchief rolled round the neck and tied in front.
  const tie0: V = [0, 1.4405, -0.0815];
  const tails = [-1, 1].map((s) => {
    const end = landing(shirtSkin, [s * 0.03, 1.362, -0.4], [0, 0, 1]);
    return limb(plus(tie0, [s * 0.004, -0.004, -0.004]), plus(end, [0, 0, -0.009]), 0.0085, 0.0205, 0.42, [0, 0, 1]);
  });
  const bow = grow(0.004, egg(plus(tie0, [0, 0, -0.008]), [0.0135, 0.0125, 0.0115]), egg(plus(tie0, [0.006, 0.002, -0.0125]), [0.0075, 0.0135, 0.0085]));
  const scarfField: Field = (x, y, z) => {
    const zz = z - 0.014;
    const turnAt = Math.atan2(x, -zz);
    const droop = 0.5 + 0.5 * Math.cos(turnAt);
    const rise = 1.521 - 0.068 * droop ** 1.6;
    const r = Math.hypot(x, zz * 0.92) - (0.0655 + 0.019 * droop ** 3);
    const v = y - rise;
    const wander = noise(x * 24, y * 24, z * 24);
    const ring = Math.hypot(r, v * 0.68) - 0.0132 + crease(turnAt * 3 + (v / 0.0165) * 2.2 + wander * 2) * 0.0042;
    let d = melt(ring, bow(x, y, z) + crease(x * 180 + y * 60) * 0.0012, 0.005);
    const t = tails[x < 0 ? 0 : 1]!(x, y, z) + crease((x / Math.max(0.012, (1.455 - y) * 0.42)) * 2.6 + wander) * 0.0034;
    d = melt(d, Math.max(t, 1.352 + Math.abs(Math.abs(x) - 0.03) * 0.8 - y), 0.004);
    return d;
  };
  const scarf = () => sculpt(scarfField, { min: [-0.1, 1.33, -0.165], max: [0.1, 1.56, 0.11], step: 0.0042, tile: TILE.twill, ao: 0.016, paint: worn(0.26) });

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

  const marks = (): Marks => ({
    laces, eyes: EYES,
    bottle: [0.151, 1.108, 0.205 + push], coil: [-0.166, 1.335, 0.212 + push],
    buttons: [1.345, 1.285, 1.225, 1.165, 1.11].map((y) => landing(shirtField, [0, y, -0.32], [0, 0, 1])).concat([-1, 1].map((s) => landing(shirtField, [s * 0.074, 1.318, -0.32], [0, 0, 1]))),
    buckle: landing(beltField, [0, 1.041, -0.32], [0, 0, 1]),
    clasps: [-1, 1].flatMap((s) => [landing(strapField, [s * 0.07, 1.33, 0.5 + push], [0, 0, -1]), landing(strapField, [s * 0.1065, 1.312, -0.32], [0, 0, 1])]),
  });
  return { parts: { shirt, collar, trousers, belt, straps, boot, sole, ...headParts, scarf, pack, roll }, marks };
}
