import {
    MatchAttitude,
    MORALE_MAX,
    MORALE_MIN,
    MORALE_NEUTRAL,
    NEUTRAL_MORALE_MODIFIERS,
    calculateDailyMoraleReversion,
    calculateEffectiveMorale,
    calculateHomeMoraleBonus,
    calculatePostMatchMorale,
    getMoraleDisplayLevel,
    getMoraleTierLabel,
    isMatchAttitude,
    resolveMoraleModifiers,
    upperMoraleDamping,
} from './morale-calculator';

describe('morale-calculator', () => {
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
            expect(mods.laneMult).toBe(1);
            expect(mods.conversionMult).toBe(1);
            expect(mods.fitnessDecay).toBe(1);
            expect(mods.foulRate).toBe(1);
        });

        it('scales monotonically with morale and attitude', () => {
            const low = resolveMoraleModifiers(2.0, MatchAttitude.NORMAL);
            const mid = resolveMoraleModifiers(5.5, MatchAttitude.NORMAL);
            const high = resolveMoraleModifiers(10.5, MatchAttitude.NORMAL);
            const peak = resolveMoraleModifiers(10.5, MatchAttitude.ALL_OUT);
            const relaxed = resolveMoraleModifiers(5.5, MatchAttitude.RELAXED);

            expect(low.laneMult).toBeLessThan(mid.laneMult);
            expect(mid.laneMult).toBeLessThan(high.laneMult);
            expect(high.laneMult).toBeLessThan(peak.laneMult);
            expect(relaxed.laneMult).toBeLessThan(mid.laneMult);
            expect(peak.fitnessDecay).toBeGreaterThan(1);
            expect(peak.foulRate).toBeGreaterThan(1);
            expect(relaxed.fitnessDecay).toBeLessThan(1);
            expect(relaxed.foulRate).toBeLessThan(1);
        });

        it('punishes back-to-back ALL_OUT spam mathematically', () => {
            // 5.5 -> ALL_OUT halves to 2.75; second ALL_OUT at 2.75 has combined laneMult < 1.0
            const afterFirst = calculatePostMatchMorale({
                currentMorale: 5.5,
                attitude: MatchAttitude.ALL_OUT,
                actualScore: 0.5,
                expectedScore: 0.5,
                goalDiff: 0,
            });
            expect(afterFirst.moraleAfter).toBeCloseTo(2.75, 2);
            const secondAllOut = resolveMoraleModifiers(
                afterFirst.moraleAfter,
                MatchAttitude.ALL_OUT,
            );
            expect(secondAllOut.laneMult).toBeLessThan(1.0);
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

        it('increases monotonically with fanEmotion and attendance without capacity penalty', () => {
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
        it('gives tiny morale gain when a heavy favorite crushes a minnow, and large gain when underdog draws/wins', () => {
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
            const minnowLosesBigToGiant = calculatePostMatchMorale({
                currentMorale: 5.5,
                attitude: MatchAttitude.NORMAL,
                actualScore: 0,
                expectedScore: 0.13,
                goalDiff: -4,
            });

            expect(giantCrushesMinnow.resultDelta).toBeCloseTo(0.137, 2);
            expect(minnowDrawsGiant.resultDelta).toBeCloseTo(0.315, 2);
            expect(minnowDrawsGiant.resultDelta).toBeGreaterThan(
                giantCrushesMinnow.resultDelta * 2,
            );
            expect(minnowBeatsGiant.resultDelta).toBeCloseTo(0.74, 2);
            expect(minnowLosesBigToGiant.resultDelta).toBeCloseTo(-0.137, 2);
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

            // 10 * 0.5 = 5.0; then +0.425 vs -0.425
            expect(winAllOut.moraleAfter).toBeCloseTo(5.425, 2);
            expect(loseAllOut.moraleAfter).toBeCloseTo(4.575, 2);
        });

        it('applies upper damping for RELAXED above 6.5 and low protection below 2.5', () => {
            expect(upperMoraleDamping(5.5)).toBe(1.0);
            expect(upperMoraleDamping(9.0)).toBeLessThan(0.6);

            const relaxedFromMid = calculatePostMatchMorale({
                currentMorale: 5.5,
                attitude: MatchAttitude.RELAXED,
                actualScore: 0.5,
                expectedScore: 0.5,
                goalDiff: 0,
            });
            const relaxedFromHigh = calculatePostMatchMorale({
                currentMorale: 9.0,
                attitude: MatchAttitude.RELAXED,
                actualScore: 0.5,
                expectedScore: 0.5,
                goalDiff: 0,
            });
            expect(relaxedFromHigh.attitudeDelta).toBeLessThan(
                relaxedFromMid.attitudeDelta,
            );

            const lossAtLow = calculatePostMatchMorale({
                currentMorale: 2.0,
                attitude: MatchAttitude.NORMAL,
                actualScore: 0,
                expectedScore: 0.5,
                goalDiff: -1,
            });
            const lossAtMid = calculatePostMatchMorale({
                currentMorale: 5.5,
                attitude: MatchAttitude.NORMAL,
                actualScore: 0,
                expectedScore: 0.5,
                goalDiff: -1,
            });
            expect(Math.abs(lossAtLow.resultDelta)).toBeCloseTo(
                Math.abs(lossAtMid.resultDelta) * 0.5,
                2,
            );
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

    describe('calculateDailyMoraleReversion', () => {
        it('keeps 5.50 unchanged', () => {
            expect(calculateDailyMoraleReversion(5.5, 0)).toBe(5.5);
            expect(calculateDailyMoraleReversion(5.5, 5)).toBe(5.5);
        });

        it('slows high-morale decay and accelerates low-morale recovery with PSYCHOLOGY_EXPERT', () => {
            const highLv0 = calculateDailyMoraleReversion(9.5, 0);
            const highLv5 = calculateDailyMoraleReversion(9.5, 5);
            // 9.5 + (5.5 - 9.5) * 0.12 = 9.02; Lv5 uses 0.06 -> 9.26
            expect(highLv0).toBeCloseTo(9.02, 2);
            expect(highLv5).toBeCloseTo(9.26, 2);
            expect(highLv5).toBeGreaterThan(highLv0);

            const lowLv0 = calculateDailyMoraleReversion(2.5, 0);
            const lowLv5 = calculateDailyMoraleReversion(2.5, 5);
            // 2.5 + (5.5 - 2.5) * 0.12 = 2.86; Lv5 uses 0.192 -> 3.076
            expect(lowLv0).toBeCloseTo(2.86, 2);
            expect(lowLv5).toBeCloseTo(3.076, 2);
            expect(lowLv5).toBeGreaterThan(lowLv0);
        });
    });
});
