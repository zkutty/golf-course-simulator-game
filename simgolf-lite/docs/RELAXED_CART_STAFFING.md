# The missed drink on five

[Previous handoff on closing queues](RELAXED_CLOSING_QUEUES.md)

## What changed

From `78470498` on `codex/watch-detail-1218`, `9126abdb` connects an unmet drink request to Staff. The recent activity counter distinguishes purchases from requests left unserved. Check the price, club budget and cash remaining, then hire using the normal staff command. The same unlocked role appears in the Living Club hiring list. A successful purchase keeps the selection and disables the button to prevent an accidental second hire. An off-shift attendant still occupies the position. No clock, admission, price, save format or release changes.

The roster lists a $420 weekly wage. Base staffing costs in the operating bill rise by $450 per week per level. The named wage sets the overtime rate. These figures do not add together. The $900 payment is separate from operating profit. The separate staff-level upgrade scales in price with level. The way it fills the roster changed in the next review.

## How to replay

Local directory on zk-mini

`/Users/zbkutlow/.codex/visualizations/2026/12/17/01a2852f-a0e2-7b13-b111-bb17a32c9f6a/studies/watch18/operations-1219/four/fifteen/split/clearance/through/release/staging/seventeen/drinks`

Open `service.mp4` for 41 seconds together at 1× after selecting Dana, around 00:27–00:33 for the two outcomes. The raw captures in `declined/` and `staffed/` include the decision. Load `alex.coursecraft`, then Live overview → Review cart staffing → Hire cart attendant. Return to Golfers and follow Dana E. This is a staged day one at 07:45 after Alex G. wanted a drink. Stone Meadows, seeded Parkland challenge 995463, Relaxed profile, Friendly economic pressure, club-v1 price book, schema 31 and live 6. Local Chromium 1360×840, ordinary controls, no analysis aids. The clip precedes the final wording that distinguishes roster wage and base budget.

In the matched browser save Alex stayed uncharged. Passing left three requests unserved. Hiring took cash from $2,361.93 to $1,461.93. Jamie and Dana each paid $9. Dana showed $74 spent and $83 remaining. After saving and reloading at minute 116.05, Casey was still assigned and cash was $1,479.93. The separate Living Club picker kept the selected cart role disabled after purchase. The original SimGolf reference in `/private/tmp/sg-guest-1217/field.mkv` at 03:44–03:56 shows conversation alongside play. Keep CourseCraft’s ability to follow the guest who paid. There is no verified equivalent hiring sequence or price in that footage.

## Comparisons before changing service times

One-worker simulations, same seven days and route. Each row uses fees from the existing price book. First-day action at minute 105.25 where applicable. The choice of service can affect which shots and visits follow. These are matched inputs, not identical outcomes. The no-cart and cart treatments produced the same logs before and after the UI change when scripted through the existing command.

| Decision | Day one cash | Week ending cash | Completed | Cart sales |
| --- | ---: | ---: | ---: | ---: |
| None | $3,384.64 | $10,895.92 | 306/306 | $0 |
| $50 snack bar | $3,472.14 | $11,546.50 | 306/306 | $0 |
| $900 named hire | $3,108.05 | $13,737.82 | 305/306 | $5,499 |
| Both | $3,189.00 | $14,412.80 | 306/306 | $5,499 |

The staged, empty 18-hole run in `../shopWatch/` bought the discounted bar at (100,58) through Shops. It left $1,646.93. Following Dana from the opening group, the first $9 purchase appeared around 11 minutes of wall time after opening and she moved on to 10. At minute 210 the estimate showed $1,699 operating profit before future sales. Finish day from minute 216 yielded $1,825.21 profit and $3,472.14 cash. The second part was fast settlement. No claim of a real-time full day for this run.

The counterexample was day seven. Casey E. withdrew on 13 after the party ahead stopped separately for every buyer. A separate nine with five-wide fairways and guest draw 995432 lost three rounds with service against one without it over three days. The issue warranted testing one stop per group.

## What the second play exposed

- In `funded.json`, reputation 55 and cash $10,000 are staged to make the upgrade reachable. Hire Casey, then Details → Club management → Staff level. The original $7,500 upgrade deleted Casey and all her assignments. The new transaction at `cd823b4b` fills one missing position and preserves existing staff. In `team.png` both results have the same price, pro-shop addition, roster size and $1,600 after reload. Only the right retains Casey. The original default roster and price remain available. There are still two different prices for recruiting staff through different routes.
- In `forecast.png`, $715 collected and $2,535 still booked stay constant. The existing $900 hire changes current cash immediately. Projected cash after upkeep goes from $3,339 to $2,408 as estimated operating costs change too. `6f4d6977` uses current cash plus uncollected bookings minus estimated costs. The first $195 moving from bookings into cash was counted once. New sales are excluded until paid.
- In `warning.png`, compare fixed ten-minute tee times with a 33-minute estimated clearance. Before `ba7391dd` this nine displayed an 11:49 AM finish despite that shortfall. A fixed congested Relaxed sheet initially warned about withdrawals and refunds. The later policy check below corrected the wording. Restoring adaptive spacing again estimates 5:28 PM. All three checks had seven playing, 36 starts, no remaining arrivals and $5,520.99 at minute 666.05. This was a next-opening preview. The 18-hole version already withheld the finish. Manual spacing remains available.

## Rejected service experiment

This section covers a discarded prototype. Do not promote `experimental-service.patch`. No changes to per-order duration were accepted in this study.

- `casey5.mp4` shows the day-seven save `casey.coursecraft` at minute 124. Watch Casey E. #5. Separate $9 orders pause the whole group repeatedly. A shared stop shortened the visible wait from 23.80 to 18.05 wall seconds. On 6 the second wait ended at 104.47 seconds on the right. On the left it had just begun. Sampling every 0.33 seconds, 6,495 / 6,492 animation intervals, 59.99 / 60.00 fps, both p99 16.8 ms. These browser frame timings are independent of the encoded video frame rate.
- In seven days of attendant-only trials, the shared stop changed 305/306 finishes to 306/306 and reduced player waiting from 4,673 to 4,059 minutes. But the different 4/5 exchange increased waiting on 18 from 46.35 to 64.70 player-minutes. On day two some extra wait was attributable to rescued rounds. On day three group five moved a real 3.55 minutes onto 18 even though it finished 12 minutes earlier. The shot lane was occupied. Keep that protection.
- Alternatives charging a minute for subsequent orders, sharing only one pass or grouping orders only on congested greens did not protect the last tee consistently. The one-minute exit rule was also retained. The original shared-stop experiment is the counterexample in `cart-results.json`. These figures do not describe the production candidate. The corrected `batch.js` trial marks the first customer's receipt. The first instrumentation attempt set an unrelated property and was discarded.

### Wall clock on a full experimental day

The uninterrupted session in `natural/` is the **discarded shared-stop branch**. A real browser, the staged empty eighteen, one snack bar bought through Shops and one named hire. The day ran at 1× except for reviewing the offer. No Finish day. From opening, the first paid party appeared at 59.1 seconds and Dana was selected at 60.7. The hire was affordable at opening and completed at 6:01 after the first missed request. Dana's spend moved from $65 to $74 at 6:40, $83 at 11:26 and $92 at 16:56. The last observed scorecard through 18 was at 21:36. The largest gap **between** cash increases was 3:32. Cash last increased at 44:25, leaving 4:53 to rollover. These intervals measure receipts, not compulsory waits. This example offered a meaningful choice sooner than 10–15 minutes. It does not establish that cadence for repeated expansion.

The club rolled to 06:00 with $3,189.00 at 49:18 wall time. The same amount appeared in the scripted baseline with both purchases. That agreement only covers the ledger. Individual stops differed. Over 152,740 frame intervals the heavily instrumented session averaged 51.62 fps with p99 33.3 ms and worst 783.3 ms. Repeated full game-state reads, screen captures and concurrent checks make it unsuitable for attributing hitches to any one change. The uncut WebM, rows, timings and settlement in that directory preserve the evidence. Keep the lighter matched Follow runs separate.

## Fresh nine through ordinary controls

On `a78e660a`, Willow Landing seed 995458, Parkland challenge, Relaxed, Friendly and club-v1. In Chromium at 1360×840, New Game → place nine tee and flag pairs and paint the fairways. The automated clicks use projected tile coordinates. This simple narrow layout cost $565.46, leaving $6,684.54 and all nine holes valid after 19.57 seconds from browser launch. This is not a human building-time estimate. The opening panel showed $2,340 booked, $1,207 estimated costs, $1,133 estimated profit and $7,818 projected closing cash. It did not require waiting for guests to fund service.

From the first monitored 1× sample at 06:00, Jamie C. paid $65 about 4.6 seconds in. Follow Jamie. At about 3:14 the inspector showed a missed drink on three as the golfer entered four. Pause, choose Review cart staffing and hire Skyler. Two $65 fees were in. Cash fell from $6,814.54 to $5,914.54. The earlier miss stayed unpaid. At 5:41 the cart receipt showed Jamie buying a $9 drink on seven. Use See Jamie C. to get back to play. Another $9 came in around 6:04. Save and Load at minute 96.50 restored $6,062.54, the four playing guests, Jamie selected and Skyler assigned. The evidence in `seedFull/` includes the uncut WebM, `rows`, `wanted.jpg`, `price.jpg`, `receipts.jpg`, `buyer.jpg` and `retained.json`. The benefit of a hire appeared in under 2½ minutes here. This is evidence of service, not a $900 payback. The first sale was only 1% of the purchase price.

## Frame pacing and large save

In `largeFinal/`, import the prior 243 MB `operations-1219/busy.coursecraft`, 42 guests, minute 422. Follow Alex J. at 1×, fast shots off. The before and after 24-second windows had 1,437 and 1,439 frame intervals, 59.91 and 59.96 fps, p99 16.8 ms and max 33.4 ms. Between them, ten diagnostic calls to `render_game_to_text` every two seconds took 531–788 ms each. The middle 20 seconds had 868 intervals, 43.4 fps, ten frames above 50 ms and worst 783.3 ms. This is a within-session check, different moments in play. It reproduces large stalls from instrumentation. Use a passive frame sampler plus inspector text and only read full snapshots outside performance windows. Saving and reloading at 440.55 restored all 42 golfers and $4,881.93 paused. See `../cost.cjs`, `largeFinal/windows.json` and `largeFinal/summary.json` from the drinks directory.

## Estimate against the actual customer policy

The warning at `ba7391dd` said refunds even on a club set to offer credits. The full report showed five departures costing $122 and zero refunds. At `d44af758` the preview quotes the applicable per-person credit, refund or goodwill voucher using the next charter fee and the existing congestion rate. At `e47dc07a` the last settled result appears separately above the next tee sheet. Only this course's latest sample is used. The denominator includes incomplete rounds. This panel says compensation because it includes all compensation in that operating day.

Play `jordan-original.coursecraft`, Live overview → Pace → Preview manual spacing. Compare leaving adaptive selected against applying ten minutes fixed. Close the panel, select Finish day twice, and reopen Pace. The active day was already booked in both runs. The change took effect at the next opening. `quote.png` shows the warning comparison and `decision.png` shows the two actual results. Automated browser controls, accelerated settlement through Finish day only. This is separate from the full wall-clock test.

| Day two | Fixed 10 | Adaptive 10-minute minimum |
| --- | ---: | ---: |
| Morning cash | $4,075.11 | $4,075.11 |
| Rounds finished | 31/36 | 36/36 |
| Average waiting per starter | 136.2 min | 4.4 min |
| Green fees | $2,196 | $2,196 |
| Beverage income | $621 | $648 |
| Compensation | $122 | $0 |
| Closing cash | $5,412.36 | $5,560.55 |

The fixed warning quoted $24.40 per departing guest, matching 40% of the $61 booked green fee. Five such credits were issued. The $148.19 difference is the measured balance gap after costs. The original, quoted and last-close displays gave identical opening and closing results across each pair. See `skipFixed/`, `skipAdaptive/`, `quoteFixed/`, `quoteAdaptive/`, `daysFixed/`, `daysAdaptive/` and `decision-check.json`. The new warning uses no new price or refund rule. The automated tests cover all three policies.

### Returning to adaptive

Use the same fixed save sequence above. At the start of day three, after seeing 31/36 finished, choose Preview adaptive spacing and Apply spacing. Existing bookings remain in place. Day three was already sold and finished 22/36 with 139.0 minutes of average wait and $341.60 compensation. Day four is the first adaptive opening. Export and reload the 06:00 save. Its 16 tee times end at minute 558. The browser finished 36/36, 7.3 minutes average waiting, zero compensation, $8,016.87 after costs. Replaying the export at 0.05-minute increments put the final group at 706.70, or 17:46:42.

The original preview said 23:02 and predicted overtime. The previous day's p90 duration included a queue averaging 136.2 minutes. The final change uses the existing daylight reserve for the late-start check when average waiting consumed at least one entire clearance interval on the last settled full course. Withhold a precise adaptive finish under that condition. This is a conservative display heuristic. The day following the recovery again shows a concrete estimate, 18:44. No adjustment to a player's clock, settlement, bookings or history.

Compare `history.png`, the raw four-day runs in `lockBack/` and `predictable/`, and `day4-replay.log` versus `day4-final.log`. Identical economic and pace snapshots on all four rollovers. Recorded Finish day actions are accelerated tests. Neither run represents four real-time days. On the small sample of two nine-hole policies and a single recovery, timing estimates remain sensitive to guest mix and conditions.

The weakest remaining point is the already-booked day. The description says existing bookings stay put. It still takes another close to see the improvement. A future review could display the actual effective day beside Apply spacing and recheck it across a Sunday or tournament. Keep existing bookings, prices and compensation unchanged.

## Combined check on the final playable code

On `03e4d8a6` the staged 18-hole `alex.coursecraft` replay in `clubFinal/` retained Alex's miss, a $900 Casey hire at minute 105.25, two $9 sales to Jamie L. and Dana E., and $1,479.93 across save and reload at minute 116.40. Then Finish day paid all bills. All 50 rounds completed, average wait 13.28 game minutes, $2,442 displayed operating profit, $3,189 closing cash. The hire was deducted separately. Compare `clubFinal/settled.jpg` with the unaccelerated, discarded service trial at the top of this report. The same cash does not imply identical timing.

At that close the advisor warned about less than two weeks of recent expenses. The save had no weekly history. In `src/game/advisor/advisor.ts` the fallback uses maintenance budget plus staff level times $500. With a $900 budget and level two after hiring, twice the fallback is $3,800. The warning threshold is plausible. The word “recent” and the recommendation to raise revenue need a check against a profitable club before there is settled weekly history. Do not simply suppress a genuine liquidity warning.
