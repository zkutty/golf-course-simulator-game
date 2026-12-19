import { describe, expect, it, vi } from "vitest";
import { createParkingArtCache, createParkingCar, parkingCarLength } from "./parkingCarArt";

type ParkingCar = ReturnType<typeof createParkingCar>;

function pixels(car: ParkingCar): Uint8Array {
  return car.sprite.texture.source.resource as Uint8Array;
}

function pixelCount(car: ParkingCar, color: number) {
  const bytes = pixels(car);
  let count = 0;
  for (let i = 0; i < bytes.length; i += 4) {
    if (bytes[i + 3] === 255 && (bytes[i] << 16 | bytes[i + 1] << 8 | bytes[i + 2]) === color) count++;
  }
  return count;
}

describe("clubhouse parking artwork", () => {
  it("keeps all six body and paint combinations distinct and anchored at ground level", () => {
    const signatures = new Set<string>();
    const bodies = new Set<string>();
    for (let i = 0; i < 6; i++) {
      const car = createParkingCar(i, "high");
      try {
        expect(car.sprite.anchor.x).toBe(.5);
        expect(car.sprite.anchor.y).toBe(.5);
        expect(car.sprite.eventMode).toBe("none");
        expect(parkingCarLength(i + 6)).toBe(parkingCarLength(i));
        bodies.add(car.sprite.label);
        car.pose(Math.PI / 2, false, false, 0, 0);
        const opaque = new Set<number>();
        const bytes = pixels(car);
        for (let j = 0; j < bytes.length; j += 4) {
          if (bytes[j + 3] === 255) opaque.add(bytes[j] << 16 | bytes[j + 1] << 8 | bytes[j + 2]);
        }
        expect(opaque.size).toBeGreaterThan(20);
        signatures.add([...opaque].sort().join(","));
      } finally {
        car.destroy();
      }
    }
    expect(signatures.size).toBe(6);
    expect(bodies.size).toBe(4);
    expect(parkingCarLength(0)).toBeGreaterThan(parkingCarLength(2));
  });

  it.each(["low", "medium", "high"] as const)("keeps the shadow and body inside the %s texture in all views", (quality) => {
    const car = createParkingCar(0, quality);
    try {
      const width = car.sprite.texture.width;
      const bytes = pixels(car);
      let minOpaque = Infinity;
      for (let i = 0; i < 8; i++) {
        car.pose(i * Math.PI / 4, false, false, .38, 1);
        let body = 0, shadow = 0, clipped = false, premultiplied = true;
        for (let j = 0; j < bytes.length; j += 4) {
          const alpha = bytes[j + 3];
          if (Math.max(bytes[j], bytes[j + 1], bytes[j + 2]) > alpha) premultiplied = false;
          if (alpha === 255) body++;
          if (alpha > 0 && alpha < 150 && !bytes[j] && !bytes[j + 1] && !bytes[j + 2]) shadow++;
          const x = j / 4 % width, y = Math.floor(j / 4 / width);
          if (alpha && (x < 2 || y < 2 || x >= width - 2 || y >= width - 2)) clipped = true;
        }
        expect(clipped).toBe(false);
        expect(premultiplied).toBe(true);
        expect(shadow).toBeGreaterThan(0);
        minOpaque = Math.min(minOpaque, body);
      }
      expect(minOpaque).toBeGreaterThan(width * width * .06);
    } finally {
      car.destroy();
    }
  });

  it("shows the appropriate indicator, brakes, steering and wheel motion without re-uploading a parked pose", () => {
    const car = createParkingCar(5, "high");
    const source = car.sprite.texture.source;
    const update = vi.spyOn(source, "update");
    const destroy = vi.spyOn(source, "destroy");
    const bytes = pixels(car);
    const angle = Math.PI;
    car.pose(angle, false, false, 0, 0);
    const parked = bytes.slice();
    car.pose(angle, false, false, 0, .00001, 1);
    expect(update).toHaveBeenCalledTimes(1);
    expect(pixelCount(car, 0xff532c)).toBe(0);
    expect(pixelCount(car, 0xffb739)).toBe(0);
    car.pose(angle, true, true, 0, 0);
    expect(pixelCount(car, 0xff532c)).toBeGreaterThan(0);
    expect(pixelCount(car, 0xffb739)).toBeGreaterThan(0);
    const left = bytes.slice();
    car.pose(angle, true, true, 0, 0, 1);
    expect(pixelCount(car, 0xffb739)).toBeGreaterThan(0);
    expect(bytes.some((v, i) => v !== left[i])).toBe(true);
    car.pose(angle, false, false, .5, 0);
    expect(bytes.some((v, i) => v !== parked[i])).toBe(true);
    car.pose(angle, false, false, 0, .13);
    expect(bytes.some((v, i) => v !== parked[i])).toBe(true);
    car.pose(angle, false, false, 0, 0);
    expect(pixels(car)).toBe(bytes);
    expect(bytes.every((v, i) => v === parked[i])).toBe(true);
    car.destroy();
    car.destroy();
    car.pose(0, false, false, 0, 1);
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(car.sprite.destroyed).toBe(true);
  });

  it("does not overwrite another car when sharing a model and scratch buffers", () => {
    const cache = createParkingArtCache();
    const first = createParkingCar(2, "medium", cache);
    const second = createParkingCar(8, "medium", cache);
    expect(cache.models.size).toBe(1);
    expect(cache.rasters.size).toBe(1);
    try {
      first.pose(.01, false, false, 0, 0);
      const saved = pixels(first).slice();
      second.pose(1.41, false, true, .36, 1.2);
      expect(pixels(second).some((v, i) => v !== saved[i])).toBe(true);
      expect(pixels(first).every((v, i) => v === saved[i])).toBe(true);
    } finally {
      first.destroy();
      second.destroy();
      cache.clear();
    }
    expect(cache.models.size).toBe(0);
    expect(cache.rasters.size).toBe(0);
  });
});
