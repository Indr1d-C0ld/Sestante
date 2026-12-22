import * as THREE from "three";
import { turnTo } from "../core/measure.ts";
import { buildTool, GRIPS, handFor, makePaint, type Model, type Paint, type PoseName } from "./toolModels.ts";

/** What the instrument shows, written by the field screen from the same reading as its card. */
export type Face = {
  title: string;
  big?: [string, string];
  rows: [string, string][];
  dial?: { kind: "bussola" } | { kind: "orologio" } | { kind: "astrolabio" } | { kind: "scala"; min: number; max: number; step: number; label: string; unit: string; marker?: number };
  /** Reading of the needle: the gauge's own unit. */
  value?: number;
  /** Hours, minutes, seconds. */
  time?: [number, number, number];
};

export type HandsFrame = {
  yaw: number; pitch: number;
  /** Phase of the walking cycle, a turn every two steps. */
  phase: number; speed: number; running: boolean; vy: number;
  /** Metres to what stands ahead. */
  ahead: number;
  fov: number; exposure: number; wind: number; declination: number;
  /** The hands leave the view: from outside, on the drone, during a flight of the camera. */
  hidden: boolean;
  /** The optic is at the eye: the view through it takes the hands' place. */
  scoped: boolean;
};

type Pose = { at: THREE.Vector3; turn: THREE.Euler };
const pose = (x: number, y: number, z: number, rx: number, ry: number, rz: number): Pose => ({ at: new THREE.Vector3(x, y, z), turn: new THREE.Euler(rx, ry, rz) });

/** Camera space: x right, y up, −z ahead; metres. `near` is the instrument brought up to be read. */
const POSES: Record<PoseName, { rest: Pose; near: Pose }> = {
  device: { rest: pose(0.17, -0.118, -0.42, -0.32, -0.3, -0.05), near: pose(0.025, -0.052, -0.265, -0.16, -0.08, 0) },
  tablet: { rest: pose(0.15, -0.138, -0.46, -0.52, -0.2, -0.03), near: pose(0, -0.03, -0.31, -0.12, 0, 0) },
  dial: { rest: pose(0.155, -0.112, -0.37, -0.62, -0.22, 0), near: pose(0, -0.045, -0.235, -0.3, 0, 0) },
  watch: { rest: pose(-0.02, -0.112, -0.36, -0.34, 0.2, 0.32), near: pose(0, -0.012, -0.245, -0.06, 0.16, 0.2) },
  torch: { rest: pose(0.18, -0.135, -0.4, 0.05, 0.08, 0), near: pose(0.12, -0.11, -0.4, 0, 0.04, 0) },
  staff: { rest: pose(0.2, -0.16, -0.42, 0.95, 0.12, 0.05), near: pose(0.06, -0.12, -0.42, 0.9, 0.5, 0) },
  optic: { rest: pose(0, -0.028, -0.21, 0, 0, 0), near: pose(0, -0.028, -0.21, 0, 0, 0) },
  point: { rest: pose(0.17, -0.42, -0.36, 0.2, 0.15, 0), near: pose(0.17, -0.42, -0.36, 0.2, 0.15, 0) },
};

/** A damped spring: needles overshoot, hands lag behind the gaze. */
class Spring {
  x = 0;
  v = 0;
  private stiffness: number;
  private damping: number;
  constructor(stiffness: number, damping: number) {
    this.stiffness = stiffness;
    this.damping = damping;
  }
  to(target: number, dt: number) {
    // Small steps: at 15 frames a second a stiff spring would otherwise fly off.
    const n = Math.max(1, Math.ceil(dt / 0.008));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v += ((target - this.x) * this.stiffness - this.v * this.damping) * h;
      this.x += this.v * h;
    }
    return this.x;
  }
}

const smooth = (t: number) => t * t * (3 - 2 * t);
const clamp = THREE.MathUtils.clamp;

export class Hands {
  readonly group = new THREE.Group();
  private paint: Paint;
  private models = new Map<string, Model | null>();
  private current: Model | null = null;
  private currentId = "mano";
  private wantedId = "mano";
  /** 0 out of view, 1 in hand. */
  private raised = 0;
  private nearness = 0;
  near = false;
  enabled = true;
  private use = 1;
  private lagX = new Spring(90, 15);
  private lagY = new Spring(90, 15);
  private drop = new Spring(120, 14);
  private needle = new Spring(38, 5.5);
  private needleTarget = 0;
  private retreat = 0;
  private lastYaw = 0;
  private lastPitch = 0;
  private breath = 0;
  private face: Face | null = null;
  private faceKey = "";
  private dialKey = "";
  private seconds = 0;
  private gone = false;

  constructor(shirt: string, skin: string) {
    this.paint = makePaint(shirt, skin);
    this.group.name = "hands";
    this.group.visible = false;
  }

  /** The sleeves follow the explorer's clothes. */
  dress(shirt: string, skin: string) {
    (this.paint.sleeve as THREE.MeshStandardMaterial).color.set(shirt);
    (this.paint.skin as THREE.MeshStandardMaterial).color.set(skin);
    this.group.traverse((o) => {
      const tint = o.userData.tint as "sleeve" | "skin" | undefined;
      if (tint) ((o as THREE.Mesh).material as THREE.MeshStandardMaterial).color.set(tint === "sleeve" ? shirt : skin);
    });
  }

  /** Carves ahead, one at a time, the hands every instrument asks for. */
  async prepare() {
    for (const grip of GRIPS) {
      if (this.gone) return;
      await handFor(grip).catch(() => null);
    }
  }

  equip(id: string) {
    // Taken up again it stays where it is: at the eyes, if it was there.
    if (id === this.wantedId) return;
    this.wantedId = id;
    this.near = false;
  }

  /** The gesture of using it. The empty hand points at what is examined. */
  gesture() {
    this.use = 0;
    if (this.wantedId === "mano") this.raised = Math.max(this.raised, 0.01);
  }

  private model(id: string) {
    if (!this.models.has(id)) {
      const built = buildTool(id, this.paint);
      this.models.set(id, built);
      if (built) {
        built.group.visible = false;
        this.group.add(built.group);
      }
    }
    return this.models.get(id) ?? null;
  }

  show(face: Face) {
    this.face = face;
    const key = JSON.stringify([this.wantedId, face.title, face.big, face.rows]);
    const model = this.model(this.wantedId);
    if (!model) return;
    if (model.screen && key !== this.faceKey) {
      this.faceKey = key;
      paintScreen(model.screen.canvas, face);
      model.screen.texture.needsUpdate = true;
    }
    if (model.dial && face.dial) {
      const dialKey = JSON.stringify([this.wantedId, face.dial]);
      if (dialKey !== this.dialKey) {
        this.dialKey = dialKey;
        paintDial(model.dial.canvas, face.dial);
        model.dial.texture.needsUpdate = true;
      }
    }
    if (face.time) this.seconds = face.time[0] * 3600 + face.time[1] * 60 + face.time[2];
  }

  update(dt: number, f: HandsFrame) {
    const swap = this.wantedId !== this.currentId;
    const pointing = this.wantedId === "mano";
    this.use = Math.min(1, this.use + dt / (this.current?.use === "press" ? 0.22 : 0.5));
    const wanted = this.enabled && !f.hidden && !swap && (!pointing || this.use < 1);
    this.raised = clamp(this.raised + (wanted ? dt / 0.34 : -dt / (swap ? 0.14 : 0.24)), 0, 1);
    if (swap && this.raised <= 0) {
      if (this.current) this.current.group.visible = false;
      this.currentId = this.wantedId;
      this.current = this.model(this.currentId);
      if (this.current) this.current.group.visible = true;
      this.faceKey = this.dialKey = "";
      if (this.face) this.show(this.face);
    }
    this.current ??= this.model(this.currentId);
    const model = this.current;
    // The first time a grip is seen its hand takes a second to carve: the instrument waits for it below the view.
    if (model && !model.hold.ready) this.raised = 0;
    const lifted = this.raised > 0 && model !== null && !f.hidden && this.enabled;
    // Past the draw, the optic is at the eye and its own view takes over.
    this.group.visible = lifted && !(f.scoped && model.pose === "optic" && this.raised > 0.92);
    const dyaw = turnTo(this.lastYaw, f.yaw);
    const dpitch = f.pitch - this.lastPitch;
    this.lastYaw = f.yaw;
    this.lastPitch = f.pitch;
    if (!lifted) return;
    model.group.visible = true;

    this.nearness = clamp(this.nearness + (this.near ? dt : -dt) / 0.22, 0, 1);
    const n = smooth(this.nearness);
    const { rest, near } = POSES[model.pose];
    const g = model.group;
    g.position.lerpVectors(rest.at, near.at, n);
    const turn = (axis: "x" | "y" | "z") => rest.turn[axis] + (near.turn[axis] - rest.turn[axis]) * n;
    let rx = turn("x");
    let ry = turn("y");
    let rz = turn("z");
    const loose = 1 - n * 0.75;

    // The hands trail behind the gaze, sway with the steps and breathe.
    const rate = Math.max(dt, 1 / 240);
    const lx = this.lagX.to(clamp(dyaw / rate, -5, 5), dt) * loose;
    const ly = this.lagY.to(clamp(dpitch / rate, -5, 5), dt) * loose;
    g.position.x += lx * 0.011;
    g.position.y -= ly * 0.009;
    ry += lx * 0.035;
    rx += ly * 0.03;
    this.breath += dt;
    const walk = Math.min(1, f.speed / 1.4) * loose * (f.running ? 1.7 : 1);
    g.position.x += Math.sin(f.phase) * 0.0075 * walk;
    g.position.y += (-Math.abs(Math.cos(f.phase)) * 0.009 + 0.0045) * walk + Math.sin(this.breath * 1.5) * 0.0016 * loose;
    rz += Math.sin(f.phase) * 0.018 * walk;
    const fall = this.drop.to(clamp(-f.vy * 0.008, -0.03, 0.06), dt);
    g.position.y += fall;

    // Running, and with a wall in front of the nose, the arm comes in and down.
    const tight = f.running && f.speed > 2.4 ? 0.55 : 1 - THREE.MathUtils.smoothstep(f.ahead, 0.55, 1.1);
    this.retreat += (tight * (1 - n * 0.5) - this.retreat) * Math.min(1, dt * 9);
    g.position.y -= this.retreat * 0.075;
    g.position.z += this.retreat * 0.11;
    rx -= this.retreat * 0.3;

    // Drawn from the belt, with a turn of the wrist.
    const up = 1 - (1 - this.raised) ** 3;
    g.position.y -= (1 - up) * (model.pose === "optic" ? 0.2 : 0.3);
    g.position.z += (1 - up) * 0.07;
    rx -= (1 - up) * 0.75;
    rz -= (1 - up) * 0.35;

    // The gesture.
    const u = this.use;
    const bell = Math.sin(Math.PI * u);
    if (u < 1 || model.use === "point") {
      if (model.use === "press") {
        g.position.z += bell * 0.006;
        rx -= bell * 0.03;
      } else if (model.use === "strike") {
        const swing = u < 0.35 ? smooth(u / 0.35) * 0.5 : 0.5 - 1.75 * smooth(Math.min(1, (u - 0.35) / 0.2)) + 1.25 * smooth(clamp((u - 0.55) / 0.45, 0, 1));
        rx += swing;
        g.position.z -= Math.max(0, -swing) * 0.09;
      } else if (model.use === "plant") {
        g.position.y -= bell * 0.13;
        g.position.z -= bell * 0.1;
        rx += bell * 0.45;
      } else if (model.use === "twist") rz += bell * 0.22;
      else if (model.use === "point") {
        g.position.y += bell * 0.24;
        g.position.z -= bell * 0.09;
        rx -= bell * 0.12;
      }
    }
    g.rotation.set(rx, ry, rz, "YXZ");
    // The thumb leaves the key and comes down on it.
    if (model.use === "press") model.hold.lift(u >= 1 ? 0 : u < 0.5 ? smooth(u / 0.5) : 1 - smooth(Math.min(1, (u - 0.5) / 0.25)));

    // Under a magnifier the world grows, the hands do not.
    const k = Math.tan((f.fov * Math.PI) / 360) / Math.tan((68 * Math.PI) / 360);
    this.group.scale.set(k, k, 1);

    this.needles(model, dt, f);
    // Screens stay readable at noon and do not blind at night: they are lit against the eye's own adaptation.
    if (model.screen) (model.screen.mesh.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.85 / Math.max(0.05, f.exposure);
  }

  private needles(model: Model, dt: number, f: HandsFrame) {
    if (model.rotor) model.rotor.rotation.y += dt * Math.min(40, f.wind * 2.6);
    if (!model.needle || !this.face) return;
    const dial = this.face.dial;
    if (dial?.kind === "orologio") {
      this.seconds += dt;
      model.needle.rotation.z = -((this.seconds / 43200) % 1) * Math.PI * 2;
      if (model.second) model.second.rotation.z = -((this.seconds / 3600) % 1) * Math.PI * 2;
      if (model.third) model.third.rotation.z = -(Math.floor(this.seconds % 60) / 60) * Math.PI * 2;
      return;
    }
    let target = 0;
    // Yaw grows to the left: a needle that keeps north turns against it. Magnetic north stands off true north by the declination.
    if (dial?.kind === "bussola") target = -f.yaw - (f.declination * Math.PI) / 180;
    else if (dial?.kind === "astrolabio") target = f.pitch + Math.PI / 2;
    else if (dial?.kind === "scala") target = -gaugeAngle(this.face.value ?? dial.min, dial.min, dial.max);
    this.needleTarget = dial?.kind === "scala" ? target : this.needleTarget + turnTo(this.needleTarget, target);
    model.needle.rotation.z = this.needle.to(this.needleTarget, dt);
  }

  dispose() {
    this.gone = true;
    const seen = new Set<THREE.Material>(Object.values(this.paint));
    this.group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.dispose();
      seen.add(mesh.material as THREE.Material);
    });
    for (const model of this.models.values()) {
      model?.screen?.texture.dispose();
      model?.dial?.texture.dispose();
    }
    for (const m of seen) m.dispose();
  }
}

/** Radians clockwise from the top: a gauge sweeps 270°, from lower left to lower right. */
export const gaugeAngle = (v: number, min: number, max: number) => ((-135 + ((clamp(v, min, max) - min) / (max - min)) * 270) * Math.PI) / 180;

const MONO = "'IBM Plex Mono', monospace";
const SANS = "'IBM Plex Sans', sans-serif";

function fit(g: CanvasRenderingContext2D, text: string, width: number, size: number, weight: string, family: string) {
  g.font = `${weight} ${size}px ${family}`;
  const w = g.measureText(text).width;
  if (w > width) g.font = `${weight} ${Math.max(9, Math.floor((size * width) / w))}px ${family}`;
}

/** Texts come wrapped in bidi isolates where a name may be in another script; a canvas would draw their boxes. */
const plain = (s: string) => s.replace(/[\u2066-\u2069]/g, "");

function paintScreen(canvas: HTMLCanvasElement, face: Face) {
  const g = canvas.getContext("2d")!;
  const { width: W, height: H } = canvas;
  const wide = W > 500;
  const m = W * 0.045;
  g.fillStyle = "#0b1310";
  g.fillRect(0, 0, W, H);
  g.fillStyle = "#1a2a22";
  const bar = wide ? 44 : 38;
  g.fillRect(0, 0, W, bar);
  g.textBaseline = "middle";
  g.textAlign = "left";
  g.fillStyle = "#e6a15c";
  fit(g, face.title.toUpperCase(), W - m * 2, wide ? 22 : 21, "600", SANS);
  g.fillText(face.title.toUpperCase(), m, bar / 2 + 1);
  let y = bar + 8;
  if (face.big) {
    const size = wide ? 62 : 58;
    g.fillStyle = "#8fb3a0";
    fit(g, plain(face.big[0]), W - m * 2, wide ? 22 : 22, "400", SANS);
    g.fillText(plain(face.big[0]), m, y + 13);
    g.fillStyle = "#d9ffe9";
    fit(g, plain(face.big[1]), W - m * 2, size, "600", MONO);
    g.fillText(plain(face.big[1]), m, y + 26 + size / 2);
    y += 34 + size;
  }
  const line = wide ? 36 : 33;
  const count = Math.min(face.rows.length, Math.floor((H - y) / line));
  for (let i = 0; i < count; i++) {
    const [label, value] = face.rows[i]!;
    const cy = y + line * (i + 0.5);
    g.strokeStyle = "rgba(143,179,160,.22)";
    g.beginPath();
    g.moveTo(m, y + line * i);
    g.lineTo(W - m, y + line * i);
    g.stroke();
    g.textAlign = "right";
    g.fillStyle = "#c9f2da";
    fit(g, plain(value), (W - m * 2) * 0.62, wide ? 25 : 24, "500", MONO);
    g.fillText(plain(value), W - m, cy);
    const taken = g.measureText(plain(value)).width;
    g.textAlign = "left";
    g.fillStyle = "#8fb3a0";
    fit(g, plain(label), W - m * 2 - taken - 10, wide ? 22 : 21, "400", SANS);
    g.fillText(plain(label), m, cy);
  }
}

const PAPER = "#eae2cf";
const INK = "#1b1f1b";

function paintDial(canvas: HTMLCanvasElement, dial: NonNullable<Face["dial"]>) {
  const g = canvas.getContext("2d")!;
  const W = canvas.width;
  const R = W / 2;
  g.setTransform(1, 0, 0, 1, 0, 0);
  const dark = dial.kind === "orologio";
  g.fillStyle = dark ? "#10161a" : dial.kind === "astrolabio" ? "#c9a662" : PAPER;
  g.fillRect(0, 0, W, W);
  g.translate(R, R);
  g.textAlign = "center";
  g.textBaseline = "middle";
  const ink = dark ? PAPER : INK;
  const tick = (a: number, r0: number, r1: number, width: number, color = ink) => {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.beginPath();
    g.moveTo(Math.sin(a) * r0 * R, -Math.cos(a) * r0 * R);
    g.lineTo(Math.sin(a) * r1 * R, -Math.cos(a) * r1 * R);
    g.stroke();
  };
  const text = (s: string, a: number, r: number, size: number, color = ink, upright = true) => {
    g.save();
    g.translate(Math.sin(a) * r * R, -Math.cos(a) * r * R);
    if (!upright) g.rotate(a);
    g.fillStyle = color;
    g.font = `600 ${size}px ${SANS}`;
    g.fillText(s, 0, 0);
    g.restore();
  };
  const rad = Math.PI / 180;
  if (dial.kind === "bussola") {
    // Degrees run backwards, as on a geologist's compass: the case turns with the bearer, and the needle's red end reads the azimuth.
    for (let a = 0; a < 360; a += 5) tick(-a * rad, a % 30 ? 0.86 : 0.78, 0.95, a % 30 ? 2.5 : 5);
    for (let a = 30; a < 360; a += 30) text(String(a), -a * rad, 0.67, 34);
    text("0", 0, 0.67, 42, "#a33d1d");
    g.strokeStyle = "rgba(27,31,27,.35)";
    g.lineWidth = 2;
    for (let i = -3; i <= 3; i++) {
      const x = i * R * 0.12;
      g.beginPath();
      g.moveTo(x, -R * 0.42);
      g.lineTo(x, R * 0.42);
      g.stroke();
    }
  } else if (dial.kind === "orologio") {
    for (let i = 0; i < 60; i++) tick(i * 6 * rad, i % 5 ? 0.9 : 0.82, 0.96, i % 5 ? 3 : 8);
    for (let i = 1; i <= 12; i++) text(String(i), i * 30 * rad, 0.66, 58);
    text("SESTANTE", 0, 0.3, 24, "#8fb3a0");
  } else if (dial.kind === "astrolabio") {
    for (let a = 0; a < 360; a += 5) tick(a * rad, a % 10 ? 0.88 : 0.83, 0.95, a % 10 ? 2 : 4);
    // Degrees of altitude, from the horizon up and down on both sides.
    for (const side of [90, 270]) for (let d = -60; d <= 60; d += 30) text(String(Math.abs(d)), (side + (side === 90 ? -d : d)) * rad, 0.71, 30);
    g.strokeStyle = "rgba(27,31,27,.6)";
    g.lineWidth = 3;
    for (const [x, y, r] of [[0, 0, 0.58], [0, 0.12, 0.44], [0, 0.2, 0.3], [0, -0.16, 0.34]] as const) {
      g.beginPath();
      g.arc(x * R, y * R, r * R, 0, Math.PI * 2);
      g.stroke();
    }
  } else {
    for (let v = Math.ceil(dial.min / dial.step) * dial.step; v <= dial.max + 1e-6; v += dial.step) {
      tick(gaugeAngle(v, dial.min, dial.max), 0.78, 0.94, 7);
      text(String(Math.round(v)), gaugeAngle(v, dial.min, dial.max), 0.6, 40);
    }
    for (let v = dial.min; v <= dial.max + 1e-6; v += dial.step / 5) tick(gaugeAngle(v, dial.min, dial.max), 0.86, 0.94, 3);
    if (dial.marker != null) tick(gaugeAngle(dial.marker, dial.min, dial.max), 0.7, 0.96, 10, "#cf7c3f");
    text(dial.label, Math.PI, 0.27, 25, "#6d6249");
    text(dial.unit, Math.PI, 0.46, 26, "#6d6249");
  }
}
