import * as THREE from "three";
import { MeshStandardNodeMaterial } from "three/webgpu";
import * as TSL from "three/tsl";
import type { GpuView } from "./gpu.ts";
import { projectPhoto, provColor, weatherize } from "./gpuMaterials.ts";

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any -- TSL nodes are untyped chains
const { abs, attribute, cameraPosition, cameraViewMatrix, clamp, cos, dFdx, dFdy, dot, exp, float, floor, Fn, fract, If, length, max, min, mix, normalize, normalWorldGeometry, positionWorld, pow, property, reflect, select, sign, sin, smoothstep, step, vec2, vec3 } = TSL as Any;

const hash21 = Fn(([p]: Any[]) => {
  const q: Any = fract(p.mul(vec2(123.34, 456.21))).toVar();
  q.addAssign(dot(q, q.add(45.32)));
  return fract(q.x.mul(q.y));
});

/**
 * Facades with real depth. The imagery never sees a wall, so everything drawn on one is invented; what is known, the
 * height, the storeys and the plan, sets where the windows go. The openings are holes: the line of sight is followed into
 * the wall to the reveal, the sill, the lintel or the pane at the back, and from there towards the sun, so a lintel
 * shades its window as the hour turns. Behind the glass is a plain room, dark by day and lit in some windows at night.
 */
export function facade(view: GpuView, source: THREE.Material) {
  const b = view.bridge;
  const m = new MeshStandardNodeMaterial({ side: source.side });
  // Written by the colour, read by the rest of the material.
  const rough: Any = property("float", "facadeRough");
  const metal: Any = property("float", "facadeMetal");
  const glow: Any = property("vec3", "facadeGlow");
  const bend: Any = property("vec3", "facadeNormal");
  const open: Any = property("float", "facadeSun");

  m.colorNode = Fn(() => {
    const aM: Any = attribute("aM", "vec2");
    const wall: Any = attribute("aColor", "vec3");
    const info = attribute("aInfo", "vec3");
    const prov = attribute("aProv", "vec2");
    const floorH = max(info.x, 2.6).toVar();
    const style = info.y;
    // Rounded: interpolated across a triangle the number wavers in its last digits, and the hashes turn that into sand.
    const seed = floor(info.z.mul(4096).add(0.5)).div(4096).toVar();
    const P: Any = positionWorld;
    const N: Any = normalize(normalWorldGeometry).toVar();
    const T: Any = normalize(vec3(N.z.negate(), 0, N.x)).toVar();
    // How the wall's own coordinate runs along the wall, sign and stretch: each side holds a whole number of bays.
    const along = dot(P, T).toVar();
    const ax = dFdx(along).toVar();
    const ay = dFdy(along).toVar();
    const run = dFdx(aM.x).mul(ax).add(dFdy(aM.x).mul(ay)).div(max(ax.mul(ax).add(ay.mul(ay)), 1e-9)).toVar();
    const px = max(length(vec2(dFdx(aM.x), dFdy(aM.x))), length(vec2(dFdx(aM.y), dFdy(aM.y)))).clamp(0.0005, 4).toVar();
    const toP: Any = P.sub(cameraPosition).toVar();
    const dist = toP.length().toVar();
    const V: Any = toP.div(dist).toVar();
    const Vt: Any = vec2(dot(V, T).mul(run), V.y).toVar();
    const Vn = max(dot(V, N).negate(), 0.03).toVar();
    const sun: Any = b.value("uSunDir");
    const Sn = dot(sun, N).toVar();
    const St: Any = vec2(dot(sun, T).mul(run), sun.y).div(max(Sn, 0.03)).toVar();
    const near = float(1).sub(smoothstep(70, 170, dist)).toVar();
    const night = b.value("uNight");
    const edge = (d: Any) => clamp(d.div(px).add(0.5), 0, 1);
    const box = (p: Any, half: Any, y0: Any, y1: Any) => edge(half.sub(abs(p.x))).mul(edge(min(p.y.sub(y0), y1.sub(p.y))));

    const grain = b.sample("uNoise", aM.mul(vec2(0.13, 0.19))).g;
    const fine = b.sample("uNoise", aM.mul(0.9)).a.toVar();
    const c: Any = wall.mul(grain.mul(0.26).add(0.86)).mul(fine.mul(0.1).add(0.94)).toVar();
    rough.assign(0.88);
    metal.assign(0);
    glow.assign(vec3(0));
    open.assign(1);
    // The render's own roughness, up close.
    const bump = vec2(b.sample("uNoise", aM.mul(0.9).add(vec2(0.012, 0))).a.sub(fine), b.sample("uNoise", aM.mul(0.9).add(vec2(0, 0.012))).a.sub(fine)).mul(near).mul(0.22);
    bend.assign(normalize(N.sub(T.mul(bump.x)).sub(vec3(0, bump.y, 0))));

    /** What a pane shows: the sky mirrored more the more it is seen aslant, and behind it a room or a drawn curtain. */
    const pane = (h: Any, cell: Any, width: Any, sill: Any, height: Any, base: number) => {
      const r = hash21(cell.add(seed.mul(31))).toVar();
      const tilt = vec3(hash21(cell.add(3.1)).sub(0.5), hash21(cell.add(7.7)).sub(0.5), 0).mul(0.035);
      const n = normalize(N.add(T.mul(tilt.x)).add(vec3(0, tilt.y, 0)));
      const F = float(base).add(pow(float(1).sub(clamp(dot(V.negate(), n), 0, 1)), 5).mul(1 - base)).toVar();
      const R: Any = reflect(V, n).toVar();
      const sky = view.sky.sample(normalize(vec3(R.x, max(R.y, 0.02), R.z)));
      const street = view.sky.ambient.mul(0.16);
      const seen = mix(street, sky, smoothstep(-0.05, 0.12, R.y.add(b.sample("uNoise", vec2(R.x, R.z).mul(0.7)).g.sub(0.5).mul(0.35))));
      // The room: a box behind the pane, met by the same line of sight.
      const roomH = max(height, 2.2);
      const depth = float(3.2);
      const side = select(Vt.x.greaterThan(0), width.sub(h.x), h.x.add(width)).div(max(abs(Vt.x), 1e-3));
      const vert = select(Vt.y.greaterThan(0), sill.add(roomH).sub(h.y), h.y.sub(sill).add(0.8)).div(max(abs(Vt.y), 1e-3));
      const back = depth.div(Vn);
      const t = min(back, min(side.max(0), vert.max(0))).toVar();
      const far = t.mul(Vn).div(depth);
      const tone = select(t.greaterThanEqual(back), float(0.8), select(vert.lessThan(side), select(Vt.y.greaterThan(0), float(1), float(0.34)), float(0.62)));
      const paint = mix(vec3(0.72, 0.64, 0.52), vec3(0.55, 0.6, 0.62), fract(r.mul(17)));
      const curtain = step(0.52, fract(r.mul(7.3))).mul(max(step(fract(r.mul(23)).mul(0.5).add(0.45), abs(h.x).div(width)), step(fract(r.mul(41)).mul(0.9).add(0.1), h.y.sub(sill).div(height)))).toVar();
      const folds = sin(h.x.mul(46)).mul(0.12).add(0.88);
      const room = mix(paint.mul(tone).mul(exp(far.mul(-1.6))).mul(0.16), vec3(0.62, 0.6, 0.55).mul(folds), curtain);
      const lit = step(0.6, fract(r.mul(3.7))).mul(night);
      const lamp = mix(vec3(1.5, 0.95, 0.5), vec3(1.15, 1.02, 0.85), step(0.7, fract(r.mul(11))));
      return { color: room, glow: seen.mul(F).add(lamp.mul(lit).mul(mix(paint.mul(tone).mul(exp(far.mul(-0.7))).mul(1.5), vec3(0.75), curtain)).mul(fract(r.mul(5.1)).mul(0.7).add(0.55))), curtain, n };
    };

    If(style.lessThan(0.5), () => {
      // 0: rendered walls. The house decides once for proportions, surrounds, shutters, balconies and shops.
      const bay = seed.mul(1.7).add(3.5).toVar();
      const q = vec2(aM.x.div(bay), aM.y.div(floorH)).toVar();
      const id: Any = floor(q).toVar();
      const p: Any = vec2(fract(q.x).sub(0.5).mul(bay), fract(q.y).mul(floorH)).toVar();
      const h1 = hash21(vec2(seed.mul(13), 0.37)).toVar();
      const h2 = hash21(vec2(seed.mul(29), 0.71)).toVar();
      const h3 = hash21(vec2(seed.mul(47), 0.13)).toVar();
      // Below the ground's own level a wall is only a plinth, however far a slope lays it bare.
      const buried = id.y.lessThan(-0.5).toVar();
      const street = id.y.lessThan(0.5).toVar();
      const shops = street.and(buried.not()).and(h3.greaterThan(0.45)).toVar();
      const door = street.and(buried.not()).and(shops.not()).and(hash21(vec2(id.x, seed.mul(5))).greaterThan(0.74)).toVar();
      const french = street.not().and(h1.greaterThan(0.56)).toVar();
      const half = select(shops, bay.mul(0.5).sub(0.32), select(door, float(0.68), mix(float(0.48), float(0.68), h2))).toVar();
      const y0 = select(door, float(0), select(shops, float(0.42), select(french, float(0.12), float(0.88)))).toVar();
      const y1 = min(floorH.sub(0.42), select(shops, float(2.95), select(french, float(2.42), select(door, float(2.35), float(2.38))))).toVar();
      const D = select(shops, float(0.28), select(door, float(0.3), float(0.21))).mul(near).add(0.004).toVar();
      const stone = mix(wall, vec3(0.6, 0.57, 0.52), 0.55).mul(1.04).toVar();

      // On the wall: string course, plinth, surround of the opening, shutters folded back, and the shade each one casts.
      const drop = St.y.max(0).min(4).toVar();
      const course = edge(p.y.sub(floorH.sub(0.16))).mul(select(buried, float(0), float(1))).toVar();
      c.assign(mix(c, stone, course.mul(0.75)));
      const under = edge(p.y.sub(floorH.sub(0.16).sub(drop.mul(0.07)))).mul(course.oneMinus());
      open.assign(float(1).sub(under.mul(0.8)));
      const plinth = select(buried, float(1), select(street, edge(float(0.55).sub(p.y)), float(0))).toVar();
      c.assign(mix(c, stone.mul(0.72), plinth));
      const blank = select(buried, float(0), float(1)).toVar();
      const surround = blank.mul(box(p, half.add(0.13), y0.sub(select(street, float(0), float(0.1))), y1.add(0.15))).toVar();
      c.assign(mix(c, stone, surround.mul(select(h1.greaterThan(0.3), float(0.9), float(0.25)))));
      If(street.not().and(h2.greaterThan(0.42)), () => {
        const s = vec2(abs(p.x).sub(half.mul(1.5).add(0.06)), p.y).toVar();
        const leaf = box(s, half.mul(0.5), y0, y1).toVar();
        const slat = fract(p.y.div(0.075)).toVar();
        const crisp = float(1).sub(smoothstep(0.012, 0.045, px)).toVar();
        const paint = mix(vec3(0.1, 0.16, 0.12), mix(vec3(0.34, 0.36, 0.36), vec3(0.24, 0.12, 0.07), step(0.5, fract(h3.mul(9)))), step(0.4, fract(h3.mul(5)))).toVar();
        c.assign(mix(c, paint.mul(mix(float(0.82), slat.mul(0.5).add(0.6), crisp)), leaf));
        const cast = box(s.sub(vec2(St.x.mul(-0.05).mul(sign(p.x)), 0)).add(vec2(0, St.y.mul(0.05))), half.mul(0.5), y0, y1).mul(leaf.oneMinus());
        open.mulAssign(float(1).sub(cast.mul(0.75)));
        rough.assign(mix(rough, float(0.6), leaf));
      });
      const sillShade = box(vec2(p.x.add(St.x.mul(0.08)), p.y), half.add(0.12), y0.sub(0.1).sub(drop.mul(0.09)), y0.sub(0.1));
      open.mulAssign(float(1).sub(select(street, float(0), sillShade).mul(0.8)));

      const hole = box(p, half, y0, y1).mul(blank).toVar();
      If(hole.greaterThan(0.003), () => {
        // Into the wall: whichever comes first of the reveal, the sill or lintel, and the plane of the window.
        const back = D.div(Vn).toVar();
        const tx = select(Vt.x.greaterThan(0), half.sub(p.x), p.x.add(half)).max(0).div(max(abs(Vt.x), 1e-4)).toVar();
        const ty = select(Vt.y.greaterThan(0), y1.sub(p.y), p.y.sub(y0)).max(0).div(max(abs(Vt.y), 1e-4)).toVar();
        const t = min(back, min(tx, ty)).toVar();
        const h: Any = p.add(Vt.mul(t)).toVar();
        const deep = t.mul(Vn).toVar();
        const col: Any = vec3(0).toVar();
        const nor: Any = vec3(N).toVar();
        const gl: Any = vec3(0).toVar();
        const ro: Any = float(0.8).toVar();
        If(t.lessThan(back), () => {
          col.assign(mix(c, stone, 0.6));
          nor.assign(select(tx.lessThan(ty), T.mul(sign(Vt.x).negate()).mul(sign(run)), vec3(0, sign(Vt.y).negate(), 0)));
        }).Else(() => {
          const frameW = select(shops, float(0.06), float(0.075));
          const bars = select(shops, abs(fract(h.x.div(1.25).add(0.5)).sub(0.5)).mul(1.25), abs(h.x)).toVar();
          const transom = abs(h.y.sub(select(shops, y1.sub(0.55), y1.sub(0.52)))).toVar();
          const rim = min(min(half.sub(abs(h.x)), min(h.y.sub(y0), y1.sub(h.y))), min(bars.add(0.035), select(h1.fract().greaterThan(0.35).or(shops), transom.add(0.04), float(9)))).toVar();
          const wood = float(1).sub(clamp(rim.sub(frameW).div(px).add(0.5), 0, 1)).toVar();
          const tint = select(shops, mix(vec3(0.06, 0.09, 0.08), vec3(0.16, 0.06, 0.05), step(0.5, fract(seed.mul(97)))), mix(vec3(0.72, 0.71, 0.68), vec3(0.2, 0.13, 0.08), step(0.62, h2))).toVar();
          const g = pane(h, id, half, y0, y1.sub(y0), 0.07);
          col.assign(mix(g.color, tint, wood));
          gl.assign(g.glow.mul(wood.oneMinus()));
          nor.assign(normalize(mix(g.n, N.add(T.mul(smoothstep(0, frameW, rim).sub(0.5).mul(0.4))), wood)));
          ro.assign(mix(float(0.09), float(0.55), wood));
          open.assign(mix(g.curtain.mul(0.5), float(1), wood));
          If(door, () => {
            const panel = min(abs(fract(h.y.div(0.78)).sub(0.5)).sub(0.38), abs(fract(h.x.div(0.62)).sub(0.5)).sub(0.36).negate().negate()).toVar();
            col.assign(mix(vec3(0.12, 0.07, 0.04), mix(vec3(0.07, 0.12, 0.1), vec3(0.2, 0.05, 0.04), step(0.5, h1)), step(0.4, h2)).mul(panel.greaterThan(0).select(float(0.8), float(1.05))));
            gl.assign(vec3(0));
            nor.assign(N);
            ro.assign(0.45);
            open.assign(1);
          });
        });
        // Back out of the hole towards the sun: what does not come out through the opening is in the wall's shade.
        const exit = h.add(St.mul(deep)).toVar();
        const soft = max(px, deep.mul(0.06)).toVar();
        const out = clamp(min(half.sub(abs(exit.x)), min(exit.y.sub(y0), y1.sub(exit.y))).div(soft).add(0.5), 0, 1);
        open.assign(mix(open, select(t.lessThan(back), out, open.mul(out)), hole));
        // Occlusion of the recess: corners hold less sky.
        const corner = smoothstep(0, 0.3, min(half.sub(abs(h.x)), min(h.y.sub(y0), y1.sub(h.y))).add(0.05));
        col.mulAssign(mix(float(1), corner.mul(0.35).add(0.65), near.mul(step(0.02, deep))));
        // French windows open on a railing, in the plane of the wall.
        If(french, () => {
          const thin = float(1).sub(smoothstep(0.015, 0.05, px)).toVar();
          const upright = step(abs(fract(p.x.div(0.115)).sub(0.5)), 0.085);
          const railY = step(abs(p.y.sub(y0.add(0.96))), 0.028).add(step(abs(p.y.sub(y0.add(0.1))), 0.018)).min(1);
          const iron = mix(float(0.24), max(upright, railY), thin).mul(step(p.y, y0.add(0.99))).toVar();
          col.assign(mix(col, vec3(0.03, 0.032, 0.035), iron));
          gl.mulAssign(iron.oneMinus());
          ro.assign(mix(ro, float(0.5), iron));
          nor.assign(normalize(mix(nor, N, iron)));
        });
        c.assign(mix(c, col, hole));
        glow.assign(gl.mul(hole));
        rough.assign(mix(rough, ro, hole));
        bend.assign(normalize(mix(bend, nor, hole)));
      });
      // The shop's sign above the glass.
      If(shops, () => {
        const board = box(p, half.add(0.1), y1.add(0.02), y1.add(0.36)).mul(step(y1.add(0.38), floorH)).toVar();
        c.assign(mix(c, mix(vec3(0.05, 0.1, 0.09), mix(vec3(0.24, 0.05, 0.05), vec3(0.08, 0.09, 0.14), step(0.6, fract(seed.mul(53)))), step(0.35, fract(seed.mul(31)))), board));
        glow.addAssign(vec3(0.9, 0.62, 0.36).mul(night).mul(board).mul(step(0.4, hash21(id.add(seed)))).mul(0.5));
      });
    }).ElseIf(style.lessThan(1.5), () => {
      // 1: curtain wall: spandrels at the floors, thin mullions standing proud, every pane set a hair differently.
      const q = vec2(aM.x.div(1.4), aM.y.div(floorH)).toVar();
      const id: Any = floor(q).toVar();
      const p: Any = vec2(fract(q.x).sub(0.5).mul(1.4), fract(q.y).mul(floorH)).toVar();
      const spandrel = edge(float(0.75).sub(p.y)).toVar();
      const mullion = float(1).sub(clamp(float(0.665).sub(abs(p.x)).div(px).add(0.5), 0, 1)).max(edge(float(0.035).sub(abs(p.y.sub(0.76))))).max(edge(float(0.035).sub(p.y))).toVar();
      const g = pane(p, vec2(floor(id.x.div(4)), id.y), float(0.7), float(0.78), floorH.sub(0.78), 0.2);
      const dark = mix(vec3(0.05, 0.065, 0.075), wall.mul(0.35), 0.4);
      c.assign(mix(mix(g.color, dark, spandrel), wall.mul(0.42).add(0.08), mullion));
      glow.assign(mix(g.glow, view.sky.sample(normalize(vec3(reflect(V, N).x, max(reflect(V, N).y, 0.02), reflect(V, N).z))).mul(0.1), spandrel).mul(mullion.oneMinus()));
      rough.assign(mix(float(0.08), float(0.4), max(mullion, spandrel.mul(0.5))));
      metal.assign(mullion.mul(0.6));
      bend.assign(normalize(mix(g.n, N, max(mullion, spandrel))));
      const cast = edge(float(0.05).mul(abs(St.x)).sub(p.x.mul(sign(St.x)).negate().add(0.665).abs()));
      open.assign(float(1).sub(cast.mul(mullion.oneMinus()).mul(0.6)));
    }).ElseIf(style.lessThan(2.5), () => {
      // 2: ribbed sheds: the ribs are folds of the sheet, with its fixings and a run of rust.
      const w = aM.x.div(0.3).mul(6.2831853);
      const fold = float(1).sub(smoothstep(0.05, 0.16, px)).toVar();
      bend.assign(normalize(N.add(T.mul(cos(w)).mul(0.55).mul(fold))));
      c.mulAssign(sin(w).mul(0.1).mul(fold).add(0.92));
      c.mulAssign(smoothstep(0.004, 0.02, abs(fract(aM.y.div(5)).sub(0.5))).mul(0.2).add(0.8));
      const streak = b.sample("uNoise", vec2(aM.x.mul(0.6), aM.y.mul(0.03))).b;
      c.assign(mix(c, vec3(0.24, 0.13, 0.08), smoothstep(0.6, 0.85, streak).mul(0.35)));
      rough.assign(0.5);
      metal.assign(0.25);
    }).ElseIf(style.greaterThan(4.5), () => {
      // 5 and 6: churches and belfries, in stone or in brick: one tall pointed window to a bay, its reveal as deep as the wall.
      const brick = style.greaterThan(5.5).toVar();
      const cw = select(brick, float(0.25), float(1.1));
      const ch = select(brick, float(0.075), float(0.55));
      const row = floor(aM.y.div(ch)).toVar();
      const s = vec2(fract(aM.x.div(cw).add(row.mul(0.5))).mul(cw), fract(aM.y.div(ch)).mul(ch)).toVar();
      const block = hash21(vec2(floor(aM.x.div(cw).add(row.mul(0.5))), row)).toVar();
      const mortar = select(brick, float(0.009), float(0.02)).toVar();
      const crisp = float(1).sub(smoothstep(mortar, mortar.mul(4), px)).toVar();
      const joint = float(1).sub(smoothstep(mortar.mul(0.4), mortar.mul(1.4), min(min(s.x, cw.sub(s.x)), min(s.y, ch.sub(s.y))))).mul(crisp).toVar();
      c.assign(wall.mul(grain.mul(0.36).add(0.72)).mul(mix(float(1), block.mul(0.26).add(0.85), crisp)).mul(fine.mul(0.18).add(0.9)));
      c.assign(mix(c, select(brick, vec3(0.42, 0.38, 0.33), c.mul(0.5)), joint.mul(0.7)));
      const bay = seed.add(4.8).toVar();
      const hw = min(float(0.85), floorH.mul(0.085)).toVar();
      const id: Any = floor(vec2(aM.x.div(bay), aM.y.div(floorH))).toVar();
      const p: Any = vec2(fract(aM.x.div(bay)).sub(0.5).mul(bay), fract(aM.y.div(floorH)).mul(floorH).sub(floorH.mul(0.3))).toVar();
      const spring = floorH.mul(0.52).sub(hw.mul(1.7)).toVar();
      // Two arcs, each struck from the other side's springing; positive inside.
      const inWin = (k: Any, r: Any) => min(k.y, select(k.y.lessThan(spring), r.sub(abs(k.x)), r.mul(2).sub(length(vec2(abs(k.x).add(r), k.y.sub(spring))))));
      const above = step(0, aM.y).toVar();
      const stone = mix(wall, vec3(0.62, 0.58, 0.5), 0.6).toVar();
      c.assign(mix(c, stone.mul(fine.mul(0.15).add(0.85)), edge(inWin(p.add(vec2(0, 0.22)), hw.add(0.22))).mul(above)));
      const hole = edge(inWin(p, hw)).mul(above).toVar();
      If(hole.greaterThan(0.003), () => {
        const D = near.mul(0.5).add(0.01).toVar();
        const t: Any = float(0).toVar();
        const step1 = D.div(Vn).div(8).toVar();
        const met: Any = float(0).toVar();
        TSL.Loop(8, () => {
          If(met.lessThan(0.5), () => {
            t.addAssign(step1);
            If(inWin(p.add(Vt.mul(t)), hw).lessThan(0), () => {
              met.assign(1);
              t.subAssign(step1.mul(0.5));
            });
          });
        });
        const k: Any = p.add(Vt.mul(t)).toVar();
        const lead = max(edge(float(0.055).sub(abs(k.x))), edge(float(0.035).sub(abs(fract(k.y.div(1.1)).sub(0.5)).mul(1.1)))).toVar();
        const r = hash21(floor(vec2(k.x.add(hw).div(0.22), k.y.div(0.3))).add(id.mul(7))).toVar();
        const lit = step(0.7, hash21(id.add(seed.mul(9)))).mul(night);
        const tint = mix(vec3(0.035, 0.05, 0.075), mix(vec3(0.08, 0.03, 0.03), vec3(0.075, 0.065, 0.03), step(0.5, fract(r.mul(7)))), step(0.6, r));
        const glass = met.oneMinus().mul(lead.oneMinus()).toVar();
        const R: Any = reflect(V, N).toVar();
        const F = pow(float(1).sub(Vn), 5).mul(0.94).add(0.05);
        c.assign(mix(c, mix(stone.mul(0.55), mix(tint, stone.mul(0.7), lead), met.oneMinus()), hole));
        glow.assign(view.sky.sample(normalize(vec3(R.x, max(R.y, 0.02), R.z))).mul(F).add(tint.mul(lit).mul(9)).mul(glass).mul(hole));
        rough.assign(mix(rough, float(0.22), glass.mul(hole)));
        const out = clamp(inWin(p.add(Vt.mul(t)).add(St.mul(t.mul(Vn))), hw).mul(5).add(0.5), 0, 1);
        open.assign(mix(open, out, hole));
      });
    }).Else(() => {
      // 3 and 4: stone in courses, with sunk joints; 3 opens in arches as deep as the piers.
      const ashlar = style.lessThan(3.5).toVar();
      const cw = select(ashlar, float(1.5), float(1.1));
      const ch = select(ashlar, float(0.75), float(0.55));
      const row = floor(aM.y.div(ch)).toVar();
      const s = vec2(fract(aM.x.div(cw).add(row.mul(0.5))).mul(cw), fract(aM.y.div(ch)).mul(ch)).toVar();
      const block = hash21(vec2(floor(aM.x.div(cw).add(row.mul(0.5))), row)).toVar();
      const crisp = float(1).sub(smoothstep(0.02, 0.09, px)).toVar();
      const ex = min(s.x, cw.sub(s.x)).toVar();
      const ey = min(s.y, ch.sub(s.y)).toVar();
      const joint = float(1).sub(smoothstep(0.008, 0.03, min(ex, ey))).mul(crisp).toVar();
      c.assign(wall.mul(grain.mul(0.4).add(0.68)).mul(block.mul(0.24).add(0.84)).mul(fine.mul(0.2).add(0.88)).mul(joint.mul(0.5).oneMinus()));
      const bevel = vec2(sign(s.x.sub(cw.mul(0.5))).mul(float(1).sub(smoothstep(0, 0.05, ex))), sign(s.y.sub(ch.mul(0.5))).mul(float(1).sub(smoothstep(0, 0.05, ey)))).mul(crisp).mul(0.5);
      bend.assign(normalize(bend.add(T.mul(bevel.x).mul(sign(run))).add(vec3(0, bevel.y, 0))));
      If(ashlar, () => {
        const q = vec2(aM.x.div(6.6), aM.y.div(11.5)).toVar();
        const a: Any = fract(q).sub(vec2(0.5, 0.3)).mul(vec2(6.6, 11.5)).toVar();
        const inArch = (k: Any) => select(k.y.greaterThan(0), float(2.15).sub(length(k)), min(float(2.15).sub(abs(k.x)), k.y.add(3.2)));
        const upper = q.y.greaterThan(4);
        const cornice = edge(float(0.18).sub(abs(fract(q.y).mul(11.5).sub(11.2))));
        c.mulAssign(cornice.mul(0.12).add(1));
        open.assign(float(1).sub(edge(fract(q.y).mul(11.5).sub(float(11.02).sub(St.y.clamp(0, 4).mul(0.3)))).mul(edge(float(11.02).sub(fract(q.y).mul(11.5)))).mul(0.85)));
        If(inArch(a).greaterThan(0).and(upper.not()), () => {
          const D = float(1.5);
          const t: Any = float(0).toVar();
          const step1 = D.div(Vn).div(10).toVar();
          const met: Any = float(0).toVar();
          TSL.Loop(10, () => {
            If(met.lessThan(0.5), () => {
              t.addAssign(step1);
              If(inArch(a.add(Vt.mul(t))).lessThan(0), () => {
                met.assign(1);
                t.subAssign(step1.mul(0.5));
              });
            });
          });
          const k: Any = a.add(Vt.mul(t)).toVar();
          const deep = t.mul(Vn).toVar();
          const inward: Any = select(k.y.greaterThan(0), normalize(k).negate(), vec2(sign(k.x).negate(), 0)).toVar();
          open.assign(clamp(inArch(k.add(St.mul(deep))).mul(4).add(0.5), 0, 1).mul(met));
          c.assign(mix(vec3(0.035, 0.03, 0.026), c.mul(mix(float(0.95), float(0.4), deep.div(D))), met));
          bend.assign(normalize(mix(N, T.mul(inward.x).mul(sign(run)).add(vec3(0, inward.y, 0)), met)));
        });
      });
    });
    // Rain stains grow from the ground.
    c.mulAssign(mix(float(0.74), float(1), smoothstep(0, 1.8, aM.y.add(grain.mul(1.2)))));
    // What was measured or photographed comes before what is invented: provenance colours and projected photographs cover it.
    const provOn = b.value("uProv").greaterThan(0.5).toVar();
    If(provOn, () => {
      c.assign(provColor(prov.x, prov.y, P));
      glow.assign(vec3(0));
      rough.assign(0.86);
      metal.assign(0);
      open.assign(1);
      bend.assign(N);
    });
    return select(provOn, c, projectPhoto(view, c, P, N));
  })() as Any;
  m.roughnessNode = rough;
  m.metalnessNode = metal;
  m.emissiveNode = glow;
  m.normalNode = normalize(cameraViewMatrix.transformDirection(bend)) as Any;
  weatherize(view, m);
  const clouds = (m as Any).receivedShadowNode;
  (m as Any).receivedShadowNode = Fn(([shadow]: Any[]) => clouds(shadow).mul(open));
  return m;
}

