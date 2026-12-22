import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * The instruments as things held in the hand, in true measures, metres. Everything is built here from primitives: no
 * downloaded models. A model faces the eye with +Z; what points at the world points to −Z.
 */

type V = [number, number, number];

export type Paint = {
  glove: THREE.Material; trim: THREE.Material; skin: THREE.Material; sleeve: THREE.Material; body: THREE.Material; rubber: THREE.Material; accent: THREE.Material;
  metal: THREE.Material; brass: THREE.Material; glass: THREE.Material; wood: THREE.Material; red: THREE.Material; white: THREE.Material;
};

export function makePaint(shirt: string, skin: string): Paint {
  const m = (color: THREE.ColorRepresentation, roughness: number, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness, side: THREE.DoubleSide });
  return {
    glove: m(0x4b4336, 0.88), trim: m(0x2a2a26, 0.8), skin: m(skin, 0.6), sleeve: m(shirt, 0.92), body: m(0x272c2e, 0.5), rubber: m(0x141617, 0.86), accent: m(0xb8602a, 0.6),
    metal: m(0xb4b6b4, 0.32, 0.85), brass: m(0xb68c46, 0.34, 0.85), glass: m(0x0b1a20, 0.06, 0.1), wood: m(0x7a5432, 0.7), red: m(0xb23a20, 0.5), white: m(0xe6e2d6, 0.55),
  };
}

/** Collects pieces and bakes them into one mesh per material: a tool of forty pieces costs a handful of draws. */
export class Kit {
  private parts = new Map<THREE.Material, THREE.BufferGeometry[]>();

  add(geometry: THREE.BufferGeometry, material: THREE.Material, at: V = [0, 0, 0], turn: V = [0, 0, 0], scale: V = [1, 1, 1]) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    for (const name of Object.keys(g.attributes)) if (name !== "position" && name !== "normal" && name !== "uv") g.deleteAttribute(name);
    g.morphAttributes = {};
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)), new THREE.Vector3(...scale)));
    const list = this.parts.get(material);
    if (list) list.push(g);
    else this.parts.set(material, [g]);
    return this;
  }

  box(material: THREE.Material, size: V, at?: V, turn?: V, radius = 0.004) {
    return this.add(new RoundedBoxGeometry(size[0], size[1], size[2], 3, Math.min(radius, Math.min(...size) * 0.49)), material, at, turn);
  }

  /** A cylinder along Z. */
  rod(material: THREE.Material, r0: number, r1: number, length: number, at?: V, sides = 28) {
    return this.add(new THREE.CylinderGeometry(r0, r1, length, sides).rotateX(Math.PI / 2), material, at);
  }

  ring(material: THREE.Material, radius: number, tube: number, at?: V, turn?: V) {
    return this.add(new THREE.TorusGeometry(radius, tube, 10, 40), material, at, turn);
  }

  /** A limb through points, tapering from r0 to r1, round at every joint. */
  limb(material: THREE.Material, points: V[], r0: number, r1 = r0) {
    const n = points.length - 1;
    for (let i = 0; i <= n; i++) {
      const r = r0 + ((r1 - r0) * i) / n;
      this.add(new THREE.SphereGeometry(r, 12, 9), material, points[i]);
      if (i === n) break;
      const a = new THREE.Vector3(...points[i]!);
      const b = new THREE.Vector3(...points[i + 1]!);
      const q = r0 + ((r1 - r0) * (i + 1)) / n;
      const g = new THREE.CylinderGeometry(q, r, a.distanceTo(b), 12, 1, true);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
      this.add(g, material, a.add(b).multiplyScalar(0.5).toArray() as V);
    }
    return this;
  }

  build() {
    const group = new THREE.Group();
    for (const [material, list] of this.parts) {
      const mesh = new THREE.Mesh(mergeGeometries(list)!, material);
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      group.add(mesh);
      for (const g of list) g.dispose();
    }
    return group;
  }
}

export type ScreenSpec = { w: number; h: number; px: number; py: number };

export type Model = {
  group: THREE.Group;
  /** Face painted with the live reading. */
  screen?: { mesh: THREE.Mesh; canvas: HTMLCanvasElement; texture: THREE.CanvasTexture };
  /** Printed face of a dial, repainted only when its scale changes. */
  dial?: { canvas: HTMLCanvasElement; texture: THREE.CanvasTexture };
  /** Turns about Z with the reading. */
  needle?: THREE.Object3D;
  second?: THREE.Object3D;
  third?: THREE.Object3D;
  /** Turns by itself with the wind. */
  rotor?: THREE.Object3D;
  thumb?: THREE.Object3D;
  /** How it rests in view, and how it moves when used. */
  pose: PoseName;
  use: "press" | "strike" | "plant" | "twist" | "point";
};

export type PoseName = "device" | "tablet" | "dial" | "watch" | "torch" | "staff" | "optic" | "point";

function face(width: number, height: number, w: number, h: number, glowing: boolean) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const material = glowing
    ? new THREE.MeshStandardMaterial({ color: 0x050706, roughness: 0.3, emissive: 0xffffff, emissiveMap: texture, emissiveIntensity: 1 })
    : new THREE.MeshStandardMaterial({ map: texture, roughness: 0.7 });
  const mesh: THREE.Mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
  mesh.frustumCulled = false;
  mesh.receiveShadow = !glowing;
  return { mesh, canvas, texture };
}

/**
 * The right hand around the edge of something flat and upright, w × h × d, gripped at height y. The thumb is its own piece: it presses.
 * With `around` false the fingers stay behind, as one holds a tablet: round the front they would cover its screen.
 */
function flatGrip(group: THREE.Group, p: Paint, w: number, d: number, y: number, around = true) {
  const kit = new Kit();
  const back = -d / 2;
  for (let i = 0; i < 4; i++) {
    const fy = y + 0.03 - i * 0.0195;
    const short = i === 3 ? 0.004 : i === 0 ? 0.002 : 0;
    if (!around) {
      kit.limb(p.glove, [[w * 0.2, fy - 0.004, back - 0.013], [-w * 0.5, fy + 0.002, back - 0.0125], [-w * 1.05 + short * 3, fy + 0.007, back - 0.0095]], 0.0096, 0.0082);
      continue;
    }
    kit.limb(p.glove, [[w * 0.2, fy - 0.004, back - 0.013], [-w / 2 - 0.004, fy, back - 0.008], [-w / 2 - 0.0095, fy + 0.001, 0]], 0.0096, 0.0092);
    kit.limb(p.glove, [[-w / 2 - 0.0095, fy + 0.001, 0], [-w / 2 + 0.004 - short, fy + 0.001, d / 2 + 0.0055]], 0.0092, 0.0078);
    kit.box(p.trim, [0.012, 0.0125, 0.006], [-w / 2 - 0.0165, fy + 0.0005, back * 0.6], [0, Math.PI / 2, 0], 0.002);
  }
  kit.box(p.glove, [0.07, 0.092, 0.03], [w / 2 - 0.03, y - 0.008, back - 0.02], [0, 0.12, 0.08], 0.014);
  kit.limb(p.glove, [[w / 2 - 0.012, y - 0.04, back - 0.016], [w / 2 + 0.012, y - 0.085, back + 0.006]], 0.026, 0.025);
  arm(kit, p, [w / 2 + 0.014, y - 0.09, back + 0.008], [w / 2 + 0.085, y - 0.3, 0.24]);
  group.add(kit.build());
  const thumb = new Kit();
  thumb.limb(p.glove, [[0, -0.05, back - 0.004], [0.007, -0.026, 0.001]], 0.0135, 0.0118);
  thumb.limb(p.glove, [[0.007, -0.026, 0.001], [-0.003, -0.004, d / 2 + 0.008], [-0.013, 0.012, d / 2 + 0.0085]], 0.0118, 0.0088);
  const moving = thumb.build();
  moving.position.set(w / 2 + 0.008, y, 0);
  group.add(moving);
  return moving;
}

/** Cuff, then sleeve, from the wrist towards the elbow. */
function arm(kit: Kit, p: Paint, wrist: V, elbow: V) {
  const at = (t: number): V => [wrist[0] + (elbow[0] - wrist[0]) * t, wrist[1] + (elbow[1] - wrist[1]) * t, wrist[2] + (elbow[2] - wrist[2]) * t];
  kit.limb(p.glove, [wrist, at(0.16)], 0.0255, 0.029);
  kit.limb(p.trim, [at(0.13), at(0.17)], 0.0305, 0.0305);
  kit.limb(p.sleeve, [at(0.2), at(0.6), at(1.05)], 0.033, 0.046);
  kit.limb(p.sleeve, [at(0.19), at(0.23)], 0.0355, 0.0355);
}

/** The right fist around a shaft of radius r lying along Z. */
function fist(kit: Kit, p: Paint, r: number, z = 0) {
  const R = r + 0.0085;
  const on = (deg: number, zz: number, out = 0): V => [Math.cos((deg * Math.PI) / 180) * (R + out), Math.sin((deg * Math.PI) / 180) * (R + out), zz];
  for (let i = 0; i < 4; i++) {
    const zz = z + 0.03 - i * 0.0196;
    kit.limb(p.glove, [on(18, zz, 0.004), on(72, zz, 0.003), on(128, zz, 0.0015), on(182, zz), on(232, zz)], 0.0102, 0.0084);
    kit.box(p.trim, [0.011, 0.006, 0.0125], on(72, zz, 0.0115), [0, 0, (-18 * Math.PI) / 180], 0.002);
  }
  kit.limb(p.glove, [[R + 0.004, -0.012, z + 0.035], [R * 0.4, -R - 0.004, z + 0.01], [-R * 0.55, -R * 0.85, z - 0.022]], 0.0135, 0.0095);
  kit.box(p.glove, [0.03, 0.05, 0.088], [R + 0.012, -0.006, z + 0.004], [0, 0, 0.1], 0.013);
  kit.limb(p.glove, [[R + 0.01, -0.008, z + 0.035], [R + 0.012, -0.018, z + 0.075]], 0.025, 0.0245);
  arm(kit, p, [R + 0.012, -0.02, z + 0.08], [R + 0.06, -0.15, z + 0.33]);
}

function handheld(p: Paint, opts: { w?: number; h?: number; d?: number; top?: (kit: Kit, h: number) => void; rotor?: (p: Paint, h: number) => THREE.Object3D; accent?: THREE.Material }): Model {
  const { w = 0.074, h = 0.142, d = 0.026 } = opts;
  const group = new THREE.Group();
  const kit = new Kit();
  kit.box(opts.accent ?? p.accent, [w, h, d * 0.72], [0, 0, 0], undefined, 0.009);
  kit.box(p.body, [w - 0.006, h - 0.006, d], [0, 0, 0.0006], undefined, 0.007);
  kit.box(p.rubber, [w - 0.012, h * 0.5 + 0.004, 0.003], [0, h * 0.17, d / 2], undefined, 0.0014);
  for (let i = 0; i < 3; i++) kit.box(i === 1 ? p.accent : p.rubber, [0.015, 0.0085, 0.004], [(i - 1) * 0.02, -h * 0.19, d / 2 + 0.0006], undefined, 0.0018);
  for (let i = 0; i < 4; i++) kit.box(p.rubber, [w + 0.0012, 0.0035, d * 0.6], [0, -h * 0.28 - i * 0.008, 0], undefined, 0.0015);
  opts.top?.(kit, h);
  group.add(kit.build());
  const screen = face(w - 0.018, h * 0.5 - 0.002, 320, Math.round((320 * (h * 0.5 - 0.002)) / (w - 0.018)), true);
  screen.mesh.position.set(0, h * 0.17, d / 2 + 0.0019);
  group.add(screen.mesh);
  const rotor = opts.rotor?.(p, h);
  if (rotor) group.add(rotor);
  const thumb = flatGrip(group, p, w, d, -h * 0.24);
  return { group, screen, thumb, rotor, pose: "device", use: "press" };
}

function tablet(p: Paint, w = 0.205, h = 0.142, extra?: (kit: Kit) => void): Model {
  const d = 0.014;
  const group = new THREE.Group();
  const kit = new Kit();
  kit.box(p.body, [w, h, d], undefined, undefined, 0.007);
  for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) kit.box(p.accent, [0.024, 0.024, d + 0.004], [(x * (w - 0.02)) / 2, (y * (h - 0.02)) / 2, 0], undefined, 0.006);
  extra?.(kit);
  group.add(kit.build());
  const screen = face(w - 0.022, h - 0.024, 640, Math.round((640 * (h - 0.024)) / (w - 0.022)), true);
  screen.mesh.position.z = d / 2 + 0.0007;
  group.add(screen.mesh);
  // Held by its right edge: the hand grips a strip of it, not its whole width.
  const holder = new THREE.Group();
  const thumb = flatGrip(holder, p, 0.05, d, -0.012, false);
  holder.children[0]!.position.z = -0.001;
  holder.position.x = w / 2 - 0.022;
  group.add(holder);
  return { group, screen, thumb, pose: "tablet", use: "press" };
}

function dialCase(p: Paint, r: number, metal: THREE.Material) {
  const group = new THREE.Group();
  const kit = new Kit();
  kit.rod(metal, r, r * 0.96, 0.02, [0, 0, -0.004], 48);
  kit.ring(metal, r * 0.965, 0.0042, [0, 0, 0.0065]);
  kit.ring(p.body, r * 0.9, 0.0016, [0, 0, 0.0078]);
  const dial = face(r * 1.86, r * 1.86, 512, 512, false);
  dial.mesh.geometry.dispose();
  dial.mesh.geometry = new THREE.CircleGeometry(r * 0.93, 48);
  dial.mesh.position.z = 0.0063;
  return { group, kit, dial };
}

function gauge(p: Paint): Model {
  const r = 0.045;
  const { group, kit, dial } = dialCase(p, r, p.brass);
  kit.rod(p.brass, 0.006, 0.006, 0.012, undefined, 16);
  kit.add(new THREE.CylinderGeometry(0.0055, 0.0065, 0.014, 18), p.brass, [0, r + 0.006, -0.003]);
  kit.ring(p.brass, 0.011, 0.0016, [0, r + 0.022, -0.003]);
  group.add(kit.build(), dial.mesh);
  const needle = new Kit().box(p.red, [0.0022, r * 0.84, 0.0008], [0, r * 0.3, 0], undefined, 0.0004).rod(p.body, 0.0042, 0.0042, 0.002, undefined, 16).build();
  needle.position.z = 0.0082;
  group.add(needle);
  const thumb = flatGrip(group, p, r * 1.75, 0.02, -0.026);
  return { group, dial, needle, thumb, pose: "dial", use: "press" };
}

function compass(p: Paint): Model {
  const r = 0.042;
  const { group, kit, dial } = dialCase(p, r, p.body);
  // The lid stands open behind the capsule, with the slot and wire of a sighting compass.
  kit.box(p.body, [0.07, 0.007, 0.012], [0, r + 0.004, -0.004], undefined, 0.002);
  kit.box(p.body, [0.02, 0.05, 0.004], [-0.022, r + 0.03, 0.008], [0.35, 0, 0], 0.002);
  kit.box(p.body, [0.02, 0.05, 0.004], [0.022, r + 0.03, 0.008], [0.35, 0, 0], 0.002);
  kit.box(p.body, [0.064, 0.008, 0.004], [0, r + 0.053, 0.0165], [0.35, 0, 0], 0.002);
  kit.box(p.metal, [0.0007, 0.05, 0.0007], [0, r + 0.03, 0.008], [0.35, 0, 0], 0.0003);
  kit.box(p.red, [0.004, 0.006, 0.0015], [0, r * 0.86, 0.0072], undefined, 0.0005);
  group.add(kit.build(), dial.mesh);
  const north = new Kit();
  const blade = (sign: number) => {
    const g = new THREE.BufferGeometry();
    const l = r * 0.76 * sign;
    const wd = 0.0046 * sign;
    g.setAttribute("position", new THREE.Float32BufferAttribute([-wd, 0, 0, wd, 0, 0, 0, l, 0], 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 0.5, 1], 2));
    g.computeVertexNormals();
    return g;
  };
  north.add(blade(1), p.red).add(blade(-1), p.white).rod(p.brass, 0.003, 0.003, 0.003, undefined, 16);
  const needle = north.build();
  needle.position.z = 0.0086;
  group.add(needle);
  const thumb = flatGrip(group, p, r * 1.75, 0.02, -0.024);
  return { group, dial, needle, thumb, pose: "dial", use: "press" };
}

function astrolabe(p: Paint): Model {
  const r = 0.062;
  const { group, kit, dial } = dialCase(p, r, p.brass);
  kit.ring(p.brass, 0.012, 0.0018, [0, r + 0.014, 0]);
  group.add(kit.build(), dial.mesh);
  const needle = new Kit().box(p.brass, [0.008, r * 1.84, 0.0016], undefined, undefined, 0.0006).box(p.brass, [0.01, 0.006, 0.008], [0, r * 0.8, 0.004], undefined, 0.001).box(p.brass, [0.01, 0.006, 0.008], [0, -r * 0.8, 0.004], undefined, 0.001).rod(p.red, 0.004, 0.004, 0.004, undefined, 16).build();
  needle.position.z = 0.0086;
  group.add(needle);
  const thumb = flatGrip(group, p, r * 1.8, 0.02, -0.036);
  return { group, dial, needle, thumb, pose: "dial", use: "twist" };
}

function watch(p: Paint): Model {
  const group = new THREE.Group();
  const kit = new Kit();
  const r = 0.021;
  // The left forearm crosses the view, the fist to the right.
  kit.limb(p.skin, [[-0.055, -0.002, -0.026], [0.03, 0, -0.026], [0.062, 0.001, -0.026]], 0.0295, 0.0275);
  kit.limb(p.sleeve, [[-0.36, -0.12, -0.06], [-0.17, -0.032, -0.034], [-0.05, -0.002, -0.026]], 0.05, 0.036);
  kit.limb(p.sleeve, [[-0.055, -0.003, -0.026], [-0.045, -0.002, -0.026]], 0.0385, 0.0385);
  kit.box(p.skin, [0.09, 0.074, 0.036], [0.112, 0.004, -0.03], [0, 0.08, 0], 0.017);
  for (let i = 0; i < 4; i++) kit.limb(p.skin, [[0.148, 0.03 - i * 0.0185, -0.024], [0.17, 0.028 - i * 0.018, -0.04], [0.158, 0.026 - i * 0.0175, -0.062]], 0.0098, 0.0086);
  kit.limb(p.skin, [[0.09, 0.036, -0.036], [0.128, 0.046, -0.05], [0.156, 0.034, -0.062]], 0.0125, 0.0092);
  kit.add(new THREE.TorusGeometry(0.0315, 0.0024, 8, 44), p.rubber, [0, 0, -0.026], [0, Math.PI / 2, 0], [1, 1, 5.4]);
  kit.rod(p.metal, r, r * 0.97, 0.009, [0, 0, 0.0065], 48);
  kit.ring(p.metal, r * 0.95, 0.0019, [0, 0, 0.0112]);
  for (const y of [-0.008, 0, 0.008]) kit.add(new THREE.CylinderGeometry(0.0019, 0.0019, 0.005, 12).rotateZ(Math.PI / 2), p.metal, [r + 0.002, y, 0.007]);
  const dial = face(r * 1.84, r * 1.84, 512, 512, false);
  dial.mesh.geometry.dispose();
  dial.mesh.geometry = new THREE.CircleGeometry(r * 0.92, 48);
  dial.mesh.position.z = 0.0112;
  group.add(kit.build(), dial.mesh);
  const hand = (material: THREE.Material, length: number, width: number, z: number) => {
    const item = new Kit().box(material, [width, length, 0.0004], [0, length * 0.42, 0], undefined, 0.0002).build();
    item.position.z = z;
    group.add(item);
    return item;
  };
  return { group, dial, needle: hand(p.white, r * 0.5, 0.0017, 0.0118), second: hand(p.white, r * 0.76, 0.0012, 0.0122), third: hand(p.red, r * 0.84, 0.0005, 0.0126), pose: "watch", use: "press" };
}

function torch(p: Paint): Model {
  const group = new THREE.Group();
  const kit = new Kit();
  kit.rod(p.body, 0.0125, 0.0125, 0.13, [0, 0, 0]);
  for (let i = 0; i < 7; i++) kit.ring(p.rubber, 0.0126, 0.0011, [0, 0, 0.045 - i * 0.014]);
  kit.rod(p.body, 0.021, 0.0125, 0.035, [0, 0, -0.08]);
  kit.rod(p.metal, 0.0215, 0.0215, 0.012, [0, 0, -0.103]);
  kit.rod(p.glass, 0.0185, 0.0185, 0.002, [0, 0, -0.1095]);
  kit.rod(p.accent, 0.008, 0.008, 0.004, [0, 0, 0.066], 18);
  fist(kit, p, 0.0125, 0.012);
  group.add(kit.build());
  return { group, pose: "torch", use: "press" };
}

function staff(p: Paint, draw: (kit: Kit) => number, use: Model["use"]): Model {
  const group = new THREE.Group();
  const kit = new Kit();
  const r = draw(kit);
  fist(kit, p, r, 0);
  group.add(kit.build());
  return { group, pose: "staff", use };
}

function optic(p: Paint, draw: (kit: Kit) => { w: number; d: number }): Model {
  const group = new THREE.Group();
  const kit = new Kit();
  const { w, d } = draw(kit);
  group.add(kit.build());
  const thumb = flatGrip(group, p, w, d, -0.012);
  return { group, thumb, pose: "optic", use: "press" };
}

function pointing(p: Paint): Model {
  const group = new THREE.Group();
  const kit = new Kit();
  kit.box(p.glove, [0.03, 0.082, 0.088], [0, 0, 0], [0, 0, 0.35], 0.014);
  kit.limb(p.glove, [[-0.012, 0.03, -0.04], [-0.013, 0.032, -0.082], [-0.012, 0.031, -0.122]], 0.0102, 0.0078);
  for (let i = 1; i < 4; i++) kit.limb(p.glove, [[-0.012 + i * 0.006, 0.03 - i * 0.02, -0.04], [-0.014 + i * 0.006, 0.028 - i * 0.02, -0.072], [-0.03 + i * 0.006, 0.02 - i * 0.02, -0.066], [-0.034 + i * 0.006, 0.018 - i * 0.02, -0.04]], 0.0098, 0.0084);
  kit.limb(p.glove, [[-0.014, 0.036, 0.022], [-0.032, 0.03, -0.01], [-0.034, 0.012, -0.04]], 0.0132, 0.0094);
  kit.limb(p.glove, [[0.003, -0.004, 0.036], [0.008, -0.014, 0.072]], 0.0265, 0.0255);
  arm(kit, p, [0.008, -0.014, 0.074], [0.06, -0.16, 0.33]);
  group.add(kit.build());
  return { group, pose: "point", use: "point" };
}

const spinner = (p: Paint, h: number) => {
  const kit = new Kit();
  kit.add(new THREE.CylinderGeometry(0.004, 0.004, 0.012, 14), p.metal);
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3;
    kit.limb(p.metal, [[0, 0, 0], [Math.cos(a) * 0.024, 0, Math.sin(a) * 0.024]], 0.0012);
    kit.add(new THREE.SphereGeometry(0.0095, 14, 9, 0, Math.PI), p.body, [Math.cos(a) * 0.03, 0, Math.sin(a) * 0.03], [0, -a, 0]);
  }
  const rotor = kit.build();
  // Cups are half shells: both of their faces show.
  rotor.traverse((o) => ((o as THREE.Mesh).castShadow = false));
  rotor.position.y = h / 2 + 0.05;
  return rotor;
};

export function buildTool(id: string, p: Paint): Model | null {
  switch (id) {
    case "mano":
      return pointing(p);
    case "bussola":
    case "geologo":
      return compass(p);
    case "altimetro":
    case "barometro":
      return gauge(p);
    case "astrolabio":
      return astrolabe(p);
    case "orologio":
      return watch(p);
    case "torcia":
      return torch(p);
    case "anemometro":
      return handheld(p, { top: (k, h) => k.add(new THREE.CylinderGeometry(0.0028, 0.004, 0.05, 14), p.metal, [0, h / 2 + 0.022, 0]), rotor: spinner });
    case "luxmetro":
      return handheld(p, { top: (k, h) => k.add(new THREE.CylinderGeometry(0.02, 0.022, 0.01, 28), p.body, [0, h / 2 + 0.004, 0]).add(new THREE.SphereGeometry(0.0165, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2), p.white, [0, h / 2 + 0.009, 0]) });
    case "termoigrometro":
      return handheld(p, { top: (k, h) => k.add(new THREE.CylinderGeometry(0.0075, 0.0085, 0.045, 18), p.rubber, [0, h / 2 + 0.02, 0]).add(new THREE.CylinderGeometry(0.0055, 0.0055, 0.026, 18), p.metal, [0, h / 2 + 0.052, 0]) });
    case "aria":
      return handheld(p, { h: 0.15, top: (k, h) => { for (let i = 0; i < 5; i++) k.box(p.metal, [0.044, 0.0022, 0.02], [0, h / 2 + 0.003 + i * 0.0048, 0]); k.box(p.body, [0.05, 0.006, 0.022], [0, h / 2 + 0.027, 0]); } });
    case "termico":
      return handheld(p, { accent: p.red, d: 0.032, top: (k, h) => k.rod(p.body, 0.017, 0.019, 0.022, [0, h * 0.3, -0.024]).rod(p.glass, 0.013, 0.013, 0.002, [0, h * 0.3, -0.0355]) });
    case "spettroradiometro":
      return handheld(p, { d: 0.034, top: (k, h) => k.rod(p.metal, 0.012, 0.013, 0.05, [0, h * 0.32, -0.038]).rod(p.glass, 0.01, 0.01, 0.002, [0, h * 0.32, -0.0635]) });
    case "gps":
      return handheld(p, { top: (k, h) => k.add(new THREE.CapsuleGeometry(0.0085, 0.028, 5, 18), p.rubber, [0.022, h / 2 + 0.014, -0.002]) });
    case "contapassi":
      return handheld(p, { w: 0.06, h: 0.092, d: 0.018 });
    case "clinometro":
      return handheld(p, { w: 0.07, h: 0.11, top: (k, h) => k.add(new THREE.CapsuleGeometry(0.0055, 0.036, 5, 16).rotateZ(Math.PI / 2), p.glass, [0, h / 2 + 0.004, 0.004]).box(p.metal, [0.06, 0.004, 0.02], [0, h / 2, 0]) });
    case "telemetro":
      return handheld(p, { w: 0.058, h: 0.102, d: 0.082, top: (k) => k.rod(p.body, 0.0165, 0.0165, 0.02, [0, 0.026, -0.046]).rod(p.glass, 0.0135, 0.0135, 0.002, [0, 0.026, -0.057]).rod(p.body, 0.0125, 0.0125, 0.02, [0, -0.014, -0.046]).rod(p.red, 0.0095, 0.0095, 0.002, [0, -0.014, -0.057]) });
    case "rotella":
      return handheld(p, { w: 0.074, h: 0.09, d: 0.034, top: (k) => { k.rod(p.accent, 0.04, 0.04, 0.03, [0, -0.002, -0.004], 40); k.box(p.white, [0.052, 0.013, 0.0012], [-0.052, -0.04, 0], undefined, 0.0005); k.box(p.metal, [0.0025, 0.022, 0.016], [-0.078, -0.044, 0]); } });
    case "laser":
      return handheld(p, { h: 0.15, top: (k, h) => k.add(new THREE.CylinderGeometry(0.024, 0.006, 0.012, 24, 1), p.white, [0, h / 2 + 0.014, 0], [0.5, 0, 0]) });
    case "drone":
      return tablet(p, 0.19, 0.105, (k) => { for (const x of [-0.074, 0.074]) k.rod(p.rubber, 0.0075, 0.009, 0.014, [x, -0.05, 0.012], 20).rod(p.metal, 0.0085, 0.0085, 0.003, [x, -0.05, 0.02], 20); k.limb(p.rubber, [[-0.07, 0.05, -0.004], [-0.078, 0.1, -0.012]], 0.0042); k.limb(p.rubber, [[0.07, 0.05, -0.004], [0.078, 0.1, -0.012]], 0.0042); });
    case "stazione":
    case "volumetro":
    case "ipotesi":
    case "sezione":
    case "altego":
      return tablet(p);
    case "picchetti":
      return staff(p, (k) => { k.rod(p.wood, 0.0095, 0.0105, 0.5, [0, 0, -0.11], 12); k.add(new THREE.ConeGeometry(0.0105, 0.05, 12).rotateX(Math.PI / 2), p.wood, [0, 0, 0.165]); k.box(p.red, [0.13, 0.0014, 0.085], [0.066, 0, -0.312], undefined, 0.0006); return 0.0105; }, "plant");
    case "gnomone":
      return staff(p, (k) => { for (let i = 0; i < 5; i++) k.rod(i % 2 ? p.white : p.red, 0.008, 0.008, 0.1, [0, 0, 0.09 - i * 0.1], 16); return 0.008; }, "plant");
    case "campionatore":
      return staff(p, (k) => { k.rod(p.wood, 0.0115, 0.0125, 0.12, [0, 0, 0], 16); k.rod(p.metal, 0.005, 0.005, 0.07, [0, 0, -0.09], 12); k.add(new THREE.ConeGeometry(0.042, 0.13, 4).rotateX(-Math.PI / 2).scale(1, 0.09, 1), p.metal, [0, -0.006, -0.18]); return 0.0125; }, "strike");
    case "scala":
      return staff(p, (k) => { for (const x of [-0.045, 0.045]) k.rod(p.metal, 0.0085, 0.0085, 0.44, [x, 0.0, -0.09], 14); for (let i = 0; i < 6; i++) k.add(new THREE.CylinderGeometry(0.006, 0.006, 0.09, 12).rotateZ(Math.PI / 2), p.metal, [0, 0, 0.1 - i * 0.075]); k.rod(p.rubber, 0.0125, 0.0125, 0.1, [0.045, 0, 0], 16); return 0.0125; }, "plant");
    case "binocolo":
      return optic(p, (k) => { for (const x of [-0.034, 0.034]) k.rod(p.rubber, 0.0275, 0.021, 0.1, [x, 0, -0.03]).rod(p.body, 0.0195, 0.0185, 0.04, [x, 0, 0.038]).rod(p.glass, 0.0145, 0.0145, 0.002, [x, 0, 0.0585]).ring(p.rubber, 0.0175, 0.003, [x, 0, 0.058]); k.box(p.body, [0.04, 0.022, 0.06], [0, 0.004, -0.01]); k.rod(p.metal, 0.009, 0.009, 0.026, [0, 0.014, 0.012], 24); return { w: 0.124, d: 0.05 }; });
    case "monocolo":
      return optic(p, (k) => { k.rod(p.rubber, 0.031, 0.022, 0.14, [0, 0, -0.04]).rod(p.metal, 0.0225, 0.0225, 0.012, [0, 0, 0.036]).rod(p.body, 0.02, 0.0185, 0.035, [0, 0, 0.058]).rod(p.glass, 0.0145, 0.0145, 0.002, [0, 0, 0.0765]).ring(p.rubber, 0.0172, 0.003, [0, 0, 0.076]); return { w: 0.052, d: 0.05 }; });
    case "fotocamera":
      return optic(p, (k) => { k.box(p.body, [0.13, 0.082, 0.05], undefined, undefined, 0.01).box(p.body, [0.046, 0.026, 0.045], [0, 0.05, -0.002], undefined, 0.006).rod(p.rubber, 0.0335, 0.0345, 0.066, [-0.006, -0.002, -0.056]).ring(p.metal, 0.0335, 0.0022, [-0.006, -0.002, -0.068]).rod(p.glass, 0.029, 0.029, 0.002, [-0.006, -0.002, -0.0895]).box(p.glass, [0.07, 0.05, 0.002], [-0.012, -0.004, 0.0255]).rod(p.metal, 0.006, 0.006, 0.002, [0.048, 0.018, 0.026]); k.add(new THREE.CylinderGeometry(0.009, 0.009, 0.01, 24), p.metal, [0.045, 0.045, 0]); return { w: 0.13, d: 0.05 }; });
    case "sestante":
      return optic(p, (k) => { k.add(new THREE.TorusGeometry(0.085, 0.005, 8, 40, Math.PI * 0.42), p.brass, [0, 0.045, 0], [0, 0, -Math.PI * 0.71]); k.limb(p.brass, [[0, 0.05, 0], [-0.052, -0.022, 0]], 0.0035).limb(p.brass, [[0, 0.05, 0], [0.052, -0.022, 0]], 0.0035).limb(p.brass, [[0, 0.05, 0.006], [0.014, -0.038, 0.006]], 0.0028).rod(p.body, 0.0115, 0.0115, 0.06, [0.022, 0.012, 0.02]).box(p.glass, [0.022, 0.022, 0.003], [0, 0.056, -0.006], [0, 0.6, 0]); return { w: 0.06, d: 0.03 }; });
    default:
      return null;
  }
}
