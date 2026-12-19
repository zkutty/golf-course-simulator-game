# What a 40-minute day buys

19 December 2026 · ZK-1725 · [Daily results](relaxed-economy-days.json) · [Movement study](GROUNDS_REVIEW.md)

Keep the current walk, car and golf speeds. Give players a small business they can fund in about one day of play, show how much of today's takings will go to running costs, and make the value of opening more holes visible in the price golfers accept. These are proposals. This study leaves the live rules and saves untouched.

## A day at the clubhouse

Stone Meadows Links took in $3,050 from 50 golfers on Monday by 11.9 real minutes. The last payment arrived well before closing. The tee sheet starts at 6:20 a.m. and books groups close together. Players see those green fees enter cash immediately. The daily operating bill settles after the last round and the closing time. Across the week, only 47% of receipts became profit. A player spending the full cash increase during the morning could face a surprise at closing.

| Automatic operation | Rounds in 7 days | Net profit | Net per real minute | Median last receipt, minutes after opening |
| --- | ---: | ---: | ---: | ---: |
| Parkland starter, 3 holes | 252 | $7,139 | $25.49 | 25.6 |
| Parkland front 9 | 252 | $7,075 | $25.27 | 8.1 |
| Parkland 18 | 344 | $10,314 | $36.28 | 10.5 |
| Links 18 | 331 | $8,895 | $31.61 | 10.5 |
| Desert 18 | 350 | $9,507 | $33.28 | 10.5 |

A 14-hour operating day takes 40 minutes at 1×, 20 at 2× and 10 at 4× before overtime, pauses or focused shots. At 1× a seven-day week takes at least 4 hours 40 minutes in these runs. Holding game events constant, changing a five-minute day to 40 cuts profit per real minute by 87.5%. Expenses and loan dates slow down too. A new Friendly run already has $200,000 in starting capital. The problem appears when a player wants **earnings to replace what they spent**. The times below exclude that initial cash.

## Where to start

**Offer a small first concession.** At today's automatic pricing, setting aside all course profit for a $4,500 snack bar takes about 177 minutes on the starter or 142 minutes on Links. That answers how long it takes to fund construction. To assess the investment itself, compare an otherwise identical week with and without that building.

| Site and project | Extra sales | Extra weekly net | Current payback | Trial payback |
| --- | ---: | ---: | ---: | ---: |
| Starter snack bar | $972 | $707 | 29.7 h | 5.9 h |
| Starter pro shop | $2,268 | $1,650 | 22.6 h | 4.5 h |
| Links snack bar | $1,215 | $910 | 23.2 h | 4.6 h |
| Links pro shop | $2,716 | $1,909 | 19.6 h | 3.9 h |

The trial models a $900 snack counter and a $1,600 pro counter with unchanged sales and costs. These would take about 29–35 and 51–63 minutes respectively to fund from the full course profit at the two automatic rates. Payback extrapolates the extra net from one week over repeated weeks of the same length. Halving that contribution doubles payback. Test smaller capacity before committing to prices. Keep $4,500 and $8,000 as the cumulative price of the full facilities. Credit the counter's purchase once on upgrade. Preserve the actual paid basis for demolition, undo and older saves. Today's 35% salvage calculated on full price would otherwise pay $1,575 for removing a $900 counter.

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
