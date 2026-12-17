import { describe, expect, it } from "vitest";
import type { Course } from "../game/models/types";
import type { GolferRenderData } from "../game/live/types";
import { AMBIENCE_PLAYLISTS, MUSIC_PLAYLISTS } from "./AudioManager";
import { ambientMixFor, audioSceneFor, audioSurfaceFor, distanceVolume, musicContextFor, worldAmbienceEnabledFor } from "./environment";
import { deriveLiveAudioEvents, landingSurface } from "./liveEvents";
import { ALL_SUNO_AUDIO } from "./sunoLibrary";

function course(): Course {
  const width = 8;
  const height = 4;
  return {
    width, height,
    tiles: [
      ...Array(8).fill("deep_rough"), ...Array(8).fill("rough"),
      ...Array(8).fill("water"), ...Array(8).fill("fairway"),
    ],
    elevations: Array(width * height).fill(0),
    holes: [], obstacles: [{ x: 1, y: 0, type: "tree" }, { x: 2, y: 0, type: "tree" }], buildings: [],
    yardsPerTile: 10, name: "Audio Test", baseGreenFee: 10, condition: 1,
  } as Course;
}

function golfer(patch: Partial<GolferRenderData> = {}): GolferRenderData {
  return {
    id: 1, x: 3, y: 3, ballX: null, ballY: null, ballToX: null, ballToY: null,
    color: "#fff", mood: .8, thought: null, archetype: "casual", segKind: "pause", segT: .9,
    shot: "swing", dirX: 1, dirY: 0, scoredHoles: 0, lastHoleDelta: 0, ...patch,
  };
}

describe("M15 contextual music", () => {
  it("owns audio explicitly by surface", () => {
    expect(audioSurfaceFor({ screen: "menu", showVision: true })).toBe("vision");
    expect(audioSurfaceFor({ screen: "menu", showVision: false })).toBe("menu");
    expect(audioSurfaceFor({ screen: "setup", showVision: false })).toBe("setup");
    expect(audioSurfaceFor({ screen: "loading", showVision: false })).toBe("loading");
    expect(worldAmbienceEnabledFor("vision")).toBe(false);
    expect(worldAmbienceEnabledFor("menu")).toBe(false);
    expect(worldAmbienceEnabledFor("setup")).toBe(false);
    expect(worldAmbienceEnabledFor("loading")).toBe(false);
    expect(worldAmbienceEnabledFor("game")).toBe(true);
  });

  it("maps menu, design, operate, play, tournament, crisis, evening, and finale through one ordered selector", () => {
    const route = (patch: Parameters<typeof musicContextFor>[0]) => [audioSceneFor(patch), musicContextFor(patch)];
    expect(route({ screen: "menu", viewMode: "COZY", cash: 10, liveRunning: false, won: false })).toEqual(["menu", "title"]);
    expect(route({ screen: "game", viewMode: "ARCHITECT", cash: 10, liveRunning: true, won: false, theme: "links" })).toEqual(["design", "build-links"]);
    expect(route({ screen: "game", viewMode: "COZY", cash: 10, liveRunning: true, won: false })).toEqual(["operate", "live"]);
    expect(route({ screen: "game", viewMode: "COZY", cash: 10, liveRunning: true, won: false, playerRoundActive: true })).toEqual(["play", "play"]);
    expect(route({ screen: "game", viewMode: "COZY", cash: 10, liveRunning: true, won: false, playerRoundActive: true, tournamentTier: "championship" })).toEqual(["tournament", "tournament-championship"]);
    expect(route({ screen: "game", viewMode: "COZY", cash: -1, liveRunning: true, won: false })).toEqual(["crisis", "tension"]);
    expect(route({ screen: "game", viewMode: "COZY", cash: 10, liveRunning: true, won: false, dayMinute: 760 })).toEqual(["evening", "silent"]);
    expect(route({ screen: "game", viewMode: "COZY", cash: -1, liveRunning: true, won: false, dayMinute: 760 })).toEqual(["crisis", "tension"]);
    expect(route({ screen: "game", viewMode: "COZY", cash: 10, liveRunning: true, won: true, dayMinute: 760 })).toEqual(["finale", "victory"]);
  });

  it("ships the complete lazy Suno music and ambience library", () => {
    const tracks = new Map(Object.values(MUSIC_PLAYLISTS).flat().map((item) => [item.id, item]));
    const ambience = new Map(Object.values(AMBIENCE_PLAYLISTS).flat().map((item) => [item.id, item]));
    expect(tracks.size).toBe(22);
    expect(ambience.size).toBe(18);
    expect(ALL_SUNO_AUDIO).toHaveLength(40);
    expect(new Set(ALL_SUNO_AUDIO.map((item) => item.id)).size).toBe(40);
    expect(new Set(ALL_SUNO_AUDIO.map((item) => item.src)).size).toBe(40);
    for (const item of tracks.values()) {
      expect(item.src).toMatch(/^\/audio\/music\/suno\/.+\.mp3$/);
      expect(item.sourceUrl).toMatch(/^https:\/\/suno\.com\/song\//);
    }
    for (const item of ambience.values()) {
      expect(item.src).toMatch(/^\/audio\/ambience\/suno\/.+\.mp3$/);
      expect(item.sourceUrl).toMatch(/^https:\/\/suno\.com\/song\//);
    }
    expect(ALL_SUNO_AUDIO.every((item) => /^\/audio\/(?:music|ambience)\/suno\/[^/]+\.mp3$/.test(item.src))).toBe(true);
  });
});

describe("M15 ambient mix", () => {
  it("changes character with camera terrain and time of day", () => {
    const c = course();
    const forest = ambientMixFor({ course: c, center: { x: 1, y: 0 }, dayMinute: 80, visibleGolfers: 0, paused: false, radius: 1 });
    const lake = ambientMixFor({ course: c, center: { x: 4, y: 2 }, dayMinute: 400, visibleGolfers: 0, paused: false, radius: 1 });
    const dusk = ambientMixFor({ course: c, center: { x: 4, y: 3 }, dayMinute: 800, visibleGolfers: 12, paused: true, radius: 1 });
    expect(forest.birds).toBeGreaterThan(lake.birds);
    expect(lake.water).toBeGreaterThan(forest.water);
    expect(dusk.crickets).toBeGreaterThan(.5);
    expect(dusk.murmur).toBeGreaterThan(.5);
    expect(forest.bed).toBe("parkland");
    expect(lake.bed).toBe("water");
    expect(dusk.bed).toBe("night");
    expect(dusk.paused).toBe(true);
    expect(forest.enabled).toBe(true);
    expect(ambientMixFor({
      course: c,
      center: { x: 1, y: 0 },
      dayMinute: 80,
      visibleGolfers: 0,
      paused: false,
      enabled: false,
    }).enabled).toBe(false);
  });

  it("prioritizes authored weather and season beds over terrain", () => {
    const c = course();
    expect(ambientMixFor({
      course: c,
      center: { x: 1, y: 0 },
      dayMinute: 300,
      visibleGolfers: 0,
      paused: false,
      weatherKind: "heavy_rain",
      season: "summer",
    }).bed).toBe("rain");
    expect(ambientMixFor({
      course: c,
      center: { x: 1, y: 0 },
      dayMinute: 300,
      visibleGolfers: 0,
      paused: false,
      weatherKind: "clear",
      season: "winter",
    }).bed).toBe("winter");
  });

  it("uses only operational nearby property layers for campus and resort beds", () => {
    const c = course();
    c.property = {
      assets: [
        { id: "closed-resort", kind: "hotel", name: "Closed lodge", category: "resort", x: 1, y: 0, width: 1, height: 1, tier: 1, capacity: 8, condition: 1, price: 1, enabled: false },
        { id: "building-campus", kind: "clubhouse", name: "Building club", category: "clubhouse", x: 1, y: 0, width: 1, height: 1, tier: 1, capacity: 8, condition: 1, price: 1, enabled: true, constructionDaysRemaining: 2 },
      ],
    } as Course["property"];
    const base = { course: c, center: { x: 1, y: 0 }, dayMinute: 300, visibleGolfers: 0, paused: false, radius: .4 };
    expect(ambientMixFor(base).bed).toBe("parkland");
    c.property!.assets[1].constructionDaysRemaining = 0;
    expect(ambientMixFor(base).bed).toBe("campus");
    c.property!.assets[0].enabled = true;
    expect(ambientMixFor(base).bed).toBe("resort");
  });

  it("attenuates world sounds linearly from the camera", () => {
    expect(distanceVolume({ x: 0, y: 0 }, { x: 0, y: 0 })).toBe(1);
    expect(distanceVolume({ x: 14, y: 0 }, { x: 0, y: 0 })).toBeCloseTo(.5);
    expect(distanceVolume({ x: 30, y: 0 }, { x: 0, y: 0 })).toBe(0);
  });
});

describe("M15 live-event sound sequence", () => {
  it("plays the tree lie at first contact even when the ball rolls out or the course changes", () => {
    const c = course();
    c.obstacles.push({ x: 3, y: 3, type: "tree" });
    const flight = golfer({ segKind: "flight", ballLandingX: 3, ballLandingY: 3, ballToX: 5, ballToY: 3 });
    expect(deriveLiveAudioEvents([flight], [golfer()], c)).toEqual([
      { kind: "landing", golferId: 1, surface: "rough", at: { x: 3, y: 3 } },
    ]);
    expect(landingSurface(c, { x: 3, y: 3 }, "fairway")).toBe("fairway");
    expect(landingSurface({ ...c, obstacles: [] }, { x: 3, y: 3 }, "rough")).toBe("rough");
  });

  it("derives shot, surface landing, and hole-out without mutating sim state", () => {
    const c = course();
    const address = golfer();
    const flight = golfer({ segKind: "flight", segT: .1, ballX: 3, ballY: 3, ballToX: 4, ballToY: 2 });
    expect(deriveLiveAudioEvents([address], [flight], c)).toEqual([
      { kind: "shot", golferId: 1, shot: "swing", from: { x: 3, y: 3 }, to: { x: 4, y: 2 } },
    ]);
    const landed = golfer({ segKind: "walk", scoredHoles: 1, lastHoleDelta: -1, x: 4, y: 2 });
    expect(deriveLiveAudioEvents([flight], [landed], c)).toEqual([
      { kind: "landing", golferId: 1, surface: "water", at: { x: 4, y: 2 } },
      { kind: "hole-out", golferId: 1, scoreDelta: -1, at: { x: 4, y: 2 } },
    ]);
  });
});
