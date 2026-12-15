// Reproduce the reviewed tier silhouettes and keyed edge repairs from the M22 sheet.
// Each donor is the original cleaned frame, independent of generation order.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { PNG } from "pngjs";

const approval = JSON.parse(readFileSync(new URL("../art/placeables/approval-facilities.json", import.meta.url), "utf8"));
const hash = (image) => createHash("sha256").update(PNG.sync.write(image)).digest("hex");
const clamp = (value) => Math.min(255, Math.max(0, Math.round(value)));
const rgba = (image, x, y) => image.data.subarray((image.width * y + x) * 4, (image.width * y + x + 1) * 4);

function tone(color, multiplier) {
  return color.map((channel) => clamp(channel * multiplier));
}

function averageColor(image, x, y) {
  const total = [0, 0, 0];
  let n = 0;
  for (let v = y - 1; v <= y + 1; v++) for (let u = x - 1; u <= x + 1; u++) {
    const pixel = rgba(image, u, v);
    if (pixel[3] < 245) continue;
    n++;
    for (let c = 0; c < 3; c++) total[c] += pixel[c];
  }
  assert(n > 0, `missing color donor ${x},${y}`);
  return total.map((channel) => channel / n);
}

function nearTransparent(source, x, y) {
  for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
    if (dx * dx + dy * dy > 10) continue;
    const sx = x + dx;
    const sy = y + dy;
    if (sx < 0 || sy < 0 || sx >= source.width || sy >= source.height) continue;
    if (rgba(source, sx, sy)[3] <= 16) return true;
  }
  return false;
}

function insideResidualMask(subject, x, y) {
  if (subject === 'snack_bar') return x >= 42 && x <= 61 && y >= 88 && y <= 111;
  if (subject === 'ornamental_feature') return (x >= 26 && x <= 92 && y <= 69)
    || (x <= 21 && y >= 74 && y <= 92);
  return false;
}

function insideMaterialRepair(subject, x, y) {
  if (subject === 'snack_bar') return x >= 46 && x <= 58 && y >= 93 && y <= 106;
  if (subject === 'ornamental_feature') return x >= 34 && x <= 84 && y >= 10 && y <= 68;
  return false;
}

function correctMaterial(subject, x, y, [red, green, blue, alpha]) {
  if (alpha < 10 || !insideMaterialRepair(subject, x, y)) return null;
  if (subject === 'ornamental_feature') {
    // Let the water stay strongly blue, while moving violet highlights back toward cool cyan.
    if (red < green * 0.88 || blue < green + 7) return null;
    return [clamp(red * 0.88), clamp(green + Math.min(14, (blue - green) * 0.55)), blue, alpha];
  }
  if (red < green * 1.19 || blue < green * 0.76 || blue > green * 1.34) return null;
  // Red-biased spill in these tiny authored regions survived the original
  // red-and-blue predicate. Recover the local amber wood tone.
  const correctedGreen = clamp(green + (red - green) * 0.33);
  return [red, correctedGreen,
    Math.min(blue, clamp(correctedGreen * 0.78)), alpha];
}

function removeEdgeSpill(image, subject) {
  const result = PNG.sync.read(PNG.sync.write(image));
  let changed = 0;
  let localizedPixelsChanged = 0;
  let materialPixelsChanged = 0;
  let alphaPixelsChanged = 0;
  for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
    const [red, green, blue, alpha] = rgba(image, x, y);
    const excess = Math.min(red, blue) - green;
    if (alpha < 10) continue;
    const inMask = insideResidualMask(subject, x, y) && excess >= 7;
    const repairedEdge = excess >= 18 && Math.abs(red - blue) <= 105 && nearTransparent(image, x, y);
    if (!inMask && !repairedEdge) continue;
    const delta = excess - (inMask ? 1 : 5);
    const next = rgba(result, x, y);
    next.set([red - delta, green, blue - delta, alpha]);
    if (next[3] !== alpha) alphaPixelsChanged++;
    if (inMask && !repairedEdge) localizedPixelsChanged++;
    changed++;
  }
  for (let y = 0; y < result.height; y++) for (let x = 0; x < result.width; x++) {
    const pixel = rgba(result, x, y);
    const adjusted = correctMaterial(subject, x, y, pixel);
    if (!adjusted) continue;
    pixel.set(adjusted);
    materialPixelsChanged++;
  }
  assert.equal(alphaPixelsChanged, 0);
  return { target: result, changed, localizedPixelsChanged, materialPixelsChanged };
}

function donorRegion(image, { x, y, width, height }) {
  const luminance = new Float64Array(width * height);
  for (let dy = 0; dy < height; dy++) for (let dx = 0; dx < width; dx++) {
    const [r, g, b, a] = rgba(image, x + dx, y + dy);
    assert(a >= 243, `texture donor contains transparency at ${x + dx},${y + dy}`);
    luminance[dy * width + dx] = r * 0.24 + g * 0.65 + b * 0.11;
  }
  const average = luminance.reduce((sum, value) => sum + value, 0) / luminance.length;
  return { luminance, average, width, height };
}

function sampleGrain(material, x, y) {
  const grain = material.luminance[(y % material.height) * material.width + (x % material.width)];
  return Math.max(0.68, Math.min(1.23, 0.99 + (grain - material.average) / 92));
}

function authoredTexture(sources, theme) {
  const carts = sources.get(`${theme}_cart_rental_t1`);
  const shop = sources.get(`${theme}_pro_shop_t1`);
  const painted = {
    shingle: donorRegion(carts, { x: 75, y: 32, width: 22, height: 13 }),
    grain: donorRegion(shop, { x: 146, y: 93, width: 10, height: 19 }),
    glazing: donorRegion(shop, { x: 158, y: 92, width: 13, height: 14 }),
    detail: donorRegion(shop, { x: 143, y: 89, width: 11, height: 16 }),
  };
  return painted;
}

function paint(image, corners, color, materials, texture = 'detail') {
  const xMin = Math.min(...corners.map(([x]) => x));
  const xMax = Math.max(...corners.map(([x]) => x));
  const yMin = Math.min(...corners.map(([, y]) => y));
  const yMax = Math.max(...corners.map(([, y]) => y));
  for (let y = yMin; y <= yMax; y++) for (let x = xMin; x <= xMax; x++) {
    const sides = corners.map(([ax, ay], i) => {
      const [bx, by] = corners[(i + 1) % corners.length];
      return (bx - ax) * (y - ay) - (by - ay) * (x - ax);
    });
    if (sides.some((v) => v < 0) && sides.some((v) => v > 0)) continue;
    const distance = sides.reduce((nearest, signed, i) => {
      const [ax, ay] = corners[i];
      const [bx, by] = corners[(i + 1) % corners.length];
      return Math.min(nearest, Math.abs(signed) / Math.max(1, Math.hypot(bx - ax, by - ay)));
    }, Infinity);
    const nx = x - xMin;
    const ny = y - yMin;
    const grain = sampleGrain(materials[texture], nx, ny);
    const seam = texture === 'shingle' && (ny - Math.floor(nx * 0.29) + 120) % 5 === 0 ? 0.85 : 1;
    const rim = distance < 0.76 ? (texture === 'glazing' ? 0.77 : 0.81) : 1;
    const shade = texture === 'glazing' ? (ny < (yMax - yMin) / 4 ? 1.04 : 0.89) : 1;
    rgba(image, x, y).set([...tone(color, grain * seam * rim * shade), 255]);
  }
}

function dormer(image, x, y, width, height, wood, roof, glassColor, materials) {
  const points = (coords) => coords.map(([dx, dy]) => [x + dx, y + dy]);
  const depth = Math.round(width / 3);
  const pitch = Math.round(width / 2);
  const inset = Math.max(3, Math.round(width / 5));
  const face = [[0, 0], [width, 4], [width, -height + 3], [pitch, -height - 7], [0, -height]];
  paint(image, points([[width, 4], [width + depth, -1], [width + depth, -height - 4], [width, -height + 3]]), tone(wood, 0.7), materials, 'grain');
  paint(image, points(face), tone(wood, 1.10), materials, 'grain');
  paint(image, points([[pitch, -height - 7], [pitch + depth, -height - 13], [width + depth + 1, -height - 4], [width + 1, -height + 4]]), roof, materials, 'shingle');
  paint(image, points([[-1, -height + 1], [pitch, -height - 8], [pitch + depth, -height - 14], [depth - 2, -height - 6]]), tone(roof, 1.24), materials, 'shingle');
  const sill = [[inset, -2], [width - inset, 1], [width - inset, -height + 6], [inset, -height + 3]];
  paint(image, points(sill), [40, 45, 39], materials);
  const glass = [[inset + 1, -4], [width - inset - 1, -1], [width - inset - 1, -height + 7], [inset + 1, -height + 4]];
  paint(image, points(glass), glassColor, materials, 'glazing');
  if (width >= 33) {
    paint(image, points([[pitch - 1, -3], [pitch + 1, -3], [pitch + 1, -height + 6], [pitch - 1, -height + 6]]), tone(wood, 1.17), materials);
  }
}

function roofMonitor(image, x, y, width, height, wood, roof, glassColor, materials) {
  const rise = Math.round(width * 0.29);
  const depth = Math.round(width / 3);
  const points = (coords) => coords.map(([dx, dy]) => [x + dx, y + dy]);
  paint(image, points([[0, 0], [width, rise], [width, rise - height], [0, -height]]), tone(wood, 1.09), materials, 'grain');
  paint(image, points([[width, rise], [width + depth, rise - 7], [width + depth, rise - 7 - height], [width, rise - height]]), tone(wood, 0.72), materials, 'grain');
  paint(image, points([[-2, -height], [width, rise - height], [width + depth + 2, rise - height - 7], [depth, -height - 8]]), tone(roof, 1.21), materials, 'shingle');
  const bays = Math.max(2, Math.floor(width / 12));
  const baySpan = Math.floor((width - 6) / bays);
  for (let bay = 0; bay < bays; bay++) {
    const offset = 3 + bay * baySpan;
    const glassWidth = baySpan - 3;
    const slope = Math.round(offset * 0.29);
    paint(image, points([[offset, slope - 2], [offset + glassWidth, slope], [offset + glassWidth, slope - height + 3], [offset, slope - height + 1]]), [39, 46, 45], materials);
    paint(image, points([[offset + 1, slope - 3], [offset + glassWidth - 1, slope - 1], [offset + glassWidth - 1, slope - height + 4], [offset + 1, slope - height + 2]]), glassColor, materials, 'glazing');
  }
}

function shape(image, type, tier, theme, materials) {
  const glazing = { parkland: [104, 144, 126], links: [121, 151, 157], desert: [99, 125, 116] }[theme];
  const trim = { parkland: [132, 108, 75], links: [125, 132, 126], desert: [155, 117, 74] }[theme];
  const roofColor = { parkland: [53, 83, 66], links: [57, 75, 82], desert: [117, 80, 53] }[theme];
  if (type === 'pro_shop') {
    if (theme === 'parkland') {
      if (tier === 2) dormer(image, 109, 56, 38, 24, trim, roofColor, glazing, materials);
      else {
        dormer(image, 94, 53, 33, 24, trim, roofColor, glazing, materials);
        dormer(image, 134, 63, 36, 26, trim, roofColor, glazing, materials);
      }
    } else if (theme === 'links') {
      roofMonitor(image, tier === 2 ? 107 : 84, tier === 2 ? 54 : 48,
        tier === 2 ? 37 : 68, tier === 2 ? 19 : 26, trim, roofColor, glazing, materials);
    } else {
      roofMonitor(image, tier === 2 ? 105 : 91, tier === 2 ? 55 : 53,
        tier === 2 ? 44 : 67, tier === 2 ? 15 : 22, trim, roofColor, glazing, materials);
      if (tier === 3) roofMonitor(image, 111, 36, 28, 13, trim, roofColor, glazing, materials);
    }
    return 81;
  }
  if (type === 'snack_bar') {
    const wood = averageColor(image, 144, 69);
    if (theme === 'links') dormer(image, tier === 2 ? 87 : 77, tier === 2 ? 42 : 44,
      tier === 2 ? 36 : 59, tier === 2 ? 19 : 26, trim, roofColor, glazing, materials);
    else roofMonitor(image, tier === 2 ? 82 : 72, tier === 2 ? 39 : 41,
      tier === 2 ? 40 : 63, tier === 2 ? 20 : 28, theme === 'parkland' ? wood : trim, roofColor, glazing, materials);
    return 64;
  }
  if (theme === 'desert' && tier === 3) {
    roofMonitor(image, 46, 39, 37, 18, trim, roofColor, glazing, materials);
    roofMonitor(image, 92, 52, 49, 24, trim, roofColor, glazing, materials);
  } else if (theme === 'links' && tier === 3) {
    dormer(image, 46, 40, 37, 22, trim, roofColor, glazing, materials);
    dormer(image, 93, 55, 44, 24, trim, roofColor, glazing, materials);
  } else {
    roofMonitor(image, tier === 2 ? 60 : 49, tier === 2 ? 45 : 43,
      tier === 2 ? 42 : 77, tier === 2 ? 19 : 26, trim, roofColor, glazing, materials);
  }
  return 79;
}

function patchTier(tierSource, tierOne, type, tier, theme, materials) {
  const before = PNG.sync.write(tierSource);
  const target = PNG.sync.read(before);
  let replaced = 0;
  for (let y = 0; y < 29; y++) for (let x = 0; x < 45; x++) {
    const original = rgba(target, x, y);
    if (original[0] !== 232 || original[1] !== 193 || original[2] !== 90 || original[3] !== 255) continue;
    original.set(rgba(tierOne, x, y));
    replaced++;
  }
  assert(replaced > 0, 'no brass marker pixels found');
  const bottomOfEdit = shape(target, type, tier, theme, materials);
  let changedPixels = 0;
  for (let y = 0; y < target.height; y++) for (let x = 0; x < target.width; x++) {
    if (!rgba(tierSource, x, y).equals(rgba(target, x, y))) {
      assert(y < bottomOfEdit && x > 0 && x < target.width - 1 && y > 0);
      changedPixels++;
    }
  }
  return { target, removedBrassPixels: replaced, changedPixels, bottomOfEdit };
}

export function applyApprovedFacilities(sources) {
  const approved = new Map(sources);
  const seen = new Set();
  for (const { frame, sourceSha256, approvedSha256 } of approval.cleanups) {
    const match = /^(parkland|links|desert)_(?:(pro_shop|cart_rental|snack_bar)_t([123])|ornamental_feature)$/.exec(frame);
    assert(match && !seen.has(frame), `Unrecognized or duplicate facility approval: ${frame}`);
    seen.add(frame);
    const [, theme, kind = "ornamental_feature", tier] = match;
    const source = sources.get(frame);
    assert.equal(hash(source), sourceSha256, `${frame}: reviewed source changed`);
    const image = Number(tier) > 1
      ? patchTier(source, sources.get(`${theme}_${kind}_t1`), kind, Number(tier), theme, authoredTexture(sources, theme)).target
      : source;
    const { target } = removeEdgeSpill(image, kind);
    assert.equal(hash(target), approvedSha256, `${frame}: approved pixels changed`);
    approved.set(frame, target);
  }
  assert.equal(seen.size, 30, "Incomplete facility approvals");
  return approved;
}
