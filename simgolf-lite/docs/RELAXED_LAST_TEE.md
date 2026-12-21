# Waiting before the drive on 18

[Previous operations pass](RELAXED_SPLIT_GROUPS.md) · [Matched results](relaxed-last-tee.json)

On day one at 16:45, follow Sam K. from 17 to 18. The inspector now offers to watch Alex J. before Sam hits. Morgan keeps putting on 17. When the lane clears Sam can drive while the group ahead finishes, with the existing hold still protecting the approach.

## Replay on zk-mini

Branch `codex/watch-detail-1218` from `7f763439`, with the accepted change in `a281fa17`. Keep the branch's existing group staging, green exit, watched shot, arrival and queue controls together. No dependency on another comparison branch. Recheck the live pace gate when integrating other changes in simulation.ts.

```
/Users/zbkutlow/.codex/visualizations/2026/12/17/01a2852f-a0e2-7b13-b111-bb17a32c9f6a/studies/watch18/operations-1219/four/fifteen/split/clearance
```

* Import `../sam.coursecraft` at minute 645.05. Open Live overview, choose Sam K. (#39), select 1×. See `clearance.mp4` around 00:15–00:23, then 00:35–00:44. The original shot is already down the fairway when the queue appears. The revised hold is at the tee. The two cameras diverge because Follow tracks the ball. Uncut source recordings and HUD times are in `before/` and `revised/`. Files beginning with `ready` are final simulations. The earlier `final` files predate the Avery correction.
* Local Chromium, Vite e2e, 1360 × 840, default camera then Follow, normal shots, optional analysis off. The new games used automated ordinary controls. The saved situations were staged by the simulation, then imported through the file picker and played through ordinary controls. Parkland wooded Challenge, terrain 995463 unless specified, Relaxed experience, Friendly economic pressure, club-v1 price book, save 31, live 6. No movement, shot, day length, pricing, tee interval, or save format changes.
* Original SimGolf `/private/tmp/sg-guest-1217/field.mkv` at 03:44–03:56 shows golfers moving around the green with local comments. That supports keeping a partner in motion while someone waits. The clip cannot establish a safe distance or a dispatch formula. Keep CourseCraft's named follow and return.

## Decisions and counterexamples

1. The fresh club could buy both land and service immediately. The most visible inconsistency was a shot followed by a warning that the group ahead had to clear. On Sam's route the previous party was still within 4.90 yards of one sampled ball position. Hole occupancy alone missed the shot because Morgan had yet to leave 17.
2. Merely delaying the lead drive moved the problem. Casey's closest sample fell from 13.32 to 4.34 yards and the total wait rose. Allowing the party to walk toward the tee did little. A radius from the tee caused four separate holds for Sam's party as golfers walked home. Discarded all three.
3. Check the line from the tee to landing and from landing to physical rest for every upcoming drive. Use a 35-yard game margin for movement and shot shape. If occupied while the party is split, add only the missing time to each tee slot so the existing group hold can take over. Approach walks may continue until setup. A missing shot plan retains the ordinary gate. The existing in-flight exception still prevents a frozen ball. This rule is confined to public Relaxed 18-hole play on the last hole.
4. The 11/12 exchange exposed a hidden cost. On day two Avery C. reached 18 at 570.80. Robin R. crossed the lane while Avery was walking and was already 258 yards clear at the original contact. Booking the delay on the walk added 3.60 minutes to the party and zero to the queue metric. Rechecking at setup restored the original finish at 602.55. Held out the 6/7 exchange after this correction.

## Day ledger

`probe.ts`, `measure.py` and `report.py` in the evidence folder compare matching booked parties. The runs use 0.05 game-minute steps, three days per routing and a separate one-day guest draw on 995463 land. These are simulations. Each close reconciles cash and finishes. The latest start was minute 461. All 610 paid rounds finished on each build, with no compensation. Each three-day club finished with $6,064.31.

| Routing | Finishes | Mean queue | 16–18 combined | Extra setup | Longest on 18 | Within 20 yd on 18 | Groups later |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Standard | 140/140 | 14.189 → 13.047 | 513.2 → 353.35 | 21.5 | 11.5 → 8.7 | 2 → 0 of 642 | 2/41 |
| Swap 7/8 (Sam) | 140/140 | 13.253 → 12.4 | 491.65 → 372.3 | 24.1 | 12.55 → 7.85 | 6 → 0 of 687 | 4/41 |
| Swap 11/12 (Avery) | 140/140 | 14.344 → 13.291 | 458.85 → 311.35 | 13.85 | 8.45 → 8.75 | 3 → 0 of 676 | 1/41 |
| Swap 6/7 (held out) | 140/140 | 13.033 → 11.493 | 415.25 → 199.55 | 7.9 | 16.1 → 9.1 | 4 → 0 of 649 | 2/41 |
| 995460 draw, one day | 50/50 | 14.429 → 12.28 | 202.3 → 94.85 | 0.0 | 8.35 → 1.0 | 0 → 0 of 239 | 0/15 |

Times are game minutes. Mean queue is per admitted guest. The 16–18 column totals blocked player-minutes. Extra setup is the change in group finish time less the change in recorded wait, weighted by group size on unchanged itineraries. This counts the additional tee preparation even when no group wait appears. Combined, 2,081.25 player-minutes fell to 1,331.40 plus 67.35 in extra setup, a net saving of 682.50. Of 179 groups, 63 finished earlier, 107 at the same time and nine later, at most 1.05 minutes. The longest hold on 18 rose by 0.30 on the 11/12 exchange.

Each flight was screened against simulation positions of players in the immediately preceding party on the same hole using retained ball motion including height. Counts cover shots with at least one sample below 20 yards. The denominator includes all shots, including putts, on 18. The 20-yard screen and 35-yard margin are design diagnostics. They cannot prove physical safety, account for other holes or detect every crossing between samples. Across 49,967 shots on each build no ball was sampled in a blocked party. Counts below 20 yards dropped from 52 to 37 overall and from 15 to zero on 18.

Sam's first drive moved from 648.55 to 655.20 and the closest sample from 4.90 to 100.49 yards. The party's hold changed from 649.35–661.15 to 649.25–655.20. Morgan's last two contacts on 17 stayed at 647.85 and 648.50. Restoring a serialized round at 648.10 matched the uninterrupted trace through minute 698.00.

## Operating choices

* Started from $7,250 on 995463 and 995458. Tee at (105,88) or (105,101), pin (105,75), then $7,240.44. Bought North Ridge for $1,000, then a $50 snack bar at (100,83), leaving $6,190.44 after reload. The automated runs reached placement in 7.32 and 8.10 wall seconds. Zero forced wait. This establishes purchase and persistence only.
* In a separate 18-hole build the stand at (100,58) made 35 sales worth $315 over two days. After construction and upkeep the club held $4,903.65 versus $4,724.49 without it. Both finished 95/95. Service increased day-two mean wait from 17.27 to 18.82. Dana E. started at minute 20, paid $9 at 180.85, and reached ten at 184.85.
* Time to $4,500 before upkeep was 20.29 projected 1× minutes on the 18 and 12.29 on a five-tile-wide nine. The nine closed at $4,499.85 with 35/36 finishes and a $26 credit. With service it closed at $4,574.06 with 36/36. Its mean wait rose from 8.14 to 9.95. These projections use 21 game minutes per wall minute. The standard early close estimates exceeded settled net by $4.83, $15.21 and $0. A regular 10–15 minute spending cadence remains unproven.
* Fixed ten-minute spacing put $4,500 in reach by projected minute 10 on day one but only 33/50 finished, with $442 in credits on both builds. The worst hold was 255.55 game minutes. Closing cash was $2,942.64 versus $3,384.64 with automatic starts. This is a deliberate stress case. The next-opening preview on the busy import showed 45 golfers, 13 automatic starts and no solos versus 18 fixed starts and five solos. Fixed warned of a 23-minute shortfall against estimated clearance. The preview and the 50-person stress day have different tee sheets.
* In `guest.mp4`, import `dana.coursecraft` on day one at 08:57 and follow Dana E. At 00:13 spending rises from $65 to $74 and the wallet falls from $92 to $83. At 00:24 the inspector shows hole 10. The inspector still describes a missed drink on five. The old event is true but makes the new purchase easy to miss. The earlier arrival and the day-end totals come from the simulation.

## Replay and verification

* From Follow to the first visible watch offer for Sam took 22.11 seconds before and 17.10 after. The offer was visible for 33.81 and 18.42 wall seconds respectively, sampled through the inspector roughly every third of a second. Normal shot playback runs separately. These timings apply to this watched save only.
* `../worst.coursecraft` still advances from 553.00 to 562.10 over the 32-second Jordan H. replay on 13. Casey S. moved again by 17:30 on `../../../../exit.coursecraft`. Riley F. was clear to play after watching the group ahead on `../../minute641.coursecraft` and the return control restored Riley. The 243,344,721-byte `../../../../busy.coursecraft` opened with 42 on course and reloaded at 426.80 with 38 on course and $4,621.93. Camera position and some follow selections still reset. On `../jamie.coursecraft` the 79-minute wait and $26 credit appeared for 10.01 seconds, then the course record returned. No repeat charge after reload. The separate 995462 draw finished 50/51.
* Sam before and after averaged 60.00 and 59.98 fps across 3,919 and 3,901 browser frame intervals. Both p99s were 16.8 ms. Maximum intervals were 33.3 and 33.4 ms. The busy follow averaged 59.93 fps over 845 intervals. Jamie had a 50 ms maximum across 1,508 intervals. These samples exclude menus and file operations. The opening, Jordan, Casey and Riley reviews preceded the last setup check. Sam, the service follow and the remaining close shot were replayed on the final logic. No human review, mobile test, production profiling or wall-time three-day run.
* 260 tests across 26 files passed with one worker, including Classic, saved rounds, original prices, tier changes, resale, rebuys, booking, watched shots and the new split-party cases. Changed TypeScript lint, i18n guards and production build passed. Existing large chunk warnings remain.

## Next experiment

Import `alex.coursecraft` at 15:29 on day one of the 7/8 exchange. Choose Alex J. (#34) in Live overview and play at 1×. Watch `counter.mp4` around 00:13–00:22. Alex drives on 15 at 572.90, while Chris M. is still on 14. The closest sample is 5.43 yards from Chris A. The party waits from 574.20 to 585.40. The inspector offers Alex K., a member of the group ahead.

Test whether an occupied lane can defer the drive until Chris A. clears while allowing Chris M. to finish. Unlike the closing hole, this group still has to cross onto the next tee. Measure 15 through 18 together, including added setup and the return to the followed guest. Preserve the 610 finishes, the 461 cutoff, no held flights and zero close samples on 18. For a separate service review, check whether the new purchase can be recognized without watching the wallet in `guest.mp4`.
