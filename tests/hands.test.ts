import assert from "node:assert/strict";
import { test } from "node:test";
import { metres, nearestOnRing, spanOf, turnTo, walkCycle } from "../src/core/measure.ts";
import { aimingFor, undoPoint } from "../src/field/toolPoints.ts";
import type { InstrumentState } from "../src/field/instruments.ts";
import { adapterFault } from "../src/world/gpuProbe.ts";
import { gaugeAngle } from "../src/world/hands.ts";

const close = (a: number, b: number, tolerance = 1e-9, label = "") => assert.ok(Math.abs(a - b) <= tolerance, `${label} ${a} contro ${b}`);
const point = (x: number, y: number, z: number) => ({ x, y, z });

test("fra due punti: distanza, pianta, dislivello, pendenza e azimut", () => {
  const s = spanOf(point(0, 10, 0), point(3, 22, -4));
  close(s.plan, 5);
  close(s.distance, 13);
  close(s.rise, 12);
  close(s.slope, (Math.atan2(12, 5) * 180) / Math.PI);
  close(s.azimuth, (Math.atan2(3, 4) * 180) / Math.PI);
});

test("l'azimut parte da nord e gira verso est; z cresce verso sud", () => {
  const from = point(0, 0, 0);
  close(spanOf(from, point(0, 0, -1)).azimuth, 0);
  close(spanOf(from, point(1, 0, 0)).azimuth, 90);
  close(spanOf(from, point(0, 0, 1)).azimuth, 180);
  close(spanOf(from, point(-1, 0, 0)).azimuth, 270);
});

test("un punto su se stesso non dà numeri assurdi", () => {
  const s = spanOf(point(1, 2, 3), point(1, 2, 3));
  assert.ok(Object.values(s).every(Number.isFinite));
  assert.equal(s.distance, 0);
});

test("i metri cambiano forma con la grandezza", () => {
  assert.equal(metres(7.391), "7.39 m");
  assert.equal(metres(123.46), "123.5 m");
  assert.equal(metres(1234.5), "1.234 km");
});

test("un giro del passo sono due appoggi, comunque si spezzi il cammino", () => {
  const step = 0.7;
  let phase = 0.01;
  let landed = 0;
  for (let i = 0; i < 1000; i++) {
    const c = walkCycle(phase, 0.0141, step);
    phase = c.phase;
    landed += c.landed;
  }
  assert.equal(landed, Math.floor(14.1 / step));
  assert.equal(walkCycle(0.01, 14.1, step).landed, landed);
  assert.equal(walkCycle(1, 0, step).landed, 0);
});

test("la lancetta prende la via più corta", () => {
  const rad = (d: number) => (d * Math.PI) / 180;
  close(turnTo(rad(350), rad(10)), rad(20));
  close(turnTo(rad(10), rad(350)), rad(-20));
  close(turnTo(rad(-700), rad(20)), 0, 1e-9);
});

test("il punto più vicino di un contorno, con la normale verso fuori in entrambi i versi", () => {
  const ring = [0, 0, 10, 0, 10, 6, 0, 6];
  const reversed = [0, 6, 10, 6, 10, 0, 0, 0];
  for (const r of [ring, reversed]) {
    const p = nearestOnRing(r, 4, -3);
    close(p.x, 4);
    close(p.z, 0);
    close(p.d, 3);
    close(p.nx, 0);
    close(p.nz, -1);
  }
});

test("il quadrante si ferma ai suoi estremi", () => {
  close(gaugeAngle(960, 960, 1050), (-135 * Math.PI) / 180);
  close(gaugeAngle(1005, 960, 1050), 0);
  close(gaugeAngle(2000, 960, 1050), (135 * Math.PI) / 180);
});

const blank = () => ({ survey: [], marks: [], section: [], volumeDraft: [], hypothesisDraft: [], traverse: { start: null, last: null, legs: [] } }) as unknown as InstrumentState;

test("Canc toglie un punto alla volta, solo dello strumento in mano", () => {
  const state = blank();
  state.marks = [point(0, 0, 0), point(1, 0, 0)];
  state.survey = [point(5, 0, 5)];
  assert.equal(undoPoint("telemetro", state), true);
  assert.equal(state.marks.length, 1);
  assert.equal(state.survey.length, 1);
  assert.equal(undoPoint("telemetro", state), true);
  assert.equal(undoPoint("telemetro", state), false);
  assert.equal(undoPoint("bussola", state), false);
  assert.equal(undoPoint("rotella", state), true);
  assert.equal(state.survey.length, 0);
});

test("annullare un lato della poligonale riporta la stazione al vertice prima", () => {
  const state = blank();
  const [a, b, c] = [point(0, 0, 0), point(10, 0, 0), point(10, 0, 10)];
  Object.assign(state.traverse, { start: a, last: c, legs: [{}, {}] });
  state.survey = [a, b, c];
  undoPoint("stazione", state);
  assert.equal(state.traverse.legs.length, 1);
  assert.deepEqual(state.traverse.last, b);
  undoPoint("stazione", state);
  undoPoint("stazione", state);
  assert.equal(state.traverse.start, null);
  assert.equal(state.traverse.last, null);
  assert.equal(undoPoint("stazione", state), false);
});

test("il lato tratteggiato si disegna solo con un punto già fissato", () => {
  const engine = { settings: { altEgoHeight: 1.75 } } as unknown as Parameters<typeof aimingFor>[1];
  assert.equal(aimingFor("telemetro", engine, [], undefined, 0).drawing, false);
  assert.equal(aimingFor("telemetro", engine, [point(0, 0, 0)], undefined, 0).drawing, true);
  assert.equal(aimingFor("bussola", engine, [point(0, 0, 0)], undefined, 2.8).drawing, false);
  assert.equal(aimingFor("altego", engine, [], undefined, 0).every, 1.75);
});

test("WebGPU senza scheda, o solo in software, non si usa", () => {
  assert.ok(adapterFault(undefined, null));
  assert.ok(adapterFault({}, null));
  assert.ok(adapterFault({}, { info: { vendor: "google", architecture: "swiftshader", description: "" } }));
  assert.ok(adapterFault({}, { info: { vendor: "nvidia", architecture: "ampere", description: "", isFallbackAdapter: true } }));
  assert.equal(adapterFault({}, { info: { vendor: "nvidia", architecture: "ampere", description: "" } }), null);
});
