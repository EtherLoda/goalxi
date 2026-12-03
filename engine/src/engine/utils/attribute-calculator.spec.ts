/**
 * attribute-calculator.spec.ts — covers the slot-key normalizer and
 * the contributionRaw pipeline that depends on it.
 *
 * Background: see the SLOT_KEY_NORMALIZER table in
 * `attribute-calculator.ts`. Editor slots like `CBL`, `CM`, `DMFL`,
 * `CAMR` previously returned 0 in every phase because
 * POSITION_WEIGHTS only knows the family-level keys. Those numbers
 * come from the formation-editor line-up storage and are the only
 * keys the engine ever sees at runtime.
 */

import {
  AttributeCalculator,
  normalizePositionKey,
} from './attribute-calculator';
import type { Player } from '../../types/player.types';

// ============================================================================
// Fixtures
// ============================================================================

const CB_KEYS = ['CBL', 'CB', 'CBR'] as const;
const CM_KEYS = ['CML', 'CM', 'CMR'] as const;
const AM_KEYS = ['AML', 'AM', 'AMR'] as const;
const DM_KEYS = ['DML', 'DM', 'DMR'] as const;

/** Build a Player whose right.defense summing comes entirely from
 *  `defending` so the test math is easy to verify by hand. Accepts
 *  top-level overrides (e.g. `injuryPenalty`) AND attribute-level
 *  overrides via `attributes`. */
function mkPlayer(
  overrides: {
    attributes?: Partial<Player['attributes']>;
    injuryPenalty?: number;
  } = {},
): Player {
  return {
    id: 1,
    name: 'Test Player',
    position: 'CB',
    attributes: {
      pace: 10,
      strength: 10,
      positioning: 10,
      composure: 10,
      freeKicks: 10,
      penalties: 10,
      finishing: 10,
      passing: 10,
      dribbling: 10,
      defending: 10,
      ...(overrides.attributes ?? {}),
    } as any,
    currentStamina: 5,
    form: 5,
    experience: 0,
    overall: 80,
    exactAge: [25, 0] as [number, number],
    injuryPenalty: overrides.injuryPenalty ?? 1.0,
  } as Player;
}

// ============================================================================
// normalizePositionKey — pure
// ============================================================================

describe('normalizePositionKey', () => {
  it.each(CB_KEYS)('keeps canonical 3-slot CB key "%s" distinct', (key) => {
    expect(normalizePositionKey(key)).toBe(key);
  });

  it('folds legacy CD/CDL/CDR aliases onto CB/CBL/CBR', () => {
    expect(normalizePositionKey('CD')).toBe('CB');
    expect(normalizePositionKey('CDL')).toBe('CBL');
    expect(normalizePositionKey('CDR')).toBe('CBR');
  });

  it.each(CM_KEYS)('keeps canonical 3-slot CM key "%s" distinct', (key) => {
    expect(normalizePositionKey(key)).toBe(key);
  });

  it('folds legacy CMC alias onto CM', () => {
    expect(normalizePositionKey('CMC')).toBe('CM');
  });

  it.each(AM_KEYS)('folds "%s" → "AM" (or its own centre/left/right key)', (key) => {
    // The AM family uses three different weight tables: centre (AM),
    // left (AML), right (AMR). `normalizePositionKey` returns whichever
    // 3-slot slot key the input is part of; see the table below.
    const expected: Record<string, string> = {
      AML: 'AML',
      AM: 'AM',
      AMR: 'AMR',
    };
    expect(normalizePositionKey(key)).toBe(expected[key]);
  });

  it.each(DM_KEYS)('folds "%s" → "DM" (or its own centre/left/right key)', (key) => {
    const expected: Record<string, string> = {
      DML: 'DML',
      DM: 'DM',
      DMR: 'DMR',
    };
    expect(normalizePositionKey(key)).toBe(expected[key]);
  });

  it('returns canonical keys unchanged', () => {
    for (const key of [
      // Family / centre keys — never folded.
      'GK', 'CF', 'CB', 'CM', 'AM', 'DM',
      // 2-slot / wide keys kept as-is (no normalizer entry for them).
      'ST', 'LW', 'RW', 'LM', 'RM',
      'LB', 'RB', 'LWB', 'RWB',
      'AML', 'AMR', 'DML', 'DMR',
      'WML', 'WMR',
      // Wide/edge forwards (renamed from the old edge-CFL/CFR).
      'CF_LW', 'CF_RW',
      // Bench keys.
      'BENCH_GK', 'BENCH_CB',
    ]) {
      expect(normalizePositionKey(key)).toBe(key);
    }
  });

  it('returns unknown keys unchanged so the warn path can flag them', () => {
    expect(normalizePositionKey('XYZ_NOPE')).toBe('XYZ_NOPE');
  });
});

// ============================================================================
// calculateContributionRaw via calculateAndCacheContribution — effects
// ============================================================================

describe('calculateAndCacheContribution — 3-slot slot keys', () => {
  beforeEach(() => {
    AttributeCalculator.clearCache();
    AttributeCalculator.clearUnknownKeyWarnCache();
  });

  it('CBL biases defense to left flank (38 weight) over far-right flank (6 weight)', () => {
    const p = mkPlayer({ attributes: { defending: 8, positioning: 7, pace: 6, strength: 5 } });
    // CBL left.defense = {defending:20, positioning:8, strength:4, pace:6}
    //   = 8*20 + 7*8 + 5*4 + 6*6 = 160 + 56 + 20 + 36 = 272
    // CBL right.defense = {defending:2, positioning:2, strength:2}
    //   = 8*2 + 7*2 + 5*2 = 16 + 14 + 10 = 40
    expect(
      AttributeCalculator.calculateAndCacheContribution(p, 'CBL', 'left', 'defense'),
    ).toBeCloseTo(272, 5);
    expect(
      AttributeCalculator.calculateAndCacheContribution(p, 'CBL', 'right', 'defense'),
    ).toBeCloseTo(40, 5);
  });

  it('CBL / CBR are exact left-right mirrors while CB stays symmetric', () => {
    const p = mkPlayer({
      attributes: { defending: 9, positioning: 8, pace: 7, strength: 6 },
    });
    const cblLeft = AttributeCalculator.calculateAndCacheContribution(p, 'CBL', 'left', 'defense');
    const cbrRight = AttributeCalculator.calculateAndCacheContribution(p, 'CBR', 'right', 'defense');
    const cblRight = AttributeCalculator.calculateAndCacheContribution(p, 'CBL', 'right', 'defense');
    const cbrLeft = AttributeCalculator.calculateAndCacheContribution(p, 'CBR', 'left', 'defense');
    const cbLeft = AttributeCalculator.calculateAndCacheContribution(p, 'CB', 'left', 'defense');
    const cbRight = AttributeCalculator.calculateAndCacheContribution(p, 'CB', 'right', 'defense');

    expect(cblLeft).toBeCloseTo(cbrRight, 5);
    expect(cblRight).toBeCloseTo(cbrLeft, 5);
    expect(cblLeft).toBeGreaterThan(cbLeft);
    expect(cbLeft).toBeCloseTo(cbRight, 5);
  });

  it('CML / CM / CMR have distinct lane profiles (CML favors left, CMR favors right, CM symmetric)', () => {
    const p = mkPlayer({ attributes: { defending: 6, positioning: 5, pace: 4, strength: 3 } });
    // CML center.defense = {defending:4, positioning:4, strength:2} = 24 + 20 + 6 = 50
    // CML left.defense   = {defending:8, positioning:4, pace:4}     = 48 + 20 + 16 = 84
    // CML right.defense  = {defending:2, pace:2}                    = 12 + 8 = 20
    expect(
      AttributeCalculator.calculateAndCacheContribution(p, 'CML', 'center', 'defense'),
    ).toBeCloseTo(50, 5);
    expect(
      AttributeCalculator.calculateAndCacheContribution(p, 'CML', 'left', 'defense'),
    ).toBeCloseTo(84, 5);
    expect(
      AttributeCalculator.calculateAndCacheContribution(p, 'CML', 'right', 'defense'),
    ).toBeCloseTo(20, 5);
    expect(
      AttributeCalculator.calculateAndCacheContribution(p, 'CMR', 'right', 'defense'),
    ).toBeCloseTo(84, 5);
    expect(
      AttributeCalculator.calculateAndCacheContribution(p, 'CM', 'left', 'defense'),
    ).toBeCloseTo(
      AttributeCalculator.calculateAndCacheContribution(p, 'CM', 'right', 'defense'),
      5,
    );
  });

  it('DMFL contributes via DML weights (DML left.attack = {passing:4} only)', () => {
    const p = mkPlayer({ attributes: { passing: 10, dribbling: 10, finishing: 10 } });
    // After commit 2 of the position-key unification, DMFL folds to
    // DML (not the old DMF → DM). DML left.attack = {passing: 4}
    // → 10*4 = 40. The fixture's dribbling/finishing don't apply.
    expect(
      AttributeCalculator.calculateAndCacheContribution(p, 'DMFL', 'left', 'attack'),
    ).toBeCloseTo(40, 5);
  });

  it('CAML contributes via AML weights (AML center.attack = {passing:8, dribbling:8, finishing:10, composure:4, positioning:2, pace:2})', () => {
    const p = mkPlayer({ attributes: { passing: 8, dribbling: 9, finishing: 7, composure: 6, positioning: 5, pace: 6 } });
    // 8*8 + 9*8 + 7*10 + 6*4 + 5*2 + 6*2 = 64 + 72 + 70 + 24 + 10 + 12 = 252
    expect(
      AttributeCalculator.calculateAndCacheContribution(p, 'CAML', 'center', 'attack'),
    ).toBeCloseTo(252, 5);
  });

  it('GK still returns 0 across every lane×phase', () => {
    const p = mkPlayer();
    for (const lane of ['left', 'center', 'right'] as const) {
      for (const phase of ['attack', 'defense', 'possession'] as const) {
        expect(
          AttributeCalculator.calculateAndCacheContribution(p, 'GK', lane, phase),
        ).toBe(0);
      }
    }
  });

  it('severe-injury player (injuryPenalty=0) contributes 0 to every phase', () => {
    const p = mkPlayer({ injuryPenalty: 0 });
    for (const lane of ['left', 'center', 'right'] as const) {
      for (const phase of ['attack', 'defense', 'possession'] as const) {
        expect(
          AttributeCalculator.calculateAndCacheContribution(p, 'CBL', lane, phase),
        ).toBe(0);
      }
    }
  });

  it('minor-injury player (injuryPenalty=0.95) contributes 95% of the family-level score', () => {
    // Distinct ids so the cache doesn't return the healthy score for
    // the minor player (cache key includes playerId).
    const healthy = mkPlayer({
      attributes: { defending: 8, positioning: 7, pace: 0, strength: 0 },
    });
    (healthy as any).id = 'p-healthy';
    const minor = mkPlayer({
      injuryPenalty: 0.95,
      attributes: { defending: 8, positioning: 7, pace: 0, strength: 0 },
    });
    (minor as any).id = 'p-minor';
    const healthyScore = AttributeCalculator.calculateAndCacheContribution(
      healthy,
      'CBL',
      'right',
      'defense',
    );
    const minorScore = AttributeCalculator.calculateAndCacheContribution(
      minor,
      'CBL',
      'right',
      'defense',
    );
    expect(minorScore).toBeCloseTo(healthyScore * 0.95, 4);
  });

  it('unknown slot key returns 0 without throwing, and the warn dedupe set stays quiet', () => {
    const p = mkPlayer();
    const spy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      // First call warns.
      expect(
        AttributeCalculator.calculateAndCacheContribution(p, 'XYZ_FAKE', 'right', 'defense'),
      ).toBe(0);
      // Second call with the same unknown key is suppressed (one warn per key per process).
      expect(
        AttributeCalculator.calculateAndCacheContribution(p, 'XYZ_FAKE', 'left', 'attack'),
      ).toBe(0);
      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy.mock.calls[0][0]).toContain("'XYZ_FAKE'");
    } finally {
      spy.mockRestore();
    }
  });
});