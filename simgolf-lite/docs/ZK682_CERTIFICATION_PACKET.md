# ZK-682 exact-candidate certification packet

The packet builder is fail-closed and accepts one immutable candidate only.

```sh
ZK682_EXPECTED_COMMIT=<full-40-character-sha> npm run release:build:zk682 -- \
  --candidate "$ZK682_EXPECTED_COMMIT" \
  --evidence-root artifacts/zk682/raw
```

The evidence root is fixed. The command rejects a short or different SHA, a
checkout whose `HEAD` differs from the candidate, a working `package-lock.json`
that differs from the candidate blob, missing or unbound raw files, stale
hashes, relaxed thresholds, candidate drift, and reports whose declared result
differs from recomputation.

The builder writes normalized gates to `release/zk682/gates/`, writes
`release/zk682/evidence-manifest.json`, and invokes
`npm run release:certify:zk682`. A passing machine packet without physical
evidence produces `HOLD` whose only blockers are `midrange-physical-p95` and
`low-end-physical-p95`. A structurally valid failed machine report is retained
as a failed criterion and HOLD, not misclassified as malformed evidence.

## Required raw evidence

- `pwa-indexeddb.json`
- `desktop-darwin-arm64/` and `desktop-win32-x64/`, each containing
  `persistence.json`, `package-manifest.json`, package `app.asar`, and executable
- `renderer-resource-growth.json`
- `save-load-resource-stability.json` (schema 4, 49 samples / 48 real loads)
- `save-load-first12-diagnostic.json` (required hash-bound, explicitly non-gating schema-2 history)
- `long-session-resource-stability.json`
- `editing-overlay-sleep-recovery.json`
- `zk682-stability-final.png` when emitted by the stability producer
- `asset-delivery.json`, `m35-asset-audit.json`, and
  `browser-build-manifest.json`
- `headless-performance.json` and `headless-performance-source.json`
- every command receipt named by `ZK682_PACKET_RECEIPTS`

Save/load machine evidence must use the approved schema-4 contract. Whole-curve
peak ≤8,388,608 B and endpoint ≤6,291,456 B; each inclusive rebased window 24–36
and 36–48 must end ≤524,288 B above its baseline with OLS slope ≤65,536 B/sample.
Exactly 49 contiguous samples, full canonical state/hash, High, empty console/page
errors and exact production producer identity are required. Every raw renderer
resource counter stays in evidence. The managed source count must stay flat
after subtracting the exact qualified scene-owned shimmer's zero or one
registration. All other resource counters must stay flat. The builder and
certification validator recompute every bound and reject older save/load
schemas. Long-session/recovery remain schema 2.

The first-12 diagnostic binds the same run's raw samples, producer and browser,
with only the new ownership field removed. Its schema-2 result is diagnostic
history independent of schema-4 machine acceptance.
Two fresh zero-retry full stability runs and integration checks precede the
hosted packet. Existing red reports are never rewritten.

Run `node scripts/zk682-collect-linux-evidence.mjs` after the production build
and pinned M27 performance run. The headless contract fixes renderer work at 8
ms, cold startup at 5000 ms, and M27 fixture load at a 10000 ms hard ceiling.
M27 retains a 6000 ms optimization target; the smaller default `perfFixture`
retains its 6000 ms ceiling. Raw producer evidence must declare the M27 10000 ms
budget; an old 6000 ms declaration cannot be wrapped as current evidence.
Fixture timings retain their measured precision so an over-limit load cannot
round down to a pass. Headless frame p95 is report-only. Existing failed receipts
remain historical failures; this policy requires fresh candidate evidence.

Optional physical reports are `physical-midrange.json` and
`physical-lowend.json`. Their `hardwareClass` must match the gate and their
36-hole/100-golfer biome/season/weather scenario must exactly equal the
headless scenario.

## Command receipts

Use `scripts/zk682-run-command-receipt.mjs` to execute each command. It records
the actual exit code and derives `passed`; callers cannot supply a manual pass
flag. Core, browser, asset, and headless gate values are derived from those
receipts plus typed measurement reports.

## Hosted exact-SHA workflow

`.github/workflows/zk682-certification.yml` is manual-only and requires a full
`candidate_sha`. Every job checks out and verifies that exact commit, and binds
`ZK682_EXPECTED_COMMIT` to the input rather than the workflow file's ref. The
Linux, native, and aggregate jobs exchange only exact-name artifacts created by
the same workflow run.

Same-run artifact destinations:

- `zk682-linux-evidence-<full-sha>` — raw Linux evidence, 90 days
- `zk682-stability-diagnostics-<full-sha>-run-<run-id>-attempt-<attempt>` — Playwright stability diagnostics retained for 90 days outside the aggregate input
- `zk682-native-evidence-darwin-arm64-<full-sha>` — native evidence, 90 days
- `zk682-native-evidence-win32-x64-<full-sha>` — native evidence, 90 days
- `zk682-certification-packet-<full-sha>` — complete raw/normalized packet, 90 days
- `coursecraft-<platform>-<arch>-unsigned-<full-sha>` — unsigned package, 30 days

Stability diagnostics written inside the repository live in
`artifacts/zk682/stability-diagnostics/`, separate from the raw packet and the
regular Playwright output that later browser tests clear.

Aggregation must download only exact SHA-suffixed artifacts from that run, run
`release:build:zk682`, retain the packet even on HOLD, and fail unless all
machine criteria pass and any HOLD blockers are physical-only.

Dispatch only after the candidate exists on the remote:

```sh
gh workflow run zk682-certification.yml \
  --ref develop \
  -f candidate_sha=<full-40-character-sha>
```

The dispatch ref selects the workflow definition only. Evidence identity is
always the required `candidate_sha`. The workflow never substitutes
`github.sha` or `GITHUB_SHA` for the candidate.
