# 青训系统开发计划（v0.1）

> 配套文档：[青训系统设计蓝图 v0.5](../youth-academy-blueprint.md) 已定稿 D1-D20。
> 本文只解决一件事：**按什么顺序、动哪些文件、怎样才算做完**。
> 状态：草案，等待评审。评审通过前不写代码。

---

## 0. 范围与前置

### 0.1 本 episode 做什么

| 范围 | 内容 |
|---|---|
| 招募 | 球探抽卡产出 15-16 岁候选、试训观察点、签约（零工资） |
| 培养 | 3 个训练名额、1 名青训教练、每周四按位置权重随机抽一项、90 分钟才算满曝光 |
| 比赛 | 每周 1 场青训赛：预约其他玩家 / 入池匹配 / 陪练队兜底 |
| 特色 | 迷雾四渠道、准备度、学院评级、承诺、二次分成、招生大年、首秀标签 |
| 工程 | 新表 + 迁移、API、周四 tick、页面、feature flag |

### 0.2 明确不做

- 世界供给注入、BOT 退役/换人（D17）
- 青训联赛 / 积分榜 / 升降级 / 青训杯（D8）
- 试训营独立玩法（**本 episode 砍掉**，观察点直接并入球员档案）
- 疲劳、早熟晚熟、停滞检测、导师制、合作俱乐部、PvP 挖角、位置可塑性
- **成年队/青训队训练量提速**：已确认方向，但不在本 episode，见 §12

### 0.3 三个必须先解决的阻断项

| # | 阻断项 | 为什么必须先做 | 产出 |
|---|---|---|---|
| **P1** | 写 RFC 0002 并替换 `CLAUDE.md` 的 FROZEN 段 | 仓库规范目前写着“禁止开发青训、禁止修复已知粗糙处”。不先改规范，M0 的第一个提交就和规范冲突，后面的 agent 会把它当违规 | `docs/rfcs/0002-youth-academy-reactivation.md` + CLAUDE.md 段落替换（**替换，不是删除**：保留历史与已知坑） |
| **P2** | 决策：恢复 `YOUTH_COACH` 还是复用现有教练 | 迁移 `1724000000000` 已把 PG enum 值删掉。恢复要三件套一起做（enum + 训练助手 + 校验/分配），漏一件就写库报错 | 结论写进 RFC 0002；若恢复，M0 加一条 `ALTER TYPE ... ADD VALUE`（与删除迁移对称） |
| **P3** | 冻结期遗留的守护测试怎么处理 | `orchestrator/src/processors/youth-freeze-notice.spec.ts` 断言“青训是冻的”。功能一开，它会红，而它红得有理——不能直接删掉糊过去 | **已完成（2026-11-17）**：删除旧 spec，新增 `youth-activation.spec.ts`，9 条断言分成三组——契约（CLAUDE.md ACTIVE / RFC D1-D22 / 两份文档在盘）、冻结期仍该保留的不变量（无 youth-structure 生成器、赛程只发成年队、无 `/youth/*` 路由复活、`youth_league` 无写入）、成年路径未被动（球探页、player 的 5 个 youth 列）。flag 关闭时的双断言留给 M0 的 feature-flag 测试 |

> P1-P3 没完成，M0 不开工。它们合计约 0.5 周，且全是文档与测试，不碰业务代码。

---

## 1. 决策快照（实现时按这张表写，不再讨论）

| # | 决定 | 实现常量位置 |
|---|---|---|
| D2 | 只有玩家球队有学院 | `team_academy` 只给 `team.userId != null` 的行建记录 |
| D5 | 恢复 1 名青训教练 | `StaffRole.YOUTH_COACH`（P2 决议） |
| D6/D7 | 无晋升闸门，直接晋级 | 复用 `PlayerService.promote` 的“翻 `is_youth=false` + `reveal_level=0`” |
| D8 | 每周 1 场，预约或入池 | §5 比赛链路 |
| D9 | 成长上限 = 同年龄成年队的 95% | `min(30 × youthAgeFactor × quality × exposure, 0.95 × adultTp)` |
| D12 | 青年零工资、零解约费（2026-11-17 修订） | `YOUTH_FLAT_WAGE = 0` / `YOUTH_RELEASE_FEE = 0` |
| D13 | 3 个训练名额，1 名教练 | `YOUTH_SLOT_COUNT = 3` |
| D14 | 训练项目按本周比赛位置随机 | 权重表 `YOUTH_POSITION_WEIGHTS` |
| D15 | 曝光 = 分钟/90 | `exposure = min(1, minutes / 90)` |
| D17 | 不注入、BOT 不换人 | 无代码，只有“不要写” |
| D18 | 名单 ≥16 | `academy.capacity` 下限 16 |
| D19 | 只收 15-16 岁；17 岁 0 天起可晋升；满 19 岁未晋升即离队（2026-11-23 修订，原为满 17 清理） | 清理任务在周四 tick，提交后发 `YOUTH_RETIRED` 通知 |
| D23 | 青训分析师：观察点 = 1 + 分析师等级（2026-11-23） | 见 §16.2 |
| D16/D20 | 无位置可塑性、无试训营 | 不建表、不做页面 |
| N12 | **A：维持 3 个名额** | 接受“13 人待命”，毕业≈入学潜力 |

---

## 2. 数据模型

### 2.1 新表：`team_academy`

```ts
@Entity('team_academy')
@Index(['teamId'], { unique: true })
class TeamAcademyEntity extends AbstractEntity {
  teamId: string;                 // FK -> team.id, ON DELETE CASCADE
  rating: number;                 // 学院评级 1-5（★）
  capacity: number;               // 默认 16，评级放宽到 16/18/20
  coachStaffId: string | null;    // FK -> staff.id，一名青训教练
  foundedWeek: number;            // 建院时的赛季周
  seasonIntakeBonus: number;      // 招生大年标记（5%/赛季）
}
```

**不新表的部分**：训练名额、每周抽项结果、TP 结算都写进 `youth_training_log`（2.2），**不挂在 player 上**——player 行已经够宽，且历史需要留档。

### 2.2 新表：`youth_training_log`

```ts
@Entity('youth_training_log')
@Index(['playerId', 'season', 'week'])
class YouthTrainingLogEntity extends AbstractEntity {
  playerId: number;               // 整数：youth_player.id（原为 player.id）
  teamId: string;
  season: number;
  week: number;
  slotIndex: number | null;       // null = 未进名额（0 TP）
  skillKey: string | null;        // 本周抽中的技能
  exposureMinutes: number;        // 本周青训赛出场分钟
  tpGranted: number;              // 实数，用于审计
  breakdown: object;              // { base, ageFactor, quality, exposure, cap }
}
```

为什么不直接改 `current_skills` 就完事：抽中哪项、给了多少 TP、被上限砍了多少，是调试与玩家申诉的唯一依据；没有 breakdown，任何“为什么他没长”的问题都只能猜。

### 2.3 新表：`youth_offer`（招生候选）

```ts
@Entity('youth_offer')
class YouthOfferEntity extends AbstractEntity {
  teamId: string;
  playerId: number;               // 候选本身已落 youth_player（academy_id = null）
  ageWeeks: number;               // 15 或 16 岁
  expiresAt: Date;                // 本周末
  status: 'open' | 'signed' | 'declined';
}
```

复用候选行而不是复制一份快照：候选一旦生成就要能被观察点揭示，重复存两份会漂。

> **2026-11-18 修订**：候选与青训球员现在都住在 `youth_player`（`academy_id = null` 即未签约候选），不再落 `player`。`youth_offer.player_id` 与 `youth_training_log.player_id` 都是 `integer`，指向 `youth_player.id`；细节见 §14.1 与 `api/src/database/migrations/README.md` 第 21 条。

### 2.4 改动既有表

| 表 | 改动 | 理由 |
|---|---|---|
| `match` | `league_id` 改 nullable；新增 `is_youth boolean default false` | 青训赛没有联赛；`league_id` 现在是 NOT NULL + FK（见 §3 迁移） |
| `match` | 新增 `youth_kind varchar(16) null`（`academy` / `sparring`） | 区分“玩家对玩家”与“陪练队”，陪练场不计战绩 |
| `player` | ~~无结构改动~~（已被 `1789630000000-SplitYouthPlayers` 取代） | 青训行已迁到 `youth_player`；`is_youth` / `reveal_level` / `revealed_skills` / `youth_league_id` 保留但不再写入 |
| `staff` | 可能恢复 enum 值 | 取决于 P2 |
| `team` | 无改动 | 学院信息全在新表 |

> `youth_league_id` 保留但**永远写 null**。设计文档与代码注释都写清楚，避免下一个人以为它该有值。

---

## 3. 迁移清单

编号沿用现有 `17xxxxxxxxxx` 时间戳（当前最新 `1789400000000`），新迁移从 `1789500000000` 起。

| # | 迁移 | 内容 | down 要点 |
|---|---|---|---|
| **T1** | `1789500000000-AddTeamAcademy` | 建 `team_academy` + 唯一索引 `team_id`；只回填 `team.user_id IS NOT NULL` 的队 | `DROP TABLE` |
| **T2** | `1789510000000-AddYouthTrainingLog` | 建 `youth_training_log` + `(player_id, season, week)` 索引 | `DROP TABLE` |
| **T3** | `1789520000000-AddYouthOffer` | 建 `youth_offer` + `(team_id, status)` 索引 | `DROP TABLE` |
| **T4** | `1789530000000-MakeMatchLeagueNullable` | `ALTER COLUMN league_id DROP NOT NULL`；**不动 FK**（null 值天然不校验） | 回滚前必须先删 `is_youth=true` 的行，否则 set NOT NULL 会失败——down 里显式删除并记日志 |
| **T5** | `1789540000000-AddMatchYouthFlags` | `is_youth` / `youth_kind` 两列 + `(is_youth, season, week)` 索引 | `DROP COLUMN` |
| **T6** | `1789550000000-RestoreYouthCoachRole`（条件） | `ALTER TYPE staff_role_enum ADD VALUE 'YOUTH_COACH'`；PG 里 `ADD VALUE` 不能在事务块内与使用同事务，迁移要单独提交 | 反向无 `DROP VALUE`（PG 不支持），只能留值不建角色——down 里注释说明 |

**T4 是唯一有数据风险的改动**。守护测试：扫描 `match` 的所有查询，凡是不带 `leagueId` 过滤的，必须显式带 `is_youth = false` 或 `type` 过滤，否则青训赛会混进联赛积分/赛程统计。

校验脚本（M0 验收用）：

```sql
-- 必须为 0：青训赛出现在联赛积分计算里
SELECT count(*) FROM match m
JOIN league_standing s ON s.league_id = m.league_id
WHERE m.is_youth = true;
```

---

## 4. 常量与纯函数放哪

| 内容 | 位置 | 说明 |
|---|---|---|
| `YOUTH_SLOT_COUNT = 3` | `libs/database/src/constants/youth-keys.constants.ts` | 与 `PROMOTION_REVEAL_THRESHOLD` 同文件；后者在 D6 之后不再用于拦截，但常量保留 |
| `YOUTH_FLAT_WAGE = 0` / `YOUTH_RELEASE_FEE = 0` / `PRE_CONTRACT_WAGE = 1500` | 同上 | 零值也走常量，避免服务里硬编码 0 |
| `YOUTH_AGE_FACTOR`（14:0.70 … 19:0.75） | `libs/database/src/services/youth-academy.ts`（新） | 纯函数模块，无 Nest 依赖 |
| `YOUTH_POSITION_WEIGHTS`（7 组，每组和为 1） | 同上 | 权重表是内部数据，**不得**出现在任何玩家可见文案 |
| `rollTrainingSkill(position, weights, random)` | 同上 | 纯函数，可种子化测试 |
| `computeYouthTp(...)` | 同上 | 返回 `{ tp, breakdown }`，与 `youth_training_log.breakdown` 同构 |
| `advancePurge(foundAt, week)` | 同上 | 判断是否满 17 岁该清理 |

现有 `libs/database/src/services/youth-progression.ts` 里的 `applyWeeklyGrowth` / `pickNextRevealSkills` **不复用**：前者是“每项技能都涨”，与本设计的“单项集中”冲突；后者的 50/50 揭示节奏要按 §4.7 的四渠道重写。文件保留（历史 + 未来参考），但新代码不 import 它——M1 加一条 lint 规则或在文件头写清楚，防止有人图省事接回去。

---

## 5. 比赛链路（每周 1 场）

### 5.1 三种对手，一条记录

| 对手来源 | 触发 | `match` 行 | 曝光 |
|---|---|---|---|
| 玩家预约 | 一方发起，另一方接受 | `type='friendly'`, `is_youth=true`, `league_id=null`, `youth_kind='academy'` | ×1.0 |
| 入池匹配 | 周三 12:00 前报名，系统按评级配对 | 同上 | ×1.0 |
| 陪练队 | 前两者都没有时的兜底 | 同上，`youth_kind='sparring'` | ×0.8，不计战绩 |

双方 `team_id` 用**俱乐部自己的 team 行**（不是新造青年队行）——这是 RFC 0001 “青年是 player 的一种状态”的直接延续，也免掉了 `youth_team` 复活。阵容由各自的 16 人学院名单里选 11 人。

> 陪练队是**系统临时拼的虚拟阵容**，不是 BOT 球队。BOT 全程不参与青训（D2/D17），陪练队只在比赛行里存在，不写任何 BOT 数据。

### 5.2 时间轴（UTC）

```
周一    学院页开放本周操作（名额 / 阵容 / 预约）
周三 12:00  入池报名截止，系统配对
周三 20:00  青训赛开赛（固定，N2）
周三 21:30  比赛结算 → 回写 youth_training_log.exposureMinutes
周四 00:00  weekly-settlement 触发 → 训练结 TP → 满 17 岁清理
```

顺序不能反：**曝光必须先于训练**，否则周四算 TP 时读不到本周分钟。这是最容易写错的一处，M1 要有一条集成测试钉住这个顺序。

### 5.3 引擎：不碰 `MatchEngine`

新增 `engine/src/engine/youth-match.engine.ts`，只输出比分与进球者，不算战术、不算体能、不算伤停：

```
λ_home = 1.35, λ_away = 1.10, 方差 = 1 + 0.35 × N（N = 双方首发总能力差 / 10）
进球分配：按首发 11 人的位置权重抽人，射手记 match_event
```

复用点：`engine/src/engine/convex-regression.spec.ts` 的分布校验方法，拿来验证青训比分不出现 12-0 这类离群值。M1 直接加一组用例，不新写测试框架。

### 5.4 幂等与防刷

- 唯一约束：`(team_id, season, week)` 上“每队每周最多一场青训赛”，用部分索引 `WHERE is_youth`。
- 预约被放鸽子 → 当周禁预约（唯一惩罚），自动降级为陪练队，不至于整周零曝光。
- 陪练场占比 >70% 时给 UI 提示，**不加额外惩罚**（不加机制，先观察）。

---

## 6. 周四 tick：训练结算与清理

### 6.1 接进现有周结算

`orchestrator/src/scheduler/weekly-settlement.service.ts` 现在并行 enqueue 4 个 job（`training` / `condition` / `construction` / `fan`）。青训作为**第 5 个**加进去，jobId `youth-academy:${season}:${week}`，与其余四个一样“一队一次、批量 drain”。

不新建 cron：多一个 cron 就多一处时区、锁、幂等的坑，而青训本来就跟训练同一时刻。

### 6.2 结算顺序（一个事务内，按队处理）

```
for each academy in team_academy (只玩家队):
  1. 读本周 youth_training_log 的 exposureMinutes（周三 21:30 已写）
  2. 对 3 个名额：
       skill = log.skillKey（周三已抽）
       tp = min(30 × ageFactor × quality × exposure, 0.95 × adultTp)
       把 tp 折成技能点，调 getSkillUpgradeCost 累加
  3. 写回 player.current_skills + log.tpGranted + breakdown
  4. 满 17 岁（15 岁入队 + 2 赛季）→ 未晋升则清理：team_id = null, is_youth 保持 true？
     见 6.3
```

### 6.3 满 17 岁清理的三个细节

1. **顺序**：先处理玩家已点晋升的（走 `promote`），再清理剩下的，避免把刚点晋升的人清掉。
2. **去向**：转自由市场（N13 建议）。具体做法是 `team_id = null`、`is_youth = true` 保留，由系统在下一个转会窗挂牌；不进 BOT（D17）。
3. **名额释放**：清理必须同时把该球员从 3 个名额里摘掉，否则下周名额会被幽灵占用。

### 6.4 上限怎么算

`0.95 × adultTp` 里的 `adultTp` 要和成年队训练用同一套公式（`training-calculator.ts` 的 `(1 - staminaIntensity) × 0.5 × coachBonus × BASE × ageFactor × exposure`）。M0 先把这段抽成可复用纯函数 `computeAdultTpForAge(age, ...)`，否则青训会自己抄一遍，两边漂移。

> 抄一遍的后果不是“差一点”，而是上限锚点错了以后，18-19 岁会出现成长断崖（青训给得比成年队还高，一晋升就掉下来）。

---

## 7. API 面

新模块 `api/src/api/academy/`，全部 `@UseGuards(JwtAuthGuard)`，身份只从 JWT 取，**不接受 body 传 teamId**（照抄 onboarding 修掉的那个洞的教训）。

| 方法 | 路径 | 说明 | 校验 |
|---|---|---|---|
| GET | `/academy` | 学院概览：评级、容量、教练、本周状态；未开启时 `academy: null` | 有 team |
| POST | `/academy/found` | 开启学院：建行 + 生成 11 名 15-16 岁初始学员（能力与潜力普通） | 未开启过（幂等） |
| GET | `/academy/offers` | 本周招生候选（含观察点进度） | — |
| POST | `/academy/offers/refresh` | 抽卡，3 次/周 | 复用 `WEEKLY_DRAW_CAP` |
| POST | `/academy/offers/:id/sign` | 签约：0 工资，占名额 | 15-16 岁、容量、未过期 |
| POST | `/academy/offers/:id/decline` | 放弃 | — |
| GET | `/academy/players` | 名单（含迷雾区间、准备度） | 按队过滤 |
| PUT | `/academy/slots` | 设置 3 个名额（顺序即 slotIndex） | 恰好 ≤3、必须在册 |
| GET | `/academy/players/:id` | 球员档案：揭示进度、本周抽项、TP 历史 | 归属校验 |
| POST | `/academy/players/:id/promote` | 晋升一线队（无闸门） | 15-16 岁、在册 |
| POST | `/academy/players/:id/release` | 解约（0 费用，D12 修订） | 在册 |
| GET | `/academy/matches` | 本周与历史青训赛 | — |
| POST | `/academy/invites` | 预约某队 | 对方有学院 |
| POST | `/academy/invites/:id/accept` | 接受 | 本周无赛 |
| POST | `/academy/pool/join` | 入池 | 周三 12:00 前 |
| PUT | `/academy/matches/:id/lineup` | 提交首发 11 人 | 在册、非伤停 |

约定：所有写接口返回变更后的完整快照（前端不做乐观拼装），错误用现有 `GlobalExceptionFilter` 的结构。

**晋升复用**：`PlayerService.promote` 的方法体还在（路由在 WAVE B1 被删），M1 直接接回来，删掉 5/10 揭示阈值判断（D6），保留 `reveal_level=0` 重置。

---

## 8. 前端

| 路由 | 页面 | 核心内容 |
|---|---|---|
| `/[locale]/academy` | 学院首页 | 评级/容量/教练；3 个名额卡；本周比赛状态；下周操作清单 |
| `/[locale]/academy/players` | 名单 | 16 人列表，迷雾区间、年龄倒计时、准备度；默认按“本周是否在练 + 年龄倒计时”排 |
| `/[locale]/academy/players/[id]` | 档案 | 四层揭示进度、本周抽中项、TP 曲线、晋升/解约 |
| `/[locale]/academy/matches` | 比赛 | 本周对手、阵容、上周比分与出场分钟 |
| `/[locale]/academy/signings` | 招生 | 本周候选卡、观察点按钮、签约确认 |

i18n：`web/messages/{zh,en}.json` 里现有的 `youth.*` 是冻结期遗留（含 `scouts.refreshCapReached` 等旧键），M1 **整块重写**而不是逐键修补，避免出现“界面上说 3/3，后端其实是 3 次上限”这类文案-实现漂移。

泄漏审计（每次 PR 过一遍）：
- 列表默认不按 OVR 排序（D12 的工资不再泄漏能力，排序也不能泄漏）；
- 不显示 PA 数字，只显示区间；
- 不出现“命中率”“权重”“系数”任何字样；
- 准备度是百分比 + 一句自然语言理由，不是公式。

---

## 9. 里程碑

### M0 基座（1.5 周）

| 任务 | 文件 | 验收 |
|---|---|---|
| M0-1 RFC 0002 | `docs/rfcs/0002-youth-academy-reactivation.md` | ✅ 覆盖 D2/D5/D6/D7/D17/D19 与 P2 结论 |
| M0-2 替换 FROZEN 段 | `CLAUDE.md` | ✅ 改为 “Youth Academy (ACTIVE — RFC 0002)”，历史坑改称 Historical pitfalls |
| M0-3 冻结测试改造 | `orchestrator/src/processors/youth-activation.spec.ts` | ✅ 9 断言 3 组（契约 / 冻结期不变量 / 成年路径）；旧 `youth-freeze-notice.spec.ts` 删除 |
| M0-4 迁移 T1-T6 | `api/src/database/migrations/` | ✅ 真实 PG 上 `up` → `down`×6 → `up` 全通过；T4 down 有保护 |
| M0-5 `team_academy` 回填 | 同一迁移 | ✅ 开发库实测 3 支玩家队 = 3 行，BOT 0 行 |
| M0-6 feature flag | `libs/database/src/constants/youth-feature.ts` | ✅ `YOUTH_ENABLED` 默认关；M0 不接任何读写，关=冻结期行为 |
| M0-7 抽 `computeAdultTpForAge` | `libs/database/src/services/adult-training-tp.ts` | ✅ 不动成年结算，用“漂移锁”测试把 `calculateSpecializedTrainingPoints(age,0,2,1)` 钉到同一年龄池 |
| M0-8 守护测试 | `api/src/senior-match-scope.guard.spec.ts` | ✅ 扫描 api+orchestrator 全部 match 查询；9 处成年查询补 `isYouth: false` |

**M0 状态（2026-11-17 收尾，已验证）**

- 计划写的是 T1-T5，实际落了 **T1-T6**：恢复 `YOUTH_COACH`（D5）必须单独一条迁移，PG 的 `ALTER TYPE … ADD VALUE` 不能和用到该值的语句同事务。
- **真库验证暴露了一个 tsc 和单测都抓不到的错误**：`player.id` 是 `integer`（`PlayerEntity` 用 `@PrimaryGeneratedColumn('increment', { type: 'int' })`），初版把 `youth_training_log.player_id` / `youth_offer.player_id` 写成 `uuid`，`CREATE TABLE` 直接报 `foreign key constraint "FK_youth_training_log_player_id" cannot be implemented`。已改为 `integer` 并重跑整套 up/down。**凡是新建表引用 `player`，外键列必须是 `integer` 而不是 `uuid`。**
- T6 的 `down()` 故意 no-op，所以回滚后 `staff_role_enum` 里的 `youth_coach` 仍会留在库中；重跑 `up` 依赖 `ADD VALUE IF NOT EXISTS` 幂等。
- 三个新实体必须同时登记进 `api/src/database/data-source.ts` 和 `api/src/database/typeorm-config.service.ts` 的 `entities` 数组 —— 启动期的 glob 只覆盖 `api/src`，`libs/database` 的实体不会被自动发现。

### M1 最小闭环（3 周）

招生 → 签约 → 名额 → 每周一场 → 训练结算 → 晋升 → 首秀标签。

| 任务 | 状态 | 落点 |
|---|---|---|
| M1-1 纯函数：`rollTrainingSkill` / `computeYouthTp` / `advancePurge` | ✅ | `libs/database/src/services/youth-academy.ts` + 31 条种子化单测 |
| M1-2 周四 tick 接进 weekly-settlement | ✅ | `orchestrator/src/youth.module.ts`（队列 `youth-settlement`，weekly-settlement 第 5 个 job） |
| M1-3 青训赛创建与结算 | ✅ | `orchestrator/src/processors/youth.processor.ts`（一队一周一场，陪练场 `BOT_ACADEMY_STRENGTH = 45` 兜底） |
| M1-4 轻量比分引擎 | ✅ | `simulateYouthMatch`（λ 1.35 / 1.10，4000 场分布测试） |
| M1-5 API 端点 | ✅ 15 个 | `api/src/api/academy/academy.{controller,service}.ts`（含 4 个招生端点） |
| M1-6 前端页面 | ✅ 4 页 | `/academy`、`/academy/signings`、`/academy/players/[id]`、`/academy/fixtures` |
| M1-8 显式开启学院 | ✅ | `POST /academy/found`：`academy.service.found` 建行并按 `STARTER_SQUAD_LAYOUT`（GK/CB×2/LB/RB/DM/CM×2/AM/ST×2）生成 11 名低均值初始学员；旧自动建行路径删除，`overview` 未开启时返回 `academy: null` |
| M1-7 promote 复活（无闸门） | ✅ | `academy.service.ts` `promote()`：`is_youth=false`、`reveal_level=0`、`currentWage ≥ 2000` |

**M1 验收（可玩性门槛）**：一个 L4 玩家，从零到首秀，全程每周只需 1 个动作，总操作时间 <10 分钟。

### M2 深度（2.5 周）

| 任务 | 状态 | 落点 |
|---|---|---|
| M2-1 迷雾模型 | ✅ | `libs/database/src/services/youth-fog.ts`（`applyTrainingFog` / `applyFullMatchFog` / `revealSkill` / `pickFogTarget`）+ 9 条单测 |
| M2-2 训练与出场揭示 | ✅ | `orchestrator/src/processors/youth.processor.ts`：命中技能 3 次 +1、打满一场计入 mental 每 3 场 +1、写回 `youthFog` / `revealedSkills` / `revealLevel` |
| M2-3 观察点预算 | ✅ | 迁移 `1789590000000`（`team_academy.obs_week` / `obs_points`）+ `academy.service.observe`（体测 1 点、录像 2 点）；每周刷新、全学院共享 |
| M2-4 青年教练指派 | ✅ | `POST/DELETE /academy/coach` + `overview.availableCoaches`；`staffs.service.hire` 的「role already filled」天然落实 D13（一队一名） |
| M2-5 首秀标签 | ✅ | `api/src/api/match/match-completion.service.ts` `markAcademyDebuts`：首次成年出场写 `academy_debut_day`、球迷情绪 +3、日志；幂等靠 `academy_debut_day IS NULL` |
| M2-6 前端接线 | ✅ | 球员详情页情报采集卡（体测/录像 + 剩余点数）、总览页教练指派/解除、招生卡潜力未知态 |

**验收**：玩家能说出“我为什么把这 3 个放进名额”和“我为什么还不知道他的潜力”。

### M3 meta（2 周）

| 任务 | 状态 | 落点 |
|---|---|---|
| M3-1 学院评级重算 | ✅ | 迁移 `1789600000000` 的 `rating_points` + `1789610000000` 的 `last_rolled_season`；纯函数 `libs/database/src/services/youth-meta.ts` 的 `evaluateAcademyRating`；赛季首周在 `orchestrator/src/services/academy-season.service.ts` 结算：提拔 ×20 / 首发 ×1 / 青训胜 ×5 / 违约 −10，单季封顶 ±100 点（±1 星），容量随星数 16/18/20 |
| M3-2 承诺 | ✅ | 表 `youth_promise`（一球员最多一条 open，partial unique index）；`POST /academy/players/:id/promise`、`DELETE /academy/promises/:id`；出场承诺由 `youth.processor` 每周按首发推进，赛季末未兑现记 `season_breaches` 并影响评级 |
| M3-3 二次分成 | ✅ | `player.sell_on_team_id / sell_on_pct / sell_on_expires_season`；`promote` 时挂 15% / 3 赛季；`orchestrator/src/processors/transfer.processor.ts` 在改 `teamId` 之前结算，卖方扣、条款球队收，各记一条流水，随后清空条款列 |
| M3-4 招生大年 | ✅ | `rollIntakeBoom()` 5%/队/赛季写入 `team_academy.season_intake_bonus`；`academy.service.generateIntake` 额外补 2-3 名 PA ≥ 75 的候选；总览页徽章 + 招生页横幅 |
| M3-5 周报 | ✅ | `api/src/api/academy/academy-report.service.ts`：周六 09:00 站内信，双语模板 `buildAcademyWeeklyReport`，`dedupeKey = academy-report:{teamId}:{season}-{week}`，无内容不发 |
| M3-6 名人堂 | ✅ | 表 `academy_hall_of_fame` + `GET /academy/hall-of-fame`；晋升时入榜，球员后续出场/进球由 `transfer.processor` 回填 |

**偏差记录**：蓝图 §6.7 设想“退役后入名人堂”，但本仓库没有退役流程（`grep retire` 只有注释），所以 M3 改为**晋升即入榜**，`player_id` 允许为空（球员行被删后保留姓名快照）。同赛季提拔数也直接进评级。

**验收**：第二赛季的招生决策与第一赛季不同。

---

## 10. 测试策略

| 层 | 内容 |
|---|---|
| 单测 | 纯函数（权重、TP、清理、准备度）；`getSkillUpgradeCost` 边界 |
| 集成 | 迁移 up/down；周四 tick 顺序；一队一周一场 |
| 引擎 | 青训比分分布（复用 `convex-regression.spec.ts` 的方法） |
| 守护 | 联赛/杯赛统计不含 `is_youth`；玩家文案不含权重/系数 |
| 手工 | 一个赛季 walkthrough：招生 → 名额 → 比赛 → 晋升 → 清理 |

---

## 11. 发布与回滚

- **默认关闭**：`youth.enabled = false`，所有新页面 404、所有新接口 403。
- **灰度**：`YOUTH_BETA_USER_IDS` 白名单，先放 5-10 个玩家。不做按联赛灰度——学院是“队”的属性，按联赛切会出现同联赛有人有学院有人没有的怪状态。
- **回滚**：关 flag 即可（数据留表，成年队零影响）。不回滚迁移：T4/T5 是加列与放宽约束，留着无害；真要回滚，先删 `is_youth=true` 再 `SET NOT NULL`。

---

## 12. 明确不在本 episode

| 项 | 原因 | 将来要动哪 |
|---|---|---|
| 成年队 + 青训队训练量提速 | 影响全部玩家，需要重标 `BASE_WEEKLY_TRAINING`、`getAgeTrainingFactor`、`getSkillUpgradeCost` 三者，单独 episode | `libs/database/src/constants/training.constants.ts` |
| 试训营 | 本 episode 砍掉；观察点并入档案 | 若恢复：新增 `academy_trial` 表 + 一个页面 |
| 世界供给注入 | D17 取消 | 无 |
| BOT 参与青训 | D2/D17 | 无 |

---

## 13. 工作量汇总

| 阶段 | 内容 | 工期 |
|---|---|---|
| P0 | RFC 0002 + 解冻 + 冻结测试改造 | 0.5 周 |
| M0 | 基座（迁移、flag、纯函数抽取、守护测试） | 1 周 |
| M1 | 最小闭环 | 3 周 |
| M2 | 深度 | 2.5 周 |
| M3 | meta | 2 周 |
| — | **合计** | **9 周**（含 20% 缓冲约 10.5 周） |

关键路径：**M0-7（抽成年队 TP 纯函数）→ M1-2（tick 顺序）→ M1-4（比分引擎）**。这三处任何一处返工都会吃掉缓冲，其余任务可以并行。

---

## 15. 2026-11-18 增量（青训 IA 重组 + 球探发掘，P0 已落地）

用户 m03010 要求「青训页面按成年队的结构重组，尽量借鉴成年队的 UI 设计」，并单独设计迷雾在球员卡上的呈现；m03070 把「招生」改成「球探发掘」。计划见 `docs/design/academy-ui-rework-plan.md`，本节记录落地结果。

### 15.1 路由与导航（四页）

| 路由 | 状态 | 说明 |
|---|---|---|
| `/academy` | 已移除（2026-11-18） | 仪表盘删除，改为 server-component redirect → `/academy/squad`。未建院 CTA 抽成 `AcademyFoundPanel`（每个青训页都渲染）；改名移到阵容页标题；名人堂前三移到阵容页右栏空态；赛季累计/待办/快捷入口不再展示 |
| `/academy/squad` | 新建 | 镜像 `teams/squad` 的两栏布局；2026-11-18 按成年队 `SquadPlayerRow` / `PlayerIdentity` 重做（96px 头像、`MetaCell` 三格 = 年龄 / 综合 / 潜力、4 列分类技能网格），体能 / 状态 / 经验 / 周薪**不显示**（青训没有这些字段） |
| `/academy/squad/[id]` | 新建 | 球员档案，由 `/academy/players/[id]` 迁移 |
| `/academy/matches` | 新建 | 由 `/academy/fixtures` 更名，补比赛历史比分 |
| `/academy/staff` | 新建 | 青训教练 + 球探两个岗位，1-3 级，含解雇确认；球探卡底部左侧是 📞 图标按钮（`AppIcon name="call"`，显示剩余次数在详情行），点一次 `POST /academy/scouting/call`，新候选立刻弹出打字机 `ScoutPitchDialog`（拒绝 / 同意）。候选列表已取消（用户 m04400） |
| `/academy/scouting` | 已移除（2026-11-18） | 整页改为 server-component redirect → `/academy/staff`；call/sign/discard 逻辑搬进职员页，候选只通过 `ScoutPitchDialog` 呈现（`CandidateCard` 列表已删） |

旧路由保留 server-component 重定向：`/academy/players/[id]` → `/academy/squad/[id]`、`/academy/fixtures` → `/academy/matches`、`/academy/signings` → `/academy/staff`、`/academy/scouting` → `/academy/staff`。侧栏「青训」组最终为三入口（`nav.squad/matches/staff`）；`nav.dashboard` 随仪表盘删除、`nav.scouting` 随球探页并入职员页一起删除（2026-11-18）。

### 15.2 迷雾在 UI 上的呈现（`web/src/components/academy/AcademyFog.tsx`）

**2026-11-18 改版（用户 m04189 → m04567）**：迷雾先由「`awareness` 0-3 四态区间」收成二分，随后又把**当前能力**与**潜力上限**拆成两个独立揭示位——「只知潜力要显示虚色条」用单一 `known` 表达不了。

**2026-11-18 二次改版（用户 m04788）**：改成与成年队 `PlayerSkillGrid` / `SkillBar` 完全同款——**每个技能的每一行都渲染**，不再整行隐藏；去掉虚线边框与斜纹，未探明的那一侧只留空轨道 / 半透明条。

| `current` / `potential` | 视觉 | 文案 |
|---|---|---|
| 都未知 | 空轨道（`bg-surface-container-highest`，无填充、无虚线） | `? / ?` |
| 只知当前 | 分类色实心条画到当前值 | `current / ?` |
| 只知潜力 | 分类色 `opacity-25` 画到潜力上限 | `? / potential` |
| 都已知 | 同一条 20 级轨道两层：`opacity-25` 画到潜力上限、实心画到当前值 | `current / potential` |

技能网格按成年队 `PlayerSkillGrid` 的 4 列分类（身体 / 技术 / 心理 / 定位球，`groupSkills(skillSpecsFor(isGoalkeeper))` + `CATEGORY_ACCENT`）与同一套分类色（`CATEGORY_COLORS` / `CATEGORY_BARS`：accent / signal-blue / signal-lilac / signal-gold）渲染；行结构与 `SkillBar` 一致（`text-[10px] font-bold uppercase tracking-wider`，右侧 `当前/潜力`）。`FogLegend` 只解释三态：空轨道 = 未探明、半透明 = 潜力上限、实心 = 当前能力。

连带改动：

- `YouthSkillFog` 由 `{ known, hits }` 改为 `{ current, potential, hits }`（各自 0/1）：旧行里的 `known` 与 `revealedSkills` 在 `normalizeYouthFog` 里同时映射到两侧，因此**不需要数据迁移**。
- `skillInterval()` / `SkillInterval` 已从 `libs/database/src/services/youth-academy.ts` 删除；`fogCurrentKnown` / `fogPotentialKnown` 分别判一侧，`fogKnown` 退化为「任一侧已知」（`awareness`、`pickFogTarget` 仍用它）。
- 通道分工：`applyTrainingFog`（3 次命中）与 `applyFullMatchFog`（每 3 场满场，精神对）**只揭当前**——看他训练看不出上限；`observe` 的录像（2 点）走 `FogTargetKind: potential` + `revealPotential`，同时置 `potentialRevealed`；`revealSkill` 两侧都置（毕业）。
- `AcademySkillDto = { key, current, potential }`，未揭示的一侧是 `null`（服务端不泄漏），等级 `Math.floor`（6.54 → 6）。
- `AcademyPlayerDto` / `offerDto` 删掉 `overallRange`；2026-11-18 起**连 `overall` 与 `readiness` 也删除**（PWI 由半隐藏技能算出，不属于可展示信息，见 §15.3），只留 `awareness` 与 `potentialTier`；两者都下发 `ageDays`（`daysAlive - age × 77`），`offerDto` 另有 `specialty`。
- 候选生成 `revealedSkillCount: 4`：`candidateFog()` 把前 2 项 `revealCurrent`、后 2 项 `revealPotential`，一次叫球探给「2 个当前 + 2 个潜力」；`potentialRevealed` 仍靠录像。
- 特技改为半盲：`youth_player.specialty_revealed`（迁移 `1789660000000-AddSpecialtyReveal`）在 `buildCandidateOnce` 里 `Math.random() < 0.5`，签约与建院阵容强制为 true；`offerDto` 只在为 true 时下发 `specialty`。
- 叫球探对话框头部只留姓名与头像（位置 / 年龄 / OVR 那行已删，用户 m04484）；叙述里只有当前值的技能走 `pitchSkill`，只有上限的走 `pitchCeiling`。

**叫球探对话框**：`callScout()` 返回后若出现新候选（按 id 做差集），弹出 `ScoutPitchDialog`，打字机（24ms 每次 +2 字符，`prefers-reduced-motion` 直接全显）逐字显示球探口吻的叙述：`pitchIntro`（姓名 / 年龄 / 天数）→ 每项已知技能的 `pitchSkill`（等级名取 `getSkillTierLabel`，如「他的速度当前是「5 合格」，最高可以到「14 超一流」」）→ `pitchSpecialty`（`getSpecialtyLabel`，仅当候选带特技）→ `pitchOutro`；未揭示技能不出现，一项都没揭示时只说 `pitchUnknown`。底部「拒绝」= 放弃该候选，「同意」= 签约。

### 15.3 卡片精简（2026-11-18，用户 m04826）

- 阵容页详情卡删掉位置 / 探查度 chip（`CB 3/10` 那行）与整条动作栏（准备度条、训练名额、详情、提拔、解约）；三格 `MetaCell` 变成「年龄 / 探索度 / 潜力」，探索度写作 `awareness/总数`（门将 9、外场 10）。
- 提拔与解约只剩档案页 `/academy/squad/[id]` 的页头按钮；训练名额暂时没有设置入口（用户说训练后续再定）。
- 档案页的「综评 / 准备度」两块 `StatTile` 删除，改为「探索度 / 潜力 / 名额」三块。
- `AcademyPlayerDto` 与 `offerDto` 删除 `overall` 与 `readiness`：PWI 由半隐藏技能算出，展示它等于泄漏迷雾；`overview()` 内部仍算 readiness 供 `counts.ready/caution` 使用。
- 阵容排序去掉「综合」，默认按探索度（降序，同龄按年龄）；表头的平均综合换成平均探索。
- 潜力档本地化：`youth.academy.potentialTiers.{LOW,REGULAR,HIGH_PRO,ELITE,LEGEND}`（低 / 普通 / 高潜 / 精英 / 传奇）。

### 15.4 球探发掘（替代自动招生）

- 新 `StaffRole.YOUTH_SCOUT`（迁移 `1789650000000-AddAcademyScouting`），`team_academy.scout_staff_id` 单槽；教练与球探都封顶 3 级，且**不占**一线队 5 个职员名额。
- call 次数 = 球探等级（1/2/3）；`scout_call_week` + `scout_calls_used` 按周惰性重置；`recruit_week` 等于本周时本周封盘（签下一人后不能再 call）。
- 候选是 `academy_id IS NULL` 的 `youth_player` 行，只活当周：周结算 `purgeCandidates` 直接 `delete({ academyId: IsNull() })`。
- 删除 `generateIntake` 调用链与 `YOUTH_INTAKE_SIZE` / `YOUTH_INTAKE_MAX` / `YOUTH_DRAW_CAP`；繁荣年（`intakeBoom`）改为「每次 call 保底 `potentialAbility >= 75`」。
- 新接口：`GET /academy/scouting`、`POST /academy/scouting/call`、`POST /academy/scouting/candidates/:id/sign`、`DELETE /academy/scouting/candidates/:id`、`GET /academy/staff`、`POST|DELETE /academy/coach`、`POST|DELETE /academy/scout`；下线全部 `/academy/offers/*`。

### 15.5 组件策略

青训另写薄组件而不改成年队组件，避免成年队回归：`AcademyFog.tsx`（`FogSkillBar` / `FogLegend` / `AcademySkillGrid`）、`AcademyPlayerList.tsx`（`AwarenessPips` / `AcademyPlayerRow` / `AcademyListSkeleton`）、`AcademyUi.tsx`（`StatTile` / `RatingStars` / `ReadinessMeter` / `ConfirmDialog` / `Toast` / `PageHeader`）。布局骨架（`max-w-[1120px]`、`lg:grid-cols-[360px_minmax(0,1fr)]`、68px header strip、40px 头像行、选中态 `border-primary bg-primary/10`）照抄 `teams/squad`。排序独立实现（综合 / 年龄 / 探查度 / 名额），不复用含体能、状态、工资维度的 `squad-sort`。

### 15.6 验证

| 检查 | 结果 |
|---|---|
| `api` `tsc --noEmit` | 0 错误 |
| `api` academy + guard jest | 通过 |
| `libs/database` jest（youth-academy / youth-meta） | 通过 |
| `orchestrator` `tsc --noEmit` | 仅既有无关 spec 错误 |
| `orchestrator` youth / scheduler jest | 通过 |
| `web` `tsc --noEmit` | 0 错误 |
| `web` eslint（青训页面与组件） | 0 error |
| `web` `next build` | 通过 |
| 迁移 `1789650000000` | 已应用于开发库 |

### 15.7 仍未做

- 迷雾是四态静态渲染（未探明 / 只知当前 / 只知潜力 / 已全知），每个技能都占一行；揭示瞬间没有额外动画（条宽变化靠 300ms `transition`，`prefers-reduced-motion` 下关掉）。
- 阵容页暂无「批量设名额」快捷操作；每个名额仍需逐一点选。
- 球探候选目前不显示国籍/惯用脚等身份信息（`youth_player` 有 `nationality`，未下发）。

---

## 14. 2026-11-18 增量（M3 收尾）

### 14.1 青训拆表（`1789630000000-SplitYouthPlayers`）

用户 m02484 要求把青训球员与成年队球员彻底分开处理（青训不显示体能/状态/PWI/经验，技能大量迷雾）。方案 B（单表 + `academy_id` + 生成列）被否，改为独立 `youth_player` 表。

- 新表 `youth_player`：`id SERIAL` 主键、`academy_id uuid NULL`（FK `team_academy` CASCADE；`NULL` = 未签约的招生候选）、`name`/`nationality`/`position`/`is_goalkeeper`、`current_skills`/`potential_skills` jsonb、`potential_ability`、`core_specialty(_tier)`、`youth_fog`、`potential_revealed`、`created_day`。没有工资、体能、状态、合同、生涯数据列。
- 迁移保留原 `id` 搬迁 `is_youth` 行并 `setval`，`youth_training_log`/`youth_offer` 的 FK 重指 `youth_player`；`youth_promise` 增 `player_name` 快照、`player_id` 可空并指向 `youth_player`（SET NULL）；最后 `DELETE FROM player WHERE is_youth = true`。
- 实体 `libs/database/src/entities/youth-player.entity.ts`；`team-academy.entity.ts` 增 `name`（可改名，空则回退队名）。
- `api/src/api/academy/academy.service.ts`：10 个 repo（含 `youthRepo`）；roster/overview/playerDetail/slots/offers/intake/observe/promises/hall-of-fame 全部走 `youthRepo`；`promote` 把 youth 行写成同名 id 的 `player` 行（`currentWage = YOUTH_PROMOTION_DEFAULT_WAGE`、`potentialRevealed = true`、`academyProduct = true`、sell-on 三列），再解析承诺、记名人堂、删 youth 行、清 slots。
- `orchestrator/src/processors/youth.processor.ts`：`Side.squad` 与 `pickLineup`/`sideStrength` 改 `YouthPlayerEntity`；结算按 `academyId` 分组；只写 `youthFog`；17 岁清理用 `youthRepo.delete`。
- `api/src/api/academy/academy.controller.ts` 增 `PATCH /academy/name`；`web` 仪表盘标题可点铅笔重命名（i18n `youth.academy.rename.*`）。

### 14.2 删除球探链路

- 删 `api/src/api/scouts/*`、`orchestrator/src/bootstrap/generators/scout-seed.generator.ts`、`orchestrator/src/scheduler/scout-scheduler.service.ts`（含 spec），以及 `api.module` / `team.module` / `team.service` / `scheduler.module` / `bootstrap.module` / `bootstrap.service` / `init.service` / `scripts/init.ts` / `onboarding-assigner.ts` 中的引用。
- 前端删 `web/messages/{zh,en}.json` 的 `youth.scouts` 块、`web/src/lib/api.ts` 的 `scouts` 命名空间与 `ScoutCandidate` 类型、`web/test/scout-onboarding.spec.ts`。
- 保留 `web/src/lib/scout-narrative.ts`（`SKILL_LEVELS` 仍被训练页与 `lib/constants.ts` 使用）；`senior-scout-generator.ts` 与 `scout_candidate` 表暂留但无调用方。

### 14.3 设施维度已移除（2026-11-18）

`team_academy.facility_level` 与 `FACILITY_LEVEL_MULTIPLIER {1:0.95 … 5:1.15}` 已整体删除（迁移 `1789640000000-RemoveAcademyFacility`）。理由：它与青年教练乘在同一条周 TP 上（`quality = 学院 × 性格 × 教练`），Lv5 只差 5 个百分点，两个升级按钮对玩家没有区别。训练速度归教练独占。

随之取消：`POST /academy/facility` 升级接口、周维护费、以及 `academy-ia.md` 里的设施卡与设施缺口。前端原「训练设施」统计位改为「本周观察点」。`finance.service.ts:453-457` 的 `YOUTH_TEAM_COST = 25000/week` 是青训整体运营成本的历史常量，一直与 `facility_level` 无关。

### 14.4 验证结果（2026-11-18）

| 检查 | 结果 |
|---|---|
| `libs/database` jest | 41 suites / 584 tests 全绿 |
| `api` `tsc --noEmit` | 0 错误 |
| `api` academy 相关 jest | 3 suites / 9 tests 全绿 |
| `orchestrator` `tsc --noEmit` | 仅既有无关 spec 错误 |
| `orchestrator` youth/scheduler/init/bootstrap/onboarding jest | 11 suites 全绿 |
| `web` `tsc --noEmit` | 0 错误 |
| `web` `next build` | 成功（首次 Google Fonts 超时，重试通过） |

### 14.5 仍未完成

- 五页 IA 重组（`/academy`、`/academy/squad`、`/academy/matches`、`/academy/staff`、`/academy/signings`）尚未实施，见 `docs/design/academy-ia.md`。
- 球员档案页仍在 `/academy/players/[id]`，待迁到 `/academy/squad/[id]`。

---

## 16. 2026-11-23 增量

### 16.1 已落地（代码）

| 项 | 落点 |
|---|---|
| 概览页 `/academy/overview`（学院状态 + 待办）、训练页 `/academy/training`（名额设置 + 训练记录） | 侧栏青训组：概览 / 阵容 / 比赛 / 训练 / 职员；`/academy` → 概览；未建院时侧栏只显示概览 |
| `GET /academy/training` | 当前名额、教练、最近 8 个已结算周的名额行 |
| 开启青训必须命名（≤32 字），改名移到概览 | `POST /academy/found { name }`；`PATCH /academy/name` 仅赛季最后一周 |
| 关闭青训 `DELETE /academy` | 仅赛季最后一周；解雇教练/球探、撤回比赛请求、取消承诺、删除学院（学员级联删除）；名人堂与训练日志保留 |
| 对外青训页 `/academy/public/[id]` | `GET /academy/public/:academyId`、`/public/team/:teamId`；只给姓名/年龄/位置与战绩，不给能力与迷雾 |
| 晋升年龄 | `promote` 要求 ≥17 岁（`YOUTH_PROMOTION_MIN_AGE`） |
| 离队年龄 | `YOUTH_PURGE_AGE = 19`；`youth-settlement` 返回 `retirees`，提交后发 `YOUTH_RETIRED` 通知（D19 修订） |
| 生成修复 | 出生日保留生成器的 0-76 天随机（原来四舍五入成整岁，所有人显示 “x 岁 0 天”）；同批/同学院去重名；`youth_offer.age_weeks = floor(daysAlive / 7)` |

### 16.2 青训分析师（D23）— ✅ 已实现（2026-11-23，未经本地 tsc / 迁移实跑验证）

设计见蓝图 §6.9。实现清单（全部落地，偏差见表后）：

| # | 任务 | 文件 | 备注 |
|---|---|---|---|
| A1 | 枚举 `StaffRole.YOUTH_ANALYST = 'youth_analyst'` | `libs/database/src/entities/staff.entity.ts` | 并入 `ACADEMY_STAFF_ROLES`，不占一线队名额 |
| A2+A3 | 迁移 `1789670000000-AddYouthAnalyst.ts`：`ADD VALUE 'youth_analyst'` + `team_academy.analyst_staff_id`（FK `ON DELETE SET NULL`）+ `obs_max int DEFAULT 1` | `api/src/database/migrations/` | 按 `1789650000000-AddAcademyScouting` 的先例合成一条：`ADD VALUE` 放第一句、本迁移不写该值，PG 12+ 可行；down 删两列、保留枚举值 |
| A4 | 实体字段 `analystStaffId` | `team-academy.entity.ts` | — |
| A5 | 观察点公式 | `academy.service.ts` `observationPoints()` | `OBSERVATION_POINTS_PER_WEEK = 3` 改为 `OBSERVATION_BASE = 1` + 分析师等级（仅 `isActive` 的分析师计入）；刷新时把当周上限写入 `obs_points` |
| A6 | 聘用 / 解雇 | `academy.service.ts` `hireAnalyst` / `fireAnalyst`（复用 `hireAcademyStaff` / `fireAcademyStaff`，字段联合类型加 `analystStaffId`）；`academy.controller.ts` `POST /academy/analyst/hire`、`DELETE /academy/analyst` | 等级 1-3，价目与球探相同 |
| A7 | `staffPayload` / `overview` 加 `analyst`；`payroll` 计入 | `academy.service.ts`、`web/src/lib/api.ts` | 概览“学院状态”加一行分析师 |
| A8 | 关闭学院时一并解雇 | `academy.service.ts` `close()` | 循环字段加 `analystStaffId` |
| A9 | 职员页第 3 张卡 | `web/src/app/[locale]/academy/staff/page.tsx` | 卡片显示“每周观察点 N”；岗位说明栏加一条 |
| A10 | 文案 | `web/messages/{zh,en}.json` | `staff.analyst` / `staff.analystHint`；`observationHint` 改为“每周 1 点基础，分析师每级 +1”；`player.observePoints` 的 `/3` 改为动态上限 |
| A11 | 前端上限不再写死 3 | 概览观察点圆点、球员档案三格与圆点、`StatTile` 后缀 | 用 `overview.academy.observationMax` |
| A12 | 测试 | `academy.service.spec.ts` | 无分析师 = 1；Lv1/2/3 = 2/3/4；周中聘用不追补；解雇后下周回到 1 |

**接口变化**：`GET /academy` 的 `academy` 增加 `analyst: AcademyStaff | null` 与 `observationMax: number`；`GET /academy/staff` 增加 `analyst`、`observationNextWeek`、`analystMaxLevel`，`payroll` 计入分析师；`POST /academy/analyst/hire`、`DELETE /academy/analyst`；`observe` 返回 `observationMax`。

**与清单的偏差**：
- 新增 `team_academy.obs_max`：把“本周上限”随周冻结，周中聘用/解雇不追补也不扣回（原清单只写了公式）。
- 分析师头像暂借球探的 3 张图（`staff-portrait-catalog.ts`），专属头像上传后改 key 即可。
- 概览：学院状态加“青训分析师”一行；待办加“聘用分析师可增加观察点”（无分析师时）。
- `academy.service.spec.ts`：`found()` 用例补上名称；新增名称校验与观察点 6 条用例（无分析师 1、Lv1-3 → 2/3/4、停用分析师不计、周中聘用不追补）。

**数据迁移**：现有学院没有分析师，上线后每周观察点从 3 降到 1。需要在更新公告里说明，或给现有学院免费发一名 Lv1 分析师（待定，见 N14）。

### 16.3 新增待定项

| # | 问题 | 选项 | 建议 |
|---|---|---|---|
| N14 | 现有学院上线后观察点从 3 掉到 1 | 免费送 Lv1 分析师 / 只发公告 | 发公告；开发期数据可重建 |
| N15 | 3-4 个赛季的在院时长下容量是否够 | 维持 16-20 / 上调 | 维持，跑 1-2 个赛季看数据 |

### 16.4 青训伤病 + 特技迷雾（2026-11-23）

- 伤病：见蓝图 §4.6 “已实现”。`AcademyPlayerDto.injury = { state, type, weeks } | null`；前端复用 `PlayerInjuryIcon`。重伤潜力 -1 未做。
- 特技迷雾：`playerDto` 只在 `specialtyRevealed` 时返回 `specialty`（候选 `offerDto` 原本就是这样）。建院与签约都会揭示，所以现有名单不受影响。
- 测试：`youth-academy.spec.ts` 新增 `rollYouthInjury` 3 条。

### 16.5 移除承诺、名人堂、首秀日（2026-11-23）

用户决定：三项都取消，**晋升只留一条收件箱消息**。

| 移除 | 落点 |
|---|---|
| 承诺 | `youth_promise` 表与实体、`GET/POST/DELETE /academy/promises*`、周结算的出场进度、赛季结算的违约判定、`team_academy.season_breaches`、评级公式里的违约项（`RATING_POINTS_PER_BREACH`）、`promisePercent` 与周报的承诺行、球员档案的承诺卡 |
| 名人堂 | `academy_hall_of_fame` 表与实体、`GET /academy/hall-of-fame`、晋升时写入、转会时回写、阵容页右栏前三名、周报“本周晋升”（原来靠数名人堂行） |
| 首秀日 | `player.academy_debut_day`、`markAcademyDebuts`（首秀写日期 + 球迷情绪 +3） |

迁移：`1789690000000-DropAcademyPromisesHallDebut`（down 只重建空表/空列）。

**保留**：`player.academy_product`（青训出品的一线队出场继续计入学院评级的首发计数）、`season_promotions`（晋升计数仍进评级）、15% 二次转会分成。

**新增**：晋升时给经理发 `YOUTH_PROMOTED` 通知（“{青训队}的 {球员} 获得提拔，正式加入一线队。”），带 `playerId`，点击进入一线队球员页。发送失败不影响晋升。

**评级公式变化**：违约项去掉后只剩晋升 +20、青训出品一线队出场 +1、青训胜场 +5，每赛季最多 ±1 星；没有了负向来源，评级只会持平或上升。

### 16.6 学院评级重做（2026-11-23）

**刻度**：0..600 分（不能为负），星级按门槛：★1 0 · ★2 50 · ★3 150 · ★4 300 · ★5 500。600 是上限，给 ★5 留 100 分衰减缓冲。新学院一律 ★1 / 0 分（不再按一线队 ELO 起步）。

**训练系数**：★1 1.00 · ★2 1.04 · ★3 1.08 · ★4 1.12 · ★5 1.16。

**每周结算**（`youth-settlement` 周四 tick，所有学院，不论本周是否比赛）：

| 项 | 分 |
|---|---|
| 衰减 | −3 |
| 青训赢球 | +5（输球、平局 0） |
| 青训出品球员一线队出场 | +1/次，每周最多 +5（`team_academy.week_senior_apps` 由一线队比赛结算累加，周结算读取后清零） |

**提拔**（一次性，提拔当时）：潜力档 LOW 5 · REGULAR 15 · HIGH_PRO 30 · ELITE 50 · LEGEND 80，加当前能力 0-10（PA 同刻度 /100 × 10）。

**取消**：赛季末结算与“每赛季最多 ±1 星”。赛季滚动只清显示用计数（提拔 / 首发 / 胜场）和摇招生大年。

**容量**：随星级即时更新（★4 18、★5 20，其余 16）。降星后若名单超员，不踢人，只是签不进新人。

**迁移** `1789700000000-ReworkAcademyRating`：加 `week_senior_apps`，`rating_points` 默认改 0，**所有现有学院重置为 ★1 / 0 分 / 容量 16**。

纯函数在 `youth-meta.ts`：`ratingFromPoints` / `ratingProgress` / `weeklyRatingDelta` / `applyRatingDelta` / `promotionRatingPoints` / `academyCapacity`。

