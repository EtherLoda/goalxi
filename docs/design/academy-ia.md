# 青训学院 IA 重塑与「附属队」数据模型

状态：提案（2026-11-17）；**2026-11-18 部分落地**。前置：RFC 0002 M0-M3 已落盘（见 docs/design/youth-academy-dev-plan.md）。

> **2026-11-18 状态更新**
> - 用户否决了 §5 的方案 B（单表 `player` + `academy_id` + 生成列），改为独立 `youth_player` 表（迁移 `1789630000000-SplitYouthPlayers`，见 dev-plan §14.1）。本文 §5 仅作决策记录保留。
> - 后端 `POST /scouts/*` 全链路已删除（controller/service/module/narrative/spec、周度 cron、onboarding seed、前端 `scouts` 命名空间与 `youth.scouts` i18n）。
> - 五页 IA 重组**已落地（2026-11-18）**：`/academy`（仪表盘）、`/academy/squad`、
>   `/academy/squad/[id]`、`/academy/matches`、`/academy/staff`、`/academy/scouting`；
>   旧路由 `/academy/players/[id]`、`/academy/fixtures`、`/academy/signings` 保留
>   server-component 重定向。侧栏「青训」组一度改为五入口，2026-11-18 收为三入口（见下条）。落地细节见 dev-plan §15。
> - **招生改为球探发掘**（2026-11-18，用户 m03070）：删除「每周自动生成候选 + 3 次抽卡」，改为雇佣球探（Lv1-3）后每周 `call` 1/2/3 次、每周最多招募 1 人、招募后当周封盘、周重置；`/academy/signings` 已由 `/academy/scouting` 取代，职员页扩为「青训教练 + 球探」（迁移 `1789650000000-AddAcademyScouting`）。规格见 `academy-ui-rework-plan.md` §5.5 / §5.6。
> - **UI 重组计划已另起文件**：`docs/design/academy-ui-rework-plan.md`（2026-11-18）——成年队结构镜像 + 迷雾可视化规格。本文 §3 / §4 / §7 的页面与组件部分以其为准。
> - **设施维度已移除**（2026-11-18，迁移 `1789640000000-RemoveAcademyFacility`）。下文 §3 的设施卡、§5 的 `POST /academy/facility` 缺口、§6 的设施升级数值与 §7 的 P2 设施条目全部作废。
> - **仪表盘删除**（2026-11-18，用户 m03676）：`/academy` 改为 redirect 到 `/academy/squad`，侧栏青训组去掉「仪表盘」；未建院 CTA 抽成共享组件 `web/src/components/academy/AcademyFound.tsx`，阵容/比赛/职员/球探四页都渲染它；改名移到阵容页标题，名人堂前三移到阵容页右栏空态。**职员页重做为成年队 `web/src/app/[locale]/staff/page.tsx` 的样式**：两张 `aspect-[4/5]` 头像卡（等级徽章、周薪、合同到期、更换/解雇）、虚线空位卡、聘用弹窗（1-3 级，签约费=周薪×11）与解雇弹窗（青训职员零违约金，`staffs.service.ts:333`）。
> - **迷雾收为二态 + 叫球探对话框**（2026-11-18，用户 m04189）：每项技能只有「未知 / 已知」，已知时同时显示精确的当前值与潜力值，`skillInterval` 与 `overallRange` 全部删除（`overall` 回到单值）；`known` 只取 0/1，旧的 1/2/3 在 `normalizeYouthFog` 里归一。一次 `call` 直接揭示 3 项技能，并在新候选出现时弹出 `ScoutPitchDialog`（打字机逐字念球探的报告，底部「拒绝 / 同意」）。细节见 dev-plan §15.2。
> - **球探页并入职员页**（2026-11-18，用户 m04101）：「叫球探」不再有独立页面——球探卡的等级徽章下方是主按钮「叫球探」（显示当周剩余次数，签下一人后禁用），卡片下方是「本周候选」区（候选卡含迷雾技能网格、签约/放弃）。`/academy/scouting` 改为 redirect 到 `/academy/staff`，`/academy/signings` 直接 redirect 到 `/academy/staff`；侧栏青训组降为三入口（squad / matches / staff）。
> - **候选只走打字机对话框**（2026-11-18，用户 m04400）：职员页卡片下方的「本周候选」列表整个删除，「叫球探」改为球探卡底部的 📞 图标按钮（在「更换」左侧）。点一次呼叫，新候选直接弹出 `ScoutPitchDialog`（打字机叙述 + 拒绝/同意）；刷新页面时未决定的候选会自动重开。
> - **候选报告精简**（2026-11-18，用户 m04484）：对话框去掉位置 / 年龄 / OVR 那一行；技能只显示整数（6.54 → 6）；每次 call 揭示两项技能（当前 + 潜力）；候选自带特技时只有一半概率被球探看到（`specialty_revealed`，迁移 `1789660000000`）。
> - **青训不再暴露总评**（2026-11-18，用户 m04826）：阵容详情卡删掉位置 / 探查度 chip 与整条动作栏（准备度条、训练名额、详情、提拔、解约），三格 `MetaCell` 改为「年龄 / 探索度 / 潜力」；`AcademyPlayerDto` 与 `offerDto` 一并删除 `overall` 与 `readiness`（PWI 由半隐藏技能算出，不属于可展示信息），档案页的「综评 / 准备度」两块统计也换成探索度。阵容排序去掉「综合」、默认按探索度，表头平均综合换成平均探索。潜力档改为中英文（`youth.academy.potentialTiers`），提拔 / 解约入口仍在档案页。训练相关入口等用户后续指示。
> - **阵容页按成年队重做 + 迷雾三态**（2026-11-18，用户 m04567）：`/academy/squad` 与 `/academy/squad/[id]` 改用成年队 `SquadPlayerRow` / `PlayerIdentity` 版式（96px 头像、`MetaCell` 三格年龄 / 综合 / 潜力、4 列分类技能网格），体能 / 状态 / 经验 / 周薪一律不显示。迷雾把 `current` 与 `potential` 拆成两个独立揭示位：两侧都未知的技能行**整行不渲染**，只知当前画实色条，只知潜力画虚色条，都知则画双层条；训练与满场只揭当前、录像揭上限，一次 `call` 给 2 个当前 + 2 个潜力。细节见 dev-plan §15.2。
范围：青训前端信息架构、old scout 页退场、`is_youth` 标记的长期风险与替代方案。

---

## 0. 触发

用户 m02438 三点：

1. 删除旧的球探页（侧栏「球探」项）。
2. 青训页面按成年队的结构重组：阵容 / 比赛 / 职员 / 仪表盘。
3. 确认青训队是否应当作为主队的附属队；担心 `player.isYouth` 这种标记后期会出问题。

---

## 1. 本次已执行

- 删除 `web/src/app/[locale]/scouts/page.tsx`、`web/src/components/scout/ScoutCard.tsx`、`web/src/components/scout/ScoutCard.module.css`。
- `web/src/components/dashboard/Sidebar.tsx` 的「青训」组去掉「球探」项，只留「青训」。
- 未删除后端：`POST /scouts/*` 仍在（`api/src/api/scouts/`）。

事实说明（避免误解）：被删的页面并不是青训专用页。它自己的文件头写的是
「ScoutCard — single dossier for a 17-18 year-old candidate about to be signed into the senior squad」，
即**成年队**的球探抽卡收件箱，只是沿用了 `youth.scouts` 的 i18n 命名空间。删除后：

- 球探抽卡（`WEEKLY_DRAW_CAP = 3`）不再有 UI 入口；
- `onboarding.processor` 种下的 `seedSeniorScoutCandidate` 候选也无处查看；
- 但 `POST /scouts/*` 仍可用，若以后要保留成年球探，应作为「转会」的子页重建，而不是挂在青训组下。

---

## 2. 现状

| 路由 | 现在装了什么 | 问题 |
|---|---|---|
| `/[locale]/academy` | 4 个统计块 + 完整名单 + 名额 + 本周 + 教练 + 名人堂 | 一页装了 4 件事，名单和名额应该独立成「阵容」 |
| `/[locale]/academy/signings` | 招生候选 + 抽卡 | 位置正确，保留 |
| `/[locale]/academy/players/[id]` | 档案：迷雾 / 准备度 / 情报 / 承诺 / 训练史 | 路由不在「阵容」下，和成年队 `/players/[id]` 的结构不对应 |
| `/[locale]/academy/fixtures` | 本周预约 / 入池 / 邀请 / 历史 | 命名与成年队 `/matches` 不一致 |
| （无） | 职员 | 教练指派塞在仪表盘里，没有独立职员页 |

---

## 3. 目标 IA（与成年队同构）

成年队：仪表盘 `/dashboard` → 阵容 `/teams/squad` → 比赛 `/matches` → 职员 `/staff`；球员档案 `/players/[id]`。
青训照抄这个顺序与命名：

| 侧栏项 | 路由 | 一句话职责 |
|---|---|---|
| 仪表盘 | `/[locale]/academy` | 这周要做什么、进展如何 |
| 阵容 | `/[locale]/academy/squad` | 名单、3 个训练名额、提拔/解约 |
| （无侧栏）球员档案 | `/[locale]/academy/squad/[id]` | 单个球员的全部信息 |
| 比赛 | `/[locale]/academy/matches` | 订比赛、看比分 |
| 职员 | `/[locale]/academy/staff` | 青年教练、评级 |
| 招生 | `/[locale]/academy/signings` | 本周候选与签约 |

规则：

- 每个入口只回答一个问题；仪表盘不再重复名单。
- 侧栏「青训」组从 1 项变成 5 项，顺序 = 仪表盘 / 阵容 / 比赛 / 职员 / 招生。
- 档案不进侧栏，从阵容行点进去（与成年队一致）。
- `/academy/fixtures` 重命名为 `/academy/matches`，旧地址 308 到新地址一个赛季。

---

## 4. 每页内容

### 4.1 仪表盘 `/academy`

- 顶部：学院评级（星 + 点数条）、容量、本周训练进度。
- 「本周待办」三张：未填满 3 个名额 / 未订本周比赛 / 还有未处理的招生候选（有才显示）。
- 下一场：对手、主客、时间、预计强度。
- 名人堂最近 3 人（链接到完整榜单）。
- 未开启学院时保持现在的「开启青训」引导卡。

### 4.2 阵容 `/academy/squad`

- 名单表：位置 / 年龄 / OVR / 准备度 / 本周是否在名额 / 最近一次训练；列与成年队阵容页对齐。
- 右侧 3 个名额卡（保存一次提交，现有 `PATCH /academy/slots`）。
- 行内操作：放进名额、提拔、解约（确认弹窗）。
- 表头右侧「招生」按钮 → `/academy/signings`。
- 空状态：11 人以下时提示「本周可以招生」。

### 4.3 档案 `/academy/squad/[id]`

现有四个卡原样搬：能力探查（未知虚线 / 已知双层条）、准备度与潜力、情报采集（体测 1 / 录像 2）、承诺、训练记录。新增「返回阵容」。

### 4.4 比赛 `/academy/matches`

现有 fixtures 页原样搬：本周请求状态 / 加入匹配池 / 邀请对手 / 收到的邀请 / 最近比分。

### 4.5 职员 `/academy/staff`

- 青年教练卡：当前教练（姓名 / 等级 / 乘数说明）、可指派列表（`overview.availableCoaches`）、解雇、`/{locale}/staff` 的聘用入口。
- 评级卡：rating_points、本季来源明细（提拔 ×20 / 首发 ×1 / 青训胜 ×5 / 违约 −10）。

### 4.6 招生 `/academy/signings`

不变（已含招生大年横幅与抽卡）。

---

## 5. 后端缺口

| 缺口 | 现状 | 方案 | 成本 |
|---|---|---|---|
| 青年教练聘用 | `POST /staff/hire { role: 'youth_coach', level }` 已支持，`role already filled` 已落实 D13 | 职员页直接调这个端点 + `POST /academy/coach` 指派 | 0（前端） |
| 阵容页字段 | `GET /academy/players` 已返回全部所需 | 无 | 0 |


---

## 6. 青训队是不是「附属队」

### 6.1 现状

- 概念上已经是附属队：`team_academy` 与 `team` 1:1（`team_id` 唯一），一个学院只属于一个俱乐部；青训赛的 `match` 行也是「俱乐部 vs 俱乐部」，`is_youth = true`、`league_id = null`。
- 数据上不是独立的队：球员仍在 `player` 表，靠 `is_youth` 布尔区分；球员的 `team_id` 直接指向**俱乐部**，不指向学院。
- 因此「谁属于青训」没有数据库约束，只有代码约定：`is_youth = true` 且 `team_id` 是某个有学院的队。

### 6.2 这个担心的真实证据

不是假设，仓库里已经有信号：

- `api/src/senior-match-scope.guard.spec.ts` 这个守卫之所以存在，就是因为「查询忘写 `is_youth: false`」会静默把青训混进成年数据；
- 为了让它转绿，一次性手工补了 20 处过滤，分布在 `match-live.scheduler.ts`、`match.service.ts`、`stadium.service.ts`、`stats.service.ts`、`schedule.generator.ts`、`league-award.service.ts`、`match-scheduler.service.ts`、`season-scheduler.service.ts`、`season-transition.service.ts`；
- 守卫只覆盖 `match`。`player` 侧的读取方（工资结算、能力衰退、状态恢复、训练、转会列表、统计、生涯）目前没有等价守卫，漏一个就是「青训球员被成年队系统处理」。

至今没炸，是因为青训工资为 0、且退役/衰退按年龄筛选，但这是运气，不是结构。

### 6.3 三个方案

| | A 维持现状 | B 学院 FK + 派生标记（推荐） | C 拆独立青年球员表 |
|---|---|---|---|
| 权威来源 | `player.is_youth` 布尔 | `player.academy_id` 外键，`is_youth` 由它派生 | `youth_player` 独立表 |
| 隔离强度 | 靠每处查询自觉 | 靠外键 + 守卫，漏写会留下 `academy_id` 可查 | 物理隔离，不可能漏 |
| 迁移成本 | 0 | 迁移 + 3 个写入点 + 守卫扩展 ≈ 1-1.5 天 | 复制 20+ 列、晋升搬迁、engine/stats/career 双类型 ≈ 1-2 周 |
| 回归风险 | 持续存在 | 低（`is_youth` 仍是生成列，旧查询不改也能跑） | 高（RFC 0001 刚把两张表合并） |
| 未来扩展 | 差 | 好（学院产出、二次分成、名人堂都按 `academy_id` 归属） | 一般 |

### 6.4 推荐：B（不动表结构的大改）

具体三步：

1. **加列**：`player.academy_id uuid NULL`，FK → `team_academy.id`，`ON DELETE SET NULL`。
2. **回填**：`UPDATE player p SET academy_id = ta.id FROM team_academy ta WHERE ta.team_id = p.team_id AND p.is_youth = true`。
3. **把 `is_youth` 变成生成列**：`GENERATED ALWAYS AS (academy_id IS NOT NULL) STORED`（TypeORM 侧 `insert: false, update: false, generatedType: 'STORED'`），旧代码读 `isYouth` 完全不用改；写入点从「置 bool」改为「置/清 `academyId`」。

收益：

- 阵容查询变成 `academy_id = :id`，不再需要「team + flag」两条件；
- 学院被删（未来的「关闭青训」）→ 球员 `academy_id` 自动置空，不会留下幽灵青训；
- 「学院产出」有了长期归属（名人堂、二次分成都能用它）；
- 守卫可以从 `match` 推广到 `player`：所有 `playerRepository.find/findOne/count` 必须带 `academyId` / `isYouth` / `id`，否则测试失败。

**不做**：不在 `team` 表里给学院建一行「青年队」。那会让 85 个联赛、1360 支队的联赛/积分/赛程查询全部多出一种「没有联赛的队」，代价远大于收益。

### 6.5 为什么否 C

`player` 表有 20+ 列（技能、潜力、合同、状态、生涯、专长、迷雾、二次分成…），`engine`、`stats`、`career` 都按「一个球员一条记录」写。拆表意味着晋升时要整行搬迁、两套 DTO、两套查询；而 RFC 0001 刚刚把 `youth_player` 合并进 `player`。收益是「物理上不可能漏」，但 B 的生成列 + 守卫已经覆盖了绝大多数漏法。

---

## 7. 实施顺序

| 阶段 | 内容 | 估时 |
|---|---|---|
| P0 ✅ | 删球探页与侧栏项 | 已完成 |
| P1 | 路由重组：`/academy/squad`、`/squad/[id]`、`/matches`（由 fixtures 改名）、`/staff`；仪表盘瘦身；侧栏 5 项；i18n 增补 | 0.5 天 |
| P2 | 职员页经济数值标定 | 0.5 天 |
| P3 | `player.academy_id` 迁移 + 生成列 + 3 个写入点 + `player` 守卫 + 回归测试 | 1-1.5 天 |
| P4 | 视觉走查：五页与成年队 page shell 对齐（间距、表头、空状态） | 0.5 天 |

合计 ≈ 3 天。P1 与 P2 可并行，P3 独立于前端。

---

## 8. 非目标

- 不建独立的青年队 `team` 行、不做青年联赛/升降级（D18 之外仍然每周一场）。
- 不做多青年教练槽位（D13 保持 1 名）。
- 不在本次恢复球探抽卡；若恢复，入口放 `/transfers` 下。
- 不重写比赛页的预约逻辑（现有 pool/invite 已符合蓝图）。

---

## 9. 待拍板

1. 数据模型：已定为独立 `youth_player` 表（方案 B 被否决，2026-11-18）。
2. 成年球探抽卡：后端端点已彻底删除（2026-11-18）。
