import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { createPwaPersistenceReport } from "./pwa-save-evidence.mjs";
import { createZk682DesktopPersistenceReport } from "./zk682-desktop-persistence-contract.mjs";
import { createZk682ResourceGrowthReport, ZK682_RESOURCE_GROWTH_THRESHOLDS } from "./zk682-resource-growth-contract.mjs";
import { buildZk682Report, sha256 } from "./zk682-certification-contract.mjs";
import { buildZk682Packet, ZK682_PACKET_RECEIPTS } from "./zk682-build-packet.mjs";
import { createZk682StabilityReport, createZk682LegacySaveLoadDiagnostic, ZK682_STABILITY_THRESHOLDS } from "./zk682-stability-contract.mjs";
import { createStabilityProducer, ZK682_STABILITY_FIXTURE } from "./zk682-stability-producer.mjs";
import { retainStabilityScreenshotAttachment } from "./zk682-run-stability.mjs";
import { verifyZk682WorkflowReport } from "./zk682-workflow-verdict.mjs";

const NOW = "2026-09-29T12:00:00.000Z";
const scenarioObservationFixture = () => ({ schemaVersion: 1, phase: "after-timed-samples", holeSetups: 36, renderedGolfers: 100, onCourse: 100, biome: "parkland", season: "spring", weather: "clear", weatherBiome: "parkland", weatherSeason: "spring" });
const write = (root, path, value) => {
  const absolute = join(root, path);
  mkdirSync(dirname(absolute), { recursive: true });
  const bytes = Buffer.isBuffer(value) ? value : Buffer.from(`${JSON.stringify(value, null, 2)}\n`);
  writeFileSync(absolute, bytes);
  return { path, sha256: sha256(bytes) };
};
const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

function commandReceipt(receiptId, commit, passed = true) {
  return { schemaVersion: 1, kind: "command-receipt", receiptId, candidateCommit: commit, capturedAt: NOW, command: ["fixture", receiptId], exitCode: passed ? 0 : 1, durationMs: 5, passed };
}

function pwaReport(commit) {
  const before = { courseHash: "deadbeef", week: 3, cash: 42000, terrainVersion: 7, economyVersion: 4, terrainCounts: { rough: 8 }, golferPositions: [[1, 2, 3]] };
  const stored = { driver: "indexeddb", database: "coursecraft-saves", objectStore: "kv", slotId: "quick-save", storageKey: "coursecraft_save_quick-save@1", saveSchemaVersion: 31, payloadBytes: 2048, payloadSha256: "a".repeat(64), localStorageFallbackKeys: [] };
  return createPwaPersistenceReport({ candidateCommit: commit, capturedAt: NOW, command: "fixture PWA", environment: { baseUrl: "https://candidate.invalid/", browser: "chromium", browserVersion: "fixture", buildCommit: commit }, before, storedBefore: stored, storedAfter: structuredClone(stored), after: { ...before, terrainVersion: 1, economyVersion: 1 } });
}

const userDataPath = "/tmp/zk682-fixture";
const storageKey = "coursecraft_save_zk682-desktop-persistence@1";
function phase(name, recovered = false) {
  return { schemaVersion: 1, phase: name, packaged: true, appVersion: "fixture", userDataPath,
    security: { contextIsolation: true, sandbox: true, nodeIntegrationDisabled: true, webSecurity: true, preload: true },
    renderer: { schemaVersion: 1, phase: name, slotId: "zk682-desktop-persistence", storageKey, saveSchemaVersion: 31, sourceCanonicalHash: "1234abcd", loadedCanonicalHash: "1234abcd", canonicalEqual: true, rawPayloadBytes: 4096, nativePlatform: true, platformKind: "desktop", safeMode: false,
      recovery: recovered ? { key: storageKey, selected: `${storageKey}.json.bak1`, recovered: true, invalid: [`${storageKey}.json`] } : { key: storageKey, selected: `${storageKey}.json`, recovered: false, invalid: [] } } };
}

const residency = { baseBundles: ["desert:high", "desert:low", "desert:medium", "links:high", "links:low", "links:medium", "parkland:high", "parkland:low", "parkland:medium"], seasonalOverlays: [], seasonalFrameMaps: [], materialFields: 20, pathMaterialFields: 4, seasonalMaterialFields: 0, parklandComposableFields: 8 };
function resourceReport(commit) {
  const samples = Array.from({ length: 7 }, (_, cycle) => ({ cycle, exercised: { theme: "parkland", quality: "high" }, resources: { displayObjects: 2000, attachedTextures: 80, attachedTextureSources: 20, managedTextureSources: 48, canvasConnected: true }, heap: { runtimeUsedBytes: 40000000 + cycle * 20000 }, atlasResidency: structuredClone(residency) }));
  return createZk682ResourceGrowthReport({ source: { commit, mode: "e2e" }, capturedAt: NOW, command: "fixture resource", browser: { name: "chromium", version: "fixture", cdpHeap: true }, thresholds: ZK682_RESOURCE_GROWTH_THRESHOLDS, warmup: { baseBundles: residency.baseBundles, transitions: 9, routeTeardowns: 1 }, samples });
}

function supplemental(gate, commit) {
  const buildId = "12345678-1234-1234-1234-123456789abc";
  const producer = createStabilityProducer({ dev: false, prod: true, mode: "e2e", commit, buildId, privatePerfFixture: true, fixture: { ...ZK682_STABILITY_FIXTURE } }, commit, buildId);
  const measured = (index) => ({ rendererQuality: "high", resources: { displayObjects: 2000, containers: 2000, sprites: 1200, graphics: 400, meshes: 300, text: 5, attachedTextures: 80, attachedTextureSources: 20, managedTextureSources: 48, canvasConnected: true }, heap: { runtimeUsedBytes: 40_000_000 + index * 20_000, runtimeTotalBytes: 80_000_000 } });
  const samples = gate === "save-load-resource-stability"
    ? Array.from({ length: 49 }, (_, cycle) => {
      const row = measured(cycle);
      const registered = cycle % 2;
      row.resources.managedTextureSources += registered;
      return {
        cycle, slotId: "quick-save", loaded: cycle > 0, courseHash: "deadbeef",
        state: { screen: "game", week: 2, cash: 42000, terrainCounts: { rough: 7700 } }, ...row,
        ownedShimmer: { status: "qualified", documentTimeOrigin: 10, rendererUid: cycle + 1, stageUid: cycle + 2,
          textureUid: cycle + 3, sourceUid: cycle + 4, registered },
      };
    })
    : gate === "long-session-resource-stability"
      ? Array.from({ length: 7 }, (_, index) => ({ elapsedGameMinutes: index * 22.4, courseHash: index.toString(16).padStart(8, "0"), state: { dayMinute: 100 + index * 22.4, speed: "4x", onCourse: 12 }, ...measured(index) }))
      : [
        { scenario: "editing", passed: true, before: { terrainVersion: 7 }, after: { terrainVersion: 8, screen: "game" }, ...measured(0) },
        { scenario: "overlay", passed: true, before: { panelOpen: false, kind: "traces" }, after: { kind: "recovery", visible: true }, ...measured(1) },
        { scenario: "sleep-wake", passed: true, before: { courseHash: "deadbeef" }, after: { courseHash: "deadbeef", lifecycle: "active", responsive: true }, ...measured(2) },
        { scenario: "recovery", passed: true, before: { savedCourseHash: "deadbeef", mutatedCourseHash: "cafef00d" }, after: { courseHash: "deadbeef", quickSaveLoaded: true }, ...measured(3) },
      ];
  return createZk682StabilityReport({ producer, gate, candidateCommit: commit, capturedAt: NOW, command: `fixture ${gate}`, browser: { name: "chromium", version: "fixture", cdpHeap: true }, thresholds: ZK682_STABILITY_THRESHOLDS[gate], samples, ...(gate === "save-load-resource-stability" ? { runtimeErrors: [] } : {}) });
}

function fixture() {
  const repository = mkdtempSync(join(tmpdir(), "zk682-builder-"));
  const root = join(repository, "simgolf-lite");
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, "package-lock.json"), "fixture lock\n");
  git(repository, "init");
  git(repository, "config", "user.email", "fixture@example.invalid");
  git(repository, "config", "user.name", "Fixture");
  // The builder imports the candidate-local validator and its producer contract.
  for (const name of ["zk682-stability-contract.mjs", "zk682-stability-producer.mjs"]) {
    write(root, `scripts/${name}`, readFileSync(new URL(`./${name}`, import.meta.url)));
  }
  git(repository, "add", "simgolf-lite/package-lock.json", "simgolf-lite/scripts");
  git(repository, "commit", "-m", "fixture candidate");
  const commit = git(repository, "rev-parse", "HEAD");
  const raw = join(root, "artifacts/zk682/raw");
  for (const [id, name] of Object.entries(ZK682_PACKET_RECEIPTS)) write(raw, name, commandReceipt(id, commit));
  write(raw, "pwa-indexeddb.json", pwaReport(commit));
  for (const [platform, architecture, executableName] of [["darwin", "arm64", "CourseCraft"], ["win32", "x64", "CourseCraft.exe"]]) {
    const prefix = `artifacts/zk682/raw/desktop-${platform}-${architecture}`;
    const packageFile = write(root, `${prefix}/package/CourseCraft/resources/app.asar`, Buffer.from(`${platform} package`));
    const executable = write(root, `${prefix}/executable/${executableName}`, Buffer.from(`${platform} executable`));
    const manifest = write(root, `${prefix}/package-manifest.json`, { sourceCommit: commit, platform, architecture, files: [{ path: packageFile.path, sha256: packageFile.sha256 }] });
    const report = createZk682DesktopPersistenceReport({ candidateCommit: commit, capturedAt: NOW, platform, architecture, command: `fixture ${platform}`, packageArtifact: { ...packageFile, manifestPath: manifest.path, manifestSha256: manifest.sha256 }, executable, userDataPath, filesystem: { activeRelativePath: "saves/fixture.json", activeMode: 0o600, validRevisionSha256: "b".repeat(64), backupSha256: "b".repeat(64), corruptedActiveSha256: "c".repeat(64) }, phases: { write: phase("write"), verify: phase("verify"), recover: phase("recover", true) } });
    write(root, `${prefix}/persistence.json`, report);
  }
  write(raw, "renderer-resource-growth.json", resourceReport(commit));
  write(raw, "zk682-resource-growth-final.png", Buffer.from("resource screenshot"));
  write(raw, "zk682-stability-final.png", Buffer.from("stability screenshot"));
  for (const gate of ["save-load-resource-stability", "long-session-resource-stability", "editing-overlay-sleep-recovery"]) write(raw, `${gate}.json`, supplemental(gate, commit));
  write(raw, "save-load-first12-diagnostic.json", createZk682LegacySaveLoadDiagnostic(supplemental("save-load-resource-stability", commit)));
  const assetSource = write(root, "artifacts/zk682/raw/m35-asset-audit.json", { ok: true, initialCritical: { bytes: 7_000_000 }, dist: { bundles: { parkland: { high: { bytes: 5_000_000 } } } } });
  const browserBuild = write(root, "artifacts/zk682/raw/browser-build-manifest.json", { "src/main.tsx": { file: "assets/index.js", isEntry: true } });
  write(raw, "asset-delivery.json", { schemaVersion: 1, gate: "asset-delivery", candidateCommit: commit, capturedAt: NOW, source: assetSource, browserBuild, bundles: [{ theme: "parkland", tier: "high", bytes: 5_000_000 }], atlases: [{ path: "atlases/fixture.png", bytes: 4_000_000, sha256: "a".repeat(64) }], measurements: { initialCriticalBytes: 7_000_000, selectedBiomeMaxBytes: 5_000_000, individualAtlasMaxBytes: 4_000_000 }, passed: true });
  const perf = { version: 1, theme: "parkland", fixture: "m27Fixture", coldStartupMs: 1000, fixtureLoadMs: 4000, renderer: { workMs: 1, p95Ms: 99, golfers: 100 }, scenarioObservation: scenarioObservationFixture(), effective: { theme: "parkland", fixture: "m27Fixture", frameAssertion: false, budgets: { rendererWorkMilliseconds: 8, coldStartupMilliseconds: 5000, fixtureLoadMilliseconds: 10000 } } };
  const perfSource = write(root, "artifacts/zk682/raw/headless-performance-source.json", perf);
  write(raw, "headless-performance.json", { schemaVersion: 1, gate: "headless-performance", candidateCommit: commit, capturedAt: NOW, source: perfSource, budgets: { rendererWorkMilliseconds: 8, coldStartupMilliseconds: 5000, fixtureLoadMilliseconds: 10000 }, scenario: { holes: 36, golfers: 100, biome: "parkland", season: "spring", weather: "clear" }, measurements: { frameP95Ms: 99, rendererWorkMs: 1, coldStartupMs: 1000, fixtureLoadMs: 4000 }, physicalDevice: false, frameP95Asserted: false, passed: true });
  return { repository, root, raw, commit };
}

test("builder emits a hash-bound v2 packet and HOLD only for absent physical gates", async () => {
  const value = fixture();
  try {
    const built = await buildZk682Packet({ root: value.root, candidateCommit: value.commit, invokeCertification: false });
    const manifest = JSON.parse(readFileSync(built.manifestPath, "utf8"));
    const report = buildZk682Report(manifest, {
      root: value.root,
      expectedCommit: value.commit,
      commitExists: (commit) => commit === value.commit,
      readCandidateFile: () => readFileSync(join(value.root, "package-lock.json")),
    });
    assert.equal(report.decision, "HOLD");
    assert.equal(report.machinePassed, true);
    assert.deepEqual(report.blockers.map((blocker) => blocker.criterionId), ["midrange-physical-p95", "low-end-physical-p95"]);
    assert.equal(manifest.gateResults.length, 7);
    const stabilityGate = JSON.parse(readFileSync(join(value.root, "release/zk682/gates/stability.json"), "utf8"));
    assert.deepEqual(stabilityGate.artifacts.filter((artifact) => artifact.path.endsWith(".png")).map((artifact) => artifact.path), [
      "artifacts/zk682/raw/zk682-resource-growth-final.png",
      "artifacts/zk682/raw/zk682-stability-final.png",
    ]);
  } finally { rmSync(value.repository, { recursive: true, force: true }); }
});

test("builder rejects a passing renderer report with a duplicate measured cycle", async () => {
  const value = fixture();
  try {
    const name = "renderer-resource-growth.json";
    const report = JSON.parse(readFileSync(join(value.raw, name), "utf8"));
    report.samples.at(-1).cycle = report.samples.at(-2).cycle;
    write(value.raw, name, report);
    await assert.rejects(
      () => buildZk682Packet({ root: value.root, candidateCommit: value.commit, invokeCertification: false }),
      /renderer resource report disagrees with recomputed samples/,
    );
  } finally { rmSync(value.repository, { recursive: true, force: true }); }
});

function stabilityScreenshotLayout(raw) {
  const root = realpathSync(raw);
  const source = join(root, "zk682-stability-final.png");
  const pathHash = createHash("sha1").update(source).digest("hex");
  const directory = "playwright/zk682-stability.e2e.ts-ZK--95686-lemental-stability-evidence/attachments";
  const name = `zk682-stability-final-${pathHash}.png`;
  return { source, directory, name, relative: `${directory}/${name}` };
}

test("builder binds the producer-owned Playwright stability screenshot copy without changing a red gate", async () => {
  const value = fixture();
  try {
    const screenshot = stabilityScreenshotLayout(value.raw);
    const copy = write(value.raw, screenshot.relative, readFileSync(screenshot.source));
    write(value.raw, ZK682_PACKET_RECEIPTS["core-determinism"], commandReceipt("core-determinism", value.commit, false));
    const built = await buildZk682Packet({ root: value.root, candidateCommit: value.commit, invokeCertification: false });
    const stability = built.gates.find((gate) => gate.gateId === "stability");
    assert.deepEqual(stability.artifacts.filter(({ path }) => path.includes("zk682-stability-final")), [
      { path: `artifacts/zk682/raw/${screenshot.relative}`, sha256: copy.sha256 },
      { path: "artifacts/zk682/raw/zk682-stability-final.png", sha256: copy.sha256 },
    ]);
    const manifest = JSON.parse(readFileSync(built.manifestPath, "utf8"));
    const report = buildZk682Report(manifest, { root: value.root, expectedCommit: value.commit, commitExists: () => true,
      readCandidateFile: () => readFileSync(join(value.root, "package-lock.json")) });
    assert.equal(report.machinePassed, false);
    assert(report.blockers.some((blocker) => blocker.criterionId === "deterministic-hashes"));
    writeFileSync(join(value.raw, screenshot.relative), "changed after binding");
    assert.throws(() => buildZk682Report(manifest, { root: value.root, expectedCommit: value.commit, commitExists: () => true,
      readCandidateFile: () => readFileSync(join(value.root, "package-lock.json")) }), /stability: raw artifact SHA-256 mismatch/);
  } finally { rmSync(value.repository, { recursive: true, force: true }); }
});

test("separate Playwright failure diagnostics leave a complete red stability packet and a failed machine verdict", async () => {
  const value = fixture();
  try {
    const screenshot = stabilityScreenshotLayout(value.raw);
    const diagnostics = join(realpathSync(value.root), "artifacts", "zk682", "stability-diagnostics", "run");
    const playwright = join(diagnostics, "playwright");
    const screenshotBytes = readFileSync(screenshot.source);
    const copy = write(diagnostics, screenshot.relative, screenshotBytes);
    const failureFiles = ["error-context.md", "test-failed-1.png", "trace.zip", "video.webm"]
      .map((file) => join(dirname(screenshot.directory), file));
    for (const path of failureFiles) write(diagnostics, path, Buffer.from(path));
    retainStabilityScreenshotAttachment(realpathSync(value.raw), playwright);
    assert.deepEqual(readFileSync(join(value.raw, screenshot.relative)), screenshotBytes);
    for (const path of failureFiles) {
      assert.equal(readFileSync(join(diagnostics, path), "utf8"), path);
      assert.equal(existsSync(join(value.raw, path)), false);
    }

    const input = supplemental("save-load-resource-stability", value.commit);
    for (const sample of input.samples.slice(37)) sample.heap.runtimeUsedBytes += (sample.cycle - 36) * 60_000;
    const saveLoad = createZk682StabilityReport(input);
    assert.equal(saveLoad.passed, false);
    assert.ok(saveLoad.errors.some((error) => /heap window 36-48/.test(error)));
    write(value.raw, "save-load-resource-stability.json", saveLoad);
    write(value.raw, "save-load-first12-diagnostic.json", createZk682LegacySaveLoadDiagnostic(saveLoad));
    const { manifest, gates } = await buildZk682Packet({ root: value.root, candidateCommit: value.commit, invokeCertification: false });
    const stability = gates.find(({ gateId }) => gateId === "stability");
    assert.equal(stability.status, "fail");
    assert.equal(stability.criteria.find(({ id }) => id === "save-load-resource-stability").status, "fail");
    assert.deepEqual(stability.artifacts.filter(({ path }) => path.includes("zk682-stability-final")), [
      { path: `artifacts/zk682/raw/${screenshot.relative}`, sha256: copy.sha256 },
      { path: "artifacts/zk682/raw/zk682-stability-final.png", sha256: copy.sha256 },
    ]);
    const report = buildZk682Report(manifest, { root: value.root, expectedCommit: value.commit, commitExists: () => true,
      readCandidateFile: () => readFileSync(join(value.root, "package-lock.json")) });
    assert.equal(report.decision, "HOLD");
    assert.equal(report.machinePassed, false);
    assert.deepEqual(report.blockers.filter(({ status }) => status === "fail").map(({ criterionId }) => criterionId),
      ["save-load-resource-stability"]);
    assert.equal(verifyZk682WorkflowReport(report, value.commit).valid, false);

    // Files with a familiar diagnostic name are still invalid inside the raw inventory.
    write(value.raw, failureFiles[0], Buffer.from("unbound"));
    await assert.rejects(() => buildZk682Packet({ root: value.root, candidateCommit: value.commit, invokeCertification: false }),
      /unbound raw evidence.*error-context\.md/);
  } finally { rmSync(value.repository, { recursive: true, force: true }); }
});

test("only a verified Playwright screenshot attachment can enter the raw inventory", () => {
  const value = fixture();
  try {
    const screenshot = stabilityScreenshotLayout(value.raw);
    const diagnostics = join(realpathSync(value.root), "artifacts", "zk682", "stability-diagnostics", "run");
    const playwright = join(diagnostics, "playwright");
    write(diagnostics, screenshot.relative, Buffer.from("wrong screenshot"));
    assert.throws(() => retainStabilityScreenshotAttachment(realpathSync(value.raw), playwright),
      /expected a regular byte-identical attachment/);
    assert.equal(existsSync(join(value.raw, screenshot.relative)), false);
  } finally { rmSync(value.repository, { recursive: true, force: true }); }
});

test("builder rejects tampered or unowned Playwright stability screenshot files", async (t) => {
  for (const kind of ["different bytes", "wrong name", "wrong path", "missing original", "attachment symlink", "directory symlink", "misplaced symlink", "original symlink", "hard link", "ambiguous copies"]) {
    await t.test(kind, async () => {
      const value = fixture();
      try {
        const { source, directory, name, relative } = stabilityScreenshotLayout(value.raw);
        const bytes = readFileSync(source);
        const wrongName = `${directory}/zk682-stability-final-${"0".repeat(40)}.png`;
        const copyPath = join(value.raw, relative);
        if (kind === "different bytes") write(value.raw, relative, Buffer.alloc(bytes.length));
        else if (kind === "wrong name") write(value.raw, wrongName, bytes);
        else if (kind === "wrong path") write(value.raw, relative.replace("-evidence/", "-evidence-retry1/"), bytes);
        else if (kind === "misplaced symlink") {
          write(value.raw, relative, bytes);
          symlinkSync(source, join(value.raw, "playwright", "unexpected-link.png"));
        }
        else if (kind === "missing original") {
          rmSync(source);
          write(value.raw, relative, bytes);
        } else if (kind === "attachment symlink" || kind === "hard link") {
          mkdirSync(dirname(copyPath), { recursive: true });
          const link = kind === "attachment symlink" ? symlinkSync : linkSync;
          link(source, copyPath);
        } else if (kind === "directory symlink") {
          const other = join(value.repository, "foreign");
          write(other, name, bytes);
          mkdirSync(dirname(join(value.raw, directory)), { recursive: true });
          symlinkSync(other, join(value.raw, directory), "dir");
        } else if (kind === "original symlink") {
          rmSync(source);
          const other = join(value.repository, "foreign.png");
          writeFileSync(other, bytes);
          symlinkSync(other, source);
          write(value.raw, relative, bytes);
        } else {
          write(value.raw, relative, bytes);
          write(value.raw, wrongName, bytes);
        }
        await assert.rejects(() => buildZk682Packet({ root: value.root, candidateCommit: value.commit, invokeCertification: false }),
          /unbound raw evidence|invalid Playwright stability screenshot/);
      } finally { rmSync(value.repository, { recursive: true, force: true }); }
    });
  }
});

test("builder derives a machine criterion failure from a failed receipt", async () => {
  const value = fixture();
  try {
    write(value.raw, ZK682_PACKET_RECEIPTS["core-determinism"], commandReceipt("core-determinism", value.commit, false));
    const built = await buildZk682Packet({ root: value.root, candidateCommit: value.commit, invokeCertification: false });
    const manifest = JSON.parse(readFileSync(built.manifestPath, "utf8"));
    const report = buildZk682Report(manifest, { root: value.root, expectedCommit: value.commit, commitExists: () => true, readCandidateFile: () => readFileSync(join(value.root, "package-lock.json")) });
    assert.equal(report.decision, "HOLD");
    assert.equal(report.machinePassed, false);
    assert(report.blockers.some((blocker) => blocker.criterionId === "deterministic-hashes"));
  } finally { rmSync(value.repository, { recursive: true, force: true }); }
});

test("builder rejects relaxed timing budgets, wrong HEAD, and unbound raw files", async () => {
  const relaxed = fixture();
  try {
    const path = join(relaxed.raw, "headless-performance.json");
    const report = JSON.parse(readFileSync(path, "utf8"));
    report.budgets.fixtureLoadMilliseconds = 10001;
    writeFileSync(path, `${JSON.stringify(report)}\n`);
    await assert.rejects(() => buildZk682Packet({ root: relaxed.root, candidateCommit: relaxed.commit, invokeCertification: false }), /budgets differ from the pinned contract/);
  } finally { rmSync(relaxed.repository, { recursive: true, force: true }); }
  const extra = fixture();
  try {
    writeFileSync(join(extra.raw, "unbound.txt"), "unbound\n");
    await assert.rejects(() => buildZk682Packet({ root: extra.root, candidateCommit: extra.commit, invokeCertification: false }), /unbound raw evidence/);
    await assert.rejects(() => buildZk682Packet({ root: extra.root, candidateCommit: "f".repeat(40), invokeCertification: false }), /HEAD .* does not match candidate/);
  } finally { rmSync(extra.repository, { recursive: true, force: true }); }
});


test("builder rejects stripped, false-production, and legacy supplemental provenance", async () => {
  for (const kind of ["stripped", "development", "legacy"]) {
    const value = fixture();
    try {
      const report = supplemental("save-load-resource-stability", value.commit);
      if (kind === "stripped") delete report.producer;
      if (kind === "development") report.producer.runtime.dev = true;
      if (kind === "legacy") report.schemaVersion = 1;
      write(value.raw, "save-load-resource-stability.json", report);
      await assert.rejects(
        () => buildZk682Packet({ root: value.root, candidateCommit: value.commit, invokeCertification: false }),
        kind === "stripped" ? /producer attestation is required/ : kind === "development" ? /production-bundled/ : /identity\/schema mismatch/,
      );
    } finally { rmSync(value.repository, { recursive: true, force: true }); }
  }
});

function rewriteHeadless(value, mutate) {
  const path = join(value.raw, "headless-performance.json");
  const report = JSON.parse(readFileSync(path, "utf8"));
  const source = JSON.parse(readFileSync(join(value.root, report.source.path), "utf8"));
  mutate(source, report);
  report.source = write(value.root, report.source.path, source);
  writeFileSync(path, `${JSON.stringify(report)}\n`);
}

test("builder retains exact-ceiling M27 passes and over-ceiling failures", async () => {
  for (const [fixtureLoadMs, passed] of [[10000, true], [10000.001, false]]) {
    const value = fixture();
    try {
      rewriteHeadless(value, (source, report) => {
        source.fixtureLoadMs = report.measurements.fixtureLoadMs = fixtureLoadMs;
        report.passed = passed;
      });
      const built = await buildZk682Packet({ root: value.root, candidateCommit: value.commit, invokeCertification: false });
      const gate = built.gates.find(entry => entry.gateId === "headless-performance");
      assert.equal(gate.observations.fixtureLoadBudgetMs, 10000);
      assert.equal(gate.observations.fixtureLoadMs, fixtureLoadMs);
      assert.equal(gate.criteria.find(entry => entry.id === "startup-and-fixture-load").status, passed ? "pass" : "fail");
    } finally { rmSync(value.repository, { recursive: true, force: true }); }
  }
});

test("builder rejects old normalized budgets, raw budget drift and invalid source timings", async () => {
  for (const [mutate, error] of [
    [(source, report) => { report.budgets.fixtureLoadMilliseconds = 6000; }, /budgets differ from the pinned contract/],
    [source => { source.effective.budgets.fixtureLoadMilliseconds = 6000; }, /pinned workload\/budgets/],
    [source => { delete source.effective.budgets.fixtureLoadMilliseconds; }, /pinned workload\/budgets/],
    [source => { source.fixture = "perfFixture"; }, /pinned workload\/budgets/],
    ...[-1, null, NaN, Infinity, "1000"].map(timing => [source => { source.fixtureLoadMs = timing; }, /measurements disagree/]),
  ]) {
    const value = fixture();
    try {
      rewriteHeadless(value, mutate);
      await assert.rejects(() => buildZk682Packet({ root: value.root, candidateCommit: value.commit, invokeCertification: false }), error);
    } finally { rmSync(value.repository, { recursive: true, force: true }); }
  }
});

for (const kind of ["legacy-schema2", "old-schema3", "unknown-owner", "diagnostic-gating", "diagnostic-independent-run", "forged-late-summary"]) test(`builder rejects ${kind} save/load evidence`, async () => {
  const value = fixture();
  try {
    const report = supplemental("save-load-resource-stability", value.commit);
    const diagnostic = createZk682LegacySaveLoadDiagnostic(report);
    if (kind === "legacy-schema2") write(value.raw, "save-load-resource-stability.json", diagnostic.report);
    if (kind === "old-schema3") { report.schemaVersion = 3; write(value.raw, "save-load-resource-stability.json", report); }
    if (kind === "unknown-owner") { report.samples[2].ownedShimmer = { status: "unqualified", reason: "shimmer-owner" }; write(value.raw, "save-load-resource-stability.json", report); }
    if (kind === "diagnostic-gating") { diagnostic.productionGateAcceptance = true; write(value.raw, "save-load-first12-diagnostic.json", diagnostic); }
    if (kind === "diagnostic-independent-run") { diagnostic.report.samples[3].heap.runtimeUsedBytes++; write(value.raw, "save-load-first12-diagnostic.json", diagnostic); }
    if (kind === "forged-late-summary") { report.summary.lateHeapWindows[0].endGrowth++; write(value.raw, "save-load-resource-stability.json", report); }
    await assert.rejects(() => buildZk682Packet({ root: value.root, candidateCommit: value.commit, invokeCertification: false }), {
      "legacy-schema2": /identity\/schema mismatch/, "old-schema3": /identity\/schema mismatch/,
      "unknown-owner": /does not match raw/, "forged-late-summary": /does not match raw/,
      "diagnostic-gating": /diagnostic/, "diagnostic-independent-run": /diagnostic/,
    }[kind]);
  } finally { rmSync(value.repository, { recursive: true, force: true }); }
});

test("builder retains a red legacy first12 diagnostic without failing a green schema4 criterion", async () => {
  const value = fixture();
  try {
    const input = supplemental("save-load-resource-stability", value.commit);
    for (const sample of input.samples.slice(1)) sample.heap.runtimeUsedBytes = input.samples[0].heap.runtimeUsedBytes + 4_500_000;
    const report = createZk682StabilityReport(input), diagnostic = createZk682LegacySaveLoadDiagnostic(report);
    assert.equal(report.passed, true); assert.equal(diagnostic.report.passed, false);
    write(value.raw, "save-load-resource-stability.json", report); write(value.raw, "save-load-first12-diagnostic.json", diagnostic);
    const built = await buildZk682Packet({ root: value.root, candidateCommit: value.commit, invokeCertification: false });
    const stability = built.gates.find(gate => gate.gateId === "stability");
    assert.equal(stability.criteria.find(c => c.id === "save-load-resource-stability").status, "pass");
    assert(stability.artifacts.some(a => a.path.endsWith("save-load-first12-diagnostic.json")));
  } finally { rmSync(value.repository, { recursive: true, force: true }); }
});

test("builder carries observed spring/clear and rejects rehashed scenario invention or missing observation", async () => {
  const positive = fixture();
  try {
    const built = await buildZk682Packet({ root: positive.root, candidateCommit: positive.commit, invokeCertification: false });
    assert.deepEqual(built.gates.find(gate => gate.gateId === "headless-performance").observations.scenario,
      { holes: 36, golfers: 100, biome: "parkland", season: "spring", weather: "clear" });
  } finally { rmSync(positive.repository, { recursive: true, force: true }); }
  for (const mutate of [
    (_source, report) => { report.scenario.season = "summer"; },
    source => { delete source.scenarioObservation; },
    source => { source.scenarioObservation.holeSetups = 35; },
    source => { source.scenarioObservation.weatherBiome = "desert"; },
  ]) {
    const value = fixture();
    try {
      rewriteHeadless(value, mutate);
      await assert.rejects(() => buildZk682Packet({ root: value.root, candidateCommit: value.commit, invokeCertification: false }), /scenario/);
    } finally { rmSync(value.repository, { recursive: true, force: true }); }
  }
});
