import assert from "node:assert/strict";
import { test } from "node:test";
import { agreement, binned, contradicted, edgeQuality, enoughAgree, FINE, FINE_STEP, fitStep, fitSteps, FOUND_NEEDED, groundTilt, reachOf, likeness, SHADOW_SHORTFALL, stereoHeights, storeysHeight, wholePlate, withStoreys, type StereoInput } from "../src/vision/stereo.ts";
import { CELL, footprints, HOUSES, LAT, LON, middle, N, photograph, SHOTS, speckle } from "./town.ts";

let made: ReturnType<typeof stereoHeights> | null = null;
/** Four photographs, the first again under a winter date, and a mosaic: west from one pass, east from another. */
function measured() {
  if (made) return made;
  const plates: StereoInput["plates"] = SHOTS.map((s, i) => ({ key: `r${i}`, date: s.day, lum: photograph(s.lean, s.shift, s.day, s.hour, 20 + i) }));
  plates.push({ key: "doppia", date: "2019-12-20", lum: Uint8Array.from(plates[0]!.lum, (v, k) => Math.min(255, v + (k % 3))) });
  const west = photograph([0.32, -0.12], [1.5, 0.5], "2018-07-01", 11, 31);
  const east = photograph([-0.3, -0.2], [-1.2, 1], "2018-07-20", 10.5, 32);
  plates.push({ key: "cucita", date: null, lum: Uint8Array.from(west, (v, k) => (k % N < N / 2 ? v : east[k]!)) });
  made = stereoHeights({ plates, w: N, h: N, cell: CELL, lat: LAT, lon: LON, footprints });
  return made;
}

test("le altezze di una città inventata tornano, in metri, da quattro riprese", () => {
  const found = measured();
  assert.equal(found.reason, null);
  assert.ok(found.sound);
  assert.ok(found.clear > 0.9, `tetti netti ${found.clear}`);
  const truth = new Map(HOUSES.map((h) => [h.id, h.h]));
  const rows = found.heights.filter((r) => r.sure).map((r) => ({ got: r.h, want: truth.get(r.id)! }));
  // Flat blocks have no eaves below their middle: here the shadows are complete and the usual allowance is one-sided.
  const errors = rows.map((r) => Math.abs(r.got * SHADOW_SHORTFALL - r.want));
  assert.ok(middle(errors) < 1.2, `errore tipico ${middle(errors).toFixed(2)} m`);
  const ratio = middle(rows.map((r) => (r.got * SHADOW_SHORTFALL) / r.want));
  assert.ok(Math.abs(ratio - 1) < 0.1, `scala ${ratio.toFixed(3)}`);
});

test("l'inclinazione assoluta di ogni ripresa si trova senza rilievo", () => {
  const found = measured();
  SHOTS.forEach((shot, i) => {
    const row = found.plates[i]!;
    const off = Math.hypot(row.leanX / SHADOW_SHORTFALL - shot.lean[0], row.leanZ / SHADOW_SHORTFALL - shot.lean[1]);
    assert.ok(off < 0.08, `ripresa ${i}: ${row.leanX.toFixed(2)}, ${row.leanZ.toFixed(2)} contro ${shot.lean}`);
    assert.ok(Math.hypot(row.shiftX - shot.shift[0], row.shiftZ - shot.shift[1]) < 1.2, `scarto a terra della ripresa ${i}`);
  });
});

test("una fotografia pubblicata con due date è riconosciuta, e le ombre dicono quale è sbagliata", () => {
  const found = measured();
  const [first, again] = [found.plates[0]!, found.plates[4]!];
  assert.equal(again.twin, "r0");
  assert.equal(first.twin, "doppia");
  assert.equal(first.state, "usata");
  assert.notEqual(again.state, "usata");
  assert.ok(found.agree >= 3, `${found.agree}`);
  assert.ok(found.plates.slice(1, 4).every((row) => row.twin === null));
});

test("con meno di tre fotografie diverse si rifiuta e dice perché", () => {
  const lum = new Uint8Array(100 * 100).fill(90);
  const plates = [0, 1].map((i) => ({ key: `r${i}`, date: "2022-05-01", lum }));
  const found = stereoHeights({ plates, w: 100, h: 100, cell: 0.5, lat: LAT, lon: LON, footprints: [] });
  assert.equal(found.sound, false);
  assert.equal(found.scale, null);
  assert.equal(found.placed, false);
  assert.match(found.reason!, /tre/);
});

test("la distanza dall'ombra è quella del muro più vicino in proporzione alla sua altezza", () => {
  const heights = new Float32Array(60 * 60);
  for (let x = 0; x < 60; x++) {
    heights[40 * 60 + x] = 5;
    heights[50 * 60 + x] = 20;
  }
  // Sun due south, which is down the grid: the low wall is 10 cells away, the tall one 20.
  const [near] = reachOf(heights, 60, 60, Int32Array.of(30 * 60 + 30), Math.PI, 40);
  assert.ok(Math.abs(near! - 1) < 1e-6, `${near}`);
  const [none] = reachOf(heights, 60, 60, Int32Array.of(30 * 60 + 30), 0, 40);
  assert.equal(none, 1e6);
});

test("il gradino fra buio e luce si trova anche con una classe rovinata", () => {
  const n = 34;
  const at = (i: number) => Math.log(2.5) + (i + 0.5) * 0.12;
  const place = Math.log(17);
  const mean = Float64Array.from({ length: n }, (_, i) => -0.5 + 1 / (1 + Math.exp(-(at(i) - place) / 0.06)));
  mean[8] = 1.5;
  const step = fitStep(mean, new Float64Array(n).fill(0.05), new Array<boolean>(n).fill(true))!;
  assert.ok(Math.abs(Math.exp(step.place) - 17) < 0.8, `${Math.exp(step.place)}`);
  assert.ok(Math.abs(step.jump - 1) < 0.15);
});

test("spostare di poco l'unità delle altezze non sposta il bordo dell'ombra", () => {
  // The same noisy ground, its distances all multiplied by up to 6%: read with one placing of the bins, and with four.
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const [one, four]: [number[], number[]] = [[], []];
  for (let town = 0; town < 12; town++) {
    const edge = Math.log(12 + town);
    const ground = Array.from({ length: 2600 }, () => {
      const x = Math.log(2.5) + random() * 4;
      return { x, v: (x > edge ? 0.35 : -0.35) + (random() + random() + random() - 1.5) * 1.6 };
    });
    const read = [0, 0.015, 0.03, 0.045, 0.06].map((move) => {
      const [n, sum, sq] = [new Float64Array(FINE), new Float64Array(FINE), new Float64Array(FINE)];
      for (const { x, v } of ground) {
        const b = Math.floor((x + move - Math.log(2.5)) / FINE_STEP);
        if (b < 0 || b >= FINE) continue;
        n[b]!++;
        sum[b]! += v;
        sq[b]! += v * v;
      }
      const placings = [0, 1, 2, 3].map((k) => binned(n, sum, sq, k));
      return [fitSteps(placings.slice(0, 1))!.place - move, fitSteps(placings)!.place - move] as const;
    });
    const spread = (which: 0 | 1) => Math.max(...read.map((r) => r[which])) - Math.min(...read.map((r) => r[which]));
    one.push(spread(0));
    four.push(spread(1));
    assert.ok(Math.abs(read[0]![1] - edge) < 0.08, `bordo ${Math.exp(read[0]![1])} invece di ${Math.exp(edge)}`);
  }
  const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;
  assert.ok(mean(four) < mean(one) * 0.75, `scarto ${mean(four)} con quattro, ${mean(one)} con una`);
});

test("la maggioranza delle riprese decide la misura, una data sbagliata resta fuori", () => {
  const vote = agreement([15, 15.6, 14.8, 26].map((v, photo) => ({ v, w: 1, quality: 1, photo })));
  assert.equal(vote.shares[3], 0);
  assert.ok(vote.agree > 2.8 && vote.agree <= 3, `${vote.agree}`);
  assert.ok(Math.abs(vote.at - 15.13) < 0.1);
  assert.ok(enoughAgree(vote));
  // The same photograph under two dates counts once.
  assert.ok(!enoughAgree(agreement([15, 15.1, 26].map((v, i) => ({ v, w: 1, quality: 1, photo: i === 1 ? 0 : i })))));
});

test("una ripresa conta per gradi: nessuna passa da niente a tutto", () => {
  const edge = { width: 0.1, jump: 1, gain: 300 };
  assert.equal(edgeQuality(edge), 1);
  assert.equal(edgeQuality(null), 0);
  assert.equal(edgeQuality({ ...edge, width: 0.32 }), 0);
  assert.ok(Math.abs(edgeQuality({ ...edge, width: 0.1817 }) - 0.5) < 1e-9);
  // A tenth more blur, or a value a hundredth away, changes little.
  let last = 1;
  for (let width = 0.1; width < 0.35; width *= 1.02) {
    const now = edgeQuality({ ...edge, width });
    assert.ok(last - now >= 0 && last - now < 0.08, `${width}: ${last} → ${now}`);
    last = now;
  }
  const agree = (v: number) => agreement([15, 15, v].map((q, photo) => ({ v: q, w: 1, quality: 1, photo }))).agree;
  for (let v = 15; v < 22; v *= 1.01) assert.ok(Math.abs(agree(v) - agree(v * 1.01)) < 0.12, `${v}`);
});

test("coi piani sulla mappa vale la media delle due letture, e il disaccordo allarga il margine", () => {
  const unit = 16;
  const told = storeysHeight(4) / unit;
  assert.deepEqual(withStoreys(0.7, 0.1, null, unit), { rel: 0.7, spread: 0.1 });
  assert.deepEqual(withStoreys(0.7, 0.1, 4, null), { rel: 0.7, spread: 0.1 });
  const both = withStoreys(0.7, 0.05, 4, unit);
  assert.ok(both.rel > 0.7 && both.rel < told);
  assert.ok(Math.abs(both.spread - (told - 0.7) / 2) < 1e-9);
  // Agreeing readings leave the plates' own spread.
  assert.ok(Math.abs(withStoreys(told, 0.05, 4, unit).spread - 0.05) < 1e-9);
});

test("due foto diverse dello stesso posto non passano per la stessa", () => {
  const byte = (a: Float32Array) => Int8Array.from(a, (v) => Math.max(-127, Math.min(127, v)));
  const a = byte(speckle(1, 300, 300));
  const b = byte(speckle(2, 300, 300));
  // The same photograph, sewn to another one over a third of the box.
  const sewn = Int8Array.from(a, (v, k) => (k % 300 < 100 ? b[k]! : v));
  assert.ok(likeness(a, a, 300, 300, 40) > 0.99);
  assert.ok(likeness(a, b, 300, 300, 40) < 0.2);
  assert.ok(likeness(a, sewn, 300, 300, 40) > 0.99);
});

test("una ripresa cucita da due passaggi si riconosce, e non guasta le altre", () => {
  const found = measured();
  for (const row of found.plates.slice(0, 5)) assert.ok(row.found >= FOUND_NEEDED, `${row.key}: ${row.found.toFixed(2)}`);
  assert.ok(found.plates[5]!.found < FOUND_NEEDED, `cucita: ${found.plates[5]!.found.toFixed(2)}`);
  // More than half of its roofs are confirmed all the same: the lower share is enough only where Esri says it is one photograph.
  assert.ok(!wholePlate(found.plates[5]!));
});

test("ombre e piani in disaccordo: con poche fotografie le altezze si rifiutano, con di più no", () => {
  // Marsiglia, 3 fotografie; Parigi, 5; Tolosa, 3 ma d'accordo; Nizza, senza piani.
  assert.equal(contradicted(3, 15.1, 20.2), true);
  assert.equal(contradicted(3, 20.2, 15.1), true);
  assert.equal(contradicted(5, 16.5, 21.4), false);
  assert.equal(contradicted(3, 17.4, 16.3), false);
  assert.equal(contradicted(3, 20.5, null), false);
});

test("le riprese stirate l'una sull'altra si riconoscono dalle strade, il disaccordo no", () => {
  const leans = [[0.3, 0], [-0.3, 0.1], [0, 0.3], [0.1, -0.3], [-0.1, -0.1], [0.2, 0.2]];
  const g = { lx: Float64Array.from(leans, (l) => l[0]!), ly: Float64Array.from(leans, (l) => l[1]!) };
  // Every plate stretched along its own lean, as if heights grew by a hundredth of a unit per metre eastwards.
  const seen = (stretch: (plate: number, x: number, y: number) => [number, number]) => {
    const moves = [];
    for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++) for (const x of [-200, -100, 0, 100, 200]) for (const y of [-200, 0, 200]) {
      const [a, b] = [stretch(i, x, y), stretch(j, x, y)];
      // A shift of the pair's own, and one window in fifteen that saw a car park fill up.
      const wrong = x === 0 && y === 0 ? 4 : 0;
      moves.push({ i, j, x, y, dx: b[0] - a[0] + 0.3 + wrong, dy: b[1] - a[1] - 0.2, w: 0.3 });
    }
    return moves;
  };
  const tilted = groundTilt(seen((p, x) => [0.01 * x * leans[p]![0]!, 0.01 * x * leans[p]![1]!]), 6, 600, g)!;
  assert.ok(Math.abs(tilted.x - 0.01) < 0.001 && Math.abs(tilted.y) < 0.001, `${tilted.x}, ${tilted.y}`);
  assert.ok(tilted.sure > 0.9, `${tilted.sure}`);
  // One plate alone stretched: leaving it out takes the tilt away, so little of it is believed.
  const alone = groundTilt(seen((p, x) => (p === 0 ? [0.01 * x, 0] : [0, 0])), 6, 600, g)!;
  assert.ok(alone.sure < 0.4, `${alone.sure}`);
  // Too few plates to leave one out.
  assert.equal(groundTilt(seen(() => [0, 0]).filter((m) => m.j < 4), 4, 600, g), null);
});
