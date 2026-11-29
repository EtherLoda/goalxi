import type {
  MatchEvent,
  SpecialtyContribution,
  SpecialtyContributionKind,
} from './api';

export interface SpecialtyScenarioMeta {
  zhBadge: string;
  enBadge: string;
  /**
   * Whether the v3 scenario copy is a full standalone sentence (e.g. negative
   * mistakes, defensive counter stops, composure restraint) vs a headline
   * prefix prepended to the underlying shot/goal/foul narrative.
   */
  standalone?: boolean;
}

/**
 * Canonical registry of all 49 Specialty v3 `scenarioCode` keys emitted by
 * `engine/src/engine/match.engine.ts`.
 */
export const SPECIALTY_SCENARIOS: Record<string, SpecialtyScenarioMeta> = {
  // ─── Track A · Proactive Signature & Combo ──────────────────────
  SPEED_BURST: { zhBadge: '强行超车', enBadge: 'Speed Burst' },
  SWEEPER_INTERCEPT: { zhBadge: '出击清道', enBadge: 'Sweeper', standalone: true },
  RECOVERY_TACKLE: { zhBadge: '回追断球', enBadge: 'Recovery', standalone: true },
  PINPOINT_CROSS: { zhBadge: '制导传中', enBadge: 'Pinpoint Cross' },
  COMBO_PINPOINT_HEADER: { zhBadge: '空霸连线', enBadge: 'Aerial Combo' },
  KILLER_THROUGH_BALL: { zhBadge: '手术刀直塞', enBadge: 'Through Ball' },
  COMBO_THROUGH_RUN: { zhBadge: '致命连线', enBadge: 'Run Combo' },
  LONG_SWITCH_LAUNCH: { zhBadge: '长传调度', enBadge: 'Long Switch' },
  ANKLE_BREAKER_RUN: { zhBadge: '过人强突', enBadge: 'Dribble Run' },
  FOUL_DRAWER: { zhBadge: '突击造牌', enBadge: 'Foul Drawn' },
  AERIAL_BOMBARD: { zhBadge: '制空轰炸', enBadge: 'Aerial Siege' },
  AERIAL_MIDFIELD_WIN: { zhBadge: '制空争顶', enBadge: 'Aerial Win' },
  AERIAL_CLAIM: { zhBadge: '高空摘球', enBadge: 'Aerial Claim', standalone: true },
  AERIAL_CLEARANCE: { zhBadge: '制空解围', enBadge: 'Aerial Clear', standalone: true },
  HIGH_PRESS_STEAL: { zhBadge: '高位生断', enBadge: 'High Press' },
  CLEAN_INTERCEPT_COUNTER: { zhBadge: '抢断反击', enBadge: 'Intercept' },
  PHYSICAL_DOMINANCE: { zhBadge: '碾压抢断', enBadge: 'Power Stop', standalone: true },
  BULLDOZER_RUN: { zhBadge: '强碾推进', enBadge: 'Power Run' },
  FOX_IN_THE_BOX: { zhBadge: '禁区抢点', enBadge: 'Fox Shot' },
  CLINICAL_REBOUND: { zhBadge: '鬼魅补射', enBadge: 'Rebound' },
  LOCKDOWN_STOP: { zhBadge: '铁壁封锁', enBadge: 'Lockdown', standalone: true },
  CLUTCH_POISE_PLAY: { zhBadge: '大心脏调度', enBadge: 'Poise Play' },

  // ─── Track B · CRN Counterfactual Overrides & Counters ──────────
  DRIBBLE_BREAKTHROUGH: { zhBadge: '极限破局', enBadge: 'Breakthrough' },
  LAST_DITCH_TACKLE: { zhBadge: '绝命铲断', enBadge: 'Last-Ditch' },
  COMPOSED_RESTRAINT: { zhBadge: '冷静收脚', enBadge: 'Restraint', standalone: true },
  AERIAL_SET_PIECE: { zhBadge: '定位球制空', enBadge: 'Set-Piece Air' },
  AERIAL_FINISH: { zhBadge: '力压顶进', enBadge: 'Aerial Goal' },
  POACHER_CLINICAL_FINISH: { zhBadge: '冷静终结', enBadge: 'Clinical' },
  BEAST_FINISH: { zhBadge: '硬扛破门', enBadge: 'Power Shot' },
  BEAST_LATE_OVERPOWER: { zhBadge: '铁血绝杀', enBadge: 'Late Power' },
  CLUTCH_EQUALIZER_OR_WINNER: { zhBadge: '绝境大心脏', enBadge: 'Clutch!' },
  CLUTCH_FK: { zhBadge: '关键任意球', enBadge: 'Clutch FK' },
  CLUTCH_PENALTY: { zhBadge: '稳罚点球', enBadge: 'Clutch Pen' },
  CLUTCH_PENALTY_SAVE: { zhBadge: '扑点救主', enBadge: 'Pen Save' },
  CLUTCH_GK_SAVE: { zhBadge: '关键单刀扑', enBadge: 'Clutch Save' },
  MIRACLE_SAVE: { zhBadge: '极限神扑', enBadge: 'Miracle Save' },
  HEROIC_BLOCK: { zhBadge: '舍身封堵', enBadge: 'Heroic Block' },
  DOUBLE_SAVE_VS_POACHER: { zhBadge: '连扑补射', enBadge: 'Double Save' },

  // ─── Track C · Negative Blunders ────────────────────────────────
  AERIAL_MISJUDGE: { zhBadge: '高空冒顶', enBadge: 'Misjudged', standalone: true },
  OFFSIDE_TRAP_CAUGHT: { zhBadge: '反越位落网', enBadge: 'Offside', standalone: true },
  HEAVY_TOUCH_SLIP: { zhBadge: '停球失误', enBadge: 'Heavy Touch', standalone: true },
  RISKY_PASS_TURNOVER: { zhBadge: '冒险传丢', enBadge: 'Bad Pass', standalone: true },
  OVERDRIBBLE_DISPOSSESSED: { zhBadge: '粘球被断', enBadge: 'Dispossessed', standalone: true },
  GREEDY_OFFSIDE: { zhBadge: '贪功越位', enBadge: 'Offside', standalone: true },
  CLUMSY_HANDBALL_OR_FOUL: { zhBadge: '鲁莽送犯规', enBadge: 'Reckless Foul', standalone: true },
  RECKLESS_SLIDE_CARD: { zhBadge: '凶狠铲球牌', enBadge: 'Bad Tackle', standalone: true },
  BULLY_FOUL_CHARGE: { zhBadge: '冲撞犯规', enBadge: 'Heavy Charge', standalone: true },
  OVER_NONCHALANT_MISTAKE: { zhBadge: '大意失误', enBadge: 'Casual Error', standalone: true },
  SPECIALTY_MISTAKE: { zhBadge: '特技失误', enBadge: 'Mistake', standalone: true },
};

export type SpecialtyVisualTone =
  | 'signature'
  | 'override'
  | 'combo'
  | 'counter'
  | 'negative';

export function isV3SpecialtyContribution(
  contribution: SpecialtyContribution | null | undefined,
): boolean {
  return Boolean(contribution && (contribution.kind != null || contribution.scenarioCode != null));
}

export function getPrimarySpecialty(
  event: MatchEvent | null | undefined,
): SpecialtyContribution | undefined {
  const list = event?.specialtyContributions;
  if (!list || list.length === 0) return undefined;
  return list.find((c) => c.isPrimary);
}

export function getPartnerSpecialty(
  event: MatchEvent | null | undefined,
  primary?: SpecialtyContribution,
): SpecialtyContribution | undefined {
  const list = event?.specialtyContributions;
  if (!list || list.length < 2) return undefined;
  return list.find((c) => c !== primary && !c.isPrimary) ?? list.find((c) => c !== primary);
}

const KIND_BADGE_FALLBACK: Record<
  SpecialtyContributionKind,
  { zh: string; en: string }
> = {
  signature: { zh: '特技', en: 'Signature' },
  combo: { zh: '连携', en: 'Combo' },
  counter: { zh: '反制', en: 'Counter' },
  override: { zh: '关键', en: 'Decisive' },
  negative: { zh: '失误', en: 'Blunder' },
};

export function getSpecialtyScenarioBadge(
  scenarioCode: string | null | undefined,
  locale: 'zh' | 'en' = 'zh',
  kind?: SpecialtyContributionKind,
): string {
  if (scenarioCode && SPECIALTY_SCENARIOS[scenarioCode]) {
    const meta = SPECIALTY_SCENARIOS[scenarioCode];
    return locale === 'en' ? meta.enBadge : meta.zhBadge;
  }
  if (kind && KIND_BADGE_FALLBACK[kind]) {
    return locale === 'en'
      ? KIND_BADGE_FALLBACK[kind].en
      : KIND_BADGE_FALLBACK[kind].zh;
  }
  return locale === 'en' ? 'Specialty' : '特技';
}

export function isStandaloneScenario(scenarioCode: string | null | undefined): boolean {
  if (!scenarioCode) return false;
  return Boolean(SPECIALTY_SCENARIOS[scenarioCode]?.standalone);
}

export function resolveSpecialtyTone(
  contribution: SpecialtyContribution | null | undefined,
): SpecialtyVisualTone {
  if (!contribution) return 'signature';
  if (contribution.isNegative || contribution.kind === 'negative') {
    return 'negative';
  }
  if (contribution.kind === 'combo') return 'combo';
  if (contribution.kind === 'counter') return 'counter';
  if (contribution.kind === 'override') return 'override';
  return 'signature';
}
