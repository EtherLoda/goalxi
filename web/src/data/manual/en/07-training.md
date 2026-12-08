---
order: 7
slug: training
title: Training
status: full
lastUpdated: 2026-11-13
relatedChapters: [2, 3, 4, 8, 9]
relatedEntries: [condition-form-injury, comparing-two-players, pwi-vs-overall, outfield-skills-meaning, gk-skills-vs-outfield]
---

# Training

Between matches, your team is in **training**. Training's purpose is to:
- Recover stamina (every match drains it)
- Grow skills (long-term development)

> Experience is **not** earned from training — only from match appearances. See [chapter 4](04-player-attributes.md).

This chapter covers **how to set training**, **how to hire coaches**, **how to assign players**, and **when skills grow**.

> The training UI lives in the Training page. Stamina / experience / PWI basics are in [chapter 4](04-player-attributes.md).

---

## Training schedule

- **Training roster lock**: **Friday 10:00 UTC** — 2 hours before the weekly tick
- **Weekly training tick**: **Friday 12:00 UTC** (player data updates)
- **Only players on the locked roster** receive that week's specialised training
- **Stamina intensity**: adjusted on the **Medical & Fitness** page, **once per week**
- **Coach assignments / main trained skill**: editable before the lock; changes after it take effect next week

> On Monday the **senior decay system** also runs in the background (progressive decline starting after age 28, see [chapter 4](04-player-attributes.md)), and any whole-level drops merge into that week's training report. **That's decay, not training** — the two are separate.

---

## Stamina training intensity (one per team)

**Stamina intensity** is a team-wide 0-1 slider, **default 0.1**.

**Effect**: it **trades stamina recovery vs specialised training points** —
- **Higher** = **more stamina recovery** (players get tired less in matches)
- **Lower** = **more specialised training points** (skills grow faster, but players get tired faster)
- **Balanced** = stay near the default — most teams do this

**How to adjust**:
- Open **Medical & Fitness**, then drag the stamina slider in the **Fitness** panel
- Drag to your target value
- **Save** — once per week only
- Changes apply at the next Thursday tick

> **Don't churn it** — frequent changes disrupt the rhythm. A common pattern: **higher at season start** (rest) → **mid in mid-season** (balance) → **higher again at season end** (rest up for next season).

---

## 7 staff roles (coach positions)

| Role | Function |
|---|---|
| **Fitness coach** | stamina recovery bonus for the whole team (not assigned to players) |
| **Strength coach** | trains 2 physical skills: pace / strength |
| **Technical coach** | trains 4 skills: finishing / passing / dribbling / defending |
| **Psychology coach** | trains 2 skills: positioning / composure |
| **Set piece coach** | trains 2 skills: free kicks / penalties |
| **Goalkeeper coach** | trains 3 GK skills: reflexes / handling / aerial |
| **Team doctor** | injury-related (not covered in this chapter) |

> Set pieces and free kicks / penalties **train especially fast**. Mental skills (positioning / composure) also train fast. Physical skills (pace / strength) train slower.

**How many players per coach**:
- **Fitness coach**: not assigned to players; whole-team stamina recovery
- **Specialised coach** (strength / technical / psychology / set piece): **max 3 players each**; **Goalkeeper coach: max 2 players**
- **Total specialised coaches per team**: **2 max** (excludes fitness coach and team doctor)
- **Each player can follow at most 1 coach**

**Coaches themselves**:
- Have a **level** (**S / A / B / C / D** in five tiers, S highest, D lowest); higher level = bigger training bonus
- Have a **weekly salary** and an early-dismissal **termination fee** (financial pressure, see [chapter 9: Finance](09-finance.md))
- Can be **upgraded** to a higher level
- Can be **fired** (their assigned players go back to "unassigned")

---

## How to assign players (drag)

Each outfield specialised coach can take **up to 3 players** (GK coach: **up to 2 players**). Assignment flow:

1. Training page → pick a specialised coach card
2. **Drag a player** onto the coach (from the "unassigned players" area)
3. The coach card shows the count (e.g. 2/3)
4. **Save** the assignment

**Rules**:
- **Each player can follow only 1 coach**; assigning a new coach replaces the old one
- **Goalkeepers cannot join the technical coach** (they may join GK, strength, psychology, or set-piece coaches)
- Coach full (3 outfield / 2 GK) → no more additions
- Training page shows "coaches full" → can't hire a 3rd specialised coach
- Assignments changed **after Wednesday 22:00 UTC** do not affect this week's locked roster

---

## Coach's "main trained skill"

Each specialised coach can pick **1 "main trained skill"**:
- Technical coach: one of 4 (finishing / passing / dribbling / defending)
- Psychology coach: positioning / composure
- Set piece coach: free kicks / penalties
- GK coach: reflexes / handling / aerial

**How it works**:
- When the coach trains the player, **the main skill is prioritised**
- If the player **hasn't hit potential** on that skill → train it
- If that skill **has hit potential** → pick another random skill not yet at potential **within that coach's category**
- **Skip the choice** → pick a random skill **within that coach's category** each week

> How to change: Training page → coach card → "trained skill" dropdown.

---

## How skills grow

At the Thursday tick, an assigned player gets **specialised training points**, spent by the following rules:

1. **Spend on the "main trained skill" first** (if not at potential)
2. Otherwise **pick a random skill not yet at potential within that coach's category**
3. Points convert to a **skill increase** by **current skill level**:
   - **Low-level skills** grow fast (cheap)
   - **High-level skills** grow slow (expensive; the higher, the more expensive)
4. **Stops at the potential cap** (won't exceed the value in potentialSkills)

**Practical meaning**:
- Training a low-potential player AND a high-potential player → low-potential maxes out fast (wasted), high-potential is slow but high-yield
- **Don't train one skill only** — growth is spread; maxed skills are parked
- **Pick the main skill well** — 11 weeks per season, what you train is mostly fixed

> How much growth also depends on **age**, **coach level**, the **skill's training speed**, and **recent match minutes** (below).

---

## Appearance coefficient (does training count?)

Specialised training points are not paid out in full. They are multiplied by an **appearance coefficient** based on **minutes played in official matches since the previous training tick**:

| Recent match minutes | Outfield coefficient | GK coefficient |
|---|---|---|
| 0 minutes | **20%** | **20%** |
| 45 minutes | **40%** | **60%** |
| 90 minutes | **60%** | **100%** |
| 180 minutes or more | **100%** | **100%** |

**Rules**:
- It counts minutes in the **most recent training cycle**, not the whole season
- It affects **specialised skill points only**; **stamina recovery is unaffected**
- A player with few minutes still trains, but at 20%–100% effect
- Players you want to develop need **match time**; leaving them on the bench slows growth significantly

> The training page shows each player's weekly **training coefficient** and recent minutes. Once the roster is locked, the coefficient reflects the locked roster.

---

## Age effect (training efficiency)

**Training efficiency scales linearly with age**:
- **17 years old**: full efficiency
- **17-36 years old**: linear decline
- **36+ years old**: lowest efficiency

**Practical meaning**:
- **Young players train fast**, gains are obvious
- **Veterans train slow** — same coach / same skill, smaller gains
- 36+: even with a good coach, big jumps are rare
- Distinct from the 35+ decay (see [chapter 4](04-player-attributes.md)) — that's "skills drop", this is "skills grow slowly"

---

## Training history (audit log)

At the bottom of the Training page, there's a **weekly training update** list:
- Which season / which week
- Each player's changes are split into **form / stamina / skills**
- **Form and stamina only show changes that cross an integer band** (4.x → 5.x or 4.x → 3.x is shown; 4.1 → 4.9 stays in 4.x and is hidden); skill level-ups always show
- Filter by season + week to find a specific historical week

**Upgrade projection**: switch to **Upgrade ETA** at the top-right of the coach workspace to see 100%-attendance estimates for each assigned player. Random training shows no week count.

**How to use it**:
- See if your core players are growing on schedule
- Investigate "why did this player not move this week" — possibly not in the locked roster, unassigned, maxed, too old, or too few recent minutes
- Plan the next week's assignment changes

---

## Full operation flow (summary)

1. Set stamina intensity on the **Medical & Fitness** page → Save (once per week)
2. **Hire coaches** (if you don't have any, or want to upgrade)
3. **Upgrade coaches** (level up for bigger bonuses)
4. **Assign players** to coaches (drag-and-drop, max 3 per outfield coach / max 2 per GK coach)
5. **Set the coach's "main trained skill"** (optional)
6. **Finish before Wednesday 22:00 UTC** — after the lock, this week's roster is fixed
7. **Wait for the Thursday tick**
8. **Check the projection and training history** to confirm progress

---

## Common mistakes

❌ **Stamina intensity too high / too low** — higher = less tired but slower skill growth, lower = opposite. Extreme values break the balance; near default is safest
❌ **Changing stamina intensity more than once a week** — the system only allows one change; wait for next Thursday
❌ **Hiring 3 specialised coaches** — **max 2**; fitness coach / team doctor don't count toward that
❌ **One coach with 4 players** — max 3
❌ **"I hired a technical coach but the player didn't grow"** — the player may have **hit potential on that skill** — pick a different skill, or a different player
❌ **"I changed the main trained skill but the player still trains elsewhere"** — the main skill **is at potential**; the system then picks a random skill within that coach's category
❌ **"I changed assignments on Wednesday night and nothing happened"** — the roster **locks at Wednesday 22:00 UTC**; this week uses the locked roster
❌ **"The player is on the roster but grows slowly"** — possibly **too few recent minutes**; the appearance coefficient can be as low as 20%
❌ **"My 36-year-old veteran won't grow"** — **age lowers efficiency**, normal, not a bug
❌ **"A veteran's skill dropped"** — that's the **35+ decay system** (see [chapter 4](04-player-attributes.md)), not training
❌ **Players disappear after firing a coach** — they don't; they go back to "unassigned", just no one is coaching them
❌ **Forgot to set the "main trained skill"** — that's OK; the system trains a random skill not yet at potential, but specifying is more efficient

---

## Relationship to other concepts

| Concept | Relationship |
|---|---|
| **Skills** (chapter 2) | training grows skills; **stops at potential** |
| **Positions** (chapter 3) | when growing, prefer headline skills for the position |
| **Other attributes** (chapter 4) | training does **not** grant experience; experience comes from match appearances |
| **Coaches** (chapter 8) | higher coach level = bigger training bonus |
| **Finance** (chapter 9) | coaches have **wages**; higher level = more expensive |
| **35+ decay** | separate from training — one grows, one drops; two systems |

---

## Next

- [chapter 2: Player Skills](02-player-skills.md) — the 10 + 9 skills and potential
- [chapter 4: Player Other Attributes](04-player-attributes.md) — stamina / form / experience / 35+ decay
- [chapter 5: Lineup Basics](05-lineup-basics.md) — once your players are trained, set the lineup
- [chapter 8: Coaches](08-staff.md) — how to hire, upgrade, fire coaches
- [chapter 9: Finance](09-finance.md) — coach wages and your budget
