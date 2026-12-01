import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { verifyZk682WorkflowReport } from "./zk682-workflow-verdict.mjs";

const COMMIT = "a".repeat(40);
const workflowPath = fileURLToPath(new URL("../../.github/workflows/zk682-certification.yml", import.meta.url));
const workflow = readFileSync(workflowPath, "utf8");
const jobsText = workflow.split("\njobs:\n")[1];

function jobBlock(jobId, nextJobId) {
  const start = jobsText.indexOf(`  ${jobId}:\n`);
  assert.notEqual(start, -1, `missing ${jobId} job`);
  const end = nextJobId ? jobsText.indexOf(`  ${nextJobId}:\n`, start + 1) : jobsText.length;
  assert.notEqual(end, -1, `missing ${nextJobId} job boundary`);
  return jobsText.slice(start, end);
}

test("workflow is manual-only and requires one full candidate input", () => {
  const triggers = workflow.slice(0, workflow.indexOf("\npermissions:"));
  assert.match(triggers, /workflow_dispatch:\n    inputs:\n      candidate_sha:/);
  assert.match(triggers, /candidate_sha:[\s\S]*?required: true[\s\S]*?type: string/);
  assert.doesNotMatch(triggers, /^  (?:push|pull_request|schedule):/m);
  assert.doesNotMatch(workflow, /github\.sha|GITHUB_SHA/);
});

test("every job checks out, verifies, and binds the requested full SHA", () => {
  const jobs = [["linux-evidence", "native-evidence"], ["native-evidence", "aggregate"], ["aggregate", null]];
  for (const [jobId, nextJobId] of jobs) {
    const block = jobBlock(jobId, nextJobId);
    assert.match(block, /ZK682_EXPECTED_COMMIT: \$\{\{ inputs\.candidate_sha \}\}/);
    assert.match(block, /uses: actions\/checkout@v4[\s\S]*?ref: \$\{\{ inputs\.candidate_sha \}\}/);
    assert.match(block, /Verify exact candidate checkout[\s\S]*?\^\[0-9a-f\]\{40\}\$[\s\S]*?git rev-parse HEAD/);
  }
});

test("Linux stability captures pristine candidate source before browser gates", () => {
  const linux = jobBlock("linux-evidence", "native-evidence");
  const pristineOrder = [
    "      - run: npx playwright install --with-deps chromium firefox webkit",
    "      - name: Collect supplemental stability evidence",
    "        id: supplemental-stability",
    "        continue-on-error: true",
    '        run: npm run test:stability -- --expected-commit "$ZK682_EXPECTED_COMMIT"',
    "      - name: Retain supplemental stability Playwright diagnostics",
    "        if: always() && steps.supplemental-stability.outcome != 'skipped'",
    "        continue-on-error: true",
    "        uses: actions/upload-artifact@v4",
    "        with:",
    "          name: zk682-stability-diagnostics-${{ inputs.candidate_sha }}-run-${{ github.run_id }}-attempt-${{ github.run_attempt }}",
    "          path: simgolf-lite/artifacts/zk682/stability-diagnostics",
    "          if-no-files-found: warn",
    "          retention-days: 90",
    "      - name: Production build receipt",
  ].join("\n");
  assert.ok(linux.includes(pristineOrder), "stability must run immediately after browser installation and before build or other gates");
  assert.equal(linux.split("- name: Collect supplemental stability evidence").length - 1, 1);
  assert.ok(linux.indexOf("- name: Upload exact-candidate Linux evidence") > linux.indexOf("- name: Collect renderer resource-growth evidence"));
  const linuxUpload = linux.slice(linux.indexOf("- name: Upload exact-candidate Linux evidence"));
  assert.match(linuxUpload, /if: always\(\)/);
  assert.match(linuxUpload, /^          path: simgolf-lite\/artifacts\/zk682\/raw$/m);
  assert.doesNotMatch(jobBlock("aggregate", null), /zk682-stability-diagnostics|stability-diagnostics|test-results/);
});

test("supported-browser failure evidence is retained before another Playwright command", () => {
  const linux = jobBlock("linux-evidence", "native-evidence");
  const steps = linux.split("\n      - name: ");
  const supportedIndex = steps.findIndex((step) => step.startsWith("Supported-browser receipt\n"));
  assert.ok(supportedIndex > 0, "missing supported-browser receipt step");
  const supported = steps[supportedIndex];
  assert.match(supported, /\n        id: supported-browser\n/);
  assert.match(supported, /\n          DEBUG: "pw:browser"\n/);
  assert.match(supported, /--id browser-supported \\\n +--output artifacts\/zk682\/raw\/browser-supported\.json \\\n +--candidate "\$ZK682_EXPECTED_COMMIT"/);
  assert.equal(workflow.match(/^[ \t]*DEBUG:/gm)?.length, 1);
  assert.doesNotMatch(supported, /continue-on-error/);

  const diagnostic = steps[supportedIndex + 1];
  assert.ok(steps[supportedIndex + 2]?.startsWith("Golden browser receipt\n"));
  assert.equal(diagnostic, [
    "Retain supported-browser diagnostics",
    "        if: always() && steps.supported-browser.outcome != 'skipped'",
    "        continue-on-error: true",
    "        uses: actions/upload-artifact@v4",
    "        with:",
    "          name: zk682-supported-browser-diagnostics-${{ inputs.candidate_sha }}-run-${{ github.run_id }}-attempt-${{ github.run_attempt }}",
    "          path: |",
    "            simgolf-lite/artifacts/zk682/raw/browser-supported.json",
    ...["m28-release-candidate", "m47-certification"].flatMap((file) =>
      ["trace.zip", "video*.webm", "error-context.md", "test-failed-*.png"]
        .map((artifact) => `            simgolf-lite/test-results/zk682-supported-browser/*/${file}.e2e.ts-*/${artifact}`)),
    "          if-no-files-found: warn",
    "          retention-days: 7",
  ].join("\n"));
  assert.doesNotMatch(jobBlock("aggregate", null), /zk682-supported-browser-diagnostics-|test-results/);
});

test("supported-browser receipt runs both groups and preserves the first failure", {
  skip: process.platform === "win32" ? "The browser receipt runs in Bash on Linux." : false,
}, async (t) => {
  const supported = jobBlock("linux-evidence", "native-evidence").split("\n      - name: ")
    .find((step) => step.startsWith("Supported-browser receipt\n"));
  const script = supported?.match(/-- bash -lc '\n([\s\S]*)\n {12}'\s*$/)?.[1];
  assert.ok(script, "missing supported-browser Bash command");

  const program = [
    'npm() { printf "%s\\n" npm "$@"; return "$ZK682_TEST_CHROME_WEBKIT_STATUS"; }',
    'xvfb-run() { printf "%s\\n" xvfb-run "$@"; return "$ZK682_TEST_FIREFOX_STATUS"; }',
    script,
  ].join("\n");
  const commonArgs = ["run", "test:release:browsers", "--", "--grep-invert", "ZK-813"];
  const expected = [
    "npm", ...commonArgs, "--project=chrome-stable", "--project=webkit-safari-proxy", "--workers=1",
    "--output=test-results/zk682-supported-browser/chrome-webkit",
    "xvfb-run", "--auto-servernum", "npm", ...commonArgs, "--project=firefox", "--workers=1", "--headed",
    "--output=test-results/zk682-supported-browser/firefox",
  ];
  for (const [chromeWebkit, firefox, aggregate] of [[0, 0, 0], [17, 0, 17], [0, 23, 23], [17, 23, 17]]) {
    await t.test(`Chrome/WebKit ${chromeWebkit}, Firefox ${firefox}`, () => {
      const result = spawnSync("/bin/bash", ["--noprofile", "--norc", "-e", "-c", program], {
        encoding: "utf8",
        timeout: 5_000,
        env: {
          ZK682_TEST_CHROME_WEBKIT_STATUS: String(chromeWebkit),
          ZK682_TEST_FIREFOX_STATUS: String(firefox),
        },
      });
      assert.ifError(result.error);
      assert.equal(result.status, aggregate, result.stderr);
      assert.deepEqual(result.stdout.trimEnd().split("\n"), expected);
    });
  }
});

test("M27 phase diagnostics are scoped to the existing Parkland performance receipt", () => {
  const linux = jobBlock("linux-evidence", "native-evidence");
  const performance = linux.split("\n      - name: ")
    .find((step) => step.startsWith("Headless performance receipt\n"));
  assert.ok(performance);
  assert.match(performance, /^Headless performance receipt\n        env:\n          PERF_FIXTURE_READY_TIMEOUT_MS: "300000"\n          PERF_FIXTURE: m27\n          PERF_THEME: parkland\n          PERF_M27_PHASE_DIAGNOSTICS: "1"\n        run: >-\n/);
  assert.match(performance, /-- npm run test:perf\n?$/);
  assert.equal(workflow.match(/PERF_M27_PHASE_DIAGNOSTICS:/g)?.length, 1);
});

test("native darwin arm64 evidence uses the supported macOS 15 runner", () => {
  const native = jobBlock("native-evidence", "aggregate");
  const matrix = native.slice(native.indexOf("      matrix:\n"), native.indexOf("    steps:\n"));
  assert.match(matrix, /- os: macos-15\n            platform: darwin\n            architecture: arm64/);
  assert.doesNotMatch(matrix, /macos-14/);
  assert.match(matrix, /- os: windows-2022\n            platform: win32\n            architecture: x64/);
});

test("Windows disables checkout newline conversion before the native checkout", () => {
  const native = jobBlock("native-evidence", "aggregate");
  const normalization = native.indexOf("- name: Disable Windows checkout newline conversion");
  const checkout = native.indexOf("- name: Checkout exact candidate");
  assert.notEqual(normalization, -1);
  assert.notEqual(checkout, -1);
  assert(normalization < checkout, "Windows newline normalization must run before checkout");
  assert.match(native.slice(normalization, checkout), /if: runner\.os == 'Windows'[\s\S]*?working-directory: \$\{\{ github\.workspace \}\}[\s\S]*?git config --global core\.autocrlf false/);
});

test("same-run aggregation names and retention are exact", () => {
  const linux = jobBlock("linux-evidence", "native-evidence");
  const native = jobBlock("native-evidence", "aggregate");
  const aggregate = jobBlock("aggregate", null);
  assert.match(linux, /name: zk682-linux-evidence-\$\{\{ inputs\.candidate_sha \}\}[\s\S]*?retention-days: 90/);
  assert.match(native, /name: zk682-native-evidence-\$\{\{ matrix\.platform \}\}-\$\{\{ matrix\.architecture \}\}-\$\{\{ inputs\.candidate_sha \}\}[\s\S]*?retention-days: 90/);
  assert.match(native, /name: coursecraft-\$\{\{ matrix\.platform \}\}-\$\{\{ matrix\.architecture \}\}-unsigned-\$\{\{ inputs\.candidate_sha \}\}[\s\S]*?retention-days: 30/);
  for (const name of [
    "zk682-linux-evidence-${{ inputs.candidate_sha }}",
    "zk682-native-evidence-darwin-arm64-${{ inputs.candidate_sha }}",
    "zk682-native-evidence-win32-x64-${{ inputs.candidate_sha }}",
  ]) assert.ok(aggregate.includes(`name: ${name}`));
  assert.match(aggregate, /npm run release:build:zk682/);
  assert.match(aggregate, /name: zk682-certification-packet-\$\{\{ inputs\.candidate_sha \}\}[\s\S]*?retention-days: 90/);
  assert.match(aggregate, /if: always\(\)[\s\S]*?Require passing machine gates and physical-only blockers/);
});

test("workflow verdict accepts GO or a physical-only HOLD", () => {
  const hold = verifyZk682WorkflowReport({ candidateCommit: COMMIT, machinePassed: true, decision: "HOLD", blockers: [
    { criterionId: "midrange-physical-p95" },
    { criterionId: "low-end-physical-p95" },
  ] }, COMMIT);
  assert.deepEqual(hold, { valid: true, errors: [] });
  assert.equal(verifyZk682WorkflowReport({ candidateCommit: COMMIT, machinePassed: true, decision: "GO", blockers: [] }, COMMIT).valid, true);
});

test("workflow verdict rejects candidate drift, machine failures, and non-physical blockers", () => {
  assert.equal(verifyZk682WorkflowReport({ candidateCommit: "b".repeat(40), machinePassed: true, decision: "GO", blockers: [] }, COMMIT).valid, false);
  assert.equal(verifyZk682WorkflowReport({ candidateCommit: COMMIT, machinePassed: false, decision: "HOLD", blockers: [{ criterionId: "core-build" }] }, COMMIT).valid, false);
  assert.equal(verifyZk682WorkflowReport({ candidateCommit: COMMIT, machinePassed: true, decision: "HOLD", blockers: [{ criterionId: "core-build" }] }, COMMIT).valid, false);
});
