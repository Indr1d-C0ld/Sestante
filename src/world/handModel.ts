import { ball, between, clamp01, cross, dot, ease, egg, fold, grow, limb, meet, melt, noise, plane, plus, sculpt, span, sub, unit, within, TILE, type Field, type Solid, type V } from "./sculpt.ts";

/**
 * A hand by its bones: where the joints are says everything else. Lengths are those of an adult hand 19 cm long.
 * Fingers run knuckle, middle joint, last joint, tip; the thumb base, knuckle, joint, tip.
 */
export type HandShape = { fingers: [V, V, V, V][]; thumb: [V, V, V, V]; wrist: V; elbow: V; /** Which way the back of the hand looks. */ dorsal: V };

export type HandLook = {
  gloved?: boolean;
  /** Where the sleeve begins, metres from the wrist towards the elbow; null for none. */
  sleeve?: number | null;
  /** Cells for skin, glove and cloth. */
  steps?: [number, number, number];
  /** How the thumb's tip moves when it presses. */
  press?: V;
};

const FINGER_R = [0.0091, 0.0095, 0.009, 0.008];
const BONES = [[0.043, 0.026, 0.0225], [0.047, 0.03, 0.0235], [0.043, 0.028, 0.0235], [0.034, 0.0205, 0.021]] as const;

/** Joints of a finger folded by three angles, degrees, counted from the straight finger. */
export function folded(i: number, knuckle: V, distal: V, dorsal: V, turns: [number, number, number]): [V, V, V, V] {
  const out: V[] = [knuckle];
  let angle = 0;
  turns.forEach((t, k) => {
    angle += (t * Math.PI) / 180;
    const d = plus([distal[0] * Math.cos(angle), distal[1] * Math.cos(angle), distal[2] * Math.cos(angle)], dorsal, -Math.sin(angle));
    out.push(plus(out[k]!, d, BONES[i]![k]!));
  });
  return out as [V, V, V, V];
}

/** The four knuckles of a hand whose wrist, direction and thumb side are known. */
export const knuckles = (wrist: V, distal: V, radial: V, dorsal: V): V[] =>
  [[0.0275, 0.086, 0.002], [0.009, 0.0895, 0.004], [-0.0095, 0.0845, 0.0025], [-0.0265, 0.0765, -0.0025]].map(([r, d, o]) => plus(plus(plus(wrist, distal, d!), radial, r!), dorsal, o!));

type Digit = { root: Field; rest: Field; whole: Field; r: number; joints: V[]; nail: { at: V; along: V; across: V; out: V; la: number; lb: number } };

function digit(joints: V[], r: number, dorsal: V, thumb: boolean): Digit {
  const [a, b, c, tip] = joints as [V, V, V, V];
  const end = unit(sub(tip, c));
  const outward = (p: V, q: V, s: V, along: V): V => {
    const bend = sub(q, between(p, s, 0.5));
    const raw = plus([dorsal[0] * 0.003, dorsal[1] * 0.003, dorsal[2] * 0.003], bend);
    return unit(plus(raw, along, -dot(raw, along)));
  };
  const first = unit(sub(b, a));
  const mid = unit(sub(c, b));
  const o1 = outward(a, b, c, first);
  const o2 = outward(a, b, c, mid);
  const o3 = thumb ? unit(plus(dorsal, end, -dot(dorsal, end))) : outward(b, c, tip, end);
  const last = plus(tip, end, -r * 0.74);
  const centre = between(between(a, tip, 0.5), b, 0.3);
  const size = Math.max(...joints.map((p) => span(sub(p, centre)))) + r * 1.4;
  const s3 = unit(cross(end, o3));
  // Flesh hangs on the palm side of each bone, and thins at the joints.
  const root = grow(0.005, limb(a, b, r * 1.13, r * 0.99), limb(plus(between(a, b, 0.3), o1, -0.0024), plus(between(a, b, 0.72), o1, -0.0022), r * 0.99, r * 0.95));
  const rest = grow(
    0.0045,
    limb(b, c, r * 0.985, r * 0.905),
    ball(plus(b, unit(plus(o1, o2)), 0.0006), r * 0.97),
    limb(plus(between(b, c, 0.25), o2, -0.0014), plus(between(b, c, 0.75), o2, -0.0012), r * 0.93, r * 0.9),
    limb(c, last, r * 0.9, r * 0.77, 0.94, o3),
    limb(plus(between(c, last, 0.35), o3, -r * 0.13), plus(between(c, last, 0.8), o3, -r * 0.13), r * 0.84, r * 0.8),
  );
  const nail = { at: plus(between(c, tip, thumb ? 0.66 : 0.64), o3, r * 0.6), along: end, across: s3, out: o3, la: r * 0.68, lb: r * 0.62 };
  const folds: [V, V, V, number][] = [[b, unit(plus(first, mid)), unit(plus(o1, o2)), 1], [c, unit(plus(mid, end)), unit(plus(o2, o3)), 0.7]];
  const lined: Field = (x, y, z) => {
    let d = rest(x, y, z);
    if (d > 0.004 || d < -0.004) return d;
    // Wrinkles across the back of the joints, and the single deep line on the palm side.
    for (const [p, along, out, deep] of folds) {
      const q: V = [x - p[0], y - p[1], z - p[2]];
      const s = dot(q, along);
      if (Math.abs(s) > 0.007) continue;
      const back = dot(q, out) > 0;
      const line = back ? Math.exp(-(((Math.abs(s) - 0.0026) / 0.0008) ** 2)) + Math.exp(-((s / 0.0008) ** 2)) : 1.3 * Math.exp(-((s / 0.0009) ** 2));
      d += line * 0.00034 * deep;
    }
    const q: V = [x - nail.at[0], y - nail.at[1], z - nail.at[2]];
    const c0 = dot(q, nail.out);
    if (c0 > -r * 0.5) {
      const e = nailShape(nail, q);
      d -= 0.0005 * (1 - ease(0.84, 1, e));
      d += 0.0007 * Math.exp(-(((e - 1.12) / 0.11) ** 2));
    }
    return d;
  };
  const near = within(centre, size, lined, 0.02);
  const rooted = within(centre, size, root, 0.02);
  return { root: rooted, rest: near, whole: (x, y, z) => melt(rooted(x, y, z), near(x, y, z), 0.0035), r, joints, nail };
}

const nailShape = (n: Digit["nail"], q: V) => {
  // Rounded towards the cuticle, squarer at the free edge.
  const a = dot(q, n.along) / n.la;
  const b = dot(q, n.across) / n.lb;
  const p = a < 0 ? 2.4 : 4;
  return (Math.abs(a) ** p + Math.abs(b) ** p) ** (1 / p);
};

export type HandParts = { skin: Solid; glove?: Solid; sleeve?: Solid };

export function carveHand(shape: HandShape, look: HandLook = {}): HandParts {
  const { gloved = true, sleeve = 0.047, press = [0, 0, 0.005] } = look;
  const [fine, middle, coarse] = look.steps ?? [0.0018, 0.002, 0.0044];
  const { wrist: w, dorsal: D, elbow } = shape;
  const M = shape.fingers.map((f) => f[0]);
  const mean = between(between(M[0]!, M[3]!, 0.5), between(M[1]!, M[2]!, 0.5), 0.5);
  const Y = unit(sub(mean, w));
  const across = sub(M[0]!, M[3]!);
  const X = unit(plus(across, Y, -dot(across, Y)));
  const Z = unit(plus(plus(D, Y, -dot(D, Y)), X, -dot(D, X)));
  const arm = unit(sub(elbow, w));
  const at = (r: number, d: number, o: number): V => plus(plus(plus(w, X, r), Y, d), Z, o);
  const digits = shape.fingers.map((f, i) => digit(f, FINGER_R[i]!, D, false));
  // The thumb's nail looks away from the palm it closes against: half to the side, half to the back.
  const thumbOut = unit(plus(plus(X, Z, 0.75), Y, 0.1));
  const thumb = digit(shape.thumb, 0.0106, thumbOut, true);
  const [t0, t1] = shape.thumb;

  const palmCentre = between(w, mean, 0.55);
  const bones = M.map((m, i) => limb(at(0.0155 - i * 0.0103, 0.006, 0.0015), plus(plus(m, Y, -0.003), Z, -0.0045), 0.0128, 0.0116));
  const palm = within(
    palmCentre, 0.066,
    grow(
      0.012,
      ...bones,
      limb(at(0.014, 0.012, -0.0095), plus(between(t0, t1, 0.75), Z, -0.002), 0.0152, 0.0132),
      limb(at(-0.018, 0.012, -0.0085), plus(plus(M[3]!, Y, -0.022), Z, -0.0095), 0.0142, 0.0122),
      limb(plus(plus(M[0]!, Y, -0.01), Z, -0.0095), plus(plus(M[3]!, Y, -0.008), Z, -0.0085), 0.0086, 0.0082),
      limb(plus(plus(M[0]!, Y, 0.007), Z, -0.0055), plus(plus(M[3]!, Y, 0.007), Z, -0.0045), 0.0062, 0.0056),
    ),
  );
  const forearm = grow(0.02, limb(plus(w, Y, 0.012), plus(w, arm, 0.045), 0.0268, 0.0262, 0.72, Z), limb(plus(w, arm, 0.045), plus(w, arm, 0.17), 0.0262, 0.041, 0.86, Z));
  const tendons = M.map((m, i) => limb(plus(plus(m, Z, 0.0068), Y, -0.004), at(0.006 - i * 0.004, 0.016, 0.0125), 0.0026, 0.0022));
  const knuckle = M.map((m) => ball(plus(m, Z, 0.0022), 0.0088));
  const hand: Field = (x, y, z) => {
    let p = melt(palm(x, y, z), forearm(x, y, z), 0.016);
    for (const t of tendons) p = melt(p, t(x, y, z), 0.006);
    let d = Infinity;
    digits.forEach((g, i) => {
      let q = melt(p, g.root(x, y, z), 0.011);
      q = melt(q, knuckle[i]!(x, y, z), 0.006);
      d = i === 0 ? q : melt(d, q, 0.0014);
    });
    d = melt(d, melt(p, thumb.root(x, y, z), 0.015), 0.0016);
    for (const g of digits) d = melt(d, g.rest(x, y, z), 0.0018);
    return melt(d, thumb.rest(x, y, z), 0.0018);
  };

  const all = [...digits, thumb];
  const blush = (x: number, y: number, z: number, c: V) => {
    const mottled = noise(x * 90, y * 90, z * 90) * 0.1 + noise(x * 260, y * 260, z * 260) * 0.05 + 0.93;
    c[0] = mottled;
    c[1] = mottled;
    c[2] = mottled;
    let red = 0;
    for (const g of all) {
      const tip = g.joints[3]!;
      red = Math.max(red, 1 - ease(0.004, 0.017, Math.hypot(x - tip[0], y - tip[1], z - tip[2])));
      for (const j of [g.joints[1]!, g.joints[2]!]) red = Math.max(red, 0.62 * (1 - ease(0.005, 0.014, Math.hypot(x - j[0], y - j[1], z - j[2]))));
    }
    c[1] *= 1 - 0.17 * red;
    c[2] *= 1 - 0.2 * red;
    for (const g of all) {
      const q: V = [x - g.nail.at[0], y - g.nail.at[1], z - g.nail.at[2]];
      if (dot(q, g.nail.out) < -g.r * 0.5 || Math.abs(q[0]) + Math.abs(q[1]) + Math.abs(q[2]) > 0.03) continue;
      const e = nailShape(g.nail, q);
      const on = 1 - ease(0.88, 1.02, e);
      if (on <= 0) continue;
      const free = ease(0.7, 0.86, dot(q, g.nail.along) / g.nail.la);
      c[0] += (1.12 + free * 0.1 - c[0]) * on;
      c[1] += (0.98 + free * 0.24 - c[1]) * on;
      c[2] += (0.98 + free * 0.24 - c[2]) * on;
    }
  };
  const lifted = (x: number, y: number, z: number, out: V) => {
    const [, a, b, tip] = shape.thumb;
    const s = sub(tip, a);
    const t = clamp01(dot([x - a[0], y - a[1], z - a[2]], s) / dot(s, s));
    const bone = t < 0.5 ? limb(a, b, 0, 0) : limb(b, tip, 0, 0);
    const k = t * t * (1 - ease(0.012, 0.02, Math.min(bone(x, y, z), limb(b, tip, 0, 0)(x, y, z))));
    out[0] = press[0] * k;
    out[1] = press[1] * k;
    out[2] = press[2] * k;
  };

  const points = [...shape.fingers.flat(), ...shape.thumb, w];
  const box = (extra: V[], pad: number): { min: V; max: V } => {
    const list = [...points, ...extra];
    const pick = (f: (...v: number[]) => number, s: number) => [0, 1, 2].map((a) => f(...list.map((p) => p[a]!)) + s * pad) as V;
    return { min: pick(Math.min, -1), max: pick(Math.max, 1) };
  };
  const parts: Partial<HandParts> = {};

  if (!gloved) {
    // The bare arm ends just inside the sleeve: cloth and skin of the same thickness would show through each other.
    const bare = sleeve === null ? 0.19 : sleeve + 0.02;
    const stop = plane(plus(w, arm, bare), arm);
    parts.skin = sculpt((x, y, z) => Math.max(hand(x, y, z), stop(x, y, z)), { ...box([plus(w, arm, bare)], 0.03), step: fine * 1.1, tile: TILE.skin, ao: 0.009, paint: blush, moved: lifted });
  } else {
    // The glove leaves the fingers bare from the middle joint: one cannot work a small instrument through leather.
    const thick = 0.0015;
    const hems = all.map((g) => {
      const [a, b] = [g.joints[0]!, g.joints[1]!];
      const along = unit(sub(b, a));
      return { g, cut: plane(between(a, b, g === thumb ? 0.86 : 0.74), along) };
    });
    const guard = grow(0.002, ...M.map((m, i) => limb(plus(plus(m, Z, 0.0095), Y, -0.0085), plus(plus(m, Z, 0.0095), Y, 0.001), 0.0074 - (i === 3 ? 0.0008 : 0), 0.0068 - (i === 3 ? 0.0008 : 0))));
    const cuffEnd = plane(plus(w, arm, 0.036), arm);
    const strap = plane(plus(w, arm, 0.014), arm);
    // The strap goes round the wrist only: the root of a thumb held wide stays out of it.
    const pulse = limb(plus(w, Y, 0.02), plus(w, arm, 0.05), 0.033, 0.033);
    const strapped: Field = (x, y, z) => Math.max(Math.abs(strap(x, y, z)), 0.0095 + pulse(x, y, z) * 0.5);
    const seams = [0, 1, 2].map((i) => limb(plus(between(M[i]!, M[i + 1]!, 0.5), Z, 0.011), plus(at(0.008 - i * 0.008, 0.022, 0), Z, 0.014), 0, 0));
    const glove: Field = (x, y, z) => {
      const p = melt(palm(x, y, z), forearm(x, y, z), 0.016) - thick;
      let d = p;
      hems.forEach(({ g, cut }, i) => {
        const end = cut(x, y, z);
        const hem = ease(-0.0042, -0.003, end) * 0.0006;
        const root = Math.max(g.root(x, y, z) - thick - hem, end);
        let q = melt(p, root, i === 4 ? 0.015 : 0.011);
        if (i < 4) q = melt(q, knuckle[i]!(x, y, z) - thick, 0.006);
        d = i === 0 ? q : melt(d, q, 0.0014);
      });
      if (d > 0.006 || d < -0.006) return Math.max(d, cuffEnd(x, y, z));
      const s = strapped(x, y, z);
      d -= 0.0017 * (1 - ease(0.0098, 0.0112, s));
      d -= 0.0016 * (1 - ease(-0.0012, 0.0014, guard(x, y, z)));
      for (const seam of seams) d += 0.0009 * Math.exp(-((Math.max(0, seam(x, y, z) - 0.001) / 0.0011) ** 2));
      // Leather gathers where the hand folds.
      const slack = 1 - ease(0.03, 0.075, Math.hypot(x - palmCentre[0], y - palmCentre[1], z - palmCentre[2]));
      d += (1 - fold(x * 60 + 5, y * 60, z * 60)) * 0.0011 * (0.35 + slack);
      return meet(d, cuffEnd(x, y, z), 0.0015);
    };
    parts.glove = sculpt(glove, {
      ...box([plus(w, arm, 0.036)], 0.034), step: middle, tile: TILE.leather, ao: 0.009, moved: lifted,
      paint: (x, y, z, c) => {
        const worn = 0.84 + noise(x * 70, y * 70, z * 70) * 0.32;
        // Straps and hems are of darker hide. Their edges are drawn over a cell, or they would come out as teeth.
        let dark = 1 - ease(0.0092, 0.0118, strapped(x, y, z));
        dark = Math.max(dark, 1 - ease(-0.0008, 0.0016, guard(x, y, z)));
        for (const { g, cut } of hems) dark = Math.max(dark, 0.75 * ease(-0.0052, -0.0032, cut(x, y, z)) * (1 - ease(0.003, 0.005, g.root(x, y, z))));
        c[0] = c[1] = c[2] = worn * (1 - 0.6 * dark);
      },
    });
    const inside = plane(plus(w, arm, 0.024), [-arm[0], -arm[1], -arm[2]]);
    const stop = plane(plus(w, arm, 0.1), arm);
    const skin: Field = (x, y, z) => {
      let d = Math.max(forearm(x, y, z), inside(x, y, z), stop(x, y, z));
      hems.forEach(({ g, cut }) => {
        d = melt(d, melt(Math.max(g.root(x, y, z), -cut(x, y, z) - 0.006), g.rest(x, y, z), 0.0035), 0.0008);
      });
      return d;
    };
    parts.skin = sculpt(skin, { ...box([plus(w, arm, 0.1)], 0.03), step: fine, tile: TILE.skin, ao: 0.007, paint: blush, moved: lifted });
  }

  if (sleeve !== null) parts.sleeve = sculpt(...sleeveField(w, elbow, arm, sleeve, coarse));
  return parts as HandParts;
}

/** A shirt sleeve: a plain cuff with its button, and cloth that gathers above it. */
function sleeveField(w: V, elbow: V, arm: V, from: number, step: number): Parameters<typeof sculpt> {
  const start = plus(w, arm, from);
  const length = span(sub(elbow, w)) - from + 0.03;
  const end = plus(start, arm, length);
  const cuff = 0.042;
  const tube = limb(start, end, 0.0345, 0.0345 + length * 0.062);
  const mouth = plane(start, [-arm[0], -arm[1], -arm[2]]);
  const hollow = limb(plus(start, arm, -0.02), plus(start, arm, 0.012), 0.0308, 0.029);
  const side = unit(cross(arm, [0.3, 0.8, 0.5]));
  const up = cross(side, arm);
  const field: Field = (x, y, z) => {
    let d = tube(x, y, z);
    if (d < 0.02 && d > -0.02) {
      const q: V = [x - start[0], y - start[1], z - start[2]];
      const t = dot(q, arm);
      const a = dot(q, side);
      const b = dot(q, up);
      const loose = ease(cuff - 0.002, cuff + 0.03, t);
      // Folds run across the arm and slant round it; they are deepest just above the cuff, where the cloth has nowhere to go.
      const deep = 0.0042 + 0.0042 * Math.exp(-(((t - cuff - 0.03) / 0.045) ** 2));
      d += ((1 - fold(t * 23 + a * 9, a * 15, b * 15 + t * 6)) * deep - 0.0028) * loose;
      d -= 0.0012 * (1 - loose);
      d += 0.0014 * Math.exp(-(((t - cuff) / 0.0022) ** 2)) + 0.0007 * Math.exp(-(((t - 0.004) / 0.0016) ** 2)) + 0.0007 * Math.exp(-(((t - cuff + 0.006) / 0.0016) ** 2));
    }
    return meet(meet(d, mouth(x, y, z), 0.005), -hollow(x, y, z), 0.004);
  };
  const pad = 0.075;
  const lo = [0, 1, 2].map((i) => Math.min(start[i]!, end[i]!) - pad) as V;
  const hi = [0, 1, 2].map((i) => Math.max(start[i]!, end[i]!) + pad) as V;
  return [field, { min: lo, max: hi, step, tile: TILE.twill, ao: 0.022, paint: (x, y, z, c) => (c[0] = c[1] = c[2] = 0.94 + noise(x * 40, y * 40, z * 40) * 0.12) }];
}

// --- Grips: the same hand, closed on different things. The right hand, unless said.

const R = 0.0092;

/** Around something flat and upright, w wide and d deep, gripped at height y. `over`: how far the fingertips come onto its front. */
export function flatGrip(w: number, d: number, y: number, over = 0.01, round = 0): HandShape {
  const back = -d / 2 - R;
  const palm = -w / 2 - R - 0.0012;
  // A round case gives way under the lower fingers: they follow its rim.
  const edge = (fy: number) => (round ? -Math.sqrt(Math.max((round * 0.42) ** 2, round * round - fy * fy)) : -w / 2);
  const fingers = [0, 1, 2, 3].map((i): [V, V, V, V] => {
    const fy = y + 0.0305 - i * 0.0194;
    const short = i === 3 ? 0.005 : i === 1 ? -0.002 : 0;
    const rim = edge(fy);
    const left = rim - R - 0.0012;
    const pip: V = [left, fy, Math.max(back + 0.002, d / 2 - 0.03)];
    const dip: V = [left, fy + 0.002, Math.min(d / 2 - 0.001, pip[2] + 0.027)];
    const tip: V = over > 0 ? [rim + over - short, fy + 0.0015, d / 2 + R * 0.86] : [rim - R * 0.55, fy + 0.002, dip[2] + 0.019 - short];
    return [[Math.max(palm, left - 0.012) + 0.041 - short, fy - 0.013, back - 0.005], pip, dip, tip];
  });
  const x = w / 2;
  // On a dial the thumb lies along the rim: over the face it would hide the very figure one reads.
  const rim = (fy: number) => Math.sqrt(Math.max(0, round * round - fy * fy));
  // A wide case opens the hand: the wrist moves under it, or the thumb would grow out of the side of the palm.
  const wide = round ? Math.max(0, round - 0.044) : 0;
  const heel = palm + 0.104 + wide;
  const along: [V, V, V, V] = [[Math.min(x + 0.021, heel + 0.014), y - 0.05, -0.006], [rim(y - 0.016) + 0.0145, y - 0.014, 0.001], [rim(y + 0.018) + 0.0095, y + 0.019, d / 2 + 0.0045], [rim(y + 0.046) + 0.0035, y + 0.046, d / 2 + 0.0088]];
  return {
    fingers, dorsal: [0.12, 0, -1],
    wrist: [heel, y - 0.064, back + 0.006],
    elbow: [heel + 0.057, y - 0.29, back + 0.22],
    thumb: round ? along : over > 0
      ? [[x + 0.021, y - 0.05, -0.006], [x + 0.0165, y - 0.021, d / 2 - 0.002], [x + 0.0045, y + 0.003, d / 2 + 0.0115], [x - 0.021, y + 0.012, d / 2 + 0.0098]]
      : [[x + 0.02, y - 0.044, -0.006], [x + 0.0165, y - 0.012, 0.003], [x + 0.0125, y + 0.019, d / 2 + 0.002], [x + 0.0045, y + 0.044, d / 2 + 0.002]],
  };
}

/** By the right edge, as one holds a tablet: the thumb in front, the fingers spread behind. */
export function edgeGrip(w: number, d: number, y: number, reach = 1): HandShape {
  const x = w / 2;
  const back = -d / 2;
  const fingers = [0, 1, 2, 3].map((i): [V, V, V, V] => {
    const fy = y + 0.03 - i * 0.0205;
    const s = reach * (i === 3 ? 0.8 : i === 1 ? 1.07 : 1);
    return [[x + 0.014, fy - 0.014, back - 0.017], [x + 0.014 - 0.04 * s, fy + 0.001, back - 0.0145], [x + 0.014 - 0.0645 * s, fy + 0.008, back - 0.0105], [x + 0.014 - 0.086 * s, fy + 0.013, back - 0.0085]];
  });
  return {
    fingers, dorsal: [0.25, -0.05, -1], wrist: [x + 0.074, y - 0.07, back + 0.004], elbow: [x + 0.13, y - 0.29, 0.23],
    thumb: [[x + 0.044, y - 0.05, 0.001], [x + 0.025, y - 0.022, d / 2 + 0.006], [x + 0.003, y + 0.001, d / 2 + 0.0115], [x - 0.0175, y + 0.019, d / 2 + 0.0098]],
  };
}

/** Closed on a shaft of radius r along Z, the index towards −Z. `roll` turns the hand about the shaft. */
export function fistGrip(r: number, roll: number, elbow: V, z = 0, post?: V): HandShape {
  const Q = r + R;
  const c = Math.cos(roll);
  const s = Math.sin(roll);
  // On an upright handle, standing at `post`, the thumb side is up.
  const at = (x: number, y: number, zz: number): V => (post ? [post[0] + x * c - y * s, post[1] - zz, post[2] + x * s + y * c] : [x * c - y * s, x * s + y * c, z + zz]);
  const fingers = [0, 1, 2, 3].map((i): [V, V, V, V] => {
    const zz = -0.03 + i * 0.0194;
    const k = i === 3 ? 0.92 : 1;
    return [at(Q + 0.0045, -Q - 0.0035, zz * 1.02), at(-Q * 0.86 * k, -Q - 0.0025, zz), at(-Q - 0.0035, 0.0035, zz + 0.001), at(-Q * 0.42, Q * 0.86, zz + 0.002)];
  });
  return {
    fingers, dorsal: unit(sub(at(1, -0.35, 0), at(0, 0, 0))), wrist: at(0.047, 0.042, 0.016), elbow,
    thumb: [at(0.038, 0.027, -0.016), at(0.019, Q + 0.009, -0.037), at(-0.009, Q + 0.0065, -0.0455), at(-0.03, Q * 0.5, -0.0455)],
  };
}

/**
 * Over the top of a barrel along Z, too thick to be closed on: forearm from below, thumb underneath, index towards the
 * eye. This is how one holds a pair of binoculars.
 */
export function overGrip(r: number, x: number, z: number, elbow: V): HandShape {
  const Q = r + R;
  const on = (deg: number, out: number, zz: number): V => [x + Math.cos((deg * Math.PI) / 180) * (Q + out), Math.sin((deg * Math.PI) / 180) * (Q + out), z + zz];
  const step = (l: number) => (2 * Math.asin(Math.min(1, l / 2 / Q)) * 180) / Math.PI;
  const fingers = [0, 1, 2, 3].map((i): [V, V, V, V] => {
    const zz = 0.03 - i * 0.0198;
    const [a, b, c] = BONES[i]!;
    const start = -14 + (i === 3 ? 5 : i === 1 ? -2 : 0);
    const [p, q, t] = [start + step(a), start + step(a) + step(b), start + step(a) + step(b) + step(c)];
    return [on(start, 0.0045, zz * 1.03), on(p, 0.002, zz), on(q, 0.0004, zz), on(t, -0.0006, zz)];
  });
  return {
    fingers, elbow, dorsal: [1, -0.1, 0], wrist: [x + Q + 0.003, -0.09, z + 0.012],
    thumb: [[x + Q + 0.006, -0.076, z + 0.014], [x + Q * 0.93, -Q * 0.92 - 0.014, z + 0.036], [x + Q * 0.3, -Q - 0.006, z + 0.042], on(-118, -0.001, 0.043)],
  };
}

function open(wrist: V, distal: V, radial: V, dorsal: V, turns: [number, number, number][]): [V, V, V, V][] {
  return knuckles(wrist, distal, radial, dorsal).map((m, i) => folded(i, m, unit(plus(distal, radial, [0.05, 0.01, -0.03, -0.08][i]!)), dorsal, turns[i]!));
}
const place = (w: V, distal: V, radial: V, dorsal: V, list: V[]) => list.map(([r, d, o]) => plus(plus(plus(w, radial, r), distal, d), dorsal, o)) as [V, V, V, V];

/** The index points along −Z, the others are closed under the thumb. */
export function pointGrip(): HandShape {
  const w: V = [0.004, -0.006, 0.05];
  const distal: V = [0, 0, -1];
  const radial = unit([-0.72, 0.69, 0]);
  const dorsal = unit([0.69, 0.72, 0]);
  return {
    fingers: open(w, distal, radial, dorsal, [[3, 7, 5], [76, 96, 52], [80, 96, 52], [82, 94, 50]]), dorsal, wrist: w, elbow: [0.062, -0.17, 0.31],
    thumb: place(w, distal, radial, dorsal, [[0.026, 0.02, -0.01], [0.037, 0.05, -0.027], [0.028, 0.078, -0.049], [0.006, 0.092, -0.061]]),
  };
}

/** The left arm across the view, half closed, its wrist under the origin with the back towards +Z. */
export function watchArm(): HandShape {
  const w: V = [0.038, 0, -0.028];
  const distal = unit([1, 0.03, -0.06]);
  const radial = unit([0.07, -1, 0]);
  const dorsal = unit([0.05, 0, 1]);
  return {
    fingers: open(w, distal, radial, dorsal, [[34, 52, 30], [40, 56, 32], [45, 58, 34], [48, 58, 34]]), dorsal, wrist: w, elbow: [-0.27, 0, -0.034],
    thumb: place(w, distal, radial, dorsal, [[0.026, 0.02, -0.009], [0.041, 0.05, -0.022], [0.041, 0.079, -0.036], [0.03, 0.103, -0.046]]),
  };
}

/** Hanging at the side, half open: the wrist at the origin, fingers down, the palm towards −X, forward −Z. */
export function restingHand(): HandShape {
  const w: V = [0, 0, 0];
  const distal = unit([-0.03, -1, -0.06]);
  const radial = unit([-0.18, 0, -1]);
  const dorsal = unit([1, 0, -0.18]);
  return {
    fingers: open(w, distal, radial, dorsal, [[16, 30, 18], [20, 36, 22], [24, 40, 24], [28, 42, 26]]), dorsal, wrist: w, elbow: [0, 0.25, 0],
    thumb: place(w, distal, radial, dorsal, [[0.025, 0.02, -0.008], [0.04, 0.05, -0.018], [0.041, 0.079, -0.026], [0.034, 0.104, -0.032]]),
  };
}
