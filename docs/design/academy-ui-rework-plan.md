# 青训学院 UI 重组计划：与成年队同构 + 迷雾可视化

状态：**P0 已实施（2026-11-18）**，落地记录见 dev-plan §15。本文件取代 `docs/design/academy-ia.md` 的 §3 / §4 / §7（路由与页面部分），并新增迷雾展示规格。

> **2026-11-18 后续修订（用户 m03676）**：仪表盘（§5.1）已被删除，`/academy` 改为 redirect 到 `/academy/squad`；未建院 CTA 变成共享组件 `AcademyFound.tsx`；改名与名人堂移到阵容页。职员页（§5.4）按成年队 `staff/page.tsx` 重做：头像卡 + 虚线空位 + 聘用/解雇弹窗，不再使用 `PageHeader`/`StatTile` 组合。
前置事实：青训已是独立 `youth_player` 表（迁移 1789630000000），设施维度已删除（1789640000000），`/scouts/*` 全链路已删除。

> **2026-11-18 二次修订（用户 m03070）**：取消「招生」，改为「球探发掘」。青训不再每周自动产出候选；只能派球探 `call`，次数由球探等级决定（Lv1/2/3 = 每周 1/2/3 次）；每周最多招募 1 名青训，招募后当周立即封盘；每周（游戏内周结算，即玩家说的「周日」）重置。`/academy/signings` 删除，新增 `/academy/scouting`；职员页从「单角色」扩为「青训教练 + 球探」两个角色。

## 0. 一句话

把青训从「一个仪表盘 + 三个附属页」改成「成年队结构的镜像」：仪表盘 / 阵容 / 比赛 / 职员 / 球探发掘；阵容页复用成年队两栏（列表 + 详情），球员档案页复用成年队 profile 的组成顺序；迷雾不动数据结构，只在成年队技能条之上定义一套从「未知」到「精确」的四段式表达，让「知道得更多」成为一眼可见的进度。

## 1. 目标与非目标

目标：
- G1 **同一套骨架**：容器宽度、间距刻度、GlassPanel / KickerLabel / HeaderStat / 骨架屏与成年队一致，玩家不需要学第二套视觉语言。
- G2 **两栏阵容**：`/academy/squad` 左列表右详情，不自动选中（成年队 `teams/squad` 的规则），点行选中，点姓名进档案。
- G3 **档案页同序**：`/academy/squad/[id]` 的区块顺序 = 身份 → 状态瓦片 → 技能 → 右栏（情报 / 潜力 / 承诺 / 训练史），与 `/players/[id]` 同序。
- G4 **迷雾可读**：单根条上表达 awareness 0-3，颜色 + 纹理 + 数字三重编码，不靠颜色单通道。
- G5 **导航同构**：侧栏青训组 5 项，顺序对齐成年队（阵容 / 比赛 / 职员）。

非目标（明确不做）：
- 不给成年队组件加 fog 概念：`PlayerSkillGrid` / `PlayerStatTiles` / `PlayerIdentity` 里不得出现 `awareness` / `band` 字样。
- 不新增数据库表。schema 改动只有三处：`team_academy` 加球探与配额列、`staff_role_enum` 加 `youth_scout`、删掉 intake/draw 三列（迁移 `1789650000000`）。
- 不做「候选池」式的长期名单：候选只在当周有效，周末清空（见 §5.6）。
- 不做青训联赛 / 杯赛（每个学院每周最多 1 场，D2）；不做设施（已删）；不做试训营（D20）。

## 2. 成年队基线（要照抄的具体东西）

| 元素 | 成年队落点 | 青训落点 |
| --- | --- | --- |
| 页面容器 | `mx-auto flex w-full max-w-[1120px] flex-col gap-gutter p-4 md:p-6` | 同 |
| 主网格 | `grid grid-cols-1 items-start gap-section lg:grid-cols-[360px_minmax(0,1fr)]` | 同（左 360px 列表 / 右详情） |
| 顶栏统计 | `teams/squad/page.tsx` 内局部 `HeaderStat`：`font-headline text-title font-black tabular-nums` + `font-label text-kicker uppercase tracking-[0.12em] text-outline` | 同款 `HeaderStat`，4 格：人数 / 星级 / 训练槽 / 观察点 |
| 卡片 | `ui/GlassPanel.tsx`（`size=sm` 用于列表栏）、`ui/KickerLabel.tsx` | 同 |
| 列表栏 | `SquadPlayerList`：GlassPanel + 标题 + 计数 + 排序菜单 + `custom-scrollbar` 滚动区 + 空态 | 新增 `AcademyPlayerList`（薄封装，内部 `AcademyPlayerRow`） |
| 行 | `SquadPlayerRow`：`role=button` + 40px 头像 + 姓名链接 + GK 图标 + 选中态 `border-primary/30 bg-primary/10` | `AcademyPlayerRow` 同骨架，删体能 / 状态 / 伤兵 / 挂牌，右侧换 OVR + 认知点 |
| 骨架 | `SquadSkeleton`：68px header + 9 个 `h-14` 行 + 右侧头像块 | `AcademySkeleton` 同尺寸 |
| 档案顺序 | `/players/[id]`：`PlayerIdentity` → `PlayerStatTiles` → `PlayerSkillGrid` → 右栏 `PlayerProfileNav` / `PlayerSeasonStatsCard` / `PlayerMatchList` | 身份 → 瓦片 → 技能 → 右栏情报 / 潜力 / 承诺 / 训练史 |
| 职员页 | `staff/page.tsx`：`ROLE_ORDER` + 聘用弹窗（role + level）+ 解雇确认 + `coachLevelColorClass` | 两角色版：青训教练（Lv1-5）+ 球探（Lv1-3），各自聘用 / 升级 / 解雇 |
| 比赛页 | `matches/page.tsx`：`MatchdayHero` + `FixtureTicket` + `MatchTypeBadge`，近期 30 天 / 未来 15 天 | 本周 / 对手池 / 历史三段 |

可复用的原语（import 即可，不改）：`ui/GlassPanel`、`ui/KickerLabel`、`ui/Tooltip`、`icons/AppIcon`、`player/profile/player-profile-primitives`（`initialsOf`、`MetaCell`、`StatTile`）、`player/skill-groups`（`groupSkills` / `skillSpecsFor` / `readSkillPair`）。

## 3. 路由与导航映射

| 现状 | 目标 | 说明 |
| --- | --- | --- |
| `/academy`（仪表盘 + 阵容 + 教练 + 名人堂混在一起） | `/academy`（仪表盘） | 阵容整块移出；保留开院 CTA、4 格统计、训练槽、本周待办、名人堂前 3 |
| —（不存在） | `/academy/squad` | 新建，成年队 `teams/squad` 的两栏镜像 |
| `/academy/players/[id]` | `/academy/squad/[id]` | 移动；旧路由改成 server component `redirect()` |
| `/academy/fixtures` | `/academy/matches` | 改名 + 加历史比分；旧路由 redirect |
| —（教练塞在仪表盘卡片里） | `/academy/staff` | 新建，两角色职员页：青训教练 + 球探 |
| `/academy/signings`（每周自动生成 3-5 个候选 + 3 次抽卡） | `/academy/scouting` | 删除「招生 / 抽卡」，改为「球探发掘」：只有派球探 call 才出候选，每周最多招 1 人；旧路由改成 redirect |

侧栏（`web/src/components/dashboard/Sidebar.tsx`）青训组顺序：仪表盘 → 阵容 → 比赛 → 职员 → 球探发掘，与成年队组（阵容 / 比赛 / 训练 / 职员 / 转会）同序。`/academy/scouting` 的图标用 `search`（已有），文案 key `youth.academy.nav.scouting`。

## 4. 迷雾 UI 规格（核心）

> **2026-11-18 修订（用户 m04189）**：迷雾已改为「未知 / 已知」二态——已知即同时显示精确的当前能力与潜力，不再有 `skillInterval` 区间带，`overallRange` 也已删除。下文 §4.1–§4.4 的 `awareness 0-3`、带宽与「OVR 区间」描述**作废**，现行实现见 `youth-academy-dev-plan.md` §15.2。

### 4.1 数据事实（不要重新发明）

- 每个技能有 `awareness: 0|1|2|3`（未知 / 宽区间 / 窄区间 / 精确），由 `fogKnown(fog, key)` 给出。
- 展示区间来自 `skillInterval(known, value, max=20)`：`0 → 1..20`；`1 → value±4`；`2 → value±2`；`3 → 精确`。带宽占全尺度的 100% / 40% / 20% / 0%。
- 球员级 `awareness` 是 `fogAwareness(fog, keys)`（0..1 的已揭示比例）。
- 潜力只有揭示 / 未揭示两态（`potentialRevealed`），**不暴露数值**，只给 tier。
- 揭示渠道：训练命中（同技能累计 3 次 +1 步，`YOUTH_TRAINING_HITS_PER_REVEAL`）、满场（每 3 场满 90 分钟给精神键 +1 步）、观察点（体测 1 点 / 录像 2 点，每周 3 点）。

### 4.2 一根条，四种状态

所有技能都用同一条 20 级轨道，只改「填充形态」，不换控件：

| 状态 | 轨道 | 填充 | 数字 | 无障碍标签 |
| --- | --- | --- | --- | --- |
| 0 未知 | 2px 虚线 + 45° 斜纹（`repeating-linear-gradient`，透明度 0.10） | 无 | `?` | 未观察 |
| 1 宽区间 | 常规底轨 | 从 `min` 到 `max` 的实心带（宽 40%），两端 4px 渐变柔化，分类色 35% 不透明 | `5–13` | 区间 5 到 13 |
| 2 窄区间 | 常规底轨 | 带宽 20%，带内 1px 中心刻线，分类色 60% | `7–11` | 区间 7 到 11 |
| 3 精确 | 常规底轨 | 与成年队 `SkillBar` 完全一致：current 实心 + potential 半透明 | `9` | 精确 9 |

定位：`left = (min - 1) / 20`，`width = (max - min + 1) / 20`；精确态宽度按 1 级算，与成年队条同宽。

设计意图：**不确定性 = 带的宽度**。越确定，带越窄、越亮，最后变成成年队的那根实心条。玩家不需要读说明，看到「带在收窄」就理解「我在摸清这个人」。

### 4.3 过渡

- 揭示后 220ms ease-out 收窄 + 一次 1px 白色描边闪；`prefers-reduced-motion: reduce` 时直接跳变。
- 训练 / 观察成功时，`revealed` 的技能行加 `ring-1 ring-primary/40` 2 秒后淡出；`YouthTpBreakdown.revealed` 已有该信息，观察接口返回的新 detail 也可 diff 出来。

### 4.4 行内辅助元素

- **认知点**：3 个 4px 圆点，filled = `awareness`（列表行、详情页都可用）。
- **潜力 chip**：未揭示 = 灰色描边「潜力未测」；揭示 = 现有 tier chip。
- **OVR 区间**：精确 `overall` 不下发（PWI 由真实技能算出，用它排序会把迷雾直接卖掉）。展示 `overallRange`：用每个技能区间的下界 / 上界各算一次 PWI，得到 `58–71` 这样的带；技能全部精确后自然收敛成单值。
- **排序**：按「展示区间的中点」排序与展示信息等价，不额外泄漏；不提供按单项技能排序（未精确的技能没有值）。
- **名额 chip**：`slotIndex !== null` 时显示 `槽 1/2/3`，颜色 `text-primary`。

### 4.5 列表行 `AcademyPlayerRow`

骨架照 `SquadPlayerRow`：40px 方块头像（首字母）+ 姓名（`Link` 到 `/academy/squad/[id]`，`stopPropagation`）+ GK 图标 + 位置 / 年龄 meta；右侧 OVR + 认知点 + 潜力 chip。删除：体能、状态、经验、伤兵、挂牌。行高与成年队一致（`px-tight py-2`，`rounded-xl`）。

### 4.6 技能网格 `AcademySkillGrid`

- 分组完全复用 `skill-groups`：外场 10 项 / GK 9 项，四个分类（身体 / 技术 / 精神 / 定位球），标题配色用 `CATEGORY_ACCENT` 与 `CATEGORY_COLORS`。
- 布局与 `PlayerSkillGrid` 对齐：`columns=4`（阵容右栏）用 `sm:grid-cols-2 lg:grid-cols-4`，`columns=2`（档案窄栏）用 `sm:grid-cols-2` + `max-w-[240px]`。
- 每行 = 技能名 + `FogSkillBar` + 数字；分组标题右侧加该组平均 awareness 的三个小点。
- 顶部一行 `FogLegend`（可折叠）：四态各一根 60px 示例条 + 一句话，默认折叠成「迷雾：训练与观察可收窄」一行。

### 4.7 情报卡（档案页右栏第一块）

- `awareness` 百分比条（复用 `ReadinessMeter` 的视觉，换标签「情报」）。
- 观察预算：`3 - 已用` 点，两个按钮「体测 1 点」「录像 2 点」，点数不足时禁用并给 tooltip。
- 一句提示：`nextRevealIn`（还需 N 次训练命中将揭示下一个技能）——**这是唯一建议新增的 DTO 字段**（见 §7）。

### 4.8 不放雷达图

成年队档案用 `RadarChart` 展示技能形状；青训在迷雾下放雷达会把区间中点当成真实值泄漏。P0 不放；等某球员 `awareness === 1` 再考虑解锁雷达（P2 可选）。

## 5. 逐页规格

### 5.1 `/academy` 仪表盘（瘦身）

保留：开院 CTA（未建院时全屏引导）、4 格 `HeaderStat` / `StatTile`（人数 / 星级 / 本周训练 / 观察点）、训练槽 3 格（选中 / 移除，用 `setSlots`）、本周待办（未接受邀请、未分配槽位、还有 call 未用 / 有候选待招募）、名人堂前 3、周报入口。
移出：完整阵容表 → `/academy/squad`；教练指派卡 → `/academy/staff`（仪表盘只留一行「青训教练：Lv3 / 未指派 →」链接）。

### 5.2 `/academy/squad` 阵容

- 左栏列表：标题「阵容」+ 人数 + 青训专用排序菜单（`academy-sort.ts`：综合 / 年龄 / 认知度 / 训练槽）。成年队 `SquadSortMenu` 不适用——它还把体能 / 状态 / 经验 / 工资当维度，青训没有这些字段。
- 右栏未选中时：空态卡「从左侧选择一名球员」，附 3 个快捷入口（训练槽设置 / 球探发掘 / 晋升记录）。
- 右栏选中时：`AcademyIdentity`（h-24 头像 + 姓名 + 位置 + 年龄 + 名额 chip + 晋升 / 解约按钮）+ `AcademySkillGrid columns=4` + 底部 `ReadinessMeter` 与「打开完整档案 →」。

### 5.3 `/academy/squad/[id]` 档案

顺序与 `/players/[id]` 一致：
1. 返回链接（`/academy/squad`）
2. `AcademyIdentity`（大字姓名、位置、年龄、认知度、槽位；右侧 OVR + 晋升 / 解约）
3. 三格瓦片：年龄 / 潜力（`潜力未测` 或 tier）/ 认知度（`2/3`）
4. `AcademySkillGrid columns=2`
5. 右栏：情报卡（含观察按钮）、潜力卡、承诺卡（`promise` 创建 / 撤回）、训练史（现有 `history` 8 条：赛季周次 / 技能 / TP / 分钟）
6. 无比赛记录是正常的（没有青训联赛），用一行说明代替空表。

### 5.4 `/academy/matches` 比赛

三段：
- **本周**：一张 hero 卡（对手 / 主客 / 日期 / 状态），`accepted` 显示「已约」，`waiting` 显示「等待回应」+ 取消。
- **约对手**：两张并排卡「随机池」（1 次/周）与「邀请其他学院」（搜索 + 发送）。
- **历史**：最近 8 场 `{日期, 对手, 比分, 结果 W/D/L}`，用 `FixtureTicket` 的紧凑样式；无记录时空态「还没有踢过比赛」。

### 5.5 `/academy/staff` 职员

两个角色、两张卡，共用一套「聘用 / 升级 / 解雇」交互；本页只认 `youth_coach` 与 `youth_scout`，不复制成年队的 `ROLE_ORDER`。

**青训教练（Lv1-5）**
- 效果：`computeYouthQuality` 里 `coach = 1 + level × 0.04`（Lv5 = ×1.20），乘在全学院的周 TP 上（D13），与球员个人无关。
- 费用沿用 `STAFF_SALARY` 与 `getSigningFee`（签约费 = 周薪 × `SEASON_LENGTH_WEEKS` = 11）：Lv1 500 / 5,500，Lv5 128,000 / 1,408,000。
- 接口：`POST /academy/coach/hire {level}`（内部先 `staffs.hire({role:'youth_coach'})` 再写 `team_academy.coach_staff_id`，前端只调一个）；`DELETE /academy/coach` 解雇并清空指派。

**球探（Lv1-3）** — 本轮新增
- 效果：每周可 `call` 的次数 = 等级（Lv1/2/3 → 1/2/3 次），没有别的加成，也不影响候选质量（繁荣年除外）。
- 费用同样走 `STAFF_SALARY`：Lv1 500 / 5,500，Lv2 2,000 / 22,000，Lv3 8,000 / 88,000。
- 接口：`POST /academy/scout/hire {level}`；已雇球探时同一接口吹更高等级 = 升级（补交新签约费、周薪换新等级、旧签约费不退），降级必须先解雇；`DELETE /academy/scout` 解雇，并清空本周未处理的候选。
- 卡片上直接显示「本周剩余 call」三个圆点（filled = 已用）+「本周已招募」徽章，状态与 `/academy/scouting` 同源（都读 `GET /academy/staff` / `GET /academy/scouting`）。

**名额**：`MAX_STAFF_PER_TEAM = 5`（`api/src/api/staffs/staffs.service.ts:32`）现在把 `youth_coach` 也算在内，成年队满 5 人就雇不了青训教练，加球探后冲突更明显。本计划推荐把两个青训角色（`youth_coach` / `youth_scout`）从该上限剔除，改为「学院最多 2 名职员（1 教练 + 1 球探）」；不想动上限就把它提到 7（见 §11 第 2 条）。

两个角色都没有时，整页是两张 CTA 卡，不显示空表；解雇一律 0 违约金（青训职员不涉及买断）。

### 5.6 `/academy/scouting` 球探发掘（替代原 `/academy/signings` 招生）

**顶部一行（`HeaderStat` 风格）**：`球探 Lv2` / `本周 call 1 / 2` / `本周已招募 —` / `候选 2`。

**三段布局**

1. **球探卡**
   - 有球探：头像（`staff-portrait-catalog` 的 `youth_scout` 变体）+ 姓名 + Lv + 周薪 + 三个配额圆点（filled = 已用，描边 = 剩余）+ 主按钮「派遣球探（消耗 1 次）」。
   - 无球探：CTA「还没有球探 → 去职员页雇佣」，本页不显示候选区与派遣按钮。
   - 本周已招募：主按钮换成徽章「本周已招募，周日后重置」，`call` 与「招募」全部禁用。

2. **候选区**
   - 卡片网格 `sm:grid-cols-2 xl:grid-cols-3`；每张卡 = `AcademyPlayerRow` 的信息密度 + 前 4 项 `FogSkillBar` + `OVR 区间` +「招募」/「放弃」。
   - 「招募」在「本周已招 1 人」或 roster 已达 `capacity` 时禁用 + tooltip；招募成功 → 该卡移除、头部变「本周已招募」、`callsLeft` 立即归 0。
   - 「放弃」只删这一张卡，剩余 call 保留（Lv2/3 可以继续 `call` 换人）。
   - 候选按 `call` 顺序排列，不提供「刷新整批」——刷新就是再 call 一次。

3. **规则说明（默认折叠）**
   - 「球探等级决定每周 call 次数；每周只能招募 1 人；招募后当周封盘；每周重置（游戏内周日）。」

**空态**
- 未建院 → 开院 CTA（与 `/academy` 一致）。
- 有球探、0 候选、还有 call → 「派一次球探，看看这周有什么人」。
- 有球探、0 候选、0 call → 「本周 call 已用完，周日后恢复」。
- 已招募 → 「本周已招募 1 人，周日后可继续」。

**数据语义（后端契约）**

| 规则 | 落点 |
| --- | --- |
| call 次数 = 球探等级 | `team_academy.scout_calls_used` + `scout_call_week`；`weekKey` 变化时惰性归零（与 `obs_week` 同模式） |
| 每周最多 1 人 | `team_academy.recruit_week` = 签约当周 `weekKey`；等于当前周时 `callsLeft = 0`，`call` 返回 400 |
| 周日重置 | 游戏内周结算 = `seasonWeek()` 的 `weekKey` 变化；UI 文案统一「每周重置」，tooltip 注明「游戏内周日」 |
| 候选只活一周 | `youth_offer.expiresAt = endOfCurrentWeek()`；未处理的候选在周结算时连同 `academy_id IS NULL` 的 `youth_player` 行一起清理（见 §7） |
| 繁荣年 | `seasonIntakeBonus > 0` 时，每次 `call` 的候选保底 `potentialAbility >= 75`（`buildCandidate(team, 75)`），不再额外给数量 |
| 自动招生 | 删除：`generateIntake` 不再被任何路径调用；`YOUTH_INTAKE_SIZE` / `YOUTH_INTAKE_MAX` / `YOUTH_DRAW_CAP` 一并删除 |

## 6. 组件清单

| 文件 | 动作 | 说明 |
| --- | --- | --- |
| `web/src/components/academy/FogSkillBar.tsx` | 新建 | 四态条 + `aria-label`；props `{min,max,value,awareness,colorClass,barClass}` |
| `web/src/components/academy/FogLegend.tsx` | 新建 | 可折叠图例 |
| `web/src/components/academy/AcademySkillGrid.tsx` | 新建 | 复用 `skill-groups`，4/2 列 |
| `web/src/components/academy/AcademyPlayerRow.tsx` | 新建 | 照 `SquadPlayerRow` |
| `web/src/components/academy/AcademyPlayerList.tsx` | 新建（薄） | GlassPanel + 标题 + 排序，内部用 `AcademyPlayerRow` |
| `web/src/components/academy/AcademyIdentity.tsx` | 新建 | 用 `player-profile-primitives` 的 `initialsOf` / `MetaCell` / `StatTile`，视觉对齐 `PlayerIdentity` |
| `web/src/components/academy/AcademyStatTiles.tsx` | 新建 | 年龄 / 潜力 / 认知度 |
| `web/src/components/academy/AcademySkeleton.tsx` | 新建 | 对齐 `SquadSkeleton` |
| `web/src/components/academy/academy-sort.ts` | 新建 | 纯函数 + 选项表（综合 / 年龄 / 认知度 / 槽位），仿 `squad-sort.ts` 便于 jest |
| `web/src/components/academy/AcademyUi.tsx` | 保留改造 | 现有 `StatTile` / `RatingStars` / `ReadinessMeter` / `ScaledBar` / `ConfirmDialog` / `Toast` / `PageHeader` 继续用；`ScaledBar` 只留给球探候选卡 |
| `web/src/components/academy/AcademyScoutCard.tsx` | 新建 | 球探头像 / 等级 / 周薪 / 配额圆点 / 派遣按钮 / 已招募徽章 |
| `web/src/components/academy/AcademyCandidateCard.tsx` | 新建 | 候选卡：身份行 + 前 4 项 `FogSkillBar` + OVR 区间 + 招募 / 放弃 |
| `web/src/components/academy/ScoutQuota.tsx` | 新建（可内联） | 3 个圆点，`filled = used`，色盲下用描边粗细区分 |
| `web/src/components/squad/SquadPlayerList.tsx` | **不改** | 青训另写薄列表，避免动成年队调用点 |
| `web/src/app/[locale]/academy/squad/page.tsx` | 新建 | 两栏 |
| `web/src/app/[locale]/academy/squad/[id]/page.tsx` | 新建 | 由旧档案页迁移 |
| `web/src/app/[locale]/academy/players/[id]/page.tsx` | 改为 redirect | `redirect('/' + locale + '/academy/squad/' + id)` |
| `web/src/app/[locale]/academy/matches/page.tsx` | 新建 | 由 fixtures 迁移 + 历史 |
| `web/src/app/[locale]/academy/fixtures/page.tsx` | 改为 redirect | → `/academy/matches` |
| `web/src/app/[locale]/academy/staff/page.tsx` | 新建 | 两角色：青训教练 + 球探 |
| `web/src/app/[locale]/academy/scouting/page.tsx` | 新建 | 球探发掘（替代 signings） |
| `web/src/app/[locale]/academy/signings/page.tsx` | 改为 redirect | → `/academy/scouting` |
| `web/src/app/[locale]/academy/page.tsx` | 改造 | 瘦身 |
| `web/src/components/dashboard/Sidebar.tsx` | 改造 | 青训组 5 项 |
| `web/messages/{zh,en}.json` | 追加 | `youth.academy.fog.*`、`squad.*`、`staff.*`、`matches.*`、`scouting.*` 键；删除 `offers.*` 中不再使用的「抽卡」文案 |
| `api/src/database/migrations/1789650000000-AddAcademyScouting.ts` | 新建 | 枚举值 + `team_academy` 列 + 删 intake/draw 列 |

## 7. API 缺口

| 能力 | 现状 | 需要 |
| --- | --- | --- |
| 比赛历史（含比分） | **已具备**：`GET /academy/fixtures` 的 `recent` 已含 `id/season/week/kind/opponent/homeScore/awayScore` | 前端按 `homeScore`/`awayScore` 派生 W/D/L 即可，无需新端点 |
| OVR 区间 | `playerDto` 只给精确 `overall`（会泄漏迷雾） | `playerDto` / `offerDto` 改给 `overallRange: {min,max}`：用技能区间下界 / 上界各算一次 `calculatePlayerPWI`；`overall` 仅当 `awareness === 1` 时下发 |
| 训练揭示进度 | DTO 只给 `awareness` | 可选：`playerDto` / `offerDto` 加 `nextRevealIn: 3 - hits`（`YouthSkillFog.hits` 已在库里） |
| 球探状态 | 无 | `GET /academy/scouting`：`{ scout: {level, salary} \| null, callsTotal, callsUsed, callsLeft, recruitedThisWeek, candidates[] }` |
| 派遣球探 | 现有的 `POST /academy/offers/draw` 是固定 3 次/周、与球探无关 | `POST /academy/scouting/call`：读球探等级定上限，1 次 call 只生成 1 名候选；无球探 / 次数用完 / 本周已招募 → 400 |
| 招募 / 放弃 | `POST /academy/offers/:id/sign\|decline`（带 `drawsLeft` 语义） | 改名 `POST /academy/scouting/candidates/:id/sign`、`DELETE /academy/scouting/candidates/:id`；签约写 `recruit_week = weekKey` |
| 球探雇佣 | 只有 `POST /staff/hire`，且不会写 `team_academy.scout_staff_id` | `POST /academy/scout/hire {level}`（1-3；同角色已存在则升级，补交新签约费）、`DELETE /academy/scout`（解雇 + 清空本周候选） |
| 青训教练雇佣 | 现为「先 `/staff/hire` 再 `/academy/coach`」两步 | 合并为 `POST /academy/coach/hire {level}` + `DELETE /academy/coach`；旧的 assign 端点保留给「改派已有职员」 |
| 学院职员一览 | 散在 `GET /academy` 的 overview 里 | `GET /academy/staff`：教练 + 球探 + 周薪合计 + 学院职员上限 |
| 过期候选清理 | 只在「下一次生成招生」时顺手清 | 周结算（`youth.processor.ts` 的 `settleWeek`）删除 `academy_id IS NULL` 且无 OPEN offer 的 `youth_player`，以及过期 offer |
| 下线 | `GET /academy/offers`、`POST /academy/offers/refresh`、`POST /academy/offers/:id/sign`、`POST /academy/offers/:id/decline`、`POST /academy/offers/draw` | 全部删除；web 是唯一消费者 |
| 其余 | 齐全 | 不需要改动 |

**迁移 `1789650000000-AddAcademyScouting`（一次到位，避免半状态）**
1. `ALTER TYPE "public"."staff_role_enum" ADD VALUE IF NOT EXISTS 'youth_scout'`（必须是本迁移第一条；PG 12+ 允许在事务内加值，但同一事务内不得使用该值，所以列与回填放后面、不写 `youth_scout` 数据）。
2. `team_academy` 加 `scout_staff_id uuid NULL`（FK → `staff.id`，`ON DELETE SET NULL`）、`scout_call_week int NOT NULL DEFAULT 0`、`scout_calls_used int NOT NULL DEFAULT 0`、`recruit_week int NOT NULL DEFAULT 0`。
3. `team_academy` 删 `intake_week`、`draw_week`、`draws_this_week`（这三列只服务旧的自动招生，无历史价值）。
4. `down()` 反向：加回三列、删四列、删枚举值（PG 18 支持 `DROP VALUE`；若目标库低于 PG 18 则 down 写 no-op 并在注释里说明）。

**枚举同步清单**（加 `StaffRole.YOUTH_SCOUT` 时必须一次改完）
- `libs/database/src/entities/staff.entity.ts` 的 `StaffRole`；
- `api/src/api/staffs/staffs.service.ts`：`hire` 对 `YOUTH_SCOUT` 只接受 `level <= 3`，并纳入「同一 role 只能一个」的既有校验；
- `api/src/api/staffs/staff-portrait-catalog.ts`：补 ≥5 个 `youth_scout` 变体（`staff-portrait-catalog.spec.ts` 会断言）；
- `libs/database/src/entities/coach-player-assignment.entity.ts` 的 `Record<StaffRole, string | null>` 补键；
- `getTrainingCategoryForRole` 对 `YOUTH_SCOUT` 返回 `null`（球探不参与训练）；
- 成年队 `web/src/app/[locale]/staff/page.tsx` 的列表要过滤掉两个青训角色，否则会渲染成未知 role。

## 8. 任务拆分与估算

| 阶段 | 任务 | 估时 |
| --- | --- | --- |
| P0 | 路由迁移 + 三个 redirect（players / fixtures / signings）+ Sidebar + i18n 骨架 | 0.5d |
| P0 | 迁移 `1789650000000` + 实体列 + `StaffRole.YOUTH_SCOUT` 同步清单（枚举 / 画像 / 指派表 / 角色校验） | 0.5d |
| P0 | 球探后端：`GET /academy/scouting`、`call`、`candidates/:id` 签约与放弃、`scout/hire`、`DELETE /academy/scout`、`GET /academy/staff` | 1d |
| P0 | 职员名额调整（青训角色不占 5 人）+ `hire` 等级校验 + 周结算清理过期候选 | 0.5d |
| P0 | `FogSkillBar` / `FogLegend` / `AcademySkillGrid` + 四态快照 | 0.75d |
| P0 | `/academy/squad` 两栏 + `AcademyPlayerRow` / `AcademyPlayerList` / `AcademyIdentity` | 1d |
| P0 | `/academy/squad/[id]` 档案迁移 | 0.5d |
| P0 | 后端 `overallRange` + 前端排序（球探候选卡也依赖它） | 0.25d |
| P1 | `/academy/scouting` 页（球探卡 + 候选卡 + 四种空态） | 0.75d |
| P1 | 仪表盘瘦身 + `/academy/staff` 两角色（聘用 / 升级 / 解雇） | 1d |
| P1 | `/academy/matches`（含历史） | 0.75d |
| P2 | 收窄动画 / 图例 / a11y / 移动端折叠 / `nextRevealIn` | 0.5d |

合计约 **8.0d**：其中球探改造（迁移 + 后端 + 名额）2.5d，UI 同构与迷雾 4.5d，比赛页与体验层 1.0d。P0 全部完成才算「功能不缺」——球探后端与 `overallRange` 都在 P0，否则前端拿到的是旧招生接口。

## 9. 风险与取舍

- **复制 vs 泛化**：`SquadPlayerList` 泛型化能省 ~80 行，但会动到成年队训练页的调用点；计划选择「青训另写薄列表」，把回归风险压到 0。
- **迷雾 vs 可读性**：列表行绝不铺全部技能，只给 OVR + 认知点，否则 10 根虚线条读不出信息。
- **区间中点泄漏**：任何地方不得由 `min/max` 反推中位数展示（雷达、按具体技能值排序都不行）。不提供按单项技能排序；综合排序用展示区间的中点，与展示信息等价。
- **动画噪声**：同时揭示多行时只闪一次，不逐行错峰播放。
- **i18n**：`web/messages/*.json` 约 3000 行，**禁止整文件读后写回**；只用 `tools.edit` 在唯一锚点插入，并用 `node -e JSON.parse` 校验。
- **每周 1 人的手感**：Lv1 球探一周只有 1 次 call，call 到平庸候选就得等下周。这是刻意取舍——球探等级买的是「选择权」（多几次机会挑人），不是「产量」。若测试觉得惩罚过重，P2 再加「放弃后可补 1 次」的缓冲，但不要默认放开。
- **签约即封盘**：`sign` 成功当刻 `callsLeft` 归 0，所以按钮必须写清「本周只剩这一次招募」并做二次确认，避免玩家以为签完还能继续 call。
- **候选泄漏**：候选卡与 `offerDto` 同源，`overallRange` 修复必须先于 `/academy/scouting` 上线，否则球探页会把精确 `overall` 直接卖给玩家。
- **枚举迁移顺序**：`ALTER TYPE ... ADD VALUE` 必须是迁移第一条，且同一事务内不得使用该值；历史迁移 `1789550000000-RestoreYouthCoachRole` 已经踩过一次。
- **职员上限语义变更**：把青训角色移出 `MAX_STAFF_PER_TEAM` 会让已有 5 名成年队职员的球队瞬间多出 2 个名额，财政侧要确认不会出现「一口气雇满、工资爆炸」；若担心，改为上限 7 并保留统一计数。

## 10. 验收

命令：
- `cd web && npx tsc --noEmit`
- `cd web && pnpm lint`
- `cd web && pnpm build`（五个青训路由 + 三个 redirect 都能构建）
- 后端（本轮必须全跑）：`cd libs/database && npx tsc`、`cd api && npx tsc --noEmit`、`cd orchestrator && npx tsc --noEmit`
- jest：`api` 的 academy 4 suites + `staffs` 相关 + 依赖装配 guard；`orchestrator` 的 `youth.processor.spec` + `scheduler-module-wiring.spec`
- 迁移：`cd api && pnpm migration:up` 后确认 `team_academy` 有 `scout_*` / `recruit_week`、无 `intake_week`/`draw_week`/`draws_this_week`，且 `staff_role_enum` 含 `youth_scout`

手动矩阵：
1. 未建院：`/academy` 只显示 CTA，`/academy/squad` 也显示 CTA（不 500）。
2. 建院后：仪表盘 4 格数字与 `/academy/squad` 人数一致。
3. 阵容页：未选中时右栏空态；点行选中；点姓名进 `/academy/squad/[id]`；键盘 Enter / Space 可选中。
4. 迷雾四态：至少一名球员同时出现 `?` / 宽区间 / 窄区间 / 精确；每态有 `aria-label`；色盲模式下靠纹理仍可区分。
5. 观察：花 1 点体测后，被揭示行收窄并高亮 2 秒，点数减 1；点数不足时按钮禁用。
6. 档案页刷新可直接打开（不依赖列表状态）。
7. 旧链接 `/academy/players/123`、`/academy/fixtures` 均 302 到新路由。
8. 375px 宽度下两栏折叠为单栏，列表在上。
9. 球探：雇 Lv2 → `/academy/scouting` 显示 `2 / 2`；call 两次后按钮禁用；招募一张卡后变「本周已招募」且 call 与其余卡的招募按钮全部禁用。
10. 周重置：把库里 `scout_call_week` / `recruit_week` 改成上一周（或推进 `GAME_START_DATE` 一周）后刷新，次数与「已招募」都回到初始值。
11. 无球探打开 `/academy/scouting` 只显示「去职员页雇佣」，不 500；`/academy/signings` 302 到 `/academy/scouting`。
12. 周结算后过期候选被清掉：`SELECT count(*) FROM youth_player WHERE academy_id IS NULL` 归零。
13. 球探 Lv4 / Lv5 雇佣被拒（400），青训教练 Lv5 仍可雇。
14. 成年队 5 名职员时仍能雇青训教练与球探（若采纳「青训角色不占上限」）；成年队职员页不出现这两个角色。

## 11. 待确认

1. **球探定价**：沿用 `STAFF_SALARY`（Lv1/2/3 = 500/2,000/8,000 周薪，签约费 5,500/22,000/88,000）。Lv3 的 88k 签约费相对「每周 3 次 call」可能偏贵；替代方案是青训专用表（周薪 500/1,500/4,000，签约费 5k/15k/40k，仍按 11 周折算）。建议先按现有表上线，观察一周数据再调。
2. **职员名额**：推荐「`youth_coach` / `youth_scout` 不占 `MAX_STAFF_PER_TEAM`，学院另设 2 人上限」；备选是把总上限提到 7。前者语义更干净，后者改动最小。
3. **升级方式**：现计划为「补交全额新签约费、旧费不退、降级须先解雇」。是否改成「补差价」或允许降级退款？涉及财政流水，建议保持简单。
4. **繁荣年**：原实现是额外 2-3 个高潜候选；改为「每次 call 保底 `potentialAbility >= 75`」。如果希望保留「数量感」，可以改成「繁荣年内 call 不消耗次数」——但这会与「每周 1 人」冲突，倾向保底潜力。
5. 阵容页右栏是否需要「训练槽」快捷开关（现在只能在仪表盘设置）——计划 P1 加。
6. 比赛历史是否要进球者 / 最佳球员——先只给比分与结果。
7. `nextRevealIn` 是否值得加：不加则情报卡只显示「已揭示 N 项」，加了能显示「再 2 次训练」。建议加。