import { ball, clamp01, ease, egg, grow, landing, limb, meet, melt, mix, noise, sculpt, TILE, type Field, type Solid, type V } from "./sculpt.ts";
import { blades, chance, comb, join, slopeOf, type Blade } from "./strands.ts";

/**
 * The head of the explorer, in the space of the body (1.75 m, facing −Z). Its measures are those of an adult head seen in
 * tables of anthropometry: 225 mm from chin to crown, 152 wide, 192 long, 135 across the cheekbones, 63 between the pupils.
 */
export const CROWN = 1.75;
/** Radius of the ball of the eye as drawn: a little flatter than the true one, for the white to reach the corners of the lids. */
export const EYE = 0.0142;
export const EYES: V[] = [-1, 1].map((s): V => [s * 0.0315, 1.6375, -0.0628]);

const bell = (v: number, width: number) => Math.exp(-((v / width) ** 2));

const skull = grow(0.03, egg([0, 1.672, 0.0125], [0.0762, 0.078, 0.0925]), egg([0, 1.632, 0.044], [0.0555, 0.056, 0.0545]));
const flesh = grow(
  0.016,
  skull,
  // Forehead, middle and lower face.
  egg([0, 1.682, -0.036], [0.052, 0.036, 0.0455]),
  egg([0, 1.606, -0.0285], [0.05, 0.075, 0.049]),
  egg([0, 1.5685, -0.0635], [0.0265, 0.026, 0.0235]),
  egg([0, 1.5375, -0.072], [0.0165, 0.0115, 0.0115]),
  ...[-1, 1].flatMap((s) => [
    // Jaw: down from the ear, round the angle, forward to the chin.
    limb([s * 0.051, 1.607, 0.008], [s * 0.038, 1.5695, -0.004], 0.0105, 0.009),
    limb([s * 0.038, 1.5695, -0.004], [s * 0.0125, 1.5365, -0.066], 0.009, 0.0095),
    // Cheekbone, from beside the nose to the front of the ear.
    limb([s * 0.036, 1.6125, -0.0575], [s * 0.054, 1.6185, -0.024], 0.0135, 0.0092),
    limb([s * 0.054, 1.6185, -0.024], [s * 0.0575, 1.621, 0.006], 0.0092, 0.0085),
    egg([s * 0.031, 1.5835, -0.0505], [0.0205, 0.029, 0.0215]),
    egg([s * 0.0405, 1.591, -0.02], [0.0145, 0.026, 0.026]),
    // The bone over the eye.
    limb([s * 0.012, 1.6525, -0.0745], [s * 0.046, 1.6555, -0.0565], 0.0088, 0.0082),
    limb([s * 0.048, 1.6545, -0.0535], [s * 0.052, 1.628, -0.0465], 0.0072, 0.0072),
  ]),
);
const neck = grow(
  0.018,
  limb([0, 1.44, 0.028], [0, 1.585, 0.0125], 0.0565, 0.0505, 0.96, [0, 0, 1]),
  // The two muscles from behind the ear to the collarbones, and the throat between them.
  ...[-1, 1].map((s) => limb([s * 0.0125, 1.47, -0.0265], [s * 0.0525, 1.595, 0.024], 0.0085, 0.0115)),
  ...[-1, 1].map((s) => limb([s * 0.026, 1.55, 0.038], [s * 0.075, 1.462, 0.032], 0.02, 0.024)),
  egg([0, 1.513, -0.031], [0.0105, 0.013, 0.0115]),
);
const nose = grow(
  0.0085,
  limb([0, 1.6425, -0.076], [0, 1.6085, -0.0945], 0.0044, 0.0048),
  ball([0, 1.6005, -0.0992], 0.0074),
  limb([0, 1.5945, -0.0945], [0, 1.5905, -0.086], 0.0045, 0.005),
  ...[-1, 1].flatMap((s) => [limb([s * 0.0035, 1.632, -0.0735], [s * 0.0065, 1.605, -0.0845], 0.0046, 0.0052), egg([s * 0.0108, 1.5972, -0.0858], [0.0046, 0.0056, 0.0078])]),
);

/** The ear stands off the head by a quarter of a right angle, leaning back; its reliefs are drawn on a thin leaf. */
const EAR: V = [0.0755, 1.6285, 0.0115];
const ear: Field = (ax, y, z) => {
  const px = ax - EAR[0];
  const py = y - EAR[1];
  const pz = z - EAR[2];
  const reach = Math.sqrt(px * px + py * py + pz * pz);
  if (reach > 0.06) return reach - 0.036;
  // u backwards along the leaf, v up, w out of its face.
  const [ct, st] = [0.966, 0.259];
  const v0 = py * 0.985 - pz * 0.17;
  const z0 = pz * 0.985 + py * 0.17;
  const u = z0 * ct + px * st;
  const w = px * ct - z0 * st + 0.0045 * ease(-0.008, -0.032, v0);
  const v = v0;
  const half = 0.0172 * (1 - 0.3 * ease(0.002, -0.03, v)) + 0.0008 * ease(0, 0.02, v);
  const e = Math.sqrt((u / half) ** 2 + (v / 0.0308) ** 2);
  const helix = bell(e - 0.86, 0.13) * (1 - ease(-0.008, -0.022, v)) * (u < -0.006 ? ease(-0.012, 0.004, v) : 1);
  const fork = bell(Math.hypot((u - 0.0015) * 1.15, (v - 0.001) * 0.72) - 0.0098, 0.0028) * ease(-0.014, -0.004, v) * ease(-0.009, 0.001, u);
  const bowl = bell(Math.hypot((u + 0.0028) * 1.05, (v + 0.0045) * 0.8), 0.0085);
  const lobe = bell(Math.hypot(u + 0.001, v + 0.0245), 0.0078);
  const rise = 0.0042 * helix + 0.0032 * fork - 0.0078 * bowl + 0.0022 * lobe;
  const leaf = meet(Math.abs(w - rise) - 0.0021 - lobe * 0.0012, (e - 1) * 0.0165, 0.0032);
  const tragus = Math.hypot((u + 0.0128) * 0.9, (v + 0.004) * 0.62, w - 0.0022) - 0.0042;
  const root = Math.hypot((u + 0.0075) * 0.9, v * 0.5, w + 0.0082) - 0.0105;
  return melt(melt(leaf, tragus, 0.004), root, 0.005);
};

/** Lips, in what one sees from the front: where the line runs, how far the red goes above and below it. */
const MOUTH = { y: 1.5668, half: 0.0238 };
function lips(ax: number, y: number) {
  const u = Math.min(1, ax / MOUTH.half);
  const full = (1 - u * u) ** 0.72;
  const line = MOUTH.y + 0.0011 * u ** 3 - 0.0006 * bell(ax, 0.004);
  const top = 0.0005 + full * (0.0068 + 0.0011 * bell(ax - 0.0055, 0.0032) - 0.0007 * bell(ax, 0.0026));
  const low = 0.0005 + full * 0.0086;
  const v = y - line;
  const t = v > 0 ? v / (top + 1e-5) : -v / (low + 1e-5);
  return { u, v, t, red: ax < MOUTH.half ? 1 - ease(0.86, 1.04, t) : 0, swell: ax < MOUTH.half ? (v > 0 ? 0.0036 : 0.005) * (1 - u ** 3) * Math.max(0, 1 - (t * 1.02 - 0.42) ** 2 / 0.36) : 0 };
}

/** How far the lids open above and below the pupil: the upper one covers the rim of the iris. */
const LID = { up: 0.0039, low: 0.0049 };
/** The opening of the lids: above zero is lid, below is eye. */
function lids(x: number, y: number) {
  const s = x < 0 ? -1 : 1;
  const e = EYES[x < 0 ? 0 : 1]!;
  const u = ((x - e[0]) * s) / 0.0139;
  const v = y - e[1] - 0.0009 * u;
  const upper = v - LID.up * (1 - Math.abs(u + 0.08) ** 2.3);
  const lower = -v - LID.low * (1 - Math.abs(u - 0.06) ** 2.1);
  return { u, v, upper, lower, slit: Math.max(upper, lower) };
}

const browAt = (ax: number, y: number) => {
  const t = (ax - 0.0125) / 0.0375;
  const arch = 1.6535 + 0.0062 * Math.sin(clamp01(t) * Math.PI * 0.68) - 0.0022 * clamp01(t - 0.6);
  return { t, off: y - arch, arch };
};

const headField: Field = (x, y, z) => {
  const ax = Math.abs(x);
  let d = melt(flesh(x, y, z), neck(x, y, z), 0.012);
  if (d > 0.03) return Math.min(d, ear(ax, y, z));
  // Temples are hollow.
  d += 0.0018 * bell(y - 1.661, 0.017) * bell(z + 0.044, 0.018) * ease(0.045, 0.06, ax);
  d = melt(d, ear(ax, y, z), 0.005);
  if (z < -0.03 && y > 1.52 && y < 1.71) {
    const e = EYES[x < 0 ? 0 : 1]!;
    d = meet(d, -egg([e[0] * 1.03, e[1] + 0.0008, -0.0985], [0.0205, 0.0145, 0.0262])(x, y, z), 0.0135);
    d = melt(d, nose(x, y, z), 0.0075);
    const ex = x - e[0];
    const ey = y - e[1];
    const ez = z - e[2];
    const far = Math.sqrt(ex * ex + ey * ey + ez * ez);
    if (far < 0.032) {
      const { u, upper, lower, slit: gap } = lids(x, y);
      const slit = Math.max(gap, ez + 0.003);
      const thick = 0.0014 + 0.0005 * bell(upper - 0.0016, 0.0022);
      d = melt(d, meet(far - EYE - thick, -slit, 0.0009), 0.0052);
      d = Math.max(d, -Math.max(slit, far - 0.0215));
      // The fold where the upper lid goes under the brow, and the hollow under the lower one.
      const on = bell(Math.max(0, Math.abs(u) - 0.8), 0.35);
      d += 0.0013 * bell(upper - 0.0046 - 0.0008 * u, 0.0012) * on;
      d += 0.0005 * bell(lower - 0.0052, 0.0016) * on;
    }
    if (z < -0.05) {
      const m = lips(ax, y);
      d -= m.swell;
      if (ax < 0.034) d += 0.0012 * bell(m.v, 0.0012) * (1 - ease(0.021, 0.0255, ax));
      d += 0.0012 * bell(Math.hypot(ax - 0.0252, y - 1.5668), 0.0032);
      // Between nose and lip, under the lower lip, and from the nose to the corner of the mouth.
      d += 0.0013 * bell(x, 0.0031) * ease(1.5735, 1.577, y) * ease(1.5895, 1.586, y) - 0.0005 * bell(ax - 0.0058, 0.002) * ease(1.5735, 1.577, y) * ease(1.5895, 1.586, y);
      d += 0.0021 * bell(y - 1.5525, 0.0042) * bell(x, 0.017);
      const f = clamp01((1.602 - y) / 0.036);
      d += 0.0012 * bell(ax - 0.0195 - 0.0135 * f ** 0.8, 0.0032) * ease(0, 0.12, f) * ease(1, 0.75, f);
      for (const s of [-1, 1]) d = meet(d, -(Math.hypot((x - s * 0.0061) * 1.1, (y - 1.5895) * 0.95, (z + 0.0915) * 0.66) - 0.0035), 0.0012);
      d += 0.0007 * bell(Math.hypot(ax - 0.0165, (y - 1.601) * 0.7), 0.0022);
    }
  }
  return Math.max(d, 1.452 - y);
};

/** Lids, lips, nostrils and ears are finer than the rest: they are carved apart, on a closer grid, and fill the windows left for them. */
const window: Field = (x, y, z) => {
  const ax = Math.abs(x);
  return Math.min(egg([0.0315, 1.638, -0.076], [0.0215, 0.0155, 0.022])(ax, y, z), egg([0, 1.584, -0.09], [0.0345, 0.0395, 0.0305])(ax, y, z), egg([EAR[0] + 0.004, EAR[1], EAR[2] + 0.002], [0.0155, 0.0385, 0.0265])(ax, y, z));
};

const complexion = (x: number, y: number, z: number, c: V) => {
  const ax = Math.abs(x);
  const face = z < -0.03 ? 1 : 0;
  const mottle = 0.95 + noise(x * 55, y * 55, z * 55) * 0.06 + noise(x * 210, y * 210, z * 210) * 0.05;
  // Blood near the surface: cheeks, nose, ears, the rims of the eyes.
  let red = 0.55 * bell(Math.hypot(ax - 0.041, (y - 1.606) * 1.1), 0.019) * face;
  red = Math.max(red, 0.7 * bell(Math.hypot(x, y - 1.599, (z + 0.099) * 0.8), 0.0115), 0.65 * (1 - ease(0.001, 0.007, ear(ax, y, z))), 0.4 * bell(Math.hypot(x, y - 1.537, z + 0.08), 0.013));
  red += (noise(x * 28 + 5, y * 28, z * 28) - 0.5) * 0.35 * face;
  let lip = 0;
  let dark = 0;
  let blue = 0;
  if (z < -0.045) {
    const m = lips(ax, y);
    lip = m.red;
    dark = 0.62 * bell(m.v, 0.0011) * (1 - ease(0.02, 0.025, ax));
    const { u, upper, lower, slit } = lids(x, y);
    if (Math.abs(u) < 1.25 && Math.abs(y - 1.638) < 0.016) {
      dark = Math.max(dark, 0.62 * bell(upper, 0.0011) * (lower < 0.001 ? 1 : 0), 0.3 * bell(lower, 0.0009) * (upper < 0.001 ? 1 : 0), 0.22 * bell(upper - 0.0046, 0.0012));
      blue = 0.5 * bell(lower - 0.005, 0.0045) + 0.25 * bell(slit - 0.003, 0.003);
    }
    const b = browAt(ax, y);
    if (b.t > -0.05 && b.t < 1.05) dark = Math.max(dark, 0.42 * bell(b.off, 0.0032 - 0.0012 * clamp01(b.t)) * ease(-0.05, 0.12, b.t) * ease(1.05, 0.8, b.t));
    // A few freckles over the nose and cheeks, from days in the open.
    const f = noise(x * 420, y * 420, z * 420);
    dark = Math.max(dark, 0.2 * ease(0.8, 0.9, f) * bell(y - 1.611, 0.013) * ease(0.06, 0.035, ax));
  }
  c[0] = mottle * (1 - lip * 0.2) * (1 - dark * 0.84) * (1 - blue * 0.1);
  c[1] = mottle * (1 - red * 0.19 - lip * 0.45) * (1 - dark * 0.9) * (1 - blue * 0.12);
  c[2] = mottle * (1 - red * 0.2 - lip * 0.42) * (1 - dark * 0.92) * (1 - blue * 0.05);
};

// --- Hair. In front of a line that dips at the temples and runs down before the ear there is none.
const hairline = (y: number) => (y > 1.668 ? mix(-0.05, -0.068, ease(1.668, 1.7, y)) : mix(-0.0165, -0.05, ease(1.64, 1.668, y)));
const nape = (ax: number) => 1.5665 + ax * 0.1;
const cap: Field = (x, y, z) => skull(x, y, z) - 0.0032;
const offEar = (y: number, z: number, more = 0) => Math.hypot((y - EAR[1]) / (0.0345 + more), (z - EAR[2] - 0.002) / (0.0195 + more)) - 1;
/** Above zero there is no hair: the metres to the nearest of its borders. */
const bald = (ax: number, y: number, z: number) => Math.max(hairline(y) - z, z < 0.012 ? 1.603 - y : nape(ax) - y, ax > 0.055 ? -offEar(y, z) * 0.018 : -1);

const flowOf = (p: V, wild: V): V => {
  const s = p[0] < 0 ? -1 : 1;
  const back = p[2] > 0.06 ? 1 : 0;
  // Combed back from the forehead, over the ear, then down to the nape.
  const over = ease(1.632, 1.668, p[1]) * ease(0.03, -0.01, p[2]);
  return [-s * 0.18 * back + wild[0], -1 + over * 0.25 + wild[1], 0.18 + over * 0.95 + wild[2]];
};

function hair(): Solid {
  const under = sculpt((x, y, z) => Math.max(cap(x, y, z) + 0.0004, meet(bald(Math.abs(x), y, z) + 0.0025, -1, 0.004)), {
    min: [-0.09, 1.55, -0.09], max: [0.09, 1.77, 0.125], step: 0.0064, tile: TILE.hair, ao: 0.006, paint: (_x, _y, _z, c) => (c[0] = c[1] = c[2] = 0.42),
  });
  const next = chance(41);
  const list: Blade[] = [];
  for (let i = 0; list.length < 760 && i < 6000; i++) {
    const a = next() * Math.PI * 2;
    const y = mix(1.57, 1.722, next() ** 0.85);
    const p = landing(cap, [Math.sin(a) * 0.2, y, 0.012 + Math.cos(a) * 0.2], [-Math.sin(a), 0, -Math.cos(a)]);
    const edge = bald(Math.abs(p[0]), p[1], p[2]);
    if (edge > 0 || Math.abs(p[1] - y) > 0.001) continue;
    const wild: V = [(next() - 0.5) * 0.3, (next() - 0.5) * 0.1, (next() - 0.5) * 0.34];
    const low = p[1] < 1.6 ? 0.55 : 1;
    // Fine at the borders, thicker in the mass; they lie in layers.
    const thin = ease(0, -0.012, edge);
    const layer = next();
    const way = comb(cap, p, (q) => flowOf(q, wild), mix(0.018, 0.038, next()) * low * mix(0.6, 1, thin), 4, (t) => mix(0.0002, 0.0012 + layer * 0.0026, Math.sin(Math.min(1, t * 1.35) * Math.PI * 0.62)));
    // None across the ear.
    const stop = way.path.findIndex((q) => Math.abs(q[0]) > 0.055 && offEar(q[1], q[2], -0.001) < 0);
    if (stop >= 0 && stop < 3) continue;
    if (stop >= 0) way.path.length = way.up.length = stop + 1;
    list.push({ ...way, width: mix(0.002, 0.0056, thin * (0.5 + next() * 0.5)), tone: 0.62 + layer * 0.3 + next() * 0.35 });
  }
  // Loose locks from under the hat, over one side of the forehead.
  for (let i = 0; i < 9; i++) {
    const p = landing(headField, [0.008 + i * 0.0032 + next() * 0.003, 1.7115, -0.3], [0, 0, 1]);
    const lean = 0.55 + i * 0.1 + next() * 0.25;
    list.push({ ...comb(headField, p, (_q, t) => [lean * (1 - t * 0.35), -1, 0.1], 0.02 + next() * 0.018, 7, (t) => 0.002 + 0.0045 * Math.sin(t * Math.PI * 0.9)), width: 0.0022 + next() * 0.0014, tone: 0.8 + next() * 0.3 });
  }
  return join(under, blades(list.concat(brows(next), lashes(next)), TILE.hair));
}

function brows(next: () => number): Blade[] {
  const list: Blade[] = [];
  for (const s of [-1, 1])
    for (let i = 0; i < 95; i++) {
      const t = next() ** 0.9;
      const { arch } = browAt(0.0125 + t * 0.0375, 0);
      const y = arch + (next() - 0.5) * mix(0.0066, 0.0026, t);
      const p = landing(headField, [s * (0.0125 + t * 0.0375), y, -0.3], [0, 0, 1]);
      // Upright by the nose, lying along the arch at the temple.
      const rise = mix(1.5, -0.25, ease(0, 0.45, t)) + (next() - 0.5) * 0.35;
      list.push({ ...comb(headField, p, () => [s, rise, 0.2], mix(0.0065, 0.0095, next()), 3, (k) => 0.0003 + 0.0009 * k), width: 0.00085, tone: 0.75 + next() * 0.3 });
    }
  return list;
}

function lashes(next: () => number): Blade[] {
  const list: Blade[] = [];
  for (const [side, e] of EYES.entries()) {
    const s = side ? 1 : -1;
    for (const [count, sign, long] of [[26, 1, 0.0062], [13, -1, 0.003]] as const)
      for (let i = 0; i < count; i++) {
        const u = mix(-0.8, 0.95, (i + next() * 0.7) / count);
        const x = e[0] + s * u * 0.0139;
        const edge = sign > 0 ? LID.up * (1 - Math.abs(u + 0.08) ** 2.3) : -LID.low * (1 - Math.abs(u - 0.06) ** 2.1);
        const y = e[1] + 0.0009 * u + edge + sign * 0.0003;
        const ex = x - e[0];
        const ey = y - e[1];
        const z = e[2] - Math.sqrt(Math.max(1e-6, (EYE + 0.0011) ** 2 - ex * ex - ey * ey));
        const l = long * (0.75 + 0.3 * u) * (0.85 + next() * 0.3);
        const out: V = [s * (0.1 + u * 0.55), 0, -1];
        const path = [0, 1, 2, 3].map((k): V => {
          const t = k / 3;
          return [x + out[0] * l * t * 0.8, y + sign * l * (t * t * 0.75 - t * 0.1), z + out[2] * l * (t * 0.85 - t * t * 0.25)];
        });
        list.push({ path, up: path.map((): V => [0, sign, -0.4]), width: 0.00055, tone: 0.42 });
      }
  }
  return list;
}

export const headParts = {
  head: () => sculpt((x, y, z) => { const w = window(x, y, z); return Math.max(headField(x, y, z) + 0.0007 * ease(0.0045, 0.002, w), -w - 0.0009); }, { min: [-0.1, 1.44, -0.125], max: [0.1, 1.77, 0.125], step: 0.0042, tile: TILE.skin, ao: 0.016, whole: headField, paint: complexion }),
  features: () =>
    sculpt((x, y, z) => { const w = window(x, y, z) - 0.002; return w > 0.004 ? w : Math.max(headField(x, y, z), w); }, { min: [-0.1, 1.545, -0.118], max: [0.1, 1.672, 0.045], step: 0.00155, tile: TILE.skin, ao: 0.013, whole: headField, paint: complexion }),
  hair,
};

/** For checks: where the surface is, from a point along a direction. */
export const touch = (from: V, along: V) => landing(headField, from, along);
export const headSlope = (p: V) => slopeOf(headField, p);
