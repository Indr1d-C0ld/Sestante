import * as THREE from "three";
import { MeshBasicNodeMaterial, NodeMaterial, PMREMGenerator, QuadMesh, type WebGPURenderer } from "three/webgpu";
import * as TSL from "three/tsl";
import type { GpuView } from "./gpu.ts";
import { make3dNoise } from "./sky.ts";

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any -- TSL nodes are untyped chains
const { abs, asin, atan, cameraPosition, clamp, cos, cross, dot, exp, float, floor, Fn, fract, If, length, Loop, max, min, mix, normalize, positionLocal, positionWorld, pow, screenCoordinate, screenUV, select, sin, smoothstep, sqrt, step, texture, texture3D, uniform, uv, vec2, vec3, vec4 } = TSL as Any;

const PI = Math.PI;
/** The clouds' slab, metres above the ground of the box. */
const BASE = 1500;
const TOP = 2900;

/** Entry and exit of a ray through a sphere centred on the origin; a miss gives an empty interval. */
const sphere = Fn(([ro, rd, r]: Any[]) => {
  const b = dot(rd, ro).toVar();
  const d = b.mul(b).sub(dot(ro, ro).sub(r.mul(r))).toVar();
  const s = sqrt(max(d, 0));
  return select(d.lessThan(0), vec2(1e9, -1e9), vec2(b.negate().sub(s), b.negate().add(s)));
});

/**
 * The atmosphere of sky.ts in TSL: single scattering by air, haze and ozone, baked into a small panorama whenever the sun
 * moves; volumetric clouds marched at half resolution; stars turning with sidereal time, the moon with its phase. The sky
 * drawn, the light on the world and the haze in the distance all read the same panorama, so they always agree.
 */
export class GpuSky {
  readonly lut = new THREE.RenderTarget(256, 128, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping });
  private lutQuad: QuadMesh;
  private cloudTarget = new THREE.RenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  private cloudQuad: QuadMesh;
  readonly dome: THREE.Mesh;
  private envScene = new THREE.Scene();
  private pmrem: PMREMGenerator | null = null;
  env: THREE.RenderTarget | null = null;
  private sun = uniform(new THREE.Vector3(0, 1, 0));
  private moon = uniform(new THREE.Vector3(0, -1, 0));
  private turbidity = uniform(1);
  private groundY = uniform(0);
  private sunCol = uniform(new THREE.Color(1, 1, 1));
  private ambCol = uniform(new THREE.Color(0.5, 0.5, 0.5));
  private cloudSun = uniform(new THREE.Vector3(0, 1, 0));
  private invProj = uniform(new THREE.Matrix4());
  private camWorld = uniform(new THREE.Matrix4());
  private camPos = uniform(new THREE.Vector3());
  private tick = uniform(0);
  private lightning = uniform(0);
  private fogGrey = uniform(0);
  private sidereal = uniform(0);
  private grey = uniform(0);
  private greyCol = uniform(new THREE.Color(0.5, 0.5, 0.5));
  private ground = uniform(new THREE.Color(0.1, 0.09, 0.08));
  private useClouds = uniform(1);
  private last = { sun: new THREE.Vector3(0, -2, 0), turbidity: -1, envSun: new THREE.Vector3(0, -2, 0), envCloud: -1 };
  private size = { w: 4, h: 4 };
  private quality = 1;
  /** The sun's colour through the air it crosses, and the sky's mean light. */
  readonly sunColor = new THREE.Color(1, 1, 1);
  readonly ambientColor = new THREE.Color(1, 1, 1);

  constructor(private view: GpuView, private camera: THREE.PerspectiveCamera) {
    const lutMat = new NodeMaterial();
    lutMat.fragmentNode = this.scatterNode() as Any;
    lutMat.depthTest = lutMat.depthWrite = false;
    this.lutQuad = new QuadMesh(lutMat);
    const cloudMat = new NodeMaterial();
    cloudMat.fragmentNode = this.cloudNode(18, 3) as Any;
    cloudMat.depthTest = cloudMat.depthWrite = false;
    this.cloudQuad = new QuadMesh(cloudMat);

    const domeMat = new MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false });
    domeMat.colorNode = this.domeNode() as Any;
    (domeMat as Any).fog = false;
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), domeMat);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -10;

    const envMat = new MeshBasicNodeMaterial({ side: THREE.BackSide });
    envMat.colorNode = Fn(() => {
      const d: Any = normalize(positionLocal);
      let sky: Any = this.sample(vec3(d.x, max(d.y, 0), d.z));
      sky = mix(sky, this.greyCol, this.grey);
      // Light bounced around a real landscape is far less blue than the bare sky.
      sky = mix(sky, vec3(dot(sky, vec3(0.3, 0.6, 0.1))), 0.36);
      return mix(this.ground, sky, smoothstep(-0.06, 0.03, d.y));
    })() as Any;
    this.envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), envMat));
  }

  /** The sky's mean light, for shaders. */
  readonly ambient: Any = uniform(new THREE.Color(0.5, 0.5, 0.5));

  /** The panorama's colour along a direction (unit, world axes: x east, z south). */
  sample(d: Any): Any {
    const az = atan(d.x, d.z.negate());
    return texture(this.lut.texture, vec2(fract(az.div(2 * PI)), asin(clamp(d.y, -1, 1)).div(PI).add(0.5))).rgb;
  }

  private scatterNode() {
    const Re = 6371e3;
    const Ra = 6471e3;
    const betaR = vec3(5.8e-6, 13.5e-6, 33.1e-6);
    const betaO = vec3(0.65e-6, 1.881e-6, 0.085e-6);
    const betaM = 21e-6;
    const ozone = (h: Any) => max(float(1).sub(abs(h.sub(25e3)).div(15e3)), 0);
    return Fn(() => {
      const at = uv();
      const theta = at.x.mul(2 * PI);
      const phi = at.y.sub(0.5).mul(PI);
      const raw = vec3(sin(theta).mul(cos(phi)), sin(phi), cos(theta).negate().mul(cos(phi)));
      const rd: Any = normalize(vec3(raw.x, max(raw.y, 0.0015), raw.z)).toVar();
      const ro: Any = vec3(0, float(Re).add(max(this.groundY, 2)), 0).toVar();
      const tMax: Any = sphere(ro, rd, float(Ra)).y.toVar();
      const mu = dot(rd, this.sun);
      const pR = mu.mul(mu).add(1).mul(3 / (16 * PI));
      const g2 = 0.76 * 0.76;
      const pM = mu.mul(mu).add(1).mul(1 - g2).div(pow(float(1 + g2).sub(mu.mul(2 * 0.76)), 1.5).mul(2 + g2)).mul(3 / (8 * PI));
      const sumR: Any = vec3(0).toVar();
      const sumM: Any = vec3(0).toVar();
      const od: Any = vec3(0).toVar();
      const before: Any = float(0).toVar();
      const N = 36;
      Loop(N, ({ i }: Any) => {
        const f = float(i).add(1).div(N);
        const next = tMax.mul(f).mul(f).mul(f).toVar();
        const ds = next.sub(before).toVar();
        const p: Any = ro.add(rd.mul(before.add(ds.mul(0.5)))).toVar();
        before.assign(next);
        const h = length(p).sub(Re).toVar();
        const dR = exp(h.div(-8000)).mul(ds).toVar();
        const dM = exp(h.div(-1200)).mul(ds).toVar();
        od.addAssign(vec3(dR, dM, ozone(h).mul(dR)));
        const dsl = sphere(p, this.sun, float(Ra)).y.div(6).toVar();
        const l: Any = vec3(0).toVar();
        const lowest: Any = float(1e9).toVar();
        Loop({ start: 0, end: 6, name: "j" } as Any, ({ j }: Any) => {
          const hl = length(p.add((this.sun as Any).mul(dsl.mul(float(j).add(0.5))))).sub(Re).toVar();
          lowest.assign(min(lowest, hl));
          const d = exp(max(hl, 0).div(-8000)).mul(dsl).toVar();
          l.addAssign(vec3(d, exp(max(hl, 0).div(-1200)).mul(dsl), ozone(hl).mul(d)));
        });
        const total = od.add(l);
        const tau = betaR.mul(total.x).add((this.turbidity as Any).mul(betaM * 1.1).mul(total.y)).add(betaO.mul(2.5).mul(total.z));
        const att = exp(tau.negate()).mul(step(0, lowest)).toVar();
        sumR.addAssign(att.mul(dR));
        sumM.addAssign(att.mul(dM));
      });
      return vec4(sumR.mul(betaR).mul(pR).add(sumM.mul((this.turbidity as Any).mul(betaM)).mul(pM)).mul(22), 1);
    })();
  }

  /** marchClouds of sky.ts: flat bases, domed tops, lit towards the sun; noise turning every frame lets the TAA melt the steps. */
  private cloudNode(steps: number, lightSteps: number) {
    const b = this.view.bridge;
    const volume = make3dNoise();
    const cover = b.value("uCloud");
    const off = b.value("uCloudOff");
    const density = (p: Any, fine: boolean): Any => {
      const h = clamp(p.y.sub(BASE).div(TOP - BASE), 0, 1).toVar();
      const q = p.mul(vec3(0.00026, 0.0004, 0.00026)).add(vec3(off.x.mul(2), off.y.mul(2), b.value("uTime").mul(0.0015))).toVar();
      const n = texture3D(volume, q).level(0).r.toVar();
      // The weather map is read a little aside, by the billows themselves and by height: without it every patch of the
      // map stood up as a straight pillar.
      const q2 = p.xz.add(vec2(n.sub(0.5), n.sub(0.35)).mul(2400)).add(vec2(h.mul(900), h.mul(-500))).mul(0.000055).add(off);
      const wx = b.sample("uNoise", q2).r.mul(0.62).add(b.sample("uNoise", q2.mul(2.9)).g.mul(0.38));
      const edge = float(1).sub(cover.mul(1.02));
      const c = smoothstep(edge.sub(0.1), edge.add(0.16), wx).toVar();
      const top = mix(float(0.18), float(1), c.mul(c)).toVar();
      const d = c.mul(smoothstep(0, 0.07, h)).mul(float(1).sub(smoothstep(top.mul(0.35), top, h)));
      const body = clamp(d.mul(1.8).sub(n.oneMinus().mul(0.86)), 0, 1).toVar();
      if (!fine) return body;
      return clamp(body.sub(texture3D(volume, q.mul(3.7)).level(0).r.oneMinus().mul(0.22).mul(step(body, 0.6))).sub(texture3D(volume, q.mul(9.1)).level(0).r.oneMinus().mul(0.08)), 0, 1);
    };
    return Fn(() => {
      const ndc = vec4(screenUV.x.mul(2).sub(1), float(1).sub(screenUV.y.mul(2)), 1, 1);
      const v: Any = (this.invProj as Any).mul(ndc);
      const rd: Any = normalize((this.camWorld as Any).mul(vec4(normalize(v.xyz.div(v.w)), 0)).xyz).toVar();
      const out: Any = vec4(0).toVar();
      If(rd.y.greaterThan(0.012).and(cover.greaterThan(0.015)), () => {
        const t0 = float(BASE).sub(this.camPos.y).max(0).div(rd.y).toVar();
        const t1 = min(float(TOP).sub(this.camPos.y).div(rd.y), t0.add(12000));
        const dt = t1.sub(t0).div(steps).toVar();
        const ign = fract(fract(dot(screenCoordinate.xy.add((this.tick as Any).mul(5.588238)), vec2(0.06711056, 0.00583715))).mul(52.9829189));
        const t: Any = t0.add(dt.mul(ign)).toVar();
        const mu = dot(rd, this.cloudSun);
        const phase = mix(float(0.1), float(1.15), pow(max(mu.mul(0.5).add(0.5), 0), 6)).add(0.16).toVar();
        const color: Any = vec3(0).toVar();
        const trans: Any = float(1).toVar();
        Loop(steps, () => {
          const p: Any = vec3(this.camPos.x, this.camPos.y, this.camPos.z).add(rd.mul(t)).toVar();
          const d = density(p, true).toVar();
          If(d.greaterThan(0.002).and(trans.greaterThan(0.02)), () => {
            const od: Any = float(0).toVar();
            for (let j = 1; j <= lightSteps; j++) od.addAssign(density(p.add((this.cloudSun as Any).mul(j * 210)), false));
            const beer = exp(od.mul(-0.95)).add(exp(od.mul(-0.25)).mul(0.22));
            const powder = exp(d.mul(-8)).oneMinus();
            const h = clamp(p.y.sub(BASE).div(TOP - BASE), 0, 1);
            const lit = (this.sunCol as Any).mul(beer).mul(phase).mul(3.4).mul(mix(float(0.55), float(1), powder)).add((this.ambCol as Any).mul(mix(float(0.5), float(1.1), h)));
            const a = exp(d.mul(dt).mul(-0.009)).oneMinus().toVar();
            color.addAssign(lit.mul(a).mul(trans));
            trans.mulAssign(a.oneMinus());
          });
          t.addAssign(dt);
        });
        const fade = smoothstep(0.012, 0.14, rd.y);
        out.assign(vec4(color.mul(fade), trans.oneMinus().mul(fade)));
      });
      return out;
    })();
  }

  private domeNode() {
    const hash = Fn(([p]: Any[]) => {
      const q: Any = fract(p.mul(vec3(0.1031, 0.103, 0.0973))).toVar();
      q.addAssign(dot(q, q.yzx.add(33.33)));
      return fract(q.x.add(q.y).mul(q.z));
    });
    const t = this.view.bridge.value("uTime");
    return Fn(() => {
      const d: Any = normalize(positionWorld.sub(cameraPosition)).toVar();
      const sky: Any = this.sample(vec3(d.x, max(d.y, 0), d.z)).toVar();
      const night = float(1).sub(smoothstep(-0.14, 0.02, this.sun.y)).toVar();
      // Stars: fixed to the sky's vault, which turns with sidereal time.
      const c = cos(this.sidereal);
      const s = sin(this.sidereal);
      const sd = vec3(c.mul(d.x).add(s.mul(d.z)), d.y, s.negate().mul(d.x).add(c.mul(d.z))).mul(210).toVar();
      const h = hash(floor(sd).add(512)).toVar();
      const spark = float(0.7).add(sin(t.mul(h.mul(7).add(2)).add(h.mul(90))).mul(0.3));
      const mag = max(h.sub(0.9955), 0).mul(1 / 0.0045);
      const tint = mix(vec3(1, 0.86, 0.72), vec3(0.78, 0.88, 1.1), fract(h.mul(7919)));
      sky.addAssign(tint.mul(float(1).sub(smoothstep(0, 0.42, length(fract(sd).sub(0.5))))).mul(mag.mul(mag)).mul(1.9).mul(spark).mul(night).mul(smoothstep(0, 0.2, d.y)));
      // Airglow: a night sky is never quite black.
      sky.addAssign(vec3(0.0042, 0.006, 0.0115).mul(night).mul(pow(float(1).sub(abs(d.y)), 4).mul(1.6).add(0.75)));
      const mu = dot(d, this.sun);
      const color: Any = sky.add(vec3(1, 0.93, 0.82).mul(smoothstep(0.99994, 0.99998, mu)).mul(60).mul(smoothstep(-0.02, 0.03, this.sun.y)).mul(step(0, d.y))).toVar();
      If(dot(d, this.moon).greaterThan(0.9996).and(this.moon.y.greaterThan(-0.02)), () => {
        const side = normalize(cross(this.moon as Any, vec3(0, 1, 0)));
        const up = cross(side, this.moon as Any);
        const q: Any = vec2(dot(d, side), dot(d, up)).div(0.0165).toVar();
        const n = normalize(side.mul(q.x).add(up.mul(q.y)).sub((this.moon as Any).mul(sqrt(max(float(1).sub(dot(q, q)), 0)))));
        const lit = smoothstep(-0.05, 0.12, dot(n, normalize(this.sun as Any)));
        const maria = sin(q.x.mul(9).add(q.y.mul(5))).mul(sin(q.y.mul(7).sub(q.x.mul(3)))).mul(0.2).add(0.8);
        color.addAssign(vec3(1.05, 1, 0.92).mul(lit.mul(1.5).add(0.012)).mul(maria).mul(mix(float(0.18), float(1), night)).mul(float(1).sub(smoothstep(0.94, 1, length(q)))));
      });
      // The clouds were marched at half resolution: a small tent hides it.
      const px = vec2(1 / 1).div(this.cloudSize as Any);
      const read = (x: number, y: number) => texture(this.cloudTarget.texture, screenUV.add(px.mul(vec2(x, y))));
      const cl: Any = read(0, 0).mul(0.36).add(read(0.8, 0.35).add(read(-0.8, -0.35)).add(read(-0.35, 0.8)).add(read(0.35, -0.8)).mul(0.16)).toVar();
      const cover = this.view.bridge.value("uCloud");
      const flat = mix(color, vec3(dot(sky, vec3(0.3, 0.6, 0.1)).mul(0.9)), cover.mul(0.85));
      color.assign(select(this.useClouds.greaterThan(0.5), color.mul(cl.a.oneMinus()).add(cl.rgb), flat));
      color.assign(mix(color, vec3(0.68, 0.7, 0.72).mul(max(dot(sky, vec3(0.3, 0.6, 0.1)).mul(1.1), 0.01)), this.fogGrey.mul(float(1).sub(smoothstep(0, 0.55, d.y)))));
      color.addAssign(vec3(0.55, 0.6, 0.85).mul(this.lightning).mul(cover.mul(0.6).add(0.4)).mul(1.6));
      return color;
    })();
  }
  private cloudSize = uniform(new THREE.Vector2(4, 4));

  setSize(w: number, h: number) {
    this.size = { w, h };
    const k = this.quality >= 2 ? 2 : 2.5;
    const cw = Math.max(4, Math.round(w / k));
    const ch = Math.max(4, Math.round(h / k));
    this.cloudTarget.setSize(cw, ch);
    this.cloudSize.value.set(cw, ch);
  }

  /** 0 no clouds drawn (the sky greys instead), 1 normal, 2 more steps at a finer resolution. */
  setQuality(level: number) {
    if (level === this.quality) return;
    this.quality = level;
    this.useClouds.value = level > 0 ? 1 : 0;
    const m = this.cloudQuad.material as Any;
    m.fragmentNode = level >= 2 ? this.cloudNode(30, 4) : this.cloudNode(18, 3);
    m.needsUpdate = true;
    this.setSize(this.size.w, this.size.h);
  }

  private pass(renderer: WebGPURenderer, quad: QuadMesh, target: THREE.RenderTarget) {
    const prior = renderer.getRenderTarget();
    renderer.setRenderTarget(target as Any);
    quad.render(renderer);
    renderer.setRenderTarget(prior);
  }

  /** Bakes what has changed; true when the environment is new and the materials must take it. */
  update(renderer: WebGPURenderer, a: { sun: THREE.Vector3; moon: THREE.Vector3; turbidity: number; cloud: number; fogGrey: number; lightning: number; sidereal: number; base: number }) {
    const { sun, moon, turbidity, cloud } = a;
    const { camera } = this;
    this.sun.value.copy(sun);
    this.moon.value.copy(moon);
    this.turbidity.value = turbidity;
    this.groundY.value = Math.max(0, camera.position.y);
    this.lightning.value = a.lightning;
    this.fogGrey.value = a.fogGrey;
    this.sidereal.value = a.sidereal;
    this.tick.value = (this.tick.value + 1) % 64;
    if (sun.distanceToSquared(this.last.sun) > 1.5e-5 || Math.abs(turbidity - this.last.turbidity) > 0.04) {
      this.pass(renderer, this.lutQuad, this.lut);
      this.last.sun.copy(sun);
      this.last.turbidity = turbidity;
    }
    // Light colours follow from transmittance: a low sun really does go orange through more air.
    const alt = Math.max(0, sun.y);
    const airmass = 1 / (alt + 0.15 * Math.pow(93.885 - (Math.acos(alt) * 180) / Math.PI, -1.253));
    const k = 0.09 + 0.09 * (turbidity - 1);
    this.sunColor.setRGB(Math.exp(-k * 0.72 * airmass), Math.exp(-k * 1.25 * airmass), Math.exp(-k * 2.5 * airmass));
    const day = THREE.MathUtils.smoothstep(sun.y, -0.1, 0.25);
    const lum = 0.012 + 1.08 * day;
    const gray = THREE.MathUtils.smoothstep(cloud, 0.45, 1);
    this.ambientColor.setRGB(0.62 * lum, 0.74 * lum, 0.98 * lum + 0.004).lerp(new THREE.Color(0.68 * lum, 0.7 * lum, 0.74 * lum), gray);

    this.ambient.value.copy(this.ambientColor);
    if (this.quality > 0 && cloud > 0.015) {
      const byDay = sun.y > -0.1;
      this.cloudSun.value.copy(byDay ? sun : moon);
      const moonUp = Math.max(0, moon.y);
      if (byDay) this.sunCol.value.copy(this.sunColor).multiplyScalar(THREE.MathUtils.smoothstep(sun.y, -0.1, 0.05));
      else this.sunCol.value.setRGB(0.035, 0.04, 0.055).multiplyScalar(0.05 + moonUp * 0.6);
      this.ambCol.value.copy(this.ambientColor).multiplyScalar(0.72);
      this.invProj.value.copy(camera.projectionMatrixInverse);
      this.camWorld.value.copy(camera.matrixWorld);
      // The slab stands above the ground of the box, wherever sea level is.
      this.camPos.value.set(camera.position.x, Math.max(0, camera.position.y - a.base), camera.position.z);
      this.pass(renderer, this.cloudQuad, this.cloudTarget);
    } else if (this.quality > 0) this.useClouds.value = 0;
    if (this.quality > 0) this.useClouds.value = cloud > 0.015 ? 1 : 0;
    this.dome.position.copy(camera.position);
    this.dome.scale.setScalar(camera.far * 0.92);

    if (sun.distanceToSquared(this.last.envSun) > 0.0006 || Math.abs(cloud - this.last.envCloud) > 0.03) {
      this.last.envSun.copy(sun);
      this.last.envCloud = cloud;
      this.grey.value = gray * 0.92;
      this.greyCol.value.setRGB(0.55 * lum, 0.57 * lum, 0.61 * lum);
      this.ground.value.setRGB(0.3 * lum, 0.28 * lum, 0.24 * lum);
      this.pmrem ??= new PMREMGenerator(renderer);
      // Always into the same texture: materials bind it once, and a new one would leave them lit by the old sky.
      const known = this.env ? { renderTarget: this.env } : {};
      this.env = (this.pmrem as Any).fromScene(this.envScene, 0, 0.1, 100, known) as THREE.RenderTarget;
      return true;
    }
    return false;
  }

  dispose() {
    this.lut.dispose();
    this.cloudTarget.dispose();
    this.env?.dispose();
  }
}
