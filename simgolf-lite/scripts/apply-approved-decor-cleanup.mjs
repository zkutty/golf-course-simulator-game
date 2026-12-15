// Replay the owner-approved M22 decor corrections against the exact keyed sprites.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { PNG } from "pngjs";

const approvalUrl = new URL("../art/placeables/approval-decor.json", import.meta.url);
const { cleanups } = JSON.parse(readFileSync(approvalUrl, "utf8"));
const approved = new Map(cleanups.map((item) => [item.frame, item]));
assert.equal(approved.size, cleanups.length, "duplicate approved decor cleanup");

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

// Sample the original alpha plane so a correction cannot expand its own selection.
function nearTransparentEdge(input, x, y) {
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      if (dx * dx + dy * dy > 5) continue;
      const sx = x + dx;
      const sy = y + dy;
      if (sx < 0 || sy < 0 || sx >= input.width || sy >= input.height) continue;
      if (input.data[4 * (sy * input.width + sx) + 3] < 12) return true;
    }
  }
  return false;
}

// Two exposed slat gaps on the reviewed 128 × 113 M22 bench sprite.
function inBenchOpening(x, y) {
  if (x < 35 || x > 109) return false;
  const row = y - 0.415 * x;
  return Math.abs(row - 2.9) <= 1.5 || Math.abs(row - 12.1) <= 1.5;
}

export function applyApprovedDecorCleanup(frame, input) {
  const spec = approved.get(frame);
  if (!spec) return input;

  assert.equal(input.width, spec.width, `${frame}: approved width changed`);
  assert.equal(input.height, spec.height, `${frame}: approved height changed`);
  assert.equal(sha256(PNG.sync.write(input)), spec.sourceSha256, `${frame}: reviewed source changed`);

  const result = new PNG({ width: input.width, height: input.height });
  input.data.copy(result.data);
  for (let y = 0; y < input.height; y++) {
    for (let x = 0; x < input.width; x++) {
      const offset = 4 * (y * input.width + x);
      const [red, green, blue, alpha] = input.data.subarray(offset, offset + 4);
      const excess = Math.min(red, blue) - green;
      if (alpha < 16 || excess < 30 || Math.abs(red - blue) > 80) continue;

      const benchOpening = spec.kind === "bench" && inBenchOpening(x, y);
      // The right rear rail is open in the source. Its correction stays clear
      // of the tinted windshield and platform on the left.
      const cartRail = spec.kind === "parked_cart" && x >= 62 && y >= 38 && y <= 58 && excess >= 42;
      if (!benchOpening && !cartRail && (alpha >= 245 || !nearTransparentEdge(input, x, y))) continue;

      // Preserve green, red/blue balance and coverage except in the bench gaps.
      const spill = excess - 8;
      result.data[offset] = red - spill;
      result.data[offset + 2] = blue - spill;
      if (benchOpening) {
        const spillFraction = Math.max(0, Math.min(0.95, (excess - 28) / 80));
        result.data[offset + 3] = Math.round(alpha * (1 - spillFraction));
      }
    }
  }
  assert.equal(sha256(PNG.sync.write(result)), spec.approvedSha256, `${frame}: approved pixels changed`);
  return result;
}
