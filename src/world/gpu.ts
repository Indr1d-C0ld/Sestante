import * as THREE from "three";
import { probeGpu } from "./gpuProbe.ts";
import { MeshBasicNodeMaterial, MeshStandardNodeMaterial, WebGPURenderer } from "three/webgpu";
import { abs, attribute, cameraPosition, cameraViewMatrix, dot, float, floor, Fn, int, max, mix, normalView, normalWorld, normalWorldGeometry, positionWorld, pow, select, smoothstep, texture, uniform, vec2, vec3, vec4, step, uniformArray } from "three/tsl";
import { CSMShadowNode } from "three/addons/csm/CSMShadowNode.js";
import { buildingLayers, PORTED, projectPhoto, weatherize } from "./gpuMaterials.ts";
import { GpuPost, type FrameLook } from "./gpuPost.ts";
import { GpuSky } from "./gpuSky.ts";
import { GROUND_LAYERS } from "./ground.ts";
import { LOOSE } from "./paving.ts";
import { U } from "./shading.ts";

/**
 * The WebGPU engine, beside the WebGL2 one and chosen by a setting. three's WebGPURenderer runs TSL node materials, so
 * the GLSL patches of shade() cannot come along: each material is ported by its key, one at a time, and every key not
 * yet ported falls back to a plain material and is listed, so the gap is always visible. Where the browser has no
 * WebGPU, the same renderer draws through WebGL2.
 */

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any -- TSL nodes are untyped chains

/**
 * A blank texture for each of U's names until the real one arrives. One per name, not one shared: nodes sampling the same
 * texture object share a binding in the compiled shader, so a projected photo arriving later was read through the
 * time-travel plate's empty slot and never showed.
 */
const placeholders = new Map<string, THREE.Texture>();
const placeholder = (name: string) => {
  let t = placeholders.get(name);
  if (!t) {
    t = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
    t.needsUpdate = true;
    placeholders.set(name, t);
  }
  return t;
};

/** TSL uniforms mirroring U, synced once a frame: the WebGL2 code keeps writing U as before. */
class Bridge {
  private values = new Map<string, Any>();
  private textures = new Map<string, Any[]>();

  value(name: keyof typeof U): Any {
    let node = this.values.get(name);
    if (!node) {
      const v = U[name].value as unknown;
      node = typeof v === "number" ? uniform(v) : v instanceof THREE.Vector2 ? uniform(v.clone()) : v instanceof THREE.Vector3 ? uniform(v.clone()) : uniform(0);
      this.values.set(name, node);
    }
    return node;
  }

  /** A sample of one of U's textures; every sample is kept so a later swap of the texture reaches all of them. */
  sample(name: keyof typeof U, uv: Any, bias?: Any): Any {
    const current = (U[name].value as THREE.Texture | null) ?? placeholder(name);
    let node = texture(current, uv);
    if (bias) node = node.bias(bias);
    const list = this.textures.get(name) ?? [];
    list.push(node);
    this.textures.set(name, list);
    return node;
  }

  sync() {
    for (const [name, node] of this.values) {
      const v = U[name as keyof typeof U].value as unknown;
      if (typeof v === "number") node.value = v;
      else if (v instanceof THREE.Vector2 || v instanceof THREE.Vector3) node.value.copy(v);
    }
    for (const [name, nodes] of this.textures) {
      const t = (U[name as keyof typeof U].value as THREE.Texture | null) ?? placeholder(name);
      for (const node of nodes) if (node.value !== t) node.value = t;
    }
  }
}

const MOONLIGHT = new THREE.Color(0.5, 0.56, 0.74);

/** How much of the sky's light each material takes: envMapIntensity of its WebGL2 original. */
const ENV_SHARE: Record<string, number> = { ground: 0.55, walls: 0.65, roofs: 0.5, leaves: 0.6, crowns: 0.55, grass: 0.5, water: 1, flood: 1 };

/** `reason` says why WebGL2 draws when it does: the browser has no WebGPU, its WebGPU is software only, or it was asked. */
export type GpuReport = { backend: "WebGPU" | "WebGL2" | "in avvio"; reason: string | null; ported: string[]; missing: string[]; hidden: string[] };

export class GpuView {
  renderer: WebGPURenderer | null = null;
  readonly ready: Promise<void>;
  isReady = false;
  readonly bridge = new Bridge();
  private converted = new WeakMap<THREE.Material, THREE.Material>();
  readonly sky!: GpuSky;
  post: GpuPost | null = null;
  private sunLight: THREE.DirectionalLight;
  private csm: Any = null;
  /** The browser has taken the graphics card away: nothing will be drawn any more. */
  onLost: ((message: string) => void) | null = null;
  private gone = false;
  readonly report: GpuReport = { backend: "in avvio", reason: null, ported: [], missing: [], hidden: [] };
  private size = { w: 2, h: 2 };
  private cloudBase = 0;
  /** Materials lit by the sky, each with its own share of it. */
  private lit: { m: Any; share: number }[] = [];

  constructor(canvas: HTMLCanvasElement, private scene: THREE.Scene, private camera: THREE.PerspectiveCamera, shadow: { size: number; cascades: number; far: number }, forceWebGL = false) {
    this.sky = new GpuSky(this, camera);
    scene.add(this.sky.dome);
    this.ready = (async () => {
      const reason = forceWebGL ? "richiesto" : (await probeGpu()).reason;
      const renderer = new WebGPURenderer({ canvas, antialias: false, powerPreference: "high-performance", forceWebGL: reason !== null });
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.shadowMap.enabled = shadow.size > 0;
      renderer.shadowMap.type = THREE.PCFShadowMap;
      await renderer.init();
      // The browser can take the card away at any time, most often when its memory runs out: from then on every frame is black.
      const tell = (renderer as Any).onDeviceLost as (info: Any) => void;
      (renderer as Any).onDeviceLost = (info: Any) => {
        tell.call(renderer, info);
        this.onLost?.(String(info?.message ?? ""));
      };
      const backend = (renderer as Any).backend;
      // Out of memory without losing the card: something of the world is missing from then on, and no message says so.
      backend?.device?.addEventListener("uncapturederror", (event: Any) => {
        if (!this.gone && event.error?.constructor?.name === "GPUOutOfMemoryError") this.onLost?.(String(event.error.message || "memory"));
      });
      this.report.backend = backend?.isWebGPUBackend ? "WebGPU" : "WebGL2";
      this.report.reason = this.report.backend === "WebGL2" ? (reason ?? "WebGPU non avviato") : null;
      this.renderer = renderer;
      if (this.gone) return this.dispose();
      renderer.setPixelRatio(1);
      renderer.setSize(this.size.w, this.size.h, false);
      this.post = new GpuPost(renderer, this.scene, this.camera, this.sky);
      this.isReady = true;
    })();

    this.sunLight = new THREE.DirectionalLight(0xffffff, 3);
    this.sunLight.castShadow = shadow.size > 0;
    this.sunLight.shadow.mapSize.set(shadow.size || 1024, shadow.size || 1024);
    this.sunLight.shadow.camera.near = 1;
    this.sunLight.shadow.camera.far = 6000;
    this.sunLight.shadow.bias = -0.00012;
    this.sunLight.shadow.normalBias = 0.35;
    // Wide enough to soften the edge; the temporal antialiasing averages the filter's noise.
    this.sunLight.shadow.radius = 2.2;
    if (shadow.size > 0) {
      this.csm = new CSMShadowNode(this.sunLight, { cascades: shadow.cascades, maxFar: shadow.far, mode: "practical", lightMargin: 400 });
      this.csm.fade = true;
      (this.sunLight.shadow as Any).shadowNode = this.csm;
    }
    scene.add(this.sunLight, this.sunLight.target);
  }

  private frame = 0;

  /**
   * The near cascade is redrawn every frame, the second every other frame, the third every fourth. Each map keeps the
   * matrix it was drawn with, so a stale far map still falls in the right place; only its reach lags a few frames behind
   * a moving eye. It saved a third of the shadows' cost, which is a third of the processor's time per frame.
   */
  private staggerCascades() {
    const lights = this.csm?.lights as THREE.DirectionalLight[] | undefined;
    if (!lights?.length) return;
    this.frame++;
    lights.forEach((light, i) => {
      light.shadow.autoUpdate = false;
      const every = Math.min(4, 2 ** i);
      if (this.frame % every === i % every) light.shadow.needsUpdate = true;
    });
  }

  /** Every mesh gets its node material: ported keys get their TSL port, the rest a plain stand-in that is listed. */
  convert(root: THREE.Object3D) {
    root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh && !(object as THREE.Points).isPoints && !(object as THREE.Line).isLine) return;
      const swap = (material: THREE.Material) => this.nodeMaterial(material, object);
      if (Array.isArray(mesh.material)) mesh.material = mesh.material.map(swap);
      else if (mesh.material) mesh.material = swap(mesh.material);
    });
  }

  private note(list: string[], key: string) {
    if (!list.includes(key)) list.push(key);
  }

  private nodeMaterial(material: THREE.Material, object: THREE.Object3D): THREE.Material {
    if ((material as Any).isNodeMaterial) return material;
    const cached = this.converted.get(material);
    if (cached) return cached;
    const key = (material.userData.shadeKey as string | undefined) ?? material.type;
    let out: THREE.Material;
    if (PORTED[key]) {
      out = PORTED[key]!(this, material);
      this.note(this.report.ported, key);
    } else if ((material as THREE.ShaderMaterial).isShaderMaterial) {
      // Raw GLSL cannot run here: hidden until ported, and listed.
      object.visible = false;
      this.note(this.report.hidden, key);
      out = material;
    } else {
      out = this.standIn(material);
      this.note(this.report.missing, key);
    }
    if ((out as Any).isMeshStandardNodeMaterial) this.lit.push({ m: out, share: (material.userData.envShare as number | undefined) ?? ENV_SHARE[key] ?? 0.6 });
    this.converted.set(material, out);
    return out;
  }

  /** The same colour, roughness and maps without the GLSL patch. Walls take their per-vertex colour. */
  standIn(material: THREE.Material): THREE.Material {
    const source = material as THREE.MeshStandardMaterial;
    if ((material as THREE.LineBasicMaterial).isLineBasicMaterial || (material as THREE.PointsMaterial).isPointsMaterial) {
      const basic = new MeshBasicNodeMaterial({ color: (source.color ?? new THREE.Color(1, 1, 1)).clone(), transparent: material.transparent, depthTest: material.depthTest });
      return basic;
    }
    // Unlit marks (routes, poles, strokes of the sight) stay unlit.
    if ((material as THREE.MeshBasicMaterial).isMeshBasicMaterial) {
      return new MeshBasicNodeMaterial({ color: source.color.clone(), map: source.map, side: material.side, transparent: material.transparent, opacity: material.opacity, depthTest: material.depthTest, depthWrite: material.depthWrite, vertexColors: material.vertexColors });
    }
    const out = new MeshStandardNodeMaterial({
      color: source.color?.clone() ?? new THREE.Color(1, 1, 1),
      emissive: source.emissive?.clone() ?? new THREE.Color(0, 0, 0),
      emissiveMap: source.emissiveMap ?? null,
      emissiveIntensity: source.emissiveIntensity ?? 1,
      roughness: source.roughness ?? 0.8,
      metalness: source.metalness ?? 0,
      map: source.map ?? null,
      side: material.side,
      transparent: material.transparent,
      opacity: material.opacity,
      vertexColors: source.vertexColors,
      alphaTest: material.alphaTest,
      flatShading: source.flatShading,
      normalMap: source.normalMap ?? null,
      normalScale: source.normalScale?.clone() ?? new THREE.Vector2(1, 1),
      roughnessMap: source.roughnessMap ?? null,
      metalnessMap: source.metalnessMap ?? null,
    });
    return out;
  }

  /** plateAlbedo of PLATE_GLSL in TSL: plate, its time-travel twin, shadows lifted from the gain map, drape, and the far mosaic past the edge. For the ground, also what stood behind leaning buildings. */
  plateAlbedo(p: Any, blur: Any, ground = false, wide = false) {
    const b = this.bridge;
    const half = b.value("uHalf");
    const uv = vec2(p.x.div(half.x), p.y.negate().div(half.y)).mul(0.5).add(0.5);
    const inside = uv.x.greaterThanEqual(0).and(uv.y.greaterThanEqual(0)).and(uv.x.lessThanEqual(1)).and(uv.y.lessThanEqual(1));
    const far = b.sample(wide ? "uWidePlate" : "uFarPlate", vec2(p.x, p.y.negate()).div(b.value(wide ? "uWideHalf" : "uFarHalf")).mul(0.5).add(0.5)).rgb;
    let c = b.sample("uPlate", uv, blur).rgb;
    c = mix(c, b.sample("uPlateB", uv, blur).rgb, b.value("uPlateMix"));
    const beside = vec2(uv.x.clamp(0.001, 0.999).mul(0.5), uv.y);
    const fill = b.sample("uGain", beside);
    const lit = pow(fill.rgb, vec3(2.2));
    c = mix(c, lit.mul(c.mul(2.4).add(0.82)), fill.a.mul(0.97).mul(b.value("uDeshadow")));
    if (ground) {
      const hid = b.sample("uGain", beside.add(vec2(0.5, 0)));
      c = mix(c, pow(hid.rgb, vec3(2.2)), hid.a.mul(b.value("uDeshadow")));
    }
    const drape = b.sample("uDrape", uv);
    c = mix(c, drape.rgb, drape.a.mul(b.value("uDrapeMix")));
    return { albedo: select(inside, c, far), cls: b.sample("uClass", uv), inside };
  }

  /**
   * The ground of terrain.ts: the plate with its shadows lifted; the procedural tones within 240 m; within 70 m the four
   * ground layers (asphalt, slabs, earth, lawn) chosen by the plate's classes; small bumps in the normal; water dark,
   * glossy and rippling. Over it, only here, the streets of the map, each in the material and the direction it is laid.
   */
  groundMaterial() {
    const b = this.bridge;
    const m = new MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0 });
    const xz = positionWorld.xz;
    const dist = cameraPosition.sub(positionWorld).length();
    const detail = b.value("uDetail");
    const close = float(1).sub(smoothstep(10, 70, dist)).mul(detail.mul(1.25).min(1));
    const { albedo, cls } = this.plateAlbedo(xz, close.mul(1.6), true);
    const near = float(1).sub(smoothstep(25, 240, dist)).mul(detail);
    const water = cls.b.greaterThan(0.5);

    const nA = b.sample("uNoise", xz.mul(0.021)).b;
    const nB = b.sample("uNoise", xz.mul(0.083)).b;
    const nC = b.sample("uNoise", xz.mul(0.4)).b;
    const grit = b.sample("uNoise", xz.mul(1.9)).a;
    const fine = b.sample("uNoise", xz.mul(5.3)).a;
    const veg = cls.r.max(cls.g);
    const paved = cls.a.mul(b.value("uUrban"));
    const grassTone = albedo.mul(nB.mul(0.2).add(0.9)).mul(nC.mul(0.4).add(0.8)).mul(grit.mul(0.32).add(0.84)).mul(mix(vec3(1), vec3(0.9, 1.03, 0.82), nA.mul(0.5)));
    const stoneTone = albedo.mul(nB.mul(0.08).add(0.96)).mul(nC.mul(0.14).add(0.93)).mul(fine.mul(0.2).add(0.9));
    const bareTone = albedo.mul(nB.mul(0.12).add(0.94)).mul(nC.mul(0.24).add(0.88)).mul(grit.mul(0.36).add(0.82));
    const near3 = mix(mix(bareTone, grassTone, veg), stoneTone, smoothstep(0, 0.6, paved).mul(veg.oneMinus()));
    let color: Any = mix(albedo, near3, near.mul(close.mul(0.75).oneMinus()));

    // The four layers, weighted as in GROUND_FRAG, each read at its own tile and again slower, rotated, so it does not repeat.
    const gx = xz.dFdx();
    const gy = xz.dFdy();
    const layers = U.uMat.value as THREE.Texture;
    const layer = (index: number, tile: number) => {
      const a = texture(layers, xz.div(tile)).depth(int(index)).grad(gx.div(tile), gy.div(tile));
      const wide = tile * 4.3;
      const r = vec2(xz.x.mul(0.819).sub(xz.y.mul(0.574)), xz.x.mul(0.574).add(xz.y.mul(0.819))).div(wide);
      const slow = texture(layers, r).depth(int(index)).grad(gx.div(wide), gy.div(wide)).b;
      return vec4(a.r, a.g, a.b.add(slow.sub(0.5).mul(0.7)), a.a);
    };
    // Streets from the map: near the eye their surfaces replace the plate, which has nothing to say at this scale.
    const place = b.value("uStreetBox");
    const from = xz.sub(place.xy).div(max(place.z, 1));
    const reach = float(1).sub(smoothstep(0.4, 0.49, max(abs(from.x), abs(from.y)))).mul(step(1, place.z)).mul(float(1).sub(smoothstep(60, 105, dist))).mul(b.value("uStreetMix"));
    // The mask fills the upper two thirds of its texture; below it, side by side, the materials and their directions.
    const upper = (p: Any) => b.sample("uStreet", vec2(p.x, p.y.min(0.999).mul(2 / 3)));
    const drawn = upper(from.add(0.5));
    const low = vec2(from.x.add(0.5).clamp(0.002, 0.998).mul(0.5), from.y.add(0.5).clamp(0.002, 0.998).div(3).add(2 / 3));
    const said = b.sample("uStreet", low, float(-1));
    const high = b.sample("uStreet", low.add(vec2(0.5, 0)), float(-1)).b;
    const code = step(0.5, said.r).add(step(0.5, said.g).mul(2)).add(step(0.5, said.b).mul(4)).add(step(0.5, high).mul(8));
    // A direction half way between two is neither: it is read from one texel, never blended.
    const cells = vec2(2048, 3072);
    const laying = b.sample("uStreet", floor(low.add(vec2(0.5, 0)).mul(cells)).add(0.5).div(cells));
    const road = smoothstep(0.35, 0.65, drawn.r).mul(reach);
    const walk = max(smoothstep(0.55, 0.75, drawn.b), smoothstep(0.2, 0.36, drawn.b).mul(smoothstep(0.35, 0.65, veg).oneMinus())).mul(reach).mul(smoothstep(0.35, 0.65, drawn.r).oneMinus());
    const kerb = smoothstep(0.02, 0.4, drawn.r).mul(smoothstep(0.98, 0.6, drawn.r)).mul(smoothstep(0.3, 0.7, drawn.b)).mul(reach);
    const laid = road.add(walk).min(1);
    // What the map names lies over what the plate's classes suggest. Where nothing is drawn only its grain does, under the
    // plate's colour; but a paved square shaded by crowns, which the plate shows green, is stone beneath them.
    const kind = mix(step(road, walk), code.sub(1), step(0.5, code)).toVar() as Any;
    const named = step(0.5, code).mul(reach);
    const FIRM = GROUND_LAYERS.map((l) => (LOOSE.has(l.id) ? 0 : 1));
    const firm = (uniformArray(FIRM, "float") as Any).element(int(kind)).mul(named).mul(smoothstep(0.35, 0.65, cls.g).oneMinus());
    const over = max(max(laid, firm), named.mul(max(smoothstep(0.35, 0.65, veg).oneMinus(), step(2.5, kind).mul(step(kind, 3.5)))));
    const seen = albedo as Any;
    const greenness = seen.g.mul(2).sub(seen.r).sub(seen.b).div(max(seen.r.add(seen.g).add(seen.b), 0.001));
    const stone = max(laid, firm.mul(max(smoothstep(0.35, 0.65, cls.r), smoothstep(0.05, 0.14, greenness))));
    const LAYER_TONE = uniformArray(GROUND_LAYERS.map((l) => new THREE.Vector4(...l.tone)), "vec4");
    const LAYER_TINT = uniformArray(GROUND_LAYERS.map((l) => new THREE.Vector4(...l.tint, l.tile)), "vec4");
    const tone = (LAYER_TONE as Any).element(int(kind)).toVar();
    const tint = (LAYER_TINT as Any).element(int(kind)).toVar();
    // Half the doubled angle: the way the street runs. Courses lie across it.
    const twice = laying.rg.mul(2).sub(1) as Any;
    const c2 = twice.x.div(max(twice.length(), 0.001));
    const run = vec2(c2.add(1).div(2).max(0).sqrt(), c2.oneMinus().div(2).max(0).sqrt().mul(step(0, twice.y).mul(2).sub(1))).toVar();
    const across = vec2(run.y.negate(), run.x);
    const turned = (p: Any) => vec2(dot(p, across), dot(p, run));
    const wRoad = smoothstep(0.55, 0.85, paved).mul(veg.oneMinus());
    const wHard = smoothstep(0.2, 0.4, paved).mul(smoothstep(0.55, 0.85, paved).oneMinus()).mul(veg.oneMinus());
    const wGreen = veg;
    const wEarth = max(float(1).sub(wRoad).sub(wHard).sub(wGreen), 0);
    // The plate still sets the tone, read wide so that cars and shadows melt into it.
    const wide = dot(this.plateAlbedo(xz, float(5), true).albedo as Any, vec3(0.3, 0.55, 0.15)) as Any;
    const worn = nB.mul(0.24).add(nC.mul(0.16)).add(0.8);
    const skin = tint.xyz.mul(wide.mul(tone.x).add(tone.y).clamp(tone.z, tone.w)).mul(worn);
    const paint = smoothstep(0.3, 0.6, drawn.g).mul(road).mul(smoothstep(0.2, 0.5, grit.mul(0.5).add(nC.mul(0.5))).mul(0.45).add(0.5));
    color = mix(color, skin, stone);
    color = mix(color, vec3(0.36, 0.35, 0.33), kerb.mul(0.8));
    color = mix(color, vec3(0.62, 0.62, 0.59), paint);
    const sum = max(wRoad.add(wHard).add(wEarth).add(wGreen), 0.001);
    const mat = layer(0, GROUND_LAYERS[0]!.tile).mul(wRoad).add(layer(1, GROUND_LAYERS[1]!.tile).mul(wHard)).add(layer(2, GROUND_LAYERS[2]!.tile).mul(wEarth)).add(layer(3, GROUND_LAYERS[3]!.tile).mul(wGreen)).div(sum);
    // The street's own layer, turned to its direction and its slopes turned back to the world.
    const course = turned(xz);
    const slow = vec2(course.x.mul(0.819).sub(course.y.mul(0.574)), course.x.mul(0.574).add(course.y.mul(0.819)));
    const own = texture(layers, course.div(tint.w)).depth(int(kind)).grad(turned(gx).div(tint.w), turned(gy).div(tint.w)) as Any;
    const drift = texture(layers, slow.div(tint.w.mul(4.3))).depth(int(kind)).grad(gx.div(tint.w.mul(4.3)), gy.div(tint.w.mul(4.3))).b as Any;
    const lie = across.mul(own.r.sub(0.5)).add(run.mul(own.g.sub(0.5))).add(0.5);
    const ground = mix(vec4(0.5, 0.5, 0.5, 0.9), mix(mat, vec4(lie.x, lie.y, own.b.add(drift.sub(0.5).mul(0.35)), own.a), over), close);
    color = color.mul(ground.b.sub(0.5).mul(1.5).mul(close).add(1));
    const grid = b.value("uGrid");
    const g = abs(xz.div(100).add(0.5).fract().sub(0.5)).mul(100);
    color = mix(color, vec3(0.95, 0.55, 0.2), smoothstep(0, 0.9, g.x.min(g.y)).oneMinus().mul(0.75).mul(grid));
    // The projected photograph, then, with the provenance colours on, the ground greyed so that buildings stand out.
    const shown = projectPhoto(this, select(water, albedo.mul(0.62), color), positionWorld, normalWorld);
    m.colorNode = select(b.value("uProv").greaterThan(0.5), vec3(dot(shown, vec3(0.3, 0.55, 0.15))).mul(0.8), shown) as Any;

    const rough = mix(mix(mix(float(0.92), float(0.78), paved), float(0.98), veg), ground.a, close);
    m.roughnessNode = select(water, float(0.07), rough) as Any;

    // The kerb's face: the ground leans towards the carriageway where the mask passes from one to the other.
    const texel = float(1 / 2048);
    const beside = (x: number, z: number) => upper(from.add(0.5).add(vec2(texel.mul(x), texel.mul(z)))).r;
    const slope = vec2(beside(1, 0).sub(beside(-1, 0)), beside(0, 1).sub(beside(0, -1)));
    const rise = vec3(slope.x, 0, slope.y).negate().mul(kerb).mul(1.6);
    // Bumps: two octaves of noise within 240 m, the layer's own slope within 70 m; water gets two drifting ripple layers.
    const height = (p: Any) => b.sample("uNoise", p.mul(0.083)).b.add(b.sample("uNoise", p.mul(0.4)).b.mul(0.5));
    const h0 = height(xz);
    const hx = height(xz.add(vec2(0.225, 0)));
    const hz = height(xz.add(vec2(0, 0.225)));
    const amp = mix(float(0.5), float(0.1), smoothstep(0, 0.6, paved)).mul(near).mul(close.mul(0.8).oneMinus());
    const bump = vec3(hx.sub(h0), 0, hz.sub(h0)).mul(amp.mul(4)).mul(laid.mul(0.85).oneMinus()).add(vec3(ground.r.sub(0.5), 0, ground.g.sub(0.5)).mul(close.mul(2))).add(rise);
    const t = b.value("uTime").mul(0.35);
    const wa = vec2(b.sample("uNoise", xz.mul(0.07).add(vec2(t.mul(0.08), t.mul(0.05)))).a, b.sample("uNoise", xz.mul(0.07).add(vec2(t.mul(-0.06), t.mul(0.09)))).a).sub(0.5);
    const wb = vec2(b.sample("uNoise", xz.mul(0.31).add(vec2(t.mul(0.2), t.mul(-0.1)))).b, b.sample("uNoise", xz.mul(0.31).sub(vec2(t.mul(0.15), t.mul(0.19)))).b).sub(0.5);
    const ripple = wa.mul(0.22).add(wb.mul(0.1));
    const tilt = select(water, vec3(ripple.x, 0, ripple.y).negate(), bump);
    m.normalNode = normalView.sub(cameraViewMatrix.mul(vec4(tilt, 0)).xyz).normalize() as Any;
    return weatherize(this, m);
  }

  roofMaterial(source: THREE.Material) {
    const b = this.bridge;
    const m = new MeshStandardNodeMaterial({ roughness: 0.88, metalness: 0, side: source.side });
    m.colorNode = Fn(() => {
      const stand = attribute("aGround", "vec3") as Any;
      const above = max(positionWorld.y.sub(stand.x), 0);
      const { albedo: seen } = this.plateAlbedo(positionWorld.xz.add(b.value("uLeanOff")).add(b.value("uLean").add(stand.yz.mul(b.value("uLeanPart"))).mul(above)), float(0), false, !!source.userData.wide);
      const albedo = select((attribute("aInfo", "vec3") as Any).y.greaterThan(0.5), attribute("aColor", "vec3"), seen) as Any;
      const d = cameraPosition.sub(positionWorld).length();
      const n = b.sample("uNoise", positionWorld.xz.mul(0.47)).a;
      const { tone } = this.tiles(d);
      return buildingLayers(this, albedo.mul(mix(float(1), n.mul(0.3).add(0.85), float(1).sub(smoothstep(15, 120, d)).mul(b.value("uDetail")))).mul(tone) as Any);
    })();
    m.normalNode = Fn(() => {
      const { lean } = this.tiles(cameraPosition.sub(positionWorld).length());
      return normalView.add(cameraViewMatrix.mul(vec4(lean, 0)).xyz).normalize();
    })() as Any;
    return weatherize(this, m);
  }

  /**
   * Courses of tiles on pitched roofs, gravel on flat ones, near the eye only: invented, like the grain of the ground, and
   * laid under the plate's own colour. The courses follow the pitch, read from the normal.
   */
  private tiles(distance: Any) {
    const N: Any = normalWorldGeometry;
    const pitched = float(1).sub(smoothstep(0.95, 0.985, N.y));
    const flat = max(vec2(N.x, N.z).length(), 0.001);
    const down: Any = vec3(N.x.div(flat), 0, N.z.div(flat));
    const across: Any = vec3(down.z.negate(), 0, down.x);
    // Metres down the slope, from the height, and along the eave.
    const v = positionWorld.y.negate().div(flat).div(0.34);
    const row = v.floor();
    const u = dot(positionWorld, across).div(0.24).add(row.mod(2).mul(0.5));
    const fv = v.fract();
    const fu = u.fract();
    const each = this.bridge.sample("uNoise", vec2(u.floor().mul(0.137), row.mul(0.071))).a;
    const near = float(1).sub(smoothstep(14, 62, distance)).mul(this.bridge.value("uDetail")).mul(this.bridge.value("uProv").oneMinus());
    const lap = smoothstep(0.78, 1, fv);
    const groove = smoothstep(0.38, 0.5, abs(fu.sub(0.5)));
    const tone = mix(float(1), each.mul(0.42).add(0.8).mul(lap.mul(0.42).oneMinus()).mul(groove.mul(0.25).oneMinus()), near.mul(pitched));
    const lean = across.mul(fu.sub(0.5).mul(0.9)).add(down.mul(fv.sub(0.5).mul(-0.28))).mul(near.mul(pitched));
    return { tone, lean };
  }

  setShadow(size: number, far: number) {
    this.sunLight.shadow.mapSize.set(size, size);
    if (this.csm) this.csm.maxFar = far;
  }

  setSize(w: number, h: number) {
    this.size = { w, h };
    this.renderer?.setSize(w, h, false);
    this.sky.setSize(w, h);
  }

  /** The clouds' slab stands above this height, as cloudShade assumes. */
  setCloudBase(y: number) {
    this.cloudBase = y;
  }

  setClouds(level: number) {
    this.sky.setQuality(level);
  }

  /** The sky's light on things that are not lit by the sun: rain streaks, snowflakes. */
  get skyLight() {
    return this.sky.ambientColor;
  }

  /**
   * One frame. `light` is where the direct light comes from, the moon at night; `w.sun` is the sun itself, which the sky
   * and the environment follow. Sun, sky and materials' shares are the WebGL2 engine's own numbers: both draw one world.
   */
  render(light: THREE.Vector3, intensity: number, w: { sun: THREE.Vector3; moon: THREE.Vector3; turbidity: number; fogGrey: number; lightning: number; sidereal: number }, look: Omit<FrameLook, "sun" | "sunColor" | "cloud" | "fogLight" | "lightning">) {
    const renderer = this.renderer;
    if (!renderer || !this.post) return;
    this.bridge.sync();
    const cloud = U.uCloud.value as number;
    this.camera.updateMatrixWorld();
    const fresh = this.sky.update(renderer, { ...w, cloud, base: this.cloudBase });
    if (fresh) this.scene.environment = this.sky.env!.texture;
    const night = light !== w.sun;
    this.sunLight.color.copy(night ? MOONLIGHT : this.sky.sunColor);
    this.sunLight.intensity = intensity;
    this.sunLight.position.copy(this.camera.position).addScaledVector(new THREE.Vector3(light.x, Math.max(light.y, 0.03), light.z).normalize(), 1500);
    this.sunLight.target.position.copy(this.camera.position);
    this.sunLight.target.updateMatrixWorld();
    // More than the WebGL2 engine's 1.25: that one adds shadowless light of its own, here shade is lit by the sky alone.
    const level = 1.9 + 0.35 * cloud;
    this.scene.environmentIntensity = level;
    const env = this.sky.env?.texture ?? null;
    for (const { m, share } of this.lit) {
      if (m.envMap !== env) {
        const first = !m.envMap;
        m.envMap = env;
        if (first) m.needsUpdate = true;
      }
      m.envMapIntensity = level * share;
    }
    this.staggerCascades();
    this.post.render({ ...look, sun: w.sun, sunColor: this.sky.sunColor, cloud, lightning: w.lightning, fogLight: this.sky.ambientColor.clone().multiplyScalar(0.855) });
  }

  info() {
    const r = (this.renderer as Any)?.info?.render;
    return { calls: r?.drawCalls ?? 0, triangles: r?.triangles ?? 0 };
  }

  dispose() {
    this.gone = true;
    this.sky.dispose();
    // three lets the device go only some turns later, and a page being left has no more turns.
    const device = (this.renderer as Any)?.backend?.device;
    this.renderer?.dispose();
    device?.destroy();
  }
}

/** A frame that can be read back: headless browsers draw WebGPU but do not present the canvas (tests, exports). */
export const testTarget = (w: number, h: number) => new THREE.RenderTarget(w, h, { type: THREE.UnsignedByteType, depthBuffer: false });
