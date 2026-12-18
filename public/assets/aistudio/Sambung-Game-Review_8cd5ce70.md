# Honest review: *Sambung — Kota, Desa & Pedalaman*

## The short version

**As a 3D transit toy, it's good. As an answer to your question, it isn't one yet.**

You asked: *what if the cities in a province had really good public transport, and could we live without a private car at all?* The game builds the world where the answer is already "yes, obviously." It doesn't let you test that answer, or find out where it breaks.

| Question | My rating |
|---|---|
| Craft and presentation | **7.5 / 10**. Polished for what looks like a solo or small project. |
| Fun for the first 20–30 minutes | **6.5 / 10**. The setup is charming but the loop thins out quickly. |
| Does it explore your "what if?" idea | **3.5 / 10**. The idea is the strongest part and the least developed. |

I think the third score is the one you care about. It's also the easiest to raise, because the foundation is already here.

---

## What I reviewed, and how much to trust this

- I only had the built `dist` bundle (one minified JS file, one CSS file, one HTML page), not your source.
- I read the game data out of the bundle: lines, stops, speeds, fares, tasks and the economy. The numbers below come from your code, not from guesses.
- I also ran it in a headless browser. It loads with **no console errors**, and I looked at the title screen, the in-game HUD, the network map and the help overlay.
- **I did not play it for hours.** Headless software rendering can't tell me how it feels at 60 fps, so I say nothing about game feel or performance.

---

## What's genuinely good

1. **The network design is smart.** You built a layered system with one backbone MRT (M1), a crossing LRT (L1), a downtown tram loop (T1), two bus rings (B1, B2) and three angkot loops (D1–D3). The angkot loops reach the villages and remote areas: Bukit Kabut, Situ Rawa Biru, the tea plantation and Hutan Lindung. That is how a real hierarchy works, with trunk lines feeding into local lines. Most transit games stop at the city.
2. **Including villages and remote areas is the most interesting choice in the game.** Almost every transit-utopia pitch ignores the countryside. The fact that you didn't is what makes your question worth asking.
3. **The routing is real.** Journey planning uses Dijkstra over all lines, with transfers between same-named stops and a walking-time penalty. It merges legs and gives you an ETA and a fare. That is more engineering than a game like this needs, and it works.
4. **The HUD and the polish are strong.** The guide bar ("Naik angkutan umum pertamamu → Dekati halte → tekan E") teaches the loop in one line. The minimap, the line-coloured badges, the toasts and the camera toggle all feel considered. The Indonesian setting (angkot, Banten, warung kopi, "Pelanggan setia") gives it a real identity and isn't a generic Western city.
5. **Free bikes with docks** is a good touch. First/last-mile matters in real transit, and you modelled it.
6. **Progress persists** in `localStorage`, and there's a v1→v2 migration path. That's careful.

---

## The core problem: the game can't answer its own question

To learn whether a city can work without a car, a game needs three things. Yours has the first and lacks the other two.

| Needed | In the game? |
|---|---|
| 1. A good transit network | ✅ Yes |
| 2. A reason to travel (errands, work, school, a hospital visit) | ❌ No. Trips are sightseeing "tasks" |
| 3. A baseline to compare against (the private car) | ❌ I found no car mode and no car-versus-transit comparison anywhere |

The result is that you can't feel the "what changes?" part. Nothing happens differently because transit is good. The tasks are things like *"Visit Kampus Utara," "Have a coffee at the warung," "Look at Kawasan Gudang."* They push you to **tour** the network, not **live** on it. You never miss a bus and lose an hour. You never carry groceries. You never get to a hospital in an emergency. You never learn that the last bus left at 21:00. So the game quietly assumes the answer instead of testing it.

Also missing, and each of these is a "many other questions" you mentioned:
- **No time pressure or schedule.** There are no appointments, no day/night and no weather. I found no sound, either.
- **No emissions, noise, congestion or land-use change.** These are the things that actually change when a province drops cars.
- **No cost-of-living picture.** More on this below.

---

## Balance findings (from your actual numbers)

### Speeds (units per second)

| Mode | Speed | Fare (per leg) |
|---|---|---|
| Walk / sprint | 4.4 / 7.8 | free |
| **Shared bike** | **10.5** | **free** |
| Tram T1 | 7.5 | Rp3,000 |
| Bus B1/B2 | 8.5 | Rp4,000 |
| Angkot D1–D3 | 9.0 | Rp3,000 |
| LRT L1 | 12.5 | Rp6,000 |
| MRT M1 | 16.0 | Rp8,000 |

**1. The free bike beats the tram, both buses and all three angkot lines.** It also doesn't wait at stops and doesn't stop to let people on. The only modes that beat it are LRT and MRT. So the best strategy for most trips is to ignore half your own network. Sprinting (7.8) is already about as fast as the tram. If the point is to show that good public transport is attractive, the game currently shows the opposite for buses and angkots.

I'm not saying the bike is wrong, because real-world bike share is great. The problem is that the speeds make surface transit feel pointless, and the game doesn't offer anything else that justifies it, such as rain, distance, cargo or a time limit.

**2. The whole province is tiny in time.** The map is 1800 × 1800 units. At walking speed 4.4 u/s that's about **7 minutes to walk across the entire "province."** The MRT end to end (720 units at 16 u/s) takes **~45 seconds**. When everything is minutes away, distance never costs the player anything, so you can't really feel why a car would ever matter. That weakens the "do we need a car?" question.

**3. Walking, running and vehicles are all too fast for the map's stated scale.** Your lore says **81 km²** (9 km × 9 km at 5 m per unit). Converting the in-game speeds at that scale:

| Mode | In-game speed | At 5 m/unit | Real-world typical | Roughly how much too fast |
|---|---|---|---|---|
| Walk | 4.4 u/s | ~79 km/h | ~5 km/h | ~16× |
| Sprint | 7.8 u/s | ~140 km/h | ~10–12 km/h | ~12× |
| Shared bike | 10.5 u/s | ~189 km/h | ~15 km/h | ~13× |
| Tram T1 | 7.5 u/s | ~135 km/h | ~15–20 km/h | ~7–9× |
| Bus B1/B2 | 8.5 u/s | ~153 km/h | ~20–30 km/h | ~5–8× |
| Angkot D1–D3 | 9.0 u/s | ~162 km/h | ~20–30 km/h | ~5–8× |
| LRT L1 | 12.5 u/s | ~225 km/h | ~30–40 km/h | ~6–7× |
| MRT M1 | 16 u/s | ~288 km/h | ~40–80 km/h | ~4–7× |

(Real-world figures are rough averages including stops, for comparison only.)

Two points follow from this:
- **Some speed-up is fine.** Walking at a true 5 km/h across a 9 km map would be tedious, and most games compress distance on purpose.
- **The compression is uneven.** Walking and biking are sped up far more (~13–16×) than buses and trams (~5–9×). That is why the bike beats every surface vehicle and why sprinting nearly matches the tram. Real-life buses are several times faster than walking, but in the game the gap is small.

I only reviewed speeds. I did not check **acceleration or braking** of vehicles, so I make no claim about those.

The HUD also shows distance in km (`distance × 5 / 1000`), which doesn't agree with the time compression above. Either call the map a "miniature" or "model province" in the lore (the real Banten is roughly 9,600 km², about a hundred times larger), or drop the km claims.

**4. The village service is too good to be true.** Estimating from loop length, vehicle count and speed, every line, rural ones included, comes around about every **1–1.5 minutes** (in game time). That's roughly one angkot a minute to a remote lake. In reality, rural service is the weakest part of any transit system: long gaps, early last runs and very low frequency. Because the game makes the countryside as well served as the city, the hardest part of your question is already solved for free. For this game's purpose, that's the main thing to fix.

**5. Loops hide detours.** D1, D2 and D3 are one-direction loops. D2's loop is roughly 3,200 units long, so if you just missed the stop you want, you may ride most of the loop. That's realistic, but nothing in the game explains it or lets you feel the cost. It reads as a quirk rather than a design decision.

---

## The economy doesn't model living

- You start with **Rp50,000** and the only income is **one-time task rewards**, about **Rp105,000** in total across the whole game. That's a lifetime budget of about Rp155,000, and then nothing.
- Fares are charged **per leg** with no transfer discount. A trip with two transfers on MRT, bus and angkot costs about Rp15,000. A player who rides a lot can run out of money.
- When you can't pay you just get a "Saldo kurang" toast. Nothing else happens: no job, no cheaper option, no consequence.
- Coffee is **free** (it doesn't deduct from the wallet), which is a small inconsistency in a game about fares.

Taken together, the money works as a soft limiter, not a model of affordability. A real "car-free life" question is partly about money: monthly pass vs. fuel, parking and insurance, and what the poorest households can afford. A monthly pass, a salary and a cost comparison would add that for very little code.

---

## Smaller notes

- **Network map legend is clipped at 720p.** In my screenshot, the legend ran off the bottom and D2/D3 were cut off. A scroll area or a wrapping grid would fix it.
- **No audio.** Even a faint ambient loop and a door chime would add a lot.
- **The first minute is good, the next ten are flat.** The guide bar teaches the loop well, but after your first couple of rides the game doesn't ask you to do anything different.
- **Task hints say what to do, not why.** "Mampir ke Alun-Alun Utara" is a map pin. The game would be stronger if the reason came with it ("buy a gift at the alun-alun before the last bus").
- **Rank titles** ("Warga Sambung" to "Juara Mobilitas") are nice, but they score *how much you rode*, not *how well the system serves people*. That's the wrong thing to reward in a game about public-transport quality.

---

## What I'd do next, in priority order

### 1. Give the player a reason to travel (biggest payoff)
Replace some "visit X" tasks with **daily-life missions** that have a deadline:
- *Get to the clinic in Desa Cikaret before 10:00.*
- *Take a sack of rice to the market and be home by dusk.*
- *Commute to the university, then pick up a sibling.*

These make timing, transfers and fares matter, and you can only finish them by planning around the network.

### 2. Add the "ghost car" (this directly answers your question)
After each trip, show: *"By car this would have taken X minutes, cost Y and produced Z kg CO₂. You took Z minutes and paid Rp…"* It can be a simple formula, with no car simulation needed. Once the comparison is there, the game starts telling the player something true.

### 3. Make the countryside hard (on purpose)
Give rural lines **long headways** (10–30 min), and have the angkot end service in the evening. Let the player **miss the last angkot** and get stranded. That is where the real answer to your question lives: *"Good public transport works in the city. What does it take to make it work in the village?"* A map where the answer is "it's hard, and here's what helps" is more honest than one where everything is already solved.

### 4. A province scorecard
At the end of a day or a run, report: % of places reachable within 30 minutes, average wait, cost per trip, and how many missions failed because of the network. This turns exploration into an assessment, and it's the thing that would make your question feel answered.

### 5. Let the player *change* the network (the true "what if")
The most interesting version of your game lets you add a line, raise a frequency or extend service hours, then see the scorecard move. Your Dijkstra planner and line definitions already live in data, so this is more reachable than it sounds.

### 6. Rebalance speeds and map size together
Keep walking comfortable to control, then fix the ratios between modes:
- **Make transit clearly faster than walking and biking.** As a target, bus and angkot should be about 3–4× walking speed, the tram a little less, the LRT about 5×, and the MRT about 6–7×.
- **Make the bike slower than the bus** (about 6–7 u/s with the current walk speed), so the surface network keeps its role.
- **Make the map larger or the walk slower** so that crossing the province on foot takes about 15–30 minutes and the MRT end to end takes about 3–5 minutes, instead of 7 minutes and 45 seconds today.
- **Then recheck the 5 m/unit claim and the km readout** against the new speeds.

Once rain, cargo and deadlines exist (see #1 and #3), the bike no longer dominates and the numbers get more forgiving. But the ratios above are worth fixing first, since they are cheap to change.

---

## Other questions your game could ask

You said "and many other questions too." These come out of your premise and fit the structure you've built:

- **Who is left out?** Elderly riders, wheelchair users, parents with strollers, night-shift workers.
- **What happens to the roads and land?** If parking and road space aren't needed, what becomes of them?
- **Does it need subsidy?** Fare-box recovery vs. public cost per rider.
- **How does it fail?** A line breakdown, a strike, a flood on the Cisambung bridge, and whether the network has a backup.
- **Freight and emergencies.** Ambulances, deliveries, farm produce. A "no private car" world still needs trucks.
- **Does behaviour change?** Do people live differently when the stops are close, and does the city densify around them?

Even two or three of these, answered with numbers, would turn *Sambung* from a transit playground into the thing you described when you started.

---

## Final verdict

You've built a beautiful, well-engineered **sandbox**, and the hard part, the world and the network, is done. What's missing is the **experiment**. Right now the game says "public transport is nice," when it could be showing the player *where it's enough, where it isn't, and what it would take to close the gap*. If you add errands with deadlines, a car baseline and a scorecard, this goes from a good toy to a real answer to your question.

I'd happily help with any of those steps, and the "ghost car" comparison is probably the best first one, since it's small and changes what the game means.
