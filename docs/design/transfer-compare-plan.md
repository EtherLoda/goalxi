# 转会比较（Transfer Compare）设计方案（v1）

> 状态：设计稿（v1.2，2026-11-23：技能按显示整数分档；年龄拆成 4 段；潜力改为 0–20 档，见 `potential-level-plan.md`）
> 日期：2026-11-23
> 目标：让买家和卖家在挂牌 / 出价时知道「类似球员最近卖了多少钱」，参考 Hattrick 的转会比较。

---

## 1. 决策记录

| # | 决策 | 结论 |
|---|---|---|
| D1 | 展示形式 | **可比成交列表 + 统计值**，不给系统「估值」。系统不替市场定价 |
| D2 | 统计口径 | 主值用**中位数**，同时给 P25–P75 区间、平均数、样本数 |
| D3 | 样本来源 | 只用 `AUCTION_COMPLETE` 且 `COMPLETED` 的成交。**一口价（BUYOUT）暂不使用**，不进样本 |
| D4 | 属性来源 | **成交时写快照**，不读 `player.current_skills`（球员之后会成长 / 衰退） |
| D5 | 属性可见性 | 在售球员属性公开；**成交后属性不可见**。可比列表**不展示成交球员的精确属性**，只给年龄、位置、能力档、特长、相似度 |
| D6 | 破产 / 取消 / 流拍 | 不产生成交，不进样本（现有代码已满足） |
| D7 | 冷启动 | 开发阶段没有数据：提供 seed 脚本造模拟成交；样本不足时 UI 明确提示「参考价值低 / 暂无数据」 |
| D8 | 计算位置 | api 同步查询（Postgres），结果按「查询签名」短缓存在 Redis；不预计算 |
| D9 | 显示名字与买卖双方 | **显示**球员名字、卖家、买家（与 Hattrick 一致） |
| D10 | 潜力可见性 | 在售球员的潜力档 `potentialLevel`（0–20）**买家可见**，可作为匹配条件 |
| D11 | 技能匹配 | 取目标球员**最高的 4 项技能（不含定位球）**，按**界面显示的整数**分档，每项检索**3 个整数档**：显示 11 → 10–12 |
| D12 | 年龄分段 | **4 段**：17–18 岁看潜力；19–22 岁偏潜力；23–27 岁偏能力；28 岁以上看能力 |
| D13 | 潜力口径 | 用 `potentialLevel`（0–20，和技能同一刻度），容差按**档数**算，不再用 0–100 的 `potentialAbility` |

D5 的直接后果：比较是**服务端**做的。客户端拿到名字、买卖双方、年龄、成交价和「有多像」，**拿不到被卖球员成交时的技能数值**，避免用转会比较反查已成交球员的属性。
技能匹配本身是按整数档做的（D11），所以即使知道「这条成交命中了」，也只能推出对方 4 项技能各落在一个 3 档宽的区间里，信息量有限。

---

## 2. 现状（2026-11-23 代码）

- 挂牌：`auction` 表（起拍价、一口价、当前价、`bid_history`、状态）。
- 结算：`orchestrator/src/processors/transfer.processor.ts`，在一个事务里写
  `transfer_transaction`（`amount`、`type`、`season`、`settled_at`）、`player_transaction`、`player_event(TRANSFER)`。
- **缺口：三张表都只存 `player_id`，没有成交时的球员状态。**
- 可用于匹配的球员字段：`position`、`isGoalkeeper`、`createdDay`（年龄 = 天数 / 77）、
  `currentSkills`（physical / technical / mental / setPieces；门将 technical 是另一套）、
  `potentialSkills` → `derivePotentialLevel()`（0–20 潜力档，`libs/database/src/services/potential.ts`）、`coreSpecialty` + `coreSpecialtyTier`、`specialty`、`form`。
- 最高 4 项技能：直接复用 `topSkillEntries()`（同一文件），并列按技能 key 排序，结果稳定。
- 综合能力：`calculatePlayerPWI()` = `(weightedSum/30)^2.2 × 100 × potentialFactor × formFactor`。
  其中 **form 是短期波动**，不应该影响「同类球员」判断，所以快照里拆开存。

---

## 3. 数据模型

### 3.1 新表 `transfer_market_sale`

一行 = 一笔可用于比较的成交。和 `transfer_transaction` 1:1。

| 列 | 类型 | 说明 |
|---|---|---|
| `id` | uuid PK | |
| `transfer_transaction_id` | uuid UNIQUE FK | 幂等：同一笔结算重复投递只写一次 |
| `auction_id` | uuid | |
| `player_id` | int | 排除自身、风控；下发用于跳转球员页 |
| `player_name` | varchar | 成交时名字快照（之后改名不影响） |
| `seller_team_id` / `buyer_team_id` | uuid | 下发（D9），也用于风控 |
| `seller_team_name` / `buyer_team_name` | varchar | 成交时队名快照 |
| `price` | int | 成交价 |
| `start_price` | int | 起拍价（用于判断是否「起拍价成交」） |
| `bid_count` | smallint | 出价次数（`bid_history.length`） |
| `distinct_bidders` | smallint | 不同出价队数，=1 时说明没有竞争 |
| `season` | int | |
| `game_day` | int | 成交时 `currentGameDay()`，时间窗口和衰减都按游戏日算 |
| `settled_at` | timestamptz | |
| `age_days` | int | 成交时 `daysAlive` |
| `is_goalkeeper` | bool | |
| `position` | varchar(8) | |
| `position_group` | varchar(4) | `GK / OUT`：只区分门将和外场（见 4.2） |
| `skills` | jsonb | 成交时 `currentSkills` 全量快照（存档用） |
| 技能展平列 | numeric(4,2) | 每项技能一列，检索用，见 4.3 |
| `top_skills` | varchar[] | 成交时最高 4 项技能的 key（统计和调参用） |
| `potential_ability` | int | 内部值，存档用 |
| `potential_level` | smallint | 成交时 `derivePotentialLevel(potentialSkills)`，**检索用** |
| `weighted_sum` | numeric(6,2) | `calculateWeightedSum`，**不含 form** |
| `base_pwi` | int | 不含潜力、不含状态 |
| `pwi_no_form` | int | `base_pwi × potentialFactor`，**主相似度维度** |
| `core_specialty` / `core_specialty_tier` / `specialty` | varchar | |
| `experience` | real | |
| `injured` | bool | 成交时是否伤病 |
| `flags` | int | 位掩码，见 5.2 |
| `excluded` | bool default false | 风控判为异常时置 true，不删数据 |
| `approximate` | bool default false | 回填数据（用当前属性推断）标记 |
| `snapshot_version` | smallint | 快照格式版本，属性体系调整时用 |

索引：

```sql
CREATE INDEX ix_tms_lookup  ON transfer_market_sale (position_group, game_day DESC)
  WHERE excluded = false;
CREATE INDEX ix_tms_age     ON transfer_market_sale (position_group, age_days);
CREATE INDEX ix_tms_pot     ON transfer_market_sale (position_group, potential_level);
-- 技能展平列：4 项技能是动态的，单列索引 + 年龄 / 时间先过滤即可；
-- 数据量上来后再看是否需要按常见组合建复合索引。
CREATE UNIQUE INDEX ux_tms_tx ON transfer_market_sale (transfer_transaction_id);
```

为什么单独建表而不是在 `transfer_transaction` 上加 jsonb：
`transfer_transaction` 是结算状态机（PENDING/PROCESSING/...），读写语义不同；
比较查询需要的列要建索引，放 jsonb 里查不动。

### 3.2 写入时机

在 `transfer.processor.ts` 结算事务**内部**、第 8 步（`player_transaction`）之后写：

```ts
// 8b. Market snapshot — same transaction, so a rolled-back settlement
// never leaves a comparable sale behind.
if (type === 'AUCTION_COMPLETE') {
  await manager.save(TransferMarketSaleEntity,
    buildMarketSale({ player, auction, tx, gameDay: currentGameDay() }));
}
```

- 必须用**转队前**加载的 player 对象（属性在结算中不会变，但 `teamId` 会变）；名字和买卖双方队名一起快照。
- `buildMarketSale` 放在 `libs/database`（纯函数），api 侧测试和回填脚本复用同一份逻辑。
- BUYOUT 不写（D3）。以后启用一口价时，写入并打 `FLAG_BUYOUT`，查询默认排除即可。

### 3.3 历史回填

开发阶段没有真实数据，回填主要是为了以后上线时的老数据：
`api/scripts/backfill-market-sales.ts`，对每笔 `COMPLETED + AUCTION_COMPLETE` 用球员**当前**属性和成交时年龄
（`createdDay` + 成交日推算）生成一行，`approximate = true`。查询时 approximate 行权重 × 0.5。

---

### 3.4 保留期限

- 快照保留 **3 赛季（231 游戏日，`MARKET_SALE_RETENTION_DAYS`）**：比较最宽窗口 2 赛季 + 1 赛季给 P3 校准。
- orchestrator 每天 04:30 清理一次（`MarketSaleRetentionSchedulerService`，`@CronLocked('maintenance.market-sale.retention')`，多实例只跑一个）；每条语句最多删 5000 行，单次最多 200 批。
- `excluded` 行同样按期限删除；seed 行（`FLAG_SEED`）不受影响，用 `market:seed -- --clear` 清理。
- 只删快照；`transfer_transaction` / `player_transaction` 永久保留。

---

## 4. 相似度与匹配

### 4.1 输入（目标球员）

两个入口：
- **在售球员**：`auctionId` → 读当前球员。
- **自己的球员**（卖家挂牌前）：`playerId`，校验属于当前球队。

不允许传任意 `playerId` 查别队非在售球员（防止绕过 D5 的可见性）。

### 4.2 硬过滤（必须满足）

| 维度 | 规则 |
|---|---|
| 位置组 | 门将只和门将比；外场球员**不按位置分组**，由「最高 4 项技能」自然区分前锋 / 中场 / 后卫 |
| 时间窗口 | 最近 `W` 个游戏日（默认 28 天 ≈ 4 周） |
| 排除 | `excluded = false`；排除目标球员自己的历史成交 |

> 外场不再硬分位置组：`position` 是经理设的，同一个球员可能被摆在不同位置；最高 4 项技能才是他「是什么类型的球员」。

### 4.3 技能匹配：最高 4 项、每项 3 个整数档（D11）

1. **取技能**：用 `topSkillEntries(currentSkills, 4)`——physical / technical / mental 三组（**不含 setPieces**），
   按数值从高到低取前 4 项，并列按技能 key 排序。
2. **定区间**：按**界面显示的整数**分档。技能在界面上只显示整数，所以 `b = display(v)`，检索 `[b − 1, b + 1]` 这 3 个整数档。
   - 例：界面显示 11（内部 11.2 或 11.8 都显示 11）→ 检索显示为 10、11、12 的成交。
   - `display()` 必须和前端显示技能时用的取整**完全一致**（实现时复用同一个函数，放在 `libs/database`），否则玩家看到的检索区间和实际不符。下文假设是向下取整（`floor`）。
   - 下界不低于 0，上界不高于 20。
3. **匹配**：候选成交快照里，这 4 项技能显示值都要落在各自区间内。候选自己的最高 4 项是哪几项**不要求**相同。
4. **门将**：同样规则，技能池是门将的 technical（reflexes / handling / aerial）+ physical + mental。

SQL 用展平列过滤，条件写成 `floor(passing) BETWEEN 10 AND 12`（或写入时额外存整数列）：

```sql
-- transfer_market_sale 增加展平列（外场 + 门将共用一张表，缺的为 NULL）
pace, strength, finishing, passing, dribbling, defending,
positioning, composure, reflexes, handling, aerial  numeric(4,2)
```

> 已对照 `player.entity.ts`：外场非定位球技能共 8 项，门将 7 项，上面 11 列正好覆盖。

### 4.4 年龄分段：潜力 vs 能力（D12、D13）

年龄先做硬过滤：**±1 岁**（按 `age_days` 算，即 ±77 天）。然后按目标球员年龄决定看什么。
潜力用 0–20 的 `potentialLevel`，容差按**档数**：

| 年龄段 | 主要看 | 技能档宽 | 潜力容差 |
|---|---|---|---|
| **17–18 岁** | **潜力** | 放宽到 **5 档**（`[b − 2, b + 2]`） | **同档或 ±1 档** |
| **19–22 岁** | **偏潜力** | 3 档 | **±1 档** |
| **23–27 岁** | **偏能力** | 3 档 | **±2 档** |
| **28 岁以上** | **能力** | 3 档 | **不看潜力** |

理由：年轻球员身价主要来自「能长成什么样」；19–22 岁还在成长，潜力仍是主要因素；23–27 岁接近巅峰，现有能力更重要；28 岁以上买的就是现在的能力。

> 档宽和潜力容差是初始值，放在 `transfer-compare.constants.ts`，上线后按成交量调。
> 按方案 C，12–13 档约占四成，±1 档已经能覆盖大部分同类球员；16 档以上稀少（约 7%），样本不足时靠 4.6 放宽。

### 4.5 排序

满足上面所有条件的候选，按距离从小到大排序，取前 `K = 10`：

```
d = |ageDays − ageDays₀| / 77
  + Σ(4 项) |skill − skill₀| / 4
  + wPot · |potentialLevel − potentialLevel₀|    // 单位：档；wPot：17–18 岁 1.0，19–22 岁 0.7，23–27 岁 0.4，28+ 0
  + 0.3 · specialtyMismatch                       // 核心特长不同 = 1；同特长不同档 = 0.5
```

特长只影响排序，不做硬过滤。

### 4.6 样本不足时放宽

先严后松，凑够 `N_MIN = 5` 条就停。潜力容差按档数，顺序为 17–18 / 19–22 / 23–27 岁：

| 层 | 技能档宽 | 年龄 | 潜力容差 | 时间窗口 |
|---|---|---|---|---|
| L0 | 标准（3 档；17–18 岁 5 档） | ±1 岁 | ±1 / ±1 / ±2 | 42 天 |
| L1 | 同上 | ±1 岁 | ±1 / ±1 / ±2 | 1 赛季（77 天） |
| L2 | +2 档（5 档；17–18 岁 7 档） | ±1.5 岁 | ±2 / ±2 / ±3 | 1 赛季 |
| L3 | 只匹配最高 **3** 项技能 | ±2 岁 | ±3 / ±3 / ±4 | 2 赛季 |

- 先放宽时间，再放宽技能，因为同类球员的价格比「近期」更重要。
- 返回实际命中的层级 `level`，UI 据此显示「条件已放宽」。
- L3 仍不足 3 条 → `confidence = 'none'`，不给统计值，只列已有的几条。

### 4.7 统计

在最终样本上计算，权重 `w = timeDecay × approxFactor × flagFactor`：

- `timeDecay = 0.5 ^ (ageOfSaleDays / H)`，半衰期 `H = 21` 游戏日。
- `approxFactor = approximate ? 0.5 : 1`；`flagFactor` 见 5.2。
- 输出：加权中位数、加权 P25 / P75、算术平均、最小 / 最大、样本数。
- **不做能力修正**：技能已经按档匹配，样本本身足够接近，直接用原始成交价，玩家看到的列表和统计口径一致、好理解。

置信度：

| `confidence` | 条件 |
|---|---|
| `high` | L0 / L1 命中且样本 ≥ 8 |
| `medium` | 样本 ≥ 5 |
| `low` | 样本 3–4，或命中 L3 |
| `none` | 样本 < 3 |

---

## 5. 异常交易与风控

### 5.1 排除规则（写入时或定时任务标记 `excluded = true`）

- 买卖双方在 `W` 天内互相交易 ≥ 2 次（倒卖 / 刷钱嫌疑）。
- 买卖双方是同一经理的关联账号（若有账号关联信息；没有就先跳过）。
- 价格偏离同组中位数 > 5 倍或 < 1/5，且 `distinct_bidders = 1`。

### 5.2 标记（不排除，只降权 / 在 UI 打标）

| 位 | 含义 | 处理 |
|---|---|---|
| `FLAG_NO_COMPETITION` | `distinct_bidders = 1` | 权重 × 0.7，UI 标「无竞价」 |
| `FLAG_AT_START_PRICE` | `price == start_price` | 同上 |
| `FLAG_INJURED` | 成交时伤病 | 权重 × 0.5 |
| `FLAG_BUYOUT` | 一口价（预留） | 默认排除 |

---

## 6. 市场指数（P2）

衡量「整体行情是在涨还是在跌」：

```
index(day) = 加权中位数( price / expectedPrice(pwiNoForm, ageDays) )   // 最近 7 天
```

`expectedPrice` 先用全量样本对 `ln(price) ~ ln(pwiNoForm) + age + age²` 做一次回归（每天跑一次，系数存 Redis）。
展示为「本周转会价格较上月 +8%」。开发阶段样本不足时不显示。

---

## 7. API

### 7.1 查询可比成交

```
GET /transfer/compare?auctionId=<uuid>
GET /transfer/compare?playerId=<int>        // 仅限自己球队的球员
```

响应：

```jsonc
{
  "target": {
    "ageYears": 21, "ageDays": 30,
    "ageGroup": "developing",           // youth(17–18) | developing(19–22) | prime(23–27) | veteran(28+)
    "potentialLevel": 14,
    "topSkills": [                       // 目标球员的最高 4 项和检索区间
      { "key": "passing",   "level": 11, "range": [10, 12] },
      { "key": "dribbling", "level": 10, "range": [9, 11] },
      { "key": "composure", "level": 10, "range": [9, 11] },
      { "key": "pace",      "level": 9,  "range": [8, 10] }
    ]
  },
  "level": 1,
  "confidence": "medium",
  "window": { "gameDays": 56 },
  "stats": {                             // confidence = none 时为 null
    "median": 1250000, "p25": 1000000, "p75": 1550000,
    "mean": 1310000, "min": 820000, "max": 2100000,
    "sampleSize": 7
  },
  "sales": [
    {
      "id": "…",
      "playerId": 1234, "playerName": "李明",
      "seller": { "id": "…", "name": "上海海港" },
      "buyer":  { "id": "…", "name": "北京国安" },
      "price": 1200000,
      "gameDaysAgo": 3, "season": 4,
      "ageYears": 21, "ageDays": 12,
      "position": "CM",
      "potentialLevel": 13,
      "coreSpecialty": "PLAYMAKER", "coreSpecialtyTier": "SILVER",
      "similarity": 0.86,
      "flags": ["NO_COMPETITION"]
    }
  ]
}
```

- `target.topSkills` 下发，UI 可以写明「按传球 10–12、盘带 9–11 … 检索」，让玩家理解是怎么比的。
- **不下发**被卖球员**成交时的技能数值**（D5）。`playerId` 可跳转球员页，但球员页本身按现有规则决定显示什么。

### 7.2 市场指数（P2）

```
GET /transfer/market-index → { "positionGroup": { "GK": 1.04, … }, "overall": 1.08, "asOfGameDay": 2243 }
```

### 7.3 缓存与限流

- Redis key：`goalxi:tc:{positionGroup}:{ageYears}:{top4 技能 key+显示档}:{potentialLevel}:{dayBucket}`，TTL 10 分钟。
  桶要足够粗，让同一类球员命中同一份缓存；最后按目标球员精确算 `d` 和能力修正（便宜）。
- 有新成交写入时，按 `positionGroup` 删缓存（或者依赖 TTL，开发阶段先用 TTL）。
- 走现有 throttler，单用户 30 次/分钟。

---

## 8. 前端

| 位置 | 内容 |
|---|---|
| **挂牌弹窗**（卖家） | 起拍价输入框下：「类似球员近期成交：中位数 125 万（100–155 万，7 笔）」+ 展开列表。起拍价 > P75 × 1.5 时提示「可能流拍」 |
| **拍卖详情**（买家） | 「市场参考」卡片：统计值 + 可比列表（名字、卖家 → 买家、年龄、潜力、成交价、几天前）；当前价相对中位数的位置条（低于 / 接近 / 高于行情）；顶部一行写检索条件：「按 传球 10–12 · 盘带 9–11 · … · 21 岁 ±1 · 潜力 顶尖 ±1」 |
| **球员详情页**（自己的球员） | 「市场参考」入口，按需加载 |
| **转会市场列表** | P2：每行一个小标「≈ 行情 / 偏低 / 偏高」，避免列表页每行一个请求，需要批量接口 |

文案规则：
- `confidence = low` → 灰色并提示「样本少，仅供参考」。
- `level ≥ 2` → 提示「已放宽匹配条件」。
- `none` → 「近期没有类似球员成交」，不显示数字。
- 面板按年龄段标注：17–18 岁「主要按潜力匹配」，19–22 岁「偏重潜力」，23–27 岁「偏重能力」，28 岁以上「主要按能力匹配」。
- 潜力用 `PotentialLevelLabel` 显示，例如「顶尖 (12)」。

组件：`web/src/components/transfers/TransferComparePanel.tsx`，api client 加 `api.transfers.compare()`。
可以复用 `TransferHistoryPanel` 的列表样式。

---

## 9. 开发阶段：数据冷启动

`api/scripts/seed-market-sales.ts`：
- 随机抽现有球员生成 N 笔（默认 2000）`transfer_market_sale`，分布在最近 1 个赛季的游戏日里。
- 价格 = `expected(pwiNoForm, age) × lognormal(0, 0.25)`，再加一点按天的趋势，用来验证市场指数。
- 全部打上 `flags |= FLAG_SEED`；生产环境启动时**拒绝运行**这个脚本，查询在生产环境排除 seed 行。

这样 UI、放宽逻辑、统计都能在没有真实交易的情况下联调。

---

## 10. 分期

| 期 | 范围 | 验收 |
|---|---|---|
| **P0** | `transfer_market_sale` 表 + 迁移 + 结算事务内写快照 + `buildMarketSale` 单测 | 拍卖成交后多一行，字段正确；结算回滚时不写 |
| **P1** | `/transfer/compare` + 分层放宽 + 统计 + 缓存；seed 脚本；挂牌弹窗和拍卖详情的 `TransferComparePanel` | seed 数据下能看到列表和统计；样本不足时文案正确；响应不含被卖球员的属性 |
| **P2** | 风控排除 / 标记、时间衰减调参、市场指数、列表页行情小标（批量接口） | 刷钱交易不进样本；指数随 seed 趋势变化 |
| **P3** | 用真实数据校准档宽、潜力容差、年龄分段边界；可选「估价区间」辅助 | 回测：中位数和实际成交价的误差统计 |

---

## 10.1 实现状态

- **P0（2026-11-23，代码完成，待本地跑测试 / 迁移）**
  - 实体 `libs/database/src/entities/transfer-market-sale.entity.ts`，标记位 `MARKET_SALE_FLAGS`（含预留的 `BUYOUT`、开发数据用的 `SEED`）。
  - 迁移 `api/src/database/migrations/1789710000000-CreateTransferMarketSale.ts`：外键到 `transfer_transaction`（级联删除），`transfer_transaction_id` 唯一，`potential_level` 0–20 约束，4 个索引。
  - 纯函数 `buildMarketSale()`（`libs/database/src/services/transfer-market-sale.ts`），结算、回填、seed 共用。
  - `transfer.processor.ts` 第 8b 步：仅 `AUCTION_COMPLETE` 写快照，与结算同一事务。
  - 单测：`transfer-market-sale.spec.ts`；`transfer.processor.spec.ts` 新增 3 条（写入一行、一口价不写、回滚不写）。
  - 未做（留到 P1）：历史回填脚本、seed 脚本。

- **P1（2026-11-23，代码完成，待本地跑测试）**
  - 匹配逻辑纯函数 `libs/database/src/services/transfer-compare.ts`：`buildCompareTarget`、`saleMatches`、`compareDistance`、`runCompare`、`compareStats`（加权分位数 + 时间衰减 + 标记降权）；单测 `transfer-compare.spec.ts`。
  - 接口 `GET /transfer/compare?auctionId=|playerId=`：`api/src/api/transfer/transfer-compare.service.ts`；只取在售拍卖或本队球员；一次查出最宽窗口（1 赛季、±2 岁）的候选，再在内存里逐层放宽；生产环境排除 seed 行。
  - 前端 `TransferComparePanel`（拍卖详情侧栏，技能网格下方）、`api.transfers.compare`、`transfers.compare` 中英文文案。
  - seed 脚本 `pnpm --filter goalxi-api market:seed [-- --count N --clear]`：按潜力、能力、年龄定价，±25% 对数正态噪声、整季约 +8% 趋势；每行一条占位 `transfer_transaction` 满足外键。
  - 已接入：拍卖详情侧栏；挂牌弹窗（球员页 `ListPlayerModal`，起拍价 > P75 × 1.5 时提示可能流拍）；球员详情页侧栏（在售拍卖对所有人显示，否则只对本队球员显示）。
  - 未做：Redis 缓存（§7.3，先靠单次查询）、历史回填脚本、转会列表的行情小标（P2）。

- **P2（2026-11-23，代码完成，待本地跑测试）**
  - 风控 §5.1：结算写快照时查近 28 天同一对俱乐部的成交（双向），已有 ≥ 2 笔则 `excluded = true`（保留行）；比较时剔除无竞价且偏离候选中位数 5 倍以上的成交（`dropPriceOutliers`）。同 IP / 关联账号规则未做（没有账号关联数据）。
  - 降权 §5.2：已在 P1 的 `saleWeight` 里（无竞价 / 起拍价成交 ×0.7，伤病 ×0.5）。
  - 市场指数 §6（简化版）：不做回归，按「位置组 × 年龄段 × 潜力档 × 能力档」分桶，最近 7 天成交价 ÷ 之前 28 天同桶中位数，取中位数；样本 < 10 不显示。`GET /transfer/market-index`，进程内缓存 10 分钟。
  - 列表行情小标：`GET /transfer/market-tags` 一次返回所有在售拍卖的 低于 / 接近 / 高于行情；转会列表卡片价格下方显示，列表顶部显示「本周转会价格较前四周 +x%」。

- **缓存（2026-11-23）**：走全局 `CACHE_MANAGER`（Redis，`modules-set.ts` 注册），key 前缀 `tc:v1:`，读写失败只记 debug 日志、照常计算。
  - `compare`：鉴权之后按目标签名（球员 id + 年龄 + 最高 4 项显示档 + 潜力档 + 特长 + 游戏日 的哈希）缓存整个响应，60 秒。
  - `market-tags`：只缓存每个目标的统计值（中位数 / P25 / P75 / 置信度），60 秒；行情标签每次用实时 `currentPrice` 现算，出价后立刻生效。只有缓存未命中时才查成交池。
  - `market-index`：按游戏日缓存 10 分钟（原来的进程内缓存去掉，多实例共享）。
  - 不做主动失效：新成交最多 60 秒 / 10 分钟后反映出来。

## 11. 待定问题

已决：显示名字和买卖双方（D9）；潜力可见（D10）；技能按显示整数分档（D11）；年龄 4 段（D12）；潜力用 0–20 档、按档数容差（D13）。

已决（2026-11-23）：
- **技能取整**：统一向下取整。`SkillBar` 本来就是 `Math.floor`；转会列表卡片 `TransferPlayerCard` 原来输出原始小数，已改为向下取整。
- **青训球员**：青训球员在 `youth_player` 表，提拔后才进 `player`，拍卖只针对 `player`，所以不会进入比较。若以后两表合并，需在挂牌和比较里补 `isYouth` 检查。
- **时间窗口和半衰期**：放宽为 L0 42 天 / L1、L2 1 赛季 / L3 2 赛季，半衰期 21 天（`COMPARE_MAX_WINDOW_DAYS` = 154）。

待定：
1. **一口价恢复后**：是否单独展示「一口价成交」，还是和拍卖混在一起降权。恢复一口价时再定。
