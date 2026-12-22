import * as THREE from "three";
import type { CSM } from "three/examples/jsm/csm/CSM.js";
import { shade } from "./shading.ts";

/** The explorer's body in true measures: a figure of known size is the quickest scale bar there is. */
export type AltEgo = { height: number; shoulders: number; build: number; shirt: string; trousers: string; skin: string };

export type Figure = {
  group: THREE.Group;
  /** All that moves together above the hips. */
  body: THREE.Group;
  hips: THREE.Group;
  legs: THREE.Group[];
  knees: THREE.Group[];
  feet: THREE.Object3D[];
  arms: THREE.Group[];
  elbows: THREE.Group[];
  head: THREE.Group;
  thigh: number;
  hip: number;
  dispose: () => void;
};

/** Facing −Z, feet at the origin. Proportions follow the classic canon: legs 47% of the height, head one eighth, arms 44%. */
export function buildFigure(alt: AltEgo, csm: CSM | null): Figure {
  const h = alt.height;
  const k = h / 1.75;
  const material = (color: string, roughness = 0.86) => shade(new THREE.MeshStandardMaterial({ color, roughness, metalness: 0 }), { key: "avatar" }, csm);
  const shirt = material(alt.shirt);
  const trousers = material(alt.trousers);
  const skin = material(alt.skin, 0.62);
  const boots = material("#3a2c20", 0.7);
  const canvas = material("#6b5a3c", 0.9);
  const felt = material("#8a7650", 0.95);
  const all = [shirt, trousers, skin, boots, canvas, felt];
  const group = new THREE.Group();
  const hips = new THREE.Group();
  const body = new THREE.Group();
  const add = (parent: THREE.Object3D, geometry: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
    const mesh = new THREE.Mesh(geometry, m);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  const hip = h * 0.53;
  const thigh = hip * 0.47;
  const shin = hip * 0.45;
  const shoulderY = h * 0.82 - hip;
  const halfShoulder = Math.max(0.1, alt.shoulders / 2);
  const limb = 0.052 * k * alt.build;
  const armRadius = 0.04 * k * alt.build;
  hips.position.y = hip;
  group.add(hips);
  hips.add(body);

  const knees: THREE.Group[] = [];
  const feet: THREE.Object3D[] = [];
  const legs = [-1, 1].map((side) => {
    const leg = new THREE.Group();
    leg.position.x = side * Math.min(halfShoulder * 0.45, 0.1 * k);
    add(leg, new THREE.CylinderGeometry(limb * 1.42, limb * 1.06, thigh, 14), trousers, 0, -thigh / 2, 0);
    add(leg, new THREE.SphereGeometry(limb * 1.42, 14, 10), trousers);
    const knee = new THREE.Group();
    knee.position.y = -thigh;
    add(knee, new THREE.SphereGeometry(limb * 1.07, 14, 10), trousers);
    add(knee, new THREE.CylinderGeometry(limb * 1.05, limb * 0.92, shin * 0.72, 14), trousers, 0, -shin * 0.36, 0);
    add(knee, new THREE.CylinderGeometry(limb * 0.98, limb * 0.9, shin * 0.34, 14), boots, 0, -shin * 0.84, 0);
    const foot = new THREE.Group();
    foot.position.y = -shin;
    const sole = hip - thigh - shin;
    const shoe = add(foot, new THREE.CapsuleGeometry(limb * 0.86, h * 0.085, 5, 12).rotateX(Math.PI / 2), boots, 0, -sole * 0.42, -h * 0.034);
    shoe.scale.y = (sole * 0.62) / (limb * 0.86);
    add(foot, new THREE.BoxGeometry(limb * 1.7, sole * 0.22, h * 0.14), boots, 0, -sole * 0.89, -h * 0.03);
    knee.add(foot);
    leg.add(knee);
    hips.add(leg);
    knees.push(knee);
    feet.push(foot);
    return leg;
  });

  const elbows: THREE.Group[] = [];
  const upperArm = h * 0.172;
  const forearm = h * 0.145;
  const arms = [-1, 1].map((side) => {
    const arm = new THREE.Group();
    arm.position.set(side * (halfShoulder - armRadius), shoulderY, 0);
    add(arm, new THREE.SphereGeometry(armRadius * 1.36, 14, 10), shirt);
    add(arm, new THREE.CylinderGeometry(armRadius * 1.3, armRadius * 1.02, upperArm, 12), shirt, 0, -upperArm / 2, 0);
    const elbow = new THREE.Group();
    elbow.position.y = -upperArm;
    add(elbow, new THREE.SphereGeometry(armRadius * 1.03, 12, 9), shirt);
    add(elbow, new THREE.CylinderGeometry(armRadius, armRadius * 0.82, forearm * 0.8, 12), shirt, 0, -forearm * 0.4, 0);
    add(elbow, new THREE.CylinderGeometry(armRadius * 0.72, armRadius * 0.66, forearm * 0.24, 12), skin, 0, -forearm * 0.88, 0);
    const hand = add(elbow, new THREE.CapsuleGeometry(armRadius * 0.86, h * 0.03, 5, 10), skin, 0, -forearm - h * 0.028, -0.004);
    hand.scale.set(0.62, 1, 1.1);
    arm.add(elbow);
    body.add(arm);
    elbows.push(elbow);
    return arm;
  });

  // Trunk: a turned profile, flattened front to back.
  const wide = (halfShoulder - armRadius * 0.9) / 0.17;
  const profile = [[0, -0.05], [0.125, -0.045], [0.132, 0.02], [0.122, 0.1], [0.135, 0.2], [0.158, 0.32], [0.17, 0.42], [0.15, 0.48], [0.07, 0.525], [0.045, 0.55], [0, 0.555]] as const;
  const trunk = add(body, new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, (y / 0.5) * shoulderY)), 24), shirt);
  trunk.scale.set(wide, 1, 0.66 * k * alt.build);
  add(body, new THREE.CylinderGeometry(0.135, 0.135, 0.035 * k, 24), boots, 0, 0.005, 0).scale.set(wide, 1, 0.68 * k * alt.build);
  add(body, new THREE.CylinderGeometry(0.042 * k, 0.05 * k, h * 0.05, 14), skin, 0, h * 0.865 - hip, 0);

  // The pack on the back, with its bedroll: from behind, it is what one sees.
  const deep = 0.1 * k * alt.build;
  add(body, new THREE.CapsuleGeometry(0.095 * k, 0.2 * k, 6, 16), canvas, 0, shoulderY * 0.62, deep + 0.055 * k).scale.set(1.35, 1, 0.72);
  add(body, new THREE.CapsuleGeometry(0.045 * k, 0.24 * k, 6, 14).rotateZ(Math.PI / 2), felt, 0, shoulderY * 0.62 + 0.225 * k, deep + 0.04 * k);
  add(body, new THREE.CapsuleGeometry(0.06 * k, 0.07 * k, 6, 14), canvas, 0, shoulderY * 0.48, deep + 0.115 * k).scale.set(1.3, 1, 0.6);
  for (const side of [-1, 1]) add(body, new THREE.TorusGeometry(shoulderY * 0.33, 0.014 * k, 6, 20, Math.PI).rotateY(Math.PI / 2), boots, side * halfShoulder * 0.48, shoulderY * 0.7, 0.01).scale.set(1.4, 1, 0.42);

  const head = new THREE.Group();
  head.position.y = h * 0.885 - hip;
  const skull = h / 16;
  add(head, new THREE.SphereGeometry(skull, 22, 16), skin, 0, skull * 0.86, 0).scale.set(0.84, 1.06, 0.96);
  add(head, new THREE.ConeGeometry(skull * 0.14, skull * 0.42, 8).rotateX(-0.35), skin, 0, skull * 0.78, -skull * 0.95);
  add(head, new THREE.SphereGeometry(skull * 1.04, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), boots, 0, skull * 0.86, skull * 0.1).scale.set(0.86, 1.03, 0.94);
  // The brim is counted out of the stature: the crown of the hat rests on the head, and the height stays the declared one.
  add(head, new THREE.CylinderGeometry(skull * 1.75, skull * 1.85, skull * 0.09, 28), felt, 0, skull * 1.34, 0).scale.z = 1.12;
  add(head, new THREE.CylinderGeometry(skull * 0.72, skull * 0.98, skull * 0.5, 24), felt, 0, skull * 1.58, 0);
  body.add(head);

  return {
    group, body, hips, legs, knees, feet, arms, elbows, head, thigh, hip,
    dispose: () => {
      group.traverse((item) => {
        if (item instanceof THREE.Mesh) item.geometry.dispose();
      });
      for (const row of all) row.dispose();
    },
  };
}

/**
 * The body's pose: walking (a turn of the phase is two steps), crouched from 0 to 1, in the air, and looking up or down.
 * The knee folds while the leg swings forward and gives a little when the foot lands; arms swing against the legs.
 */
export function poseFigure(figure: Figure, phase: number, speed: number, crouch = 0, air = 0, pitch = 0) {
  const stepping = Math.min(1, speed / 1.2) * (1 - air);
  const run = Math.max(0, Math.min(1, (speed - 2) / 2.5));
  const reach = (0.42 + run * 0.32) * stepping;
  const squat = Math.max(0, Math.min(1, crouch));
  // Two folded segments of equal length lower the hips by 1 − cos of the fold.
  const fold = squat * 1.18;
  for (const [i, side] of [0, Math.PI].entries()) {
    const p = phase + side;
    // Landing at multiples of half a turn: the leg is furthest ahead there, then sweeps back under the body.
    const swing = Math.cos(p);
    const lifting = Math.max(0, -Math.sin(p));
    const bend = (0.12 + lifting * (0.95 + run * 0.55)) * stepping + air * 0.7;
    // Facing −Z, a positive turn about X brings a hanging limb forward.
    figure.legs[i]!.rotation.x = swing * reach + bend * 0.32 + fold + air * 0.25;
    figure.knees[i]!.rotation.x = -(bend + fold * 2);
    figure.feet[i]!.rotation.x = fold + bend * 0.5 - swing * reach * 0.35;
    figure.arms[i]!.rotation.x = -swing * reach * 0.8 + squat * 0.35 + air * 0.4;
    figure.arms[i]!.rotation.z = (i === 0 ? -1 : 1) * (0.07 + air * 0.35);
    figure.elbows[i]!.rotation.x = 0.16 + run * 1.15 * stepping + Math.max(0, -swing) * 0.3 * stepping + squat * 0.6;
  }
  figure.hips.position.y = figure.hip - figure.thigh * 2 * (1 - Math.cos(fold)) + (-Math.cos(phase * 2) * 0.014 - 0.008) * stepping;
  figure.hips.rotation.y = -Math.cos(phase) * 0.09 * stepping;
  figure.body.rotation.y = Math.cos(phase) * 0.16 * stepping;
  figure.body.rotation.x = -(0.03 * stepping + run * 0.16 + squat * 0.42);
  figure.head.rotation.x = Math.max(-0.7, Math.min(0.7, pitch * 0.7)) - figure.body.rotation.x * 0.7;
}
