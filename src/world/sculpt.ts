/**
 * Bodies modelled as volumes. A shape is a signed distance (metres, negative inside); shapes melt into one another the
 * way flesh and cloth do, and a mesh is drawn on their common surface. Cylinders and spheres stuck together show every
 * joint; this shows none.
 */

export type V = [number, number, number];

/** Metres covered by one repeat of each grain (grain.ts). Kept here so that shapes can be carved away from the page, in a worker. */
export const TILE = { skin: 0.022, leather: 0.034, twill: 0.016, canvas: 0.024, felt: 0.03, plastic: 0.02, rubber: 0.012, brushed: 0.05, wood: 0.09, hair: 0.03 };

/** What a carving gives back: bare arrays, that travel between threads without being copied. */
export type Solid = { position: Float32Array; normal: Float32Array; color: Float32Array; uv: Float32Array; index: Uint32Array; skinIndex?: Uint16Array; skinWeight?: Float32Array; morph?: Float32Array };
export type Field = (x: number, y: number, z: number) => number;

export const clamp01 = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t);
export const ease = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const plus = (a: V, b: V, k = 1): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const between = (a: V, b: V, t: number): V => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
export const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const span = (a: V) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a: V): V => {
  const l = span(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** The smaller of two distances, rounded where they meet over a width k. */
export const melt = (a: number, b: number, k: number) => {
  const h = k - Math.abs(a - b);
  return (a < b ? a : b) - (h > 0 ? (h * h) / (4 * k) : 0);
};
/** What is in both, with the edge rounded over k. */
export const meet = (a: number, b: number, k: number) => {
  const h = k - Math.abs(a - b);
  return (a > b ? a : b) + (h > 0 ? (h * h) / (4 * k) : 0);
};

export const ball = (c: V, r: number): Field => (x, y, z) => Math.sqrt((x - c[0]) ** 2 + (y - c[1]) ** 2 + (z - c[2]) ** 2) - r;

export const egg = (c: V, r: V): Field => (x, y, z) => {
  const px = x - c[0];
  const py = y - c[1];
  const pz = z - c[2];
  const k0 = Math.sqrt((px / r[0]) ** 2 + (py / r[1]) ** 2 + (pz / r[2]) ** 2);
  const k1 = Math.sqrt((px / r[0] ** 2) ** 2 + (py / r[1] ** 2) ** 2 + (pz / r[2] ** 2) ** 2);
  return k1 < 1e-9 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1;
};

/** A limb from a to b, ra thick at one end and rb at the other. With `flat` its section is an oval: narrower by that factor along `side`. */
export function limb(a: V, b: V, ra: number, rb: number, flat = 1, side: V = [0, 0, 1]): Field {
  const d = sub(b, a);
  const l2 = dot(d, d) || 1e-12;
  const s = unit(plus(side, d, -dot(side, d) / l2));
  const squeeze = 1 / flat - 1;
  return (x, y, z) => {
    const px = x - a[0];
    const py = y - a[1];
    const pz = z - a[2];
    const t = clamp01((px * d[0] + py * d[1] + pz * d[2]) / l2);
    let qx = px - d[0] * t;
    let qy = py - d[1] * t;
    let qz = pz - d[2] * t;
    if (squeeze !== 0) {
      const w = (qx * s[0] + qy * s[1] + qz * s[2]) * squeeze;
      qx += s[0] * w;
      qy += s[1] * w;
      qz += s[2] * w;
    }
    return Math.sqrt(qx * qx + qy * qy + qz * qz) - (ra + (rb - ra) * t);
  };
}

/** The columns of a rotation given in Euler angles, X then Y then Z as three.js reads them. */
export function turned([a, b, c]: V): number[] {
  const [ca, sa, cb, sb, cc, sc] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), Math.cos(c), Math.sin(c)];
  return [cb * cc, ca * sc + sa * cc * sb, sa * sc - ca * cc * sb, -cb * sc, ca * cc - sa * sc * sb, sa * cc + ca * sc * sb, sb, -sa * cb, ca * cb];
}

/** A box with rounded edges; `turn` in Euler angles. */
export function brick(c: V, half: V, r: number, turn: V = [0, 0, 0]): Field {
  const m = turned(turn);
  return (x, y, z) => {
    const px = x - c[0];
    const py = y - c[1];
    const pz = z - c[2];
    const qx = Math.abs(m[0]! * px + m[1]! * py + m[2]! * pz) - half[0] + r;
    const qy = Math.abs(m[3]! * px + m[4]! * py + m[5]! * pz) - half[1] + r;
    const qz = Math.abs(m[6]! * px + m[7]! * py + m[8]! * pz) - half[2] + r;
    const ox = qx > 0 ? qx : 0;
    const oy = qy > 0 ? qy : 0;
    const oz = qz > 0 ? qz : 0;
    return Math.sqrt(ox * ox + oy * oy + oz * oz) + Math.min(0, Math.max(qx, qy, qz)) - r;
  };
}

/** The half of space behind a plane through c: what lies along n is cut away. */
export const plane = (c: V, n: V): Field => {
  const u = unit(n);
  return (x, y, z) => (x - c[0]) * u[0] + (y - c[1]) * u[1] + (z - c[2]) * u[2];
};

/** Shapes grown together, their seams rounded over k. */
export const grow = (k: number, ...list: Field[]): Field => (x, y, z) => {
  let d = list[0]!(x, y, z);
  for (let i = 1; i < list.length; i++) d = melt(d, list[i]!(x, y, z), k);
  return d;
};

/** Far from a shape its ball answers for it: a lower bound is enough there, and costs a tenth. */
export function within(c: V, r: number, field: Field, margin = 0.03): Field {
  return (x, y, z) => {
    const q = Math.sqrt((x - c[0]) ** 2 + (y - c[1]) ** 2 + (z - c[2]) ** 2) - r;
    return q > margin ? q : field(x, y, z);
  };
}

const lattice = (x: number, y: number, z: number) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** Smooth noise in space, 0 to 1. The same everywhere, every time. */
export function noise(x: number, y: number, z: number) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  let fx = x - ix;
  let fy = y - iy;
  let fz = z - iz;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  fz = fz * fz * (3 - 2 * fz);
  const row = (j: number, k: number) => {
    const a = lattice(ix, j, k);
    return a + (lattice(ix + 1, j, k) - a) * fx;
  };
  const a = row(iy, iz);
  const b = row(iy + 1, iz);
  const c = row(iy, iz + 1);
  const d = row(iy + 1, iz + 1);
  const lo = a + (b - a) * fy;
  return lo + (c + (d - c) * fy - lo) * fz;
}

/** Folds of cloth: rounded backs with narrow valleys between, 0 in the valley to 1 on the back. */
export const fold = (x: number, y: number, z: number) => {
  const a = Math.abs(noise(x, y, z) * 2 - 1);
  const b = Math.abs(noise(x * 2.1 + 7.3, y * 2.1, z * 2.1 + 3.1) * 2 - 1);
  return Math.sqrt(a) * 0.72 + Math.sqrt(b) * 0.28;
};

/** The colour of a point, as a factor of the material's own. */
export type Painter = (x: number, y: number, z: number, out: V) => void;

export type Sculpture = {
  min: V;
  max: V;
  /** Side of a cell: the finest thing the mesh can show. */
  step: number;
  /** Metres covered by one repeat of the material's grain. */
  tile?: number;
  /** The surface before a window was cut in it: slope and shade are read there, so that two pieces meet without a seam. */
  whole?: Field;
  /** How far the darkness of creases reaches. */
  ao?: number;
  paint?: Painter;
  /** One distance per bone: each point follows the nearest, and shares itself between two near a joint. */
  bones?: Field[];
  /** Width over which two bones share the flesh of a joint. */
  joint?: number;
  /** Where a point goes when the piece's own movement is at full: displacement in metres. */
  moved?: (x: number, y: number, z: number, out: V) => void;
};

/** Draws a mesh on the surface of a field (surface nets: one point per crossed cell, then walked onto the surface). */
export function sculpt(field: Field, o: Sculpture): Solid {
  const { min, step } = o;
  const nx = Math.ceil((o.max[0] - min[0]) / step) + 1;
  const ny = Math.ceil((o.max[1] - min[1]) / step) + 1;
  const nz = Math.ceil((o.max[2] - min[2]) / step) + 1;
  const B = 6;
  const values = new Float32Array(nx * ny * nz).fill(NaN);
  const ids = new Int32Array(nx * ny * nz).fill(-1);
  const active: number[] = [];
  const reach = B * step * 0.866 * 1.35 + step;
  const sx = nx;
  const sxy = nx * ny;
  for (let bk = 0; bk < nz - 1; bk += B)
    for (let bj = 0; bj < ny - 1; bj += B)
      for (let bi = 0; bi < nx - 1; bi += B) {
        const h = (B * step) / 2;
        if (Math.abs(field(min[0] + bi * step + h, min[1] + bj * step + h, min[2] + bk * step + h)) > reach) continue;
        active.push(bi, bj, bk);
        const last = Math.min(nx - 1, bi + B);
        for (let k = bk; k <= Math.min(nz - 1, bk + B); k++)
          for (let j = bj; j <= Math.min(ny - 1, bj + B); j++) {
            const row = j * sx + k * sxy;
            for (let i = bi; i <= last; i++) {
              const at = i + row;
              let v = values[at]!;
              if (v !== v) values[at] = v = field(min[0] + i * step, min[1] + j * step, min[2] + k * step);
              // Well inside or outside, the next points along the row cannot be on the surface: their sign is known.
              const free = Math.min(last - i, Math.floor(Math.abs(v) / (step * 1.5)) - 1);
              for (let m = 1; m <= free; m++) if (values[at + m] !== values[at + m]) values[at + m] = v > 0 ? v - m * step * 1.4 : v + m * step * 1.4;
              if (free > 0) i += free;
            }
          }
      }

  const px: number[] = [];
  const nrm: number[] = [];
  const e = step * 0.4;
  const g: V = [0, 0, 0];
  // Four readings at the corners of a tetrahedron give the slope as well as six along the axes.
  const gradient = (x: number, y: number, z: number, w: number, of = field) => {
    const a = of(x + w, y - w, z - w);
    const b = of(x - w, y - w, z + w);
    const c = of(x - w, y + w, z - w);
    const d = of(x + w, y + w, z + w);
    g[0] = a - b - c + d;
    g[1] = c + d - a - b;
    g[2] = b + d - a - c;
    const l = Math.sqrt(g[0] * g[0] + g[1] * g[1] + g[2] * g[2]) || 1;
    g[0] /= l;
    g[1] /= l;
    g[2] /= l;
  };
  const EDGES = [0, 1, 2, 3, 4, 5, 6, 7, 0, 2, 1, 3, 4, 6, 5, 7, 0, 4, 1, 5, 2, 6, 3, 7];
  const cell = new Float32Array(8);
  const each = (visit: (i: number, j: number, k: number, at: number) => void) => {
    for (let a = 0; a < active.length; a += 3) {
      const [bi, bj, bk] = [active[a]!, active[a + 1]!, active[a + 2]!];
      for (let k = bk; k < Math.min(nz - 1, bk + B); k++) for (let j = bj; j < Math.min(ny - 1, bj + B); j++) for (let i = bi; i < Math.min(nx - 1, bi + B); i++) visit(i, j, k, i + j * sx + k * sxy);
    }
  };
  each((i, j, k, at) => {
    let inside = 0;
    for (let c = 0; c < 8; c++) {
      const v = values[at + (c & 1) + ((c >> 1) & 1) * sx + (c >> 2) * sxy]!;
      cell[c] = v;
      if (v < 0) inside++;
    }
    if (inside === 0 || inside === 8) return;
    let x = 0;
    let y = 0;
    let z = 0;
    let n = 0;
    for (let q = 0; q < 24; q += 2) {
      const a = EDGES[q]!;
      const b = EDGES[q + 1]!;
      const va = cell[a]!;
      const vb = cell[b]!;
      if (va < 0 === vb < 0) continue;
      const t = va / (va - vb);
      x += (a & 1) + ((b & 1) - (a & 1)) * t;
      y += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t;
      z += (a >> 2) + ((b >> 2) - (a >> 2)) * t;
      n++;
    }
    x = min[0] + (i + x / n) * step;
    y = min[1] + (j + y / n) * step;
    z = min[2] + (k + z / n) * step;
    // Onto the surface along the cell's own slope, then once more along the true one.
    g[0] = cell[1]! + cell[3]! + cell[5]! + cell[7]! - cell[0]! - cell[2]! - cell[4]! - cell[6]!;
    g[1] = cell[2]! + cell[3]! + cell[6]! + cell[7]! - cell[0]! - cell[1]! - cell[4]! - cell[5]!;
    g[2] = cell[4]! + cell[5]! + cell[6]! + cell[7]! - cell[0]! - cell[1]! - cell[2]! - cell[3]!;
    const l = Math.sqrt(g[0] * g[0] + g[1] * g[1] + g[2] * g[2]) || 1;
    let d = Math.max(-0.5 * step, Math.min(0.5 * step, field(x, y, z))) / l;
    x -= g[0] * d;
    y -= g[1] * d;
    z -= g[2] * d;
    gradient(x, y, z, e);
    d = Math.max(-0.3 * step, Math.min(0.3 * step, field(x, y, z)));
    x -= g[0] * d;
    y -= g[1] * d;
    z -= g[2] * d;
    if (o.whole && Math.abs(o.whole(x, y, z)) < step) gradient(x, y, z, Math.max(e, 0.0006), o.whole);
    ids[at] = px.length / 3;
    px.push(x, y, z);
    nrm.push(g[0], g[1], g[2]);
  });

  const tri: number[] = [];
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    const far = (p: number, q: number) => (px[p * 3]! - px[q * 3]!) ** 2 + (px[p * 3 + 1]! - px[q * 3 + 1]!) ** 2 + (px[p * 3 + 2]! - px[q * 3 + 2]!) ** 2;
    const put = (p: number, q: number, r: number) => (flip ? tri.push(p, r, q) : tri.push(p, q, r));
    if (far(a, c) <= far(b, d)) {
      put(a, b, c);
      put(a, c, d);
    } else {
      put(b, c, d);
      put(b, d, a);
    }
  };
  each((i, j, k, at) => {
    const v = values[at]! < 0;
    if (j > 0 && k > 0 && v !== values[at + 1]! < 0) quad(ids[at]!, ids[at - sx]!, ids[at - sx - sxy]!, ids[at - sxy]!, v);
    if (i > 0 && k > 0 && v !== values[at + sx]! < 0) quad(ids[at]!, ids[at - sxy]!, ids[at - 1 - sxy]!, ids[at - 1]!, v);
    if (i > 0 && j > 0 && v !== values[at + sxy]! < 0) quad(ids[at]!, ids[at - 1]!, ids[at - 1 - sx]!, ids[at - sx]!, v);
  });
  // The three loops above run the other way round for an outward face.
  for (let t = 0; t < tri.length; t += 3) {
    const [a, b, c] = [tri[t]! * 3, tri[t + 1]! * 3, tri[t + 2]! * 3];
    const ux = px[b]! - px[a]!;
    const uy = px[b + 1]! - px[a + 1]!;
    const uz = px[b + 2]! - px[a + 2]!;
    const vx = px[c]! - px[a]!;
    const vy = px[c + 1]! - px[a + 1]!;
    const vz = px[c + 2]! - px[a + 2]!;
    const out = (uy * vz - uz * vy) * nrm[a]! + (uz * vx - ux * vz) * nrm[a + 1]! + (ux * vy - uy * vx) * nrm[a + 2]!;
    if (out < 0) [tri[t + 1], tri[t + 2]] = [tri[t + 2]!, tri[t + 1]!];
  }

  return dress(px, nrm, tri, o.whole ?? field, o);
}

/** Seam-free grain needs coordinates: each face takes them from the plane it looks at most. Points on the border are doubled. */
function dress(px: number[], nrm: number[], tri: number[], field: Field, o: Sculpture): Solid {
  const count = px.length / 3;
  const shadeOf = new Float32Array(count * 3);
  const reach = o.ao ?? o.step * 6;
  const c: V = [1, 1, 1];
  for (let i = 0; i < count; i++) {
    const [x, y, z] = [px[i * 3]!, px[i * 3 + 1]!, px[i * 3 + 2]!];
    const [a, b, d] = [nrm[i * 3]!, nrm[i * 3 + 1]!, nrm[i * 3 + 2]!];
    let hidden = 0;
    for (let s = 1; s <= 3; s++) {
      const h = (reach * s) / 3;
      hidden += (Math.max(0, h - field(x + a * h, y + b * h, z + d * h)) / h) * (1.5 - s * 0.25);
    }
    const open = Math.max(0.18, 1 - hidden * 0.42);
    c[0] = c[1] = c[2] = 1;
    o.paint?.(x, y, z, c);
    // Light that finds its way into a crease has bounced on the thing itself: it is warmer, not only less.
    shadeOf[i * 3] = c[0] * open ** 0.85;
    shadeOf[i * 3 + 1] = c[1] * open;
    shadeOf[i * 3 + 2] = c[2] * open ** 1.08;
  }
  const twin = new Map<number, number>();
  const from: number[] = [];
  const axis: number[] = [];
  const index = new Uint32Array(tri.length);
  for (let t = 0; t < tri.length; t += 3) {
    let ax = 0;
    let ay = 0;
    let az = 0;
    for (let q = 0; q < 3; q++) {
      const v = tri[t + q]! * 3;
      ax += nrm[v]!;
      ay += nrm[v + 1]!;
      az += nrm[v + 2]!;
    }
    ax = Math.abs(ax);
    ay = Math.abs(ay);
    az = Math.abs(az);
    const side = ax > ay && ax > az ? 0 : ay > az ? 1 : 2;
    for (let q = 0; q < 3; q++) {
      const key = tri[t + q]! * 3 + side;
      let id = twin.get(key);
      if (id === undefined) {
        id = from.length;
        twin.set(key, id);
        from.push(tri[t + q]!);
        axis.push(side);
      }
      index[t + q] = id;
    }
  }
  const n = from.length;
  const position = new Float32Array(n * 3);
  const normal = new Float32Array(n * 3);
  const color = new Float32Array(n * 3);
  const uv = new Float32Array(n * 2);
  const tile = 1 / (o.tile ?? 0.03);
  for (let i = 0; i < n; i++) {
    const v = from[i]! * 3;
    for (let q = 0; q < 3; q++) {
      position[i * 3 + q] = px[v + q]!;
      normal[i * 3 + q] = nrm[v + q]!;
      color[i * 3 + q] = shadeOf[v + q]!;
    }
    uv[i * 2] = (axis[i] === 0 ? px[v + 2]! : px[v]!) * tile;
    uv[i * 2 + 1] = (axis[i] === 1 ? px[v + 2]! : px[v + 1]!) * tile;
  }
  const solid: Solid = { position, normal, color, uv, index };
  if (o.bones) {
    const skinIndex = new Uint16Array(n * 4);
    const skinWeight = new Float32Array(n * 4);
    const width = o.joint ?? 0.02;
    const far = new Float64Array(o.bones.length);
    for (let i = 0; i < n; i++) {
      const [x, y, z] = [position[i * 3]!, position[i * 3 + 1]!, position[i * 3 + 2]!];
      let least = Infinity;
      for (let b = 0; b < far.length; b++) least = Math.min(least, (far[b] = o.bones[b]!(x, y, z)));
      const best = [...far.keys()].sort((a, b) => far[a]! - far[b]!).slice(0, 4);
      const w = best.map((b) => Math.exp(-(far[b]! - least) / width));
      const total = w.reduce((a, b) => a + b, 0);
      best.forEach((b, q) => {
        skinIndex[i * 4 + q] = b;
        skinWeight[i * 4 + q] = w[q]! / total;
      });
    }
    solid.skinIndex = skinIndex;
    solid.skinWeight = skinWeight;
  }
  if (o.moved) {
    const morph = new Float32Array(n * 3);
    const m: V = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      m[0] = m[1] = m[2] = 0;
      o.moved(position[i * 3]!, position[i * 3 + 1]!, position[i * 3 + 2]!, m);
      morph.set(m, i * 3);
    }
    solid.morph = morph;
  }
  return solid;
}

/** The point where a ray first meets a field, for setting a button on a chest or a buckle on a belt. */
export function landing(field: Field, from: V, along: V, far = 0.6): V {
  const d = unit(along);
  let t = 0;
  for (let i = 0; i < 80 && t < far; i++) {
    const s = field(from[0] + d[0] * t, from[1] + d[1] * t, from[2] + d[2] * t);
    if (s < 0.0002) break;
    t += Math.max(0.0003, s * 0.7);
  }
  return plus(from, d, t);
}
