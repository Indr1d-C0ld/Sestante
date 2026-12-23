import * as THREE from "three";
import type { CSM } from "three/addons/csm/CSM.js";
import { mergeGeometries, mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import type { TreeInstance } from "../field/load.ts";
import { PLATE_GLSL, shade, U } from "./shading.ts";

function leafTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, 256, 256);
  let seed = 7;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  // A spray of twigs, each with its leaves in pairs: from a few metres one reads leaves, not dots.
  const leaf = (x: number, y: number, angle: number, size: number, light: number) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = `rgb(${255 * light} ${255 * light} ${255 * light})`;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(size * 0.5, -size * 0.46, size, 0);
    ctx.quadraticCurveTo(size * 0.5, size * 0.46, 0, 0);
    ctx.fill();
    ctx.strokeStyle = `rgba(255,255,255,${0.25 * light})`;
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(size * 0.9, 0);
    ctx.stroke();
    ctx.restore();
  };
  for (let twig = 0; twig < 26; twig++) {
    const angle = (twig / 26) * Math.PI * 2 + rand() * 0.5;
    const reach = 62 + rand() * 58;
    const curl = (rand() - 0.5) * 1.1;
    for (let k = 2; k < 13; k++) {
      const t = k / 12;
      const along = angle + curl * t;
      const x = 128 + Math.cos(along) * reach * t;
      const y = 128 + Math.sin(along) * reach * t;
      for (const side of [-1, 1]) leaf(x, y, along + side * (0.65 + rand() * 0.5), 9 + rand() * 9, 0.5 + rand() * 0.5);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.anisotropy = 4;
  return texture;
}

function noise3(x: number, y: number, z: number) {
  const n = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453;
  return n - Math.floor(n);
}

type Bough = { x: number; y: number; z: number; r: number };

/** A crown is a handful of boughs, each a rounded mass of its own: together they give the broken outline of a real tree. */
function boughs(count: number, seed: number): Bough[] {
  const out: Bough[] = [{ x: 0, y: 0.12, z: 0, r: 0.62 }];
  for (let i = 0; i < count; i++) {
    const a = i * 2.399 + noise3(i, 21, seed) * 0.8;
    const y = -0.62 + (1.32 * (i + 0.5)) / count + (noise3(i, 22, seed) - 0.5) * 0.2;
    const out0 = Math.sqrt(Math.max(0.05, 1 - y * y)) * (0.5 + noise3(i, 23, seed) * 0.16);
    out.push({ x: Math.cos(a) * out0, y, z: Math.sin(a) * out0, r: 0.32 + noise3(i, 24, seed) * 0.16 });
  }
  return out;
}

/** Near crown: cards on the skin of the boughs, with normals pointing out of each, so every mass shades as a volume. */
function cardCrown(cards: number, flatten: number, offsetY: number, seedBase = 1) {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const shadeC: number[] = [];
  const index: number[] = [];
  const masses = boughs(9, seedBase);
  const weight = masses.map((m) => m.r * m.r);
  const total = weight.reduce((a, b) => a + b, 0);
  for (let i = 0; i < cards; i++) {
    let pick = noise3(i, 9, seedBase) * total;
    let k = 0;
    while (k < masses.length - 1 && pick > weight[k]!) pick -= weight[k++]!;
    const m = masses[k]!;
    const u = noise3(i, 1, seedBase) * 1.8 - 0.8;
    const t = noise3(i, 2, seedBase) * Math.PI * 2;
    const r = 0.72 + 0.3 * noise3(i, 3, seedBase);
    const s = Math.sqrt(Math.max(0, 1 - u * u));
    const dx = Math.cos(t) * s;
    const dz = Math.sin(t) * s;
    const cx = m.x + dx * m.r * r;
    const cy = (m.y + u * m.r * r) * flatten;
    const cz = m.z + dz * m.r * r;
    const size = 0.14 + noise3(i, 4, seedBase) * 0.09;
    // Half the bough's own outward direction, half the whole crown's.
    const nx0 = dx * 0.7 + cx * 0.6;
    const ny0 = u * 0.7 + cy * 0.6 + 0.3;
    const nz0 = dz * 0.7 + cz * 0.6;
    const len = Math.hypot(nx0, ny0, nz0) || 1;
    const nx = nx0 / len;
    const ny = ny0 / len;
    const nz = nz0 / len;
    // Random in-plane orientation in the tangent of the crown, tilted a bit so it never turns edge-on all at once.
    const ax = noise3(i, 5, seedBase) * 2 - 1;
    const ay = noise3(i, 6, seedBase) * 2 - 1;
    const az = noise3(i, 7, seedBase) * 2 - 1;
    const tx = ay * nz - az * ny + nx * (ax * 0.5);
    const ty = az * nx - ax * nz + ny * (ay * 0.5);
    const tz = ax * ny - ay * nx + nz * (az * 0.5);
    const tLen = Math.hypot(tx, ty, tz) || 1;
    const ux = tx / tLen;
    const uy = ty / tLen;
    const uz = tz / tLen;
    const vx = ny * uz - nz * uy;
    const vy = nz * ux - nx * uz;
    const vz = nx * uy - ny * ux;
    const base = pos.length / 3;
    // Between the boughs, and under the crown, little light arrives: baked occlusion gives the masses their volume.
    const depth = Math.min(1, Math.hypot(cx, cy / Math.max(flatten, 0.1), cz));
    const ao = (0.35 + 0.65 * depth * depth) * (0.66 + 0.34 * Math.min(1, Math.max(0, u * 0.5 + 0.55)));
    for (const [a, b] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const) {
      pos.push(cx + (ux * a + vx * b) * size, cy + offsetY + (uy * a + vy * b) * size, cz + (uz * a + vz * b) * size);
      nor.push(nx, ny, nz);
      uv.push((a + 1) / 2, (b + 1) / 2);
      shadeC.push(ao, ao, ao);
    }
    index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute("color", new THREE.Float32BufferAttribute(shadeC, 3));
  g.setIndex(index);
  return g;
}

function coneCards(cards: number) {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const index: number[] = [];
  for (let i = 0; i < cards; i++) {
    const t = Math.pow(noise3(i, 11, 3), 0.75);
    const spread = (1 - t) * Math.sqrt(noise3(i, 12, 3));
    const a = noise3(i, 13, 3) * Math.PI * 2;
    const cx = Math.cos(a) * spread;
    const cz = Math.sin(a) * spread;
    const cy = -0.5 + t * 1.75;
    const size = 0.1 + (1 - t) * 0.2;
    const len = Math.hypot(cx, 0.45, cz) || 1;
    const nx = cx / len;
    const ny = 0.45 / len;
    const nz = cz / len;
    const tilt = 0.5 + noise3(i, 14, 3) * 0.5;
    const ux = -nz;
    const uz = nx;
    const base = pos.length / 3;
    const shade = 0.5 + 0.5 * (spread / Math.max(1 - t, 0.05));
    for (const [p, q] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const) {
      pos.push(cx + ux * p * size + nx * q * size * 0.3, cy + q * size * 1.6 * tilt, cz + uz * p * size + nz * q * size * 0.3);
      nor.push(nx, ny, nz);
      uv.push((p + 1) / 2, (q + 1) / 2);
      col.push(shade, shade, shade);
    }
    index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(index);
  return g;
}

/** Far crown: a lumpy solid, no alpha, a few dozen triangles. */
function solidCrown(detail: number, flatten: number, offsetY: number, seedBase = 2) {
  const raw = new THREE.IcosahedronGeometry(1, detail);
  raw.deleteAttribute("uv");
  raw.deleteAttribute("normal");
  const g = mergeVertices(raw, 1e-3);
  const p = g.getAttribute("position") as THREE.BufferAttribute;
  // The same boughs as the near crown, wrapped: the change of detail keeps the outline.
  const masses = boughs(9, seedBase);
  for (let i = 0; i < p.count; i++) {
    const d = new THREE.Vector3(p.getX(i), p.getY(i), p.getZ(i)).normalize();
    let reach = 0.3;
    for (const m of masses) {
      const along = d.x * m.x + d.y * m.y + d.z * m.z;
      const miss = m.x * m.x + m.y * m.y + m.z * m.z - along * along;
      const edge = m.r * 1.12;
      if (miss < edge * edge) reach = Math.max(reach, along + Math.sqrt(edge * edge - miss));
    }
    p.setXYZ(i, d.x * reach, d.y * reach * flatten + offsetY, d.z * reach);
  }
  g.computeVertexNormals();
  return g;
}

function coneCrown(radial: number, layers: number, offsetY: number) {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < layers; i++) {
    const t = i / layers;
    const cone = new THREE.ConeGeometry(1 - t * 0.72, (1.5 / layers) * 1.5, radial, 1, true);
    cone.translate(0, offsetY + t * 1.35 - 0.45, 0);
    parts.push(cone);
  }
  return mergeGeometries(parts)!;
}

const SWAY = /* glsl */ `
  {
    float phase = instanceMatrix[3][0] * .13 + instanceMatrix[3][2] * .17;
    float bend = max(position.y, 0.);
    float sway = sin(uTime * 1.1 + phase) * .6 + sin(uTime * 2.7 + phase * 1.7) * .25 + sin(uTime * 5.3 + phase * 3.) * .08;
    transformed.xz += uWindVec * bend * bend * sway * uWindAmp * .022;
  }
`;

type Kind = { near: THREE.InstancedMesh; far: THREE.InstancedMesh; capacity: number };

export class Forest {
  private provenance = false;
  readonly group = new THREE.Group();
  private kinds: Kind[] = [];
  private trunks: THREE.InstancedMesh;
  private trees: TreeInstance[] = [];
  private density = 1;
  private nearRadius = 70;
  private lastX = Infinity;
  private lastZ = Infinity;
  private dummy = new THREE.Object3D();
  private color = new THREE.Color();
  private leafTone = new THREE.Color();
  private heightAt: (x: number, z: number) => number;

  constructor(trees: TreeInstance[], heightAt: (x: number, z: number) => number, csm: CSM | null) {
    this.heightAt = heightAt;
    const leaf = leafTexture();
    const nearMaterial = shade(
      new THREE.MeshStandardMaterial({ map: leaf, alphaTest: 0.36, side: THREE.DoubleSide, roughness: 0.78, metalness: 0, envMapIntensity: 0.6, vertexColors: true }),
      { key: "leaves", vertexBegin: SWAY },
      csm,
    );
    const farMaterial = shade(
      new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, envMapIntensity: 0.55, flatShading: false }),
      {
        key: "crowns",
        vertexBegin: SWAY,
        // Solid crowns get their leafiness from world-space noise, so they do not read as polygons.
        afterRoughness: /* glsl */ `
          {
            float leafy = texture2D(uNoise, vW.xz * .23 + vW.y * .19).b * .6 + texture2D(uNoise, vW.zx * .9 + vW.y * .7).a * .4;
            diffuseColor.rgb *= .46 + leafy * 1.1;
          }`,
      },
      csm,
    );
    const trunkMaterial = shade(
      new THREE.MeshStandardMaterial({ color: 0x4b3f33, roughness: 0.95, metalness: 0 }),
      { key: "trunks", afterRoughness: `diffuseColor.rgb *= .55 + texture2D(uNoise, vec2(atan(vW.x, vW.z) * 3., vW.y * .35)).b * .95;` },
      csm,
    );

    const capacity = Math.max(32, trees.length);
    const shapes = [
      { near: cardCrown(340, 0.86, 0), far: solidCrown(3, 0.86, 0, 1) },
      { near: coneCards(210), far: coneCrown(6, 2, -0.1) },
      { near: cardCrown(170, 0.82, 0, 5), far: solidCrown(2, 0.82, 0, 5) },
    ];
    this.kinds = shapes.map((shape) => {
      const near = new THREE.InstancedMesh(shape.near, nearMaterial, capacity);
      const far = new THREE.InstancedMesh(shape.far, farMaterial, capacity);
      near.castShadow = far.castShadow = true;
      near.receiveShadow = far.receiveShadow = true;
      near.frustumCulled = far.frustumCulled = false;
      near.count = far.count = 0;
      this.group.add(near, far);
      return { near, far, capacity };
    });
    const stem = new THREE.CylinderGeometry(0.62, 1, 1, 9, 1, true);
    stem.translate(0, 0.5, 0);
    // Limbs up into the crown, in the stem's own units: a trunk is some eighteen times thinner than its crown.
    const limbs = [0, 1, 2, 3, 4].map((i) => {
      const from = new THREE.Vector3(0, 0.62 + i * 0.07, 0);
      const angle = i * 2.399;
      const reach = 6 + (i % 3) * 2;
      const limb = new THREE.CylinderGeometry(0.16, 0.42, 1, 5, 1, true);
      const p = limb.getAttribute("position") as THREE.BufferAttribute;
      for (let k = 0; k < p.count; k++) {
        const t = p.getY(k) + 0.5;
        // Section kept across the limb's horizontal run; its rise is in units of the stem's height.
        p.setXYZ(k, Math.cos(angle) * reach * t - Math.sin(angle) * p.getX(k), from.y + t * 0.3 + p.getZ(k) * 0.03, Math.sin(angle) * reach * t + Math.cos(angle) * p.getX(k));
      }
      limb.computeVertexNormals();
      return limb;
    });
    const trunkGeo = mergeGeometries([stem, ...limbs])!;
    this.trunks = new THREE.InstancedMesh(trunkGeo, trunkMaterial, capacity);
    this.trunks.castShadow = true;
    this.trunks.frustumCulled = false;
    this.trunks.count = 0;
    this.group.add(this.trunks);
    this.setTrees(trees);
  }

  setTrees(trees: TreeInstance[]) {
    this.trees = trees;
    this.lastX = Infinity;
  }

  /** Mapped trees and crowns read from the plate, in the provenance colours. */
  setProvenance(on: boolean) {
    this.provenance = on;
    this.lastX = Infinity;
  }

  setDetail(density: number, nearRadius: number) {
    this.density = density;
    this.nearRadius = nearRadius;
    this.lastX = Infinity;
  }

  /** Reassigns instances between card and solid LOD when the observer has walked a few metres. */
  update(x: number, z: number) {
    // The rebuild touches every instance: at 5 m it showed as a hitch in dense parks, and at this distance nobody sees a crown change detail.
    if (Math.hypot(x - this.lastX, z - this.lastZ) < 12) return;
    this.lastX = x;
    this.lastZ = z;
    const near2 = this.nearRadius * this.nearRadius;
    const counts = this.kinds.map(() => ({ near: 0, far: 0 }));
    let trunks = 0;
    const dummy = this.dummy;
    const color = this.color;
    let index = 0;
    for (const tree of this.trees) {
      index++;
      // Thinning is stable: the same trees vanish first whichever way one walks.
      const keep = tree.source === "osm" || ((index * 2654435761) >>> 0) / 4294967295 < this.density;
      if (!keep) continue;
      const kind = this.kinds[tree.kind] ?? this.kinds[0]!;
      const slot = counts[tree.kind] ?? counts[0]!;
      const d2 = (tree.x - x) ** 2 + (tree.z - z) ** 2;
      const near = d2 < near2;
      const mesh = near ? kind.near : kind.far;
      const i = near ? slot.near++ : slot.far++;
      if (i >= kind.capacity) continue;
      const ground = this.heightAt(tree.x, tree.z);
      const r = tree.r;
      const crownH = tree.kind === 1 ? tree.h * 0.86 : Math.min(tree.h * 0.72, Math.max(r * 1.7, tree.h * 0.55));
      const crownCenter = ground + tree.h - crownH * 0.5;
      dummy.position.set(tree.x, tree.kind === 1 ? ground + tree.h * 0.14 + crownH * 0.34 : crownCenter, tree.z);
      dummy.rotation.set(0, (index * 2.399) % 6.283, 0);
      if (tree.kind === 1) dummy.scale.set(r, crownH * 0.68, r);
      else if (near) dummy.scale.set(r * 0.94, crownH * 0.5, r * 0.94);
      else dummy.scale.set(r * 1.02, crownH * 0.56, r * 1.02);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      // Plate colours are shadowed reflectance seen through haze: lift them toward leaf albedo.
      const [cr, cg, cb] = tree.color;
      color.setRGB(Math.pow(cr, 2.2) * 1.55 + 0.016, Math.pow(cg, 2.2) * 1.75 + 0.03, Math.pow(cb, 2.2) * 1.15 + 0.008);
      if (near && tree.kind !== 1) color.multiplyScalar(1.5);
      else if (!near) color.multiplyScalar(0.66);
      // Winter plates show bare, pale crowns, and roofs under a crown lend it their tone: leaves stay as dark as leaves.
      const level = color.r * 0.3 + color.g * 0.6 + color.b * 0.1;
      const cap = near ? 0.17 : 0.11;
      if (level > cap) color.multiplyScalar(cap / level);
      const tone = Math.min(level, cap);
      color.lerp(this.leafTone.setRGB(tone * 0.72, tone * 1.22, tone * 0.42), 0.35);
      if (this.provenance) {
        if (tree.source === "osm") color.setRGB(0.041, 0.242, 0.783);
        else color.setRGB(0.694, 0.1, 0.019);
      }
      mesh.setColorAt(i, color);
      if (d2 < near2 * 9 && trunks < this.trunks.instanceMatrix.count) {
        const trunkR = Math.max(0.07, r * 0.035 + tree.h * 0.008);
        dummy.position.set(tree.x, ground - 0.2, tree.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(trunkR, tree.kind === 1 ? tree.h * 0.8 : Math.max(tree.h - crownH * 0.65, tree.h * 0.5), trunkR);
        dummy.updateMatrix();
        this.trunks.setMatrixAt(trunks++, dummy.matrix);
      }
    }
    this.kinds.forEach((kind, k) => {
      const slot = counts[k]!;
      kind.near.count = Math.min(slot.near, kind.capacity);
      kind.far.count = Math.min(slot.far, kind.capacity);
      kind.near.instanceMatrix.needsUpdate = true;
      kind.far.instanceMatrix.needsUpdate = true;
      if (kind.near.instanceColor) kind.near.instanceColor.needsUpdate = true;
      if (kind.far.instanceColor) kind.far.instanceColor.needsUpdate = true;
    });
    this.trunks.count = trunks;
    this.trunks.instanceMatrix.needsUpdate = true;
  }
}

/** Grass tufts live in a window around the observer, and only where the plate says there is a lawn. */
export class Meadow {
  readonly mesh: THREE.InstancedMesh;
  private lastX = Infinity;
  private lastZ = Infinity;
  private dummy = new THREE.Object3D();
  private classData: Uint8Array;
  private cw: number;
  private ch: number;
  private halfX: number;
  private halfZ: number;
  density = 0.5;

  constructor(classMap: Uint8Array, cw: number, ch: number, halfX: number, halfZ: number, private heightAt: (x: number, z: number) => number, csm: CSM | null) {
    this.classData = classMap;
    this.cw = cw;
    this.ch = ch;
    this.halfX = halfX;
    this.halfZ = halfZ;
    const parts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 3; i++) {
      const blade = new THREE.PlaneGeometry(0.9, 0.5, 1, 2);
      const p = blade.getAttribute("position") as THREE.BufferAttribute;
      for (let k = 0; k < p.count; k++) {
        const up = (p.getY(k) + 0.25) / 0.5;
        p.setY(k, up * 0.5);
        p.setZ(k, up * up * 0.14);
      }
      blade.rotateY((i * Math.PI) / 3);
      parts.push(blade);
    }
    const geometry = mergeGeometries(parts)!;
    geometry.computeVertexNormals();
    const n = geometry.getAttribute("normal") as THREE.BufferAttribute;
    for (let k = 0; k < n.count; k++) n.setXYZ(k, 0, 1, 0);
    const material = shade(
      new THREE.MeshStandardMaterial({ map: grassTexture(), alphaTest: 0.38, side: THREE.DoubleSide, roughness: 0.95, metalness: 0, envMapIntensity: 0.5 }),
      {
        key: "grass",
        vertexPars: PLATE_GRASS_VERT,
        vertexBegin: /* glsl */ `
          {
            float phase = instanceMatrix[3][0] * .4 + instanceMatrix[3][2] * .5;
            float bend = position.y * position.y;
            transformed.xz += uWindVec * bend * (sin(uTime * 2.3 + phase) + .6 * sin(uTime * 4.1 + phase * 1.3)) * uWindAmp * .22;
            vec2 wxz = (modelMatrix * instanceMatrix * vec4(0., 0., 0., 1.)).xz;
            vTuftUv = vec2(wxz.x, -wxz.y) / uHalf * .5 + .5;
            vTuftH = position.y;
          }`,
        fragmentPars: /* glsl */ `
          uniform sampler2D uPlate, uGain;
          uniform float uDeshadow;
          varying vec2 vTuftUv;
          varying float vTuftH;`,
        map: /* glsl */ `
          vec4 tex = texture2D(map, vMapUv);
          vec3 ground = texture2D(uPlate, vTuftUv).rgb;
          if (uDeshadow > .5) { vec4 fillG = texture2D(uGain, vec2(clamp(vTuftUv.x, .001, .999) * .5, vTuftUv.y)); ground = mix(ground, pow(fillG.rgb, vec3(2.2)), fillG.a); }
          float g = dot(ground, vec3(.3, .6, .1));
          diffuseColor.a *= tex.a;
          diffuseColor.rgb = mix(ground, vec3(g * .8, g * 1.25, g * .42), .4) * mix(.75, 1.5, vTuftH * 2.) * tex.rgb;
        `,
      },
      csm,
    );
    this.mesh = new THREE.InstancedMesh(geometry, material, 26000);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = false;
    this.mesh.count = 0;
  }

  setClass(classMap: Uint8Array) {
    this.classData = classMap;
    this.lastX = Infinity;
  }

  update(x: number, z: number) {
    if (Math.hypot(x - this.lastX, z - this.lastZ) < 6) return;
    this.lastX = x;
    this.lastZ = z;
    this.mesh.count = 0;
    if (this.density <= 0.01) return;
    const radius = 22 + this.density * 30;
    const step = 0.9 / Math.sqrt(this.density);
    const dummy = this.dummy;
    const { classData, cw, ch, halfX, halfZ } = this;
    let count = 0;
    const gx0 = Math.floor((x - radius) / step);
    const gz0 = Math.floor((z - radius) / step);
    const cells = Math.ceil((radius * 2) / step);
    for (let j = 0; j < cells && count < this.mesh.instanceMatrix.count; j++) {
      for (let i = 0; i < cells && count < this.mesh.instanceMatrix.count; i++) {
        const cx = (gx0 + i) * step;
        const cz = (gz0 + j) * step;
        const hash = noise3(gx0 + i, gz0 + j, 3);
        const px = cx + (hash - 0.5) * step;
        const pz = cz + (noise3(gx0 + i, gz0 + j, 9) - 0.5) * step;
        const d2 = (px - x) ** 2 + (pz - z) ** 2;
        if (d2 > radius * radius) continue;
        const u = (px + halfX) / (2 * halfX);
        const v = (pz + halfZ) / (2 * halfZ);
        if (u < 0 || v < 0 || u >= 1 || v >= 1) continue;
        const k = (Math.floor(v * ch) * cw + Math.floor(u * cw)) * 4;
        if (classData[k + 1]! < 128) continue;
        const scale = 0.7 + hash * 0.85;
        dummy.position.set(px, this.heightAt(px, pz) - 0.02, pz);
        dummy.rotation.set(0, hash * 6.28, 0);
        dummy.scale.set(scale, scale * (0.8 + hash * 0.5), scale);
        dummy.updateMatrix();
        this.mesh.setMatrixAt(count++, dummy.matrix);
      }
    }
    this.mesh.count = count;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

const PLATE_GRASS_VERT = /* glsl */ `
  uniform vec2 uHalf;
  varying vec2 vTuftUv;
  varying float vTuftH;
`;

function grassTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  let seed = 19;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let i = 0; i < 46; i++) {
    const x = rand() * 128;
    const h = 42 + rand() * 82;
    const lean = (rand() - 0.5) * 20;
    const shade = 0.72 + rand() * 0.5;
    ctx.fillStyle = `rgb(${200 * shade} ${235 * shade} ${150 * shade})`;
    ctx.beginPath();
    ctx.moveTo(x - 2.2, 128);
    ctx.quadraticCurveTo(x + lean * 0.2, 128 - h * 0.6, x + lean, 128 - h);
    ctx.quadraticCurveTo(x + lean * 0.3, 128 - h * 0.5, x + 2.2, 128);
    ctx.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

void U;
