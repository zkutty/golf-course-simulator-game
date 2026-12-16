export function loadCourseSceneModules() {
  return Promise.all([
    import("./renderer/scenes/deferredWorldScenes"),
    import("./renderer/scenes/terrainWaterScene"),
    import("../game/render/courseSceneComposition"),
    import("../game/render/courseSceneCamera"),
    import("./renderer/viewportInputController"),
  ]);
}
