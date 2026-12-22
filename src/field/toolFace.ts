import type { Face } from "../world/hands.ts";
import { localPressure, type Ctx, type Reading, type ToolDef, type ToolId } from "./instruments.ts";

/** Their own screen tells about the target: the card beside the crosshair would say it twice. */
export const TELLS_TARGET = new Set<ToolId>(["telemetro", "volumetro", "altego", "laser", "stazione", "rotella"]);

/** What the instrument in hand shows: the numbers of its card, and the position of its needles. */
export function faceOf(ctx: Ctx, def: ToolDef, reading: Reading): Face {
  const face: Face = { title: def.name, rows: reading.rows, ...(reading.big ? { big: reading.big } : {}) };
  const { engine, snap, state } = ctx;
  if (def.id === "bussola" || def.id === "geologo") face.dial = { kind: "bussola" };
  else if (def.id === "astrolabio") face.dial = { kind: "astrolabio" };
  else if (def.id === "orologio") {
    const part = (key: "hour" | "minute" | "second") => Number(engine.clock.civil({ [key]: "numeric", hourCycle: "h23" } as Intl.DateTimeFormatOptions));
    face.dial = { kind: "orologio" };
    face.time = [part("hour"), part("minute"), part("second")];
  } else if (def.id === "altimetro") {
    const center = Math.round(snap.y / 50) * 50;
    face.dial = { kind: "scala", min: center - 100, max: center + 100, step: 50, label: "ALTIMETRO", unit: "metri" };
    face.value = snap.y;
  } else if (def.id === "barometro") {
    face.dial = { kind: "scala", min: 960, max: 1050, step: 15, label: "BAROMETRO", unit: "hPa", marker: state.qnhRef };
    face.value = localPressure(ctx);
  }
  return face;
}
