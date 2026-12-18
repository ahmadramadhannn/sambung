

## Where each idea stands now

| # | Idea | Status in your build | What's left |
|---|---|---|---|
| 1 | Population and demand | ❌ Not done | The main open item |
| 2 | Ghost car | ✅ Done, one bug | Fix the car's distance; show assumptions |
| 3 | Messy mode | 🟡 Partly done | Random events, crowding, a "bad day" preset |
| 4 | Infrastructure types | ❌ Not done | Underground, elevated, at-grade, BRT choices |
| 5 | Speed and scale | ✅ Done | Nothing (the 15× game clock fixed it) |
| 6 | Public budget | ❌ New, from the v2 review | Policies are free today |
| 7 | Grade from outcomes | ❌ New, from the v2 review | The grade is a fixed-bonus formula |

**Suggested order:** 6 → 2 → 1 → 7 → 3 → 4. The reasons are in the build-order section at the end.

---

## Already done (kept short, for reference)

- **Speed and scale (#5).** The game clock runs 15× real time, so effective speeds are realistic (walk about 4.6 km/h, bus about 18.6 km/h, MRT about 29 km/h, K1 about 35 km/h). The bike is slower than every vehicle. No further work needed.
- **Ghost car (#2), the basic version.** After each trip the player sees time, cost and CO₂ against driving, with a running total. The bug is covered below.
- **Messy mode (#3), the basic version.** Three manual disruptions (Cisambung flood, LRT signal fault, rush-hour gridlock) plus rain. The remaining parts are below.

---

## 6. Public budget (do this first)

**The problem.** The four policy levers (angkot fleet 1–3 units, angkot hours to 23:30, integrated fare capped at Rp10,000, bus priority lanes) just set a flag. They cost nothing. The scorecard shows a falling fare-box recovery number (for example 78%, "22% needs subsidy"), but nothing limits the player. So the best strategy is always "turn everything on," and the experiment can't show a trade-off.

**The idea.** Give the province a **daily or monthly public budget**. Each lever costs money, and the player has to choose.

**A simple model**
1. **Income per period:** fare revenue from the trips actually taken (the fares already exist: MRT Rp8,000, LRT Rp6,000, bus Rp4,000, tram and angkot Rp3,000) plus a fixed subsidy from the government.
2. **Costs per period:** running each vehicle (more vehicles and longer hours cost more), plus a one-off or per-day cost for each policy.
3. **Starting proposals to tune** (these are my guesses, not data):
   - A second or third angkot per line: cost grows with every extra vehicle.
   - Night service to 23:30: cost grows with the added hours.
   - Integrated fare cap: lowers revenue (so it costs money in lost fares).
   - Bus priority lanes: a one-off build cost.
4. **Show the balance on the scorecard** next to the grade, and make a deficit visible.
5. **Consequence:** if the budget runs out, a lever switches off, or the grade is capped. The player has to find the cheapest way to cover the villages.

**Why it matters.** Your own verdict text says "the challenge is keeping public subsidy sustainable," but the game doesn't enforce it. With a budget, an "A" has to be an *affordable* A.

---

## 2. Ghost car: fix the distance and show the assumptions

**The bug.** From the code, the car comparison uses the **length of the transit route** as the car's distance. Transit routes are often longer than a direct drive, especially on the loop lines (D2 alone is about 3,240 units long). A car wouldn't drive the loop, so the car's time, fuel and CO₂ are overstated, and the comparison leans toward transit.

**The fix**
- Use the **direct road distance** between the start and end points. On your grid of roads, the Manhattan distance between the two stops is a reasonable approximation.
- Keep transit's own distance for transit's time, cost and CO₂.

**Show the assumptions.** The current inputs are fixed placeholders: car speed 26 km/h (32 with bus priority), 4.5 minutes for parking, Rp3,150 per km plus Rp5,000 for parking, and 0.21 vs 0.045 kg CO₂ per km. Add a small "how this is calculated" note so the player can see them, and check them against real figures for Indonesian fuel prices, parking and emissions.

**An extra option.** Let the car side react to the world. In rush-hour gridlock the car should slow down too (the code already slows the car in that case, which is good), and parking could cost more downtown than in a village.

---

## 1. Population and demand (the biggest open idea)

**The problem.** The cities are big but quiet, and I found no population, demand or crowding logic in the build. The "% reachable within 30 minutes" figure in the scorecard starts from **one origin (Stasiun Selatan)** and counts **unique stop names**, so a remote lake stop weighs the same as downtown.

**Why it matters.** Density decides whether transit works. Busy places need frequent service, quiet ones don't, and without that difference the game can't show *why* a line succeeds or fails.

**A simple way to build it**
1. Give each zone a **population** and a **jobs** number. Downtown high, residential medium, villages and remote areas low. Zone types already exist in the map data, so this is mostly one number per zone.
2. Use those numbers in the **coverage metric**: weight each stop by the people near it, and measure from several origins (or between many pairs of zones) instead of one.
3. Generate **trips between zones** at set times (a morning commute, a midday errand, an evening return). A basic rule is enough: bigger and closer zones attract more trips.
4. Use the demand for **waiting people and crowding**: more people at the MRT in the morning, almost nobody at a village angkot stop at night. Full vehicles you can't board give a reason for a bigger fleet.
5. Feed it into the **budget** (#6): busy lines earn more fares, quiet rural lines need subsidy. That is the real tension behind your question.

**Cheap first step:** just weight the coverage metric by zone population and use three or four origins. It needs no new simulation.

---

## 7. Grade from outcomes, not fixed bonuses

**The problem.** The coverage and wait times come from real routing, but the grade adds and subtracts fixed amounts for each switch (night service about +11 to +14, integrated fare +8 to +14, flood −6 to −9, signal fault −5 to −6). The grade changes with which switches are on, not with how well the network serves people, so a player can find the best combination by trial and error.

**The idea.** Compute the grade from **sample trips**:
1. Define a set of test journeys for each resident profile (General, Elderly, Night-shift, Trader), such as the six daily missions plus a few others.
2. For each one, run the real route planner under the current policies and disruptions.
3. Count how many arrive **within the time budget**, **within the money budget**, and **before service ends**.
4. The grade comes from the share of trips that succeed, weighted by people (#1) and capped by the budget (#6).

This also makes the "who is left behind" panel stronger, because each profile's verdict is backed by actual trips, not a fixed note.

---

## 3. Messy mode: finish it

**What exists:** three manual toggles and rain. **What's missing:**
- **Random events.** A flood, a breakdown or a gridlock that appears during play and has to be handled, not just switched on from a menu.
- **A "bad day" preset** that turns several problems on at once, for a quick before/after comparison.
- **Crowding.** Full vehicles you can't board (needs #1).
- **Skipped stops and unreliable timing**, such as random delays on the surface lines.
- **Visible feedback.** After a trip, show what the mess cost: *"You waited 11 min (vs 2 on a normal day) and missed your appointment."*

**A caution.** If it's only annoying, players will turn it off. Give each problem a clear reason, and let the player see what fixing it would change (for example, bus priority lanes helping in gridlock, or K1 as a flood backup, which you already do well).

---

## 4. Infrastructure types (underground, elevated, at-grade)

**What the game does today.** I found no tunnel or elevated code. Everything runs at street level, and M1 and L1 still cross at ground level at Persatuan.

**Why it matters.** Grade separation, meaning a line that doesn't share space with cars and pedestrians, is what lets a metro be fast and frequent. The choice is mostly cost against demand:

| Type | Cost (rough) | Build time | Best for | Downsides |
|---|---|---|---|---|
| Underground metro | Highest, often 3–5× elevated | Longest | Very dense cores with no room above ground | Expensive, disruptive to build, hard to extend |
| Elevated LRT/MRT | Middle | Medium | Busy corridors with a wide road below | Noise, visual impact, stairs and lifts at stations |
| At-grade tram/LRT | Low | Short | Moderate demand, short or downtown lines | Shares crossings, so slower and less reliable |
| BRT (dedicated bus lanes) | Lowest | Shortest | Medium demand, quick wins | Lower capacity, needs enforced lanes |

Jakarta is a real example: its MRT is mostly elevated with an underground section in the centre, and its LRT is elevated.

**How to add it without a huge rewrite**
- Start with a **per-line "grade" setting** (at-grade, elevated, underground) that changes speed, reliability under gridlock and cost. Only then add the visuals (pillars, tunnels, stairs).
- At-grade lines should be affected by rush-hour gridlock and level crossings, while separated lines should not. That makes the difference visible in play.
- Tie each choice to the budget (#6). Underground is only worth it where demand (#1) is high.
- You already have a good hook: bus priority lanes work as a small version of this idea, since they speed up surface lines in gridlock.

This is the largest feature on the list, so leave it until the budget, demand and grade work.

---

## Suggested build order

1. **Public budget (#6).** It gives every other lever a cost, and it is the biggest single improvement to the experiment.
2. **Ghost car fix (#2).** A small change that makes the comparison trustworthy.
3. **Population weighting (#1), the cheap first step.** Weight coverage by zone population and use more than one origin. It also gives the budget real revenue differences.
4. **Grade from outcomes (#7).** Easier once #1 and #6 exist.
5. **Finish messy mode (#3).** Random events and crowding, using the demand from #1.
6. **Infrastructure types (#4).** The biggest feature, so it comes last.

If you only do two things, do **#6 (budget)** and **#2 (ghost car fix)**. Together they make the experiment fair, which is the main thing the updated build still lacks.
