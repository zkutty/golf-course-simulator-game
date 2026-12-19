import * as PIXI from "pixi.js";
import { TILE_W } from "../../../game/render/iso";

// Dimensions are in tile space. The origin is halfway between the axles,
// on the ground. Local +x points through the grille.
const fleet = [
  { kind: "pickup", color: 0x9b4733, roof: 0xcdae78, length: 1.055, width: .462 },
  { kind: "sedan", color: 0xdac8a2, roof: 0xdac8a2, length: 1.01, width: .456 },
  { kind: "mini", color: 0x44694f, roof: 0xe2d4b6, length: .857, width: .423 },
  { kind: "wagon", color: 0x627f91, roof: 0x7892a1, length: 1.037, width: .458 },
  { kind: "mini", color: 0xb88538, roof: 0xf0dbad, length: .89, width: .43 },
  { kind: "wagon", color: 0x8c3d2b, roof: 0x9f5037, length: 1.02, width: .456 },
] as const;
type Car = typeof fleet[number];
type Vertex = [number, number, number];
type Paint = number | "tail" | "left" | "right";

function styleAt(index: number): Car {
  return fleet[(index % fleet.length + fleet.length) % fleet.length];
}

export function parkingCarLength(index: number): number {
  return styleAt(index).length;
}

interface Face {
  points: Vertex[];
  paint: Paint;
  normalX: number;
  normalY: number;
  pivotY: number;
  spoke: number;
}

const chrome = 0xbfbaa6, rim = 0xe2cea0, dark = 0x322d29;
const channel = (n: number) => Math.min(255, Math.round(n));
function shade(c: number, light: number) {
  return channel((c >> 16) * light) << 16 | channel((c >> 8 & 255) * light) << 8 | channel((c & 255) * light);
}

// Assemble once for each of the six styles. Faces are convex, in local
// coordinates, with a separate pivot for each steerable front wheel.
function buildModel(car: Car) {
  const { kind, color, roof, length, width } = car;
  const truck = kind === "pickup", mini = kind === "mini", wagon = kind === "wagon";
  const faces: Face[] = [];
  let pivotY = 0;
  function face(points: Vertex[], paint: Paint, normalX = 0, normalY = 0, spoke = -1) {
    faces.push({ points, paint, normalX, normalY, pivotY, spoke });
  }
  function sides(a: Vertex[], b: Vertex[], paint: number) {
    for (let i = 0; i < a.length; i++) {
      const j = (i + 1) % a.length;
      const dx = a[j][0] - a[i][0], dy = a[j][1] - a[i][1];
      const norm = Math.hypot(dx, dy) || 1;
      face([a[i], a[j], b[j], b[i]], paint, dy / norm, -dx / norm);
    }
  }
  function loop(x0: number, x1: number, y: number, z: number, bevel = .03): Vertex[] {
    return [[x0 + bevel, -y, z], [x1 - bevel, -y, z], [x1, -y + bevel, z], [x1, y - bevel, z],
      [x1 - bevel, y, z], [x0 + bevel, y, z], [x0, y - bevel, z], [x0, -y + bevel, z]];
  }
  function hull(rings: Vertex[][], paints: number[], top: number) {
    for (let i = 1; i < rings.length; i++) sides(rings[i - 1], rings[i], paints[i - 1]);
    face(rings[rings.length - 1], top);
  }
  function box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, paint: number, top: number) {
    const layer = (z: number): Vertex[] => [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]];
    hull([layer(z0), layer(z1)], [paint], top);
  }

  const l = length / 2, h = width / 2, axle = length * .308;
  const base = truck ? .236 : mini ? .201 : .207;
  box(-l + .04, l - .04, -h + .026, h - .026, .063, .127, 0x211f1e, 0x211f1e);
  hull([loop(-l + .02, l - .01, h - .018, .084), loop(-l, l, h, .124, .048),
    loop(-l, l, h, .181, .048), loop(-l + .018, l - .017, h - .012, base, .046)],
    [shade(color, .59), color, shade(color, 1.07)], shade(color, 1.22));

  // Cabin profile, inset glass and painted window pillars.
  const back = truck ? -.035 : wagon ? -.447 : mini ? -.363 : -.324;
  const front = truck ? .306 : mini ? .226 : .259;
  const up = truck ? .393 : mini ? .365 : wagon ? .371 : .349;
  const rearRoof = back + (wagon ? .048 : mini ? .073 : truck ? .02 : .121);
  const frontRoof = front - (truck ? .075 : mini ? .074 : .108);
  const sill = h - .018, eave = h - .052;
  hull([loop(back, front, sill, base, .029), loop(rearRoof, frontRoof, eave, up - .021, .038)],
    [color], shade(roof, 1.09));
  hull([loop(rearRoof - .009, frontRoof + .008, eave + .013, up - .029, .035),
    loop(rearRoof - .006, frontRoof + .006, eave + .009, up - .009, .034),
    loop(rearRoof + .017, frontRoof - .015, eave - .017, up, .047)],
    [shade(roof, .9), shade(roof, 1.23)], shade(roof, 1.12));
  const panes = truck ? [[.115, .82]] : wagon ? [[.055, .332], [.369, .61], [.652, .934]] : [[.087, .437], [.49, .903]];
  for (const side of [-1, 1]) {
    const point = (s: number, t: number): Vertex => [
      (1 - t) * (back + (front - back) * s) + t * (rearRoof + (frontRoof - rearRoof) * s),
      side * (sill + (eave - sill) * t + .0028), base + (up - .021 - base) * t,
    ];
    const pane = (a: number, b: number, f: number, t: number, c: number) =>
      face([point(a, f), point(b, f), point(b, t), point(a, t)], c);
    const fade = side < 0 ? .79 : 1.19;
    for (const [a, b] of panes) {
      pane(a, b, .064, .956, 0x272822);
      pane(a + .015, b - .018, .142, .873, shade(0x354b50, fade));
      pane(a + .024, b - .025, .64, .854, shade(0x6b8585, fade));
      pane(a + .037, a + .061, .197, .82, 0x98a8a1);
    }
    const y = side * (h + .002);
    const detail = (x0: number, x1: number, z0: number, z1: number, c: number) =>
      face([[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], c);
    detail(-l + .053, l - .055, .119, .13, 0x3b352d);
    detail(-l + .061, l - .061, .13, .14, chrome);
    if (wagon) {
      detail(-l + .068, l - .069, .141, .188, 0xd2ac72);
      detail(-l + .062, l - .072, .146, .181, 0x875330);
      detail(-l + .058, l - .074, .168, .175, 0xb77b43);
    }
    for (const q of truck ? [back + .04] : [back + .03, .012]) {
      detail(q, q + .011, .14, .18, shade(color, .51));
      detail(q + .02, q + .079, .168, .181, rim);
    }
    box(front - .057, front + .006, side * h - .023, side * h + .023, base + .016, base + .043, dark, shade(color, 1.16));
  }
  for (const sign of [-1, 1]) {
    const x0 = sign === 1 ? front : back, x1 = sign === 1 ? frontRoof : rearRoof;
    const win = (s: number, t: number): Vertex => [x0 + (x1 - x0) * t + .003 * sign,
      s * (sill - .041 + (eave - sill - .012) * t), base + (up - .021 - base) * t];
    const strip = (a: number, b: number, f: number, t: number, c: number) =>
      face([win(a, f), win(b, f), win(b, t), win(a, t)], c);
    strip(-1, 1, .055, .948, 0x222b2a);
    strip(-.93, .93, .13, .891, 0x3a535a);
    strip(-.91, .91, .624, .88, 0x667f83);
    strip(-.77, -.6, .162, .849, 0x849491);
    if (sign === 1) {
      strip(-.53, -.48, .24, .84, 0x5c787a);
      strip(-.74, .44, .188, .224, 0x262e2d);
    }
  }

  if (truck) {
    box(-l + .032, back - .008, -h + .031, h - .031, base, base + .004, 0x483328, 0x45372b);
    for (let j = -3; j <= 3; j++) {
      box(-l + .051, back - .015, j * .049 - .014, j * .049 + .014, base + .004, base + .009, 0x745539, 0x775c43);
    }
    for (const s of [-1, 1]) box(-l + .032, back, s * (h - .03) - .016, s * (h - .03) + .016,
      base, base + .029, color, shade(color, 1.37));
  }
  if (wagon) {
    for (const s of [-1, 1]) box(rearRoof + .056, frontRoof - .058, s * .124 - .011, s * .124 + .011,
      up, up + .014, 0x434037, chrome);
    for (const x of [rearRoof + .108, frontRoof - .114]) box(x, x + .016, -.139, .139, up + .008, up + .023, dark, 0x918976);
  }
  for (const s of [-1, 1]) {
    const x = s * l;
    box(x - .018, x + .018, -h + .027, h - .027, .092, .124, 0x777370, 0xe5d4ac);
    const end = (y0: number, y1: number, z0: number, z1: number, c: Paint) => {
      const u = x + .003 * s;
      face([[u, y0, z0], [u, y1, z0], [u, y1, z1], [u, y0, z1]], c);
    };
    end(-.095, .095, .128, .182, s > 0 ? dark : shade(color, .83));
    if (s > 0) end(-.085, .085, .153, .164, 0xad9e7d);
    for (const k of [-1, 1]) {
      const y = k * (h - .081);
      end(y - .044, y + .044, .134, .188, dark);
      end(y - .036, y + .036, .141, .182, s > 0 ? 0xffedb4 : "tail");
      if (k === 1) end(y - .025, y + .022, .148, .174, s > 0 ? 0xfff1cb : 0xcb5033);
      if (k === -1) end(y - .052, y - .008, .144, .19, "left");
      else end(y + .008, y + .052, .144, .19, "right");
    }
    end(-.042, .042, .105, .139, 0xeee1bd);
  }
  for (const x of [axle, -axle]) for (const side of [-1, 1]) {
    const radius = truck ? .096 : .087;
    const center = side * (h - .017);
    pivotY = x > 0 ? center : 0;
    const circle = (t: number, r: number): Vertex[] => Array.from({ length: 16 }, (_, i) => {
      const a = i * Math.PI / 8;
      return [x + r * Math.cos(a), center + side * t, radius + r * Math.sin(a)];
    });
    const cylinder = (lo: number, hi: number, r: number, c: number, cap: number) => {
      const a = circle(lo, r), b = circle(hi, r);
      sides(a, b, c);
      face(b, cap);
    };
    cylinder(-.04, .035, radius, 0x242120, 0x201f1d);
    cylinder(.035, .039, radius * .65, 0x4b4335, 0x665f50);
    cylinder(.039, .041, radius * .5, chrome, rim);
    cylinder(.041, .043, .021, dark, 0x766e59);
    const arc = circle(.044, radius * .445);
    for (let i = 0; i < 16; i++) face([arc[i], arc[(i + 1) % 16], arc[(i + 2) % 16], arc[(i + 8) % 16]], 0x8f836e, 0, 0, i);
  }
  return faces;
}

const resolutions = { low: 32, medium: 48, high: 76 } as const;

// Share the depth and sample planes across sequential paints. Only the
// resolved RGBA image belongs to a particular sprite. No DOM canvas, readback
// or texture replacement is required while a car steers into its bay.
function createRaster(scale: number) {
  const size = 2 * Math.ceil(scale * 1.13);
  const stride = 2 * size;
  const pixels = new Uint32Array(stride * stride);
  const depth = new Float32Array(stride * stride);
  const projected: Vertex[] = Array.from({ length: 16 }, () => [0, 0, 0]);
  function triangle(a: Vertex, b: Vertex, c: Vertex, color: number) {
    const ax = b[0] - a[0], bx = c[0] - a[0], ay = b[1] - a[1], by = c[1] - a[1];
    const det = ax * by - bx * ay;
    if (Math.abs(det) < 1e-6) return;
    const left = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])));
    const right = Math.min(stride - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
    const top = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])));
    const bottom = Math.min(stride - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
    for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
      const dx = x + .5 - a[0], dy = y + .5 - a[1];
      const u = (dx * by - bx * dy) / det, v = (ax * dy - dx * ay) / det;
      if (u < -.00001 || v < -.00001 || u + v > 1.00001) continue;
      const d = a[2] + u * (b[2] - a[2]) + v * (c[2] - a[2]);
      const i = stride * y + x;
      if (d >= depth[i] - .00005) {
        pixels[i] = color;
        depth[i] = d;
      }
    }
  }

  function paint(out: Uint8Array, car: Car, faces: Face[], angle: number, brake: boolean, signal: "left" | "right" | null, steer: number, spoke: number) {
    const ca = Math.cos(angle), sa = Math.sin(angle), cs = Math.cos(steer), ss = Math.sin(steer);
    const axle = car.length * .308;
    pixels.fill(0);
    depth.fill(-Infinity);
    for (const f of faces) {
      if ((f.spoke >= 0 && f.spoke !== spoke) || ((f.paint === "left" || f.paint === "right") && f.paint !== signal)) continue;
      let color = (f.paint === "left" || f.paint === "right") ? 0xffb739 : f.paint === "tail" ? (brake ? 0xff532c : 0x8b261c) : f.paint;
      if (f.normalX || f.normalY) {
        const nx = ca * f.normalX - sa * f.normalY;
        const ny = sa * f.normalX + ca * f.normalY;
        color = shade(color, .91 - .27 * (.75 * nx + .4 * ny));
      }
      for (let i = 0; i < f.points.length; i++) {
        const vertex = f.points[i];
        let u = vertex[0], v = vertex[1];
        if (f.pivotY) {
          const dx = u - axle, dy = v - f.pivotY;
          u = axle + dx * cs - dy * ss;
          v = f.pivotY + dx * ss + dy * cs;
        }
        const x = ca * u - sa * v, y = sa * u + ca * v, z = vertex[2];
        const target = projected[i];
        target[0] = size + scale * 2 * (x - y);
        target[1] = size + scale * 2 * ((x + y) * .5 - z * 1.25);
        target[2] = x + y + z * .8;
      }
      for (let i = 2; i < f.points.length; i++) triangle(projected[0], projected[i - 1], projected[i], color);
    }

    // Resolve 2×2 samples, tint the silhouette and feather a short contact
    // shadow in the same ground plane as the tires. Store premultiplied RGBA.
    for (let y = 1; y < size - 1; y++) for (let x = 1; x < size - 1; x++) {
      const i = 2 * (y * stride + x), offset = (y * size + x) * 4;
      const a = pixels[i], b = pixels[i + 1], c = pixels[i + stride], d = pixels[i + stride + 1];
      const n = Number(!!a) + Number(!!b) + Number(!!c) + Number(!!d);
      if (n) {
        const edge = !pixels[i - 2] || !pixels[i - 2 * stride] || !pixels[i + 2] || !pixels[i + 2 * stride];
        const alpha = Math.min(255, n * 112);
        const level = (edge ? .79 : 1) * alpha / (n * 255);
        for (let k = 0; k < 3; k++) {
          const shift = 16 - k * 8;
          out[offset + k] = Math.round(((a >> shift & 255) + (b >> shift & 255) + (c >> shift & 255) + (d >> shift & 255)) * level);
        }
        out[offset + 3] = alpha;
      } else if (pixels[i - 1] || pixels[i - stride] || pixels[i + 2] || pixels[i + stride * 2]) {
        out[offset] = 32;
        out[offset + 1] = 26;
        out[offset + 2] = 20;
        out[offset + 3] = 180;
      } else {
        const dx = (x - size / 2) / scale - .027, dy = (y - size / 2) * 2 / scale - .027;
        const f = (dx + dy) / 2, r = (dy - dx) / 2;
        const along = car.length / 2 + .064 - Math.abs(f * ca + r * sa);
        const across = car.width / 2 + .079 - Math.abs(r * ca - f * sa);
        const opacity = Math.min(1, Math.max(0, Math.min(along, across) * 10));
        out[offset] = out[offset + 1] = out[offset + 2] = 0;
        out[offset + 3] = Math.round(opacity * 133);
      }
    }
  }
  return { paint, size };
}
// One owner per property scene. Lots can share geometry and scratch planes
// without retaining a course's fleet after the last lot or scene goes away.
export function createParkingArtCache() {
  const models = new Map<Car, Face[]>();
  const rasters = new Map<number, ReturnType<typeof createRaster>>();
  return { models, rasters, clear() { models.clear(); rasters.clear(); } };
}

/** Caller owns positioning and depth. Supply the heading in view space,
 * including camera rotation, and the distance traveled in course tiles. */
export function createParkingCar(index: number, quality: keyof typeof resolutions, cache = createParkingArtCache()) {
  const { models, rasters } = cache;
  const car = styleAt(index);
  const model = models.get(car) ?? buildModel(car);
  models.set(car, model);
  const scale = resolutions[quality];
  const raster = rasters.get(scale) ?? createRaster(scale);
  rasters.set(scale, raster);
  const resource = new Uint8Array(raster.size * raster.size * 4);
  const source = new PIXI.BufferImageSource({
    resource, width: raster.size, height: raster.size, format: "rgba8unorm", alphaMode: "premultiplied-alpha",
  });
  source.style.scaleMode = "linear";
  const sprite = new PIXI.Sprite(new PIXI.Texture({ source }));
  sprite.anchor.set(.5);
  sprite.scale.set(TILE_W / (2 * scale));
  sprite.eventMode = "none";
  sprite.label = "parking-car:" + car.kind;

  const radius = car.kind === "pickup" ? .096 : .087;
  let lastAngle = NaN, lastSteer = NaN, lastBrake = false, lastSpoke = -1;
  let lastSignal: "left" | "right" | null = null;
  function pose(angle: number, braking: boolean, signaling: boolean, steer: number, distanceTiles: number, signalSide: 1 | -1 = -1) {
    const signal = !signaling ? null : signalSide < 0 ? "left" : "right";
    const spoke = (Math.round(-distanceTiles / radius * 8 / Math.PI) % 16 + 16) % 16;
    if (sprite.destroyed || (angle === lastAngle && braking === lastBrake && signal === lastSignal
        && steer === lastSteer && spoke === lastSpoke)) return;
    raster.paint(resource, car, model, angle, braking, signal, steer, spoke);
    lastAngle = angle;
    lastBrake = braking;
    lastSignal = signal;
    lastSteer = steer;
    lastSpoke = spoke;
    source.update();
  }
  function destroy() {
    if (!sprite.destroyed) sprite.destroy({ texture: true, textureSource: true });
  }
  return { sprite, pose, destroy };
}
