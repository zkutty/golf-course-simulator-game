import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

export async function placeableArtInputHashes(root: string): Promise<Record<string, string>> {
  const paths = [
    "art/placeables/approval-port.json",
    "art/placeables/approval-decor.json",
    "art/placeables/approval-facilities.json",
    "art/placeables/inventory.json",
    "public/atlases/biomes/manifest.json",
  ];
  return Object.fromEntries(await Promise.all(paths.map(async (path) => [
    path, createHash("sha256").update(await readFile(resolve(root, path))).digest("hex"),
  ])));
}
