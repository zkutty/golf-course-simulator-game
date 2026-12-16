// Reuse Pixi's shader capability context. It belongs to Pixi and must stay alive.
// Unknown or privacy-masked drivers retain the normal hardware settings.
export function courseAntialias(getContext: () => WebGLRenderingContext | null): boolean {
  try {
    const gl = getContext();
    const info = gl?.getExtension("WEBGL_debug_renderer_info");
    if (!gl || !info) return true;
    const renderer: unknown = gl.getParameter(info.UNMASKED_RENDERER_WEBGL);
    return typeof renderer !== "string"
      || !/\b(?:SwiftShader|llvmpipe|softpipe|Microsoft Basic Render Driver|Software Rasterizer)\b/i.test(renderer);
  } catch {
    return true;
  }
}
