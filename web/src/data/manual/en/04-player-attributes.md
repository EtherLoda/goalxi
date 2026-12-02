---
order: 4
slug: player-attributes
title: Player Other Attributes
status: full
lastUpdated: 2026-11-29
relatedChapters: [2, 3, 5, 18, 30]
relatedEntries: [current-vs-potential-skills, potential-level-meaning, experience-meaning, specialties-meaning, condition-form-injury]
---

# Player Other Attributes

Skills (chapter 2) and positions (chapter 3) are the player's "hard metrics", but on-pitch performance is also **directly shaped by a set of other attributes**. This chapter covers the "soft metrics", and focuses on explaining **what each attribute actually does inside a match**:

- **PWI** — the aggregate score (for comparison, scout reports, squad overview)
- **currentSkills vs potentialSkills** — the two lines on the radar chart
- **potentialLevel** — potential level (0–20, same scale as skills)
- **form** — short-term state, affects **every key in-match event**
- **experience** — long-term accrual, affects **every key in-match event**
- **stamina** — the player's stamina talent
- **in-match current energy** — remaining energy during a match (the energy bar)
- **injury** — fitness status (gates availability)
- **specialties** — 9 universal specialties, in DIAMOND / GOLD / SILVER tiers (see [chapter 30: Player Specialties](30-specialties.md))
- **age** — age (28+ triggers the skill-decay system, see below)

> **The core idea**: **form, experience, and in-match current energy together determine the player's per-event performance on almost every match event** — goals, assists, tackles, saves, key passes, dribbles... The PWI is only a **pre-match estimate**; what actually happens on the pitch is governed by these three.

---

## PWI — the aggregate score

**PWI = Player Worth Index** = the player's overall score. You see it next to the radar chart, on the player card, in the transfer market, in scout reports.

**PWI is shaped by three factors** (qualitative):

1. **currentSkills** — the dominant factor. High headline skills → high PWI
2. **potential** — an amplifier. At the same skill levels, a high-potential player has a higher PWI ceiling (a low-potential player tops out no matter how much they train)
3. **form** — a fine-tuning factor. High form nudges PWI up, low form nudges it down

> **High PWI ≠ guaranteed good performance on the pitch**. Two players with the same PWI, deployed in different positions, will produce wildly different results (position weights differ). Always read PWI together with **position** ([chapter 3](03-positions.md)).

**When to look at PWI**:
- **Transfer market comparison** — PWI is the core metric for **your own judgement**, but **the asking price is set by the seller manually**; there's no PWI→price formula
- **Scout reports** — the PWI range the scout gives is a quick way to gauge a player's bracket
- **Squad overview** — scan the PWI distribution of your core players at a glance

> **PWI ≠ starting price / wage**. The starting price is set by the seller manually; the wage is fixed at **player generation** (related to age + a random component, **not** to PWI directly). High PWI **may** correlate with a high wage (because the age term in the generation formula also drives the PWI ceiling), but the relationship is **not causal**. When you read PWI, **don't** assume "high PWI = must be expensive".

---

## currentSkills vs potentialSkills — the radar's two lines

On the radar chart each skill has **two lines**:
- **Solid line** = `currentSkills` (current ability — what shows on the pitch right now)
- **Dashed line** = `potentialSkills` (ceiling — skills stop growing here)

**The gap between the two lines = how much room is left to grow**:
- **Developed players**: the two lines almost overlap (already at ceiling)
- **Undeveloped players**: big gap (still growing)

Skills stop growing when they hit `potentialSkills` (won't exceed the dashed line). **The potential values are fixed by the player's potential**; once `currentSkills` hits the cap, that's it.

**How they grow**:
- **Matches** — awards +1 to skills after matches based on in-match contribution (within the potential range)
- **Training** — Thursday weekly training tick by category

See [chapter 2](02-player-skills.md) "how skills grow" for details.

---

## potentialLevel — potential level

Potential uses **the same 0–20 scale and labels as skills** (see appendix A3), e.g. "Potential: Apex (12)".

- **How it's computed**: the average potential ceiling of the player's **four strongest skills** (set pieces excluded), floored. "Potential 12" = his four best skills can average 12.
- **Independent of current ability**; it's the player's **ceiling**. Weak skills don't drag it down (a striker with low defending potential is not a low-potential player).
- **Distribution**: most new players land at **11–14**, peaking at 12–13; **about 7% reach 16+**, under 1% reach 18+.
- **Academy**: shown as "unknown" while fogged, revealed by scouting / promotion. Promoting a youth with potential **10 or lower earns no academy rating**.

---

## form — short-term state

**form = short-term state**, **directly affects the player's real-time performance in every match**. Native **1–8 scale** (peaking at 8 Excellent, with 4 Average / 5 Passable in the middle).

### What form does in a match

For every match, form determines a **status bonus** that's applied to the final outcome of **almost every match event** — goals, assists, tackles, saves, key passes, dribbles, aerial duels, etc.:
- **Higher form → closer to peak output**, with smoother diminishing returns across the upper bands (6 Good / 7 Solid / 8 Excellent)
- **Low form (1 Terrible / 2 Poor / 3 Weak)** → noticeable drop across on-pitch actions
- Holding 7–8 over multiple matches = clearly hot; sitting at 1–2 = clearly cold

> Two players with the same skills and position — one in Excellent form vs one in Terrible form — the first will systematically outscore the second on goals, saves, and duels.

### How form changes

Form is updated during the **weekly training settlement** (Thursday 00:00 UTC), in the same transaction as stamina and training results. Each week only about **1/3 of the squad** is recalculated; the longer a player has gone without a form change, the higher his chance of being selected. Players not selected keep their exact form for the week.

Factors:
- **Minutes since the last weekly update**: 90+ is best, 45-89 gives a small boost, 1-44 a slight drag, 0 a clear drop
- **Stamina**: better post-match stamina makes it easier to hold or improve form
- **Training**: being in the locked training roster and actually training gives a small boost; a skill level-up adds a tiny extra
- **Injury**: playing through an injury clearly drags form down
- **Hidden personal baseline, composure/experience-driven consistency, and a small random component**

**Results, fan emotion, opponent strength and league position are not used.** Those would make strong teams stay strong and weak teams stay weak.

### How form relates to PWI

PWI display also factors in form (high form → PWI displays a bit higher, low form → a bit lower), but **PWI is only an estimate** — the real role of form is the per-event bonus inside the match.

### How to read it

- Player cards use the shared **1–8 tier labels**: Terrible / Poor / Weak / Average / Passable / Good / Solid / Excellent (see [appendix 3](A3-tier-labels.md))
- Exact decimals are not shown; don't judge a player from one week's move — form has genuine random noise

### When form matters

- **Short-term decisions** (pushing for the title this season) → form is critical, buy by form
- **Long-term decisions** → form's natural noise can be ignored; look at potential + experience

---

## experience / level — long-term "seasoning"

**experience = cumulative XP**, earned after every match. **Level** starts from 0, **no upper cap on level** (the L20 display cap is documented in [appendix 3](A3-tier-labels.md)).

### What experience does in a match

For every match, experience determines an **experience bonus** that's applied to the final outcome of **almost every match event** — goals, assists, tackles, saves, key passes, etc.:
- **0 XP → bonus is neutral** (no boost)
- **High XP → bonus > 1** (key events get a proportional boost)
- **Diminishing returns** — the more experience, the bigger the boost, but with **slowing growth at the top end** (the curve flattens as you accumulate)
- **No hard cap** (the L20 display caps, but internal XP keeps growing, and the bonus keeps approaching the asymptote — just ever more slowly)

**Bottom line**: **high-experience players have systematically better event outcomes**. Same skills, same position, but an old head vs a rookie — the veteran is reliably better on key events.

### Leveling cost

**Linear**, +2 XP per level:
- L0 → L1 needs 10 XP
- L1 → L2 needs 12 XP
- L2 → L3 needs 14 XP
- ...
- L5 → L6 needs 20 XP
- ...

### The tier label

Once experience crosses certain thresholds, the matching tier displays (see [appendix 3](A3-tier-labels.md) for the full table). **Display caps at L20** — the internal level can keep climbing, but the tier label never goes above `L20 transcendent`.
- Hover for the raw XP
- Past L20, every player looks like "transcendent" in the UI; raw XP is how you tell them apart

### How experience grows (multiplier by match type)

- National team **5x** (fastest growth)
- Playoff 2x
- League / cup 1x (baseline)
- Friendly 0.1x (almost no growth)
- Tournament 0 (doesn't count)

Playing a full 90 minutes = full base XP; 45 minutes = half; 10 minutes off the bench = nearly nothing.

### The veterans' penalty bonus (why experience is valuable)

Penalties use a **dedicated bonus** that looks at **form + experience only, ignoring in-match current energy**:
- **Bottom line**: **veterans are more reliable from the spot** — they aren't affected by stamina, and the experience bonus still applies

### Why experience is long-term value

- Experience is **non-reversible** (never decreases)
- It grows **every match** (even 1 minute off the bench)
- Older players accumulate more experience → more reliable on key events
- PWI display also factors in experience (one of the PWI factors), but PWI is only an estimate; the real role of experience is the per-event bonus inside the match

---

## stamina / in-match current energy — the in-match energy curve

**Two concepts to keep separate**:
- **stamina** = the player's "**stamina talent**", shown on the player card / radar
- **in-match current energy** = the **remaining energy** during a match, shown on the live-match energy bar

### In-match current energy lifecycle

| Phase | Behaviour |
|---|---|
| Kickoff | current energy = `stamina` talent (full tank every match) |
| During the match | continuously drained (running, duels, saves, actions all cost energy) |
| Halftime (15 min) | **partial recovery** (a small amount) |
| Substitution | **incoming player's current energy = `stamina` talent** (full tank) |
| After the match | current energy is discarded; player returns to "full" for the next match |

### What in-match current energy does on the pitch

For every match, current energy determines an **energy bonus**:
- **Energy plentiful** (consumption not yet past the "warm-up window") → bonus is neutral at 1.0 (**peak performance**; on-pitch actions unaffected)
- **Overdrawn** → bonus **drops sharply**, more drain = faster drop
- There's an intentional "warm-up window" at the start: until consumption passes that point, **performance does not decay** (gives players an early-match protection window)

**Bottom line**:
- **Full energy at kickoff** → on-pitch performance is unaffected
- **Drained by the second half** → performance drops sharply
- **A halftime sub coming on** → 100% energy, energy bonus is neutral (great for late-game attacks)

### The stamina talent itself

- **stamina does NOT permanently drop from match consumption** — it's a "talent" that defines the **starting energy pool** and the **fatigue resistance** for every match
- **High-stamina players** = bigger pool, **more fatigue-resistant** → less likely to collapse late in the match
- Between matches, the stamina talent **does not change** (it's a talent, not a current state)

### How to read it

- During a live match, the player card shows an **energy bar** (green / yellow / red) — this is the in-match current energy
- Updates in real time — no need to consult the radar
- The stamina talent itself is shown on the player card / radar under the "stamina" label

### How stamina differs from form / experience

- **stamina talent** = the player's **stamina ceiling** (kickoff starting point)
- **in-match current energy** = this-match's remaining energy (transient)
- **form** = **cross-match short-term state** (affects every action)
- **experience** = **long-term** accrual (affects every action)

---

## injury — fitness status

A player has a **current injury** state, **3 buckets**:

| State | Meaning | Behaviour |
|---|---|---|
| healthy | not injured | plays normally |
| **minor** | can keep playing | ability reduced (set by the system) |
| **severe** | must leave the pitch | **forced sub**; same-position bench player comes on, otherwise 10 men |

**Why 2 on-pitch buckets instead of 3**: an older version had a "moderate" tier (must leave the pitch); from 2026-08 it was merged into `severe` (both are "must leave the pitch", the only difference is recovery length, which is now driven directly by the injury value rather than a severity label). On the pitch today, only minor vs severe matters.

**Injury types** (5 kinds):
- `muscle` (muscle)
- `ligament` (ligament)
- `joint` (joint)
- `head` (head)
- `other` (other)

**How injuries happen**:
- Triggered by match events (tackle / sprint / jump / collision / overuse, can happen any match)
- Probability scales with **age, stamina, and the `PHYSICAL_BEAST` specialty** (older / low-stamina players are more injury-prone; Physical Beasts pick up fewer knocks)
- **Each player can only be injured once per match** (the engine de-duplicates)

**How to read / use injuries**:
- Player card / detail page shows the "injury" status
- A severe injury **locks the player out of the starting XI** (lineup buttons are disabled)
- Major injuries generate an "injury record" event

**Practical implications**:
- Before buying, check the injury history (lots of injury record events = injury-prone, be careful)
- On matchday, a severe injury forces a sub; **if no same-position sub is available, the player is sent off** (10 men)
- For minor injuries, it's your call whether to play them (the ability hit = the risk)

---

## specialties — overview

**Specialties** are lifelong footballing traits carried by roughly 40% of players (both outfield and goalkeepers), rolled in **DIAMOND / GOLD / SILVER** tiers. Instead of locking traits to rigid single positions, GoalXI uses **9 universal specialties** (`Aerial Threat`, `Dribbler`, `Playmaker`, `Tackler`, `Wall`, `Speedster`, `Poacher`, `Composed`, `Physical Beast`) that express differently across lines and in goal.

Rather than invisible background numbers, specialties create visible signature moments, combos, counters, decisive saves/finishes, and occasional weather-driven mistakes.

> For the full coaching breakdown — including all 9 profiles, the 6 goalkeeper styles, combos/counters, and tactical pairings — see **[Chapter 30: Player Specialties](30-specialties.md)**.

---

## age — age

**`age` = the player's age** (integer).

**Key fact**: **GoalXI does have an age-based decay system**. Starting at **age 28+**, a sub-quadratic decay curve is applied weekly in the background (physical categories decay first, setPieces almost don't move; runs every Monday). Decay has a **floor of 5 on every skill** — age 35 is the corner where a **peak-18 physical skill** hits the floor, not where decay starts.

**The actual decay rhythm (qualitative)**:
- **17-28** — peak years, no age-driven skill loss
- **28-32** — physical skills start to drift down slightly; the other categories basically hold
- **32-35** — physical / technical clearly drop; mental / setPieces still slow
- **35+** — physical hits the floor, mental still useful, setPieces almost untouched

**How age relates to other attributes**:
- **Positive correlation with experience** — the longer they've played, the more XP (veteran = high experience)
- **28+** triggers the background decay system, which directly subtracts from `currentSkills` (down to the floor)
- **No direct relationship with form**

**Age's only roles**:
- Shown on the player card / detail page (so you know how "old" a player is)
- **28+** triggers the background skill-decay system (runs every Monday)
- A long-term planning reference (young = still has potential + in peak years; old = experience bonus + decay trade-off)

> **GoalXI's age decay is earlier than Hattrick but slower than FM**. Veterans don't "suddenly collapse" — they drift down from 28, and 35 is the corner where peak physical skills bottom out. Pre-28 veterans = full bonus window; 30-32 = experience + still startable; 33+ = think twice about renewing.

---

## Attribute overview

| Attribute | Type | What it does in a match | What it does outside matches | Where to see it |
|---|---|---|---|---|
| **PWI** | aggregate | (not directly used in matches — pre-match estimate) | transfer comparison, scout reports, squad overview | player card, transfer market, next to radar |
| **currentSkills** | current | **base score** for key events (then modified by form / experience / current energy bonuses) | radar solid line | radar solid line |
| **potentialSkills** | ceiling | (not directly used — sets where currentSkills tops out) | radar dashed line | radar dashed line |
| **potentialLevel** | potential level (0–20) | (not directly used) | long-term value judgement | player card "potential" slot |
| **form** | short-term state | **status bonus** on all key events | mild PWI display nudge | player card "state arrow" |
| **experience** | long-term accrual | **experience bonus** (diminishing returns) on all key events; penalties use form + exp **only**, not current energy | PWI factor; tier badge | player card "EXP" + tier label |
| **stamina** | player talent | sets the per-match **starting energy pool + fatigue resistance** | player card "stamina" label | player card stamina |
| **in-match current energy** | in-match (transient) | **energy bonus** — full energy = neutral, overdrawn = **sharp drop** | (not persistent) | live-match energy bar |
| **injury** | fitness status | minor = ability reduced (can play), severe = forced off (can't start) | locks starting XI / injury record event | player card "injury" slot |
| **specialties** | specialty | 9 universal specialties trigger signature plays, combos, counters & decisive overrides (`Physical Beast` also slows 60'+ decay and cuts injuries), see [chapter 30](30-specialties.md) | player card badge | player card, commentary, Specialty Impact panel |
| **age** | number | 28+ triggers the background skill-decay (physical fastest, setPieces slowest) | decay-system switch; long-term planning reference | player card "age" slot |

---

## Relationship to other concepts

| Concept | Relationship |
|---|---|
| **Skills** (chapter 2) | headline skills + potential + form = PWI; the currentSkills vs potentialSkills gap |
| **Positions** (chapter 3) | high PWI ≠ good at every position, position weights differ |
| **Specialties** (chapter 30) | 9 universal specialties (incl. 6 goalkeeper styles), covered in full in their own chapter |
| **Tier labels** (appendix 3) | experience uses the tier label for display, capped at L20 |
| **potentialLevel** (this chapter) | **same scale** as the skill tier labels |
| **Match events** (chapter 6) | form / experience / current energy bonuses apply to almost every match event |
| **Special events** (chapter 6) | injury record event + 14 other event types like `HAT_TRICK` |
| **Transfers** (chapter 18) | when buying, look at PWI + injury history + form + potentialLevel + stamina (fatigue resistance) + age (28+ decay trade-off) |

---

## Common mistakes (about attributes)

❌ **"High PWI = strong player"**: **a high PWI is just a high aggregate score** — if the headline skill doesn't match the position, the player disappears on the pitch
❌ **"High PWI = high starting price / wage"**: **there's no PWI→price formula**; the starting price is set by the seller, the wage is fixed at generation
❌ **"Ignoring the potentialSkills gap"**: **high potential doesn't mean they can still grow** — read the gap between currentSkills and potentialSkills
❌ **"Chasing the perfect player"**: **LEGEND + maxed skills + healthy + young + cheap = doesn't exist**
❌ **"Ignoring form swings"**: **form < 1.5 = buy cheap** (post-injury recovery, may bounce back)
❌ **"Assuming age has no effect / 35+ is when decay starts"**: **decay starts at 28+**; 35 is just where peak physical skills hit the floor
❌ **"Judging a GK by pace / strength / set pieces"**: **irrelevant**, pace / strength / set pieces don't affect GK performance
❌ **"Playing through a minor injury like nothing"**: **ability is reduced**, don't gamble in key matches
❌ **"Chasing GOLD specialties over base skills"**: **no specialty + high headline > GOLD specialty + low headline** — and match specialty fit to role, tactics, and weather (see [chapter 30](30-specialties.md))
❌ **"Using a rookie like a veteran"**: **0 XP = neutral experience bonus (no boost)**, same skills but a veteran is more reliable on key events
❌ **"Ignoring low-stamina players"**: **low stamina = low fatigue resistance → late-match collapse**, be careful in key games

---

## Next

- [chapter 2: Player Skills](02-player-skills.md) — how skills grow / drop
- [chapter 3: Player Positions](03-positions.md) — 14 positions + headline skills
- [chapter 30: Player Specialties](30-specialties.md) — the 9 universal specialties, 6 GK styles & combos
- [chapter 5: Lineup Basics](05-lineup-basics.md) — how to use these attributes when building a lineup
- [chapter 6: Match Basics](06-match-basics.md) — how these attributes play out in a match
- [chapter 18: Transfer Market](18-transfer.md) — which attributes to look at when buying
- [appendix 3: Player Tier Labels](A3-tier-labels.md) — the full tier label table
