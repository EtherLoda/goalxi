# 球队士气（Morale）、动态能力评级、球迷预期与主场优势系统设计蓝图

> 状态：**草案 v0.3，待评审**（D1–D11 已拍板，见 §0.2）。
> 创建日期：2026-11-28（v0.3 同日修订）
> 范围：球队级士气指标、赛前比赛态度（`matchAttitude`）、队伍动态能力评级（`TeamPowerRating`）、7 档球迷赛前预期与情绪重构、主场优势一体化接入、心理专家（`PSYCHOLOGY_EXPERT`）联动、比赛引擎数值接线与标定方案。
> 性质：**本文是内部设计文档，数值直说。** 玩家侧 UI、帮助库（`web/src/data/help/*.json`）与战报文案必须严格遵守 `CLAUDE.md` 的 `no engine internals` 规范（详见 §8）。
> 非目标见 §9.2。
>
> **v0.3 变更**：新增 **§4 球迷赛前预期（7 档）与情绪重构**，将 `fanEmotion` 统一迁至 `TeamPowerRating` 预期体系，修复现行平局双扣分、单边通胀至 100、无自然回归、未过滤友谊赛/青训赛等历史问题。
> **v0.2 变更**：新增 **§3 队伍动态能力评级（`TeamPowerRating`）**（`RosterPower` Best-11 纸面即战力锚点，不纳入特技/潜力 + 有界实战残差 `PerfDelta ∈ [-8, +8]`）；重写 **§2.2 赛果士气公式**，由预期意外度主导并按预期逆向加权大比分。

---

## 0. 设计立场

**士气 = 跨越多场比赛的战略资源池，让经理在 11 周 × 每周 3 赛的密集赛程里做「蓄力—兑现—梭哈」的跨场博弈，而不是每场独立套最优解；`TeamPowerRating` 则是士气赛果反馈与 7 档球迷预期的统一客观标尺。**

### 0.1 与现有系统的边界

| 现有系统 | 层级 | 作用范围 | 与本设计的关系 |
| :--- | :--- | :--- | :--- |
| `player.form`（`condition-calculator.ts`） | 球员个体 | 引擎内表现倍率（`0.40–1.00`）；刻意与赛果解耦防滚雪球 | **不合并**。`form` 管个体起伏，`morale` 管全队战略资源 |
| `fan.fanEmotion`（`fan.entity.ts`） | 俱乐部球迷 | 决定上座率、门票收入、球迷增长，并供给主场氛围 | **统一迁至 `TeamPowerRating` 预期引擎（§4）**；不受 `matchAttitude` 影响，与更衣室士气形成双线经营权衡 |
| `team.eloRating`（`team.entity.ts`） | 俱乐部历史赛果 | 原用于球迷情绪预期与 BOT 认领排序 | **退出预期计算**（存在冷启动/转会滞后与跨级倒挂，见 §3.1）；士气与球迷预期统一改用 `TeamPowerRating` |
| `Team.style`（`team-tactics.ts`） | 单场球队打法 | 5 种战术风格 + 宽度/防线，纯单场无状态 | **正交叠加**。`style` 决定怎么踢，`morale` + `matchAttitude` 决定这场投入多少跨场筹码 |
| `StaffRole.PSYCHOLOGY_EXPERT`（`staff.entity.ts`） | 俱乐部员工（Lv 1–5） | 当前可雇佣、占 5 人员工上限，效果标注「未实现」 | **直接激活**。控制士气的每日自然衰减与低谷恢复速率（§2.3） |

### 0.2 已拍板决定

| # | 决策项 | 结论 | 落点 |
| :---: | :--- | :--- | :--- |
| D1 | 指标层级 | **球队级（`TeamEntity.morale`）**，不做球员级士气 | §1 / §7.1 |
| D2 | 核心主动博弈杠杆 | 引入赛前**比赛态度（`RELAXED` / `NORMAL` / `ALL_OUT`）**，写入 `match_tactics` | §2.1 |
| D3 | 主场优势 | **一并设计并接入**，通过主队临时有效士气加成实现，幅度克制（均势约 `+2.5 ~ +4.0pp`） | §5 |
| D4 | 数值尺度与显示 | 内部存浮点 **`0.00 ~ 10.99`**（平衡点 `5.50`）；前后端展示与技能一致，只显示 **`Math.floor(morale)` 整数 `0 ~ 10`** 与档位名 | §1 |
| D5 | 对手信息可见性 | **赛前可见对手士气整数档位**（隐藏小数位），**完全隐藏对手本场 `matchAttitude`**；赛后可揭晓态度 | §1.2 |
| D6 | 目标强度标定 | 12 vs 12 同实力中立场地下，**「满士气 + 拼命」对「平静 + 常规」净胜率提升目标约 `+15pp`** | §6.3 |
| D7 | 心理专家定位 | 启用 `StaffRole.PSYCHOLOGY_EXPERT`（Lv 1–5）：高位减缓衰减、低位加速恢复 | §2.3 |
| D8 | 作用域与防刷 | 仅正式赛（联赛 / 杯赛 / 附加赛，`isYouth = false`）生效；友谊赛/青训/弃权不刷士气/评级/球迷情绪；BOT 士气恒定中性；新赛季重置 | §2.5 / §4.4 |
| D9 | 队伍动态能力评级 | 新增 `TeamPowerRating = RosterPower（Best-11 纸面即战力）+ PerfDelta（[-8, +8] 实战残差）`；**不纳入潜力，不纳入核心特技**，不看本场实际首发 | §3 |
| D10 | 赛果士气预期机制 | 赛果士气改由**基于 `TeamPowerRating` 的意外度 `actualScore - E`** 主导，大比分按预期逆向加权；强队虐菜收益极低，弱队逼平/爆冷强队回报显著 | §2.2 |
| D11 | 球迷赛前预期与情绪 | 引入 **7 档对称「球迷赛前预期」**（由 `TeamPowerRating` 驱动），赛后 `fanEmotion` 改按同一预期意外度结算 + 每周 `10%` 向 50 温和回归 | §4 |

---

## 1. 数值尺度与信息可见性

### 1.1 尺度与档位表

遵循 GoalXI 中 `stamina`（`0.00–5.99`）、`form`（`1.00–5.99`）与 `skills`（浮点存储、`Math.floor` 展示）的一贯约定：

- **持久化范围**：`team.morale ∈ [0.00, 10.99]`（Postgres `double precision` / `float`，默认 **`5.50`**）。
- **中性平衡点**：**`5.50`**，恰好位于 5 档 `[5.00, 5.99]` 正中央：
  - 下方 5 档（`0–4`）、中性 1 档（`5`）、上方 5 档（`6–10`），结构严格对称；
  - 避免放在 `5.00` 边界上导致 `-0.01` 的微小波动就让显示数字在 `4` 和 `5` 之间频繁闪烁；
  - 上限取 `10.99` 而非 `10.00`，使 10 档（`[10.00, 10.99]`）与其他各档同宽，达到满档切实可行。

| 显示整数 `Math.floor` | 内部区间 | 中文名 | 英文名 | 典型含义 |
| :---: | :---: | :--- | :--- | :--- |
| **0** | `0.00 – 0.99` | 崩溃 | Shattered | 极度低谷（连续梭哈 / 崩盘） |
| **1** | `1.00 – 1.99` | 涣散 | Broken | 严重受挫 |
| **2** | `2.00 – 2.99` | 低迷 | Low | 常态直接开 `ALL_OUT` 后常见落点 |
| **3** | `3.00 – 3.99` | 沮丧 | Downcast | 明显劣势 |
| **4** | `4.00 – 4.99` | 偏低 | Uneasy | 轻度低迷 |
| **5** | `5.00 – 5.99` | **平静** | **Calm** | **中性基准（自然回归点 `5.50`）** |
| **6** | `6.00 – 6.99` | 振奋 | Content | 轻度高昂 |
| **7** | `7.00 – 7.99` | 高昂 | High | 1 次 `RELAXED` 后常见档位 |
| **8** | `8.00 – 8.99` | 炽热 | Fired Up | 2 次 `RELAXED` 蓄力 |
| **9** | `9.00 – 9.99` | 狂热 | Euphoric | 接近满槽 |
| **10** | `10.00 – 10.99` | 沸腾 | Unstoppable | 满士气（约需 3–4 场蓄力/连胜铺垫） |

### 1.2 信息可见性矩阵（不完全信息博弈约束）

| 信息项 | 己方经理 | 对手 / 其他经理 | API 序列化铁律 |
| :--- | :--- | :--- | :--- |
| `moraleLevel`（`0..10` 整数 + 档位名） | 随时可见 | 随时可见 | **DTO 只下发 `Math.floor(team.morale)`，绝不下发原始小数**（防止通过浏览器 Network 面板窥探 `7.94` vs `7.02`） |
| 赛前 `matchAttitude` | 自己提交，开赛锁盘前可改 | **完全隐藏** | 比赛 `status !== COMPLETED` 前，接口严格过滤对方 `match_tactics.match_attitude` |
| 赛后 `matchAttitude` | 战报可见 | 战报可见（文案提示或标签） | 赛后复盘揭晓，形成心理博弈闭环 |
| 球迷赛前预期（7 档 `FanExpectation`） | 赛前预览可见 | 公开可见（或各看己方视角） | 仅下发 7 档枚举与文案，**不下发原始 $E$ 与 `TeamPowerRating`** |
| `TeamPowerRating`（`rosterPower` / `perfDelta`） | 内部隐藏 | 内部隐藏 | 不向客户端暴露原始数值 |

---

## 2. 士气增减动力学

设计原则：**主动态度是主要杠杆，基于动态能力评级的赛果意外度是克制且公平的反馈，每日回归与阻尼负责防滚雪球。**

### 2.1 主动杠杆：赛前比赛态度（`MatchAttitude`）

枚举值：`'relaxed' | 'normal' | 'all_out'`，存于 `match_tactics.match_attitude`（默认 `'normal'`）。

1. **蓄力（`RELAXED`）**
   - 赛后士气变化：
     $$\Delta_{\text{attitude}} = +1.60 \times \text{upperDamping}(m)$$
   - 高段阻力函数：
     $$\text{upperDamping}(m) = \begin{cases} 1.0 & m \le 6.50 \\ \max\!\left(0.35,\; \dfrac{11.00 - m}{4.50}\right) & m > 6.50 \end{cases}$$
   - 节奏体感：从 `5.50` 蓄力一场升至 `~7.10`（5 → 7 档）；连续蓄力 2 场到 `~8.4`；连续 3–4 场配合不败可触顶 `10` 档。

2. **常规（`NORMAL`）**
   - 赛后士气变化：$\Delta_{\text{attitude}} = 0$。
   - 策略定位：不透支当前士气，适合在高士气（7–10 档）时持续以常态吃掉士气红利，把 `ALL_OUT` 留给最关键的一场。

3. **拼命（`ALL_OUT`）**
   - 赛后士气按比例**折半消耗**：
     $$m' = \max(0.50,\; m \times 0.50)$$
   - **为什么用「折半」而非固定减值？**
     - **重奖提前蓄力**：攒到 `10.00` 再开 `ALL_OUT`，赛后落到 `5.00`（恰好回到平静区），不会陷入深度虚弱；
     - **惩罚透支未来**：从 `5.50` 直接硬开 `ALL_OUT`，赛后砸到 `2.75`（低迷），接下来 2–3 场（恰好覆盖一周多赛）持续承压；
     - **从数学上杜绝连续梭哈**：若从 `5.50` 连续两场 `ALL_OUT`，第二场开赛时士气仅 `~2.75`（基础倍率 `0.90` × `ALL_OUT 1.09` = `0.98`），叠加犯规/体能代价后**反而弱于平静 `NORMAL`（`1.00`）**，且赛后跌入 `1.38` 溃散区。

### 2.2 被动反馈：基于 `TeamPowerRating` 的赛果意外度

利用赛前固化的双方动态能力评级快照 `homePowerSnapshot / awayPowerSnapshot`（详见 §3），先计算我方本场预期得分 $E \in (0, 1)$：

$$E_{\text{self}} = \frac{1}{1 + 10^{-\,(\Delta P + \text{homeShift}) / 48}}$$

- $\Delta P = P_{\text{self}} - P_{\text{opp}}$；
- $\text{homeShift}$：非中立场地主队 **`+3.0`**、客队 **`-3.0`**（约对应主场 `+3pp` 预期，客场赢球略更有含金量；中立场地为 `0`）；
- 尺度常数 **`S = 48`** 对齐 GoalXI 引擎实测胜率曲线（`docs/perf/strength-gap-and-intercept-2026-10-16.md`：`ΔOVR=0 → E=0.50`、`ΔOVR=+2 (ΔP≈+10) → E≈0.61`、`ΔOVR=+4 (ΔP≈+20) → E≈0.72`）。

令实际得分 $\text{actualScore} \in \{1.0\text{ (胜)},\; 0.5\text{ (平)},\; 0.0\text{ (负)}\}$，意外度 $\text{surprise} = \text{actualScore} - E$，赛果原始士气变化：

$$\Delta_{\text{raw}} = 0.85 \times (\text{actualScore} - E) + \Delta_{\text{margin}}$$

其中大比分修正 $\Delta_{\text{margin}}$ **按预期逆向加权**（避免强队 4-0 虐弱队白拿固定加分，也避免弱队 0-4 输豪门雪上加霜）：
- 净胜 $\ge 3$ 球：$+0.20 \times (1 - E)$；
- 净负 $\ge 3$ 球：$-0.20 \times E$；
- 其余净胜球：$0$。

边界钳制（保障心理直觉）：
- **赢球保底**：若胜，最终 $\Delta_{\text{raw}} = \max(+0.05,\; \Delta_{\text{raw}})$（赢球绝不掉士气）；
- **输球封顶**：若负，最终 $\Delta_{\text{raw}} = \min(0.00,\; \Delta_{\text{raw}})$（输球绝不涨士气）。

#### 全场景赛果士气对照表（未计高位阻尼 / 低位保护前的 $\Delta_{\text{raw}}$）

| 强弱格局（$\Delta P$，中立场地） | 我方预期 $E$ | 赢球 | 赢 $\ge 3$ 球 | 打平 | 输球 | 输 $\ge 3$ 球 |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **悬殊强打弱**（$\Delta P = +40$） | `0.87` | **`+0.11`** | **`+0.14`** | `-0.31` | `-0.74` | `-0.91` |
| **明显强打弱**（$\Delta P = +20$） | `0.72` | `+0.24` | `+0.29` | `-0.19` | `-0.61` | `-0.76` |
| **势均力敌**（$\Delta P = 0$） | `0.50` | `+0.43` | `+0.53` | `0.00` | `-0.43` | `-0.53` |
| **明显弱打强**（$\Delta P = -20$） | `0.28` | `+0.61` | `+0.76` | **`+0.19`** | `-0.24` | `-0.29` |
| **悬殊弱打强**（$\Delta P = -40$） | `0.13` | **`+0.74`** | **`+0.91`** | **`+0.31`** | **`-0.11`** | **`-0.14`** |

阻尼保护与单场结算顺序：
- 当 $\Delta_{\text{raw}} > 0$：乘以 `upperDamping(m)`；
- 当 $\Delta_{\text{raw}} < 0$ 且 $m < 2.50$：乘以 `0.50`（低位保护，防止极端连败锁死）；
- **严格结算顺序**：`先算态度变化 → 再叠加赛果反馈 → clamp(0.00, 10.99)`。这样 `ALL_OUT` 拼赢了，赛果正反馈会在折半**之后**落袋，拼输了则砸得更痛。

### 2.3 每日自然回归与心理专家（`PSYCHOLOGY_EXPERT`）

每天 `00:00 UTC` 执行一次自然回归，将所有非 BOT 球队的士气拉向平衡点 `5.50`：

$$m_{\text{next}} = m + (5.50 - m) \times r$$

基础日回归率 `r_base = 0.12`。若俱乐部雇佣了有效合同的 `StaffRole.PSYCHOLOGY_EXPERT`（等级 `L ∈ {0..5}`，未雇佣 `L = 0`）：

- **高位护航（`m > 5.50`，减缓向 5.50 流失）**：$r_{\text{high}} = 0.12 \times (1 - 0.10 \times L)$
- **低谷回血（`m < 5.50`，加速向 5.50 恢复）**：$r_{\text{low}} = 0.12 \times (1 + 0.12 \times L)$

| 心理专家等级 | 周薪（现行表） | 高位日衰减率 `r_high` | 高位 2 天保留 / 7 天保留 | 低位日恢复率 `r_low` | 低位 2 天恢复 / 7 天恢复 |
| :---: | :---: | :---: | :---: | :---: | :---: |
| **Lv 0（无）** | 0 | `12.0%` | `77.4%` / `40.9%` | `12.0%` | `22.6%` / `59.1%` |
| **Lv 1** | 500 | `10.8%` | `79.6%` / `44.9%` | `13.4%` | `25.1%` / `63.6%` |
| **Lv 2** | 2,000 | `9.6%` | `81.7%` / `49.4%` | `14.9%` | `27.5%` / `67.6%` |
| **Lv 3** | 8,000 | `8.4%` | `83.9%` / `54.1%` | `16.3%` | `30.0%` / `71.2%` |
| **Lv 4** | 32,000 | `7.2%` | `86.1%` / `59.3%` | `17.8%` | `32.4%` / `74.6%` |
| **Lv 5** | 128,000 | `6.0%` | `88.4%` / `64.8%` | `19.2%` | `34.7%` / `77.5%` |

> 战略取舍：`PSYCHOLOGY_EXPERT` 占用 `MAX_STAFF_PER_TEAM = 5` 名额之一，且高星级薪资昂贵，经理必须在「极致训练速度」和「更高频的士气周期运营」之间做真实的俱乐部经营抉择。

### 2.4 一周三赛典型推演（无心理专家 `Lv 0`）

假设初始 `morale = 5.50`（5 档），周二 / 周四 / 周六三场联赛：

- **路线 A（蓄力打天王山）**：
  1. 周二客场打弱旅（$\Delta P = +20$）选 `RELAXED` 仍赢球（`+1.60 + 0.24`）→ `7.34`（7 档）；
  2. 周三/四两日自然衰减 → `6.92`（6 档高位，接近 7）；
  3. 周四主场打保级队（$\Delta P = +30$）再选 `RELAXED` 赢球（`+1.45 + 0.16`）→ `8.53`（8 档）；
  4. 周五/六两日衰减 → `7.84`（7 档高位，快进 8）；
  5. 周六争冠天王山（$\Delta P = 0$）主场开 `ALL_OUT`：本场有效士气 `7.84 + 1.60(主场) = 9.44` 叠乘 `ALL_OUT` 爆发赢球 → 赛后 `7.84 × 0.5 + 0.40 = 4.32`（4 档），仅轻度回落，周日/周一恢复两日到 `4.59`，下周二就能轻松缓过来。
- **路线 B（硬梭哈反噬）**：
  1. 周二状态平平（`5.50`）对阵强弱相近对手直接开 `ALL_OUT` 却爆冷输球 → `2.75 - 0.43 = 2.32`（2 档 低迷）；
  2. 周四只恢复到 `3.04`（3 档），接下来整整一周都在弱势区间挣扎，只能找机会 `RELAXED` 止血。

### 2.5 作用域、边界与反滥用红线

| 场景 | 引擎内士气与态度 | 赛后士气 / `PerfDelta` / 球迷情绪结算 | 说明 |
| :--- | :--- | :--- | :--- |
| `LEAGUE` / `CUP` / `PLAYOFF`（`isYouth=false`） | 完整生效（含非中立主场加成） | 全部正常结算 | 核心正式赛 |
| `FRIENDLY`（友谊赛） | 强制中性（`5.50`、`NORMAL`、无主场加成） | **全部不结算** | 杜绝靠约弱旅友谊赛刷士气、评级或球迷情绪 |
| `isYouth = true`（青训赛） | 强制中性 | **全部不结算** | 青训队不共享一线队士气、评级与球迷情绪 |
| 任一方弃权（`homeForfeit` / `awayForfeit`） | 走弃权流程 | **跳过士气与 `PerfDelta` 结算**（球迷情绪按需跳过或仅记录弃权惩罚） | 防止靠对手弃权白嫖 `RELAXED` 蓄力 |
| BOT 球队（`isBot = true`） | 士气固定 `5.50`、态度固定 `NORMAL`（主场仍享基础主场加成） | `morale` 与 `perfDelta` 不改写 DB；`rosterPower` 正常计算用于给对手做强弱参照 | 保持 BOT 基线稳定，每日回归跳过 BOT |
| 未提交战术 / 自动排阵 | `matchAttitude` 默认 `'normal'` | 正常结算 | 防止忘设战术意外透支 |
| 新赛季切换（`SeasonTransitionService`） | — | 全非 BOT 球队 `morale` 重置为 `5.50`；`perfDelta` 衰减 `×0.50` | 防止赛季末刷满士气带入新赛季，同时平滑继承部分实战评价 |

---

## 3. 队伍动态能力评级（`TeamPowerRating`）

### 3.1 为什么不直接复用现有指标

1. **纯结果型 `eloRating` 的三大硬伤**：
   - **冷启动与转会滞后**：新认领的 L4 球队或刚完成大采购/大清仓的俱乐部，ELO 需要 15 场以上才能收敛，期间会持续产生错误的「伪爆冷」或「伪虐菜」判定；
   - **跨级联赛孤岛倒挂**：平时仅在 16 队同级联赛闭环互打，L4 霸主 ELO 可刷到 `1750+`，L1 保级队常年输球会跌至 `1350`，杯赛/附加赛碰面时出现 L1 强队反而被判成弱队的倒挂；
   - **历史污染**：现有 `updateEloRatings` 未过滤友谊赛，不适合直接承载核心博弈指标。
2. **不能用 PWI**：`PWI`（`player-rating.util.ts`）乘了 `1.0–2.5×` 的 `potentialFactor`，高潜低能小妖会被高估为顶级战力。
3. **不能按本场实际首发 11 人算**：否则强队可以故意派二队垃圾首发 + 选 `RELAXED` 伪装弱队，一旦逼平或赢球同时白嫖蓄力与爆冷双份士气。

### 3.2 双层混合结构（0–100 全服统一标尺）

借鉴现实足坛 FiveThirtyEight SPI 架构，采用**纸面即战力锚点 + 有界实战残差**两层合成：

$$\text{TeamPowerRating} = \text{RosterPower}_{\text{Best11}} + \text{PerfDelta}$$

#### （1）第一层：`RosterPower`（俱乐部常态最佳 11 人即战力）

完全复用引擎已有的位置适配度与门将评分体系，**不纳入潜力，不纳入核心特技（D9）**：

1. **候选池**：该队全部一线队球员，剔除长期重伤员（`injuryState === 'severe'`）；若剩余不足 11 人，则从全队补齐至 11 人（极端不足 11 人的空位按 `0` 分计）。
   - 只取最优 11 人 → 堆 50 个垃圾低薪替补对 `RosterPower` 零影响，杜绝注水拉低评级；
   - 不看本场首发名单 → 强队轮换翻车按真实俱乐部实力判定，杜绝装弱刷爆冷。
2. **单人即战力分（0–100+ 量级，不含潜力、不含特技、不含士气）**：
   - 门将（`GK` 槽位）：
     $$\text{score}_{\text{GK}}(p) = \frac{\text{gkRawRating}(p.\text{attributes})}{2.0} \times \text{expFactor}(p.\text{experience}) \times \text{mildFormFactor}(p.\text{form})$$
   - 外场球员（某位置槽位 `pos`）：
     $$\text{score}(p, \text{pos}) = \text{calculatePositionFit}(p.\text{attributes}, \text{pos}) \times \text{expFactor}(p.\text{experience}) \times \text{mildFormFactor}(p.\text{form})$$
   - 其中：
     - `gkRawRating`（0–200，除以 2 归一化为 0–100）与 `calculatePositionFit`（0–100）是引擎 `generateSnapshotEvent` 使用的同一把尺子；
     - `expFactor(exp) = 1 + 0.03 + 0.22 × exp / (exp + 100)`，与 `ConditionSystem` 保持一致；
     - `mildFormFactor(form) = 0.90 + 0.10 × statusCurve(form)`（范围 `0.94–1.00`，只给 6% 温和波动，避免球星因单周随机 `form` 跌落被误判成弱旅）。
3. **5 套标准阵型自适应 Best-11**：
   - 复用 `libs/database/src/utils/auto-lineup.util.ts` 的 5 套标准阵型模板（`4-4-2 / 4-3-3 / 4-2-3-1 / 3-5-2 / 5-3-2`），每套贪心分配最优 `1 GK + 10 外场` 计算 11 人均分；
   - 取 5 套阵型中的**最高均分**作为 `RosterPower`（避免专精三中卫或双边锋的球队因套用固定阵型被错位压低，同时自然惩罚缺门将或全队纯前锋的畸形阵容）。

#### （2）第二层：`PerfDelta`（有界实战残差，`[-8, +8]`）

用于捕捉“纸面技能相近，但因经理战术克制能力、核心特技配置、阵容磨合度带来的长期实战强弱差”：

- 初始值：`0.00`（BOT 恒为 `0.00`）；
- 每次正式赛（`LEAGUE / CUP / PLAYOFF`，`isYouth = false`，非弃权）结算时原子更新：
  $$\text{PerfDelta}_{\text{next}} = \text{clamp}\!\Big(\text{PerfDelta} \times 0.92 + 2.0 \times (\text{actualScore} - E),\; -8.0,\; +8.0\Big)$$
- **防跨级倒挂保证**：硬上限 `±8`（约等价 ±1.6 点全属性 OVR），因此 L4 霸主（如 `Roster 38 + Perf +8 = 46`）永远不会反超 L1 保级队（如 `Roster 68 + Perf -8 = 60`）；同时核心特技的实战红利会自然沉淀进 `PerfDelta`，无需在 `RosterPower` 中硬编码特技估值。

### 3.3 更新时机与赛前快照

- **每日刷新**：`00:00 UTC` 随士气自然回归任务批量刷新全服球队的 `rosterPower`；
- **赛前锁盘即时重算 + 固化快照**：在正式赛锁盘（`MatchSchedulerService.preprocessMatch`，开赛前 30 分钟）时，对主客两队即时重算一次 `rosterPower` 并写入 `match.homePowerSnapshot` / `match.awayPowerSnapshot`（`= rosterPower + perfDelta`）。
  - 保证赛前刚完成的转会引援 100% 生效；
  - 保证赛后士气、球迷情绪与 `PerfDelta` 结算共享同一份确定性基准，不受赛后转会或赛中新增伤病影响。

---

## 4. 球迷赛前预期（7 档）与情绪重构

### 4.1 现行球迷情绪机制的历史问题审计

审查 `api/src/api/fan/fan.service.ts`（L63–83）与 `api/src/api/match/match-completion.service.ts`（L697–747），旧实现存在 5 个结构性问题：

1. **平局双扣分 Bug**：`expectedPoints = expectedWinProb × 3` 在 50/50 均势时给出 `1.5` 分，但足球平局双方各得 `1` 分，`diff = -0.5` → **势均力敌打平，主客两队球迷同时扣 `-1` 情绪**。
2. **长期单边通胀**：50/50 均势下赢 `+8` / 平 `-1` / 负 `-6`，期望增量 `+0.64/场`，加上 `+2` 赢球保底，略强于中游的球队普遍长期粘死在 `100`（狂热）。
3. **无自然回归**：缺乏向中值 `50` 的衰减/回暖机制，极端值缺乏弹性。
4. **数据源滞后与跨级倒挂**：基于 `eloRating` 计算预期。
5. **未过滤友谊赛与青训赛**：`updateFanAndRevenue` 缺少 `MatchType` 与 `isYouth` 守卫，导致友谊赛也会改写一线队 `fanEmotion` 与 `recentForm`。

### 4.2 赛前 7 档「球迷预期」（`FanExpectation`）

复用 §2.2 同一预期得分公式 $E = 1 / (1 + 10^{-(\Delta P + \text{homeShift}) / 48})$，在赛前预览 / 球迷页展示 **7 档对称的球迷预期**（上 3 档、中性 1 档、下 3 档，镜像对称 $E \leftrightarrow 1 - E$）：

| 相对档位 | 枚举值 | 判定区间（我方预期 $E$） | 对应有效分差 $\Delta P + \text{homeShift}$ | 中文预期文案 | 英文预期文案 |
| :---: | :--- | :---: | :---: | :--- | :--- |
| **+3** | `HEAVY_FAVORITES` | $E \ge 0.82$ | $\ge +31.6$ | 碾压必胜 | Heavy Favorites |
| **+2** | `CLEAR_FAVORITES` | $0.68 \le E < 0.82$ | $+15.7 \sim +31.6$ | 志在必得 | Clear Favorites |
| **+1** | `SLIGHT_FAVORITES` | $0.56 \le E < 0.68$ | $+5.0 \sim +15.7$ | 略占上风 | Slight Favorites |
| **0** | `EVENLY_MATCHED` | $0.44 < E < 0.56$ | $-5.0 \sim +5.0$ | 势均力敌 | Evenly Matched |
| **-1** | `SLIGHT_UNDERDOGS` | $0.32 < E \le 0.44$ | $-15.7 \sim -5.0$ | 略处下风 | Slight Underdogs |
| **-2** | `CLEAR_UNDERDOGS` | $0.18 < E \le 0.32$ | $-31.6 \sim -15.7$ | 力争拿分 | Clear Underdogs |
| **-3** | `HEAVY_UNDERDOGS` | $E \le 0.18$ | $\le -31.6$ | 期待奇迹 | Heavy Underdogs |

> **主场手感校验**：实力完全相等（$\Delta P = 0$）时主队 $\Delta P_{\text{eff}} = +3.0$（$E = 0.536$），仍落在「势均力敌」；而略强对手（$\Delta P = +3$）叠加主场（$+3 = +6$，$E = 0.571$）会自然跨入「略占上风」。
> **实时预览 vs 赛前锁定**：锁盘前接口可按双方实时 `rosterPower + perfDelta` 计算预览档位；锁盘后固化到 `match.homePowerSnapshot / awayPowerSnapshot`，赛前与赛后口径完全一致。

### 4.3 赛后球迷情绪更新公式（0–100 整数，保留现有 5 档情绪名）

保留 `FanEntity.fanEmotion ∈ [0, 100]` 与既有 5 档情绪名称（沉寂 / 冷却 / 观望 / 升温 / 狂热），彻底统一为意外度模型：

$$\Delta_{\text{fan}} = \text{round}\!\Big(14 \times (\text{actualScore} - E) + \Delta_{\text{margin,fan}}\Big)$$

- 大比分修正（按预期逆向加权）：
  - 净胜 $\ge 3$ 球：$+4 \times (1 - E)$；
  - 净负 $\ge 3$ 球：$-4 \times E$；
- 心理边界：赢球保底 $\ge +1$，输球封顶 $\le 0$；最终 `fanEmotion = clamp(fanEmotion + Δ_fan, 0, 100)`。

#### 7 档预期 × 赛果球迷情绪变化对照表

| 档位 | 球迷赛前预期 | 代表 $E$ | 赢球 | 赢 $\ge 3$ 球 | 打平 | 输球 | 输 $\ge 3$ 球 |
| :---: | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **+3** | **碾压必胜** (`HEAVY_FAVORITES`) | `0.88` | **`+2`** | `+2` | **`-5`** | **`-12`** | **`-16`** |
| **+2** | **志在必得** (`CLEAR_FAVORITES`) | `0.75` | `+4` | `+5` | `-4` | `-11` | `-14` |
| **+1** | **略占上风** (`SLIGHT_FAVORITES`) | `0.62` | `+5` | `+7` | `-2` | `-9` | `-11` |
| **0** | **势均力敌** (`EVENLY_MATCHED`) | `0.50` | **`+7`** | `+9` | **`0`** | **`-7`** | `-9` |
| **-1** | **略处下风** (`SLIGHT_UNDERDOGS`) | `0.38` | `+9` | `+11` | `+2` | `-5` | `-7` |
| **-2** | **力争拿分** (`CLEAR_UNDERDOGS`) | `0.25` | `+11` | `+14` | `+4` | `-4` | `-5` |
| **-3** | **期待奇迹** (`HEAVY_UNDERDOGS`) | `0.12` | **`+12`** | **`+16`** | **`+5`** | **`-2`** | **`-2`** |

关键性质：
1. **严格单调对称、零通胀**：势均力敌赢/平/负 = `+7 / 0 / -7`，平局双扣分 bug 彻底消除；
2. **量级衔接升降级奖励**：与 `fan-rewards.ts` 的升级 `+20` / 降级 `-20` 完美对齐（超级爆冷大胜 `+16` 接近但不越过升级大事件）；
3. **与比赛态度解耦，产生经理双线权衡**：球迷**只看结果与预期，不看你的 `matchAttitude`**——强队在「碾压必胜」局偷用 `RELAXED` 蓄力一旦翻车被逼平或输球，虽然更衣室士气攒下来了，但球迷情绪立刻掉 `-5 ~ -12`，直接影响下个主场的票房收入和主场氛围加成。

### 4.4 每周温和自然回归与作用域修正

- **每周回归（放入现有 `FanProcessor` 周四结算）**：在计算本周球迷人数增减后，将 `fanEmotion` 向 `50` 温和回归 **`10%`**（`Math.round(fanEmotion + (50 - fanEmotion) * 0.10)`），既保留球迷记忆惯性，又防止永久卡死在 0 或 100。
- **范围修复**：`MatchCompletionService.updateFanAndRevenue` 仅对正式赛（`LEAGUE / CUP / PLAYOFF`、`isYouth = false`、非弃权）更新 `fanEmotion` 与 `recentForm`（门票收入按既定球场规则独立守卫）。
- **闭环稳定性验证**：`fanEmotion` 从 50 涨至 100 带来的主场氛围额外增量仅为 `+0.45` 有效士气（对应 `< +0.8pp` 胜率），远小于每周 `10%` 回归与预期差阻尼，**绝对收敛，无正反馈雪球风险**。

---

## 5. 主场优势一体化设计

此前引擎标定（`docs/perf/style-calibration-2026-10-16.md` §2）确认主客胜率几乎持平（41.78% vs 39.85%，无主场优势）。本设计将主场优势统一折叠为**仅对本场生效的临场有效士气增量 `homeMoraleBonus`**，不写回数据库：

$$\text{effectiveMorale}_{\text{home}} = \min\!\left(13.25,\; \text{team.morale} + \text{homeMoraleBonus}\right)$$
$$\text{effectiveMorale}_{\text{away}} = \text{team.morale}$$

> 允许 `effectiveMorale` 临时越过 `10.99` 上限（最高 `13.25`），保证满士气主队依然能拿到完整的主场加成，不会在上限处被截断浪费。

### 5.1 `homeMoraleBonus` 公式

- **中立场地判断**：若比赛为中立场地（例如杯赛决赛或 `match.stadiumId` 不属于 `homeTeam` 的主场球场），`homeMoraleBonus = 0`。
- **非中立主场比赛**：

$$\text{homeMoraleBonus} = \underbrace{0.90}_{\text{基础主场熟悉度}} + \underbrace{0.90 \times \frac{\text{clamp}(\text{fanEmotion}, 0, 100)}{100}}_{\text{球迷情绪联动}} + \underbrace{0.45 \times \min\!\left(1,\; \frac{\max(0, \text{attendance})}{15000}\right)}_{\text{现场观众氛围}}$$

> **为什么不用「上座率 = attendance / capacity」？**
> 如果用上座率百分比，经理花钱扩建球场后，短期内分母变大导致上座率下跌，反而会**削弱自家主场优势**（典型负激励 bug）。改用单调不减的绝对入场人数（15,000 封顶，保证中低级别联赛小俱乐部也能靠自身建设逐步吃满）+ 跨级别公平的 `fanEmotion`，实现球场、球迷、士气三者正向闭环。

典型场景的 `homeMoraleBonus` 与预期均势 Δ胜率：

| 主场状况 | `fanEmotion` | `attendance` | `homeMoraleBonus` | 均势（`5.5 vs 5.5`）预估主胜 Δ |
| :--- | :---: | :---: | :---: | :---: |
| 冷清 / 球场未建 | `10` | `0` | `+0.99` | `+1.2 ~ +1.5pp` |
| 常规联赛主场 | `50` | `6,000` | `+1.53` | **`+2.5pp`** |
| 热门焦灼战 | `75` | `12,000` | `+1.94` | `+3.0 ~ +3.3pp` |
| 满座狂热主场 | `100` | `15,000+` | `+2.25` | **`+3.5 ~ +4.0pp`** |

---

## 6. 比赛引擎接入与数值标定

### 6.1 士气 → 引擎修正系数（`MoraleModifiers`）

令 $d = \text{effectiveMorale} - 5.50$：

1. **基础士气倍率 `moraleMult(d)`**（轻度凹曲线指数 `0.90`，用于抵消 `duelProbability` 在比值 `1.0` 附近的凸性平坦段）：
   $$\text{moraleMult}(d) = \begin{cases} 1 + 0.15 \times \left(\dfrac{d}{5.0}\right)^{0.90} & d \ge 0 \\[8pt] 1 - 0.16 \times \left(\dfrac{|d|}{5.0}\right)^{0.90} & d < 0 \end{cases}$$
   典型采样：`0.5 → 0.840`、`3.0 → 0.914`、`5.5 → 1.000`、`8.0 → 1.080`、`10.5 → 1.150`、`12.75（满士气+狂热主场）→ 1.210`。

2. **单场态度系数**：

| `matchAttitude` | `attitudeMult` | `fitnessDecay` | `foulRate` |
| :--- | :---: | :---: | :---: |
| `relaxed` | `0.91` | `0.88` | `0.90` |
| `normal` | `1.00` | `1.00` | `1.00` |
| `all_out` | `1.09` | `1.12` | `1.10` |

3. **输出给引擎的 4 项只读字段（`MoraleModifiers`）**：
   - `laneMult` $= M = \text{moraleMult}(d) \times \text{attitudeMult}$
   - `conversionMult` $= 1 + (M - 1) \times \alpha$（初值 **$\alpha = 0.80$**，标定阶段按实测微调）
   - `fitnessDecay`（上表）
   - `foulRate`（上表）

**零回归不变量**：当 `morale = 5.50`、`attitude = 'normal'`、`homeMoraleBonus = 0` 时，四项输出**严格等于 `1.0`**，所有既有引擎单元测试无需改断言即可逐位通过。

### 6.2 引擎代码接入点

| 引擎位置 | 接入方式 | 备注 |
| :--- | :--- | :--- |
| `engine/src/engine/classes/Team.ts` (`updateSnapshot`) | 在 `widthMults` / `lanePhase` 之后，将 9 条车道（3 路 × 攻/守/控）全部乘以 `this.morale.laneMult` | 团队级后乘，**严禁写入 `AttributeCalculator` 缓存** |
| `engine/src/engine/classes/Team.ts` (`updateSnapshot` GK 段) | `gkRating = rawRating * multiplier * specialtyMult * this.morale.conversionMult` | 与进攻射门对称 |
| `engine/src/engine/match.engine.ts` (`simulateKeyMoment` 射门段) | 运动战 `finalShootRating`（普通/单刀/头球/补射/远射）统一乘以 `this.possessionTeam.morale.conversionMult` | 位于特技倍率之后、`resolveDuelPure` 之前；修复「只改车道在均势下无感」的问题 |
| `engine/src/engine/classes/Team.ts` (`updateCondition`) | `decay = calculateFitnessDecay(minutesDelta) * this.style.fitnessDecay * this.morale.fitnessDecay` | `ALL_OUT` 踢到后段及加时赛体能下滑更快，与换人指令形成联动 |
| `engine/src/engine/match.engine.ts` (`resolveFoul`) | `foulWeight = team.style.foulRate * team.morale.foulRate` | `ALL_OUT` 更容易犯规送定位球/吃牌 |
| 定位球（`resolveCorner` / `resolve*FreeKick` / `resolvePenalty`） | **一期不接入士气** | 角球/任意球基线低、曲线极陡；点球已由 `composure` + `COMPOSED` 承接 |

### 6.3 蒙特卡洛标定验收表（落地必跑）

仿照 `engine/src/engine/debug-style-calibration.spec.ts` 新增 `debug-morale-calibration.spec.ts`（默认 `skip`，`$env:MORALE_SWEEP='1'` 开启，每格 `N = 2000` 场，4-4-2 对 4-4-2，OVR 12 vs 12），验收通过线如下（若偏离超过 `±1.5pp`，优先微调转化弹性 $\alpha$ 与 `moraleMult` 幅度系数 `0.15 / 0.16`，不改曲线形态）：

| 编号 | 主队配置 | 客队配置 | 场地 | 目标 Δ主胜（相对控制组） |
| :---: | :--- | :--- | :---: | :---: |
| C0 | `5.5, NORMAL` | `5.5, NORMAL` | 中立 | `0.0pp`（噪声内 `±1.2pp`） |
| C1 | `5.5, NORMAL` | `5.5, NORMAL` | 常规主场（`+1.53`） | **`+2.0 ~ +3.0pp`** |
| C2 | `5.5, NORMAL` | `5.5, NORMAL` | 狂热满座主场（`+2.25`） | **`+3.0 ~ +4.2pp`** |
| C3 | `5.5, RELAXED` | `5.5, NORMAL` | 中立 | `-4.0 ~ -6.0pp` |
| C4 | `5.5, ALL_OUT` | `5.5, NORMAL` | 中立 | `+4.0 ~ +6.0pp` |
| C5 | `10.5, NORMAL` | `5.5, NORMAL` | 中立 | `+7.0 ~ +9.0pp` |
| **C6** | **`10.5, ALL_OUT`** | **`5.5, NORMAL`** | **中立** | **`+14.0 ~ +16.0pp`（核心目标 ~15pp）** |
| C7 | `10.5, ALL_OUT` | `5.5, RELAXED` | 中立 | `+21.0 ~ +26.0pp` |
| C8 | `2.0, NORMAL` | `5.5, NORMAL` | 中立 | `-6.0 ~ -8.0pp` |
| C9 | OVR 10, `10.5, ALL_OUT` | OVR 14, `5.5, NORMAL` | 中立 | 弱队胜率较 10v14 基线明显抬升（约 `+10 ~ +15pp`），但仍低于 50% |

#### M1 实测标定回写（2026-11-28，`N = 2000`，`debug-morale-calibration.spec.ts`）

首轮初值（`positiveSpan=0.15, alpha=0.80, foulRate=0.90/1.10`）实测 C6 仅 `+10.2pp` 且 C3 仅 `0.0pp`（因 `RELAXED` 降犯规率抵消了强度让步）。调优锁定参数为：**`positiveSpan = 0.20`、`negativeSpan = 0.21`、`conversionAlpha = 1.00`、`attitude.strengthMult = 0.88 / 1.00 / 1.12`、`fitnessDecay = 0.92 / 1.00 / 1.10`、`foulRate = 0.97 / 1.00 / 1.05`**，主场常数微调为 **`1.00 + 0.85 × fanEmotion/100 + 0.45 × min(1, att/15000)`**（常规主场 `+1.61`、满座狂热 `+2.30`），实测结果：

- `C0`（控制组）：W `39.5%` / D `22.4%` / L `38.1%`（GF/GA `1.74/1.73`）
- `C3`（`5.5 RELAXED`）：W `34.3%` / L `42.6%`（**`-5.2pp`**）
- `C4`（`5.5 ALL_OUT`）：W `40.9%` / L `36.4%`（`+1.4 ~ +2.1pp`）
- `C5`（`10.5 NORMAL`）：W `46.4%` / L `31.7%`（**`+6.9pp`**）
- `C6`（`10.5 ALL_OUT` vs `5.5 NORMAL`）：W `55.4%` / D `20.3%` / L `24.3%`（**`+15.9pp`**，命中 15pp 目标）
- `C7`（`10.5 ALL_OUT` vs `5.5 RELAXED`）：W `63.7%` / L `17.8%`（**`+24.2pp`**）
- `C8`（`2.0 NORMAL`）：W `30.2%` / L `47.9%`（**`-9.3pp`**）
- `C9`（10v14 弱队爆冷）：W `13.0% → 26.5%`（**`+13.5pp`**，GF/GA `1.20/2.83 → 1.52/2.27`）

---

## 7. 数据模型与跨服务架构落点

### 7.1 数据库迁移与实体（`libs/database`）

1. **`TeamEntity`**（`libs/database/src/entities/team.entity.ts`）：
   - `@Column({ name: 'morale', type: 'float', default: 5.5 }) morale!: number;`
   - `@Column({ name: 'roster_power', type: 'float', default: 40 }) rosterPower!: number;`
   - `@Column({ name: 'perf_delta', type: 'float', default: 0 }) perfDelta!: number;`
   - 存量回填：所有球队 `morale = 5.5`、`perf_delta = 0`，启动或迁移后跑一次批量回填计算每队 `roster_power`。
2. **`MatchTacticsEntity`**（`libs/database/src/entities/match-tactics.entity.ts`）：
   - `@Column({ name: 'match_attitude', type: 'varchar', length: 16, default: 'normal' }) matchAttitude!: MatchAttitude;`
   - 用 `varchar` 而非 Postgres enum，与 `team_tactic` 保持一致，避免后续增改枚举需做 swap-type 迁移。
3. **`MatchEntity`**（`libs/database/src/entities/match.entity.ts`）：
   - `@Column({ name: 'home_power_snapshot', type: 'float', nullable: true }) homePowerSnapshot?: number | null;`
   - `@Column({ name: 'away_power_snapshot', type: 'float', nullable: true }) awayPowerSnapshot?: number | null;`
4. **纯函数共享层**（零 DB / Nest 依赖，供 `api`、`engine`、`orchestrator` 共用）：
   - `libs/database/src/services/morale-calculator.ts`：
     - 常量与档位表：`MORALE_MIN = 0`, `MORALE_MAX = 10.99`, `MORALE_NEUTRAL = 5.5`, `MORALE_TIERS`（0–10 中英文）、`getMoraleDisplayLevel(morale)`、`getMoraleTierLabel(morale, locale)`；
     - `calculateHomeMoraleBonus({ isNeutralVenue, fanEmotion, attendance })`；
     - `resolveMoraleModifiers(effectiveMorale, attitude)`；
     - `calculatePostMatchMorale({ currentMorale, attitude, actualScore, expectedScore, goalDiff })`；
     - `calculateDailyMoraleReversion(currentMorale, psychologistLevel)`。
   - `libs/database/src/services/team-power-calculator.ts`：
     - `calculateRosterPower(players)`（复用 `FORMATIONS` 与 `calculatePositionFit` / `gkRawRating`，不纳入潜力与特技）；
     - `calculateTeamPowerRating(rosterPower, perfDelta)`；
     - `calculateExpectedMatchScore(myPower, oppPower, homeShift)`；
     - `calculateNextPerfDelta(currentPerfDelta, actualScore, expectedScore)`；
     - `FAN_EXPECTATION_TIERS`（7 档中英文）、`getFanExpectation(expectedScore)`、`calculateFanEmotionDelta({ actualScore, expectedScore, goalDiff })`、`calculateWeeklyFanEmotionReversion(fanEmotion)`。
   - **构建提示**（见 `CLAUDE.md`）：改动 `libs/database` 后须在 `libs/database` 执行 `npx tsc` 重建 `dist/` 并重启依赖服务。

### 7.2 引擎服务（`engine`）

- `SimulationProcessor.runSimulation()`（`engine/src/processor/simulation.processor.ts`）：
  - 读取主客两队 `team.morale`、`tactics.matchAttitude`；
  - 若为正式赛（`!match.isYouth && match.type !== MatchType.FRIENDLY`）：
    - 查询主队 `FanEntity`（取 `fanEmotion`）与主队 `StadiumEntity`（判断 `match.stadiumId === homeStadium.id` 确认非中立场地）；
    - 计算主队 `homeMoraleBonus`（使用 `match.attendance ?? 0`），生成两队 `MoraleModifiers` 注入 `Team`。
  - 友谊赛 / 青训赛直接注入 `NEUTRAL_MORALE_MODIFIERS`。
- `MatchEngine` / `Team`：按 §6.2 接线。

### 7.3 API 服务（`api`）

- **战术提交**（`MatchService.submitTactics` + `SubmitTacticsReqDto`）：
  - 接受可选字段 `matchAttitude`（`@IsEnum(MatchAttitude)`，默认 `'normal'`）；
  - 校验比赛类型：若为 `FRIENDLY` 或 `isYouth`，提交 `relaxed` / `all_out` 返回 `400 BadRequest`。
- **读取与脱敏**：
  - 球队详情 / 对手预览 / 联赛相关 DTO 返回 `moraleLevel: Math.floor(team.morale)`，**不返回原始浮点**，**不返回 `rosterPower` / `perfDelta`**；
  - 比赛预览接口返回 7 档 `homeFanExpectation` / `awayFanExpectation`（仅枚举与文案，不含 $E$ 数值）；
  - 比赛战术读取接口在比赛未完成时隐藏对手 `matchAttitude`；完成后在比赛详情/战报中返回双方 `matchAttitude`。
- **赛后结算**（`MatchCompletionService.completeMatch` + `FanService`）：
  - 在 `settledAt` 落盘之前统一读取 `match.homePowerSnapshot / awayPowerSnapshot`（兼容旧行缺失时退化为即时计算 `rosterPower + perfDelta`），算出唯一预期得分 $E$；
  - 跳过 `isYouth`、`FRIENDLY`、以及任一方弃权比赛；
  - 事务内对两队 `team` 行按 `teamId ASC` 顺序加 `pessimistic_write` 防死锁，对非 BOT 球队原子更新 `morale` 与 `perfDelta`；
  - `FanService.updateAfterMatch` 改为接收 `expectedScore` 与 `goalDiff`，调用 `calculateFanEmotionDelta` 更新两队 `fanEmotion` 与 `recentForm`（替代旧 `getExpectedPoints` / `calculateMoraleChange`）。
- **员工文案与校验**（`StaffsService`）：激活 `PSYCHOLOGY_EXPERT` 岗位说明与展示。

### 7.4 调度服务（`orchestrator`）

- **赛前锁盘快照**（`MatchSchedulerService.preprocessMatch`）：
  - 仅针对正式赛（`!match.isYouth && match.type !== MatchType.FRIENDLY`），锁盘前即时重算主客两队 `rosterPower` 并回写 `team.rosterPower` 及 `match.homePowerSnapshot / awayPowerSnapshot`。
- **每日士气回归与评级刷新 Cron**：新增 `MoraleDailyService`：
  - `@Cron('0 0 0 * * *', { timeZone: GAME_SETTINGS.CRON_TIME_ZONE })`
  - `@CronLocked('settlement.morale.daily-reversion', { ttlMs: 10 * 60_000 })`
  - 首行守卫 `if (isBeforeGameStart(new Date(), this.gameStart)) return;`
  - 批量查出所有 `isBot = false` 的球队及其有效 `PSYCHOLOGY_EXPERT` 最高等级，执行士气回归并刷新 `rosterPower`。
- **每周球迷结算**（`FanProcessor`）：在既有每周球迷人数结算中叠加 `calculateWeeklyFanEmotionReversion(fan.fanEmotion)`（每周向 `50` 回归 `10%`）。
- **赛季切换**（`SeasonTransitionService`）：新赛季启动时将全部 `isBot = false` 球队的 `morale` 重置为 `5.50`，`perfDelta` 衰减 `×0.50`。

---

## 8. 玩家侧展示与 `no engine internals` 规范

严格遵守 `CLAUDE.md` 中关于玩家侧文案的红线：

- **允许展示给玩家（可观察的游戏机制事实）**：
  - 士气 `0–10` 整数档位与名称（崩溃 → 沸腾）；
  - 比赛态度三档（蓄力 / 常规 / 拼命）的定性权衡；
  - 7 档球迷赛前预期文案（碾压必胜 → 期待奇迹）及定性因果（“结果超出球迷预期会显著推高球迷情绪，不及预期则会令球迷失望”）；
  - 赛果对士气影响的定性规律（“以弱胜强或逼平强敌会带来更显著的士气鼓舞；强队击败明显弱旅只会有轻微提升，但爆冷翻车会明显打击士气”）；
  - 心理专家的定性作用（“高士气时更不容易下滑，低士气时恢复更快”）；
  - 主场优势的定性来源（“主场作战、更高涨的球迷情绪与更多现场观众会提振本场临场气势”）；
  - 规则边界（友谊赛与青训赛不生效、新赛季重置、赛前对手态度不可见）。
- **严禁暴露给玩家（引擎内部参数）**：
  - 任何小数原始值（如 `7.42`）、`5.50` 平衡点常数，以及 `rosterPower` / `perfDelta` / 预期得分 $E$ 原始数值；
  - `moraleMult` 的 `0.15 / 0.16 / 0.90` 幂指数公式、`attitudeMult` 的 `0.91 / 1.09`、转化弹性 `α = 0.80`；
  - `upperDamping` 的 `6.5 / 0.35` 阈值、`+1.60` / `×0.50` / `r_base = 0.12` 具体系数；
  - `TeamPowerRating` 的 `S = 48`、`homeShift = ±3.0`、`0.85`、`±8`、`0.92 / 2.0` 与 `mildFormFactor` 系数；
  - 球迷预期的 `0.82 / 0.68 / 0.56` 切分阈值与情绪公式的 `14 / 4 / 10%` 常数；
  - `homeMoraleBonus` 的 `0.90 / 0.90 / 0.45 / 15000` 权重及标定目标 `15pp` / `2.5–4pp`。

---

## 9. 实施分期与非目标

### 9.1 建议实施顺序

- **M1 — 纯数学层 + 引擎接线 + 蒙特卡洛标定**
  - 完成 `libs/database/src/services/morale-calculator.ts` 与 `team-power-calculator.ts`（含 7 档球迷预期与情绪计算）及完备单测；
  - 完成 `engine` 侧 `MoraleModifiers`、`Team`、`MatchEngine` 接线，验证现有全套测试 100% 通过；
  - 跑 `debug-morale-calibration.spec.ts`（`N=2000`），将 §6.3 的 C0–C9 实测结果回填到本文并锁定常数。
- **M2 — 数据迁移 + API + Orchestrator 全链路闭环**
  - 迁移 `team.{morale, roster_power, perf_delta}`、`match_tactics.match_attitude`、`match.{home_power_snapshot, away_power_snapshot}`；
  - 接线 `SimulationProcessor`、`MatchSchedulerService.preprocessMatch`、`MatchService`、`MatchCompletionService`、`FanService`（切至新预期与情绪公式）、`FanProcessor`（每周 10% 回归）、每日士气回归 Cron、赛季重置 Cron；
  - 补齐依赖注入守卫、脱敏守卫（严禁泄露小数 / 内部评级 / 预期概率 $E$ / 对手未完赛态度）与幂等单测。
- **M3 — 前端交互 + 战报反馈 + 帮助库**
  - 俱乐部页与对手预览增加士气整数档位徽章；
  - 赛前预览 / 球迷页展示 7 档「球迷赛前预期」；
  - 战术编辑器增加「比赛态度」三选一控件（友谊赛禁用并提示）；
  - 赛后战报展示双方比赛态度提示、主场氛围与球迷赛后反响文案；
  - 员工页更新心理专家描述；更新 `web/src/data/help/`（遵循 `noInternalNumbers: true`）。

### 9.2 本期非目标（Non-Goals）

以下能力刻意不纳入 v1，避免系统膨胀、难以标定或破坏博弈纯粹性：

1. **不做球员个体士气**：个体表现波动由 `player.form` 承担，避免 20+ 球员逐人微操。
2. **不做场内实时士气波动**（如单场进球临时涨士气、红牌临时跌士气）：先确保跨场博弈清晰可预判，场内临场气势留作后续独立评估。
3. **不做花钱买士气 / 奖金激励按钮**：防止演变为富豪俱乐部用现金无限续杯的数值碾压。
4. **不做转会市场买人加士气**：防止利用低价挂牌/买卖刷士气漏洞（破产状态压制士气上限可作为后续可选联动）。
5. **不做定位球士气倍率**：保持现行角球/任意球/点球进球分布与 `COMPOSED` 特技权重不被破坏。
6. **本期暂不改写杯赛种子抽签与 BOT 认领所用的 `eloRating`**：`TeamPowerRating` 落稳后再另行评估是否替换这两处消费者（顺带再清理 `updateEloRatings` 未过滤友谊赛的历史问题）。
