import { antialiasForRenderer } from "@abyssal/shared";

export interface GraphicsProbe {
  renderer: string;
  majorPerformanceCaveat: boolean;
  antialias: boolean;
}

function readRenderer(gl: WebGLRenderingContext | WebGL2RenderingContext): string {
  const debug = gl.getExtension("WEBGL_debug_renderer_info");
  if (debug) return String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) ?? "");
  return String(gl.getParameter(gl.RENDERER) ?? "");
}

export function probeGraphics(): GraphicsProbe {
  const canvas = document.createElement("canvas");
  const strict =
    canvas.getContext("webgl2", { failIfMajorPerformanceCaveat: true, antialias: false }) ??
    canvas.getContext("webgl", { failIfMajorPerformanceCaveat: true, antialias: false });
  const majorPerformanceCaveat = strict == null;
  const gl =
    strict ??
    canvas.getContext("webgl2", { antialias: false }) ??
    canvas.getContext("webgl", { antialias: false });
  const renderer = gl ? readRenderer(gl) : "";
  gl?.getExtension("WEBGL_lose_context")?.loseContext();
  return {
    renderer,
    majorPerformanceCaveat,
    antialias: antialiasForRenderer(renderer, { majorPerformanceCaveat }),
  };
}
