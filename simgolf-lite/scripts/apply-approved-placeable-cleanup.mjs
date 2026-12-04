// Replays only pixel-identical owner approvals carried onto current main.
// Hash guards prevent old masks from silently editing newer source art.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { PNG } from "pngjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const approval = JSON.parse(readFileSync(path.join(root, "art/placeables/approval-port.json"), "utf8"));
const approved = new Map(approval.cleanups.map((item) => [item.frame, item]));
assert.equal(approved.size, approval.cleanups.length, "duplicate approved cleanup");
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");

export function applyApprovedPlaceableCleanup(frame, png) {
  const spec = approved.get(frame);
  if (!spec) return png;
  assert.equal(png.width, spec.width, `${frame}: approved width changed`);
  assert.equal(png.height, spec.height, `${frame}: approved height changed`);
  assert.equal(hash(PNG.sync.write(png)), spec.sourceSha256, `${frame}: regenerated source changed`);
  let removedPixels = 0;
  const masks = spec.masks ?? [{ x0: 0, y0: 0, x1: png.width - 1, y1: spec.clearBeforeY - 1 }];
  for (const mask of masks) for (let y = mask.y0; y <= mask.y1; y++) for (let x = mask.x0; x <= mask.x1; x++) {
    const offset = (y * png.width + x) * 4;
    if (png.data[offset + 3] > 0) removedPixels++;
    png.data.fill(0, offset, offset + 4);
  }
  assert.equal(removedPixels, spec.removedPixels, `${frame}: approved fragment count changed`);
  assert.equal(hash(PNG.sync.write(png)), spec.approvedSha256, `${frame}: approved pixels changed`);
  return png;
}
