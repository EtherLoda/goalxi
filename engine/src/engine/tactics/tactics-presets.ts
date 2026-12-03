import {
  PitchWidth,
  DefensiveLine,
  TacticsConfig,
} from '../types/tactics-config';

// PitchWidth → lane strength modifiers (attack / defense / possession all share)
// Flanks have 58% natural probability vs center's 42% (29/42/29 split).
// Weighted average is strictly ≈1.00 so neither NARROW nor WIDE carries a hidden
// global tax on symmetric squads:
//   NARROW: 0.58 * 0.93 + 0.42 * 1.10 = 1.0014
//   WIDE:   0.58 * 1.07 + 0.42 * 0.90 = 0.9986
export const WIDTH_MODIFIERS: Record<
  PitchWidth,
  { left: number; center: number; right: number }
> = {
  [PitchWidth.NARROW]: { left: 0.93, center: 1.1, right: 0.93 },
  [PitchWidth.BALANCED]: { left: 1.0, center: 1.0, right: 1.0 },
  [PitchWidth.WIDE]: { left: 1.07, center: 0.9, right: 1.07 },
};

// DefensiveLine → offside trap baseline + attack / defense / possession / counter-vulnerability
// LOW:  deep block — strong defense & limits counter space, concedes midfield possession
// MID:  balanced neutral baseline (all multipliers strictly 1.0, zero regression)
// HIGH: high line — compresses pitch for attack & midfield possession + active offside trap,
//       exposes space behind to fast breaks and counter-attacks
export const DEFENSIVE_LINE_MODIFIERS: Record<
  DefensiveLine,
  {
    offsideProb: number;
    attackMult: number;
    defenseMult: number;
    possessionMult: number;
    counterVulnDelta: number;
  }
> = {
  [DefensiveLine.LOW]: {
    offsideProb: 0.02,
    attackMult: 0.93,
    defenseMult: 1.09,
    possessionMult: 0.97,
    counterVulnDelta: -0.03,
  },
  [DefensiveLine.MID]: {
    offsideProb: 0.04,
    attackMult: 1.0,
    defenseMult: 1.0,
    possessionMult: 1.0,
    counterVulnDelta: 0.0,
  },
  [DefensiveLine.HIGH]: {
    offsideProb: 0.1,
    attackMult: 1.07,
    defenseMult: 0.91,
    possessionMult: 1.03,
    counterVulnDelta: 0.06,
  },
};

// Tempo（比赛节奏）已于 2026-10-18 整体移除，见
// `engine/src/engine/types/tactics-config.ts` 的 TacticsConfig 注释。
// 删除时它只有两个参数真正生效（推进曲线陡峭度、进攻方式权重），另外
// 两个（shotAttempts、counterVulnerability）没有任何读取点。宽度和防线
// 各自还有一个参数（DEFENSIVE_LINE_MODIFIERS.offsideProb）留在原地待
// 未来的越位机制使用。

export const DEFAULT_TACTICS: TacticsConfig = {
  pitchWidth: PitchWidth.BALANCED,
  defensiveLine: DefensiveLine.MID,
};
