import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Writable } from "node:stream";
import test from "node:test";
import vm from "node:vm";
import { m27ScenarioFromSource, observeM27Scenario } from "./m27-scenario-evidence.mjs";
import { flushM27PhaseLine, summarizeM27Phases } from "../src/game/render/m27PhaseObservation.mjs";
import { createPwaPersistenceReport } from "./pwa-save-evidence.mjs";
import { createZk682DesktopPersistenceReport } from "./zk682-desktop-persistence-contract.mjs";
import { ZK682_RESOURCE_GROWTH_THRESHOLDS, createZk682ResourceGrowthReport } from "./zk682-resource-growth-contract.mjs";
import { ZK682_STABILITY_THRESHOLDS, createZk682StabilityReport, createZk682LegacySaveLoadDiagnostic } from "./zk682-stability-contract.mjs";
import { ZK682_CERTIFICATION_ID, ZK682_CRITERIA, ZK682_GATE_CONTRACTS, ZK682_SCHEMA_VERSION, buildZk682Report, sha256, validateZk682EvidenceManifest } from "./zk682-certification-contract.mjs";

import { createStabilityProducer, ZK682_STABILITY_FIXTURE } from "./zk682-stability-producer.mjs";

const COMMIT = "1".repeat(40);
const scenarioObservationFixture = () => ({ schemaVersion: 1, phase: "after-timed-samples", holeSetups: 36, renderedGolfers: 100, onCourse: 100, biome: "parkland", season: "spring", weather: "clear", weatherBiome: "parkland", weatherSeason: "spring" });
const BUILD_ID = "12345678-1234-1234-1234-123456789abc";
const stabilityProducer = createStabilityProducer({ dev: false, prod: true, mode: "e2e", commit: COMMIT, buildId: BUILD_ID, privatePerfFixture: true, fixture: { ...ZK682_STABILITY_FIXTURE } }, COMMIT, BUILD_ID);
const LOCK = Buffer.from("lockfile fixture\n");
const NOW = "2026-09-29T12:00:00.000Z";
function write(root, path, value) {
  const absolute = join(root, path);
  mkdirSync(dirname(absolute), { recursive: true });
  const bytes = Buffer.isBuffer(value) ? value : Buffer.from(typeof value === "string" ? value : `${JSON.stringify(value, null, 2)}\n`);
  writeFileSync(absolute, bytes);
  return { path, sha256: sha256(bytes) };
}
const criterion = (id, status = "pass") => ({ id, status, summary: `${id} ${status}` });

function pwaReport() {
  const before = { courseHash: "deadbeef", week: 3, cash: 42000, terrainVersion: 7, economyVersion: 4, terrainCounts: { rough: 8 }, golferPositions: [[1, 2, 3]] };
  const stored = { driver: "indexeddb", database: "coursecraft-saves", objectStore: "kv", slotId: "quick-save", storageKey: "coursecraft_save_quick-save@1", saveSchemaVersion: 31, payloadBytes: 2048, payloadSha256: "a".repeat(64), localStorageFallbackKeys: [] };
  return createPwaPersistenceReport({
    candidateCommit: COMMIT, capturedAt: NOW, command: "fixture pwa",
    environment: { baseUrl: "https://candidate.invalid/", browser: "chromium", browserVersion: "fixture", buildCommit: COMMIT },
    before, storedBefore: stored, storedAfter: structuredClone(stored), after: { ...before, terrainVersion: 1, economyVersion: 1 },
  });
}

const userDataPath = "/tmp/coursecraft-zk682-user-data";
const storageKey = "coursecraft_save_zk682-desktop-persistence@1";
function phase(name, recovered = false) {
  return { schemaVersion: 1, phase: name, packaged: true, appVersion: "1.0.0-rc.6", userDataPath,
    security: { contextIsolation: true, sandbox: true, nodeIntegrationDisabled: true, webSecurity: true, preload: true },
    renderer: { schemaVersion: 1, phase: name, slotId: "zk682-desktop-persistence", storageKey, saveSchemaVersion: 31, sourceCanonicalHash: "1234abcd", loadedCanonicalHash: "1234abcd", canonicalEqual: true, rawPayloadBytes: 4096, nativePlatform: true, platformKind: "desktop", safeMode: false,
      recovery: recovered ? { key: storageKey, selected: `${storageKey}.json.bak1`, recovered: true, invalid: [`${storageKey}.json`] } : { key: storageKey, selected: `${storageKey}.json`, recovered: false, invalid: [] } } };
}
function desktopReport(platform, architecture, packageArtifact, executable) {
  return createZk682DesktopPersistenceReport({
    candidateCommit: COMMIT, capturedAt: NOW, platform, architecture, command: `fixture ${platform}`,
    packageArtifact, executable, userDataPath,
    filesystem: { activeRelativePath: "saves/fixture.json", activeMode: 0o600, validRevisionSha256: "b".repeat(64), backupSha256: "b".repeat(64), corruptedActiveSha256: "c".repeat(64) },
    phases: { write: phase("write"), verify: phase("verify"), recover: phase("recover", true) },
  });
}

const residency = { baseBundles: ["desert:high", "desert:low", "desert:medium", "links:high", "links:low", "links:medium", "parkland:high", "parkland:low", "parkland:medium"], seasonalOverlays: [], seasonalFrameMaps: [], materialFields: 20, pathMaterialFields: 4, seasonalMaterialFields: 0, parklandComposableFields: 8 };
function resourceReport() {
  const samples = Array.from({ length: 7 }, (_, cycle) => ({ cycle, exercised: { theme: "parkland", quality: "high" }, resources: { displayObjects: 2000, attachedTextures: 80, attachedTextureSources: 20, managedTextureSources: 48, canvasConnected: true }, heap: { runtimeUsedBytes: 40000000 + cycle * 20000 }, atlasResidency: structuredClone(residency) }));
  return createZk682ResourceGrowthReport({ source: { commit: COMMIT, mode: "e2e" }, capturedAt: NOW, command: "fixture resource", browser: { name: "chromium", version: "fixture", cdpHeap: true }, thresholds: ZK682_RESOURCE_GROWTH_THRESHOLDS, warmup: { baseBundles: residency.baseBundles, transitions: 9, routeTeardowns: 1 }, samples });
}
function supplemental(gate) {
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
  return createZk682StabilityReport({ producer: stabilityProducer, gate, candidateCommit: COMMIT, capturedAt: NOW, command: `fixture ${gate}`, browser: { name: "chromium", version: "fixture", cdpHeap: true }, thresholds: ZK682_STABILITY_THRESHOLDS[gate], samples, ...(gate === "save-load-resource-stability" ? { runtimeErrors: [] } : {}) });
}

function commandReceipt(receiptId, passed = true) {
  return { schemaVersion: 1, kind: "command-receipt", receiptId, candidateCommit: COMMIT, capturedAt: NOW, command: ["fixture", receiptId], exitCode: passed ? 0 : 1, durationMs: 10, passed };
}

const RECEIPTS = {
  "core-compatibility": ["core-build", "core-unit", "core-determinism", "core-reducer", "core-save", "core-platform-services"],
  "browser-pwa": ["browser-supported", "browser-golden", "browser-pwa"],
  "asset-delivery": ["asset-package-audit", "asset-unselected-biomes"],
  "headless-performance": ["headless-performance"],
};

function genericObservations(gateId, lowEndP95) {
  if (gateId === "core-compatibility") return { productionBuildPassed: true, unitTestsPassed: true, deterministicHashesPassed: true, reducerPassed: true, saveV25RoundTripPassed: true, historicalMigrationsPassed: true, platformServicesPassed: true };
  if (gateId === "asset-delivery") return { initialCriticalBytes: 7000000, selectedBiomeMaxBytes: 5000000, individualAtlasMaxBytes: 7000000, unselectedBiomeAtlasesUnloaded: true, packageSizeAndAssetAuditPassed: true };
  if (gateId === "headless-performance") return { physicalDevice: false, frameP95Asserted: false, frameP95Ms: 100, rendererWorkMs: 0.68, coldStartupMs: 1160, coldStartupBudgetMs: 5000, fixtureLoadMs: 4030, fixtureLoadBudgetMs: 10000, scenario: { holes: 36, golfers: 100, biome: "parkland", season: "spring", weather: "clear" } };
  return { physicalDevice: true, hardwareClass: gateId === "physical-midrange" ? "midrange" : "low-end", device: "Fixture GPU", operatingSystem: "Fixture OS", powerMode: "plugged-in", graphicsBackend: "WebGL2", frameP95Ms: gateId === "physical-midrange" ? 19 : lowEndP95, scenario: { holes: 36, golfers: 100, biome: "parkland", season: "spring", weather: "clear" } };
}

function fixture({ physical = false, lowEndP95 = 32, adjustment = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), "zk682-contract-"));
  const lockSha = sha256(LOCK);
  const descriptors = [];
  const gateIds = Object.entries(ZK682_GATE_CONTRACTS).filter(([, contract]) => contract.required || physical).map(([gateId]) => gateId);
  for (const gateId of gateIds) {
    let artifacts = [];
    let observations;
    if (gateId === "provenance") {
      artifacts = [write(root, "raw/browser-build.txt", "browser\n"), write(root, "raw/packaged-electron.txt", "desktop\n")];
      observations = { dependencyLockSha256: lockSha, buildArtifacts: [{ kind: "browser-build", ...artifacts[0] }, { kind: "packaged-electron", ...artifacts[1] }] };
    } else if (gateId === "browser-pwa") {
      const report = write(root, "raw/pwa.json", pwaReport());
      const receipts = RECEIPTS[gateId].map((id) => ({ receiptId: id, ...write(root, `raw/receipt-${id}.json`, commandReceipt(id)) }));
      artifacts = [report, ...receipts.map(({ receiptId: _receiptId, ...artifact }) => artifact)];
      observations = { browserPassed: true, goldenE2ePassed: true, offlineLaunchPassed: true, browsers: ["chromium", "firefox", "webkit"], offlineIndexedDbEvidence: report, receipts };
    } else if (gateId === "packaged-desktop") {
      const evidence = [];
      for (const [platform, architecture] of [["darwin", "arm64"], ["win32", "x64"]]) {
        const bundle = `artifacts/zk682/raw/desktop-${platform}-${architecture}`;
        const packageFile = write(root, `${bundle}/package/app.asar`, `${platform} package`);
        const executable = write(root, `${bundle}/executable/CourseCraft${platform === "win32" ? ".exe" : ""}`, `${platform} executable`);
        const manifest = write(root, `${bundle}/package-manifest.json`, { sourceCommit: COMMIT, platform, architecture, files: [{ path: packageFile.path, sha256: packageFile.sha256 }] });
        const report = write(root, `${bundle}/persistence.json`, desktopReport(platform, architecture, { ...packageFile, manifestPath: manifest.path, manifestSha256: manifest.sha256 }, executable));
        artifacts.push(packageFile, executable, manifest, report);
        evidence.push({ platform, architecture, ...report });
      }
      observations = { packagedElectronPassed: true, desktopPersistencePassed: true, platforms: ["darwin", "win32"], persistenceEvidence: evidence };
    } else if (gateId === "stability") {
      const resource = write(root, "raw/resource.json", resourceReport());
      const saveLoadReport = supplemental("save-load-resource-stability");
      const longSessionReport = supplemental("long-session-resource-stability");
      const interactionReport = supplemental("editing-overlay-sleep-recovery");
      const saveLoad = write(root, "raw/save-load.json", saveLoadReport);
      const first12Diagnostic = write(root, "raw/save-load-first12-diagnostic.json", createZk682LegacySaveLoadDiagnostic(saveLoadReport));
      const longSession = write(root, "raw/long-session.json", longSessionReport);
      const interaction = write(root, "raw/interaction.json", interactionReport);
      artifacts = [resource, saveLoad, first12Diagnostic, longSession, interaction];
      observations = { routeChangesStable: true, saveLoadsStable: true, longSessionStable: true, interactionRecoveryPassed: true, routeChanges: 6, saveLoads: saveLoadReport.observations.saveLoads, sessionMinutes: longSessionReport.observations.sessionMinutes, resourceGrowthEvidence: resource, saveLoadEvidence: saveLoad, saveLoadFirst12Diagnostic: first12Diagnostic, longSessionEvidence: longSession, interactionRecoveryEvidence: interaction };
    } else {
      artifacts = [write(root, `raw/${gateId}.txt`, `${gateId}\n`)];
      observations = genericObservations(gateId, lowEndP95);
      if (RECEIPTS[gateId]) {
        const receipts = RECEIPTS[gateId].map((id) => ({ receiptId: id, ...write(root, `raw/receipt-${id}.json`, commandReceipt(id)) }));
        artifacts.push(...receipts.map(({ receiptId: _receiptId, ...artifact }) => artifact));
        observations.receipts = receipts;
      }
      if (gateId === "asset-delivery") {
        const source = write(root, "raw/m35-asset-audit.json", { ok: true, initialCritical: { bytes: 7000000 }, dist: { bundles: { parkland: { high: { bytes: 5000000 } } } } });
        const browserBuild = write(root, "raw/browser-build.json", { entry: "fixture" });
        const typedEvidence = write(root, "raw/asset-delivery.json", { schemaVersion: 1, gate: "asset-delivery", candidateCommit: COMMIT, capturedAt: NOW, source, browserBuild, bundles: [{ theme: "parkland", tier: "high", bytes: 5000000 }], atlases: [{ path: "atlases/fixture.png", bytes: 7000000, sha256: "a".repeat(64) }], measurements: { initialCriticalBytes: 7000000, selectedBiomeMaxBytes: 5000000, individualAtlasMaxBytes: 7000000 }, passed: true });
        artifacts.push(source, browserBuild, typedEvidence);
        observations.typedEvidence = typedEvidence;
      }
      if (gateId === "headless-performance") {
        const source = write(root, "raw/headless-source.json", { version: 1, fixture: "m27Fixture", theme: "parkland", coldStartupMs: 1160, fixtureLoadMs: 4030, renderer: { p95Ms: 100, workMs: 0.68, golfers: 100 }, scenarioObservation: scenarioObservationFixture(), effective: { theme: "parkland", fixture: "m27Fixture", frameAssertion: false, budgets: { rendererWorkMilliseconds: 8, coldStartupMilliseconds: 5000, fixtureLoadMilliseconds: 10000 } } });
        const typedEvidence = write(root, "raw/headless-performance.json", { schemaVersion: 1, gate: "headless-performance", candidateCommit: COMMIT, capturedAt: NOW, source, budgets: { rendererWorkMilliseconds: 8, coldStartupMilliseconds: 5000, fixtureLoadMilliseconds: 10000 }, scenario: observations.scenario, measurements: { frameP95Ms: 100, rendererWorkMs: 0.68, coldStartupMs: 1160, fixtureLoadMs: 4030 }, physicalDevice: false, frameP95Asserted: false, passed: true });
        artifacts.push(source, typedEvidence);
        observations.typedEvidence = typedEvidence;
      }
      if (gateId === "physical-midrange" || gateId === "physical-lowend") {
        const rawPhysical = write(root, `raw/${gateId}.json`, { gate: gateId, hardwareClass: observations.hardwareClass, candidateCommit: COMMIT, frameP95Ms: observations.frameP95Ms, scenario: observations.scenario });
        artifacts.push(rawPhysical);
        observations.physicalEvidence = rawPhysical;
      }
    }
    const criteria = ZK682_CRITERIA.filter((entry) => entry.gate === gateId).map((entry) => criterion(entry.id, entry.requirement === "report-only" ? "report-only" : "pass"));
    const gate = { schemaVersion: ZK682_SCHEMA_VERSION, certificationId: ZK682_CERTIFICATION_ID, gateId, candidateCommit: COMMIT, classification: ZK682_GATE_CONTRACTS[gateId].classification, status: "pass", command: `fixture ${gateId}`, environment: { fixture: true }, criteria, observations, artifacts };
    descriptors.push({ gateId, ...write(root, `gates/${gateId}.json`, gate) });
  }
  const exceptions = adjustment ? [{ criterionId: "low-end-physical-p95", evidence: "Approved fixture.", playerImpact: "Revised minimum.", owner: "Release owner", followUpIssue: "ZK-405", approvedMinimumSpecAdjustment: true }] : [];
  const manifest = { schemaVersion: ZK682_SCHEMA_VERSION, certificationId: ZK682_CERTIFICATION_ID, candidateCommit: COMMIT, dependencyLock: { path: "package-lock.json", sha256: lockSha }, gateResults: descriptors, exceptions };
  return { root, manifest, options: { root, expectedCommit: COMMIT, commitExists: () => true, readCandidateFile: () => LOCK } };
}

const cleanup = (value) => rmSync(value.root, { recursive: true, force: true });
function rewriteGate(value, gateId, mutate) {
  const descriptor = value.manifest.gateResults.find((entry) => entry.gateId === gateId);
  const gate = JSON.parse(readFileSync(join(value.root, descriptor.path), "utf8"));
  mutate(gate);
  descriptor.sha256 = write(value.root, descriptor.path, gate).sha256;
}

test("valid typed machine evidence produces HOLD only for absent physical evidence", () => {
  const value = fixture();
  try {
    const report = buildZk682Report(value.manifest, value.options);
    assert.equal(report.decision, "HOLD");
    assert.equal(report.machinePassed, true);
    assert.deepEqual(report.blockers.map((entry) => entry.criterionId), ["midrange-physical-p95", "low-end-physical-p95"]);
  } finally { cleanup(value); }
});

test("complete physical evidence can produce GO", () => {
  const value = fixture({ physical: true });
  try { assert.equal(buildZk682Report(value.manifest, value.options).decision, "GO"); } finally { cleanup(value); }
});

test("rejects arbitrary text in place of typed PWA evidence", () => {
  const value = fixture();
  try {
    rewriteGate(value, "browser-pwa", (gate) => {
      const artifact = write(value.root, "raw/not-evidence.txt", "passed\n");
      gate.artifacts = [artifact];
      gate.observations.offlineIndexedDbEvidence = artifact;
    });
    assert(validateZk682EvidenceManifest(value.manifest, value.options).errors.some((error) => error.includes("typed evidence must be JSON")));
  } finally { cleanup(value); }
});

test("rejects local, short, stale, and mismatched producer commits", () => {
  for (const commit of ["local", "abc123", "2".repeat(40)]) {
    const value = fixture();
    try {
      rewriteGate(value, "stability", (gate) => {
        const reference = gate.observations.resourceGrowthEvidence;
        const report = JSON.parse(readFileSync(join(value.root, reference.path), "utf8"));
        report.source.commit = commit;
        const rewritten = write(value.root, reference.path, report);
        reference.sha256 = rewritten.sha256;
        gate.artifacts.find((entry) => entry.path === reference.path).sha256 = rewritten.sha256;
      });
      assert(validateZk682EvidenceManifest(value.manifest, value.options).errors.some((error) => error.includes("candidate commit mismatch")));
    } finally { cleanup(value); }
  }
});

test("certification rejects a passing renderer report without a cycle-zero baseline", () => {
  const value = fixture();
  try {
    rewriteGate(value, "stability", (gate) => {
      const reference = gate.observations.resourceGrowthEvidence;
      const report = JSON.parse(readFileSync(join(value.root, reference.path), "utf8"));
      for (const sample of report.samples) sample.cycle += 1;
      const rewritten = write(value.root, reference.path, report);
      reference.sha256 = rewritten.sha256;
      gate.artifacts.find((entry) => entry.path === reference.path).sha256 = rewritten.sha256;
    });
    const { errors } = validateZk682EvidenceManifest(value.manifest, value.options);
    assert(errors.some((error) => error.includes("declared renderer result does not match raw samples")));
  } finally { cleanup(value); }
});

test("rejects one-platform desktop evidence and wrong producer schemas", () => {
  const onePlatform = fixture();
  try {
    rewriteGate(onePlatform, "packaged-desktop", (gate) => gate.observations.persistenceEvidence.pop());
    assert(validateZk682EvidenceManifest(onePlatform.manifest, onePlatform.options).errors.some((error) => error.includes("exactly darwin and win32")));
  } finally { cleanup(onePlatform); }
  const wrongSchema = fixture();
  try {
    rewriteGate(wrongSchema, "browser-pwa", (gate) => {
      const reference = gate.observations.offlineIndexedDbEvidence;
      const report = JSON.parse(readFileSync(join(wrongSchema.root, reference.path), "utf8"));
      report.schemaVersion = 99;
      const rewritten = write(wrongSchema.root, reference.path, report);
      reference.sha256 = rewritten.sha256;
      gate.artifacts[0].sha256 = rewritten.sha256;
    });
    assert(validateZk682EvidenceManifest(wrongSchema.manifest, wrongSchema.options).errors.some((error) => error.includes("wrong PWA persistence schema")));
  } finally { cleanup(wrongSchema); }
});

test("rejects relaxed renderer thresholds and missing unrelated stability evidence", () => {
  const relaxed = fixture();
  try {
    rewriteGate(relaxed, "stability", (gate) => {
      const reference = gate.observations.resourceGrowthEvidence;
      const report = JSON.parse(readFileSync(join(relaxed.root, reference.path), "utf8"));
      report.thresholds.displayObjects.maxGrowth = 999;
      const rewritten = write(relaxed.root, reference.path, report);
      reference.sha256 = rewritten.sha256;
      gate.artifacts.find((entry) => entry.path === reference.path).sha256 = rewritten.sha256;
    });
    assert(validateZk682EvidenceManifest(relaxed.manifest, relaxed.options).errors.some((error) => error.includes("thresholds differ")));
  } finally { cleanup(relaxed); }
  const missing = fixture();
  try {
    rewriteGate(missing, "stability", (gate) => { delete gate.observations.longSessionEvidence; });
    assert(validateZk682EvidenceManifest(missing.manifest, missing.options).errors.some((error) => error.includes("longSessionEvidence")));
  } finally { cleanup(missing); }
});

test("rejects executable binding drift", () => {
  const value = fixture();
  try {
    rewriteGate(value, "packaged-desktop", (gate) => {
      const reference = gate.observations.persistenceEvidence[0];
      const report = JSON.parse(readFileSync(join(value.root, reference.path), "utf8"));
      report.executable.sha256 = "0".repeat(64);
      const rewritten = write(value.root, reference.path, report);
      reference.sha256 = rewritten.sha256;
      gate.artifacts.find((entry) => entry.path === reference.path).sha256 = rewritten.sha256;
    });
    assert(validateZk682EvidenceManifest(value.manifest, value.options).errors.some((error) => error.includes("executable must be a hash-bound raw artifact")));
  } finally { cleanup(value); }
});

test("wrong manifest commits, stale hashes, and missing machine gates are rejected", () => {
  const wrong = fixture();
  try {
    wrong.manifest.candidateCommit = "2".repeat(40);
    assert(validateZk682EvidenceManifest(wrong.manifest, wrong.options).errors.some((error) => error.includes("does not match expected commit")));
  } finally { cleanup(wrong); }
  const stale = fixture();
  try {
    stale.manifest.gateResults[0].sha256 = "0".repeat(64);
    assert(validateZk682EvidenceManifest(stale.manifest, stale.options).errors.some((error) => error.includes("gate result SHA-256 mismatch")));
  } finally { cleanup(stale); }
  const incomplete = fixture();
  try {
    incomplete.manifest.gateResults = incomplete.manifest.gateResults.filter((entry) => entry.gateId !== "stability");
    assert(validateZk682EvidenceManifest(incomplete.manifest, incomplete.options).errors.includes("missing required machine gate result: stability"));
  } finally { cleanup(incomplete); }
});

test("low-end evidence over budget needs a complete adjustment", () => {
  const unapproved = fixture({ physical: true, lowEndP95: 40 });
  try { assert.equal(buildZk682Report(unapproved.manifest, unapproved.options).decision, "HOLD"); } finally { cleanup(unapproved); }
  const approved = fixture({ physical: true, lowEndP95: 40, adjustment: true });
  try { assert.equal(buildZk682Report(approved.manifest, approved.options).decision, "GO"); } finally { cleanup(approved); }
});

test("a structurally valid typed failure produces HOLD instead of manifest invalid", () => {
  const value = fixture();
  try {
    rewriteGate(value, "stability", (gate) => {
      const reference = gate.observations.resourceGrowthEvidence;
      const prior = JSON.parse(readFileSync(join(value.root, reference.path), "utf8"));
      prior.samples.at(-1).resources.displayObjects += 100;
      const failed = createZk682ResourceGrowthReport({ source: prior.source, capturedAt: prior.capturedAt, command: prior.command, browser: prior.browser, thresholds: prior.thresholds, warmup: prior.warmup, samples: prior.samples });
      assert.equal(failed.passed, false);
      const rewritten = write(value.root, reference.path, failed);
      reference.sha256 = rewritten.sha256;
      gate.artifacts.find((entry) => entry.path === reference.path).sha256 = rewritten.sha256;
      gate.observations.routeChangesStable = false;
      gate.criteria.find((entry) => entry.id === "route-change-resource-stability").status = "fail";
      gate.status = "fail";
    });
    const report = buildZk682Report(value.manifest, value.options);
    assert.equal(report.decision, "HOLD");
    assert.equal(report.machinePassed, false);
    assert(report.blockers.some((blocker) => blocker.criterionId === "route-change-resource-stability"));
  } finally { cleanup(value); }
});

test("a schema-v4 save/load failure produces HOLD instead of manifest invalid", () => {
  const value = fixture();
  try {
    rewriteGate(value, "stability", (gate) => {
      const reference = gate.observations.saveLoadEvidence;
      const prior = JSON.parse(readFileSync(join(value.root, reference.path), "utf8"));
      prior.samples.at(-1).resources.attachedTextureSources += 2;
      const failed = createZk682StabilityReport({
        producer: prior.producer,
        gate: prior.gate,
        candidateCommit: prior.candidateCommit,
        capturedAt: prior.capturedAt,
        command: prior.command,
        browser: prior.browser,
        thresholds: prior.thresholds,
        samples: prior.samples,
        runtimeErrors: prior.runtimeErrors,
      });
      assert.equal(failed.passed, false);
      const rewritten = write(value.root, reference.path, failed);
      reference.sha256 = rewritten.sha256;
      gate.artifacts.find((entry) => entry.path === reference.path).sha256 = rewritten.sha256;
      gate.observations.saveLoadsStable = false;
      gate.criteria.find((entry) => entry.id === "save-load-resource-stability").status = "fail";
      gate.status = "fail";
    });
    const report = buildZk682Report(value.manifest, value.options);
    assert.equal(report.decision, "HOLD");
    assert.equal(report.machinePassed, false);
    assert(report.blockers.some((blocker) => blocker.criterionId === "save-load-resource-stability"));
  } finally { cleanup(value); }
});

test("rejects relaxed fixture budget and physical evidence that does not match its gate/scenario", () => {
  for (const budget of [6000, 10001]) {
    const relaxed = fixture();
    try {
      rewriteGate(relaxed, "headless-performance", (gate) => { gate.observations.fixtureLoadBudgetMs = budget; });
      assert(validateZk682EvidenceManifest(relaxed.manifest, relaxed.options).errors.some((error) => error.includes("fixture load budget must remain 10000 ms")));
    } finally { cleanup(relaxed); }
  }
  const mismatched = fixture({ physical: true });
  try {
    rewriteGate(mismatched, "physical-midrange", (gate) => { gate.observations.scenario.weather = "snow"; });
    const errors = validateZk682EvidenceManifest(mismatched.manifest, mismatched.options).errors;
    assert(errors.some((error) => error.includes("normalized observations disagree with typed physical evidence")));
    assert(errors.some((error) => error.includes("physical scenario must exactly match headless")));
  } finally { cleanup(mismatched); }
});


test("typed stability certification validates corrected producers and rejects false production claims", () => {
  const value = fixture();
  const buildId = "12345678-1234-1234-1234-123456789abc";
  const runtime = { dev: false, prod: true, mode: "e2e", commit: COMMIT, buildId, privatePerfFixture: true, fixture: { ...ZK682_STABILITY_FIXTURE } };
  try {
    const update = (mutate = report => report) => rewriteGate(value, "stability", gate => {
      const reference = gate.observations.saveLoadEvidence;
      const report = JSON.parse(readFileSync(join(value.root, reference.path), "utf8"));
      report.producer = createStabilityProducer(runtime, COMMIT, buildId);
      mutate(report);
      const rewritten = write(value.root, reference.path, report);
      reference.sha256 = rewritten.sha256;
      gate.artifacts.find(entry => entry.path === reference.path).sha256 = rewritten.sha256;
    });
    update();
    assert.deepEqual(validateZk682EvidenceManifest(value.manifest, value.options).errors, []);
    update(report => { delete report.producer; });
    assert.ok(validateZk682EvidenceManifest(value.manifest, value.options).errors.some(error => error.includes("attestation is required")));
    update(report => { report.producer.runtime.dev = true; });
    assert.ok(validateZk682EvidenceManifest(value.manifest, value.options).errors.some(error => error.includes("production-bundled e2e")));
  } finally { cleanup(value); }
});

function extractedPerfFinalDecision() {
  const source = readFileSync(new URL("./perf-smoke.mjs", import.meta.url), "utf8");
  const budgetDeclaration = 'const FIXTURE_LOAD_BUDGET_MS = PERF_FIXTURE === "m27Fixture" ? 10000 : 6000;';
  assert.equal(source.split(budgetDeclaration).length - 1, 1, "fixed fixture budget declaration must remain unique and exact");
  const start = source.indexOf("let failed = false;");
  assert.notEqual(start, -1, "actual final-decision anchor must exist");
  const tail = source.slice(start).trimEnd();
  assert.ok(tail.endsWith(");"), "actual final-decision tail must include the complete final log");
  for (const anchor of ["const gateValidation = {", "fixtureLoadWithinBudget,", "fixtureLoadMilliseconds: FIXTURE_LOAD_BUDGET_MS", "if (failed) process.exit(1);"]) {
    assert.ok(tail.includes(anchor), `actual final-decision tail is missing ${anchor}`);
  }
  return `${budgetDeclaration}\n${tail}`;
}

async function runExtractedPerfFinalDecision({ fixtureLoadMs, coldStartupMs = 2930, workMs = 1.6333333333909867, p95Ms = 100, assertFrame = false, fixture = "m27Fixture", m27Phases = false, scenarioObservation = scenarioObservationFixture() }) {
  let receiptBytes;
  let exitCode = 0;
  const errors = [];
  const phaseLines = [];
  const events = [];
  const capturedExit = new Error("captured process.exit");
  const stdout = new Writable({
    write(chunk, _encoding, callback) {
      phaseLines.push(String(chunk));
      events.push("phase-write");
      setImmediate(() => {
        events.push("phase-flushed");
        callback();
      });
    },
  });
  const sandbox = {
    fixtureLoadMs,
    coldStartupMs,
    perf: { workMs, p95Ms, golfers: 100 },
    scenarioObservation,
    STARTUP_BUDGET_MS: 5000,
    WORK_BUDGET_MS: 8,
    ASSERT_FRAME: assertFrame,
    BUDGET_MS: 33,
    PERF_FIXTURE: fixture,
    PERF_THEME: "parkland",
    M27_PHASES: m27Phases,
    phaseHost: null,
    phasePage: null,
    phaseClockBefore: null,
    phaseClockAfter: null,
    Buffer,
    summarizeM27Phases,
    flushM27PhaseLine,
    MEASURE_S: 20,
    WARMUP_S: 8,
    HEADED: false,
    browserEvidence: { fixture: true },
    OUTPUT_PATH: "/captured/perf-receipt.json",
    dirname: () => "/captured",
    mkdirSync() {},
    writeFileSync(_path, bytes) {
      receiptBytes = String(bytes);
      events.push("receipt-write");
    },
    console: { log() {}, error(message) { errors.push(String(message)); } },
    process: {
      env: {},
      stdout,
      exit(code) {
        exitCode = code;
        events.push("exit");
        throw capturedExit;
      },
    },
  };
  try {
    await vm.runInNewContext(`(async () => {\n${extractedPerfFinalDecision()}\n})()`, sandbox, { filename: "perf-smoke-actual-final-decision" });
    events.push("return");
  } catch (error) {
    if (error !== capturedExit) throw error;
  }
  assert.ok(receiptBytes, "actual final-decision tail must serialize its receipt before exit");
  return { exitCode, receipt: JSON.parse(receiptBytes), receiptBytes, errors, phaseLines, events };
}

test("actual perf final decision enforces the fixed unrounded fixture-load limit and reports truthful exit", async () => {
  for (const [fixtureLoadMs, expectedExit] of [
    [6000, 0], [6000.001, 0], [9999.999, 0], [10000, 0], [10000.001, 1], [10001, 1], [239435, 1],
    [Number.NaN, 1], [Number.POSITIVE_INFINITY, 1], [-0.001, 1],
  ]) {
    const { exitCode, receipt, errors } = await runExtractedPerfFinalDecision({ fixtureLoadMs });
    assert.equal(exitCode, expectedExit, `fixtureLoadMs=${String(fixtureLoadMs)}`);
    assert.equal(receipt.gateValidation.fixtureLoadWithinBudget, expectedExit === 0);
    assert.equal(receipt.effective.budgets.fixtureLoadMilliseconds, 10000);
    assert.equal(receipt.gateValidation.passed, exitCode === 0);
    assert.equal(receipt.version, 1);
    assert.equal(receipt.fixtureLoadMs, Number.isFinite(fixtureLoadMs) ? fixtureLoadMs : null);
    assert.deepEqual(Object.keys(receipt), ["version", "theme", "fixture", "coldStartupMs", "fixtureLoadMs", "renderer", "scenarioObservation", "effective", "physicalRun", "gateValidation"]);
    assert.equal(receipt.effective.budgets.rendererWorkMilliseconds, 8);
    assert.equal(receipt.effective.budgets.coldStartupMilliseconds, 5000);
    assert.equal(receipt.effective.budgets.frameMilliseconds, 33);
    if (expectedExit === 1 && (!Number.isFinite(fixtureLoadMs) || fixtureLoadMs < 0 || fixtureLoadMs > 10000)) {
      assert.ok(errors.some(message => message.includes("m27Fixture load") && message.includes("budget 10000ms") || message.includes("m27Fixture load timing") && message.includes("invalid")));
    }
  }
});

test("actual perf final decision preserves cold/work boundaries and optional frame reporting", async () => {
  for (const [coldStartupMs, workMs, expectedExit] of [
    [5000, 8, 0], [5000.001, 8, 1], [5000, 8.001, 1],
  ]) {
    const { exitCode, receipt } = await runExtractedPerfFinalDecision({ fixtureLoadMs: 6000, coldStartupMs, workMs });
    assert.equal(exitCode, expectedExit);
    assert.equal(receipt.gateValidation.passed, exitCode === 0);
  }
  const reportOnlyFrame = await runExtractedPerfFinalDecision({ fixtureLoadMs: 6000, p95Ms: 100, assertFrame: false });
  assert.equal(reportOnlyFrame.exitCode, 0);
  assert.equal(reportOnlyFrame.receipt.gateValidation.frameWithinBudget, null);
  const assertedFrame = await runExtractedPerfFinalDecision({ fixtureLoadMs: 6000, p95Ms: 100, assertFrame: true });
  assert.equal(assertedFrame.exitCode, 1);
  assert.equal(assertedFrame.receipt.gateValidation.frameWithinBudget, false);
  assert.equal(assertedFrame.receipt.gateValidation.passed, false);
});

test("actual default perf fixture retains its 6000 ms ceiling", async () => {
  for (const [fixtureLoadMs, expectedExit] of [[6000, 0], [6000.001, 1], [10000, 1]]) {
    const { exitCode, receipt } = await runExtractedPerfFinalDecision({ fixtureLoadMs, fixture: "perfFixture" });
    assert.equal(Object.hasOwn(receipt, "scenarioObservation"), false);
    assert.equal(exitCode, expectedExit);
    assert.equal(receipt.fixture, "perfFixture");
    assert.equal(receipt.effective.budgets.fixtureLoadMilliseconds, 6000);
  }
});

test("actual M27 phase diagnostics preserve the raw receipt and flush before return or failure", async () => {
  for (const [fixtureLoadMs, exitCode, terminal] of [[10000, 0, "return"], [10000.001, 1, "exit"]]) {
    const off = await runExtractedPerfFinalDecision({ fixtureLoadMs });
    const on = await runExtractedPerfFinalDecision({ fixtureLoadMs, m27Phases: true });
    assert.equal(off.exitCode, exitCode);
    assert.equal(on.exitCode, exitCode);
    assert.equal(on.receiptBytes, off.receiptBytes);
    assert.deepEqual(on.errors, off.errors);
    assert.deepEqual(off.phaseLines, []);
    assert.deepEqual(off.events, ["receipt-write", terminal]);
    assert.deepEqual(on.events, ["receipt-write", "phase-write", "phase-flushed", terminal]);
    assert.equal(on.phaseLines.length, 1);
    const prefix = "[perf-smoke] m27-phase ";
    assert.ok(on.phaseLines[0].startsWith(prefix) && on.phaseLines[0].endsWith("\n"));
    assert.deepEqual(JSON.parse(on.phaseLines[0].slice(prefix.length)), {
      schema: "coursecraft-m27-phase-v1", status: "inconclusive", reason: "host-stamps", fixtureLoadMs,
    });
  }
});

// Execute the collector's actual headless block with an in-memory producer
// receipt. No build, browser, filesystem capture, or candidate run is needed.
function collectHeadlessReceipt(performance) {
  const source = readFileSync(new URL("./zk682-collect-linux-evidence.mjs", import.meta.url), "utf8");
  const start = source.indexOf("const performanceSource = copyJson(");
  assert.notEqual(start, -1);
  let report;
  vm.runInNewContext(source.slice(start), {
    root: "/fixture", rawRoot: "/fixture/raw", candidateCommit: COMMIT, join, m27ScenarioFromSource,
    copyJson: () => ({ value: performance, reference: { path: "raw/source.json", sha256: "a".repeat(64) } }),
    writeJson: (_path, value) => { report = JSON.parse(JSON.stringify(value)); },
  }, { filename: "zk682-actual-headless-collector" });
  assert.ok(report);
  return report;
}

test("actual collector agrees with producer at the M27 boundary and rejects invalid timing or identity", async () => {
  for (const [fixtureLoadMs, expected] of [[10000, true], [10000.001, false], [-0.001, false], [NaN, false], [Infinity, false]]) {
    const producer = await runExtractedPerfFinalDecision({ fixtureLoadMs });
    const collected = collectHeadlessReceipt(producer.receipt);
    assert.equal(collected.passed, expected, String(fixtureLoadMs));
    assert.equal(collected.budgets.fixtureLoadMilliseconds, 10000);
    assert.equal(collected.measurements.fixtureLoadMs, producer.receipt.fixtureLoadMs);
  }
  for (const mutate of [
    receipt => { receipt.effective.budgets.fixtureLoadMilliseconds = 6000; },
    receipt => { delete receipt.effective.budgets.fixtureLoadMilliseconds; },
    receipt => { receipt.fixture = "perfFixture"; },
    receipt => { receipt.effective.fixture = "perfFixture"; },
    receipt => { receipt.version = 0; },
    receipt => { receipt.fixtureLoadMs = "1000"; },
  ]) {
    const { receipt } = await runExtractedPerfFinalDecision({ fixtureLoadMs: 1000 });
    mutate(receipt);
    if (receipt.fixture !== "m27Fixture" || receipt.effective.fixture !== "m27Fixture") assert.throws(() => collectHeadlessReceipt(receipt), /M27 scenario/);
    else assert.equal(collectHeadlessReceipt(receipt).passed, false);
  }
});

function rewriteHeadlessEvidence(value, mutate) {
  rewriteGate(value, "headless-performance", gate => {
    const report = JSON.parse(readFileSync(join(value.root, gate.observations.typedEvidence.path), "utf8"));
    const source = JSON.parse(readFileSync(join(value.root, report.source.path), "utf8"));
    mutate(source, report, gate);
    report.source = write(value.root, report.source.path, source);
    const typed = write(value.root, gate.observations.typedEvidence.path, report);
    gate.observations.typedEvidence = typed;
    gate.artifacts = gate.artifacts.map(reference => reference.path === typed.path ? typed : reference.path === report.source.path ? report.source : reference);
  });
}

test("certification preserves exact M27 boundary and records over-ceiling evidence as failure", () => {
  for (const [fixtureLoadMs, passed] of [[10000, true], [10000.001, false]]) {
    const value = fixture();
    try {
      rewriteHeadlessEvidence(value, (source, report, gate) => {
        source.fixtureLoadMs = report.measurements.fixtureLoadMs = gate.observations.fixtureLoadMs = fixtureLoadMs;
        report.passed = passed;
        gate.criteria.find(entry => entry.id === "startup-and-fixture-load").status = passed ? "pass" : "fail";
        gate.status = passed ? "pass" : "fail";
      });
      assert.deepEqual(validateZk682EvidenceManifest(value.manifest, value.options).errors, []);
      const report = buildZk682Report(value.manifest, value.options);
      assert.equal(report.machinePassed, passed);
      if (!passed) assert.ok(report.blockers.some(entry => entry.criterionId === "startup-and-fixture-load"));
    } finally { cleanup(value); }
  }
});

test("certification rejects invalid raw timings and old or missing M27 budget declarations", () => {
  for (const [mutate, error] of [
    [(source, report) => { report.budgets.fixtureLoadMilliseconds = 6000; }, "8/5000/10000"],
    [source => { source.effective.budgets.fixtureLoadMilliseconds = 6000; }, "workload/budgets are not pinned"],
    [source => { delete source.effective.budgets.fixtureLoadMilliseconds; }, "workload/budgets are not pinned"],
    [source => { source.fixture = "perfFixture"; }, "workload/budgets are not pinned"],
    ...[-1, null, NaN, Infinity, "1000"].map(timing => [source => { source.fixtureLoadMs = timing; }, "measurements disagree"]),
  ]) {
    const value = fixture();
    try {
      rewriteHeadlessEvidence(value, mutate);
      assert.ok(validateZk682EvidenceManifest(value.manifest, value.options).errors.some(message => message.includes(error)), error);
    } finally { cleanup(value); }
  }
});

for (const kind of ["legacy-schema2", "old-schema3", "unknown-owner", "diagnostic-gating", "diagnostic-independent-run", "forged-late-summary"]) test(`certification rejects ${kind} save/load evidence`, () => {
  const value = fixture();
  try {
    rewriteGate(value, "stability", gate => {
      const diagnosticKind = kind.startsWith("diagnostic");
      const reference = diagnosticKind ? gate.observations.saveLoadFirst12Diagnostic : gate.observations.saveLoadEvidence;
      let report = JSON.parse(readFileSync(join(value.root, reference.path), "utf8"));
      if (kind === "legacy-schema2") report = createZk682LegacySaveLoadDiagnostic(report).report;
      if (kind === "old-schema3") report.schemaVersion = 3;
      if (kind === "unknown-owner") report.samples[2].ownedShimmer = { status: "unqualified", reason: "shimmer-owner" };
      if (kind === "diagnostic-gating") report.productionGateAcceptance = true;
      if (kind === "diagnostic-independent-run") report.report.samples[3].heap.runtimeUsedBytes++;
      if (kind === "forged-late-summary") report.summary.lateHeapWindows[1].endGrowth++;
      const bound = write(value.root, reference.path, report); reference.sha256 = bound.sha256;
      gate.artifacts.find(a => a.path === reference.path).sha256 = bound.sha256;
    });
    const errors = validateZk682EvidenceManifest(value.manifest, value.options).errors;
    const expected = {
      "legacy-schema2": "schema-4 is required for machine acceptance",
      "old-schema3": "wrong supplemental stability schema",
      "unknown-owner": "declared supplemental result does not match raw samples",
      "diagnostic-gating": "legacy first12 diagnostic must be explicitly non-gating",
      "diagnostic-independent-run": "legacy first12 diagnostic must bind the machine run",
      "forged-late-summary": "declared supplemental result does not match raw samples",
    }[kind];
    assert(errors.some(error => error.includes(expected)), errors.join("\n"));
  } finally { cleanup(value); }
});

test("actual post-sample M27 reader records spring/clear and observed workload counts", () => {
  const game = { course: { holeSetups: Array.from({ length: 36 }, () => ({})), theme: "parkland" },
    simulation: { onCourse: 100 }, seasons: { calendar: { season: "spring" }, weather: { kind: "clear", theme: "parkland", season: "spring" } } };
  const raw = vm.runInNewContext(`(${observeM27Scenario.toString()})()`, {
    window: { render_game_to_text: () => JSON.stringify(game), __ccPerf: { golfers: 100 } },
  });
  assert.deepEqual(JSON.parse(JSON.stringify(raw)), scenarioObservationFixture());
  const source = { fixture: "m27Fixture", theme: "parkland", effective: { fixture: "m27Fixture", theme: "parkland" }, renderer: { golfers: 100 }, scenarioObservation: raw };
  assert.deepEqual(m27ScenarioFromSource(source), { holes: 36, golfers: 100, biome: "parkland", season: "spring", weather: "clear" });
  source.scenarioObservation = { ...raw, season: "winter", weatherSeason: "winter", weather: "frost" };
  assert.equal(m27ScenarioFromSource(source).season, "winter");
  assert.equal(m27ScenarioFromSource(source).weather, "frost");
  assert.equal(vm.runInNewContext(`(${observeM27Scenario.toString()})()`, { window: { render_game_to_text: () => "invalid" } }), null);
  const producer = readFileSync(new URL("./perf-smoke.mjs", import.meta.url), "utf8");
  const observed = producer.indexOf('const scenarioObservation = PERF_FIXTURE === "m27Fixture" ? await page.evaluate(observeM27Scenario) : null;');
  assert.ok(observed > producer.indexOf("const perf = await page.evaluate"));
  assert.ok(observed > producer.indexOf("const phaseClockAfter ="));
  assert.ok(observed < producer.indexOf("await browser.close();", observed));
});

test("actual collector fails closed on missing or contradictory observed scenario", async () => {
  const { receipt } = await runExtractedPerfFinalDecision({ fixtureLoadMs: 9000 });
  assert.deepEqual(collectHeadlessReceipt(receipt).scenario, { holes: 36, golfers: 100, biome: "parkland", season: "spring", weather: "clear" });
  for (const mutate of [
    value => { delete value.scenarioObservation; },
    value => { value.scenarioObservation = null; },
    value => { value.scenarioObservation.holeSetups = 35; },
    value => { value.scenarioObservation.renderedGolfers = "100"; },
    value => { value.scenarioObservation.onCourse = 99; },
    value => { value.renderer.golfers = 99; },
    value => { value.scenarioObservation.biome = "desert"; },
    value => { value.scenarioObservation.season = "summer"; },
    value => { value.scenarioObservation.weather = "invented"; },
    value => { value.scenarioObservation.phase = "before-timed-samples"; },
  ]) {
    const altered = structuredClone(receipt); mutate(altered);
    assert.throws(() => collectHeadlessReceipt(altered), /M27 scenario/);
  }
});

test("certification rejects rehashed forged normalized scenario and missing raw observations", () => {
  for (const mutate of [
    (_source, report, gate) => { report.scenario.season = gate.observations.scenario.season = "summer"; },
    source => { delete source.scenarioObservation; },
    source => { source.scenarioObservation.onCourse = 99; },
  ]) {
    const value = fixture();
    try {
      rewriteHeadlessEvidence(value, mutate);
      assert.ok(validateZk682EvidenceManifest(value.manifest, value.options).errors.some(error => /scenario/.test(error)));
    } finally { cleanup(value); }
  }
});
