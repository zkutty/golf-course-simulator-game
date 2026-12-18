# CourseCraft on the green

## What the original shows

In the original SimGolf recording at Jurassic Springs (07:51–07:58), the red flag, dark cup and small white ball stay recognizable against the green. The golfer beside the flag is readable at a distance through stance, clothing and weight transfer. The clip does not establish whether SimGolf concedes putts or uses any particular distance.

In CourseCraft at `18b58f85`, the selected hole line, overlapping rings and impact cue competed with the ball. At the end of a short putt the cup could draw over the golfer. The revised Follow view keeps the cup on the turf, tends the flag, suppresses editor marks and shows only a small contact cue. The square markers in preview and relief views are gone. The editor retains its placement tools. The active pin tile keeps its measured wear with quieter traffic marks.

The three live golfer designs now have narrower heads, shaped shoulders, sleeves, gloves, articulated knees and a clearer club. A stride uses eight poses and a short step uses six. Feet pivot with the swing, and the bag shifts as the golfer walks. Animation advances by distance, up to 1.8 walk cycles per second and one walk pose per rendered frame. The underlying travel speed is unchanged.

## Six-foot rule

When a newly planned public shot or putt stops **on the green within six feet inclusive**, count one conceded stroke. Measure from the actual rest to the active cup using the course scale before rounding. A shot that drops needs no extra stroke. The golfer walks to the pickup spot. There is no simulated impact, roll or cup event for the concession.

Follow shows **Gimme · 1 stroke** briefly. The completed hole in the golfer's scorecard records the concession. Existing saved plans retain the strokes they already contain. Tournament, Player Pro and practice rounds keep their prior rules.

## Matched comparison

Use the [Stone Meadows watch fixture](WATCHED_GOLF.md) with the first tee moved to (105, 88), pin at (105, 75), 10 yards per tile. Start each build from the same course and world, generating the itinerary separately. Follow Robin A. at 1× from minute 34.8. The 8.1-foot putt leaves about 2.5 inches. Before, Robin sets up again. After, the pickup counts one. Both cards show four. From the Watch click, the next tee swing begins at 14.50 seconds before and 12.79 seconds after in the recordings.

For a broader comparison, start one casual visitor at minute zero on each of 24 seeds (995463–995486), play the three holes in order and verify the saved itinerary reloads. Sum the watched duration from each putt's retained motion using `createShotPacingPlan`.

| 72 matched holes | Before | Revised |
| --- | ---: | ---: |
| Non-putting shots | 366 | 366 |
| Animated putts | 101 | 63 |
| Concessions | 0 | 37 |
| Total strokes | 467 | 466 |
| Planned putting animation | 209.305 s | 146.641 s |

The 29.9% reduction applies only to putting animation. Scores matched on 71 holes. On seed 995468, hole 3 changed from eight to seven because the old golfer missed a short putt. Six feet is a pace choice with a small observed scoring effect. Keep it limited to public golfers and check a wider mix of green speeds and skill levels before extending it. This comparison provides no basis for changing ticket prices, the operating clock or closing rules.

## Playback checks

Local Chromium, 1360 × 840, high graphics, one followed golfer. Each row measures Pixi ticker timestamps in the first 15.75 seconds after starting Watch at 1× with video recording disabled. Reverse the order for the second pair. The final column counts distinct projected ball positions over visible samples in the first airborne segment.

| Pair | Version | Mean FPS | p95 frame gap (ms) | Longest gap (ms) | Distinct / sampled |
| --- | --- | ---: | ---: | ---: | ---: |
| 1 | Before | 59.8 | 25.5 | 52.1 | 240 / 240 |
| 1 | Revised | 59.7 | 23.0 | 45.6 | 240 / 240 |
| 2 | Revised | 59.4 | 26.9 | 62.8 | 240 / 240 |
| 2 | Before | 59.0 | 28.2 | 59.2 | 236 / 236 |

The revised runs each reached the next swing about 1.7 seconds sooner. The longest revised gap came 217 ms after the Watch click, before the first swing. All 480 sampled airborne positions across both revised runs were distinct within their flight. These are short local measurements on a shared machine. A 62.8 ms entry hitch is still possible. Longer sessions, crowded courses and lower-end devices need separate profiling. The comparison videos run at recorded speed and are exported at 25 FPS, so use the ticker samples for frame pacing.

Validation passed across 439 test files with 4,473 passing tests and one skip. The production build, delivery budgets, localization checks and lint passed. Four existing React Hook warnings remain in App.tsx and the live status test fixture.
