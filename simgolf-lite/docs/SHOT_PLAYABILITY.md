# Shot playability verification

## Repeat the comparison

Run Classic on Parkland with seed 495782. Build the guided first hole, invite the group and select Watch. Keep the camera fixed, then try follow, pause, ½×, stepping, reload and replay. Use the same group after a fairway edit. A retest can change the path and score. Replaying saved evidence cannot.

Use the original SimGolf session as a movement reference. The first group leaves the tee along separate lines at 01:53–02:29, the 3-iron meets its shadow and briefly lifts away near 01:49, and the 12-yard putt at 05:35–05:59 leaves a second ball in view. These clips do not reveal the original physics parameters. CourseCraft uses its own geometry, characters and simulation.

| Watch time | Player | Recorded outcome |
| --- | --- | --- |
| 0.0 s | Morgan W. | 7-iron hits the tree and stops in deep rough |
| 5.1 s | Sam E. | Pitching wedge comes to rest in rough. Both players leave the tee. |
| 13.5 s | Morgan W. | Sand wedge rebounds twice and finishes just left of the cup on fairway |
| 18.7 s | Sam E. | Chip reaches the green |
| 23.4 s | Sam E. | Lag putt misses after 52 integration steps |
| 27.9 s | Sam E. | Four-step tap-in from the precise leave |
| 30.5 s | Morgan W. | One-step fringe putt drops |

The recorded run lasted 32.95 seconds. The 347 browser observations showed no change to the course, world or reward ledger hashes. Wall time depends on device load. The stable comparison is the order, player, shot, rest and terminal event.

## Decisions and corrections

- **ZK-539 and ZK-1595.** Resolve the vertical impulse from the committed impact and grade, then integrate free fall against timed ground samples. Preserve the horizontal spin and friction budget. Retain at most three complete hops. Ambiguous obstacle or material crossings suppress the hop. Project small clearances visibly at course zoom. The final sample series showed about 6.3 logical pixels of lift after touchdown, up from about 3 on the first pass.
- **ZK-1420 and ZK-1417.** The Watch pair both play from the tee before walking. The farther player plays next. The partner keeps a stationary ball and the first finisher takes one clear waiting spot. A disconnected route fades between safe stances. Regular live groups reserve the tee, then use ready times from their own itineraries. Tournament entrants stay in the field when a long queue would trigger a casual visitor walk-off. Time, mood and wait metrics still accrue.
- **ZK-1453 and ZK-1418.** A modern approach owns a separate putting stream. Each attempted putt has an identity, seed, timed ground path and terminal event. The next starts at the previous rest. Scoring counts attempts once. The Player Pro cursor covers the whole sequence and skip and reduced motion settle it once. Legacy records retain count-only behavior. After six attempts or an unplayable surface a pickup ends the sequence without a cup event.
- **Fringe correction.** A recorded shot stopped at (68.992761, 40.004202) against a pin at (69, 40). The floor-based lie was correctly fairway. The earlier AI chipped four more times. A penalty-free fairway leave within one yard of a green pin now uses a played putt. The legal lie and actual cup size stay intact.
- **Save integrity.** Validate putt count, owning shot, seed, positions, units, hole, sequence and segment order. Reject missing rest, removed owner data, reordered shots, changed seed, orphaned strokes and incorrect contact labels. A historical receipt with no tracks remains readable.

## Regression checks

Run the following from the game directory.

```sh
npx tsc -b
npm run lint
npm run test:ci
npm run build
COURSECRAFT_OPENING_EVIDENCE=1 npx playwright test e2e/m14-onboarding.e2e.ts e2e/m36-player-pro.e2e.ts --grep 'ZK-1106|ZK-1584|M36-M37' --workers=1
```

The deterministic putting check used the flat balanced green in greenPutting.test.ts, seeds 0 through 159 and the two skill profiles in that file. Each cell below gives mean strokes on the same leave. All 1,280 results validated and reached the cup. This checks distance and skill sensitivity on one fixture. It does not establish real-world make rates.

| Leave | Skilled | Developing |
| --- | ---: | ---: |
| 1 yd | 1.00 | 1.24 |
| 4.5 yd | 1.41 | 1.94 |
| 9 yd | 1.71 | 2.21 |
| 12 yd | 1.84 | 2.33 |

For a rollback, keep the readers for already recorded putts and rebounds. Disable generation for new rounds and remove new turn scheduling together. Retain a copy of saves before using an older build that lacks the new validators.
