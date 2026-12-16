import { describe, expect, it, vi } from "vitest";
import { courseAntialias } from "./courseAntialias";

function context(renderer: unknown, exposed = true) {
  const getParameter = vi.fn(() => renderer);
  const getExtension = vi.fn((name: string) => exposed && name === "WEBGL_debug_renderer_info"
    ? { UNMASKED_RENDERER_WEBGL: 37446 } : null);
  return { getParameter, getExtension } as unknown as WebGLRenderingContext;
}

describe("course WebGL antialiasing", () => {
  it.each([
    "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (LLVM 10.0.0) (0x0000C0DE)), SwiftShader driver)",
    "llvmpipe (LLVM 17.0.6, 256 bits)", "softpipe", "Microsoft Basic Render Driver", "Software Rasterizer",
  ])("avoids multisampling on %s", (name) => {
    const gl = context(name);
    expect(courseAntialias(() => gl)).toBe(false);
    expect(gl.getParameter).toHaveBeenCalledWith(37446);
  });
  it.each(["ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)",
    "ANGLE (Intel, Intel(R) UHD Graphics 630 Direct3D11 vs_5_0 ps_5_0, D3D11)",
    "Mesa AMD Radeon Graphics", "NVIDIA GeForce RTX 4060", "WebKit WebGL", "SwiftShaderX", "", null,
  ])("keeps multisampling for hardware and unknown renderer %s", (name) => {
    expect(courseAntialias(() => context(name))).toBe(true);
  });
  it("preserves the default when identification is unavailable or blocked", () => {
    const gl = context("SwiftShader", false);
    expect(courseAntialias(() => gl)).toBe(true);
    expect(gl.getParameter).not.toHaveBeenCalled();
    expect(courseAntialias(() => null)).toBe(true);
    expect(courseAntialias(() => { throw new Error("unavailable"); })).toBe(true);
  });
});
