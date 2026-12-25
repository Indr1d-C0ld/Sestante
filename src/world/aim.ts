import * as THREE from "three";
import { metres, nearestOnRing, spanOf, type Point3 } from "../core/measure.ts";
import type { Building } from "../field/load.ts";
import type { Hit } from "./query.ts";

/**
 * Measures drawn where they were taken: the spot under the crosshair laid on its surface, the outline and the height of
 * the building looked at, the points fixed by an instrument with the length of each side, and the side still being drawn.
 */

const X = new THREE.Vector3(1, 0, 0);
const Z = new THREE.Vector3(0, 0, 1);

/** Straight strokes with a true thickness: a WebGPU line is always one pixel wide. */
class Strokes {
  readonly mesh: THREE.InstancedMesh;
  private n = 0;
  private a = new THREE.Vector3();
  private b = new THREE.Vector3();
  private q = new THREE.Quaternion();
  private m = new THREE.Matrix4();
  private s = new THREE.Vector3();
  private c = new THREE.Color();

  private capacity: number;

  constructor(capacity: number, depthTest: boolean, order: number) {
    this.capacity = capacity;
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, depthTest, transparent: !depthTest }), capacity);
    this.mesh.setColorAt(0, this.c.set(1, 1, 1));
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
  }

  clear() {
    this.n = 0;
  }

  line(a: Point3, b: Point3, thickness: number, color: THREE.ColorRepresentation) {
    if (this.n >= this.capacity) return;
    this.a.set(a.x, a.y, a.z);
    this.b.set(b.x, b.y, b.z).sub(this.a);
    const length = this.b.length();
    if (length < 1e-4) return;
    this.q.setFromUnitVectors(X, this.b.clone().divideScalar(length));
    this.a.addScaledVector(this.b, 0.5);
    this.mesh.setMatrixAt(this.n, this.m.compose(this.a, this.q, this.s.set(length + thickness, thickness, thickness)));
    this.mesh.setColorAt(this.n, this.c.set(color));
    this.n++;
  }

  done() {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

/** A line of text that keeps its size on the screen and is repainted only when it changes. */
class Tag {
  readonly sprite: THREE.Sprite;
  private canvas = document.createElement("canvas");
  private texture: THREE.CanvasTexture;
  private key = "";

  constructor() {
    this.canvas.width = 512;
    this.canvas.height = 80;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texture, depthTest: false, transparent: true, sizeAttenuation: false, toneMapped: false }));
    this.sprite.renderOrder = 24;
    this.sprite.scale.set(0.314, 0.049, 1);
    this.sprite.visible = false;
  }

  set(text: string | null, at?: Point3, color = "#cf7c3f") {
    this.sprite.visible = text !== null;
    if (text === null || !at) return;
    this.sprite.position.set(at.x, at.y, at.z);
    const key = text + color;
    if (key === this.key) return;
    this.key = key;
    const g = this.canvas.getContext("2d")!;
    g.clearRect(0, 0, 512, 80);
    g.font = "600 38px 'IBM Plex Mono', monospace";
    const w = Math.min(500, g.measureText(text).width + 44);
    const x = (512 - w) / 2;
    g.fillStyle = "rgba(12,16,13,.84)";
    g.fillRect(x, 8, w, 64);
    g.fillStyle = color;
    g.fillRect(x, 8, 6, 64);
    g.fillStyle = "#f2ecdc";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text, 259, 42, 480);
    this.texture.needsUpdate = true;
  }

  dispose() {
    this.texture.dispose();
    this.sprite.material.dispose();
  }
}

export type AimFrame = {
  camera: THREE.PerspectiveCamera;
  eye: Point3;
  hit: Hit | null;
  exposure: number;
  /** Outline and height of the building in sight. */
  outline: boolean;
  /** A side is being drawn from the last fixed point to the crosshair. */
  drawing: boolean;
  /** Colour of the source of a building's height, the same everywhere. */
  sourceColor: (b: Building) => string;
  /** Marks along the height every so many metres: the explorer's own height, for the alter ego. */
  every: number | null;
};

const FIXED = "#ffb35c";
const LIVE = "#ffe2b8";

export class Aim {
  readonly group = new THREE.Group();
  enabled = true;
  private spot: THREE.Mesh;
  private outline = new Strokes(1600, true, 8);
  private measure = new Strokes(420, false, 21);
  private height = new Tag();
  private live = new Tag();
  private tags: Tag[] = [];
  private points: Point3[] = [];
  private outlined: Building | null = null;
  private outlineKey = "";
  private measureKey = "";

  private heightAt: (x: number, z: number) => number;

  constructor(heightAt: (x: number, z: number) => number) {
    this.heightAt = heightAt;
    const ring = new THREE.RingGeometry(0.78, 1, 40);
    const dot = new THREE.CircleGeometry(0.16, 16);
    this.spot = new THREE.Mesh(ring, new THREE.MeshBasicMaterial({ color: FIXED, toneMapped: false, side: THREE.DoubleSide, depthTest: false, transparent: true, opacity: 0.85 }));
    this.spot.add(new THREE.Mesh(dot, this.spot.material));
    this.spot.renderOrder = 20;
    this.spot.children[0]!.renderOrder = 20;
    this.group.add(this.spot, this.outline.mesh, this.measure.mesh, this.height.sprite, this.live.sprite);
    this.group.name = "aim";
  }

  /** The points an instrument has fixed, in order. */
  setPoints(points: Point3[]) {
    this.points = points.slice(-200);
    this.measureKey = "";
  }

  update(f: AimFrame) {
    const hit = f.hit && f.hit.kind !== "cielo" ? f.hit : null;
    // Drawn against the eye's adaptation, or at night the strokes would blaze and at noon fade.
    const gain = 1 / Math.max(0.05, f.exposure);
    for (const o of [this.spot, this.outline.mesh, this.measure.mesh]) (o.material as THREE.MeshBasicMaterial).color.set(o === this.spot ? FIXED : 0xffffff).multiplyScalar(gain);
    for (const tag of [this.height, this.live, ...this.tags]) tag.sprite.material.color.setScalar(gain);
    const k = Math.tan((f.camera.fov * Math.PI) / 360) / Math.tan((68 * Math.PI) / 360);

    this.spot.visible = this.enabled && hit !== null && hit.dist < 600;
    if (this.spot.visible && hit) {
      const n = this.normalAt(hit, f.eye);
      this.spot.position.set(hit.x, hit.y, hit.z).addScaledVector(n, 0.02 + hit.dist * 0.0015);
      this.spot.quaternion.setFromUnitVectors(Z, n);
      this.spot.scale.setScalar(Math.max(0.03, hit.dist * 0.0085 * k));
    }
    this.drawOutline(f, hit, k);
    this.drawMeasure(f, hit, k);
  }

  private normalAt(hit: Hit, eye: Point3) {
    if (hit.kind === "edificio" && hit.building) {
      const b = hit.building;
      if (hit.y > b.top - 0.15) return new THREE.Vector3(0, 1, 0);
      let best = { nx: 0, nz: 1, d: Infinity };
      for (const ring of b.rings) {
        const at = nearestOnRing(ring, hit.x, hit.z);
        if (at.d < best.d) best = at;
      }
      const n = new THREE.Vector3(best.nx, 0, best.nz);
      // A courtyard's wall looks inward: whatever side is hit, the mark faces the eye.
      if (n.x * (eye.x - hit.x) + n.z * (eye.z - hit.z) < 0) n.negate();
      return n;
    }
    if (hit.kind === "terreno") {
      const e = 0.6;
      return new THREE.Vector3(this.heightAt(hit.x - e, hit.z) - this.heightAt(hit.x + e, hit.z), 2 * e, this.heightAt(hit.x, hit.z - e) - this.heightAt(hit.x, hit.z + e)).normalize();
    }
    return new THREE.Vector3(eye.x - hit.x, eye.y - hit.y, eye.z - hit.z).normalize();
  }

  private drawOutline(f: AimFrame, hit: Hit | null, k: number) {
    const b = this.enabled && f.outline && hit?.building && hit.dist < 400 ? hit.building : null;
    if (!b || !hit) {
      if (this.outlined) {
        this.outlined = null;
        this.outlineKey = "";
        this.outline.clear();
        this.outline.done();
        this.height.set(null);
      }
      return;
    }
    const ring = b.rings[0]!;
    // The dimension stands at the corner nearest to the spot looked at, and moves only when that corner changes.
    let corner = 0;
    let bestD = Infinity;
    for (let i = 0; i < ring.length; i += 2) {
      const d = Math.hypot(ring[i]! - hit.x, ring[i + 1]! - hit.z) + 0.35 * Math.hypot(ring[i]! - f.eye.x, ring[i + 1]! - f.eye.z);
      if (d < bestD) {
        bestD = d;
        corner = i;
      }
    }
    const band = Math.round(Math.log2(Math.max(2, hit.dist * k)) * 3);
    const color = f.sourceColor(b);
    const key = `${corner}|${band}|${color}|${b.height}|${b.carries ?? 0}|${f.every ?? 0}`;
    if (b === this.outlined && key === this.outlineKey) return;
    this.outlined = b;
    this.outlineKey = key;
    const thick = Math.max(0.02, 2 ** (band / 3) * 0.0021);
    const bottom = (b.minHeight > 0 ? b.top - b.height + b.minHeight : null);
    const eave = b.top - b.roofHeight;
    this.outline.clear();
    const step = Math.max(2, 2 * Math.ceil(ring.length / 2 / 380));
    const low = (x: number, z: number) => bottom ?? this.heightAt(x, z) + thick;
    for (const r of b.rings) {
      for (let i = 0; i < r.length; i += step) {
        const j = (i + step) % r.length;
        const p = { x: r[i]!, z: r[i + 1]! };
        const q = { x: r[j]!, z: r[j + 1]! };
        this.outline.line({ ...p, y: eave }, { ...q, y: eave }, thick, color);
        this.outline.line({ ...p, y: low(p.x, p.z) }, { ...q, y: low(q.x, q.z) }, thick * 0.8, color);
      }
    }
    // Height, ground to top, a little off the corner towards the eye.
    const cx = ring[corner]!;
    const cz = ring[corner + 1]!;
    const away = Math.hypot(f.eye.x - cx, f.eye.z - cz) || 1;
    const off = Math.min(1.2, away * 0.06);
    const x = cx + ((f.eye.x - cx) / away) * off;
    const z = cz + ((f.eye.z - cz) / away) * off;
    const y0 = b.top - b.height;
    const y1 = b.top;
    const bar = Math.max(0.15, thick * 9);
    const sx = -(f.eye.z - cz) / away;
    const sz = (f.eye.x - cx) / away;
    const tick = (y: number, half: number) => this.outline.line({ x: x - sx * half, y, z: z - sz * half }, { x: x + sx * half, y, z: z + sz * half }, thick, FIXED);
    this.outline.line({ x, y: y0, z }, { x, y: y1, z }, thick, FIXED);
    tick(y0, bar);
    tick(y1, bar);
    if (f.every && b.height / f.every < 160) for (let y = y0 + f.every; y < y1; y += f.every) tick(y, bar * 0.55);
    this.outline.done();
    // Never above the frame: on a tall building seen from its foot the label stays within sight.
    const reach = f.eye.y + away * 0.36;
    this.height.set(`${(b.carries ?? b.height).toFixed(1)} m`, { x, y: Math.max(y0 + 1, Math.min((y0 + y1) / 2, reach)), z }, color);
  }

  private drawMeasure(f: AimFrame, hit: Hit | null, k: number) {
    const pts = this.points;
    const last = pts[pts.length - 1];
    const end = f.drawing && last && hit ? { x: hit.x, y: hit.y, z: hit.z } : null;
    if (!pts.length) {
      if (this.measure.mesh.count) {
        this.measure.clear();
        this.measure.done();
      }
      this.live.set(null);
      for (const tag of this.tags) tag.set(null);
      this.measureKey = "";
      return;
    }
    const key = `${pts.length}|${f.eye.x.toFixed(1)}|${f.eye.y.toFixed(1)}|${f.eye.z.toFixed(1)}|${end ? `${end.x.toFixed(2)},${end.y.toFixed(2)},${end.z.toFixed(2)}` : ""}|${k.toFixed(2)}`;
    if (key === this.measureKey) return;
    this.measureKey = key;
    const width = (p: Point3) => Math.max(0.006, Math.hypot(p.x - f.eye.x, p.y - f.eye.y, p.z - f.eye.z) * 0.0024 * k);
    const mid = (a: Point3, b: Point3) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 });
    this.measure.clear();
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i]!;
      const w = width(p);
      this.measure.line({ x: p.x, y: p.y - w * 2, z: p.z }, { x: p.x, y: p.y + w * 2, z: p.z }, w * 4, FIXED);
      if (i) this.measure.line(pts[i - 1]!, p, Math.min(w, width(pts[i - 1]!)), FIXED);
    }
    // Lengths of the last sides: a long survey labelled in full would bury the view.
    const sides = Math.min(6, pts.length - 1);
    while (this.tags.length < sides) {
      const tag = new Tag();
      this.tags.push(tag);
      this.group.add(tag.sprite);
    }
    this.tags.forEach((tag, i) => {
      if (i >= sides) return tag.set(null);
      const a = pts[pts.length - 2 - i]!;
      const b = pts[pts.length - 1 - i]!;
      tag.set(metres(spanOf(a, b).distance), mid(a, b));
    });
    if (end && last) {
      const span = spanOf(last, end);
      // Dashed: this side is not fixed yet.
      const n = Math.min(60, Math.max(3, Math.round(span.distance / Math.max(0.2, width(end) * 14))));
      const at = (t: number) => ({ x: last.x + (end.x - last.x) * t, y: last.y + (end.y - last.y) * t, z: last.z + (end.z - last.z) * t });
      for (let i = 0; i < n; i++) this.measure.line(at(i / n), at((i + 0.55) / n), Math.min(width(end), width(last)) * 0.8, LIVE);
      this.live.set(span.distance > 0.05 ? metres(span.distance) : null, at(0.5), LIVE);
    } else this.live.set(null);
    this.measure.done();
  }

  /** Leaves only the fixed measures, for a picture. Returns what puts the rest back. */
  bare() {
    const items: THREE.Object3D[] = [this.spot, this.outline.mesh, this.height.sprite, this.live.sprite];
    const was = items.map((o) => o.visible);
    for (const o of items) o.visible = false;
    return () => items.forEach((o, i) => (o.visible = was[i]!));
  }

  dispose() {
    for (const o of [this.outline.mesh, this.measure.mesh, this.spot]) {
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    }
    for (const tag of [this.height, this.live, ...this.tags]) tag.dispose();
  }
}
