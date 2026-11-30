import zh from '../../messages/zh.json';
import en from '../../messages/en.json';
import { getSpecialtyLabel, isV3ActiveSpecialty } from './specialties';
import {
  SPECIALTY_SCENARIOS,
  getSpecialtyScenarioBadge,
  isStandaloneScenario,
  resolveSpecialtyTone,
} from './specialty-scenarios';

const ALL_ENGINE_SCENARIO_CODES = [
  'SPEED_BURST',
  'SWEEPER_INTERCEPT',
  'RECOVERY_TACKLE',
  'PINPOINT_CROSS',
  'COMBO_PINPOINT_HEADER',
  'KILLER_THROUGH_BALL',
  'COMBO_THROUGH_RUN',
  'LONG_SWITCH_LAUNCH',
  'ANKLE_BREAKER_RUN',
  'FOUL_DRAWER',
  'AERIAL_BOMBARD',
  'AERIAL_MIDFIELD_WIN',
  'AERIAL_CLAIM',
  'AERIAL_CLEARANCE',
  'HIGH_PRESS_STEAL',
  'CLEAN_INTERCEPT_COUNTER',
  'PHYSICAL_DOMINANCE',
  'BULLDOZER_RUN',
  'FOX_IN_THE_BOX',
  'CLINICAL_REBOUND',
  'LOCKDOWN_STOP',
  'CLUTCH_POISE_PLAY',
  'DRIBBLE_BREAKTHROUGH',
  'LAST_DITCH_TACKLE',
  'COMPOSED_RESTRAINT',
  'AERIAL_SET_PIECE',
  'AERIAL_FINISH',
  'POACHER_CLINICAL_FINISH',
  'BEAST_FINISH',
  'BEAST_LATE_OVERPOWER',
  'CLUTCH_EQUALIZER_OR_WINNER',
  'CLUTCH_FK',
  'CLUTCH_PENALTY',
  'CLUTCH_PENALTY_SAVE',
  'CLUTCH_GK_SAVE',
  'MIRACLE_SAVE',
  'HEROIC_BLOCK',
  'DOUBLE_SAVE_VS_POACHER',
  'AERIAL_MISJUDGE',
  'OFFSIDE_TRAP_CAUGHT',
  'HEAVY_TOUCH_SLIP',
  'RISKY_PASS_TURNOVER',
  'OVERDRIBBLE_DISPOSSESSED',
  'GREEDY_OFFSIDE',
  'CLUMSY_HANDBALL_OR_FOUL',
  'RECKLESS_SLIDE_CARD',
  'BULLY_FOUL_CHARGE',
  'OVER_NONCHALANT_MISTAKE',
  'SPECIALTY_MISTAKE',
] as const;

describe('Specialty v3 scenarios & metadata', () => {
  it('registers all 49 engine scenario codes in SPECIALTY_SCENARIOS, zh.json, and en.json', () => {
    const zhV3 = zh.commentary.specialtyV3 as Record<string, string>;
    const enV3 = en.commentary.specialtyV3 as Record<string, string>;

    for (const code of ALL_ENGINE_SCENARIO_CODES) {
      expect(SPECIALTY_SCENARIOS[code]).toBeDefined();
      expect(getSpecialtyScenarioBadge(code, 'zh').length).toBeGreaterThan(0);
      expect(getSpecialtyScenarioBadge(code, 'en').length).toBeGreaterThan(0);
      expect(typeof zhV3[code]).toBe('string');
      expect(zhV3[code].length).toBeGreaterThan(0);
      expect(typeof enV3[code]).toBe('string');
      expect(enV3[code].length).toBeGreaterThan(0);
      expect(zhV3[code]).not.toMatch(/[+-]\d+%/);
      expect(enV3[code]).not.toMatch(/[+-]\d+%/);
    }
  });

  it('names COMPOSED as 大心脏 in zh and Composed in en', () => {
    expect(getSpecialtyLabel('COMPOSED', 'zh')).toBe('大心脏');
    expect(getSpecialtyLabel('COMPOSED', 'en')).toBe('Composed');
    expect(zh.transfers.specialties.COMPOSED).toBe('大心脏');
    expect(zh.commentary.specialtyName.COMPOSED).toBe('大心脏');
  });

  it('distinguishes the 9 v3 active codes from retired v2 codes', () => {
    const active = [
      'AERIAL_THREAT',
      'DRIBBLER',
      'PLAYMAKER',
      'TACKLER',
      'WALL',
      'SPEEDSTER',
      'POACHER',
      'COMPOSED',
      'PHYSICAL_BEAST',
    ];
    for (const code of active) {
      expect(isV3ActiveSpecialty(code)).toBe(true);
    }
    expect(isV3ActiveSpecialty('CROSSER')).toBe(false);
    expect(isV3ActiveSpecialty('SAVING_MASTER')).toBe(false);
    expect(isV3ActiveSpecialty('SWEEPER_KEEPER')).toBe(false);
  });

  it('marks standalone negative/counter turnover scenarios and resolves tones', () => {
    expect(isStandaloneScenario('OVERDRIBBLE_DISPOSSESSED')).toBe(true);
    expect(isStandaloneScenario('COMPOSED_RESTRAINT')).toBe(true);
    expect(isStandaloneScenario('MIRACLE_SAVE')).toBe(false);

    expect(
      resolveSpecialtyTone({
        playerId: 1,
        specialtyCode: 'DRIBBLER',
        tier: 'SILVER',
        effectKey: 'overdribble',
        multiplier: 1.0,
        role: 'attacker',
        isPrimary: true,
        kind: 'negative',
        isNegative: true,
      }),
    ).toBe('negative');

    expect(
      resolveSpecialtyTone({
        playerId: 2,
        specialtyCode: 'PLAYMAKER',
        tier: 'DIAMOND',
        effectKey: 'combo',
        multiplier: 1.0,
        role: 'assister',
        isPrimary: true,
        kind: 'combo',
      }),
    ).toBe('combo');
  });
});
