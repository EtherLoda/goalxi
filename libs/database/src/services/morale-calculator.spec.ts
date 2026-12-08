import {
    MatchAttitude,
    MORALE_MAX,
    MORALE_MIN,
    MORALE_NEUTRAL,
    NEUTRAL_MORALE_MODIFIERS,
    calculateDailyMoraleReversion,
    calculateEffectiveMorale,
    calculateHomeMoraleBonus,
    calculateMoraleEquilibrium,
    calculateMoraleReversionRate,
    calculatePostMatchMorale,
    getMoraleDisplayLevel,
    getMoraleTierLabel,
    isMatchAttitude,
    resolveMoraleModifiers,
} from './morale-calculator';

describe('morale-calculator (v2)', () => {
    describe('display level and labels', () => {
        it('floors fractional values into 0..10 tiers', () => {
            expect(getMoraleDisplayLevel(0)).toBe(0);
            expect(getMoraleDisplayLevel(0.99)).toBe(0);
            expect(getMoraleDisplayLevel(5.0)).toBe(5);
            expect(getMoraleDisplayLevel(5.5)).toBe(5);
            expect(getMoraleDisplayLevel(5.99)).toBe(5);
            expect(getMoraleDisplayLevel(7.94)).toBe(7);
            expect(getMoraleDisplayLevel(10.0)).toBe(10);
            expect(getMoraleDisplayLevel(10.99)).toBe(10);
            expect(getMoraleDisplayLevel(99)).toBe(10);
            expect(getMoraleDisplayLevel(-5)).toBe(0);
        });

        it('returns zh and en tier labels', () => {
            expect(getMoraleTierLabel(5.5, 'zh')).toBe('平静');
            expect(getMoraleTierLabel(5.5, 'en')).toBe('Calm');
            expect(getMoraleTierLabel(10.4, 'zh')).toBe('沸腾');
            expect(getMoraleTierLabel(0.2, 'en')).toBe('Shattered');
        });

        it('validates MatchAttitude values', () => {
            expect(isMatchAttitude('relaxed')).toBe(true);
            expect(isMatchAttitude('normal')).toBe(true);
            expect(isMatchAttitude('all_out')).toBe(true);
            expect(isMatchAttitude('unknown')).toBe(false);
            expect(isMatchAttitude(null)).toBe(false);
        });
    });

    describe('resolveMoraleModifiers', () => {
        it('returns exact 1.0 across all fields at neutral baseline (zero-regression invariant)', () => {
            const mods = resolveMoraleModifiers(MORALE_NEUTRAL, MatchAttitude.NORMAL);
            expect(mods).toEqual(NEUTRAL_MORALE_MODIFIERS);
            expect(mods.attackPossMult).toBe(1);
            expect(mods.conversionMult).toBe(1);
            expect(mods.fitnessDecay).toBe(1);
            expect(mods.foulRate).toBe(1);
        });

        it('scales attack & possession linearly around 5.5 (±6%/level) and decouples stamina/foul/conversion', () => {
            const low = resolveMoraleModifiers(0.5, MatchAttitude.NORMAL);
            const mid = resolveMoraleModifiers(5.5, MatchAttitude.NORMAL);
            const high = resolveMoraleModifiers(10.5, MatchAttitude.NORMAL);
            const peak = resolveMoraleModifiers(10.5, MatchAttitude.ALL_OUT);
            const relaxed = resolveMoraleModifiers(5.5, MatchAttitude.RELAXED);

            expect(low.attackPossMult).toBeCloseTo(0.7, 4);
            expect(mid.attackPossMult).toBe(1);
            expect(high.attackPossMult).toBeCloseTo(1.3, 4);
            expect(peak.attackPossMult).toBeCloseTo(1.3 * 1.15, 4);
            expect(relaxed.attackPossMult).toBeCloseTo(0.85, 4);

            for (const m of [low, mid, high, peak, relaxed]) {
                expect(m.conversionMult).toBe(1);
                expect(m.fitnessDecay).toBe(1);
                expect(m.foulRate).toBe(1);
            }
        });

        it('keeps repeated ALL_OUT spam self-limiting via -40% post-match morale', () => {
            const afterFirst = calculatePostMatchMorale({
                currentMorale: 5.5,
                attitude: MatchAttitude.ALL_OUT,
                actualScore: 0.5,
                expectedScore: 0.5,
                goalDiff: 0,
            });
            // 5.5 * 0.60 = 3.30
            expect(afterFirst.moraleAfter).toBeCloseTo(3.3, 2);

            const afterSecond = calculatePostMatchMorale({
                currentMorale: afterFirst.moraleAfter,
                attitude: MatchAttitude.ALL_OUT,
                actualScore: 0.5,
                expectedScore: 0.5,
                goalDiff: 0,
            });
            // 3.3 * 0.60 = 1.98 -> below 2.0, second ALL_OUT loses advantage
            expect(afterSecond.moraleAfter).toBeCloseTo(1.98, 2);
            const thirdAllOut = resolveMoraleModifiers(
                afterSecond.moraleAfter,
                MatchAttitude.ALL_OUT,
            );
            expect(thirdAllOut.attackPossMult).toBeLessThan(1.0);
        });
    });

    describe('calculateHomeMoraleBonus', () => {
        it('returns 0 on neutral venues', () => {
            expect(
                calculateHomeMoraleBonus({
                    isNeutralVenue: true,
                    fanEmotion: 100,
                    attendance: 50_000,
                }),
            ).toBe(0);
        });

        it('increases monotonically with fanEmotion and attendance', () => {
            const cold = calculateHomeMoraleBonus({
                isNeutralVenue: false,
                fanEmotion: 10,
                attendance: 0,
            });
            const avg = calculateHomeMoraleBonus({
                isNeutralVenue: false,
                fanEmotion: 50,
                attendance: 6_000,
            });
            const packed = calculateHomeMoraleBonus({
                isNeutralVenue: false,
                fanEmotion: 100,
                attendance: 20_000,
            });

            expect(cold).toBeCloseTo(1.085, 2);
            expect(avg).toBeCloseTo(1.605, 2);
            expect(packed).toBeCloseTo(2.3, 2);
            expect(cold).toBeLessThan(avg);
            expect(avg).toBeLessThan(packed);
        });

        it('allows effective morale to exceed 10.99 when home bonus is applied', () => {
            const eff = calculateEffectiveMorale(10.5, 2.3);
            expect(eff).toBeCloseTo(12.8, 2);
            expect(eff).toBeGreaterThan(MORALE_MAX);
        });
    });

    describe('calculatePostMatchMorale', () => {
        it('applies pure +20% for RELAXED (no floor) and -40% for ALL_OUT', () => {
            const relaxedLow = calculatePostMatchMorale({
                currentMorale: 1.0,
                attitude: MatchAttitude.RELAXED,
                actualScore: 0.5,
                expectedScore: 0.5,
                goalDiff: 0,
            });
            expect(relaxedLow.moraleAfter).toBeCloseTo(1.2, 3);
            expect(relaxedLow.attitudeDelta).toBeCloseTo(0.2, 3);

            const relaxedMid = calculatePostMatchMorale({
                currentMorale: 6.0,
                attitude: MatchAttitude.RELAXED,
                actualScore: 0.5,
                expectedScore: 0.5,
                goalDiff: 0,
            });
            expect(relaxedMid.moraleAfter).toBeCloseTo(7.2, 3);

            const allOutHigh = calculatePostMatchMorale({
                currentMorale: 10.0,
                attitude: MatchAttitude.ALL_OUT,
                actualScore: 0.5,
                expectedScore: 0.5,
                goalDiff: 0,
            });
            expect(allOutHigh.moraleAfter).toBeCloseTo(6.0, 3);
            expect(allOutHigh.attitudeDelta).toBeCloseTo(-4.0, 3);
        });

        it('applies gentle fan-expectation-driven result feedback', () => {
            const giantCrushesMinnow = calculatePostMatchMorale({
                currentMorale: 5.5,
                attitude: MatchAttitude.NORMAL,
                actualScore: 1,
                expectedScore: 0.87,
                goalDiff: 4,
            });
            const minnowDrawsGiant = calculatePostMatchMorale({
                currentMorale: 5.5,
                attitude: MatchAttitude.NORMAL,
                actualScore: 0.5,
                expectedScore: 0.13,
                goalDiff: 0,
            });
            const minnowBeatsGiant = calculatePostMatchMorale({
                currentMorale: 5.5,
                attitude: MatchAttitude.NORMAL,
                actualScore: 1,
                expectedScore: 0.13,
                goalDiff: 1,
            });

            expect(giantCrushesMinnow.resultDelta).toBeCloseTo(0.065, 2);
            expect(minnowDrawsGiant.resultDelta).toBeCloseTo(0.148, 2);
            expect(minnowBeatsGiant.resultDelta).toBeCloseTo(0.348, 2);
            // Gentle: even a huge underdog win moves morale well under 0.5
            expect(minnowBeatsGiant.resultDelta).toBeLessThan(0.5);
        });

        it('applies attitude BEFORE match result so winning an ALL_OUT cushions the drop', () => {
            const winAllOut = calculatePostMatchMorale({
                currentMorale: 10.0,
                attitude: MatchAttitude.ALL_OUT,
                actualScore: 1,
                expectedScore: 0.5,
                goalDiff: 1,
            });
            const loseAllOut = calculatePostMatchMorale({
                currentMorale: 10.0,
                attitude: MatchAttitude.ALL_OUT,
                actualScore: 0,
                expectedScore: 0.5,
                goalDiff: -1,
            });

            // 10 * 0.60 = 6.0; then +0.20 vs -0.20
            expect(winAllOut.moraleAfter).toBeCloseTo(6.2, 2);
            expect(loseAllOut.moraleAfter).toBeCloseTo(5.8, 2);
        });

        it('clamps results strictly inside [MORALE_MIN, MORALE_MAX]', () => {
            const capped = calculatePostMatchMorale({
                currentMorale: 10.9,
                attitude: MatchAttitude.RELAXED,
                actualScore: 1,
                expectedScore: 0.1,
                goalDiff: 4,
            });
            expect(capped.moraleAfter).toBe(MORALE_MAX);

            const floored = calculatePostMatchMorale({
                currentMorale: 0.1,
                attitude: MatchAttitude.NORMAL,
                actualScore: 0,
                expectedScore: 0.9,
                goalDiff: -4,
            });
            expect(floored.moraleAfter).toBe(MORALE_MIN);
        });
    });

    describe('distance-dependent periodic reversion', () => {
        it('keeps each psychologist level equilibrium unchanged', () => {
            expect(calculateMoraleEquilibrium(0)).toBe(5.5);
            expect(calculateMoraleEquilibrium(1)).toBe(5.7);
            expect(calculateMoraleEquilibrium(5)).toBe(6.5);
            expect(calculateMoraleReversionRate(5.5)).toBe(0);
            expect(calculateDailyMoraleReversion(5.5, 0)).toBe(5.5);
            expect(calculateDailyMoraleReversion(6.5, 5)).toBe(6.5);
            // At 5.5, a Lv 5 psychologist gently lifts morale toward 6.5
            expect(calculateDailyMoraleReversion(5.5, 5)).toBeGreaterThan(5.5);
        });

        it('uses higher reversion rates near extremes (15% at 0.5/10.5) while keeping mid-range lively (~11-12%)', () => {
            const rNear = calculateMoraleReversionRate(6.0);
            const rMid = calculateMoraleReversionRate(7.5);
            const rExtremeLow = calculateMoraleReversionRate(0.5);
            const rExtremeHigh = calculateMoraleReversionRate(10.5);

            expect(rNear).toBeCloseTo(0.0885, 3);
            expect(rMid).toBeCloseTo(0.1169, 3);
            expect(rExtremeLow).toBeCloseTo(0.15, 4);
            expect(rExtremeHigh).toBeCloseTo(0.15, 4);

            expect(rNear).toBeLessThan(rMid);
            expect(rMid).toBeLessThan(rExtremeHigh);
        });

        it('lifts equilibrium with PSYCHOLOGY_EXPERT so both high and low morale settle higher', () => {
            const highLv0 = calculateDailyMoraleReversion(9.5, 0);
            const highLv5 = calculateDailyMoraleReversion(9.5, 5);
            expect(highLv0).toBeLessThan(9.5);
            expect(highLv5).toBeGreaterThan(highLv0);

            const lowLv0 = calculateDailyMoraleReversion(1.5, 0);
            const lowLv5 = calculateDailyMoraleReversion(1.5, 5);
            expect(lowLv0).toBeGreaterThan(1.5);
            expect(lowLv5).toBeGreaterThan(lowLv0);
        });
    });
});
