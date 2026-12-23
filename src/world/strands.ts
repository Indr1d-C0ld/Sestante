import { cross, dot, plus, sub, unit, type Field, type Solid, type V } from "./sculpt.ts";

/**
 * Hair, eyebrows and lashes: thin blades laid along a path, ridged on top and closed at both ends.
 * A volume alone gives a helmet; it is the loose edge of many locks that reads as hair.
 */
export type Blade = {
  path: V[];
  /** Outward at each point of the path. */
  up: V[];
  width: number;
  /** Darker or lighter than the rest. */
  tone: number;
};

/** Always the same numbers: a head is carved again on every visit, and must come out the same. */
export const chance = (seed: number) => () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};

export const slopeOf = (f: Field, p: V, e = 0.0015): V =>
  unit([f(p[0] + e, p[1], p[2]) - f(p[0] - e, p[1], p[2]), f(p[0], p[1] + e, p[2]) - f(p[0], p[1] - e, p[2]), f(p[0], p[1], p[2] + e) - f(p[0], p[1], p[2] - e)]);

/** Walks along a surface, combed by `flow`, `lift(t)` above it. */
export function comb(skin: Field, from: V, flow: (p: V, t: number) => V, length: number, steps: number, lift: (t: number) => number): { path: V[]; up: V[] } {
  const path: V[] = [];
  const up: V[] = [];
  let p = from;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    let n = slopeOf(skin, p);
    p = plus(p, n, lift(t) - skin(p[0], p[1], p[2]));
    n = slopeOf(skin, p);
    path.push(p);
    up.push(n);
    const f = flow(p, t);
    p = plus(p, unit(plus(f, n, -dot(f, n))), length / steps);
  }
  return { path, up };
}

export function blades(list: Blade[], tile: number): Solid {
  const position: number[] = [];
  const normal: number[] = [];
  const color: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  list.forEach((b, which) => {
    const last = b.path.length - 1;
    let along = 0;
    const first = position.length / 3;
    b.path.forEach((p, i) => {
      if (i) along += Math.hypot(...sub(p, b.path[i - 1]!));
      const t = i / last;
      const way = unit(sub(b.path[Math.min(last, i + 1)]!, b.path[Math.max(0, i - 1)]!));
      const side = unit(cross(way, b.up[i]!));
      const up = unit(cross(side, way));
      // Full from the root to the middle, then down to a point.
      const w = b.width * Math.min(1, 0.55 + t * 2) * Math.sqrt(Math.max(0.0008, 1 - t ** 2.2)) * 0.5;
      const shade = b.tone * (0.72 + 0.28 * Math.min(1, t * 3));
      for (const [s, h, ns, nu] of [[-1, 0, -0.75, 0.66], [0, 0.42, 0, 1], [1, 0, 0.75, 0.66]] as const) {
        const v = plus(plus(p, side, s * w), up, h * w);
        const n = unit(plus([side[0] * ns, side[1] * ns, side[2] * ns], up, nu));
        position.push(...v);
        normal.push(...n);
        color.push(shade, shade, shade);
        uv.push((which * 0.37 + s * w) / tile, along / tile);
      }
      if (i) {
        const a = first + i * 3 - 3;
        for (const [l, r] of [[0, 1], [1, 2], [2, 0]] as const) index.push(a + l, a + r, a + 3 + l, a + r, a + 3 + r, a + 3 + l);
      }
    });
    const end = first + last * 3;
    index.push(first, first + 2, first + 1, end, end + 1, end + 2);
  });
  return { position: new Float32Array(position), normal: new Float32Array(normal), color: new Float32Array(color), uv: new Float32Array(uv), index: new Uint32Array(index) };
}

/** Several pieces of one material as a single mesh. */
export function join(...list: Solid[]): Solid {
  const all = (key: "position" | "normal" | "color" | "uv") => {
    const out = new Float32Array(list.reduce((n, s) => n + s[key].length, 0));
    let at = 0;
    for (const s of list) {
      out.set(s[key], at);
      at += s[key].length;
    }
    return out;
  };
  const index = new Uint32Array(list.reduce((n, s) => n + s.index.length, 0));
  let at = 0;
  let base = 0;
  for (const s of list) {
    for (const i of s.index) index[at++] = i + base;
    base += s.position.length / 3;
  }
  return { position: all("position"), normal: all("normal"), color: all("color"), uv: all("uv"), index };
}
