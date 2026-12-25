import * as THREE from "three";
import { valueNoise } from "./shading.ts";

/**
 * What the ground is made of at arm's length, where a plate at 0.3 m per pixel has nothing to say. Each layer tiles and
 * holds a slope in RG, a brightness around one half in B and a roughness in A. This is invented texture laid under the
 * plate's own colour, never a reading: which layer lies where comes from the plate's classes or from the map's `surface`
 * tag (paving.ts), the size and the joints of its stones do not.
 *
 * `tone` is how a street drawn in that material takes the plate's brightness, linear: gain, lift, least, most. The first
 * four layers are the ones the plate's classes choose among; the rest are laid only where the map names them.
 */
export const GROUND_LAYERS = [
  { id: "asfalto", tile: 2.2, depth: 0.004, tone: [0.34, 0.032, 0.045, 0.13], tint: [1, 1.01, 1.04] },
  { id: "lastre", tile: 3, depth: 0.009, tone: [0.5, 0.1, 0.14, 0.34], tint: [1.03, 1, 0.95] },
  { id: "terra", tile: 3.2, depth: 0.03, tone: [0.5, 0.08, 0.1, 0.34], tint: [1.08, 1, 0.86] },
  { id: "prato", tile: 2.4, depth: 0.035, tone: [0.5, 0.04, 0.05, 0.2], tint: [0.9, 1.06, 0.7] },
  { id: "selciato", tile: 1.6, depth: 0.011, tone: [0.4, 0.05, 0.07, 0.24], tint: [1, 0.99, 0.98] },
  { id: "ciottoli", tile: 1.6, depth: 0.02, tone: [0.45, 0.07, 0.09, 0.3], tint: [1.03, 1, 0.94] },
  { id: "cemento", tile: 3.6, depth: 0.003, tone: [0.5, 0.13, 0.18, 0.4], tint: [1.01, 1, 0.97] },
  { id: "ghiaia", tile: 1.1, depth: 0.012, tone: [0.5, 0.1, 0.12, 0.36], tint: [1.03, 1, 0.94] },
  { id: "masselli", tile: 1.697, depth: 0.004, tone: [0.45, 0.08, 0.1, 0.3], tint: [1.05, 0.98, 0.92] },
  { id: "legno", tile: 1.8, depth: 0.006, tone: [0.4, 0.07, 0.08, 0.26], tint: [1.12, 0.97, 0.8] },
] as const;

export type Paving = (typeof GROUND_LAYERS)[number]["id"];

const hash = (a: number, b: number) => {
  const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return n - Math.floor(n);
};
const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

type Sample = { h: number; tone: number; rough: number };

function layerFunctions(): ((u: number, v: number) => Sample)[] {
  const n = (period: number, seed: number) => {
    const fn = valueNoise(period, seed);
    return (u: number, v: number) => fn(u * period, v * period);
  };
  const a4 = n(4, 3), a6 = n(6, 5), a16 = n(16, 7), a64 = n(64, 11), a128 = n(128, 13), a256 = n(256, 17);
  const asphalt = (u: number, v: number): Sample => {
    const stone = smooth(0.52, 0.8, a128(u, v));
    const speck = a256(u, v);
    // Cracks follow the level lines of a slow noise, and only where another one allows them.
    const crack = (1 - smooth(0, 0.007, Math.abs(a4(u, v) - 0.5))) * smooth(0.6, 0.74, a6(u, v));
    const patch = a16(u, v) - 0.5;
    return { h: 0.45 * a64(u, v) + 0.35 * stone + 0.2 * speck - crack * 0.9, tone: 0.5 + (stone - 0.35) * 0.22 + (speck - 0.5) * 0.16 + patch * 0.14 - crack * 0.16, rough: 0.88 - patch * 0.12 + crack * 0.08 };
  };
  const s32 = n(32, 23), s128 = n(128, 29), s256 = n(256, 31);
  const slabs = (u: number, v: number): Sample => {
    const row = Math.floor(v * 10);
    const across = u * 5 + (row % 2) * 0.5;
    const col = Math.floor(across) % 5;
    const fu = across - Math.floor(across);
    const fv = v * 10 - row;
    const edge = Math.min(Math.min(fu, 1 - fu) * 0.6, Math.min(fv, 1 - fv) * 0.3);
    const joint = 1 - smooth(0.003, 0.011, edge);
    const each = hash(col + 1, row + 1);
    const grain = s128(u, v) * 0.6 + s256(u, v) * 0.4;
    // Each slab sits a little off level, as laid ones do.
    const tilt = (hash(col + 7, row + 3) - 0.5) * (fu - 0.5) * 0.5 + (hash(col + 2, row + 9) - 0.5) * (fv - 0.5) * 0.5;
    return { h: (1 - joint) * (0.75 + tilt + (each - 0.5) * 0.2) + grain * 0.12, tone: 0.5 + (each - 0.5) * 0.16 + (grain - 0.5) * 0.14 + (s32(u, v) - 0.5) * 0.1 - joint * 0.28, rough: 0.8 + joint * 0.15 + (grain - 0.5) * 0.1 };
  };
  const e8 = n(8, 37), e32 = n(32, 41), e48 = n(48, 43), e128 = n(128, 47), e256 = n(256, 53);
  const soil = (u: number, v: number): Sample => {
    const body = e8(u, v) * 0.4 + e32(u, v) * 0.3 + e128(u, v) * 0.2 + e256(u, v) * 0.1;
    const pebble = smooth(0.7, 0.86, e48(u, v));
    return { h: body + pebble * 0.25, tone: 0.5 + (body - 0.5) * 0.55 + pebble * 0.14 + (e256(u, v) - 0.5) * 0.12, rough: 0.95 - pebble * 0.12 };
  };
  const g16 = n(16, 59), g64 = n(64, 61), g128 = n(128, 67), g256 = n(256, 71);
  const lawn = (u: number, v: number): Sample => {
    const clump = g16(u, v) * 0.45 + g64(u, v) * 0.55;
    const blade = g128(u, v) * 0.5 + g256(u, v) * 0.5;
    return { h: clump * 0.6 + blade * 0.4, tone: 0.5 + (clump - 0.5) * 0.4 + (blade - 0.5) * 0.36, rough: 0.96 };
  };
  const j12 = n(12, 73), k64 = n(64, 79), k128 = n(128, 83), k256 = n(256, 89);
  const worn = (u: number, v: number) => k64(u, v) * 0.4 + k128(u, v) * 0.35 + k256(u, v) * 0.25;
  /** Dressed stones about 11 cm a side, in staggered courses across the way, no two alike, their tops rounded by wear. */
  const setts = (u: number, v: number): Sample => {
    const N = 14;
    const y = v * N + (j12(u, v) - 0.5) * 0.3;
    const row = ((Math.floor(y) % N) + N) % N;
    const x = u * N + (row % 2) * 0.5 + (j12(v, u) - 0.5) * 0.3;
    const wrap = (c: number) => ((c % N) + N) % N;
    const side = (c: number) => (hash(wrap(c) + 3, row + 17) - 0.5) * 0.34;
    let col = Math.floor(x);
    if (x - col < side(col)) col--;
    else if (x - col > 1 + side(col + 1)) col++;
    const dx = Math.min(x - col - side(col), col + 1 + side(col + 1) - x);
    const fy = y - Math.floor(y);
    const dy = Math.min(fy, 1 - fy);
    // Distance from the stone's edge with its corners rounded off.
    const r = 0.2;
    const rx = Math.max(0, r - dx);
    const ry = Math.max(0, r - dy);
    const d = r - Math.sqrt(rx * rx + ry * ry);
    const joint = 1 - smooth(0.03, 0.1, d);
    const each = hash(wrap(col) + 31, row + 5);
    const grain = worn(u, v);
    const crown = 1 - (1 - Math.min(1, Math.max(0, d) / r)) ** 2;
    return { h: (1 - joint) * (0.45 + crown * 0.45 + (each - 0.5) * 0.25) + grain * 0.16, tone: 0.5 + (each - 0.5) * 0.3 + (grain - 0.5) * 0.24 - joint * 0.36 + crown * 0.05, rough: 0.68 + joint * 0.27 + (grain - 0.5) * 0.16 };
  };
  /** Nearest and second nearest of a jittered grid of points that wraps: stones as they come, not as they are cut. */
  const stones = (N: number, seed: number) => {
    const px = new Float32Array(N * N);
    const py = new Float32Array(N * N);
    const tone = new Float32Array(N * N);
    for (let k = 0; k < N * N; k++) {
      px[k] = 0.12 + 0.76 * hash(k + seed, 1.7);
      py[k] = 0.12 + 0.76 * hash(k + seed, 4.3);
      tone[k] = hash(k + seed, 9.1);
    }
    return (u: number, v: number) => {
      const x = u * N;
      const y = v * N;
      const cx = Math.floor(x);
      const cy = Math.floor(y);
      let a = 9;
      let b = 9;
      let who = 0;
      for (let j = cy - 1; j <= cy + 1; j++) {
        const line = (j < 0 ? j + N : j >= N ? j - N : j) * N;
        for (let i = cx - 1; i <= cx + 1; i++) {
          const k = line + (i < 0 ? i + N : i >= N ? i - N : i);
          const ox = i + px[k]! - x;
          const oy = j + py[k]! - y;
          const d = ox * ox + oy * oy;
          if (d < a) {
            b = a;
            a = d;
            who = k;
          } else if (d < b) b = d;
        }
      }
      a = Math.sqrt(a);
      return { gap: Math.sqrt(b) - a, near: a, tone: tone[who]! };
    };
  };
  const cobble = stones(14, 101);
  const cobbles = (u: number, v: number): Sample => {
    const c = cobble(u, v);
    const body = smooth(0.04, 0.3, c.gap);
    const grain = worn(u, v);
    return { h: body * (0.7 + (c.tone - 0.5) * 0.3) * (1 - 0.35 * c.near * c.near) + grain * 0.08, tone: 0.5 + (c.tone - 0.5) * 0.34 + (grain - 0.5) * 0.14 - (1 - body) * 0.34, rough: 0.72 + (1 - body) * 0.24 };
  };
  const chip = stones(46, 211);
  const chipFine = stones(80, 307);
  const gravel = (u: number, v: number): Sample => {
    const big = chip(u, v);
    const small = chipFine(u, v);
    const lies = smooth(0.35, 0.5, big.tone);
    const h = Math.max(lies * smooth(0, 0.4, big.gap) * (0.6 + big.tone * 0.4), smooth(0, 0.4, small.gap) * 0.45);
    return { h, tone: 0.5 + (big.tone - 0.5) * 0.3 * lies + (small.tone - 0.5) * 0.24 + (h - 0.5) * 0.3, rough: 0.94 };
  };
  const c4 = n(4, 97), c9 = n(9, 103), c200 = n(200, 107);
  /** One cast slab to the tile: a joint every 3.6 m, a skin of fine sand, stains, a few pinholes. */
  const concrete = (u: number, v: number): Sample => {
    const edge = Math.min(u, 1 - u, v, 1 - v);
    const joint = 1 - smooth(0.0012, 0.0036, edge);
    const skin = worn(u, v);
    const hole = smooth(0.86, 0.93, c200(u, v));
    const stain = c4(u, v) * 0.6 + c9(u, v) * 0.4 - 0.5;
    return { h: (1 - joint) * 0.8 + skin * 0.3 - hole * 0.3, tone: 0.5 + stain * 0.3 + (skin - 0.5) * 0.26 - joint * 0.34 - hole * 0.14, rough: 0.86 + (skin - 0.5) * 0.1 + joint * 0.08 };
  };
  /**
   * Blocks of 10 by 20 cm in herringbone, aslant to the way as wheels want them: every fourth cell along a row starts one
   * lying across, the next two stand. Turned by an eighth, the pattern still repeats over twelve cells' diagonals.
   */
  const blocks = (u: number, v: number): Sample => {
    const N = 24;
    const x = (u + v) * 12;
    const y = (u - v) * 12;
    const i = Math.floor(x);
    const j = Math.floor(y);
    const m = (((i - j) % 4) + 4) % 4;
    const lying = m < 2;
    const i0 = m === 1 ? i - 1 : i;
    const j0 = m === 2 ? j - 1 : j;
    const dx = Math.min(x - i0, i0 + (lying ? 2 : 1) - x);
    const dy = Math.min(y - j0, j0 + (lying ? 1 : 2) - y);
    const d = Math.min(dx, dy);
    const joint = 1 - smooth(0.02, 0.06, d);
    const each = hash((((i0 + j0) % N) + N) % N, ((((i0 - j0) % N) + N) % N) + 40);
    const grain = worn(u, v);
    return { h: (1 - joint) * (0.7 + 0.2 * smooth(0.04, 0.16, d) + (each - 0.5) * 0.16) + grain * 0.14, tone: 0.5 + (each - 0.5) * 0.24 + (grain - 0.5) * 0.18 - joint * 0.3, rough: 0.84 + joint * 0.12 };
  };
  const w5 = n(5, 109), w96 = n(96, 113);
  /** Boards 15 cm wide laid across the way, their grain drawn out along them. */
  const planks = (u: number, v: number): Sample => {
    const N = 12;
    const y = v * N;
    const board = Math.floor(y) % N;
    const fy = y - Math.floor(y);
    const cut = hash(board, 3.3);
    const end = Math.min(Math.abs(u - cut), 1 - Math.abs(u - cut));
    const gap = Math.max(1 - smooth(0.02, 0.05, Math.min(fy, 1 - fy)), 1 - smooth(0.0012, 0.003, end));
    const each = hash(board + (u > cut ? 20 : 0), 7.7);
    const along = w96(u * 0.0625 + each, v) * 0.7 + w5(u, v) * 0.3;
    return { h: (1 - gap) * (0.8 + (each - 0.5) * 0.2) + along * 0.16, tone: 0.5 + (each - 0.5) * 0.26 + (along - 0.5) * 0.34 - gap * 0.36, rough: 0.82 + gap * 0.12 };
  };
  return [asphalt, slabs, soil, lawn, setts, cobbles, concrete, gravel, blocks, planks];
}

export function makeGroundMaterials(size = 512) {
  const layers = layerFunctions();
  const data = new Uint8Array(size * size * 4 * layers.length);
  const heights = new Float32Array(size * size);
  const byte = (value: number) => Math.max(0, Math.min(255, Math.round(value * 255)));
  layers.forEach((sample, layer) => {
    const base = layer * size * size * 4;
    let toneSum = 0;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const s = sample(x / size, y / size);
        heights[y * size + x] = s.h;
        data[base + (y * size + x) * 4 + 2] = byte(s.tone);
        data[base + (y * size + x) * 4 + 3] = byte(s.rough);
        toneSum += s.tone;
      }
    }
    // The grain must not change the plate's own brightness: its mean is brought to one half.
    const shift = 0.5 - toneSum / (size * size);
    const spec = GROUND_LAYERS[layer]!;
    const texel = spec.tile / size;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const k = base + (y * size + x) * 4;
        const dx = ((heights[y * size + ((x + 1) % size)]! - heights[y * size + ((x + size - 1) % size)]!) * spec.depth) / (2 * texel);
        const dy = ((heights[((y + 1) % size) * size + x]! - heights[((y + size - 1) % size) * size + x]!) * spec.depth) / (2 * texel);
        data[k] = byte(0.5 - dx * 0.5);
        data[k + 1] = byte(0.5 - dy * 0.5);
        data[k + 2] = byte(data[k + 2]! / 255 + shift);
      }
    }
  });
  const texture = new THREE.DataArrayTexture(data, size, size, layers.length);
  texture.format = THREE.RGBAFormat;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}
