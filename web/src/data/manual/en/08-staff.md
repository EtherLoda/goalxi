---
order: 8
slug: staff
title: Staff
status: full
lastUpdated: 2026-11-13
relatedChapters: [7, 9]
relatedEntries: [comparing-two-players]
---

# Staff

Staff includes coaches, the team doctor, and management roles. Coaches train your players and recover their stamina, the doctor speeds up injury recovery, and some management roles are currently placeholders. All staff are managed from the dedicated **Staff page**.

This chapter covers **how to hire, how to replace, how to fire, and what it costs**. Each club can employ at most **5 staff members** at once; the page shows five slots, and clicking an empty slot opens the hire dialog.
Each role has **five portrait variants**; hiring assigns one at random and generates a name from that portrait's gender and nationality.


> The training mechanics themselves (assignments, how skills grow) are in [chapter 7](07-training.md). Injury mechanics are in [chapter 4](04-player-attributes.md). Coach wages vs your budget are in [chapter 9: Finance](09-finance.md).

---

## 5 levels (coach strength)

Every coach has one of **5 levels**:**S / A / B / C / D** (S highest, D lowest).

| Level | Role | Training bonus | Weekly wage (ref) |
|---|---|---|---|
| **D** | entry | lowest | 5,000 |
| **C** | junior | low | 10,000 |
| **B** | mid | medium | 20,000 |
| **A** | senior | high | 40,000 |
| **S** | top | highest | 80,000 |

**Key facts**:
- Higher level = **bigger training bonus** (the actual bonus is in [chapter 7](07-training.md))
- Higher level = **more expensive weekly wage** (each tier is 2× the previous one)
- **No "in-place upgrade"** — to change a level, **fire + rehire**

---

## 10 staff roles

| Role | Function | Quantity limit |
|---|---|---|
| **Fitness coach** | whole-team stamina recovery (+5%/lv) and lower match injury risk (-8%/lv) | 1 |
| **Strength coach** | trains 2 physical skills: pace / strength | max 2 specialised (total) |
| **Technical coach** | trains 4 skills: finishing / passing / dribbling / defending | max 2 specialised (total) |
| **Psychology coach** | trains 2 skills: positioning / composure | ↑ |
| **Set piece coach** | trains 2 skills: free kicks / penalties | ↑ |
| **Goalkeeper coach** | trains 3 GK skills: reflexes / handling / aerial | ↑ |
| **Team doctor** | speeds up injury recovery | 1 |
| **Tactical assistant** | no gameplay effect yet | 1 |
| **Finance director** | no gameplay effect yet | 1 |
| **Psychology expert** | no gameplay effect yet | 1 |

**Core rules**:
- **At most 5 staff per club** (all roles combined); once full, fire someone before hiring
- **One role, one staff member** (fitness / strength / technical / psychology / set piece / GK / doctor / tactical assistant / finance director / psychology expert)
- **Total specialised coaches (strength / technical / psychology / set piece / GK) ≤ 2** — you can have at most 2 specialised coaches at once
- Already 2 specialised? Can't hire a 3rd — fire one first
- Doctor, fitness coach, tactical assistant, finance director and psychology expert are independent — **they do not count toward the specialised limit**
- **Tactical assistant, finance director and psychology expert are placeholders with no gameplay effect yet**
- **Each player can follow at most 1 specialised coach**
- A newly created team **starts with no staff**; even the fitness coach must be hired

---

## Hiring

Staff page → click any empty slot → choose a role.

**Steps**:
1. Pick one of the 10 roles
2. Pick a level (D / C / B / A / S)
3. (Specialised coach) Pick a main trained skill
4. See the **weekly wage** preview
5. Confirm → staff member active

**Rules**:
- The role already has an active staff member → **can't hire** (fire the old one first)
- The club already has 5 staff → **can't hire**; fire someone first
- Specialised total already at 2 → can't hire a 3rd
- **No signing fee** — hiring takes effect immediately and the weekly wage starts ticking each week

---

## Firing

**How to fire**: Staff page → staff card → "Fire" → confirm.

**Effect**:
- Coach becomes **inactive** immediately (`isActive = false`)
- All players assigned to this coach go back to the **unassigned pool**
- **No more weekly wage**
- A **termination fee** applies; the dialog shows the exact amount (formula below)

> Want to upgrade after firing? **Hire a new one**. "Upgrading a coach" is just this flow in the system.

---

## "Upgrading" a coach = fire + rehire

**There's no in-place upgrade** mechanism. So-called "upgrading" in the system is:
1. Fire the existing coach (pays the termination fee)
2. Rehire at a higher level (no signing fee; pays the new weekly wage)
3. Old player assignments are **lost — re-drag** everyone

> Short-term "save money" tip: **don't swap every season**. A B-tier mid coach can hold up for 2-3 seasons. Only go A / S when you're pushing for the title.

---

## How to use a specialised coach (assigning players)

Each outfield specialised coach can take **up to 3 players** (goalkeeper coach: **up to 2 players**). The detailed mechanics are in [chapter 7](07-training.md); here are the **coach-side** facts:

- A coach can pick **1 "main trained skill"** (from the technical / mental / set piece / GK skill set)
- On the weekly tick, the coach trains their assigned players: main skill first → if at potential, switch to random
- **The higher the coach's level, the more weekly training points** each assigned player gets

---

## Team doctor (managed separately)

**The doctor isn't in the Training page** — manage them from the Staff page or the Medical Room.

**Function**: **speed up injury recovery**. Higher level = faster recovery.

| Doctor level | Recovery bonus |
|---|---|
| D | 1.2× (+20%) |
| C | 1.4× (+40%) |
| B | 1.6× (+60%) |
| A | 1.8× (+80%) |
| S | 2.0× (+100%) |

> No doctor? You can still play, but injuries recover at the **base rate** (1.0×, slower).

---

## Contracts and renewals

- Every contract lasts **77 days (11 weeks — one season)** from the hire date, not aligned to the season boundary
- **Auto-renew is on by default**: on the expiry date the contract is extended by another 77 days
- With auto-renew off, the staff member becomes **inactive immediately** at expiry, wages stop, and their player assignments are cleared
- Renewal/expiry is checked **daily** in the background, not batched at season end
- **No signing fee** — hiring takes effect immediately and the weekly wage is deducted every week

## Termination fee

The dismissal dialog shows the **exact fee for that staff member**.

Formula: **termination fee = remaining weeks (rounded up, minimum 1) × weekly wage × 2**

- Contract already expired: **0**
- Example: wage 10,000, 11 weeks left → 10,000 × 11 × 2 = **220,000**
- Example: wage 80,000, 11 weeks left → **1,760,000**
- You cannot dismiss without enough balance; the fee is recorded as a club expense

---

## How to operate (overview)

1. **View current staff** → Staff page, 5 slots with level, role and contract
2. **Fire old ones** (if replacing)
3. **Hire new ones** → click an empty slot → pick role → pick level → pick main skill → confirm payment
4. **Assign players to specialised coaches** → Training page, drag, max 3 per coach
5. **Set the main trained skill** per coach (specialised coaches' "trained skill" dropdown)
6. **The doctor can also be managed separately** → Medical Room → hire / renew / fire
7. **Wait for the Thursday tick**

---

## 5-tier price reference (no signing fee)

| Level | Weekly wage |
|---|---|
| D | 5,000 |
| C | 10,000 |
| B | 20,000 |
| A | 40,000 |
| S | 80,000 |

**Practical guidance**:
- **Early game** (just took over the team): **don't hire anyone**, save up for a few weeks
- **First core squad forming**: **D strength + D fitness** (10k / week combined) is enough
- **Mid-table**: **C-B specialised** (20-40k / week total) + D strength
- **Pushing for the title**: **A-S** (a single S = 80k / week; early termination up to 1.76M). **Check your budget before swapping** (see [chapter 9: Finance](09-finance.md))

> Wages auto-deduct weekly. **Check [chapter 9: Finance](09-finance.md) before signing.**

---

## Common mistakes

❌ **"I already have a coach and want to upgrade"** — no in-place upgrade; **fire then rehire**
❌ **"I want a 6th staff member"** — **max 5 staff per club**; fire one first
❌ **"I want a 3rd specialised coach"** — **max 2 specialised**; fire one first
❌ **"I hired but don't see the coach"** — refresh the Training page to sync active state
❌ **"Firing early cost a fortune"** — early dismissal charges **2× weekly wage per remaining week**; if you plan to replace them, turn off auto-renew and wait for the contract to expire
❌ **"Contract expired and the coach is gone"** — auto-renew was off; **turn it on before expiry**
❌ **"My doctor is gone"** — same as above
❌ **"I changed the main trained skill but the player still trains elsewhere"** — probably the main skill **hit potential** and the system fell back to random (see [chapter 7](07-training.md))
❌ **"S-tier doctor is too expensive"** — depends on injury pressure. Lots of injuries → buy; few → D-C is enough

---

## Relationship to other concepts

| Concept | Relationship |
|---|---|
| **Training** (chapter 7) | coaches are the core of training; higher level = bigger bonus |
| **Injuries** (chapter 4) | the doctor speeds up recovery; doesn't directly affect on-pitch performance |
| **Finance** (chapter 9) | weekly wages + termination fees are expenses; check the budget first |
| **Lineup** (chapter 5) | coaches only train; **they don't set the lineup** |

---

## Next

- [chapter 7: Training](07-training.md) — how to use coaches, stamina intensity, how skills grow
- [chapter 4: Player Other Attributes](04-player-attributes.md) — how form / experience / injury affect on-pitch play
- [chapter 9: Finance](09-finance.md) — coach wages + termination fees vs your budget
