# RFC 0002 — 青训系统重新启用（Youth Academy reactivation）

- **状态**：Accepted（2026-11-17）
- **取代**：`CLAUDE.md` 中「Youth Pipeline — FROZEN」一节
- **前置**：RFC 0001（Youth/Player unification，migration `1722000000000`）
- **配套**：[设计蓝图 v0.6](../design/youth-academy-blueprint.md) · [开发计划 v0.1](../design/youth-academy-dev-plan.md)

---

## 1. 摘要

从本 RFC 合入起，青训系统**解除冻结**，按设计蓝图 v0.6 的四个板块（招募 / 培养 / 比赛 / 特色机制）实施。

解冻不等于“恢复旧设计”。旧设计（1:1 青年联赛、青训赛程、青训积分榜）在冻结期已被证明是不可维护的：那条生成链从未注册、从未产出任何一行数据。本 RFC 用一套**每周一场、无联赛、无积分**的轻量模型替掉它，并把青训重新定义为**筛选器**（看清 15-16 岁的人值不值得占一线队名额），而不是培养炉。

## 2. 冻结解除的理由

| 冻结的理由（2026-08） | 现状 |
|---|---|
| 青训链路半接通、无法验证 | 已验证为**完全未接通**：`youth-structure.generator.ts` 从未注册，已删除 |
| 会产出无人消费的数据 | 设计改为“每周 1 场、无积分榜”，不再需要联赛表 |
| 晋升/释放端点永远 400 | 两条端点被移除；本 RFC 以**无闸门晋升**重新引入（见 D6） |
| 维护者未决定产品方向 | 已拍板 D1-D23（见 §3） |

冻结期做对的事，本 RFC **全部保留**：不建青年联赛、BOT 不参与青训、继续用统一 `player` 表、所有 `player` 的 youth 列与迁移原样保留。

## 3. 决策表（实现即契约）

| # | 决定 | 落地位置 |
|---|---|---|
| D1 | BOT 不再抽卡 | 无代码，只有“不要写” |
| D2 | 只有玩家球队有青训 | `team_academy` 只回填 `team.user_id IS NOT NULL` |
| D3 | 指令采用**确认制**（B） | `/academy` 提交前的确认弹窗 |
| D4 | 不允许 PvP 挖角青训 | 不提供任何跨队青年转会入口 |
| D5 | **恢复 `YOUTH_COACH`**（不复用其他角色） | `ALTER TYPE staff_role_enum ADD VALUE` + 训练助手 + 校验/分配分支，三件一起 |
| D6 | 废除晋升闸门，直接晋级 | `PlayerService.promote` 复活的版本不含 `PROMOTION_REVEAL_THRESHOLD` 判断 |
| D7 | 晋升即进一线队 | 同上；`reveal_level = 0` |
| D8 | 每周 1 场：预约 / 入池 / 陪练队；无联赛无青训杯 | `match.is_youth = true` + `youth_kind` |
| D9 | 成长以成年队公式为基准，95% 封顶 | `computeYouthTp` |
| D10 | 不做停滞检测、不做导师制 | 无代码 |
| D11 | 不做合作俱乐部 | 无代码 |
| D12 | **青训球员零工资、零解约费**（修订） | `YOUTH_FLAT_WAGE = 0`、`YOUTH_RELEASE_FEE = 0` |
| D13 | 训练名额固定 3 个、青训教练最多 1 名 | `YOUTH_SLOT_COUNT = 3` |
| D14 | 训练项目按本周比赛位置随机 | `rollTrainingSkill` |
| D15 | 曝光 = 分钟 / 90 | `exposure = min(1, minutes / 90)` |
| D16 | 取消位置可塑性 | 无 `position_familiarity` |
| D17 | 世界不注入；BOT 名单是固定快照 | 无代码 |
| D18 | 学院名单 ≥ 16 人 | `academy.capacity` 下限 16 |
| D19 | 15-16 岁入院；17 岁 0 天起可晋升；满 19 岁未晋升即离队并发 `YOUTH_RETIRED` 通知（2026-11-23 修订，原为满 17 岁清理） | 见蓝图 §4.11 |
| D20 | 试训营本 episode 不做 | 无表、无页面 |
| D21 | 名额维持 3 个（N12 选 A） | 青训 = 筛选器 |
| D22 | 训练量提速（成年 + 青训）**不在本 episode** | 后续单独 RFC；动 `training.constants.ts` 三个常量必须一起动 |
| D23 | 新增青训分析师（2026-11-23） | 观察点 = 1 + 分析师等级（0-3 级 → 1-4 点/周）；名额 1；不占一线队职员名额 |

## 4. 与冻结期文档的差异

`CLAUDE.md` 的 FROZEN 段被**替换**而非删除。原段里仍然有效的部分（已知坑、迁移陷阱、端点移除原因）作为「历史与陷阱」保留，并标注“冻结期记录，解冻后仍须避免重犯”。

被本 RFC 推翻的表述：

- “No new features / Do not add youth scouts / academy upgrades / Youth Mode” → 现在**就是**在建这些，但仍在 `youth.enabled` 后面。
- “The promotion gate can never be satisfied for a team-less youth” → 闸门已废（D6），这条限制消失；但“team-less youth 的 `revealedSkills` 永远为空”作为**数据事实**仍成立，M1 的清理任务要处理这种行。
- “`selectCandidate` always sets `isYouth = false`” → M1 改为：flag 打开时产出 `isYouth = true` 的 15-16 岁候选，flag 关闭时保持现状。
- “No youth retirement / youth grows without bound” → 由 D19 的 17 岁清理解决。

## 5. 数据与迁移

新增（见开发计划 §3）：`team_academy`、`youth_training_log`、`youth_offer`；`match` 加 `is_youth` / `youth_kind`、`league_id` 改可空；恢复 `staff_role_enum` 的 `YOUTH_COACH`。

**不新增** `youth_player` / `youth_match`（RFC 0001 已否决）。`youth_league` / `youth_team` 继续 deprecated：表留着，代码不写。

## 6. 发布

- `youth.enabled` 默认 `false`；关闭时新接口 403、新页面 404，线上行为与今天完全一致。
- 灰度按用户白名单 `YOUTH_BETA_USER_IDS`，不按联赛（学院是队的属性）。
- 回滚只需关 flag；数据留表，成年队零影响。

## 7. 被否决的替代方案

| 方案 | 否决理由 |
|---|---|
| 1:1 青年联赛 + 15 轮赛程（v0.1） | 需要 85 个联赛 × 16 队的基础设施，而玩家队只占 30%，绝大多数是 BOT 自娱自乐 |
| 世界供给注入（v0.3） | D17：BOT 名单是固定快照，世界总量恒定 |
| 名额 6 个 / 全员训练（N12 B/C） | 经理只会重点练最好的几个；名额不稀缺就没有决策 |
| 现在就做试训营 | 与招生、球探的候选来源重叠，先跑通主链路 |
| 复用 `TECHNICAL_COACH` 顶替青训教练 | 会污染成年队教练的分类训练语义；恢复独立角色成本可控（一条 enum + 三个分支） |

## 8. 未决/后续

- **训练量提速**（D22）：需重标 `BASE_WEEKLY_TRAINING`（30/周）、`getAgeTrainingFactor`、`getSkillUpgradeCost`，影响全部玩家，单独 RFC。
- 青训球员零工资后，学院的经济闸门只剩设施/运营/教练三笔固定开销——若 M1 实测“开学院太便宜”，先在设施维护费上调，不加工资。

## 9. 验收

M1 结束时必须满足：一个 L4 玩家从零到首秀，全程每周 1 个动作、总操作 <10 分钟；青训赛不出现在任何联赛/杯赛统计里；关 flag 时线上零变化。
