import type { Point3 } from "../core/measure.ts";
import type { Engine } from "../world/engine.ts";
import type { InstrumentState, ToolId } from "./instruments.ts";
import type { Building } from "./load.ts";

/** Tools that fix points one after the other: the side to the crosshair is drawn while aiming. */
const CHAINED = new Set<ToolId>(["telemetro", "rotella", "stazione", "sezione", "ipotesi", "volumetro"]);
/** Tools that question the building in sight. */
const OUTLINED = new Set<ToolId>(["mano", "telemetro", "volumetro", "altego", "clinometro", "laser", "termico", "scala"]);
const AT_THE_EYE = new Set<ToolId>(["binocolo", "monocolo", "fotocamera", "sestante"]);
export const atTheEye = (id: ToolId) => AT_THE_EYE.has(id);

/** The points on show for the tool in hand. With any other, the last survey stays in the world. */
export function pointsOf(id: ToolId, state: InstrumentState, heightAt: (x: number, z: number) => number): Point3[] {
  const grounded = (list: { x: number; z: number }[]) => list.map((p) => ({ x: p.x, y: heightAt(p.x, p.z), z: p.z }));
  if (id === "telemetro") return state.marks;
  if (id === "volumetro") return grounded(state.volumeDraft);
  if (id === "ipotesi") return grounded(state.hypothesisDraft);
  if (id === "sezione") return grounded(state.section);
  return state.survey;
}

export function aimingFor(id: ToolId, engine: Engine, points: Point3[], building: Building | undefined, declination: number) {
  // The volume tool draws an outline only once one has begun: on a building it reads the building.
  const drawing = CHAINED.has(id) && points.length > 0 && !(id === "volumetro" && building && points.length === 0);
  return { outline: OUTLINED.has(id), drawing, every: id === "altego" ? engine.settings.altEgoHeight : null, scoped: AT_THE_EYE.has(id), declination };
}

/** Takes back the last fixed point. False when there is none. */
export function undoPoint(id: ToolId, state: InstrumentState): boolean {
  if (id === "telemetro") {
    if (!state.marks.length) return false;
    state.marks = state.marks.slice(0, -1);
  } else if (id === "rotella") {
    if (!state.survey.length) return false;
    state.survey = state.survey.slice(0, -1);
  } else if (id === "volumetro") {
    if (!state.volumeDraft.length) return false;
    state.volumeDraft = state.volumeDraft.slice(0, -1);
  } else if (id === "ipotesi") {
    if (!state.hypothesisDraft.length) return false;
    state.hypothesisDraft = state.hypothesisDraft.slice(0, -1);
  } else if (id === "sezione") {
    if (!state.section.length) return false;
    state.section = state.section.slice(0, -1);
    state.survey = state.survey.slice(0, -1);
  } else if (id === "stazione") {
    const t = state.traverse;
    if (!t.start) return false;
    // The first shot fixes the start and has no side of its own.
    if (t.legs.length) t.legs.pop();
    else t.start = null;
    state.survey = state.survey.slice(0, -1);
    t.last = state.survey[state.survey.length - 1] ?? null;
  } else return false;
  return true;
}
