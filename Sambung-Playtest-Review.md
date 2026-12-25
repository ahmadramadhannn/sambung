# Sambung — hands-on playtest review

**Session:** about 20 minutes in the running game (`localhost:5000`, dev server), English UI, fresh progress (after one reset), 1280×800 in Chromium.
**Focus asked for:** how easy or hard the train stations are — and anything else I found.

## How I played (read this first)

- I drove the real game loop: the game's own key handlers for **W/A/S/D, E, J, K, H, N, F**, the journey planner, the missions screen, and the fast-travel offer.
- I could **not** use the mouse to look around (pointer lock did not engage in the automated browser). To turn the camera I sent mouse-turn events directly to the page's own handler. So I turned and walked, but not with a normal mouse.
- I **did not finish a single transit ride.** I took the mission, planned a route, tried to enter the station, and got stuck in the elevated station after fast travel. That is the main finding below.
- I also read the source (`transit.ts`, `models.ts`, `wayfinding.ts`, `engine.ts`, `store.ts`) to check what I saw in play. Code facts are marked as such.

---

## Short verdict

| Question | Score |
|---|---|
| Station design and visuals | **7 / 10** — the hubs look and feel like real stations. |
| Station ease of use (getting in, out and to the right platform) | **4 / 10** — good signs, but the gate / level flow is easy to break. |
| Polish in play (time, language, fairness) | **4 / 10** — the clock is harsh and several prompts are still in Indonesian. |
| Fun in the first 20 minutes | **5 / 10** — I wanted to ride trains; I spent the time fighting the station instead. |

The problem is not the look. The problem is that the station expects a **strict order of steps**, and when the game itself puts you in the wrong place, it gives you no clear way back out.

---

## 1. What the stations do well

1. **They look like real transit hubs.** At Stasiun Selatan I saw elevated platforms, a canopy, benches, waiting NPCs, a passing M2 train, coloured platform strips and a "LIVE BOARD" with B2 / M1 / M2 / T1 and live arrival times ("±14 sec", "Segera Tiba"). It reads as a real station at a glance.
2. **The live board and the wayfinder panel are a good idea.** The board tells you what is coming and on which track. The wayfinder panel lists the nearest entry gate, exit gate, ticket machine, platform and transfer point with **distances in metres and direction arrows**. The level label is useful too ("Ground Level", "Level 1 · 5-Platform Walking Hall").
3. **Clear role split for gates.** Entry gates are green, exit gates blue, ticket machines amber. When I pressed E on the exit gate, the game correctly told me to use the Entry Gate next door.
4. **The help overlay is strong.** It explains the hubs, the 4-platform stations, the walking hall at Stasiun Selatan, the 3-line transfer at Persatuan, and Tap-In rules in one screen. The station sign legend (ring colours) is a nice touch.
5. **The journey planner is genuinely good.** 30+ destinations, sorted by time, with fare, line sequence, number of transfers, live ETA and a car-cost comparison. A plan from Stasiun Selatan to Desa Cikaret gave **M2 → L1 → D3, 2 transfers, Rp17,000**. That is real routing work.

---

## 2. Where the stations are hard — the main findings

### 2.1 Fast travel can drop you inside the paid hall with no Tap-In (serious)

What happened in play:

1. I wandered on foot until the "far from route" offer appeared: *Fast travel to Stasiun Selatan? 1.7 km, +7 min.*
2. I pressed **F**. The game said "Fast travel to Stasiun Selatan (M2) · +7 minute trip" and moved me.
3. I landed on **"Level 1 · 5-Platform Walking Hall"**, next to the M2 platform, at the same height as the trains — but with **`tappedIn = null`**.
4. The HUD said **"Tap-In first at Stasiun Selatan Ticket Gate"** and the prompt said **"Tap-In at Ticket Gate first"**.
5. The M2 Entry Gate was **60–76 m away** and the level is wrong: the gates and ticket machine are on the **ground floor**, and I was above them. The wayfinder only showed Entry Gate, Exit Gate, Ticket Machine, M2 Platform and "M1 · M2 · T1 Transfer". **No stairs, escalator or lift was listed.**
6. I walked straight at the entry-gate arrow and hit a wall (distance stayed exactly 60 m for three tries). I could strafe and back up, but I found no signposted way down in the time I had.

From the code: `triggerFastTravel()` resolves the stop's ground height with `resolveInfraGround(...)`. For an elevated line such as M2, that snaps the player **up onto the elevated structure** at the stop's x/z. The fare-gate check only runs on ground level (`if (!onElevatedSurface)`), so the player lands **above the barriers**, inside the paid zone, without passing a gate. Elevation-only entry gates exist only for 4-track M1/L1 stations, not for M2.

**Why it matters:** the game's own rescue feature (fast travel) can put a player into a state where the route cannot be continued by the normal rules. A new player who gets lost once and presses F is likely to end up there. I could not find stairs in a few minutes of trying; a player might eventually find them visually, but nothing in the UI points to them.

**Suggested fix (small):**
- In fast travel, if the target is a rail stop, place the player at the **ground-level entry point** of that station (the existing `elevatedGroundExitPoint`), not at the stop x/z. Or:
- If fast travel lands inside the paid area, give the player a **free Tap-In** with a toast ("Fast travel validated your card"), and add a "Way out: Lift / Stairs" entry to the wayfinder.

### 2.2 The wayfinder arrow points through walls, and vertical transport is missing

- The arrow angle is a simple bearing from the player to the feature (`atan2` of right/forward components). It does not route around walls, gates or levels. At ground level, chasing the Entry Gate arrow took me **into the exit gate first** (prompt: "Exit gate only — enter at the Entry Gate next door"), and later I was blocked by the barrier with the arrow still pointing forward.
- At Stasiun Selatan, when you are not tapped in, the 5 wayfinder slots go to Entry Gate, Exit Gate, Ticket Machine, Platform and the static **"M1 · M2 · T1 Transfer"** marker. The stairs / escalator / lift slot is pushed out. So on the floor where you most need "how do I get down or up", the panel does not tell you. (Code: `syncWayfinding()` caps at 5 items and adds `vertical` last.)
- The level label is helpful, but there is no map or floor guidance inside the hall. The help text says "take the right escalator or lift" — the game does not show which one is right.

**Suggested fix:** make the vertical item always take a slot when the player's level does not match the target's level, and draw the in-world markers at the stairs/escalator/lift. Optionally snap the arrow to the nearest stair/lift when the straight path is blocked.

### 2.3 Separate gate banks per line at one station add hidden walking

At Stasiun Selatan, M1 and M2 each have their **own** entry gate, exit gate and ticket machine. When my route switched from M1 to M2, the wayfinder panel silently changed from "M1 Entry Gate / M1 Exit Gate / M1 Ticket Machine" to "M2 Entry Gate / M2 Exit Gate / M2 Ticket Machine". The two gate banks are about **26–36 m apart**, with different ticket machines.

This is realistic for a big hub, but the game does not tell you "M1 and M2 have different gates here" before you walk to the wrong one. The first panel also showed "M1 · M2 · T1 Transfer" at 45 m, which competes with the gate instructions.

**Suggested fix:** on the panel, group by line ("Your route: M2 — use the M2 Entry Gate") and dim the other line's gates. A small "M2 gates: east side / M1 gates: west side" note would save a lot of blind walking.

### 2.4 Gate collision makes walking feel stuck

Twice I stood against a fare barrier and pressed move keys: the feature distances did not move by **one metre** for several seconds (`entry 36 m` repeated, then `entry 60 m` repeated). Turning around and walking worked, so movement was not broken — the collision was. In the first case the prompt told me the right thing ("Exit gate only — enter at the Entry Gate next door"), but with no sightline cue to the correct gate (the ring may be behind you) it reads as "the game is stuck".

**Suggested fix:** when the player bumps the barrier, show a short directional hint ("Entry gate is behind you, 12 m →") or nudge them along the barrier toward the nearest entry gate.

---

## 3. Time, missions and fairness

- **The clock runs at about 1 game minute per 4 real seconds** (measured: 0.75 game min in 3.0 s). One game hour is four real minutes.
- **Menus do not pause the clock.** While I read the journey planner (33 destinations) and the mission list, the clock kept moving: 07:39 → 07:44 → 08:07 → 08:20. My first mission, "Deliver Medicine to Cikaret Clinic" (55 game minutes), **failed on the timer while I was still reading and turning around**. It counted as `failed: 1` and I saw **no clear failure message**; the mission chip simply disappeared.
- 55 game minutes is only about **3.7 real minutes**. For a route that needs **M2 → L1 → D3 (2 transfers)**, plus a tap-in, a walk in the station, transfers and a walk at the end, that is very tight for a first-time player who has never seen the station. It is fine as a challenge once you know the network; it is unfair as the **first** mission offered.
- After fast travel, the +7 min was added instantly, which took another 7 game minutes off the deadline.

**Suggested fix:** pause the clock in overlays (or slow it in the planner), show a clear failed toast, and either give missions their own timer that starts when the route starts, or extend the first mission's limit.

---

## 4. Language and small bugs I saw

1. **Mixed languages with EN selected.** Many strings stay Indonesian while the UI says EN:
   - Prompt: "Pilih tujuan perjalanan" (choose a trip destination)
   - Prompt: "Jalan ke platform M2" (walk to M2 platform)
   - Prompt: "Tap-In di Gerbang Tiket dulu" (tap in at the ticket gate first)
   - Fast-travel toast: "Fast travel ke Stasiun Selatan (M2) · +7 menit perjalanan."
   - Station area names mixed: "Pusat South City", "SOUTH CITY" vs "Kota Selatan" elsewhere.
2. **Journey planner "Save vs car" can be negative.** For Stasiun Selatan → Desa Cikaret it showed **"Save Rp-5,600 vs car"**; Stasiun Selatan → Harapan Barat showed **"Save Rp-3,700 vs car"**. A negative "save" is confusing wording; it should read "Rp5,600 more than car" or be hidden if the trip is slower or pricier.
3. **Planner travel times look like wait time, not trip time.** Every option showed a very small time (4 sec, 9 sec, 2 min), which looks like the ETA of the next vehicle. The label "2 min" for a 3-line trip with 2 transfers is misleading.
4. **The journey planner is a long scroll.** 30+ buttons in three columns, no search or filter. The mission destination "Desa Cikaret" was in the bottom third; I had to scan the list. A search box or a "mission destinations" filter would help.
5. **The wayfinder's map markers and the panel disagree in a subtle way.** The panel said "M1 Entry Gate ↑ 30 m" and the world marker for the same gate was visible right in front; walking forward took me past it and the next panel asked for the M2 gate instead. Without the 3D view it is hard to judge, but the switching between line-specific gate sets mid-walk is disorienting.
6. **Positives:** the music/sound toggle works, the language switch works, tasks list, scorecard and the "V" camera toggle are reachable. The reset in Help worked (tasks, wallet, clock reset to 07:30, Rp50,000) — but note that after a reset + page reload the **saved player position was not cleared** and the player reloaded at the old saved spot, not at spawn.

---

## 5. What I could not check

- Riding a train, boarding, transfer walk, Tap-Out, and the arrival experience. I never got a ride to start, so I make **no claim** about ride comfort, transfer signage in practice, or how it feels at speed.
- Real mouse look and camera feel (pointer lock did not engage in my automated browser).
- Frame rate and performance on a normal GPU. The dev build ran at a low, software-rendered speed for me, so I cannot judge smoothness.
- The village day challenge, the scorecard tuning, disruptions, weather, policies and infrastructure changes. I only saw their buttons.
- Free bikes, angkot, tram boarding (I did see the tram ring at spawn: "Stasiun Selatan · Trem T1 — no Tap-In", which is a nice touch).

---

## 6. Priority list

1. **Fix fast travel into stations (M1/M2/L1/K1).** Land at ground level or auto-tap-in. This is the one bug that can strand a player.
2. **Always show the vertical link (lift / escalator / stairs) in the wayfinder when your level is not the target's level**, and put the arrow on it.
3. **Pause the clock in overlays** and show a clear mission-failed message. Reconsider the first mission's time limit.
4. **Finish the English strings** for prompts and toasts, and fix the "Save Rp-5,600 vs car" wording.
5. **Group gates by line** in the wayfinder at Stasiun Selatan and the other hubs, and tell the player which gate bank matches the planned line.
6. Add a barrier-bump directional hint and a search/filter to the journey planner.

**Bottom line:** the stations are well built and well signed on paper. In play, the strict "street → gate → tap-in → up → platform" order breaks when the game itself moves you (fast travel), and the signs do not carry you across levels. Fix those two things and the station experience would jump from "frustrating" to "clear".
