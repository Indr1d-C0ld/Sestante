import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries, toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { boxed } from "./grain.ts";
import type { V } from "./sculpt.ts";

export type Outline = THREE.Shape | [w: number, h: number, r: number];

const rounded = <T extends THREE.Path>(path: T, w: number, h: number, r: number, cx = 0, cy = 0): T => {
  const [a, b] = [w / 2, h / 2];
  const q = Math.min(r, a, b);
  path.moveTo(cx - a + q, cy - b);
  path.lineTo(cx + a - q, cy - b).absarc(cx + a - q, cy - b + q, q, -Math.PI / 2, 0, false);
  path.lineTo(cx + a, cy + b - q).absarc(cx + a - q, cy + b - q, q, 0, Math.PI / 2, false);
  path.lineTo(cx - a + q, cy + b).absarc(cx - a + q, cy + b - q, q, Math.PI / 2, Math.PI, false);
  path.lineTo(cx - a, cy - b + q).absarc(cx - a + q, cy - b + q, q, Math.PI, Math.PI * 1.5, false);
  return path;
};
export const outline = (points: [number, number][]) => new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));

/** A workbench: turned, milled and bent pieces, baked into one mesh per material. An instrument of eighty pieces costs a handful of draws. */
export class Kit {
  private parts = new Map<THREE.Material, THREE.BufferGeometry[]>();

  add(geometry: THREE.BufferGeometry, material: THREE.Material, at: V = [0, 0, 0], turn: V = [0, 0, 0], scale: V = [1, 1, 1]) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    for (const name of Object.keys(g.attributes)) if (name !== "position" && name !== "normal" && name !== "uv") g.deleteAttribute(name);
    if (geometry !== g) geometry.dispose();
    const tile = material.userData.tile as number | undefined;
    // The grain is laid before the piece is put in place: brushing follows the piece.
    if (tile) boxed(g, tile);
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)), new THREE.Vector3(...scale)));
    const list = this.parts.get(material);
    if (list) list.push(g);
    else this.parts.set(material, [g]);
    return this;
  }

  box(material: THREE.Material, size: V, at?: V, turn?: V, radius = 0.004) {
    return this.add(new RoundedBoxGeometry(size[0], size[1], size[2], 3, Math.min(radius, Math.min(...size) * 0.49)), material, at, turn);
  }

  /** A flat piece cut to an outline, its edges broken all round; `at` is its middle. `holes` are rounded windows: x, y, w, h, r. */
  plate(material: THREE.Material, shape: Outline, depth: number, bevel: number, at?: V, turn?: V, holes: [number, number, number, number, number][] = []) {
    const s = shape instanceof THREE.Shape ? shape : rounded(new THREE.Shape(), ...shape);
    for (const [x, y, w, h, r] of holes) s.holes.push(rounded(new THREE.Path(), w, h, r, x, y));
    const b = Math.min(bevel, depth * 0.49);
    const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(1e-5, depth - b * 2), bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 3, curveSegments: 10 });
    g.translate(0, 0, b - depth / 2);
    return this.add(toCreasedNormals(g, 0.62), material, at, turn);
  }

  /** Turned on a lathe about Z: pairs of radius and height. Corners sharper than a third of a right angle stay sharp. */
  turned(material: THREE.Material, profile: [number, number][], at?: V, turn?: V, sides = 48) {
    // A solid closed on the axis may be described from either end: its skin faces out all the same.
    const closed = profile[0]![0] < 1e-6 || profile.at(-1)![0] < 1e-6;
    const climb = profile.reduce((sum, [r, z], i) => (i ? sum + ((r + profile[i - 1]![0]) / 2) * (z - profile[i - 1]![1]) : 0), 0);
    if (closed && climb < 0) profile = [...profile].reverse();
    const g = new THREE.LatheGeometry(profile.map(([r, z]) => new THREE.Vector2(Math.max(r, 1e-5), z)), sides).rotateX(Math.PI / 2);
    return this.add(toCreasedNormals(g, 0.6), material, at, turn);
  }

  /** A cylinder along Z with broken edges. */
  rod(material: THREE.Material, r0: number, r1: number, length: number, at?: V, sides = 36, edge = Math.min(0.0008, length * 0.2, r0 * 0.3)) {
    const h = length / 2;
    return this.turned(material, [[0, -h], [r1 - edge, -h], [r1, -h + edge], [r0, h - edge], [r0 - edge, h], [0, h]], at, undefined, sides);
  }

  /** A grip ring with teeth cut along Z. */
  knurled(material: THREE.Material, r: number, length: number, teeth: number, at?: V, deep = r * 0.045, turn?: V) {
    const s = new THREE.Shape();
    for (let i = 0; i < teeth * 4; i++) {
      const a = (i / (teeth * 4)) * Math.PI * 2;
      const q = i % 4 < 2 ? r : r - deep;
      if (i === 0) s.moveTo(q, 0);
      else s.lineTo(Math.cos(a) * q, Math.sin(a) * q);
    }
    return this.plate(material, s, length, Math.min(0.0007, length * 0.2), at, turn);
  }

  ring(material: THREE.Material, radius: number, tube: number, at?: V, turn?: V) {
    return this.add(new THREE.TorusGeometry(radius, tube, 12, 56), material, at, turn);
  }

  /** Wire, cord or bent rod through points. */
  cord(material: THREE.Material, points: V[], r: number, segments = 32, sides = 8) {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
    const g = new THREE.TubeGeometry(curve, segments, r, sides);
    this.add(g, material);
    for (const p of [points[0]!, points.at(-1)!]) this.add(new THREE.SphereGeometry(r, sides, 5), material, p);
    return this;
  }

  /** A pan-head screw with its cross, looking at +Z unless turned. */
  screw(metal: THREE.Material, dark: THREE.Material, at: V, r = 0.0021, turn: V = [0, 0, 0]) {
    const e = new THREE.Euler(...turn);
    const lift = new THREE.Vector3(0, 0, r * 0.42).applyEuler(e);
    this.turned(metal, [[0, -r * 0.3], [r, -r * 0.3], [r, 0], [r * 0.8, r * 0.3], [0, r * 0.4]], at, turn, 18);
    const top: V = [at[0] + lift.x, at[1] + lift.y, at[2] + lift.z];
    const a = (at[0] * 911 + at[1] * 373) % 1.5;
    for (const k of [0, Math.PI / 2]) this.box(dark, [r * 1.15, r * 0.26, r * 0.1], top, [turn[0], turn[1], turn[2] + a + k], r * 0.02);
    return this;
  }

  /** A shirt button, looking at −Z. */
  disc(material: THREE.Material, r: number, depth: number, at: V) {
    return this.turned(material, [[0, depth * 0.1], [r * 0.62, depth * 0.1], [r * 0.74, -depth * 0.5], [r * 0.92, -depth * 0.5], [r, -depth * 0.2], [r, depth * 0.5], [0, depth * 0.5]].map(([a, b]) => [a!, b!] as [number, number]), at, undefined, 20);
  }

  /** The frame of a buckle. */
  frame(material: THREE.Material, w: number, h: number, t: number, at: V, turn?: V) {
    return this.plate(material, [w, h, t * 1.3], t * 0.8, t * 0.3, at, turn, [[0, 0, w - t * 2, h - t * 2, t * 0.6]]);
  }

  /** `own` collects the geometries, for whoever has to free them. */
  build(own?: THREE.BufferGeometry[]) {
    const group = new THREE.Group();
    for (const [material, list] of this.parts) {
      const merged = mergeGeometries(list)!;
      own?.push(merged);
      const mesh = new THREE.Mesh(merged, material);
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      group.add(mesh);
      for (const g of list) g.dispose();
    }
    return group;
  }
}
