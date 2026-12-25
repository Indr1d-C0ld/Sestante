import { layOnRoofs, type Footprint } from "./analyze.ts";
import { stereoHeights, type StereoInput, type StereoResult } from "./stereo.ts";

/** Plates without a single geometry: where the map lies on the roofs of each. */
export type RoofsInput = { plates: { rgba: Uint8ClampedArray; w: number; h: number }[]; footprints: Footprint[]; mpp: number };
export type StereoAsk = { stereo: StereoInput } | { roofs: RoofsInput };
export type StereoReply<T = StereoResult | { x: number; z: number }[]> = { step?: string; share?: number; result?: T; error?: string };

self.onmessage = (event: MessageEvent<StereoAsk>) => {
  const port = self as unknown as Worker;
  try {
    const ask = event.data;
    if ("roofs" in ask) {
      const { plates, footprints, mpp } = ask.roofs;
      port.postMessage({ result: plates.map((row) => layOnRoofs(row.rgba, row.w, row.h, footprints, mpp)) } satisfies StereoReply);
      return;
    }
    let last = 0;
    const result = stereoHeights(ask.stereo, (step, share) => {
      // A message for every roof would only slow the count down.
      if (Date.now() - last < 120 && share < 1) return;
      last = Date.now();
      port.postMessage({ step, share } satisfies StereoReply);
    });
    port.postMessage({ result } satisfies StereoReply);
  } catch (error) {
    port.postMessage({ error: String(error) } satisfies StereoReply);
  }
};
