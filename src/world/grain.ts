import * as THREE from "three";
import { TILE, type Solid } from "./sculpt.ts";

/** The grain of things seen at arm's length: small repeating relief maps, computed once and shared. */
export type GrainName = keyof typeof TILE;

export type Grain = { normal: THREE.DataTexture; roughness: THREE.DataTexture; color?: THREE.DataTexture; tile: number };

const SIZE = 256;
const made = new Map<GrainName, Grain>();

const hash = (x: number, y: number, s: number) => {
  let h = Math.imul(x + 11, 374761393) ^ Math.imul(y + 7, 668265263) ^ Math.imul(s + 3, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const wrap = (i: number, n: number) => ((i % n) + n) % n;

/** Noise that repeats after nx by ny cells over the tile. */
function wave(u: number, v: number, nx: number, ny: number, seed: number) {
  const x = u * nx;
  const y = v * ny;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = (x - ix) ** 2 * (3 - 2 * (x - ix));
  const fy = (y - iy) ** 2 * (3 - 2 * (y - iy));
  const at = (i: number, j: number) => hash(wrap(i, nx), wrap(j, ny), seed);
  const a = at(ix, iy) * (1 - fx) + at(ix + 1, iy) * fx;
  const b = at(ix, iy + 1) * (1 - fx) + at(ix + 1, iy + 1) * fx;
  return a * (1 - fy) + b * fy;
}

/** Cells packed at random: distance to the nearest border, 0 on it. Leather and skin both crack this way. */
function cells(u: number, v: number, n: number, seed: number) {
  const x = u * n;
  const y = v * n;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let first = 9;
  let next = 9;
  for (let j = -1; j <= 1; j++)
    for (let i = -1; i <= 1; i++) {
      const cx = wrap(ix + i, n);
      const cy = wrap(iy + j, n);
      const d = Math.hypot(ix + i + hash(cx, cy, seed) - x, iy + j + hash(cx, cy, seed + 1) - y);
      if (d < first) {
        next = first;
        first = d;
      } else if (d < next) next = d;
    }
  return next - first;
}

const TAU = Math.PI * 2;
type Recipe = { depth: number; height: (u: number, v: number) => number; rough: (h: number, u: number, v: number) => number; tint?: (h: number, u: number, v: number) => [number, number, number] };

const RECIPES: Record<GrainName, Recipe> = {
  skin: {
    depth: 1.5,
    height: (u, v) => Math.min(1, cells(u, v, 22, 5) * 2.4) * 0.7 + Math.min(1, cells(u, v, 9, 8) * 5) * 0.3,
    rough: (h, u, v) => 0.86 + 0.14 * (1 - h) + (wave(u, v, 6, 6, 3) - 0.5) * 0.12,
  },
  leather: {
    depth: 2.6,
    height: (u, v) => Math.min(1, cells(u, v, 20, 21) * 2.2) * 0.75 + wave(u, v, 5, 5, 9) * 0.25 + wave(u, v, 60, 60, 4) * 0.08,
    rough: (h, u, v) => 1 - 0.22 * h + (wave(u, v, 4, 4, 13) - 0.5) * 0.2,
  },
  twill: {
    // Threads over two and under two, each row one step on: the diagonal of work cloth.
    depth: 2.2,
    height: (u, v) => {
      const n = 24;
      const step = Math.floor(v * n);
      const over = ((Math.floor(u * n) + step) % 4 + 4) % 4 < 2;
      const across = Math.abs(Math.sin(u * n * Math.PI));
      const along = Math.abs(Math.sin(v * n * Math.PI));
      return (over ? 0.55 + 0.45 * across : 0.2 + 0.4 * along) + (wave(u, v, 48, 48, 2) - 0.5) * 0.25;
    },
    rough: () => 1,
  },
  canvas: {
    depth: 2.6,
    height: (u, v) => {
      const n = 22;
      const over = (Math.floor(u * n) + Math.floor(v * n)) % 2 === 0;
      return (over ? Math.abs(Math.sin(u * n * Math.PI)) : Math.abs(Math.sin(v * n * Math.PI))) * 0.8 + (wave(u, v, 40, 40, 6) - 0.5) * 0.4;
    },
    rough: () => 1,
  },
  felt: { depth: 1.8, height: (u, v) => wave(u, v, 64, 64, 1) * 0.5 + wave(u, v, 128, 100, 2) * 0.35 + wave(u, v, 9, 9, 3) * 0.4, rough: () => 1 },
  plastic: { depth: 0.9, height: (u, v) => wave(u, v, 90, 90, 7) * 0.6 + wave(u, v, 45, 45, 8) * 0.4, rough: (h, u, v) => 0.9 + 0.1 * h + (wave(u, v, 5, 5, 2) - 0.5) * 0.16 },
  rubber: {
    // Diamond grip, softened.
    depth: 2.6,
    height: (u, v) => Math.min(1, Math.abs(Math.sin((u + v) * TAU * 4)) * Math.abs(Math.sin((u - v) * TAU * 4)) * 2.2) + wave(u, v, 60, 60, 5) * 0.12,
    rough: (h) => 1 - 0.12 * h,
  },
  brushed: { depth: 0.5, height: (u, v) => wave(u, v, 3, 128, 3) * 0.7 + wave(u, v, 12, 100, 5) * 0.3, rough: (h, u, v) => 0.72 + 0.5 * h + (wave(u, v, 6, 6, 1) - 0.5) * 0.3 },
  wood: {
    depth: 1.5,
    height: (u, v) => {
      const bend = (wave(u, v, 3, 2, 4) - 0.5) * 0.5;
      const ring = Math.abs(((u * 7 + bend) % 1) * 2 - 1);
      return ring * 0.6 + wave(u, v, 90, 6, 6) * 0.4;
    },
    rough: (h) => 0.9 + 0.12 * h,
    tint: (h) => [0.72 + 0.34 * h, 0.66 + 0.4 * h, 0.58 + 0.46 * h],
  },
  hair: { depth: 3, height: (u, v) => wave(u, v, 70, 4, 9) * 0.65 + wave(u, v, 128, 7, 3) * 0.35, rough: (h) => 1.05 - 0.3 * h, tint: (h) => [0.55 + 0.6 * h, 0.55 + 0.58 * h, 0.55 + 0.56 * h] },
};

function texture(data: Uint8Array, color = false) {
  const t = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}

export function grain(name: GrainName): Grain {
  const known = made.get(name);
  if (known) return known;
  const r = RECIPES[name];
  const h = new Float32Array(SIZE * SIZE);
  for (let j = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++) h[j * SIZE + i] = r.height((i + 0.5) / SIZE, (j + 0.5) / SIZE);
  const normal = new Uint8Array(SIZE * SIZE * 4);
  const rough = new Uint8Array(SIZE * SIZE * 4);
  const tint = r.tint ? new Uint8Array(SIZE * SIZE * 4) : null;
  for (let j = 0; j < SIZE; j++)
    for (let i = 0; i < SIZE; i++) {
      const at = j * SIZE + i;
      const dx = (h[j * SIZE + wrap(i + 1, SIZE)]! - h[j * SIZE + wrap(i - 1, SIZE)]!) * r.depth;
      const dy = (h[wrap(j + 1, SIZE) * SIZE + i]! - h[wrap(j - 1, SIZE) * SIZE + i]!) * r.depth;
      const l = 1 / Math.hypot(dx, dy, 1);
      normal.set([(-dx * l * 0.5 + 0.5) * 255, (-dy * l * 0.5 + 0.5) * 255, (l * 0.5 + 0.5) * 255, 255], at * 4);
      const q = Math.max(0, Math.min(1, r.rough(h[at]!, (i + 0.5) / SIZE, (j + 0.5) / SIZE))) * 255;
      // Roughness is read from green; the blue of the same map would be metalness.
      rough.set([q, q, 255, 255], at * 4);
      if (tint) {
        const c = r.tint!(h[at]!, i / SIZE, j / SIZE);
        tint.set([Math.min(255, c[0] * 255), Math.min(255, c[1] * 255), Math.min(255, c[2] * 255), 255], at * 4);
      }
    }
  const out: Grain = { normal: texture(normal), roughness: texture(rough), tile: TILE[name], ...(tint ? { color: texture(tint, true) } : {}) };
  made.set(name, out);
  return out;
}

/** A material with its grain. Its pieces must carry coordinates in tiles of `userData.tile` metres. */
export function stuff(name: GrainName, color: THREE.ColorRepresentation, roughness: number, o: { metal?: number; relief?: number; painted?: boolean; env?: number } = {}) {
  const g = grain(name);
  const m = new THREE.MeshStandardMaterial({
    color, roughness, metalness: o.metal ?? 0, normalMap: g.normal, roughnessMap: g.roughness, map: g.color ?? null, vertexColors: o.painted ?? false, envMapIntensity: o.env ?? 0.6,
  });
  const relief = o.relief ?? 1;
  m.normalScale.set(relief, relief);
  m.userData.tile = g.tile;
  m.userData.envShare = o.env ?? 0.6;
  return m;
}

/** A carved solid as the renderer wants it. */
export function solidGeometry(s: Solid) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(s.position, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(s.normal, 3));
  g.setAttribute("color", new THREE.BufferAttribute(s.color, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(s.uv, 2));
  if (s.skinIndex && s.skinWeight) {
    g.setAttribute("skinIndex", new THREE.BufferAttribute(s.skinIndex, 4));
    g.setAttribute("skinWeight", new THREE.BufferAttribute(s.skinWeight, 4));
  }
  if (s.morph) {
    g.morphAttributes.position = [new THREE.BufferAttribute(s.morph, 3)];
    g.morphTargetsRelative = true;
  }
  g.setIndex(new THREE.BufferAttribute(s.index, 1));
  return g;
}

/** Coordinates in metres for pieces made of plain solids, from the plane each face looks at most. Needs faces of their own (no index). */
export function boxed(geometry: THREE.BufferGeometry, tile: number) {
  const p = geometry.attributes.position!;
  const n = geometry.attributes.normal!;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i += 3) {
    const ax = Math.abs(n.getX(i) + n.getX(i + 1) + n.getX(i + 2));
    const ay = Math.abs(n.getY(i) + n.getY(i + 1) + n.getY(i + 2));
    const az = Math.abs(n.getZ(i) + n.getZ(i + 1) + n.getZ(i + 2));
    const side = ax > ay && ax > az ? 0 : ay > az ? 1 : 2;
    for (let q = i; q < i + 3; q++) {
      uv[q * 2] = (side === 0 ? p.getZ(q) : p.getX(q)) / tile;
      uv[q * 2 + 1] = (side === 1 ? p.getZ(q) : p.getY(q)) / tile;
    }
  }
  geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return geometry;
}
