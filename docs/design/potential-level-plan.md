# 潜力 20 档改造计划（v1）

> 状态：设计稿
> 日期：2026-11-23
> 起因：转会比较（`transfer-compare-plan.md`）需要和技能同一刻度的潜力；现有 5 档 `PotentialTier` 太粗，`potentialAbility` 被弱项和定位球拉低，满分 100 基本到不了。

---

## 1. 决策记录

| # | 决策 | 结论 |
|---|---|---|
| P1 | 潜力刻度 | **0–20 档**，名称复用 `skill-tier.ts` 的 21 级标签（L0–L20） |
| P2 | 旧 5 档 | **全部替换**：`PotentialTier`（LEGEND / ELITE / HIGH_PRO / REGULAR / LOW）退役，API、青训、球探、前端统一用 `potentialLevel` |
| P3 | 潜力公式 | **改公式（方案 A）**：PA = 最高 4 项技能潜力的平均值（不含定位球）÷ 20 × 100；`potentialLevel = floor(top4 平均值)` |
| P4 | 目标分布 | **方案 C**：峰值在 12–13 档，16 档以上约 7%（见第 3 节） |
| P5 | 分布适用范围 | 成年球员生成器、高级球探、青训入学候选**都用方案 C**；只有建队初始青训阵容保留偏弱的旧参数 |
| P6 | 门将 | 和外场**同一套**公式和比例 |
| P7 | 已有数据 | 开发阶段，**直接按新公式重算**，不保留旧值 |
| P8 | 球探等级 | **和潜力无关**，只决定次数。球探生成器的潜力分布固定，不随等级变化 |
| P9 | 青训升级打分 | `promotionRatingPoints` **按 0–20 档重新定**（见 6.2 草案） |
| P10 | PWI 潜力系数 | **先不调**，上线后看 PWI 整体变化再定 |

---

## 2. 新公式

```ts
// libs/database/src/services/potential.ts
const NON_SET_PIECE_GROUPS = ['physical', 'technical', 'mental'] as const;

export function topSkillValues(skills: PlayerSkills, n = 4): number[] {
  // 取 physical / technical / mental 的全部数值，降序取前 n 项
}

export function calculatePotentialAbility(skills, isGoalkeeper): number {
  const avg = mean(topSkillValues(skills, 4));        // 0–20
  return clamp(Math.round((avg / 20) * 100), PA_MIN, PA_MAX);
}

export function derivePotentialLevel(skills): SkillTierLevel {   // 0–20
  return clamp(Math.floor(mean(topSkillValues(skills, 4))), 0, 20);
}
```

- `potentialAbility`（0–100）**保留为内部值**：PWI 的 `potentialFactor`、生成器仍在用。
- 玩家看到的只有 `potentialLevel` + 标签（如「顶尖（12）」）。
- `isGoalkeeper` 参数保留签名，新公式下不再需要区分天花板（`PA_MAX_RAW` 可删除）。

---

## 3. 生成器参数（方案 C）

`api/src/utils/player-generator.ts`：

| PlayerTier | 抽取概率 旧 → 新 | `TIER_MEANS` 旧 → 新 |
|---|---|---|
| LEGEND | 1 → **0.5** | 18 → 18.8 |
| WORLD_CLASS | 5 → **2.5** | 16 → 16.8 |
| SUPERSTAR | 8 → **6** | 15 → 15.8 |
| STAR | 10 → **11** | 14 → 14.8 |
| REGULAR | 20 → **22** | 12 → 12.8 |
| ROTATION | 20 → **22** | 11 → 11.8 |
| BACKUP | 15 | 10 → 10.8 |
| PROSPECT | 13 | 8 → 8.8 |
| FRINGE | 6 | 6 → 6.8 |
| AMATEUR | 2 | 4 → 4.8 |

`TIER_IMPACT` 不变。`randomTier()` 改成按表累加（概率和为 100），不再写死阈值。

模拟结果（3 万名成年新球员，新公式）：

| 档 | ≤9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19–20 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 比例 | 14.2% | 8.0% | 12.5% | **20.4%** | **18.6%** | 11.1% | 7.9% | 4.9% | 1.8% | 0.5% | 0.1% |

`determineTier()`（PA → 9 级内部档）的阈值依赖旧 PA 口径，改为按 `potentialLevel` 判断或删除（只剩报告用途）。

---

## 4. 影响面清单

| 位置 | 现状 | 改动 |
|---|---|---|
| `libs/database/src/services/potential.ts` | 5 档枚举、阈值、`derivePotentialTier`、旧 PA 公式 | 新公式 + `derivePotentialLevel`；删除 `PotentialTier` 相关导出 |
| `libs/database/src/services/potential.spec.ts`、`formula-consolidation.spec.ts` | 断言 5 档和旧 PA | 重写断言 |
| `api/src/utils/player-generator.ts` | 输出 `potentialTier`；旧概率和均值 | 方案 C 参数；输出 `potentialLevel` |
| `libs/database/src/services/scout-generator.ts`、`senior-scout-generator.ts`、`scout-candidate.entity.ts` | 按 5 档目标档生成；候选 JSONB 存 `potentialTier` | 目标档改成 `potentialLevel` 区间（球探等级 → 档区间，规则单独定，P5） |
| `libs/database/src/services/youth-meta.ts` | `promotionRatingPoints(potentialTier, ca)` | 入参改 `potentialLevel`，打分表重定 |
| `libs/database/src/services/team-onboarding-generator.ts` | 使用 5 档 | 跟随生成器 |
| `api/src/api/academy/academy.service.ts`（12 处） | 返回 `potentialTier`（含迷雾时为 null） | 返回 `potentialLevel`，迷雾逻辑不变 |
| `api/src/api/player/player.service.ts` | 返回 `potentialTier` | 返回 `potentialLevel` |
| `web/src/lib/api.ts`（4 处类型） | `potentialTier: string \| null` | `potentialLevel: number \| null` |
| `web/src/app/[locale]/academy/squad/page.tsx`、`squad/[id]/page.tsx`、`players/[id]/page.tsx` | 5 档徽章 + 按 5 个字符串排序 | 显示技能刻度标签；按数值排序 |
| `web/messages/zh.json`、`en.json` | 5 档文案 | 复用技能刻度文案 |
| `web/src/data/manual/*/A3-tier-labels.md`、`04-player-attributes.md`、`help/faq.*.json` | 描述 5 档 | 更新为 20 档 |
| 数据库 | `scout_candidate` JSONB 里的 `potentialTier`；`player.potential_ability` | 开发库重算脚本（P7）；候选 JSONB 清空或重算 |

---

## 5. 实施顺序

1. **potential.ts**：新公式 + `derivePotentialLevel` + 单测（保持旧导出一轮，标 `@deprecated`，避免一次性编译失败）。
2. **生成器**：方案 C 参数；在单测里跑一次 2 万样本，断言 12–13 档为峰值、16+ 在 5%–10%。
3. **API 层**：academy / player / scout 改为输出 `potentialLevel`。
4. **球探 & 青训规则**：重定「球探等级 → 档区间」和 `promotionRatingPoints`（需单独确认数值）。
5. **前端**：类型、徽章、排序、文案、手册。
6. **清理**：删除 `PotentialTier` 及旧导出；开发库重算脚本 `api/scripts/recompute-potential.ts`。
7. 更新 `transfer-compare-plan.md`：潜力容差改为档数（年轻 ±1 档，中间 ±2 档）。

---

## 6. 球探与青训

### 6.1 球探（P8）

- `ScoutTier = PotentialTier` 退役。`tierDistribution` 只作为**生成参数**（选均值和影响系数），不再输出给 API。
- 球探候选的 `potentialLevel` 一律由 `derivePotentialLevel(potentialSkills)` 算出，和成年球员同一口径。
- `scout_candidate` JSONB 里的 `potentialTier` 改为 `potentialLevel`；开发库已有候选清空重生成。
- 球探等级只影响次数，所以生成参数是**一份固定配置**，潜力分布**和成年生成器（方案 C）一致**（已确认）。

### 6.2 青训升级打分（P9，已定）

旧规则：按 5 档给 5 / 15 / 30 / 50 / 80 分，再加 0–10 分当前能力。
新规则：按 `potentialLevel` 两档一组查表；**10 档及以下不给分**，避免批量提拔低潜力球员刷评分。

| potentialLevel | ≤10 | 11–12 | 13–14 | 15–16 | 17–18 | 19–20 |
|---|---|---|---|---|---|---|
| 潜力分 | 0 | 5 | 15 | 25 | 35 | 50 |

```ts
export const PROMOTION_POINTS_BY_LEVEL: ReadonlyArray<readonly [number, number]> = [
  [19, 50], [17, 35], [15, 25], [13, 15], [11, 5],
]; // level >= threshold → points；都不满足 → 0
```

当前能力加分：`currentAbility` 改用同一口径（最高 4 项**当前**技能平均 ÷ 20 × 100），0–10 分。
**潜力分为 0 时，能力加分也为 0**（已确认），否则低潜力球员仍可靠能力分刷分。

若青训产出也按方案 C 分布，单次提拔的潜力分期望约 10 分（约 22% 的提拔不得分）。青训实际产出分布另有规则，上线后看星级升降速度再决定是否调 `RATING_DECAY_PER_WEEK` 或阈值。

## 6.3 实现状态（2026-11-23）

- 第 1–2 步完成：新公式、`derivePotentialLevel`；方案 C 参数提到 `potential.ts` 的 `SENIOR_POTENTIAL_BANDS`，成年生成器从这里派生。
- 第 4 步完成：高级球探（`senior-scout-generator.ts`）传 `potentialBands: SENIOR_POTENTIAL_BANDS`；青训打分改为 `promotionRatingPoints(potentialLevel, currentAbility)`。
- 青训入学候选（`academy.service.ts` `buildCandidateOnce`，15–16 岁）**也用方案 C**（已确认）。例外：建队时的初始青训阵容（传入 `STARTER_SQUAD_GAUSSIAN_MEAN`）保留旧的单一均值，刻意偏弱。

- 第 3 步完成（过渡期）：academy（阵容 / 报价）、player、球探候选都**新增** `potentialLevel`（0–20，迷雾时为 null）；旧 `potentialTier` 并行保留到第 6 步，前端第 5 步切换后删除。
  青训「丰收年」下限从 PA ≥ 75 改为潜力档 ≥ 15（`INTAKE_BOOM_MIN_POTENTIAL_LEVEL`）。

- 第 5 步完成：前端类型改为 `potentialLevel`；新组件 `PotentialLevelLabel`（技能刻度标签 + 数字，如「顶尖 (12)」）用于球员页、青训阵容、青训详情；删除 `youth.academy.potentialTiers` 文案；手册第 4 章、附录 A3、FAQ（`potential-tier-meaning` → `potential-level-meaning`）改为 20 档说明。

- 第 6 步完成：删除 `PotentialTier` 枚举、`POTENTIAL_TIER_THRESHOLDS` / `POTENTIAL_TIER_FLOOR`、`derivePotentialTier`；接口、生成器、球探候选 JSONB 不再有 `potentialTier`。旧 5 个名字只剩内部生成参数 `ScoutGenerationBand`（建队初始青训阵容那条单一均值路径用）。
  开发库重算：`pnpm --filter goalxi-api potential:recompute`（`--dry-run` 只预览），重算 `player` / `youth_player` 的 `potential_ability`，并去掉球探候选里的 `potentialTier`。

- 第 7 步完成：`transfer-compare-plan.md` 升到 v1.2（技能按显示整数分档、年龄 4 段、潜力按 0–20 档数容差，新增 D13）。

## 7. 待定

1. 青训评分整体变慢后，是否同步调 `RATING_DECAY_PER_WEEK` / 星级阈值（上线后看数据）。
