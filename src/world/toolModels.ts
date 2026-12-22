import * as THREE from "three";
import { carve } from "./carve.ts";
import type { Grip } from "./carveJobs.ts";
import { solidGeometry, stuff } from "./grain.ts";
import { Kit, outline } from "./kit.ts";
import type { V } from "./sculpt.ts";

/**
 * The instruments as things held in the hand, in true measures, metres. Everything is built here, turned, milled and
 * carved in code: no downloaded models. A model faces the eye with +Z; what points at the world points to −Z.
 */

const paints = (shirt: string, skin: string) => ({
  glove: stuff("leather", 0x5f4630, 0.74, { painted: true }),
  skin: stuff("skin", skin, 0.55, { painted: true, relief: 0.45 }),
  sleeve: stuff("twill", shirt, 0.94, { painted: true, relief: 1.2 }),
  body: stuff("plastic", 0x272b2d, 0.62),
  shell: stuff("plastic", 0x4a4f4c, 0.6),
  rubber: stuff("rubber", 0x17191a, 0.9),
  accent: stuff("plastic", 0xc2602a, 0.55),
  metal: stuff("brushed", 0xb9bcbb, 0.36, { metal: 0.92 }),
  steel: stuff("brushed", 0x6c7174, 0.42, { metal: 0.92 }),
  black: stuff("brushed", 0x2c3032, 0.44, { metal: 0.75 }),
  /** The matt paint of field compasses. */
  olive: stuff("plastic", 0x555a3e, 0.66),
  brass: stuff("brushed", 0xb68c46, 0.34, { metal: 0.92 }),
  glass: new THREE.MeshStandardMaterial({ color: 0x0b1a20, roughness: 0.05, metalness: 0.2 }),
  /** The bloom of an antireflection coating. */
  lens: new THREE.MeshStandardMaterial({ color: 0x1b1236, roughness: 0.03, metalness: 0.55 }),
  /** Clear glass gives back only reflections: a pale one would whiten the screen under it. */
  cover: new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.03, metalness: 0, transparent: true, opacity: 0.1, depthWrite: false }),
  wood: stuff("wood", 0x8a5c34, 0.6),
  leather: stuff("leather", 0x4c2f1c, 0.62),
  cord: stuff("canvas", 0x9a4a22, 0.9),
  cloth: stuff("canvas", 0xb8371d, 0.92),
  red: stuff("plastic", 0xb23a20, 0.5),
  white: stuff("plastic", 0xe2ddd0, 0.55),
  lume: new THREE.MeshStandardMaterial({ color: 0xe9ecd8, roughness: 0.5 }),
});
export type Paint = ReturnType<typeof paints>;
export const makePaint = (shirt: string, skin: string): Paint => {
  const p = paints(shirt, skin);
  p.cloth.side = THREE.DoubleSide;
  return p;
};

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
  /** The hand that holds it: carved apart, it arrives a moment later the first time. */
  hold: Hold;
  /** How it rests in view, and how it moves when used. */
  pose: PoseName;
  use: "press" | "strike" | "plant" | "twist" | "point";
};

export type PoseName = "device" | "tablet" | "dial" | "watch" | "torch" | "staff" | "optic" | "point";

// --- The hand

export type Hold = { ready: boolean; /** 0 the thumb on the key, 1 lifted from it. */ lift: (v: number) => void };
const hands = new Map<string, Promise<Partial<Record<"skin" | "glove" | "sleeve", THREE.BufferGeometry>>>>();

/** Hands closed alike are one hand, carved once. */
export function handFor(grip: Grip) {
  const key = JSON.stringify(grip);
  let hand = hands.get(key);
  if (!hand) hands.set(key, (hand = carve({ what: "hand", grip }).then((parts) => Object.fromEntries(Object.entries(parts).map(([name, solid]) => [name, solidGeometry(solid)])))));
  return hand;
}

function hold(group: THREE.Group, p: Paint, grip: Grip): Hold {
  const meshes: THREE.Mesh[] = [];
  const out: Hold = {
    ready: false,
    lift: (v) => {
      for (const m of meshes) if (m.morphTargetInfluences?.length) m.morphTargetInfluences[0] = v;
    },
  };
  void handFor(grip).then((hand) => {
    for (const part of ["skin", "glove", "sleeve"] as const) {
      if (!hand[part]) continue;
      const mesh = new THREE.Mesh(hand[part], p[part]);
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      if (part !== "glove") mesh.userData.tint = part;
      group.add(mesh);
      meshes.push(mesh);
    }
    out.ready = true;
  }, () => (out.ready = true));
  return out;
}

const ACROSS = -0.28;
/** Which hand holds what: also the list of the hands worth carving ahead. */
const low = (h: number) => Math.round((h < 0.12 ? 0.0205 - h / 2 : -h * 0.24) * 1e4) / 1e4;
const flat = (w: number, h: number, d: number): Grip => ({ kind: "flat", w: w + 0.003, d: d + 0.001, y: low(h) });
const round = (r: number, d: number, y: number): Grip => ({ kind: "flat", w: r * 1.8, d, y, over: 0.0045, round: r });
const shaft = (r: number): Grip => ({ kind: "fist", r, roll: ACROSS, elbow: [0.1, -0.13, 0.27] });
const GRIP: Record<string, Grip> = {
  mano: { kind: "point" }, orologio: { kind: "watch" }, torcia: { kind: "fist", r: 0.0135, roll: -0.95, elbow: [0.07, -0.16, 0.25], z: 0.012 },
  bussola: round(0.044, 0.021, -0.02), altimetro: round(0.047, 0.022, -0.022), astrolabio: round(0.064, 0.016, -0.03),
  anemometro: flat(0.074, 0.142, 0.026), aria: flat(0.074, 0.15, 0.026), termico: flat(0.074, 0.142, 0.032), spettroradiometro: flat(0.074, 0.142, 0.034),
  contapassi: flat(0.06, 0.092, 0.018), clinometro: flat(0.07, 0.11, 0.026), telemetro: flat(0.058, 0.102, 0.05), rotella: flat(0.074, 0.09, 0.034),
  stazione: { kind: "edge", w: 0.21, d: 0.0165, y: -0.012 }, drone: { kind: "edge", w: 0.194, d: 0.022, y: -0.012 },
  picchetti: shaft(0.0115), gnomone: shaft(0.0085), campionatore: shaft(0.0135), scala: shaft(0.0125),
  binocolo: { kind: "over", r: 0.0262, x: 0.034, z: -0.035, elbow: [0.12, -0.3, 0.1] }, monocolo: { kind: "over", r: 0.0305, x: 0, z: -0.04, elbow: [0.1, -0.3, 0.1] },
  fotocamera: { kind: "edge", w: 0.133, d: 0.05, y: -0.008, reach: 0.5 }, sestante: { kind: "fist", r: 0.0115, roll: -0.87, elbow: [0.15, -0.27, 0.05], post: [0.006, -0.004, -0.045] },
};
const SAME: Record<string, string> = { geologo: "bussola", barometro: "altimetro", luxmetro: "anemometro", termoigrometro: "anemometro", gps: "anemometro", laser: "aria", volumetro: "stazione", ipotesi: "stazione", sezione: "stazione", altego: "stazione" };
const gripOf = (id: string): Grip | undefined => GRIP[SAME[id] ?? id];
export const GRIPS = Object.values(GRIP);

// --- Pieces shared by many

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

/** Words silk-screened on a case. */
function printed(text: string, height: number, at: V, color = "#c9c6ba", turn: V = [0, 0, 0], weight = 600) {
  const canvas = document.createElement("canvas");
  const c = canvas.getContext("2d")!;
  const font = `${weight} 40px 'IBM Plex Sans', sans-serif`;
  c.font = font;
  c.letterSpacing = "4px";
  canvas.width = Math.ceil(c.measureText(text).width) + 12;
  canvas.height = 52;
  c.font = font;
  c.letterSpacing = "4px";
  c.fillStyle = color;
  c.textBaseline = "middle";
  c.fillText(text, 6, 27);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry((height * canvas.width) / canvas.height, height), new THREE.MeshStandardMaterial({ map: texture, transparent: true, roughness: 0.7, depthWrite: false }));
  mesh.position.set(...at);
  mesh.rotation.set(...turn);
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

/** An objective or an eyepiece: a domed glass set back in its ring. Looks at −Z, or at the eye. */
function glassEye(kit: Kit, p: Paint, r: number, at: V, eye = false) {
  const s = eye ? 1 : -1;
  const turn: V = eye ? [0, 0, 0] : [Math.PI, 0, 0];
  kit.turned(p.black, [[r * 1.12, 0], [r * 1.1, 0.0008], [r * 1.02, 0.0004], [r * 0.97, -0.0012], [r * 0.97, -0.004]], at, turn);
  const dome: [number, number][] = [0, 1, 2, 3, 4, 5, 6].map((i) => [r * (1 - i / 6), -0.0035 + 0.0028 * (1 - (1 - i / 6) ** 2)]);
  kit.turned(p.lens, dome, [at[0], at[1], at[2] + s * 0.0002], turn);
}

const lanyard = (kit: Kit, p: Paint, x: number, y: number, z = -0.004) =>
  kit.cord(p.cord, [[x, y, z], [x - 0.006, y - 0.018, z + 0.004], [x - 0.02, y - 0.05, z + 0.002], [x - 0.028, y - 0.085, z - 0.006], [x - 0.02, y - 0.108, z - 0.012], [x - 0.01, y - 0.085, z - 0.01], [x - 0.007, y - 0.045, z - 0.002], [x + 0.002, y - 0.016, z - 0.002], [x, y, z]], 0.0013, 60, 7);

type Handheld = { w?: number; h?: number; d?: number; name: string; top?: (kit: Kit, h: number, group: THREE.Group) => void; rotor?: (p: Paint, h: number) => THREE.Object3D; trim?: THREE.Material; wide?: boolean };

/** A field instrument: two half shells, a rubber overmould between them, a window with its gasket, keys and screws. */
function handheld(p: Paint, id: string, opts: Handheld): Model {
  const { w = 0.074, h = 0.142, d = 0.026 } = opts;
  const group = new THREE.Group();
  const kit = new Kit();
  const front = d / 2;
  const trim = opts.trim ?? p.accent;
  // A waist where the hand closes, shoulders round the window.
  const shape = (grow: number) => {
    const s = new THREE.Shape();
    const [a, b, waist, r] = [w / 2 + grow, h / 2 + grow, w / 2 + grow - 0.0028, 0.012 + grow];
    s.moveTo(-waist + r, -b);
    s.lineTo(waist - r, -b);
    s.quadraticCurveTo(waist, -b, waist, -b + r);
    s.bezierCurveTo(waist, -b * 0.35, a, -b * 0.3, a, b * 0.05);
    s.lineTo(a, b - r);
    s.quadraticCurveTo(a, b, a - r, b);
    s.lineTo(-a + r, b);
    s.quadraticCurveTo(-a, b, -a, b - r);
    s.lineTo(-a, b * 0.05);
    s.bezierCurveTo(-a, -b * 0.3, -waist, -b * 0.35, -waist, -b + r);
    s.quadraticCurveTo(-waist, -b, -waist + r, -b);
    return s;
  };
  kit.plate(p.shell, shape(-0.0012), d * 0.5, 0.0055, [0, 0, -d * 0.25]);
  kit.plate(trim, shape(0.0012), d * 0.42, 0.0032, [0, 0, 0.0004]);
  kit.plate(p.body, shape(-0.0012), d * 0.42, 0.003, [0, 0, front - d * 0.21]);
  const sw = w - 0.016;
  const sh = h * 0.5 - 0.002;
  const sy = h * 0.17;
  kit.plate(p.rubber, [sw + 0.0085, sh + 0.0085, 0.0052], 0.0022, 0.0009, [0, sy, front + 0.0004], undefined, [[0, 0, sw - 0.0004, sh - 0.0004, 0.0018]]);
  // The thumb falls on the large key.
  const ky = low(h) + 0.012;
  const kx = w / 2 + 0.0015 - 0.021;
  const key = Math.min(0.0078, h * 0.062);
  kit.turned(p.rubber, [[key + 0.0022, -0.001], [key + 0.0022, 0.0004], [key + 0.0012, 0.0009], [key + 0.0004, 0.0002]], [kx, ky, front]);
  kit.turned(trim, [[key, -0.001], [key, 0.0008], [key * 0.88, 0.0015], [key * 0.5, 0.0011], [0, 0.0009]], [kx, ky, front]);
  for (let i = 0; i < 2; i++) {
    const x = -w / 2 + 0.0135 + i * 0.0148;
    kit.plate(p.rubber, [0.0118, 0.0062, 0.0029], 0.0026, 0.0009, [x, ky + 0.004, front + 0.0006]);
    kit.box(i ? p.white : trim, [0.0042, 0.0008, 0.0002], [x, ky + 0.004, front + 0.00195], undefined, 0.0001);
    kit.plate(p.rubber, [0.0118, 0.0062, 0.0029], 0.0026, 0.0009, [x, ky - 0.0065, front + 0.0006]);
  }
  for (const s of [-1, 1]) {
    for (let i = 0; i < 6; i++) kit.box(p.rubber, [0.0022, 0.0022, d * 0.34], [s * (w / 2 + 0.0006), h * 0.05 + i * 0.0052, 0.0004], undefined, 0.0009);
    kit.screw(p.steel, p.rubber, [s * (w / 2 - 0.0062), h / 2 - 0.0058, front + 0.0002], 0.0019);
    kit.screw(p.steel, p.rubber, [s * (w / 2 - 0.0088), -h / 2 + 0.0072, front + 0.0002], 0.0019);
  }
  for (let i = 0; i < 5; i++) kit.box(p.rubber, [0.0011, 0.0055, 0.0004], [(i - 2) * 0.0028, -h / 2 + 0.0085, front + 0.00005], undefined, 0.0002);
  // The eyelet for the wrist cord, and the cord.
  kit.ring(p.steel, 0.0032, 0.0009, [-w / 2 + 0.014, -h / 2 - 0.003, -0.002], [0, 0.5, 0]);
  lanyard(kit, p, -w / 2 + 0.014, -h / 2 - 0.006);
  opts.top?.(kit, h, group);
  group.add(kit.build());
  const screen = face(sw, sh, 320, Math.round((320 * sh) / sw), true);
  screen.mesh.position.set(0, sy, front + 0.0003);
  group.add(screen.mesh);
  const cover = new THREE.Mesh(new THREE.PlaneGeometry(sw, sh), p.cover);
  cover.position.set(0, sy, front + 0.0009);
  cover.renderOrder = 2;
  group.add(cover);
  if (h > 0.12) group.add(printed(opts.name, 0.0044, [0.001, -h / 2 + 0.0155, front + 0.0003]));
  const rotor = opts.rotor?.(p, h);
  if (rotor) group.add(rotor);
  return { group, screen, hold: hold(group, p, gripOf(id)!), rotor, pose: "device", use: "press" };
}

/** A tablet for rough use: thick bezel, bumpers at the corners, keys down one side. */
function tablet(p: Paint, id: string, w = 0.205, h = 0.142, extra?: (kit: Kit) => void): Model {
  const d = 0.0145;
  const group = new THREE.Group();
  const kit = new Kit();
  kit.plate(p.shell, [w, h, 0.012], d * 0.6, 0.003, [0, 0, -d * 0.2]);
  kit.plate(p.body, [w - 0.001, h - 0.001, 0.0115], d * 0.62, 0.0016, [0, 0, d * 0.19], undefined, [[0, 0.001, w - 0.0225, h - 0.0245, 0.003]]);
  kit.plate(p.rubber, [w - 0.02, h - 0.022, 0.004], d * 0.5, 0.0004, [0, 0.001, d * 0.18]);
  for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
    const at: V = [(x * (w - 0.021)) / 2, (y * (h - 0.021)) / 2, 0];
    kit.plate(p.rubber, [0.0245, 0.0245, 0.0098], d + 0.0032, 0.0026, at);
    kit.plate(p.accent, [0.0142, 0.0026, 0.0012], d + 0.0044, 0.0008, [at[0], at[1] - y * 0.004, 0], [0, 0, (x * y * Math.PI) / -4]);
    kit.screw(p.steel, p.rubber, [at[0] + x * 0.0042, at[1] + y * 0.0042, d / 2 + 0.0019], 0.0019);
  }
  for (let i = 0; i < 3; i++) kit.plate(i ? p.rubber : p.accent, [0.0032, 0.0115, 0.0015], 0.0022, 0.0007, [-w / 2 + 0.0052, 0.018 - i * 0.017, d / 2 + 0.0002]);
  kit.turned(p.glass, [[0.0016, 0], [0.0012, 0.0002], [0, 0.0003]], [0, h / 2 - 0.0056, d / 2 + 0.0002]);
  for (let i = 0; i < 9; i++) kit.box(p.rubber, [0.0024, 0.0009, 0.0003], [-0.016 + i * 0.004, -h / 2 + 0.0052, d / 2 + 0.0002], undefined, 0.0001);
  extra?.(kit);
  const built = kit.build();
  group.add(built);
  const screen = face(w - 0.0225, h - 0.0245, 640, Math.round((640 * (h - 0.0245)) / (w - 0.0225)), true);
  screen.mesh.position.set(0, 0.001, d * 0.43 + 0.0006);
  group.add(screen.mesh);
  const cover = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.0225, h - 0.0245), p.cover);
  cover.position.set(0, 0.001, d * 0.43 + 0.0012);
  cover.renderOrder = 2;
  group.add(cover, printed("SESTANTE", 0.0042, [0.02, -h / 2 + 0.0053, d / 2 + 0.0006]));
  return { group, screen, hold: hold(group, p, gripOf(id)!), pose: "tablet", use: "press" };
}

/** Case, bezel, chapter ring, crystal: whatever has a round face. */
function dialCase(p: Paint, r: number, metal: THREE.Material, d = 0.02) {
  const group = new THREE.Group();
  const kit = new Kit();
  const b = -d / 2;
  kit.turned(metal, [[0, b], [r * 0.78, b], [r * 0.82, b + 0.0008], [r * 0.95, b + 0.0028], [r, b + 0.006], [r, 0.0035], [r * 0.985, 0.005], [r * 0.985, 0.0066]], undefined, undefined, 72);
  kit.knurled(metal, r * 1.004, 0.0042, 90, [0, 0, -0.0012], r * 0.022);
  // The bezel falls inwards to the crystal.
  kit.turned(metal, [[r * 0.99, 0.006], [r * 1.005, 0.0072], [r * 1.0, 0.009], [r * 0.975, 0.0101], [r * 0.95, 0.0098], [r * 0.935, 0.0076], [r * 0.932, 0.0058]], undefined, undefined, 72);
  const dial = face(r * 1.86, r * 1.86, 512, 512, false);
  dial.mesh.geometry.dispose();
  dial.mesh.geometry = new THREE.CircleGeometry(r * 0.935, 64);
  dial.mesh.position.z = 0.0058;
  const crystal = new THREE.Mesh(new THREE.CircleGeometry(r * 0.94, 48), p.cover);
  crystal.position.z = 0.0094;
  crystal.renderOrder = 2;
  group.add(crystal);
  return { group, kit, dial };
}

/** A pointer cut from sheet: tail, hub, taper. */
function pointer(p: Paint, material: THREE.Material, length: number, width: number, tail: number, hub: number, z: number, group: THREE.Group, tip?: THREE.Material) {
  const kit = new Kit();
  const w = width / 2;
  kit.plate(material, outline([[-w, -tail], [w, -tail], [w * 0.9, 0], [w * 0.55, length * 0.82], [0, length], [-w * 0.55, length * 0.82], [-w * 0.9, 0]]), 0.0005, 0.00015);
  if (tip) kit.plate(tip, outline([[-w * 0.5, length * 0.35], [w * 0.5, length * 0.35], [w * 0.34, length * 0.8], [-w * 0.34, length * 0.8]]), 0.0003, 0.0001, [0, 0, 0.0002]);
  kit.turned(p.brass, [[hub, -0.0004], [hub, 0.0005], [hub * 0.7, 0.0009], [0, 0.001]], undefined, undefined, 24);
  const item = kit.build();
  item.position.z = z;
  group.add(item);
  return item;
}

function gauge(p: Paint, id: string): Model {
  const r = 0.045;
  const { group, kit, dial } = dialCase(p, r, p.brass);
  // Pendant, crown and bow of a pocket aneroid, with its cord.
  kit.turned(p.brass, [[0.0066, 0], [0.0052, 0.003], [0.0044, 0.006], [0.0056, 0.0075]], [0, r - 0.001, -0.001], [-Math.PI / 2, 0, 0], 28);
  kit.knurled(p.brass, 0.0064, 0.0062, 24, [0, r + 0.0098, -0.001], 0.0006, [-Math.PI / 2, 0, 0]);
  kit.ring(p.brass, 0.0115, 0.0014, [0, r + 0.0162, -0.001], [0, 0.35, 0]);
  kit.cord(p.leather, [[0.004, r + 0.027, -0.001], [0.028, r + 0.024, -0.006], [0.056, r - 0.004, -0.014], [0.066, r - 0.05, -0.02]], 0.0014, 30, 7);
  for (let i = 0; i < 3; i++) kit.screw(p.brass, p.black, [Math.cos(i * 2.094 + 0.5) * r * 0.965, Math.sin(i * 2.094 + 0.5) * r * 0.965, 0.0101], 0.0012);
  group.add(kit.build(), dial.mesh);
  const needle = pointer(p, p.black, r * 0.8, 0.0026, r * 0.22, 0.0031, 0.0078, group, p.red);
  return { group, dial, needle, hold: hold(group, p, gripOf(id)!), pose: "dial", use: "press" };
}

function compass(p: Paint, id: string): Model {
  const r = 0.042;
  const { group, kit, dial } = dialCase(p, r, p.olive);
  // The lid stands open behind the capsule, with the slot and the wire of a sighting compass, and its hinge.
  const lean: V = [0.35, 0, 0];
  kit.rod(p.brass, 0.0024, 0.0024, 0.036, undefined, 16);
  const lid = r + 0.034;
  kit.plate(p.olive, [0.066, 0.06, 0.014], 0.0042, 0.0014, [0, lid, 0.0085], lean, [[0, 0, 0.0075, 0.043, 0.0015]]);
  kit.box(p.metal, [0.0005, 0.046, 0.0005], [0, lid, 0.0085], lean, 0.0002);
  for (const x of [-0.021, 0.021]) {
    kit.box(p.olive, [0.009, 0.008, 0.008], [x, r + 0.002, -0.0005], undefined, 0.0018);
    for (const y of [-0.019, 0.019]) kit.box(p.lume, [0.0028, 0.0028, 0.0004], [x * 0.55, lid + y, 0.0107 + y * 0.36], lean, 0.0002);
  }
  // The eye lens on its arm, and the ring for the thumb.
  kit.plate(p.olive, [0.0145, 0.024, 0.005], 0.0032, 0.001, [0, -r - 0.0045, 0.009], [-0.9, 0, 0], [[0, 0.004, 0.0075, 0.0075, 0.0037]]);
  kit.ring(p.brass, 0.0105, 0.0016, [r * 0.76, -r * 0.92, -0.004], [0.3, 0.3, 0]);
  kit.box(p.red, [0.0022, 0.0062, 0.0009], [0, r * 0.965, 0.0101], undefined, 0.0003);
  for (let i = 0; i < 24; i++) kit.box(p.white, [0.0006, i % 6 ? 0.0014 : 0.0026, 0.0002], [Math.cos((i / 24) * Math.PI * 2) * r * 0.975, Math.sin((i / 24) * Math.PI * 2) * r * 0.975, 0.0101], [0, 0, (i / 24) * Math.PI * 2 + Math.PI / 2], 0.0001);
  group.add(kit.build(), dial.mesh);
  const needle = new Kit();
  const l = r * 0.78;
  for (const [s, material] of [[1, p.red], [-1, p.white]] as const) needle.plate(material, outline([[-0.0044, 0], [0.0044, 0], [0, l]]), 0.0006, 0.0002, undefined, [0, 0, s > 0 ? 0 : Math.PI]);
  needle.plate(p.lume, outline([[-0.0014, l * 0.45], [0.0014, l * 0.45], [0, l * 0.8]]), 0.0002, 0.00005, [0, 0, 0.0004]);
  needle.turned(p.brass, [[0.0032, -0.0004], [0.0032, 0.0005], [0.0012, 0.0014], [0, 0.0014]], undefined, undefined, 20);
  const north = needle.build();
  north.position.z = 0.0078;
  group.add(north);
  return { group, dial, needle: north, hold: hold(group, p, gripOf(id)!), pose: "dial", use: "press" };
}

function astrolabe(p: Paint, id: string): Model {
  const r = 0.062;
  const { group, kit, dial } = dialCase(p, r, p.brass, 0.0145);
  // The throne: a pierced crest carrying the shackle and the suspension ring.
  kit.plate(p.brass, outline([[-0.021, -0.004], [-0.0185, 0.006], [-0.011, 0.009], [-0.008, 0.0155], [0, 0.021], [0.008, 0.0155], [0.011, 0.009], [0.0185, 0.006], [0.021, -0.004]]), 0.0045, 0.0009, [0, r - 0.001, 0], undefined, [[0, 0.0095, 0.0062, 0.0062, 0.0031], [-0.0095, 0.0025, 0.0036, 0.0036, 0.0018], [0.0095, 0.0025, 0.0036, 0.0036, 0.0018]]);
  kit.ring(p.brass, 0.0052, 0.0011, [0, r + 0.0215, 0], [0, Math.PI / 2, 0]);
  kit.ring(p.brass, 0.012, 0.0015, [0, r + 0.0375, 0], [0, 0.4, 0]);
  group.add(kit.build(), dial.mesh);
  // The rule with its two sighting vanes and the wedge that locks it.
  const rule = new Kit();
  const l = r * 0.93;
  rule.plate(p.brass, outline([[-0.0016, -l], [0.0042, -l], [0.0042, -0.008], [0.0066, 0], [0.0016, 0.008], [0.0016, l], [-0.0042, l], [-0.0042, 0.008], [-0.0066, 0], [-0.0016, -0.008]]), 0.0014, 0.0004);
  for (const s of [-1, 1]) rule.plate(p.brass, [0.0105, 0.0092, 0.0015], 0.0014, 0.0004, [0, s * r * 0.78, 0.0052], [Math.PI / 2, 0, 0], [[0, 0.0012, 0.0016, 0.0016, 0.0008]]);
  rule.turned(p.brass, [[0.0052, 0], [0.0052, 0.0016], [0.0036, 0.0028], [0, 0.003]], undefined, undefined, 28).box(p.brass, [0.0105, 0.0022, 0.0018], [0.0015, 0, 0.0036], [0, 0, 0.3], 0.0006);
  const needle = rule.build();
  needle.position.z = 0.0108;
  group.add(needle);
  return { group, dial, needle, hold: hold(group, p, gripOf(id)!), pose: "dial", use: "twist" };
}

function watch(p: Paint, id: string): Model {
  const group = new THREE.Group();
  const kit = new Kit();
  const r = 0.0205;
  kit.turned(p.steel, [[0, -0.0035], [r * 0.86, -0.0035], [r * 0.98, -0.0012], [r, 0.0012], [r * 0.995, 0.0042], [r * 0.955, 0.0052]], undefined, undefined, 64);
  kit.turned(p.metal, [[r * 0.985, 0.0042], [r * 0.985, 0.0058], [r * 0.955, 0.0068], [r * 0.925, 0.0067], [r * 0.905, 0.0052]], undefined, undefined, 64);
  // Lugs, crown with its guards, and the strap in two pieces with the stitching.
  for (const x of [-1, 1])
    for (const y of [-1, 1]) kit.plate(p.steel, outline([[-0.0017, -0.006], [0.0017, -0.006], [0.0017, 0.005], [0.0004, 0.007], [-0.0017, 0.0065]]), 0.0052, 0.0009, [x * 0.0118, y * (r + 0.001), 0.0002], [y * -0.42, 0, y > 0 ? 0 : Math.PI]);
  kit.knurled(p.metal, 0.0033, 0.0036, 18, [r + 0.0024, 0, 0.0008], 0.0004, [0, Math.PI / 2, 0]);
  for (const y of [-0.0052, 0.0052]) kit.box(p.steel, [0.0042, 0.0026, 0.0046], [r + 0.0004, y, 0.0006], [0, 0, y > 0 ? -0.35 : 0.35], 0.001);
  // The strap leaves the lugs, comes down on the wrist and follows it all the way round.
  const wrist: V = [0, 0, -0.0287];
  const way: [number, number][] = [[0.0218, 0.0002], [0.0258, -0.0042]];
  for (let i = 0; i <= 44; i++) {
    const t = 0.98 + (i / 44) * (Math.PI * 2 - 1.96);
    way.push([Math.sin(t) * 0.0325, wrist[2] + Math.cos(t) * 0.0259]);
  }
  way.push([-0.0258, -0.0042], [-0.0218, 0.0002]);
  const position: number[] = [];
  const index: number[] = [];
  way.forEach(([y, z], i) => {
    const l = Math.hypot(y, (z - wrist[2]) * 1.4);
    const [ny, nz] = [y / l, ((z - wrist[2]) * 1.4) / l];
    for (const [e, side] of [[-0.0006, -1], [0.0017, -0.95], [0.0021, -0.8], [0.0021, 0.8], [0.0017, 0.95], [-0.0006, 1]] as const) position.push(side * 0.0099, y + ny * e, z + nz * e);
    if (i) for (let k = 0; k < 5; k++) index.push((i - 1) * 6 + k, i * 6 + k + 1, i * 6 + k, (i - 1) * 6 + k, (i - 1) * 6 + k + 1, i * 6 + k + 1);
    if (i > 0 && i < 9)
      for (const s of [-1, 1]) for (const x of [-0.0083, 0.0083]) kit.box(p.white, [0.0004, 0.0016, 0.0004], [x, s * (y + ny * 0.0021), z + nz * 0.0021], [s * -Math.atan2(ny, nz), 0, 0], 0.0001);
  });
  const strap = new THREE.BufferGeometry();
  strap.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  strap.setAttribute("uv", new THREE.Float32BufferAttribute(new Array((position.length / 3) * 2).fill(0), 2));
  strap.setIndex(index);
  strap.computeVertexNormals();
  kit.add(strap, p.leather);
  const dial = face(r * 1.84, r * 1.84, 512, 512, false);
  dial.mesh.geometry.dispose();
  dial.mesh.geometry = new THREE.CircleGeometry(r * 0.92, 64);
  dial.mesh.position.z = 0.0052;
  const crystal = new THREE.Mesh(new THREE.CircleGeometry(r * 0.92, 48), p.cover);
  crystal.position.z = 0.0068;
  crystal.renderOrder = 2;
  group.add(kit.build(), dial.mesh, crystal);
  const needle = pointer(p, p.metal, r * 0.52, 0.0021, r * 0.12, 0.0014, 0.0055, group, p.lume);
  const second = pointer(p, p.metal, r * 0.8, 0.0016, r * 0.12, 0.0012, 0.0059, group, p.lume);
  const third = pointer(p, p.red, r * 0.86, 0.0006, r * 0.2, 0.0008, 0.0063, group);
  return { group, dial, needle, second, third, hold: hold(group, p, gripOf(id)!), pose: "watch", use: "press" };
}

function torch(p: Paint, id: string): Model {
  const group = new THREE.Group();
  const kit = new Kit();
  kit.turned(p.black, [[0, 0.079], [0.0095, 0.079], [0.0122, 0.0765], [0.0128, 0.07], [0.0128, -0.056], [0.0142, -0.062], [0.0182, -0.068], [0.0205, -0.075], [0.0205, -0.104], [0.0218, -0.106], [0.0218, -0.114], [0.0205, -0.1155], [0.0192, -0.1155], [0.0188, -0.112], [0.0095, -0.094], [0, -0.092]], undefined, undefined, 56);
  // Diamond grip, cooling fins, strike bezel, tail switch and clip.
  for (let i = 0; i < 5; i++) kit.knurled(p.black, 0.0136, 0.0125, 44, [0, 0, 0.054 - i * 0.0165], 0.0007);
  for (let i = 0; i < 5; i++) kit.turned(p.black, [[0.0204, -0.0009], [0.0216, -0.0006], [0.0216, 0.0006], [0.0204, 0.0009]], [0, 0, -0.078 - i * 0.0042]);
  for (let i = 0; i < 6; i++) kit.box(p.steel, [0.0075, 0.0026, 0.0034], [Math.cos(i * 1.0472) * 0.0202, Math.sin(i * 1.0472) * 0.0202, -0.1158], [0, 0, i * 1.0472 + Math.PI / 2], 0.0008);
  glassEye(kit, p, 0.0178, [0, 0, -0.1125]);
  kit.turned(p.rubber, [[0.0082, 0], [0.0078, 0.0018], [0.005, 0.0027], [0, 0.0029]], [0, 0, 0.0786], undefined, 28);
  kit.ring(p.accent, 0.0129, 0.0008, [0, 0, 0.0665]);
  kit.cord(p.steel, [[-0.0128, 0.003, 0.07], [-0.0168, 0.004, 0.066], [-0.0158, 0.004, 0.03], [-0.0146, 0.0036, 0.016], [-0.0172, 0.004, 0.009]], 0.0013, 24, 6);
  lanyard(kit, p, 0.004, -0.0118, 0.074);
  group.add(kit.build());
  return { group, hold: hold(group, p, gripOf(id)!), pose: "torch", use: "press" };
}

function staff(p: Paint, id: string, draw: (kit: Kit, group: THREE.Group) => void, use: Model["use"]): Model {
  const group = new THREE.Group();
  const kit = new Kit();
  draw(kit, group);
  group.add(kit.build());
  return { group, hold: hold(group, p, gripOf(id)!), pose: "staff", use };
}

function optic(p: Paint, id: string, draw: (kit: Kit, group: THREE.Group) => void): Model {
  const group = new THREE.Group();
  const kit = new Kit();
  draw(kit, group);
  group.add(kit.build());
  return { group, hold: hold(group, p, gripOf(id)!), pose: "optic", use: "press" };
}

function pointing(p: Paint): Model {
  const group = new THREE.Group();
  return { group, hold: hold(group, p, GRIP.mano!), pose: "point", use: "point" };
}

/** Three cups on their arms. They are thin shells: the hollow shows too. */
const spinner = (p: Paint, h: number) => {
  const kit = new Kit();
  kit.turned(p.metal, [[0.0036, -0.007], [0.0046, -0.005], [0.0046, 0.004], [0.003, 0.0066], [0, 0.0072]], undefined, [-Math.PI / 2, 0, 0], 24);
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3;
    kit.cord(p.metal, [[0, 0, 0], [Math.cos(a) * 0.012, 0, Math.sin(a) * 0.012], [Math.cos(a) * 0.024, 0, Math.sin(a) * 0.024]], 0.0009, 6, 7);
    // A cup is a cone with a round bottom, its mouth square to the arm.
    kit.turned(p.body, [[0.0002, 0.0105], [0.0034, 0.0095], [0.0062, 0.0062], [0.0092, 0.0004], [0.0098, 0], [0.0088, 0.0004], [0.0056, 0.0058], [0.003, 0.0086], [0.0002, 0.0094]], [Math.cos(a) * 0.031, 0, Math.sin(a) * 0.031], [0, -a, 0], 28);
  }
  const rotor = kit.build();
  rotor.traverse((o) => ((o as THREE.Mesh).castShadow = false));
  rotor.position.y = h / 2 + 0.05;
  return rotor;
};

const UP: V = [-Math.PI / 2, 0, 0];

export function buildTool(id: string, p: Paint): Model | null {
  switch (id) {
    case "mano":
      return pointing(p);
    case "bussola":
    case "geologo":
      return compass(p, id);
    case "altimetro":
    case "barometro":
      return gauge(p, id);
    case "astrolabio":
      return astrolabe(p, id);
    case "orologio":
      return watch(p, id);
    case "torcia":
      return torch(p, id);
    case "anemometro":
      return handheld(p, id, { name: "ANEMOMETRO", top: (k, h) => k.turned(p.rubber, [[0.0085, 0], [0.0075, 0.004], [0.0045, 0.0062]], [0, h / 2 - 0.0005, 0], UP).turned(p.metal, [[0.004, 0], [0.0032, 0.012], [0.0024, 0.044], [0.0016, 0.048]], [0, h / 2 + 0.002, 0], UP, 24), rotor: spinner });
    case "luxmetro":
      return handheld(p, id, { name: "LUXMETRO", top: (k, h) => k.turned(p.body, [[0.0215, -0.001], [0.0225, 0.001], [0.0225, 0.007], [0.021, 0.0092], [0.0178, 0.0094]], [0, h / 2, 0], UP).turned(p.metal, [[0.0182, 0.0088], [0.0182, 0.0104], [0.0166, 0.0108]], [0, h / 2, 0], UP).add(new THREE.SphereGeometry(0.0164, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), p.white, [0, h / 2 + 0.0098, 0]) });
    case "termoigrometro":
      return handheld(p, id, { name: "TERMOIGROMETRO", top: (k, h) => {
        k.turned(p.rubber, [[0.0105, 0], [0.0098, 0.006], [0.0078, 0.01], [0.0074, 0.03]], [0, h / 2 - 0.001, 0], UP);
        for (let i = 0; i < 4; i++) k.ring(p.rubber, 0.0086, 0.0008, [0, h / 2 + 0.013 + i * 0.0036, 0], UP);
        // The sensor breathes through a slotted cap.
        k.turned(p.metal, [[0.0066, 0], [0.0066, 0.026], [0.005, 0.0295], [0, 0.0305]], [0, h / 2 + 0.028, 0], UP);
        for (let i = 0; i < 8; i++) k.box(p.black, [0.0013, 0.017, 0.0006], [Math.sin(i * 0.7854) * 0.00655, h / 2 + 0.0415, Math.cos(i * 0.7854) * 0.00655], [0, i * 0.7854, 0], 0.0002);
      } });
    case "aria":
      return handheld(p, id, { h: 0.15, name: "ARIA", top: (k, h) => { k.plate(p.body, [0.052, 0.021, 0.0085], 0.006, 0.0015, [0, h / 2 + 0.0015, 0], UP); for (let i = 0; i < 6; i++) k.plate(p.metal, [0.047, 0.0185, 0.008], 0.0014, 0.0004, [0, h / 2 + 0.007 + i * 0.0036, 0], UP); for (const x of [-0.017, 0.017]) k.add(new THREE.CylinderGeometry(0.0022, 0.0022, 0.026, 12), p.steel, [x, h / 2 + 0.016, 0]); k.plate(p.body, [0.052, 0.021, 0.0085], 0.0052, 0.0018, [0, h / 2 + 0.0292, 0], UP); } });
    case "termico":
      return handheld(p, id, { trim: p.red, d: 0.032, name: "TERMOCAMERA", top: (k, h) => { k.turned(p.rubber, [[0.0215, 0], [0.0215, 0.012], [0.0195, 0.0145], [0.0185, 0.0145]], [0, h * 0.3, -0.014], [Math.PI, 0, 0]); k.knurled(p.black, 0.0185, 0.009, 40, [0, h * 0.3, -0.0315], 0.0009); glassEye(k, p, 0.0132, [0, h * 0.3, -0.036]); } });
    case "spettroradiometro":
      return handheld(p, id, { d: 0.034, name: "SPETTRORADIOMETRO", top: (k, h) => { k.turned(p.metal, [[0.0175, 0], [0.0175, 0.006], [0.0135, 0.009], [0.0135, 0.04], [0.0145, 0.042], [0.0145, 0.05], [0.0122, 0.0505]], [0, h * 0.32, -0.015], [Math.PI, 0, 0]); for (let i = 0; i < 3; i++) k.ring(p.black, 0.0136, 0.0006, [0, h * 0.32, -0.032 - i * 0.005]); glassEye(k, p, 0.0106, [0, h * 0.32, -0.0645]); } });
    case "gps":
      return handheld(p, id, { name: "GPS", top: (k, h) => k.turned(p.rubber, [[0.0118, -0.002], [0.0108, 0.004], [0.0092, 0.012], [0.0086, 0.034], [0.0068, 0.0395], [0.003, 0.0418], [0, 0.042]], [0.022, h / 2 - 0.002, -0.002], UP).ring(p.accent, 0.0104, 0.0007, [0.022, h / 2 + 0.0048, -0.002], UP) });
    case "contapassi":
      return handheld(p, id, { w: 0.06, h: 0.092, d: 0.018, name: "PASSI" });
    case "clinometro":
      return handheld(p, id, { w: 0.07, h: 0.11, name: "CLINOMETRO", top: (k, h) => {
        k.box(p.metal, [0.062, 0.0065, 0.018], [0, h / 2 + 0.0018, 0.002], undefined, 0.0016);
        const level = new THREE.MeshStandardMaterial({ color: 0xa9c94a, roughness: 0.08, emissive: 0x3a4a10, emissiveIntensity: 0.35 });
        k.add(new THREE.CapsuleGeometry(0.0048, 0.034, 8, 24).rotateZ(Math.PI / 2), level, [0, h / 2 + 0.0065, 0.003]);
        for (const x of [-0.0065, 0.0065]) k.add(new THREE.TorusGeometry(0.00488, 0.0003, 6, 28).rotateY(Math.PI / 2), p.black, [x, h / 2 + 0.0065, 0.003]);
        k.add(new THREE.CapsuleGeometry(0.0017, 0.0062, 6, 14).rotateZ(Math.PI / 2), p.lume, [0.0004, h / 2 + 0.0098, 0.0042]);
        for (const x of [-0.0245, 0.0245]) k.box(p.metal, [0.0046, 0.0135, 0.0145], [x, h / 2 + 0.0068, 0.003], undefined, 0.0014);
      } });
    case "telemetro":
      return handheld(p, id, { w: 0.058, h: 0.102, d: 0.05, name: "TELEMETRO", top: (k) => { for (const [y, r] of [[0.026, 0.0148], [-0.014, 0.0112]] as const) { k.turned(p.rubber, [[r + 0.0042, 0], [r + 0.0042, 0.012], [r + 0.003, 0.0148], [r + 0.0012, 0.015]], [0, y, -0.022], [Math.PI, 0, 0]); glassEye(k, p, r, [0, y, -0.0352]); } } });
    case "rotella":
      return handheld(p, id, { w: 0.074, h: 0.09, d: 0.034, name: "ROTELLA", top: (k, _h, group) => {
        k.turned(p.accent, [[0, 0.0165], [0.026, 0.0165], [0.0375, 0.0135], [0.0405, 0.009], [0.0405, -0.009], [0.0375, -0.0135], [0, -0.0135]], [0, -0.002, -0.006], undefined, 64);
        // The blade comes out at the foot, hooked.
        const blade = new THREE.CylinderGeometry(0.03, 0.03, 0.07, 20, 1, true, -0.24, 0.48).rotateZ(Math.PI / 2);
        blade.translate(0, 0, -0.0295);
        const yellow = new THREE.MeshStandardMaterial({ color: 0xe0b83a, roughness: 0.42, side: THREE.DoubleSide });
        k.add(blade, yellow, [-0.07, -0.0385, 0.001]);
        k.box(p.steel, [0.0016, 0.0165, 0.014], [-0.1055, -0.041, 0.0005], undefined, 0.0006).box(p.steel, [0.009, 0.007, 0.0008], [-0.1015, -0.0385, 0.0022], undefined, 0.0003);
        for (let i = 0; i < 26; i++) k.box(p.black, [0.0005, i % 5 ? 0.0028 : 0.0056, 0.0002], [-0.04 - i * 0.0024, i % 5 ? -0.0342 : -0.0356, i % 5 ? 0.00125 : 0.00135], undefined, 0.00005);
        for (const [i, n] of ["1", "2"].entries()) group.add(printed(n, 0.0066, [-0.0555 - i * 0.024, -0.0412, 0.0019], "#141414", [0, 0, 0], 700));
      } });
    case "laser":
      return handheld(p, id, { h: 0.15, name: "GNSS LASER", top: (k, h) => k.add(new THREE.CylinderGeometry(0.003, 0.0045, 0.014, 16), p.metal, [0, h / 2 + 0.005, 0]).turned(p.white, [[0, 0], [0.012, 0], [0.0245, 0.0042], [0.0258, 0.0068], [0.0245, 0.0094], [0.017, 0.0136], [0, 0.0152]], [0, h / 2 + 0.0105, 0], UP, 56).turned(p.accent, [[0.0256, 0.0058], [0.0262, 0.0068], [0.0256, 0.0078]], [0, h / 2 + 0.0105, 0], UP, 56) });
    case "drone":
      return tablet(p, id, 0.19, 0.105, (k) => {
        for (const x of [-0.074, 0.074]) {
          k.turned(p.rubber, [[0.0125, 0], [0.0122, 0.0016], [0.0096, 0.0028], [0.0075, 0.0018], [0.0032, 0.003]], [x, -0.05, 0.0066]).turned(p.metal, [[0.0022, 0.002], [0.0022, 0.0125], [0.0052, 0.014], [0.0066, 0.0152], [0.0066, 0.0168], [0.0058, 0.0176], [0.0028, 0.0168], [0, 0.0168]], [x, -0.05, 0.0066]);
          k.plate(p.shell, [0.034, 0.032, 0.013], 0.0175, 0.004, [x, -0.05, -0.0022]);
          const s = Math.sign(x);
          k.cord(p.rubber, [[x * 0.95, 0.05, -0.004], [x * 0.98, 0.062, -0.006], [x + s * 0.006, 0.086, -0.011], [x + s * 0.008, 0.108, -0.014]], 0.0036, 16, 10);
        }
      });
    case "stazione":
    case "volumetro":
    case "ipotesi":
    case "sezione":
    case "altego":
      return tablet(p, id);
    case "picchetti":
      return staff(p, id, (k) => {
        // A square stake with chamfered edges, driven end sharpened by four cuts.
        k.plate(p.wood, [0.019, 0.019, 0.0028], 0.5, 0.0012, [0, 0, -0.11]);
        k.add(new THREE.ConeGeometry(0.0128, 0.055, 4).rotateY(Math.PI / 4).rotateX(Math.PI / 2).toNonIndexed(), p.wood, [0, 0, 0.1665]);
        k.plate(p.red, [0.0198, 0.0198, 0.003], 0.03, 0.0012, [0, 0, -0.346]);
        for (const z of [-0.335, -0.285]) k.screw(p.steel, p.black, [0.0098, 0, z], 0.0018, [0, Math.PI / 2, 0]);
        const flag = new THREE.PlaneGeometry(0.13, 0.085, 26, 10).rotateX(Math.PI / 2);
        const at = flag.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < at.count; i++) { const x = at.getX(i) + 0.065; at.setXYZ(i, x + 0.0095, Math.sin(x * 62 + at.getZ(i) * 14) * 0.0075 * (x / 0.13) - x * x * 0.9, at.getZ(i) - 0.31); }
        flag.computeVertexNormals();
        k.add(flag, p.cloth);
      }, "plant");
    case "gnomone":
      return staff(p, id, (k) => {
        for (let i = 0; i < 5; i++) k.rod(i % 2 ? p.white : p.red, 0.008, 0.008, 0.0996, [0, 0, 0.09 - i * 0.1], 28);
        k.turned(p.brass, [[0.0084, 0], [0.0084, 0.012], [0.006, 0.018], [0.0008, 0.05], [0, 0.0505]], [0, 0, 0.139]).turned(p.brass, [[0.0086, 0], [0.0086, 0.008], [0.004, 0.012], [0.0034, 0.02], [0.0052, 0.025], [0.003, 0.03], [0, 0.031]], [0, 0, -0.36], [Math.PI, 0, 0]);
        // A bull's-eye level clamped to the pole tells when it is plumb.
        k.turned(p.black, [[0.0082, -0.006], [0.0108, -0.005], [0.0108, 0.005], [0.0082, 0.006]], [0, 0, -0.11]).box(p.black, [0.016, 0.01, 0.008], [-0.017, 0, -0.11], undefined, 0.002).turned(p.black, [[0, 0], [0.0105, 0], [0.0105, 0.008], [0.0088, 0.0086]], [-0.031, 0, -0.106], [Math.PI, 0, 0]).turned(new THREE.MeshStandardMaterial({ color: 0xb7cf4e, roughness: 0.08, emissive: 0x3a4a10, emissiveIntensity: 0.3 }), [[0.0088, 0.0078], [0.005, 0.0088], [0, 0.0092]], [-0.031, 0, -0.106], [Math.PI, 0, 0]);
      }, "plant");
    case "campionatore":
      return staff(p, id, (k) => {
        k.turned(p.wood, [[0, 0.07], [0.008, 0.069], [0.0128, 0.062], [0.0132, 0.05], [0.0112, 0.03], [0.0124, 0.004], [0.0128, -0.02], [0.0106, -0.046], [0.0092, -0.056], [0, -0.056]], undefined, undefined, 40);
        k.turned(p.steel, [[0.0055, -0.012], [0.0096, -0.008], [0.0102, 0.01], [0.0098, 0.012]], [0, 0, -0.058]);
        k.cord(p.steel, [[0, 0, -0.06], [0, -0.0015, -0.085], [0, -0.012, -0.102], [0, -0.013, -0.122]], 0.0044, 24, 12);
        // The blade is a shallow trough with a rounded point.
        const blade = new THREE.PlaneGeometry(1, 1, 18, 26);
        const at = blade.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < at.count; i++) { const v = at.getY(i) + 0.5; const half = 0.034 * Math.min(1, Math.sqrt(Math.max(0, 1 - Math.max(0, (v - 0.42) / 0.58) ** 2.2)) + 0.004) * (v < 0.08 ? 0.72 + v * 3.5 : 1); const x = at.getX(i) * 2 * half; at.setXYZ(i, x, -0.0135 + (x / 0.034) ** 2 * 0.0085 - Math.max(0, v - 0.75) * 0.01, -0.112 - v * 0.135); }
        blade.computeVertexNormals();
        const sheet = p.steel.clone();
        sheet.side = THREE.DoubleSide;
        sheet.userData = { ...p.steel.userData };
        k.add(blade, sheet);
        k.cord(p.leather, [[0.002, 0.004, 0.066], [0.016, -0.02, 0.078], [0.02, -0.058, 0.086], [0.006, -0.066, 0.088], [-0.003, -0.03, 0.078], [-0.002, -0.004, 0.066]], 0.0013, 36, 7);
      }, "strike");
    case "scala":
      return staff(p, id, (k) => {
        for (const x of [-0.09, 0]) {
          k.plate(p.metal, [0.021, 0.0135, 0.0035], 0.5, 0.0008, [x, 0, -0.1]);
          k.plate(p.rubber, [0.0245, 0.0175, 0.005], 0.026, 0.002, [x, 0, 0.152]);
        }
        for (let i = 0; i < 6; i++) {
          const z = 0.105 - i * 0.075;
          k.plate(p.metal, [0.0125, 0.011, 0.003], 0.072, 0.0004, [-0.045, 0, z], [0, Math.PI / 2, 0]);
          for (let j = 0; j < 9; j++) k.box(p.steel, [0.0022, 0.0009, 0.0105], [-0.073 + j * 0.007, 0.0056, z], undefined, 0.0003);
          for (const x of [-0.09, 0]) k.screw(p.steel, p.black, [x, 0.0069, z], 0.0026, UP);
        }
      }, "plant");
    case "binocolo":
      return optic(p, id, (k, group) => {
        for (const x of [-0.034, 0.034]) {
          k.turned(p.rubber, [[0.0255, -0.098], [0.0285, -0.096], [0.0292, -0.09], [0.0285, -0.07], [0.0262, -0.045], [0.0245, -0.03], [0.0252, -0.012], [0.0245, 0.012], [0.0205, 0.021], [0.0188, 0.0225]], [x, 0, 0], undefined, 56);
          for (let i = 0; i < 6; i++) k.ring(p.rubber, 0.0287 - i * 0.0006, 0.0008, [x, 0, -0.086 + i * 0.0052]);
          // Prism housing towards the hinge, then the eyepiece with its twist-up cup.
          k.plate(p.rubber, [0.031, 0.043, 0.013], 0.034, 0.005, [x * 0.8, 0.004, -0.006]);
          k.turned(p.black, [[0.0188, 0.02], [0.0188, 0.036], [0.018, 0.038]], [x, 0, 0]);
          k.knurled(p.black, 0.0194, 0.006, 48, [x, 0, 0.0285], 0.0007);
          k.turned(p.rubber, [[0.0178, 0.036], [0.0186, 0.039], [0.0188, 0.056], [0.0176, 0.0592], [0.0158, 0.0588], [0.0142, 0.0535]], [x, 0, 0]);
          glassEye(k, p, 0.0135, [x, 0, 0.0535], true);
          glassEye(k, p, 0.0242, [x, 0, -0.0935]);
          k.box(p.steel, [0.004, 0.0085, 0.0022], [x * 1.72, 0.0112, 0.012], [0, 0, x > 0 ? -0.5 : 0.5], 0.0008);
          k.cord(p.leather, [[x * 1.74, 0.013, 0.012], [x * 2.05, 0.004, 0.022], [x * 2.3, -0.045, 0.034], [x * 2.35, -0.12, 0.05]], 0.0024, 26, 8);
        }
        for (const z of [-0.052, 0.004]) k.rod(p.black, 0.0092, 0.0092, 0.018, [0, 0.004, z]).box(p.black, [0.036, 0.0095, 0.013], [0, 0.004, z], undefined, 0.003);
        k.rod(p.steel, 0.004, 0.004, 0.08, [0, 0.004, -0.02]).knurled(p.rubber, 0.0122, 0.017, 30, [0, 0.0075, 0.0225], 0.0011).turned(p.accent, [[0.0072, 0], [0.0066, 0.0008], [0, 0.001]], [0, 0.0075, 0.031]);
        group.add(printed("10 × 42", 0.005, [0.0265, 0.0258, -0.004], "#b9b6aa", [-Math.PI / 2, 0, 0]));
      });
    case "monocolo":
      return optic(p, id, (k) => {
        k.turned(p.rubber, [[0.03, -0.112], [0.0328, -0.11], [0.0335, -0.104], [0.0325, -0.07], [0.0295, -0.045], [0.0292, -0.02], [0.028, 0.012], [0.0245, 0.022]], undefined, undefined, 64);
        for (let i = 0; i < 5; i++) k.ring(p.rubber, 0.033 - i * 0.0003, 0.0009, [0, 0, -0.1 + i * 0.0058]);
        k.turned(p.metal, [[0.0246, 0.02], [0.0252, 0.0215], [0.0252, 0.0245], [0.0246, 0.026]]).knurled(p.black, 0.0248, 0.016, 52, [0, 0, 0.0345], 0.0011).turned(p.accent, [[0.0236, 0.0425], [0.0238, 0.0432], [0.0236, 0.0442]]);
        k.turned(p.black, [[0.0225, 0.042], [0.0205, 0.05], [0.0195, 0.056]]).turned(p.rubber, [[0.0195, 0.054], [0.0202, 0.058], [0.02, 0.0745], [0.0186, 0.0772], [0.0166, 0.0768], [0.0148, 0.0715]]);
        glassEye(k, p, 0.0142, [0, 0, 0.0715], true);
        glassEye(k, p, 0.0285, [0, 0, -0.1075]);
        lanyard(k, p, -0.024, -0.02, 0.018);
      });
    case "fotocamera":
      return optic(p, id, (k, group) => {
        k.plate(p.body, [0.13, 0.082, 0.012], 0.046, 0.004, undefined);
        k.plate(p.rubber, [0.131, 0.05, 0.004], 0.0465, 0.0036, [0, -0.0085, 0]);
        // The hump of the finder, the hot shoe, the eyecup.
        k.plate(p.body, outline([[-0.024, -0.014], [0.024, -0.014], [0.0185, 0.009], [0.0125, 0.0135], [-0.0125, 0.0135], [-0.0185, 0.009]]), 0.05, 0.004, [0, 0.05, -0.003]);
        k.plate(p.rubber, [0.031, 0.021, 0.006], 0.008, 0.0024, [0, 0.0505, 0.0265], undefined, [[0, 0, 0.019, 0.0115, 0.0025]]).box(p.glass, [0.0185, 0.011, 0.001], [0, 0.0505, 0.0245]);
        for (const x of [-0.0092, 0.0092]) k.box(p.steel, [0.0026, 0.0022, 0.017], [x, 0.0646, -0.002], undefined, 0.0006);
        // Lens: mount, focus and zoom rings, hood.
        k.turned(p.metal, [[0.0345, 0], [0.0345, 0.0032], [0.032, 0.004]], [-0.006, -0.002, -0.0225], [Math.PI, 0, 0]).turned(p.black, [[0.0325, 0.003], [0.0325, 0.0165], [0.0345, 0.02], [0.0345, 0.062], [0.0365, 0.066], [0.0365, 0.0695], [0.0332, 0.0695], [0.0302, 0.064]], [-0.006, -0.002, -0.0225], [Math.PI, 0, 0], 64);
        k.knurled(p.rubber, 0.0362, 0.0175, 64, [-0.006, -0.002, -0.0535], 0.0014).knurled(p.rubber, 0.0352, 0.0075, 80, [-0.006, -0.002, -0.0745], 0.0008).turned(p.red, [[0.0346, 0.0405], [0.0349, 0.0412], [0.0346, 0.0419]], [-0.006, -0.002, -0.0225], [Math.PI, 0, 0]);
        glassEye(k, p, 0.0295, [-0.006, -0.002, -0.087]);
        // Back: the screen in its frame, the wheel, the keys. Top: dials and shutter.
        k.plate(p.body, [0.079, 0.056, 0.004], 0.0045, 0.0014, [-0.014, -0.0085, 0.0235], undefined, [[0, 0, 0.07, 0.047, 0.0015]]).box(p.glass, [0.071, 0.048, 0.0015], [-0.014, -0.0085, 0.0238], undefined, 0.0004);
        k.knurled(p.black, 0.0092, 0.0028, 36, [0.0455, -0.012, 0.0238], 0.0006).turned(p.steel, [[0.0046, 0], [0.004, 0.0012], [0, 0.0014]], [0.0455, -0.012, 0.0246]);
        for (const [x, y] of [[0.0385, 0.009], [0.0525, 0.009], [0.0385, -0.03], [0.0525, -0.03]] as const) k.turned(p.rubber, [[0.0031, 0], [0.003, 0.0012], [0.0022, 0.0018], [0, 0.0019]], [x, y, 0.0228], undefined, 24);
        k.knurled(p.black, 0.0098, 0.0072, 40, [0.043, 0.0446, 0.004], 0.0007, UP).knurled(p.black, 0.0108, 0.0062, 44, [-0.047, 0.044, 0.002], 0.0007, UP).turned(p.metal, [[0.0058, 0], [0.0056, 0.0034], [0.0046, 0.0044], [0, 0.0038]], [0.053, 0.041, -0.0135], UP, 32);
        for (const x of [-0.067, 0.067]) k.ring(p.steel, 0.0036, 0.0008, [x, 0.031, 0], [0, 0, 0.3]).cord(p.leather, [[x, 0.028, 0], [x * 1.12, 0.012, 0.012], [x * 1.18, -0.05, 0.026], [x * 1.16, -0.13, 0.05]], 0.0024, 26, 8);
        group.add(printed("SESTANTE", 0.0042, [-0.014, 0.0235, 0.0234]));
      });
    case "sestante":
      return optic(p, id, (k) => {
        // The frame: a sixth of a circle, pierced, its limb toothed for the tangent screw.
        const [cy, R] = [0.062, 0.098];
        const [a0, a1] = [-Math.PI / 2 - 0.62, -Math.PI / 2 + 0.62];
        const s = new THREE.Shape();
        s.absarc(0, cy, R, a0, a1, false);
        s.lineTo(0.011, cy + 0.006);
        s.absarc(0, cy + 0.004, 0.0115, 0.2, Math.PI - 0.2, false);
        s.closePath();
        const window = (from: number, to: number, r0: number, r1: number) => {
          const h = new THREE.Path();
          h.absarc(0, cy, r1, from, to, false);
          h.absarc(0, cy, r0, to, from, true);
          h.closePath();
          s.holes.push(h);
        };
        window(a0 + 0.13, a0 + 0.56, 0.036, R - 0.017);
        window(a1 - 0.56, a1 - 0.13, 0.036, R - 0.017);
        k.plate(p.brass, s, 0.0045, 0.001);
        for (let i = 0; i <= 70; i++) { const a = a0 + 0.02 + (i / 70) * (a1 - a0 - 0.04); k.box(p.brass, [0.0011, 0.0022, 0.004], [Math.cos(a) * (R + 0.0006), cy + Math.sin(a) * (R + 0.0006), 0], [0, 0, a + Math.PI / 2], 0.0003); if (i % 2 === 0) k.box(p.black, [0.00045, i % 10 ? 0.0032 : 0.0062, 0.0002], [Math.cos(a) * (R - (i % 10 ? 0.0042 : 0.0056)), cy + Math.sin(a) * (R - (i % 10 ? 0.0042 : 0.0056)), 0.0023], [0, 0, a + Math.PI / 2], 0.0001); }
        // The index arm with its drum, both mirrors, the shades and the telescope.
        const arm = -Math.PI / 2 + 0.17;
        const on = (r: number, z: number): V => [Math.cos(arm) * r, cy + Math.sin(arm) * r, z];
        k.plate(p.brass, outline([[-0.0085, -0.006], [0.0085, -0.006], [0.0048, -0.03], [0.0052, -R + 0.014], [0.0105, -R + 0.006], [0.0105, -R - 0.007], [-0.0105, -R - 0.007], [-0.0105, -R + 0.006], [-0.0052, -R + 0.014], [-0.0048, -0.03]]), 0.0024, 0.0006, [0, cy, 0.0042], [0, 0, 0.17], [[0, -R + 0.0035, 0.0115, 0.0052, 0.001]]);
        k.turned(p.brass, [[0.0085, 0], [0.0085, 0.0028], [0.006, 0.004], [0, 0.0044]], [0, cy, 0.0052]).knurled(p.black, 0.0082, 0.0085, 32, on(R + 0.0125, 0.006), 0.0007, [0, Math.PI / 2, 0.17]).turned(p.white, [[0.0076, -0.0022], [0.0076, 0.0022]], on(R + 0.0125, 0.006), [0, Math.PI / 2, 0.17]);
        k.plate(p.black, [0.025, 0.023, 0.002], 0.0035, 0.0008, [0.001, cy + 0.0135, -0.007], [0, 0.6, 0]).box(p.glass, [0.0215, 0.0195, 0.001], [0.0022, cy + 0.0135, -0.0052], [0, 0.6, 0]);
        k.plate(p.black, [0.021, 0.023, 0.002], 0.003, 0.0008, [-0.037, 0.016, -0.0085], [0, -0.55, 0]).box(p.glass, [0.0175, 0.0195, 0.001], [-0.0378, 0.016, -0.0068], [0, -0.55, 0]);
        for (const [i, color] of [0x5a2a12, 0x23402c, 0x2a2438].entries()) k.plate(new THREE.MeshStandardMaterial({ color, roughness: 0.06, metalness: 0.2 }), [0.0165, 0.0185, 0.003], 0.0013, 0.0004, [-0.049 - i * 0.0014, 0.03 + i * 0.003, -0.012 - i * 0.003], [0.35 + i * 0.22, 0.5, 0.35]);
        k.turned(p.black, [[0.0128, -0.052], [0.014, -0.05], [0.014, -0.034], [0.0112, -0.028], [0.0108, 0.024], [0.0122, 0.027], [0.0122, 0.044], [0.0102, 0.046]], [0.024, 0.016, 0.012]).knurled(p.black, 0.0126, 0.008, 36, [0.024, 0.016, 0.048], 0.0007).box(p.brass, [0.01, 0.014, 0.012], [0.024, 0.003, 0.006], undefined, 0.002);
        glassEye(k, p, 0.0092, [0.024, 0.016, 0.0572], true);
        glassEye(k, p, 0.0116, [0.024, 0.016, -0.0385]);
        k.turned(p.wood, [[0, 0.036], [0.008, 0.035], [0.0115, 0.028], [0.0102, 0.012], [0.0118, -0.006], [0.0108, -0.024], [0.0078, -0.034], [0, -0.035]], [0.006, -0.004, -0.045], UP, 32);
        for (const y of [-0.036, 0.029]) k.box(p.brass, [0.012, 0.0055, 0.05], [0.006, y, -0.0245], undefined, 0.0018);
      });
    default:
      return null;
  }
}
