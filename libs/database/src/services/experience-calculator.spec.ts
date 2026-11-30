import {
    getExperienceUpgradeCost,
    getCumulativeExperienceForLevel,
    getExperienceLevel,
    calculateMatchExperience,
    calculateYouthMatchExperience,
    rollYouthCandidateExperience,
    addExperience,
    MATCH_EXPERIENCE_CONFIG,
    YOUTH_MATCH_EXPERIENCE,
} from './experience-calculator';
import { MatchType } from '../entities/match.entity';

describe('Experience Calculator', () => {
    describe('getExperienceUpgradeCost', () => {
        it('should return 10 for level 0 (XP needed to reach L1)', () => {
            expect(getExperienceUpgradeCost(0)).toBe(10);
        });

        it('should return 20 for level 5 (XP needed to reach L6)', () => {
            expect(getExperienceUpgradeCost(5)).toBe(20);
        });

        it('should return 30 for level 10 (XP needed to reach L11)', () => {
            expect(getExperienceUpgradeCost(10)).toBe(30);
        });

        it('should return 40 for level 15 (XP needed to reach L16)', () => {
            expect(getExperienceUpgradeCost(15)).toBe(40);
        });

        it('should follow the linear cost formula cost(L) = 10 + 2L', () => {
            expect(getExperienceUpgradeCost(20)).toBe(50);
            expect(getExperienceUpgradeCost(50)).toBe(110);
        });
    });

    describe('getExperienceLevel & getCumulativeExperienceForLevel', () => {
        it('should return level 0 for 0 experience (level starts at 0)', () => {
            expect(getExperienceLevel(0)).toBe(0);
            expect(getCumulativeExperienceForLevel(0)).toBe(0);
        });

        it('should return level 0 for 9 experience (one XP short of L1)', () => {
            expect(getExperienceLevel(9)).toBe(0);
        });

        it('should return level 1 for 10 experience', () => {
            expect(getExperienceLevel(10)).toBe(1);
            expect(getCumulativeExperienceForLevel(1)).toBe(10);
        });

        it('should return level 1 for 21 experience (one short of L2 at 22)', () => {
            expect(getExperienceLevel(21)).toBe(1);
        });

        it('should return level 2 for 22 experience (L0:10 + L1:12)', () => {
            expect(getExperienceLevel(22)).toBe(2);
            expect(getCumulativeExperienceForLevel(2)).toBe(22);
        });

        it('should return level 5 for 70 experience (cumulative: 10+12+14+16+18)', () => {
            expect(getExperienceLevel(70)).toBe(5);
            expect(getCumulativeExperienceForLevel(5)).toBe(70);
        });

        it('reaches L13-L15 across 12 league seasons (30 matches/season = 360 XP)', () => {
            expect(getCumulativeExperienceForLevel(13)).toBe(286);
            expect(getCumulativeExperienceForLevel(14)).toBe(322);
            expect(getCumulativeExperienceForLevel(15)).toBe(360);
            expect(getExperienceLevel(288)).toBe(13); // 80% attendance over 12 seasons
            expect(getExperienceLevel(324)).toBe(14); // 90% attendance over 12 seasons
            expect(getExperienceLevel(360)).toBe(15); // 100% attendance over 12 seasons
        });

        it('should have no level cap (1000 XP → L27)', () => {
            expect(getExperienceLevel(1000)).toBe(27);
        });

        it('should support very high levels (100k XP → L311)', () => {
            expect(getExperienceLevel(100000)).toBe(311);
        });
    });

    describe('calculateMatchExperience & calculateYouthMatchExperience', () => {
        it('should return 0 for TOURNAMENT matches', () => {
            expect(calculateMatchExperience(MatchType.TOURNAMENT, 90)).toBe(0);
        });

        it('should return full XP for 90 minutes', () => {
            expect(calculateMatchExperience(MatchType.LEAGUE, 90)).toBe(1.0);
            expect(calculateMatchExperience(MatchType.CUP, 90)).toBe(1.0);
            expect(calculateMatchExperience(MatchType.PLAYOFF, 90)).toBe(2.0);
            expect(calculateMatchExperience(MatchType.NATIONAL_TEAM, 90)).toBe(5.0);
            expect(calculateMatchExperience(MatchType.FRIENDLY, 90)).toBe(0.1);
        });

        it('should scale proportionally for less than 90 minutes', () => {
            expect(calculateMatchExperience(MatchType.LEAGUE, 45)).toBe(0.5);
            expect(calculateMatchExperience(MatchType.LEAGUE, 30)).toBeCloseTo(0.333, 3);
            expect(calculateMatchExperience(MatchType.LEAGUE, 0)).toBe(0);
        });

        it('should cap at 90 minutes', () => {
            expect(calculateMatchExperience(MatchType.LEAGUE, 120)).toBe(1.0);
        });

        it('grants 0.1 XP for a full 90-minute youth match and scales with minutes', () => {
            expect(YOUTH_MATCH_EXPERIENCE).toBe(0.1);
            expect(calculateYouthMatchExperience(90)).toBe(0.1);
            expect(calculateYouthMatchExperience(45)).toBe(0.05);
            expect(calculateYouthMatchExperience(0)).toBe(0);
            expect(calculateYouthMatchExperience(120)).toBe(0.1);
        });
    });

    describe('rollYouthCandidateExperience', () => {
        it('generates initial youth candidate XP strictly within L1-L2 (10..34 XP)', () => {
            expect(getExperienceLevel(rollYouthCandidateExperience(() => 0))).toBe(1);
            expect(getExperienceLevel(rollYouthCandidateExperience(() => 0.49))).toBe(1);
            expect(getExperienceLevel(rollYouthCandidateExperience(() => 0.5))).toBe(2);
            expect(getExperienceLevel(rollYouthCandidateExperience(() => 1))).toBe(2);
        });
    });

    describe('addExperience (cumulative, no reset on level-up)', () => {
        it('should add experience without level up (sub-L1 threshold)', () => {
            const result = addExperience(1, 0, 0.5);
            expect(result.experienceAfter).toBe(0.5);
            expect(result.levelBefore).toBe(0);
            expect(result.levelAfter).toBe(0);
            expect(result.experienceGained).toBe(0.5);
        });

        it('preserves cumulative XP across level-up (regression guard against 10-match reset bug)', () => {
            // Crossing L0 -> L1 must retain 10 XP (NOT reset to 0!)
            const r1 = addExperience(1, 9, 1);
            expect(r1.levelBefore).toBe(0);
            expect(r1.levelAfter).toBe(1);
            expect(r1.experienceAfter).toBe(10);

            // Playing 360 full league matches from 0 must reach 360 XP = L15
            let xp = 0;
            for (let m = 0; m < 360; m++) {
                xp = addExperience(1, xp, 1.0).experienceAfter;
            }
            expect(xp).toBe(360);
            expect(getExperienceLevel(xp)).toBe(15);
        });

        it('should level up multiple times while preserving total XP (50 XP → L3)', () => {
            const result = addExperience(1, 0, 50);
            expect(result.levelAfter).toBe(3);
            expect(result.experienceAfter).toBe(50);
        });

        it('should not cap at any level (1000 XP → L27)', () => {
            const result = addExperience(1, 0, 1000);
            expect(result.levelAfter).toBe(27);
            expect(result.experienceAfter).toBe(1000);
        });
    });

    describe('MATCH_EXPERIENCE_CONFIG', () => {
        it('should have correct values for all match types', () => {
            expect(MATCH_EXPERIENCE_CONFIG[MatchType.LEAGUE]).toBe(1.0);
            expect(MATCH_EXPERIENCE_CONFIG[MatchType.CUP]).toBe(1.0);
            expect(MATCH_EXPERIENCE_CONFIG[MatchType.TOURNAMENT]).toBe(0);
            expect(MATCH_EXPERIENCE_CONFIG[MatchType.FRIENDLY]).toBe(0.1);
            expect(MATCH_EXPERIENCE_CONFIG[MatchType.NATIONAL_TEAM]).toBe(5.0);
            expect(MATCH_EXPERIENCE_CONFIG[MatchType.PLAYOFF]).toBe(2.0);
        });
    });
});
