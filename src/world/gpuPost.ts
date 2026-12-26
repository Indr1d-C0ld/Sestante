import * as THREE from "three";
import { RenderPipeline, type WebGPURenderer } from "three/webgpu";
import * as TSL from "three/tsl";
import { ao } from "three/addons/tsl/display/GTAONode.js";
import { gaussianBlur } from "three/addons/tsl/display/GaussianBlurNode.js";
import { traa } from "three/addons/tsl/display/TRAANode.js";
import type { GpuSky } from "./gpuSky.ts";

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any -- TSL nodes are untyped chains
const { abs, clamp, convertToTexture, dot, exp, float, Fn, fract, getViewPosition, If, log2, Loop, mat3, max, min, mix, mrt, normalView, output, pass, pow, screenCoordinate, screenUV, select, smoothstep, step, uniform, vec2, vec3, vec4, velocity } = TSL as Any;

/** How the finished frame is graded. The instruments never read it: colours measured on the plate come from the plate. */
export type Look = "naturale" | "vivido" | "cinema" | "analitico";

/** contrast around middle grey, saturation, warmth of the lights, coolness of the shadows, black point. */
export const LOOKS: Record<Look, { contrast: number; sat: number; warm: number; cool: number; black: number }> = {
  naturale: { contrast: 1.08, sat: 1.06, warm: 0.012, cool: 0.01, black: 0.004 },
  vivido: { contrast: 1.16, sat: 1.22, warm: 0.02, cool: 0.012, black: 0.01 },
  cinema: { contrast: 1.2, sat: 0.96, warm: 0.045, cool: 0.04, black: 0.012 },
  analitico: { contrast: 1, sat: 1, warm: 0, cool: 0, black: 0 },
};

export type FrameLook = {
  exposure: number;
  ao: number;
  bloom: number;
  shafts: number;
  sharpness: number;
  visibility: number;
  aerial: number;
  fogGrey: number;
  fogLight: THREE.Color;
  sun: THREE.Vector3;
  sunColor: THREE.Color;
  cloud: number;
  lightning: number;
  tone: number;
  mode: number;
  look: Look;
  saturation: number;
  vignette: number;
  grain: number;
  time: number;
  antialias: boolean;
};

/**
 * What happens between the shaded scene and the screen: occlusion, the air in between, shafts of sun, temporal
 * antialiasing, sharpening, glow, tone curve and grading. Everything up to the tone curve is linear light.
 */
export class GpuPost {
  private pipeline: RenderPipeline;
  private aoNode: Any = null;
  private taa = true;
  private bloomOn = true;
  private aoOn = true;
  private u = {
    ao: uniform(0.8),
    exposure: uniform(1),
    bloom: uniform(0.4),
    shafts: uniform(0),
    sharp: uniform(0.4),
    vis: uniform(30000),
    aerial: uniform(1),
    grey: uniform(0),
    fogLight: uniform(new THREE.Color(0.6, 0.65, 0.7)),
    sunUv: uniform(new THREE.Vector2(0.5, 0.5)),
    sunCol: uniform(new THREE.Color(1, 1, 1)),
    lightning: uniform(0),
    tone: uniform(0),
    mode: uniform(0),
    contrast: uniform(1),
    sat: uniform(1),
    warm: uniform(0),
    cool: uniform(0),
    black: uniform(0),
    vignette: uniform(0.2),
    grain: uniform(0.01),
    time: uniform(0),
    aspect: uniform(1.6),
  };
  private scene: { color: Any; depth: Any; velocity: Any };

  constructor(renderer: WebGPURenderer, scene: THREE.Scene, private camera: THREE.PerspectiveCamera, private sky: GpuSky) {
    const scenePass = pass(scene, camera);
    // Normals stay unpacked in the half-float target: GTAO samples them as they are.
    scenePass.setMRT(mrt({ output, normal: normalView, velocity }));
    this.scene = { color: scenePass.getTextureNode("output"), depth: scenePass.getTextureNode("depth"), velocity: scenePass.getTextureNode("velocity") };
    this.aoNode = ao(this.scene.depth, scenePass.getTextureNode("normal"), camera);
    // Full resolution: at half, the depth on either side of an edge mixed, and every corner wore a rim of noise.
    this.aoNode.resolutionScale = 1;
    this.aoNode.radius.value = 1.1;
    this.aoNode.thickness.value = 0.8;
    // Few samples a frame, turned every frame: the temporal antialiasing adds them up.
    this.aoNode.samples.value = 8;
    this.aoNode.useTemporalFiltering = true;
    this.pipeline = new RenderPipeline(renderer);
    // Tone curve, grading and the sRGB encoding are done here, in one place.
    this.pipeline.outputColorTransform = false;
    this.compose();
  }

  /** Off for the long exposure, which moves the camera under a pixel by itself. */
  setAntialias(on: boolean) {
    if (on === this.taa) return;
    this.taa = on;
    this.compose();
  }

  private compose() {
    const { color, depth, velocity: motion } = this.scene;
    const u = this.u;
    let shaded: Any = color.rgb;
    if (this.aoOn) shaded = shaded.mul(mix(float(1), this.aoNode.getTextureNode().r, u.ao));
    shaded = this.air(shaded, depth);
    let frame: Any = convertToTexture(vec4(shaded, 1));
    if (this.taa) {
      const node: Any = traa(frame, depth, motion, this.camera);
      frame = node.getTextureNode ? node.getTextureNode() : node;
      frame.node = node;
      frame = node;
    }
    const source: Any = convertToTexture(frame);
    const at = (x: number, y: number) => source.sample(screenUV.add(vec2(x, y).div(source.size(0)))).rgb;
    const finished = Fn(() => {
      const c: Any = source.sample(screenUV).rgb.toVar();
      // Sharpened against its four neighbours and never past them: the temporal average softens, this gives the edge back.
      const a = at(0, -1).toVar();
      const b = at(0, 1).toVar();
      const l = at(-1, 0).toVar();
      const r = at(1, 0).toVar();
      const lo = min(min(a, b), min(l, r)).toVar();
      const hi = max(max(a, b), max(l, r)).toVar();
      c.assign(clamp(c.add(c.sub(a.add(b).add(l).add(r).mul(0.25)).mul(u.sharp)), min(lo, c).mul(0.86), max(hi, c).mul(1.12)));
      if (this.bloomOn) {
        // A tight halo around what is bright and a wide veil around what is very bright, as a lens has.
        const bright = (k: number) => vec4(max(source.rgb.sub(float(k).div(max(u.exposure, 0.05))), vec3(0)).min(vec3(24)), 1);
        const near: Any = gaussianBlur(bright(1.25), null, 4, { resolutionScale: 0.5 });
        const wide: Any = gaussianBlur(bright(1.6), null, 9, { resolutionScale: 0.125 });
        c.addAssign(near.rgb.mul(0.1).add(wide.rgb.mul(0.14)).mul(u.bloom));
      }
      return vec4(this.grade(c), 1);
    })();
    this.pipeline.outputNode = finished as Any;
    this.pipeline.needsUpdate = true;
  }

  /**
   * The air between the eye and things, as in post.ts: Rayleigh's faint veil, Koschmieder's extinction from the reported
   * visibility thinning with height, coloured by the sky along that very line; and shafts of sun where the disc is
   * uncovered, read from the depth between each pixel and the sun.
   */
  private air(color: Any, depth: Any) {
    const u = this.u;
    return Fn(() => {
      const view: Any = getViewPosition(screenUV, depth.r, uniform(this.camera.projectionMatrixInverse)).toVar();
      const dist = view.length().toVar();
      const rd: Any = uniform(this.camera.matrixWorld).mul(vec4(view.div(dist), 0)).xyz.toVar();
      const c: Any = color.toVar();
      // Only the sky stands at exactly one: a rounder limit left the hills past 9 km without haze.
      If(depth.r.lessThan(1), () => {
        const beta = float(3.912).div(max(u.vis, 25));
        const H = select(u.vis.lessThan(2000), float(160), float(1600)).toVar();
        const camY = max((uniform(this.camera.position) as Any).y, 0);
        const dy = rd.y.mul(dist).toVar();
        const integ = select(abs(dy).greaterThan(0.5), exp(camY.negate().div(H)).sub(exp(camY.add(dy).negate().div(H))).mul(H).div(select(abs(dy).greaterThan(0.5), dy, float(1))), exp(camY.negate().div(H)));
        const fog = exp(beta.mul(dist).mul(clamp(integ, 0.02, 1)).mul(u.aerial).negate()).oneMinus();
        const ray = exp(dist.mul(-4.5e-5).mul(u.aerial)).oneMinus();
        const haze = this.sky.sample(vec3(rd.x, max(rd.y, 0.012), rd.z).normalize()).toVar();
        c.assign(mix(c, haze, ray));
        c.assign(mix(c, mix(haze, u.fogLight as Any, u.grey), fog));
        c.addAssign(vec3(0.5, 0.55, 0.8).mul(u.lightning).mul(0.06).mul(exp(dist.mul(-0.001)).oneMinus()));
      });
      If(u.shafts.greaterThan(0.002), () => {
        const N = 16;
        const step1 = (u.sunUv as Any).sub(screenUV).div(N).toVar();
        const noise = fract(fract(dot(screenCoordinate.xy.add(u.time.mul(61)), vec2(0.06711056, 0.00583715))).mul(52.9829189));
        const p: Any = screenUV.add(step1.mul(noise)).toVar();
        const open: Any = float(0).toVar();
        Loop(N, () => {
          const inside = step(0, p.x).mul(step(p.x, 1)).mul(step(0, p.y)).mul(step(p.y, 1));
          open.addAssign(step(0.99999, depth.sample(clamp(p, 0.001, 0.999)).r).mul(inside));
          p.addAssign(step1);
        });
        const off = (u.sunUv as Any).sub(screenUV).mul(vec2(u.aspect, 1)).length();
        c.addAssign((u.sunCol as Any).mul(open.div(N)).mul(exp(off.mul(-2.6))).mul(u.shafts));
      });
      return c;
    })();
  }

  /** Exposure, tone curve, grading, sRGB, vignette, grain: PostChain's final pass, plus the looks. */
  private grade(input: Any) {
    const u = this.u;
    const c: Any = max(input.mul(u.exposure), vec3(0)).toVar();
    const grey = vec3(0.3, 0.6, 0.1);
    const y = dot(c, grey);
    const exg = c.g.mul(2).sub(c.r).sub(c.b).div(c.r.add(c.g).add(c.b).add(0.02));
    c.assign(select(u.mode.greaterThan(0.5).and(u.mode.lessThan(1.5)), mix(vec3(0.32, 0.4, 0.85).mul(y), vec3(1, 0.24, 0.2).mul(y.mul(2.6).add(0.06)), smoothstep(0.02, 0.26, exg)), select(u.mode.greaterThan(1.5), vec3(y), c)));
    const out: Any = vec3(0).toVar();
    If(u.tone.lessThan(0.5), () => {
      // By columns: given nine bare numbers, TSL's mat3 reads them by rows, and the transposed matrices tint every highlight pink.
      const inM = mat3(vec3(0.842479, 0.0423282, 0.0423756), vec3(0.0784336, 0.878468, 0.0784336), vec3(0.0792237, 0.0791661, 0.879142));
      const outM = mat3(vec3(1.19688, -0.0528968, -0.0529716), vec3(-0.0980208, 1.1519, -0.0980434), vec3(-0.0990297, -0.0989612, 1.15107));
      const x: Any = clamp(log2(max(inM.mul(c), 1e-10)).add(12.47393).div(16.5), 0, 1).toVar();
      const x2 = x.mul(x).toVar();
      const x4 = x2.mul(x2).toVar();
      const s: Any = x4.mul(x2).mul(15.5).sub(x4.mul(x).mul(40.14)).add(x4.mul(31.96)).sub(x2.mul(x).mul(6.868)).add(x2.mul(0.4298)).add(x.mul(0.1191)).sub(0.00232).toVar();
      // A touch of punch: plain AgX reads washed-out next to a satellite photo.
      const l = dot(s, vec3(0.2126, 0.7152, 0.0722)).toVar();
      s.assign(pow(max(s, 0), vec3(1.12)));
      out.assign(pow(max(outM.mul(s.sub(l).mul(1.18).add(l)), 0), vec3(2.2)));
    }).ElseIf(u.tone.lessThan(1.5), () => {
      const x = c.mul(0.9);
      out.assign(clamp(x.mul(x.mul(2.51).add(0.03)).div(x.mul(x.mul(2.43).add(0.59)).add(0.14)), 0, 1));
    }).Else(() => {
      const x = min(c.r, min(c.g, c.b));
      const n: Any = c.sub(select(x.lessThan(0.08), x.sub(x.mul(x).mul(6.25)), float(0.04))).toVar();
      const p = max(n.r, max(n.g, n.b)).toVar();
      const d = 0.24;
      const np = float(1).sub(float(d * d).div(p.add(d - 0.76))).toVar();
      const g = float(1).sub(float(1).div(p.sub(np).mul(0.15).add(1)));
      out.assign(select(p.lessThan(0.76), n, mix(n.mul(np.div(max(p, 1e-4))), vec3(np), g)));
    });
    // Grading in the encoded signal, where the eye judges contrast.
    const s: Any = mix(out.mul(12.92), pow(max(out, 0), vec3(1 / 2.4)).mul(1.055).sub(0.055), step(0.0031308, out)).toVar();
    const l0 = dot(s, vec3(0.2126, 0.7152, 0.0722)).toVar();
    s.assign(mix(vec3(l0), s, u.sat));
    const curve = s.sub(0.42).mul(u.contrast).add(0.42);
    // Contrast eased at both ends, so neither blacks nor whites clip.
    s.assign(mix(s, curve, smoothstep(0, 0.12, s).mul(float(1).sub(smoothstep(0.86, 1, s)))));
    s.addAssign(vec3(1, 0.35, -1).mul(u.warm).mul(smoothstep(0.45, 0.95, l0)));
    s.addAssign(vec3(-0.7, 0.05, 1).mul(u.cool).mul(float(1).sub(smoothstep(0.02, 0.42, l0))));
    s.assign(s.sub(u.black).div(float(1).sub(u.black)));
    const q = screenUV.sub(0.5);
    s.mulAssign(float(1).sub(u.vignette.mul(smoothstep(0.25, 0.95, dot(q, q).mul(2.1)))));
    const n1 = fract(fract(dot(screenCoordinate.xy.add(u.time.mul(113)), vec2(0.06711056, 0.00583715))).mul(52.9829189));
    const n2 = fract(fract(dot(screenCoordinate.yx.add(u.time.mul(71).add(17)), vec2(0.06711056, 0.00583715))).mul(52.9829189));
    s.addAssign(n1.add(n2).sub(1).mul(u.grain.add(1 / 255)));
    return clamp(s, 0, 1);
  }

  render(a: FrameLook) {
    const u = this.u;
    const wantAo = a.ao > 0.01;
    const wantBloom = a.bloom > 0.01;
    if (wantAo !== this.aoOn || wantBloom !== this.bloomOn || a.antialias !== this.taa) {
      this.aoOn = wantAo;
      this.bloomOn = wantBloom;
      this.taa = a.antialias;
      this.compose();
    }
    u.ao.value = Math.min(1, a.ao);
    u.exposure.value = a.exposure;
    u.bloom.value = a.bloom;
    u.sharp.value = a.sharpness;
    u.vis.value = Math.max(40, a.visibility);
    u.aerial.value = a.aerial;
    u.grey.value = a.fogGrey;
    u.fogLight.value.copy(a.fogLight);
    u.lightning.value = a.lightning;
    u.tone.value = a.tone;
    u.mode.value = a.mode;
    const look = LOOKS[a.look] ?? LOOKS.naturale;
    u.contrast.value = look.contrast;
    u.sat.value = a.saturation * look.sat;
    u.warm.value = look.warm;
    u.cool.value = look.cool;
    u.black.value = look.black;
    u.vignette.value = a.vignette;
    u.grain.value = a.grain;
    u.time.value = a.time % 1;
    u.aspect.value = this.camera.aspect;
    // Shafts only while the disc is up and in front of the lens; they fade before it leaves the frame.
    const p = a.sun.clone().multiplyScalar(1000).add(this.camera.position).project(this.camera);
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).dot(a.sun);
    const edge = Math.max(Math.abs(p.x), Math.abs(p.y));
    const low = 1 - THREE.MathUtils.smoothstep(a.sun.y, 0.25, 0.95) * 0.7;
    u.shafts.value = forward > 0.15 && a.sun.y > 0 ? a.shafts * 0.55 * low * (1 - THREE.MathUtils.smoothstep(edge, 0.9, 1.6)) * (1 - 0.85 * a.cloud) : 0;
    u.sunUv.value.set(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5);
    u.sunCol.value.copy(a.sunColor);
    this.pipeline.render();
  }
}
