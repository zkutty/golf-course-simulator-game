import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build, loadConfigFromFile } from "vite";
import { debugBindings } from "./promote-dist.mjs";

test("separately bundled workers carry unique Sentry IDs and matching hidden maps", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "coursecraft-worker-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const configPath = fileURLToPath(new URL("../vite.config.ts", import.meta.url));
  // Load the production worker settings with fixture values. Never run the
  // top-level release/upload plugin or use deployment credentials here.
  const fixture = {
    SENTRY_AUTH_TOKEN: "offline-fixture", SENTRY_ORG: "fixture", SENTRY_PROJECT: "fixture",
    COURSECRAFT_ZK682_STABILITY_BUILD: "0",
  };
  const previous = new Map(Object.keys(fixture).map(key => [key, process.env[key]]));
  let config;
  try {
    Object.assign(process.env, fixture);
    config = (await loadConfigFromFile({ command: "build", mode: "production" }, configPath)).config;
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
  const workers = ["analysis", "parklandMeadow"];
  const entry = join(root, "entry.js");
  writeFileSync(entry, workers.map(name =>
    `new Worker(new URL("./${name}.worker.js", import.meta.url), { type: "module" });`
  ).join("\n"));
  for (const name of workers) writeFileSync(join(root, name + ".worker.js"), `self.postMessage("${name}");`);
  const { output } = await build({
    configFile: false, root, publicDir: false, logLevel: "error", worker: config.worker,
    build: { write: false, sourcemap: config.build.sourcemap, rollupOptions: { input: entry } },
  });
  const published = join(root, "publish");
  mkdirSync(join(published, "assets"), { recursive: true });
  for (const name of workers) {
    const script = output.find(item => item.fileName.startsWith("assets/" + name + ".worker-") && item.fileName.endsWith(".js"));
    assert.ok(script, name);
    const map = output.find(item => item.fileName === script.fileName + ".map");
    assert.ok(map, "missing source map for " + name);
    assert.ok(JSON.parse(String(map.source)).sources.some(source => source.endsWith(name + ".worker.js")));
    writeFileSync(join(published, script.fileName), script.source);
  }
  assert.equal(debugBindings(published).length, workers.length);
});
