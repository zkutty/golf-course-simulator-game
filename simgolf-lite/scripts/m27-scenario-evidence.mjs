// The reader is serialized by Playwright: keep it self-contained and read-only.
export function observeM27Scenario() {
  try {
    const game = JSON.parse(window.render_game_to_text?.() ?? "null");
    return {
      schemaVersion: 1,
      phase: "after-timed-samples",
      holeSetups: Array.isArray(game?.course?.holeSetups) ? game.course.holeSetups.length : null,
      renderedGolfers: window.__ccPerf?.golfers ?? null,
      onCourse: game?.simulation?.onCourse ?? null,
      biome: game?.course?.theme ?? null,
      season: game?.seasons?.calendar?.season ?? null,
      weather: game?.seasons?.weather?.kind ?? null,
      weatherBiome: game?.seasons?.weather?.theme ?? null,
      weatherSeason: game?.seasons?.weather?.season ?? null,
    };
  } catch {
    return null;
  }
}

export function m27ScenarioFromSource(source) {
  const observed = source?.scenarioObservation;
  const keys = ["schemaVersion", "phase", "holeSetups", "renderedGolfers", "onCourse", "biome", "season", "weather", "weatherBiome", "weatherSeason"];
  const invalid = () => { throw new Error("M27 scenario observation is missing or inconsistent with the raw workload"); };
  if (!observed || typeof observed !== "object" || Array.isArray(observed)
    || JSON.stringify(Object.keys(observed).sort()) !== JSON.stringify(keys.sort())
    || observed.schemaVersion !== 1 || observed.phase !== "after-timed-samples"
    || source?.fixture !== "m27Fixture" || source?.effective?.fixture !== "m27Fixture"
    || observed.holeSetups !== 36 || observed.renderedGolfers !== 100 || observed.onCourse !== 100
    || source?.renderer?.golfers !== observed.renderedGolfers
    || typeof observed.biome !== "string" || !/^[a-z][a-z0-9-]{0,63}$/.test(observed.biome)
    || source?.theme !== observed.biome || source?.effective?.theme !== observed.biome
    || !["spring", "summer", "autumn", "winter"].includes(observed.season)
    || !["clear", "cloudy", "rain", "heavy_rain", "storm", "heat", "drought", "frost"].includes(observed.weather)
    || observed.weatherBiome !== observed.biome || observed.weatherSeason !== observed.season) invalid();
  return { holes: observed.holeSetups, golfers: observed.renderedGolfers,
    biome: observed.biome, season: observed.season, weather: observed.weather };
}
