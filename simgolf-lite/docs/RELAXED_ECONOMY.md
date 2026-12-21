# What a 40-minute day buys

19 December 2026 · ZK-1725 · [Daily results](relaxed-economy-days.json) · [Movement study](GROUNDS_REVIEW.md)

See [the follow-up on shared starts and clearing the final green](RELAXED_OPERATIONS.md) for the current 18-hole results. The earlier adaptive figures below are the comparison baseline.

## Friendly prices for new games

Quick Start and new Friendly challenge and sandbox games use club prices by default. The player can select **Use original Friendly prices** in New Game → Details. A player can choose Friendly independently of the experience profile. Movement, day length, guest spending, green fees, loans and recurring care costs are unchanged.

| Rule | Original Friendly | Club prices |
| --- | ---: | ---: |
| Starting cash before sandbox overrides | $200,000 | $7,250 |
| Terrain, markers, clearing, earthwork and related salvage | Original rate | 1/40 of that rate |
| First adjacent parcel | Appraisal | Up to $1,000 |
| First active snack bar / pro shop | $4,500 / $8,000 | $50 / $125 |
| Challenge cash reserve | $75,000 | $500 |
| Challenge profit goal | Four profitable weeks | One profitable live day with a completed round on an open, playable nine or longer |

Starter permits have zero resale value. Additional outlets cost full price. Removing the last outlet makes its permit available again. Site work is separate, the pro shop still requires 45 reputation, and further parcels retain their appraisal. The payback estimates below depend on sales. The reputation and course rating objectives still apply.

### Fresh-start verification

Nine unmodified starts used seeds 995463, 100 and 465. Each bought parcel 2 and built 160-, 200- and 240-yard holes with three-tile fairways and single-tile greens. All three holes were valid in each run. Remaining funds were $5,785–5,786 in Parkland, $5,806–5,807 in Links and $5,617 in Desert, before optional shops and paths.

The longer test uses a different starter on wooded Parkland seed 995463. It starts at the default $65 fee, buys parcel 2, and builds three holes of 130, 170 and 290 yards. It then follows the [original route](relaxed-expansion.json) for holes 4–18. Both layouts published at nine and eighteen without loans, cash overrides or skipped weeks.

| Fairway width from hole 4 | Cash at 3 | Cash at 9 | Income needed before the back nine | Cash at 18 |
| --- | ---: | ---: | --- | ---: |
| Three tiles | $5,790.96 | $4,200.39 | None | $1,696.93 |
| Five tiles | $5,790.96 | $3,401.99 | One day, 36 starts, $1,097.86 profit | $721.39 |

The wide route met the daily objective and retained it on reload. The day ran headlessly through the live simulation and settlement, equivalent to 40 minutes at 1×. The test measures waiting for operating income. Time spent designing, reviewing the close or adding optional facilities is excluded. Run `npx vitest run src/game/balance/clubPricing.test.ts` to repeat both routes, check the three themes on seed 995463, and exercise refunds, permits, original prices and save compatibility.

## Relaxed public openings and closing estimates

Automatic Pace now spaces new bookings on full nines and eighteens as it already did on starter courses. It keeps the same first tee time, parties, minimum gaps, planned capacity and rate per golfer. Larger groups get more clearance. Additional spacing compresses near the last tee time, reserving 21 in-game minutes per hole for the final party. The estimate uses the previous routing's duration only when the number of holes still matches. Contracted tournaments, legacy partial routes, manual intervals and active bookings retain their schedules. This applies to automatic Relaxed play independently of the price selection.

[The 76 simulated days](relaxed-tee-sheets.json) used Stone Meadows seed 995463. The fixed controls used the original interval and the same guest and green-fee settings. Each nine-hole row covers seven days with 244 starts and $15,028 in green fees. The 18-hole comparison covers three days with 140 starts and $8,740 in fees. Completion counts use the course's scored rounds. A guest who leaves early counts as a start only. Wait is total in-game minutes spent queuing per starter over their round.

| Route | Finished, fixed → adaptive | Average wait, fixed → adaptive | Pace compensation, fixed → adaptive | Operating profit, fixed → adaptive |
| --- | ---: | ---: | ---: | ---: |
| Standard nine | 166 → 239 | 111 → 9 | $1,929 → $124 | $4,918 → $6,723 |
| Standard nine with stand | 163 → 240 | 112 → 11 | $2,000 → $99 | $5,305 → $7,311 |
| Wide nine | 161 → 239 | 110 → 9 | $2,051 → $124 | $4,789 → $6,717 |
| Wide nine with stand | 149 → 238 | 111 → 10 | $2,350 → $146 | $4,942 → $7,309 |
| Standard eighteen | 98 → 116 | 163 → 68 | $1,052 → $597 | $3,315 → $3,771 |

No marshal pickups occurred. Congestion withdrawals accounted for the lost rounds on these finish-started sheets. Tee time spacing also changes when money comes in. On the first standard morning, 12 of 36 starters had paid by minute 10, down from all 36 under fixed spacing. All nine-hole days finished in 40 minutes. On the eighteen, a 24-minute reserve per hole yielded 104 completions over the same three days. The 21-minute setting yielded 116. Both reserves and the original schedule finished at about 40, 40.8 and 41.6 minutes at 1×. The eighteen still lost 24 rounds. Investigate which holes accumulate the longest queues before altering withdrawal rules.

### Shop income with automatic spacing

At the same site near the second green, the $50 stand recovered the permit by the second close on the standard nine and the first close on the wide nine. After paying the permit, the seven-day advantage over operating without a stand was $537 and $543 respectively. On the standard nine, a separate pair of weeks started both clubs at the 45 reputation unlock. A $125 pro shop at (105, 65) added $183 in first-day operating profit and $1,419 after the permit over the week. This measures performance once eligible. It does not measure how long it takes to earn the unlock.

### Reading the live estimate

Open **Live overview → Golfers** on a public day. Collected cash includes actual fees and sales. The remaining booking line uses scheduled public starts with a saved quote inside the tee window. Estimated profit adds those fees to collections and subtracts estimated closing costs. The display never banks a sale. Property upkeep, known parking overflow, tax, operating costs, and pace charges to date use the settlement rules. Future service sales, extra visitors, claims, new pace charges and automatic care decisions can change the close. Hosted events have separate contracts and omit this estimate.

Across the 28 adaptive nine-hole days, mean absolute error in daily profit was $34.56 at minute 10, $9.96 at minute 30 and $6.53 immediately before settlement. Those rows use the uninterrupted 1× clock. Null estimates in the eighteen-hole comparison were not recorded. All settlements reconciled with banked receipts. The new estimates and original schedules are covered in `closingEstimate.test.ts` and `openingOperations.test.ts`. The browser check in `zk1725-closing-estimate.e2e.ts` verifies the numbers and cash balance on desktop and phone.

### Original fixed-interval snack stand study

[Four operating weeks](club-price-weeks.json) compare each fresh nine with and without a level-one stand at (100, 58) near the second green. Each week served 244 paid starts and collected $15,028 in green fees. The stand had no grading costs and charged $9. These runs predate automatic spacing on published nines.

| Layout | First day change in operating profit | First close covering $50 | Weekly snack sales | Extra cash after paying the permit |
| --- | ---: | --- | ---: | ---: |
| Three tiles | +$71.83 | Day 1 | $630 | +$336.72 |
| Five tiles | −$31.98 | Day 2 | $621 | +$102.58 |

On the wide course the stand generated $99 in first-day sales, but pace compensation rose from $416 to $520. Both stands paid for themselves within two closes. One-day payback depends on the site and traffic. The follow-up above measured service stops and congestion on this same site.

### Rollback

The local tag `coursecraft-pricing-before-zk1725` points to `0db1d3c9`. For a default rollback change `DEFAULT_FRIENDLY_PRICES` in `src/game/balance/clubPricing.ts` to `"original"` and update the new-game expectations. Keep the club price reader in place. New club saves carry `world.priceBook = "club-v1"`, while unversioned saves and authored scenarios retain the original rules. Loading an existing game never resets its cash.

## Earlier trial with a three-hole save

The earlier $900 and $1,600 counter proposal is withdrawn. It optimized how quickly the whole club could buy a shop and left the owner waiting several hours for the shop to earn its keep. The more important problem is whether play funds the next hole. [Expansion results](relaxed-expansion.json) contain the route coordinates, construction quotes, eight seven-day operating runs and six debt-free completion trials.

I started with the same Stone Meadows three-hole Parkland save, $97,104 in cash and parcels 5 and 2 already owned. All 15 additional holes fit there. A separate land purchase was unnecessary. The designs share the same tee and flag positions. The one-tile control uses a single green tile. The two wider designs include a 3 × 3 green and three sand tiles per new hole.

| Fairway width | Cost of holes 4–9 | Cost of holes 4–18 | First hole short of cash without further receipts |
| --- | ---: | ---: | --- |
| One tile | $19,219 | $49,079 | None |
| Three tiles | $64,762 | $164,803 | 13 |
| Five tiles | $97,650 | $248,579 | 9 |

At $61, the starter and the new nine both served 252 golfers. Weekly profit **fell from $7,139 to $6,311** on the three-tile layout. The completed 18 served 344 golfers and earned $9,319. Charging $80 on the nine raised weekly net to $9,575 at the same attendance. Even at that rate, replacing the $12,097 spent on hole 4 would take nearly six hours. Pricing alone cannot fix this.

### Trial for Friendly building costs

The trial reference budget was $5,700 **available after the first three holes and land**. This is a test balance. Never overwrite a saved wallet. Trial prices divide current Friendly terrain, marker, clearing and corresponding salvage quotes by 40. Daily costs, guest prices, speed and group count stay on existing rules. The three-tile holes now cost $180–349 each. At the measured $22.54 net per minute on the nine, that is 8–15½ minutes of earnings. The five-tile holes cost $257–537.

| Available after hole 3 | Three-tile route, days needed to finance the back nine | Five-tile route, days needed |
| --- | ---: | ---: |
| $3,500 | 1 | 4 |
| $4,700 | 0 | 2 |
| $5,700 | 0 | 1 |

Every trial published the nine immediately, then ran whole days on the nine only until it could pay for all nine remaining holes. At $5,700 the three-tile course finished with $1,580 left. The wide course earned $873 from 36 starts in one day and finished with $358 left. These are waiting times for funds. Design time, new land, extra paths, decorative planting, shops and major grading are excluded. The width of a player's fairways should be a design choice they can afford.

* **Small businesses.** The trial modeled a $50 snack stand permit and a $125 merchandise counter with no cash resale. At measured incremental net on the starter, the expanded nine and the prior Links 18, simple payback is roughly 15–34 and 18–23 minutes respectively. This models unchanged sales at eligible sites. Lower sales lengthen it. The pro shop normally requires 45 reputation, above this save's 33.44. The merchandise result is conditional on unlocking access. Keep full upgrades meaningful and credit only what was actually paid.
* **Land and progression.** The next adjacent plot on this save can cost $71,000–99,000. The proposed first adjacent parcel cost $1,000, roughly one good day. The four-profitable-week goal takes at least 18 hours 40 minutes at 1× without skips. This motivated the shorter profit goal above.
* **Scope.** The earlier trial set $5,700 directly on a disposable copy. The fresh starts above exercise the actual opening budget and land price. Loans, full-price facilities and later land purchases still need longer-term balance checks.

### How to check the trial

Use the hole coordinates in the expansion data with seed 995463, week 2, loaded at day opening. Use `PLACE_HOLE`, then `PAINT_TILES` with a straight corridor between markers. Stop before the green and place the three sand tiles two to four cells short of its center, offset three cells perpendicular to play. Use `addEstateHole` for draft slots 10–18 and `publishLayout` at nine and eighteen. Validate accepted coverage, reducer debits, playable holes and routing. The quote survey used extra test cash only to price unaffordable designs. The six completion runs reject unaffordable edits and use no extra deposits or loans. Use the saved club price selection for construction and the original operating rate for settlement. Bank real receipts and reconcile each close using the method below. The eight additional operating weeks use the same seed, with 56 daily reconciliations.

## Earlier operating study

## A day at the clubhouse

Stone Meadows Links took in $3,050 from 50 golfers on Monday by 11.9 real minutes. The last payment arrived well before closing. The tee sheet starts at 6:20 a.m. and books groups close together. Players see those green fees enter cash immediately. The daily operating bill settles after the last round and the closing time. Across the week, only 47% of receipts became profit. A player spending the full cash increase during the morning could face a surprise at closing.

| Automatic operation | Rounds in 7 days | Net profit | Net per real minute | Median last receipt, minutes after opening |
| --- | ---: | ---: | ---: | ---: |
| Parkland starter, 3 holes | 252 | $7,139 | $25.49 | 25.6 |
| Parkland front 9 | 252 | $7,075 | $25.27 | 8.1 |
| Parkland 18 | 344 | $10,314 | $36.28 | 10.5 |
| Links 18 | 331 | $8,895 | $31.61 | 10.5 |
| Desert 18 | 350 | $9,507 | $33.28 | 10.5 |

A 14-hour operating day takes 40 minutes at 1×, 20 at 2× and 10 at 4× before overtime, pauses or focused shots. At 1× a seven-day week takes at least 4 hours 40 minutes in these runs. Holding game events constant, changing a five-minute day to 40 cuts profit per real minute by 87.5%. Expenses and loan dates slow down too. Original Friendly runs started with $200,000. The problem appears when a player wants **earnings to replace what they spent**. The times below exclude that initial cash.

## Earlier concession trial (superseded)

**Original comparison.** At today's automatic pricing, setting aside all course profit for a $4,500 snack bar takes about 177 minutes on the starter or 142 minutes on Links. That answers how long it takes to fund construction. To assess the investment itself, compare an otherwise identical week with and without that building.

| Site and project | Extra sales | Extra weekly net | Current payback | Trial payback |
| --- | ---: | ---: | ---: | ---: |
| Starter snack bar | $972 | $707 | 29.7 h | 5.9 h |
| Starter pro shop | $2,268 | $1,650 | 22.6 h | 4.5 h |
| Links snack bar | $1,215 | $910 | 23.2 h | 4.6 h |
| Links pro shop | $2,716 | $1,909 | 19.6 h | 3.9 h |

The earlier trial modeled a $900 snack counter and a $1,600 pro counter with unchanged sales and costs. These would take about 29–35 and 51–63 minutes respectively to fund from the full course profit at the two automatic rates. Payback extrapolates the extra net from one week over repeated weeks of the same length. Halving that contribution doubles payback. Test smaller capacity before committing to prices. Keep $4,500 and $8,000 as the cumulative price of the full facilities. Credit the counter's purchase once on upgrade. Preserve the actual paid basis for demolition, undo and older saves. Today's 35% salvage calculated on full price would otherwise pay $1,575 for removing a $900 counter.

**Give players a reliable figure to build against.** Show actual receipts alongside estimated remaining costs and projected net at close. Use booked rates, real sales, existing operating costs and historical variability. Distinguish an estimate from spendable cash. Reconcile once at closing. On Links a halfway snack bar moved the median final receipt to minute 28.4 and a pro shop to 18.5. Use visible purchases during play to sustain activity. Shifting all tee times later risks overtime, already present on these courses.

**Make more holes worth opening.** The three-hole public preview occupies a nine-hole layout. Both it and the front nine reached 36 starts a day, the layout cap of four times the published round length. The 18-hole layout can host more guests. Test willingness to pay by playable holes and quality so the sixth and ninth holes create value before the next capacity increase. Keep early preview play viable.

## What charging more achieved

Manual pricing took effect before the first booking and persisted through Sunday. These are new bookings. No existing guest was repriced.

| Green fee | Starter rounds | Starter weekly net | Links rounds | Links weekly net |
| --- | ---: | ---: | ---: | ---: |
| $61 | 252 | $7,139 | 331 | $9,705 |
| $80 | 252 | $10,622 | 331 | $14,227 |
| $100 | 252 | $14,288 | 331 | $18,987 |
| $125 | 174 | $12,308 | 225 | $16,167 |

$100 was the most profitable **tested** price in both cases. Capacity, rounding and high demand can mask the ordinary price response. The extra premium conversion penalty starts above $100 in `premiumBookingShare`. The $125 price lost 31% and 32% of visits respectively relative to $100. Test a gentler response that starts earlier on short courses. Use $80 on the established 18 as a trial against automatic pricing, leaving the starter near $61. Keep the saved charter baseline, fixed scenarios, manual pricing and accepted bookings intact. Check for a second charter discount when a layout starts with only its already-discounted fee.

## Evidence and limits

* Based on `cd878605`, 17 runs of seven days each from disposable Stone Meadows copies, seed 995463, week 2, Relaxed profile, Friendly pressure. The starter enabled three-hole public operation. The nine used the first nine Parkland holes on the 18-hole terrain, retaining its grounds burden. The other layouts used all 18. Themes, access upgrades, terrain and seasonal histories differ. Only compare treatments within a fixture.
* Parkland had a $65 saved baseline and posted $61 throughout. The Links and Desert playback copies had tier-four access, a $61 opening fee and an empty baseline map. The charter set $57 the following morning. Both were restarted before booking using the opening cash of the Parkland save, removing the 28 existing $61 receipts. This is a fresh schedule on the playback course, not a continuation of its partially played day.
* Run `createLiveState`, `stepLive` at 0.05 game minutes to day end and `commitDay` with the day's revenue already banked, reactions, shot traces, mobility and pace. Carry course and world through Sunday. Divide simulated minutes by 21 to get uninterrupted 1× real minutes. These are headless estimates. The UI, overnight review and time spent on edits are excluded.
* Set each manual fee through `SET_COURSE_GREEN_FEE`. For each separate automatic-price concession trial, use a flat accepted site with no grading expense. Place a $9 snack bar at (100, 58) on the starter or (159, 98) on Links, or a $28 pro shop at (107, 65). Subtract construction once before the week. Report operating profit separately from that purchase.
* Each day reconciled paid starts to completed rounds, fees plus concessions to receipts, and revenue less costs to profit. Net per minute uses total profit divided by actual simulated duration, including overtime. Last receipt denotes the final positive live transaction. The one-seed results cannot establish long-term demand, replay behavior after expansion, or year-round business returns.
* Repeat across seeds, seasons, access levels and pressures before tuning. Verify losses still matter, no subsidy can be resold for profit, and 1×, 4×, Finish Day and save/reload produce identical accounting for the same events. Keep movement independent of economic pressure and use pressure for any assistance.
