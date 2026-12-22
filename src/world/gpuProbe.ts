// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

export type GpuVerdict = { ok: boolean; reason: string | null };

const SOFTWARE = /swiftshader|llvmpipe|software/i;
let asked: Promise<GpuVerdict> | null = null;
let known: GpuVerdict | null = null;

/** Why this adapter will not do, or null. A software one is slower than WebGL2 on the real card, and here it drew black. */
export function adapterFault(gpu: unknown, adapter: Any): string | null {
  if (!gpu) return "il browser non offre WebGPU";
  if (!adapter) return "nessuna scheda grafica per WebGPU";
  const info = adapter.info ?? {};
  return info.isFallbackAdapter || SOFTWARE.test(`${info.vendor} ${info.architecture} ${info.description}`) ? "WebGPU solo in software" : null;
}

/**
 * Paints a small canvas and reads it back as the page would show it. Chromium 156 on Linux with an NVIDIA card was
 * seen to draw every frame rightly in memory and show an empty canvas, with no error at all: the world was black.
 * Only a wholly empty canvas fails: browsers that blur what pages read back, for privacy, still pass.
 */
async function shown(adapter: Any, gpu: Any): Promise<boolean> {
  const device = await adapter.requestDevice();
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 8;
    const context = canvas.getContext("webgpu") as Any;
    context.configure({ device, format: gpu.getPreferredCanvasFormat(), alphaMode: "opaque" });
    const flat = document.createElement("canvas");
    flat.width = flat.height = 8;
    const pen = flat.getContext("2d", { willReadFrequently: true })!;
    // A second try: the first frame of a canvas may come late on a busy machine.
    for (let i = 0; i < 2; i++) {
      const commands = device.createCommandEncoder();
      commands.beginRenderPass({ colorAttachments: [{ view: context.getCurrentTexture().createView(), clearValue: [1, 0.5, 0, 1], loadOp: "clear", storeOp: "store" }] }).end();
      device.queue.submit([commands.finish()]);
      pen.drawImage(canvas, 0, 0);
      if (pen.getImageData(0, 0, 8, 8).data.some((v) => v > 0)) return true;
      await device.queue.onSubmittedWorkDone();
    }
    return false;
  } finally {
    device.destroy();
  }
}

/** Whether WebGPU can draw the field here: a real graphics card, and a canvas that shows what was drawn. Asked once. */
export function probeGpu(): Promise<GpuVerdict> {
  asked ??= (async () => {
    let reason: string | null;
    try {
      const gpu = (navigator as Any).gpu;
      const adapter = gpu ? await gpu.requestAdapter({ powerPreference: "high-performance" }) : null;
      reason = adapterFault(gpu, adapter) ?? ((await shown(adapter, gpu)) ? null : "il browser disegna con WebGPU ma mostra una tela vuota");
    } catch {
      reason = "WebGPU non avviato";
    }
    return (known = { ok: reason === null, reason });
  })();
  return asked;
}

/** The answer of probeGpu, or null before it was given. */
export const gpuVerdict = () => known;
