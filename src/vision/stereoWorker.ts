import { stereoHeights, type StereoInput, type StereoResult } from "./stereo.ts";

export type StereoReply = { step?: string; share?: number; result?: StereoResult; error?: string };

self.onmessage = (event: MessageEvent<StereoInput>) => {
  const port = self as unknown as Worker;
  try {
    let last = 0;
    const result = stereoHeights(event.data, (step, share) => {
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
