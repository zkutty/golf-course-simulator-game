# Watching public golf · 17 December 2026

## What to try

Start a Relaxed course with a public tee sheet. Choose **Watch group** or follow a public golfer. The first invitation follows the lead guest. **Shots 2×** changes presentation speed. **Skip shot** leaves Follow. A manual camera move also returns control. **Next event** and **Finish day** use the normal simulation steps and can be cancelled.

A watched stroke holds the operating clock while the renderer samples the retained trajectory. At the end, the simulation advances through the original segment once. Weather, cash, booking limits and scoring stay on the fixed clock. General overview, private invitations and Player Pro retain separate timing. Walking between strokes is still compressed. The invitation can be dismissed.

During newly planned public rounds, golfers pick up on the green at six feet or closer. The card counts one putt. In Follow, look for **Gimme · 1 stroke** after completion. [Green play review](GREEN_PLAY_REVIEW.md) covers the updated visuals, sample scores and time saved. The timing results below describe the earlier build.

## Timing and visual checks

Compared the earlier public build at `bf492817` with changes based on `5ebb4509`. The local comparison uses the same paused Stone Meadows public save, seed 995463, week two, day one, minute 34.8. On the test par three, Robin A. tees off at (105, 88) for a flag at (105, 75). The low 7-iron carries 108.58 yd and finishes 127.68 yd from the tee. Track impact, first contact with the ground and physical rest separately.

| Presentation | Impact to first ground contact | Impact to rest |
| --- | ---: | ---: |
| Public overview at 1× | 0.150 s | 0.208 s |
| Public overview at 2× | 0.075 s | 0.104 s |
| Public overview at 4× | 0.037 s | 0.052 s |
| Follow at all three operating speeds | 4.000 s | 5.535 s |
| Private invitation at normal playback | 1.984 s | 2.755 s |
| Player Pro at normal playback | 1.630 s | 2.263 s |

These are timing functions applied to the same motion, with address and holding frames excluded. The private and Pro rows use calculated timings for Robin’s retained shot. The recorded SimGolf reference on a 127 yd hole took about 3.7 s airborne. Its carry is unknown. [R&A R22-01, table 7](https://assets.randa.org/c42c7bf4-dca7-00ea-4f2e-373223f80f76/9c26b0e0-5272-484b-9a33-a870f698e83c/R22-01%20Launch%20conditions%20of%20male%20and%20female%20golfers%20of%20different%20skill%20levels.pdf#page=7) reports a 4.2 s mean over 148 six-iron shots averaging 106.7 yd carry. This is a distance reference across varied strikes. Ten unobstructed public carries between 125 and 130 yd from two seeded CourseCraft days produced 4.127–4.892 s of planned airtime, median 4.814 s.

### Render cadence

Chromium, 1360 × 840, High graphics, 60 Hz, one recorder-free pass per speed. Collect requestAnimationFrame timestamps and `window.__coursecraftTest.getWatchedShot()` in e2e mode. Separately instrument the Pixi ball position write in `liveEntitiesScene.ts`. Group the first contiguous airborne phase by shot. Count held world positions and hidden sprites and compare the first airborne sample with first ground and rest samples. A video file alone cannot establish display cadence.

| Speed | Distinct airborne positions | Median / p95 render interval | Longest interval | Observed air / rest |
| --- | ---: | ---: | ---: | ---: |
| 1× | 240 | 16.6 / 21.2 ms | 22.5 ms | 4.000 / 5.549 s |
| 2× | 240 | 16.6 / 22.8 ms | 23.8 ms | 3.998 / 5.549 s |
| 4× | 240 | 16.6 / 24.8 ms | 27.2 ms | 3.989 / 5.538 s |

No repeated or hidden airborne poses. In the first pass the minimap covered the flag and some animation-frame gaps reached 50 ms. Follow now clears the map, restores its prior preference on exit and skips redundant reports during retained flight. The repeat with recording enabled produced 240 distinct positions and a 24.3 ms maximum render interval. These are local observations on one hole, without a guarantee for other GPUs or large crowds. The full 1× hole showed a tee shot, chip, two putts, a bogey reaction and the next tee. Pause held position and Skip returned to the pre-watch paused state.

## Starter operations and prices

Headless replay of the original three-hole $61 test week with public preview eligibility, fixed 0.05-minute steps and daily settlement. Waiting is simulated minutes per paid start.

| Week | Finished / started | Wait | Profit |
| --- | ---: | ---: | ---: |
| Balanced | 252 / 252 | 2.05 | $7,139.54 |
| Previous Relaxed preset | 236 / 252 | 146.31 | $6,749.14 |
| Adaptive Relaxed | 252 / 252 | 2.87 | $7,139.54 |

Separate one-day smoke checks on the M26 test estate used seeds 995458, 995463 and 995471. At each of 3, 6, 9 and 18 published holes all 69 scheduled guests across those seeds finished, without overtime or compensation. The nine and eighteen are controls. Their waits were 21–22 and 40–50 minutes per start respectively. Adaptive starter spacing applies to eligible automated Relaxed routes with 3–8 built holes. Manual choices and closing rules remain in force.

| Fixed fee | New weekly completions | New profit | Earlier profit |
| --- | ---: | ---: | ---: |
| $100 | 250 | $14,157.48 | $14,157.48 |
| $125 | 171 | $12,056.51 | — |
| $150 | 118 | $9,742.68 | $22,841.88 |
| $200 | 58 | $5,712.18 | $31,790.13 |

Each price was imposed before booking every morning on the same Balanced fixture. This measures sensitivity on one course. The charter on that save computes $61 from 94% of $65. Editing to $45 shows $61 for the next opening until the player takes manual Property control, at which point the next opening shows $45. Existing $61 bookings stay intact. An older sheet without a quote uses its saved layout price for remaining starts.

## Other replay findings

- A committed 11-tile stroke beside Hole 2 cost $1,122 with Hole 1 selected. The first recording still showed a competing Hole 1 tip. The repeat isolated the receipt, kept warnings eligible, compared two private golfers without a second charge, restored $97,043 on Undo, and opened Hole 2 after Redo.
- The paid pair fixture followed Lee and a partner to the first tee. The $122 shown at the clubhouse acknowledges two $61 starts. If the route cannot be verified, the original walk remains. A shared reaction requires real participants.
- Two rapid records exposed a stale ticker target. The corrected announcement opened Sam H.’s retained 14 yd chip from rough to green. Only the latest supported public shot is stored. Replays cannot award a result.
- The construction fixture used owned land, prepared corridors, normal placement actions for holes six through nine and a pending design dispute at nine. The story came first, followed by a single ninth-hole notice and inspection. No new award or currency is issued.
- The existing weekly review still requires at least five rated visits, at least three frustrated or unfair ratings and a share of at least one third. A private comparison contributes no public visits.
- See [planted borders](flower-bed-art.md). Three named beds were captured in four settled seasons on High and in summer on Medium and Low. The sampled desert dates stayed green. Rain and drought are covered by tests. Wider species replacement and human recognition checks remain outside this patch.

## Verification and integration

Run from `simgolf-lite` with the project dependencies available.

```sh
npm run test -- --maxWorkers=2 --testTimeout=60000
npm run build
npm run lint:i18n
git diff --check
```

The $120 North Course in the historical certification predates premium demand conversion. The historical test freezes the two conversion multipliers alongside the prior shot model to retain the original digest `0f18ca6b`. The premium demand revision produced report `08528479` and eight-day digest `d10b6ff9`. With six-foot public gimmes the report is `521d8b2d` and both uninterrupted and resumed eight-day runs yield `facc2bf5`. Disabling only the concession condition reproduces the prior pair. The nine fresh profile rows and campaign receipts agree between reports.

The combined woodland and recovery build produced report `419480d5` with eight-day digest `60203351`. With the current guest needs and group play, two independent runs produced report `13409c9b` and eight-day digest `9bf98ae9` for both continuous play and save/resume. The historical test also retains the pre-shortage satisfaction model. In a comparison against the preceding build, excluding only the new end-of-hole shortage penalty from the legacy simulation reproduced all eight days of course, world and daily results byte for byte. The current test runs the full guest model.

The startup asset budget remains unchanged. PNG recompression preserves every decoded RGBA byte of the original caddie portraits. Original game footage, test saves and diagnostic recordings are local review materials and are excluded from the game distribution.

### Local handoff

Use the integrated branch `codex/fairway-rhythm-1217` from base `5ebb4509`. It includes the playback, club and operations branches by cherry-pick. Applying the individual branches again would duplicate changes.

At runtime revision `cf9a87e9`, the complete test run passed 427 files and 4,387 tests, with one skip. The production build passed, including 1,272,571 bytes of initial compressed transfer against a 1,310,720-byte cap. Localization checks passed. ESLint on the changed code reported three existing React effect dependency warnings in App.tsx and no errors. No hosted or device-farm checks were run.

### Clubhouse access follow-up

The revised starter entrance changes the fresh-course hashes in all nine profile rows. Four also move starter plantings to keep them off the new access route. Comparing the same seeds with only those two access assets and ten generated plantings removed gives identical state hashes for all nine. The modern aggregate is now `b0149bc1` and the historical aggregate is `9446ebaf`. The modern eight-day replay still yields `facc2bf5` with and without a reload. Campaign receipts and profile policies are unchanged. See the [arrival and Watch measurements](GROUNDS_REVIEW.md#clubhouse-access-and-parking-at-1).
