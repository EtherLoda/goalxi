import {
    FanExpectation,
    HOME_EXPECTED_SHIFT,
    PERF_DELTA_MAX,
    PERF_DELTA_MIN,
    TeamPowerPlayerInput,
    calculateExpectedMatchScore,
    calculateFanEmotionDelta,
    calculateFanEmotionReversion,
    calculateNextPerfDelta,
    calculateRosterPower,
    calculateTeamPowerRating,
    calculateWeeklyFanEmotionReversion,
    getFanExpectation,
    getFanExpectationTier,
} from './team-power-calculator';

function makeOutfield(
    id: number,
    skill: number,
    overrides?: Partial<TeamPowerPlayerInput>,
): TeamPowerPlayerInput {
    return {
        id,
        isGoalkeeper: false,
        experience: 0,
        form: 3.0,
        currentSkills: {
            physical: { pace: skill, strength: skill },
            technical: {
                finishing: skill,
                passing: skill,
                dribbling: skill,
                defending: skill,
            },
            mental: { positioning: skill, composure: skill },
            setPieces: { freeKicks: skill, penalties: skill },
        },
        ...overrides,
    };
}

function makeGk(
    id: number,
    skill: number,
    overrides?: Partial<TeamPowerPlayerInput>,
): TeamPowerPlayerInput {
    return {
        id,
        isGoalkeeper: true,
        experience: 0,
        form: 3.0,
        currentSkills: {
            physical: { pace: skill, strength: skill },
            technical: {
                reflexes: skill,
                handling: skill,
                aerial: skill,
            },
            mental: { positioning: skill, composure: skill },
            setPieces: { freeKicks: skill, penalties: skill },
        },
        ...overrides,
    };
}

function makeSquad(skill: number, extras: TeamPowerPlayerInput[] = []): TeamPowerPlayerInput[] {
    const squad: TeamPowerPlayerInput[] = [makeGk(1, skill)];
    for (let i = 2; i <= 11; i++) {
        squad.push(makeOutfield(i, skill));
    }
    return [...squad, ...extras];
}

describe('team-power-calculator', () => {
    describe('calculateRosterPower', () => {
        it('scales cleanly with player skills and is immune to low-skill bench bloat', () => {
            const ovr10 = calculateRosterPower(makeSquad(10));
            const ovr14 = calculateRosterPower(makeSquad(14));
            const bloatedOvr14 = calculateRosterPower(
                makeSquad(
                    14,
                    Array.from({ length: 20 }, (_, i) => makeOutfield(100 + i, 2)),
                ),
            );

            expect(ovr14).toBeGreaterThan(ovr10);
            // 4 OVR diff ≈ +200 points on the 0–1,000+ scale
            expect(ovr14 - ovr10).toBeGreaterThan(180);
            expect(ovr14 - ovr10).toBeLessThan(230);
            expect(bloatedOvr14).toBe(ovr14);
        });

        it('excludes severe injuries when at least 11 healthy players exist, and falls back otherwise', () => {
            const healthySquad = makeSquad(14, [makeOutfield(99, 6)]);
            const injuredStar = makeSquad(14, [makeOutfield(99, 6)]);
            injuredStar[2] = makeOutfield(3, 14, { injuryState: 'severe' });

            const fullPower = calculateRosterPower(healthySquad);
            const injuredPower = calculateRosterPower(injuredStar);
            expect(injuredPower).toBeLessThan(fullPower);

            // If squad only has 11 total players and one is severe, fallback keeps full squad
            const thinSquad = makeSquad(14);
            thinSquad[2] = makeOutfield(3, 14, { injuryState: 'severe' });
            expect(calculateRosterPower(thinSquad)).toBe(calculateRosterPower(makeSquad(14)));
        });

        it('does not reward potential or specialty (only current skills, exp, mild form)', () => {
            const base = makeSquad(12);
            const withExtras = makeSquad(12).map((p) => ({
                ...p,
                potentialAbility: 200,
                coreSpecialty: 'POACHER',
                coreSpecialtyTier: 'GOLD',
            }));
            expect(calculateRosterPower(withExtras)).toBe(calculateRosterPower(base));
        });
    });

    describe('calculateExpectedMatchScore & PerfDelta', () => {
        it('matches engine strength-gap curve (0 -> 0.50, +200 -> ~0.72)', () => {
            expect(calculateExpectedMatchScore(600, 600, 0)).toBeCloseTo(0.5, 4);
            const ePlus200 = calculateExpectedMatchScore(700, 500, 0);
            expect(ePlus200).toBeGreaterThan(0.71);
            expect(ePlus200).toBeLessThan(0.74);

            // Home/away expected scores sum to 1.0
            const homeE = calculateExpectedMatchScore(600, 600, HOME_EXPECTED_SHIFT);
            const awayE = calculateExpectedMatchScore(600, 600, -HOME_EXPECTED_SHIFT);
            expect(homeE + awayE).toBeCloseTo(1.0, 4);
            expect(homeE).toBeGreaterThan(0.53);
            expect(homeE).toBeLessThan(0.55);
        });

        it('keeps PerfDelta strictly bounded in [-80, +80] and decays toward 0', () => {
            let delta = 0;
            for (let i = 0; i < 40; i++) {
                delta = calculateNextPerfDelta(delta, 1, 0.1);
            }
            expect(delta).toBeLessThanOrEqual(PERF_DELTA_MAX);

            let neg = 0;
            for (let i = 0; i < 40; i++) {
                neg = calculateNextPerfDelta(neg, 0, 0.9);
            }
            expect(neg).toBeGreaterThanOrEqual(PERF_DELTA_MIN);

            // Equal result with E=0.5 decays toward 0
            expect(calculateNextPerfDelta(50.0, 0.5, 0.5)).toBeCloseTo(46.0, 2);
            expect(calculateTeamPowerRating(500, 1000)).toBe(580);
        });
    });

    describe('7-tier FanExpectation & calculateFanEmotionDelta', () => {
        it('maps expected scores symmetrically into 7 tiers', () => {
            expect(getFanExpectation(0.88)).toBe(FanExpectation.HEAVY_FAVORITES);
            expect(getFanExpectation(0.75)).toBe(FanExpectation.CLEAR_FAVORITES);
            expect(getFanExpectation(0.62)).toBe(FanExpectation.SLIGHT_FAVORITES);
            expect(getFanExpectation(0.50)).toBe(FanExpectation.EVENLY_MATCHED);
            expect(getFanExpectation(0.536)).toBe(FanExpectation.EVENLY_MATCHED); // equal team at home
            expect(getFanExpectation(0.38)).toBe(FanExpectation.SLIGHT_UNDERDOGS);
            expect(getFanExpectation(0.25)).toBe(FanExpectation.CLEAR_UNDERDOGS);
            expect(getFanExpectation(0.12)).toBe(FanExpectation.HEAVY_UNDERDOGS);

            expect(getFanExpectationTier(0.88).zh).toBe('碾压必胜');
            expect(getFanExpectationTier(0.50).zh).toBe('势均力敌');
            expect(getFanExpectationTier(0.12).zh).toBe('期待奇迹');
        });

        it('fixes the legacy draw-penalty bug and eliminates inflation at equal strength', () => {
            expect(
                calculateFanEmotionDelta({ actualScore: 1, expectedScore: 0.5, goalDiff: 1 }),
            ).toBe(7);
            expect(
                calculateFanEmotionDelta({ actualScore: 0.5, expectedScore: 0.5, goalDiff: 0 }),
            ).toBe(0);
            expect(
                calculateFanEmotionDelta({ actualScore: 0, expectedScore: 0.5, goalDiff: -1 }),
            ).toBe(-7);
        });

        it('rewards underdog draws/wins much more than heavy-favorite blowouts', () => {
            const giantCrushes = calculateFanEmotionDelta({
                actualScore: 1,
                expectedScore: 0.88,
                goalDiff: 4,
            });
            const minnowDraws = calculateFanEmotionDelta({
                actualScore: 0.5,
                expectedScore: 0.12,
                goalDiff: 0,
            });
            const minnowWins = calculateFanEmotionDelta({
                actualScore: 1,
                expectedScore: 0.12,
                goalDiff: 1,
            });
            const minnowBlownOut = calculateFanEmotionDelta({
                actualScore: 0,
                expectedScore: 0.12,
                goalDiff: -4,
            });
            const giantUpset = calculateFanEmotionDelta({
                actualScore: 0,
                expectedScore: 0.88,
                goalDiff: -1,
            });

            expect(giantCrushes).toBe(2);
            expect(minnowDraws).toBe(5);
            expect(minnowWins).toBe(12);
            expect(minnowBlownOut).toBe(-2);
            expect(giantUpset).toBe(-12);
        });

        it('reverts fanEmotion 10% weekly toward 50 (and ~5.1% symmetrically per semi-weekly tick)', () => {
            expect(calculateWeeklyFanEmotionReversion(100)).toBe(95);
            expect(calculateWeeklyFanEmotionReversion(0)).toBe(5);
            expect(calculateWeeklyFanEmotionReversion(50)).toBe(50);

            expect(calculateFanEmotionReversion(100, 2)).toBe(97);
            expect(calculateFanEmotionReversion(0, 2)).toBe(3);
            expect(calculateFanEmotionReversion(90, 2)).toBe(88);
            expect(calculateFanEmotionReversion(10, 2)).toBe(12);
            expect(calculateFanEmotionReversion(50, 2)).toBe(50);
        });
    });
});
