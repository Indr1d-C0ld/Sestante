import * as THREE from "three";
import type { CSM } from "three/examples/jsm/csm/CSM.js";
import { BONE, REF, rigOf, type BodyPart, type Marks } from "./bodyModel.ts";
import { carve } from "./carve.ts";
import { solidGeometry, stuff } from "./grain.ts";
import { EYE } from "./headModel.ts";
import { Kit } from "./kit.ts";
import { TILE, type V } from "./sculpt.ts";
import { shade } from "./shading.ts";

/** The explorer's body in true measures: a figure of known size is the quickest scale bar there is. */
export type AltEgo = { height: number; shoulders: number; build: number; shirt: string; trousers: string; skin: string; hair: string };

export type Figure = {
  group: THREE.Group;
  bones: THREE.Bone[];
  neck: THREE.Group;
  feet: THREE.Group[];
  /** Across the arm: the elbow folds about it. */
  hinges: THREE.Vector3[];
  spread: number;
  /** Takes the new colours and stature. False when shoulders or build ask for another body. */
  fit: (alt: AltEgo) => boolean;
  /** Has the body carved, once; until then the figure is empty. */
  wake: () => Promise<void>;
  dispose: () => void;
};

type Solids = { geometry: Record<BodyPart | "skin" | "glove", THREE.BufferGeometry>; marks: Marks };
const PARTS: BodyPart[] = ["trousers", "shirt", "head", "features", "straps", "hair", "pack", "collar", "scarf", "boot", "belt", "roll", "sole"];

/** One body serves every figure of the same build: the explorer and the copies left in the world. */
const bodies = new Map<string, { solids: Promise<Solids>; users: number }>();

const shapeOf = (alt: AltEgo) => {
  const k = alt.height / REF;
  return { half: Math.round((Math.max(0.17, alt.shoulders / 2) / k) * 500) / 500, build: Math.round(alt.build * 50) / 50 };
};

async function bodyFor(half: number, build: number): Promise<Solids> {
  const [marks, hand, ...solids] = await Promise.all([carve({ what: "marks", half, build }), carve({ what: "hand", grip: { kind: "rest" } }), ...PARTS.map((part) => carve({ what: "body", half, build, part }))]);
  const geometry = Object.fromEntries(PARTS.map((part, i) => [part, solidGeometry(solids[i]!)])) as Solids["geometry"];
  geometry.skin = solidGeometry(hand.skin);
  geometry.glove = solidGeometry(hand.glove!);
  return { geometry, marks };
}

/**
 * Facing −Z, feet at the origin. The body is carved 1.75 m tall and scaled to its owner: the crown of the skull, on the
 * soles of the boots, is at the declared height. The hat stands almost four centimetres above it.
 */
export function buildFigure(alt: AltEgo, csm: CSM | null): Figure {
  const { half, build } = shapeOf(alt);
  const key = `${half}|${build}`;
  const rig = rigOf(half);
  const group = new THREE.Group();
  const bones: THREE.Bone[] = [];
  const homes: V[] = [];
  const bone = (index: number, parent: THREE.Object3D, at: V, from: V) => {
    const b = new THREE.Bone();
    b.position.set(at[0] - from[0], at[1] - from[1], at[2] - from[2]);
    parent.add(b);
    bones[index] = b;
    homes[index] = at;
    return b;
  };
  const m = (side: number, v: V): V => [side * v[0], v[1], v[2]];
  const hips = bone(BONE.hips, group, rig.hip, [0, 0, 0]);
  const spine = bone(BONE.spine, hips, rig.spine, rig.hip);
  const chest = bone(BONE.chest, spine, rig.chest, rig.spine);
  const feet: THREE.Group[] = [];
  const hinges: THREE.Vector3[] = [];
  [-1, 1].forEach((side, i) => {
    const top: V = [side * rig.legX, 0.9, 0.004];
    const knee: V = [side * 0.095, rig.knee, -0.004];
    const thigh = bone(BONE.thighL + i, hips, top, rig.hip);
    const shin = bone(BONE.shinL + i, thigh, knee, top);
    const foot = new THREE.Group();
    const ankle = m(side, rig.ankle);
    foot.position.set(ankle[0] - knee[0], ankle[1] - knee[1], ankle[2] - knee[2]);
    shin.add(foot);
    feet.push(foot);
    const arm = bone(BONE.armL + i, chest, m(side, rig.shoulder), rig.chest);
    bone(BONE.foreL + i, arm, m(side, rig.elbow), m(side, rig.shoulder));
    hinges.push(new THREE.Vector3(Math.cos(rig.spread), side * Math.sin(rig.spread), 0));
  });
  const neck = new THREE.Group();
  neck.position.set(rig.head[0] - rig.chest[0], rig.head[1] - rig.chest[1], rig.head[2] - rig.chest[2]);
  chest.add(neck);

  const made: THREE.Material[] = [];
  const cloth = (...args: Parameters<typeof stuff>) => {
    const material = shade(stuff(...args), { key: "avatar" }, csm);
    made.push(material);
    return material;
  };
  type Tint = "shirt" | "trousers" | "skin" | "hair";
  const tinted: Record<Tint, (color: string) => THREE.Material> = {
    shirt: (c) => cloth("twill", c, 0.94, { painted: true, relief: 1.2 }),
    trousers: (c) => cloth("twill", c, 0.92, { painted: true, relief: 1.2 }),
    hair: (c) => cloth("hair", c, 0.58, { painted: true }),
    skin: (c) => cloth("skin", c, 0.52, { painted: true, relief: 0.22 }),
  };
  let worn = alt;
  let dispose = () => {};
  let gone = false;
  let waking: Promise<void> | null = null;

  const dress = async () => {
    let body = bodies.get(key);
    if (!body) bodies.set(key, (body = { solids: bodyFor(half, build), users: 0 }));
    body.users++;
    const own: THREE.BufferGeometry[] = [];
    dispose = () => {
      for (const g of own) g.dispose();
      if (--body.users > 0) return;
      if (bodies.get(key) === body) bodies.delete(key);
      void body.solids.then(({ geometry }) => Object.values(geometry).forEach((g) => g.dispose()));
    };
    const { geometry, marks } = await body.solids;
    if (gone) return;
    const add = (parent: THREE.Object3D, home: V, g: THREE.BufferGeometry, material: THREE.Material, tint?: Tint, side = 1) => {
      const mesh = new THREE.Mesh(g, material);
      mesh.position.set(-home[0], -home[1], -home[2]);
      mesh.scale.x = side;
      mesh.castShadow = mesh.receiveShadow = true;
      if (tint) mesh.userData.tint = tint;
      parent.add(mesh);
      return mesh;
    };
    const paint = { shirt: tinted.shirt(worn.shirt), trousers: tinted.trousers(worn.trousers), skin: tinted.skin(worn.skin), hair: tinted.hair(worn.hair) };
    const leather = cloth("leather", 0x5b3a22, 0.62, { painted: true });
    const canvas = cloth("canvas", 0x6f6442, 0.95, { painted: true });
    const blanket = cloth("felt", 0x4e5644, 0.98, { painted: true });
    const plain = { felt: cloth("felt", 0x8a7452, 0.97), hide: cloth("leather", 0x33221a, 0.6), brass: cloth("brushed", 0xb28a48, 0.38, { metal: 0.9 }), horn: cloth("plastic", 0x3d3128, 0.45), cord: cloth("canvas", 0xb9a878, 0.9) };

    group.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(bones, homes.map((h) => new THREE.Matrix4().makeTranslation(-h[0], -h[1], -h[2])));
    for (const part of ["shirt", "trousers", "straps"] as const) {
      const mesh = new THREE.SkinnedMesh(geometry[part], part === "straps" ? leather : paint[part]);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      if (part !== "straps") mesh.userData.tint = part;
      mesh.bind(skeleton, new THREE.Matrix4());
      group.add(mesh);
    }
    add(chest, rig.chest, geometry.collar, paint.shirt, "shirt");
    add(chest, rig.chest, geometry.scarf, cloth("twill", 0x2c4a4c, 0.93, { painted: true, relief: 0.8 }));
    add(chest, rig.chest, geometry.pack, canvas);
    add(chest, rig.chest, geometry.roll, blanket);
    add(hips, rig.hip, geometry.belt, leather);
    add(neck, rig.head, geometry.head, paint.skin, "skin");
    add(neck, rig.head, geometry.features, paint.skin, "skin");
    add(neck, rig.head, geometry.hair, paint.hair, "hair");
    const rubber = cloth("rubber", 0x201d1a, 0.92, { painted: true });
    const glove = cloth("leather", 0x5f4630, 0.74, { painted: true });
    const cords = new Kit();
    for (const lace of marks.laces) cords.cord(plain.cord, lace, 0.0016, lace.length < 4 ? 8 : 16, 5);
    const laces = cords.build(own);
    [-1, 1].forEach((side, i) => {
      const ankle = m(side, rig.ankle);
      add(feet[i]!, ankle, geometry.boot, leather, undefined, side);
      add(feet[i]!, ankle, geometry.sole, rubber, undefined, side);
      const lace = laces.clone();
      lace.position.set(-ankle[0], -ankle[1], -ankle[2]);
      lace.scale.x = side;
      feet[i]!.add(lace);
      const elbow = m(side, rig.elbow);
      const wrist = m(side, rig.wrist);
      for (const [g, material, tint] of [[geometry.skin, paint.skin, "skin"], [geometry.glove, glove, undefined]] as const) {
        const mesh = add(bones[BONE.foreL + i]!, [elbow[0] - wrist[0], elbow[1] - wrist[1], elbow[2] - wrist[2]], g, material, tint, side);
        mesh.rotation.z = side * rig.spread;
      }
    });

    // What is sewn on, screwed on and buckled.
    const trim = new Kit();
    marks.buttons.forEach((b) => trim.disc(plain.horn, 0.0062, 0.0032, [b[0], b[1], b[2] - 0.0012]));
    for (const c of marks.clasps) trim.frame(plain.brass, 0.034, 0.024, 0.0042, [c[0], c[1], c[2] + (c[2] > 0 ? 0.0015 : -0.0015)]);
    // A flask in the right pocket of the pack, a coil of cord on its left.
    const upright: V = [-Math.PI / 2, 0, 0];
    const [bx, by, bz] = marks.bottle;
    trim.turned(cloth("plastic", 0x3d4a41, 0.42), [[0, 0], [0.0245, 0], [0.027, 0.004], [0.027, 0.172], [0.0245, 0.186], [0.0165, 0.2], [0.0155, 0.208], [0, 0.208]], [bx, by, bz], upright);
    trim.turned(cloth("brushed", 0xb9bbb8, 0.34, { metal: 0.9 }), [[0, 0.206], [0.0168, 0.206], [0.0178, 0.209], [0.0178, 0.228], [0.0158, 0.232], [0, 0.232]], [bx, by, bz], upright);
    const [kx, ky, kz] = marks.coil;
    const rope = cloth("canvas", 0xa8996f, 0.92);
    for (let i = 0; i < 5; i++) trim.cord(rope, Array.from({ length: 13 }, (_, k): V => { const a = (k / 12) * Math.PI * 2; return [kx + (i % 2 ? 0.0065 : -0.0045) + Math.sin(a * 2 + i) * 0.003, ky + Math.cos(a) * (0.082 + i * 0.0032) - i * 0.0022, kz + Math.sin(a) * (0.034 + i * 0.0036)]; }), 0.0046, 44, 7);
    trim.cord(rope, Array.from({ length: 25 }, (_, k): V => { const a = (k / 24) * Math.PI * 8; return [kx + 0.001 + Math.cos(a) * 0.0155, ky + 0.058 + k * 0.0011, kz + Math.sin(a) * 0.045]; }), 0.0044, 90, 7);
    const fixed = trim.build(own);
    fixed.position.set(-rig.chest[0], -rig.chest[1], -rig.chest[2]);
    chest.add(fixed);
    const q = marks.buckle;
    const buckle = new Kit().frame(plain.brass, 0.05, 0.042, 0.0058, [q[0], q[1], q[2] - 0.0022]).box(plain.brass, [0.029, 0.0036, 0.003], [q[0] + 0.006, q[1], q[2] - 0.0042], undefined, 0.0012).build(own);
    buckle.position.set(-rig.hip[0], -rig.hip[1], -rig.hip[2]);
    hips.add(buckle);
    const eye = new THREE.SphereGeometry(EYE, 32, 24);
    own.push(eye);
    const iris = shade(new THREE.MeshStandardMaterial({ map: eyeTexture(), roughness: 0.14 }), { key: "avatar" }, csm);
    made.push(iris);
    for (const e of marks.eyes) {
      const ball = add(neck, [rig.head[0] - e[0], rig.head[1] - e[1], rig.head[2] - e[2]], eye, iris);
      ball.rotation.y = Math.PI;
    }
    const [brim, band] = hat();
    own.push(brim, band);
    add(neck, rig.head, brim, plain.felt);
    add(neck, rig.head, band, plain.hide);
    group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = o.receiveShadow = true;
    });
  };

  const scale = (height: number) => group.scale.setScalar(height / REF);
  scale(alt.height);
  return {
    group, bones, neck, feet, hinges, spread: rig.spread,
    fit: (next) => {
      const shape = shapeOf(next);
      for (const tint of ["shirt", "trousers", "skin", "hair"] as const) {
        if (next[tint] === worn[tint]) continue;
        // A new material rather than a new colour: the WebGPU engine keeps its own copy of each.
        const material = tinted[tint](next[tint]);
        group.traverse((o) => {
          if (o.userData.tint === tint) (o as THREE.Mesh).material = material;
        });
      }
      worn = next;
      scale(next.height);
      return `${shape.half}|${shape.build}` === key;
    },
    wake: () => (waking ??= dress()),
    dispose: () => {
      gone = true;
      dispose();
      for (const material of made) material.dispose();
    },
  };
}

let eyes: THREE.Texture | null = null;
export function eyeTexture() {
  if (eyes) return eyes;
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 512;
  const c = canvas.getContext("2d")!;
  const [cx, cy] = [256, 256];
  c.fillStyle = "#cfc4ba";
  c.fillRect(0, 0, 1024, 512);
  const glow = (r0: number, r1: number, from: string, to: string, y = cy) => {
    const g = c.createRadialGradient(cx, y, r0, cx, y, r1);
    g.addColorStop(0, from);
    g.addColorStop(1, to);
    c.fillStyle = g;
    c.fillRect(0, 0, 512, 512);
  };
  // The white is never white: pink towards the corners, veined, in the shade of the upper lid.
  glow(70, 210, "rgba(222,214,206,1)", "rgba(196,150,136,1)");
  let seed = 9;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 46; i++) {
    const a = (i % 2 ? 0 : Math.PI) + (next() - 0.5) * 1.3;
    let r = 190;
    c.strokeStyle = `rgba(168,66,54,${0.1 + next() * 0.16})`;
    c.lineWidth = 0.8 + next();
    c.beginPath();
    c.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    while (r > 95 + next() * 60) {
      r -= 12;
      c.lineTo(cx + Math.cos(a) * r + (next() - 0.5) * 9, cy + Math.sin(a) * r + (next() - 0.5) * 9);
    }
    c.stroke();
  }
  const R = 66;
  glow(R - 8, R + 7, "rgba(44,32,26,1)", "rgba(44,32,26,0)");
  c.save();
  c.beginPath();
  c.arc(cx, cy, R, 0, Math.PI * 2);
  c.clip();
  glow(18, R, "#8a6238", "#3a281a");
  for (let i = 0; i < 260; i++) {
    const a = next() * Math.PI * 2;
    const [r0, r1] = [24 + next() * 12, R - next() * 18];
    c.strokeStyle = next() > 0.45 ? `rgba(196,150,92,${0.12 + next() * 0.3})` : `rgba(28,18,10,${0.12 + next() * 0.3})`;
    c.lineWidth = 0.7 + next() * 1.4;
    c.beginPath();
    c.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    c.lineTo(cx + Math.cos(a + (next() - 0.5) * 0.1) * r1, cy + Math.sin(a) * r1);
    c.stroke();
  }
  glow(R * 0.72, R, "rgba(20,12,8,0)", "rgba(20,12,8,.75)");
  c.restore();
  glow(23, 28, "#050403", "rgba(5,4,3,0)");
  const lid = c.createLinearGradient(0, cy - 62, 0, cy - 8);
  lid.addColorStop(0, "rgba(38,22,16,.78)");
  lid.addColorStop(1, "rgba(38,22,16,0)");
  c.fillStyle = lid;
  c.fillRect(0, 0, 512, cy);
  eyes = new THREE.CanvasTexture(canvas);
  eyes.colorSpace = THREE.SRGBColorSpace;
  eyes.anisotropy = 4;
  return eyes;
}

/** A felt field hat: turned profile, then pinched at the crown and bent at the brim by hand, as they are. */
export function hat(): [THREE.BufferGeometry, THREE.BufferGeometry] {
  // Metres out from the head band, and above it. The brim is one felt thick, with its lower face.
  const profile = [[-0.0125, 0.014], [-0.0105, 0.004], [-0.0045, -0.0028], [0.02, -0.0045], [0.045, -0.0055], [0.066, -0.0045], [0.0705, -0.0025], [0.0685, 0.0005], [0.045, -0.001], [0.02, 0.0005], [0.005, 0.0025], [0.0005, 0.007], [-0.0005, 0.018], [-0.002, 0.034], [-0.0045, 0.052], [-0.0085, 0.066], [-0.015, 0.0765], [-0.026, 0.0835], [-0.042, 0.0855], [-0.06, 0.0855], [-0.0999, 0.085]] as const;
  const surface = (list: readonly (readonly [number, number])[], tile: number) => {
    const sides = 72;
    const position: number[] = [];
    const uv: number[] = [];
    const index: number[] = [];
    let along = 0;
    list.forEach(([out, up], j) => {
      if (j) along += Math.hypot(out - list[j - 1]![0], up - list[j - 1]![1]);
      for (let i = 0; i <= sides; i++) {
        const a = (i / sides) * Math.PI * 2;
        const [c, s] = [Math.cos(a), Math.sin(a)];
        const close = Math.max(0, 1 + Math.min(0, out) / 0.1);
        const flare = Math.max(0, out);
        let x = c * (0.0835 * close + flare);
        let z = s * (0.1035 * close + flare * 1.06);
        // Raised at the sides, lowered in front and behind.
        let y = up + (flare / 0.07) ** 1.5 * (0.017 * c * c - 0.012 * s * s);
        const crown = Math.max(0, Math.min(1, (up - 0.03) / 0.05));
        // The dent along the crown, and the two pinches where fingers take it.
        y -= crown * 0.0125 * Math.exp(-((x / 0.021) ** 2)) * (1 - 0.45 * Math.abs(z) / 0.1);
        if (z < 0) x *= 1 - crown * 0.2 * Math.exp(-(((z + 0.062) / 0.03) ** 2));
        y -= crown * 0.006 * Math.max(0, z / 0.09);
        z -= crown * 0.002;
        position.push(x, y + 1.7015, z + 0.0125);
        uv.push((a * 0.1) / tile, along / tile);
        if (j && i < sides) {
          const q = j * (sides + 1) + i;
          index.push(q - sides - 1, q, q - sides, q, q + 1, q - sides);
        }
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(index);
    g.computeVertexNormals();
    // The seam's two edges share one normal.
    const n = g.attributes.normal as THREE.BufferAttribute;
    for (let j = 0; j < list.length; j++) {
      const [a, b] = [j * (sides + 1), j * (sides + 1) + sides];
      const v = new THREE.Vector3(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize();
      n.setXYZ(a, v.x, v.y, v.z);
      n.setXYZ(b, v.x, v.y, v.z);
    }
    return g;
  };
  return [surface(profile, TILE.felt), surface([[0.0008, 0.0035], [0.0032, 0.0045], [0.0032, 0.012], [0.0024, 0.0265], [0.0002, 0.0275]], TILE.leather)];
}

/**
 * The body's pose: walking (a turn of the phase is two steps), crouched from 0 to 1, in the air, and looking up or down.
 * The knee folds while the leg swings forward and gives a little when the foot lands; arms swing against the legs.
 */
export function poseFigure(figure: Figure, phase: number, speed: number, crouch = 0, air = 0, pitch = 0) {
  const { bones } = figure;
  const stepping = Math.min(1, speed / 1.2) * (1 - air);
  const run = Math.max(0, Math.min(1, (speed - 2) / 2.5));
  const reach = (0.42 + run * 0.32) * stepping;
  const squat = Math.max(0, Math.min(1, crouch));
  const fold = squat * 1.12;
  for (const [i, half] of [0, Math.PI].entries()) {
    const p = phase + half;
    const side = i === 0 ? -1 : 1;
    // Landing at multiples of half a turn: the leg is furthest ahead there, then sweeps back under the body.
    const swing = Math.cos(p);
    const lifting = Math.max(0, -Math.sin(p));
    const bend = (0.12 + lifting * (0.95 + run * 0.55)) * stepping + air * 0.7 + 0.04;
    // Facing −Z, a positive turn about X brings a hanging limb forward.
    bones[BONE.thighL + i]!.rotation.set(swing * reach + bend * 0.32 + fold + air * 0.25, 0, side * (0.02 + squat * 0.2));
    bones[BONE.shinL + i]!.rotation.x = -(bend + fold * 2);
    figure.feet[i]!.rotation.x = fold + bend * 0.68 - swing * reach * 0.55 - air * 0.45;
    // The rest pose holds the arms away from the body: here they come down along it.
    const away = 0.13 + air * 0.35 + run * 0.06 + squat * 0.1;
    bones[BONE.armL + i]!.rotation.set(-swing * reach * 0.8 + squat * 0.55 + air * 0.4 - 0.05, side * run * 0.25 * stepping, side * (away - figure.spread));
    const elbow = 0.24 + run * 1.15 * stepping + Math.max(0, -swing) * 0.3 * stepping + squat * 0.75;
    bones[BONE.foreL + i]!.quaternion.setFromAxisAngle(figure.hinges[i]!, elbow);
  }
  const hips = bones[BONE.hips]!;
  hips.position.y = 0.93 - (0.41 + 0.39) * (1 - Math.cos(fold)) + (-Math.cos(phase * 2) * 0.014 - 0.008) * stepping;
  hips.position.z = squat * 0.05;
  hips.rotation.set(0, -Math.cos(phase) * 0.09 * stepping, Math.sin(phase) * 0.03 * stepping);
  const lean = -(0.03 * stepping + run * 0.16 + squat * 0.42);
  bones[BONE.spine]!.rotation.set(lean * 0.55, Math.cos(phase) * 0.08 * stepping, -Math.sin(phase) * 0.025 * stepping);
  bones[BONE.chest]!.rotation.set(lean * 0.45, Math.cos(phase) * 0.08 * stepping, 0);
  figure.neck.rotation.set(Math.max(-0.7, Math.min(0.7, pitch * 0.7)) - lean * 0.7, -Math.cos(phase) * 0.06 * stepping, 0);
}
