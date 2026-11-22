import { createRequire } from "node:module";
import * as PIXI from "pixi.js";
import { afterEach, describe, expect, it, vi } from "vitest";

const implementations = [
  ["esm", PIXI],
  ["cjs", createRequire(import.meta.url)("pixi.js") as typeof PIXI],
] as const;

afterEach(() => vi.restoreAllMocks());

for (const [format, pixi] of implementations) {
  describe(`installed Pixi ${format} shader ownership`, () => {
    it("detaches replaced texture sources when groups retire and preserves a live peer", () => {
      const shared = new pixi.TextureSource({ width: 2, height: 2 });
      const replacement = new pixi.TextureSource({ width: 2, height: 2 });
      const peer = new pixi.BindGroup();
      const onPeerChange = vi.spyOn(peer as unknown as { onResourceChange: (source: PIXI.TextureSource) => void }, "onResourceChange");
      peer.setResource(shared, 0);
      try {
        for (let load = 0; load < 12; load++) {
          const owner = new pixi.BindGroup({ uTexture: shared });
          try {
            expect(shared.listenerCount("change")).toBe(2);
            owner.setResource(replacement, 0);
            expect(owner.getResource(0)).toBe(replacement);
            expect(shared.listenerCount("change")).toBe(1);
            owner.setResource(shared, 0);
            expect(replacement.listenerCount("change")).toBe(0);
            owner.setResource(replacement, 0);
          } finally {
            owner.destroy();
            owner.destroy();
          }
          expect(replacement.listenerCount("change")).toBe(0);
          expect(shared.listenerCount("change")).toBe(1);
          shared.resize(3 + load, 2);
          expect(onPeerChange).toHaveBeenCalledTimes(load + 1);
          expect(peer.getResource(0)).toBe(shared);
        }
        expect(shared.destroyed).toBe(false);
        expect(replacement.destroyed).toBe(false);
      } finally {
        peer.destroy();
        shared.destroy();
        replacement.destroy();
      }
    });

    it("keeps one subscription while a source occupies multiple slots", () => {
      const source = new pixi.TextureSource({ width: 2, height: 2 });
      const replacement = new pixi.TextureSource({ width: 2, height: 2 });
      const group = new pixi.BindGroup({ first: source, second: source });
      try {
        expect(source.listenerCount("change")).toBe(1);
        group.setResource(replacement, 0);
        expect(source.listenerCount("change")).toBe(1);
        expect(replacement.listenerCount("change")).toBe(1);
        group.setResource(replacement, 1);
        expect(source.listenerCount("change")).toBe(0);
        expect(replacement.listenerCount("change")).toBe(1);
        group.setResource(replacement, 1);
        expect(replacement.listenerCount("change")).toBe(1);
        replacement.destroy();
        expect(group.getResource(0)).toBeNull();
        expect(group.getResource(1)).toBeNull();
        group.setResource(source, 1);
        expect(source.listenerCount("change")).toBe(1);
      } finally {
        group.destroy();
        expect(source.listenerCount("change")).toBe(0);
        source.destroy();
        if (!replacement.destroyed) replacement.destroy();
      }
    });

    it("retires the back-buffer shader even when back-buffer rendering is disabled", () => {
      vi.spyOn(pixi.DOMAdapter.get(), "createCanvas").mockReturnValue({
        getContext: () => null,
      } as unknown as ReturnType<ReturnType<typeof pixi.DOMAdapter.get>["createCanvas"]>);
      const white = pixi.Texture.WHITE.source;
      const baseline = white.listenerCount("change");
      const renderer = { context: { supports: { msaa: true } } } as unknown as PIXI.WebGLRenderer;
      const createOwner = () => {
        const system = new pixi.GlBackBufferSystem(renderer);
        system.init();
        return { system, shader: Reflect.get(system, "_bigTriangleShader") as PIXI.Shader };
      };
      for (let load = 0; load < 12; load++) {
        const owners = [createOwner(), createOwner()];
        const [retiring, peer] = load % 2 === 0 ? owners : [...owners].reverse();
        const program = retiring.shader.glProgram!;
        const peerProgram = peer.shader.glProgram!;
        const destroyProgram = vi.spyOn(program, "destroy");
        expect(white.listenerCount("change")).toBe(baseline + 2);
        try {
          expect(retiring.system.useBackBuffer).toBe(false);
          retiring.system.destroy();
          retiring.system.destroy();
          expect(destroyProgram).toHaveBeenCalledTimes(1);
          expect(retiring.shader.glProgram).toBeNull();
          expect(white.listenerCount("change")).toBe(baseline + 1);
          expect(peer.shader.glProgram).toBe(peerProgram);
          expect(typeof peerProgram.vertex).toBe("string");
          expect(peer.shader.resources.uTexture).toBe(white);
          expect(white.destroyed).toBe(false);
        } finally {
          for (const owner of owners) {
            owner.system.destroy();
            owner.shader.destroy(true);
          }
        }
        expect(white.listenerCount("change")).toBe(baseline);
      }
      // A partially constructed WebGL system has no shader to release.
      expect(() => new pixi.GlBackBufferSystem(renderer).destroy()).not.toThrow();
    });
  });
}
