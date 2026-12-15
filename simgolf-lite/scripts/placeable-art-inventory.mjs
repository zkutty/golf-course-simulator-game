// Run from simgolf-lite with --check to verify, or without it to regenerate.
import { build } from "vite";

const args = process.argv.slice(2);
if (args.length && (args.length !== 1 || args[0] !== "--check")) {
  throw new Error("Usage: node scripts/placeable-art-inventory.mjs [--check]");
}

await build({
  configFile: "vite.biome-audit.config.ts",
  build: {
    ssr: "src/game/testing/placeableArtInventoryCli.ts",
    outDir: "biome-audit-dist",
    emptyOutDir: true,
    minify: false,
  },
});
await import("../biome-audit-dist/placeableArtInventoryCli.js");
