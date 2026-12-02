import { ConditionSystem } from "./condition.system";
import { Team } from "../classes/Team";
import { Player } from "../../types/player.types";
import { TacticalPlayer } from "../types/simulation.types";

describe("ConditionSystem - experience multiplier", () => {
    describe("source-of-truth constants (tripwire against accidental edits)", () => {
        it("should pin E_BASE_BONUS = 0.03 (rookie gets a non-zero 3% bonus)", () => {
            // private static, accessed via `as any` for tripwire
            expect(ConditionSystem["E_BASE_BONUS"]).toBe(0.03);
        });
        it("should pin E_LIMIT_BONUS = 0.22 (total cap = 25%)", () => {
            // private static, accessed via `as any` for tripwire
            expect(ConditionSystem["E_LIMIT_BONUS"]).toBe(0.22);
        });
        it("should pin E_GROWTH_K = 100 (slow saturation so L20+ still feels different)", () => {
            // private static, accessed via `as any` for tripwire
            expect(ConditionSystem["E_GROWTH_K"]).toBe(100);
        });
        it("should pin PENALTY_E_LIMIT = 0.47 (penalty cap = 50%, 2x the general cap)", () => {
            // private static, accessed via `as any` for tripwire
            expect(ConditionSystem["PENALTY_E_LIMIT"]).toBe(0.47);
        });
    });

    describe("calculateMultiplier() - exp factor shape", () => {
        // Native 1..8+ scale (floor=0.55, a=0.25, >=8 => 1.00): statusCurve(5.0) = 0.894281
        const STATUS_AT_5 = 0.894281;
        const baseline = { currentFit: 9, startFit: 9, status: 5.0 };

        it("L0 (0 XP) -> expFactor = 1.03 (just the 3% base)", () => {
            const m = ConditionSystem.calculateMultiplier(baseline.currentFit, baseline.startFit, baseline.status, 0);
            expect(m).toBeCloseTo(STATUS_AT_5 * 1.03, 3);
        });

        it("L1 (10 XP) -> expFactor = 1.05 (rookie + first 2% saturation)", () => {
            // 0.03 + 0.22*10/110 = 0.03 + 0.02 = 0.05 -> factor 1.05
            const m = ConditionSystem.calculateMultiplier(baseline.currentFit, baseline.startFit, baseline.status, 10);
            expect(m).toBeCloseTo(STATUS_AT_5 * 1.05, 3);
        });

        it("L5 (70 XP) -> expFactor = 1.13 (L5 reaches the base+limit/2 mid-point)", () => {
            // At exp=K=100, factor = 1 + base + limit/2 = 1 + 0.03 + 0.11 = 1.14
            // exp=70 is just under 100, so factor ~= 1 + 0.03 + 0.22*70/170 = 1 + 0.03 + 0.0906 = 1.121
            const m = ConditionSystem.calculateMultiplier(baseline.currentFit, baseline.startFit, baseline.status, 70);
            expect(m).toBeCloseTo(STATUS_AT_5 * (1 + 0.03 + 0.22 * 70 / 170), 3);
        });

        it("L10 (190 XP) -> expFactor = 1.166 (L10 should still feel different from L5)", () => {
            // 0.03 + 0.22*190/290 = 0.03 + 0.1441 = 0.1741 -> factor 1.174
            const m = ConditionSystem.calculateMultiplier(baseline.currentFit, baseline.startFit, baseline.status, 190);
            expect(m).toBeCloseTo(STATUS_AT_5 * (1 + 0.03 + 0.22 * 190 / 290), 3);
        });

        it("L18 (486 XP) -> expFactor ~ 1.21 (approaching the 25% cap)", () => {
            // 0.03 + 0.22*486/586 = 0.03 + 0.1824 = 0.2124 -> factor 1.212
            const m = ConditionSystem.calculateMultiplier(baseline.currentFit, baseline.startFit, baseline.status, 486);
            expect(m).toBeCloseTo(STATUS_AT_5 * (1 + 0.03 + 0.22 * 486 / 586), 3);
        });

        it("exp=INF -> expFactor approaches but never exceeds 1.25 (cap)", () => {
            const m = ConditionSystem.calculateMultiplier(baseline.currentFit, baseline.startFit, baseline.status, 1e9);
            // calculateMultiplier rounds to 3 decimal places (1.06568 -> 1.066)
            expect(m).toBeLessThan(STATUS_AT_5 * 1.25 + 1e-3);
            expect(m).toBeGreaterThan(STATUS_AT_5 * 1.24);
        });

        it("should be monotonically non-decreasing in exp (L0 < L1 < L2 ... < cap)", () => {
            const xs = [0, 10, 22, 36, 70, 162, 286, 450, 580, 1000, 1e6];
            let prev = -Infinity;
            for (const x of xs) {
                const m = ConditionSystem.calculateMultiplier(baseline.currentFit, baseline.startFit, baseline.status, x);
                expect(m).toBeGreaterThanOrEqual(prev);
                prev = m;
            }
        });

        it("should handle negative / non-finite exp gracefully (NaN -> base, 0 -> base)", () => {
            const a = ConditionSystem.calculateMultiplier(baseline.currentFit, baseline.startFit, baseline.status, NaN);
            const b = ConditionSystem.calculateMultiplier(baseline.currentFit, baseline.startFit, baseline.status, -50);
            // Both should clamp to the L0 behaviour (expFactor = 1.03)
            expect(a).toBeCloseTo(b, 3);
        });
    });

    describe("calculatePenaltyMultiplier() - 50% cap", () => {
        const STATUS_AT_5 = 0.894281;

        it("L0 (0 XP) -> expFactor = 1.03 (same 3% base as general)", () => {
            const m = ConditionSystem.calculatePenaltyMultiplier(5.0, 0);
            expect(m).toBeCloseTo(STATUS_AT_5 * 1.03, 3);
        });

        it("L10 (190 XP) -> penalty bonus noticeably higher than general (cap 50% > cap 25%)", () => {
            const penM = ConditionSystem.calculatePenaltyMultiplier(5.0, 190);
            const genM = ConditionSystem.calculateMultiplier(9, 9, 5.0, 190);
            expect(penM).toBeGreaterThan(genM);
        });

        it("exp=INF -> penalty multiplier approaches 50% cap (1.5 * general cap)", () => {
            const m = ConditionSystem.calculatePenaltyMultiplier(5.0, 1e9);
            expect(m).toBeLessThan(STATUS_AT_5 * 1.50 + 1e-3);
            expect(m).toBeGreaterThan(STATUS_AT_5 * 1.49);
        });
    });

    describe("getMultiplierWithFitnessFactor() - same exp formula as calculateMultiplier", () => {
        const STATUS_AT_5 = 0.894281;

        it("L0 (0 XP, full stamina, mid form) -> multiplier close to 1.0 * 0.8943 * 1.03", () => {
            const r = ConditionSystem.getMultiplierWithFitnessFactor(9, 9, 5.0, 0);
            expect(r.fitnessFactor).toBe(1.0);
            expect(r.multiplier).toBeCloseTo(STATUS_AT_5 * 1.03, 3);
        });

        it("L20+ (580 XP) -> multiplier near 1.089 (0.8943 * 1.218)", () => {
            const r = ConditionSystem.getMultiplierWithFitnessFactor(9, 9, 5.0, 580);
            expect(r.fitnessFactor).toBe(1.0);
            expect(r.multiplier).toBeCloseTo(STATUS_AT_5 * (1 + 0.03 + 0.22 * 580 / 680), 3);
        });

        it("form >= 8.0 reaches 100% status factor and floor at 1.0 is 55%", () => {
            expect(ConditionSystem.calculateMultiplier(9, 9, 8.0, 0)).toBeCloseTo(1.0 * 1.03, 3);
            expect(ConditionSystem.calculateMultiplier(9, 9, 8.99, 0)).toBeCloseTo(1.0 * 1.03, 3);
            expect(ConditionSystem.calculateMultiplier(9, 9, 1.0, 0)).toBeCloseTo(0.55 * 1.03, 3);
        });

        it("should match calculateMultiplier when stamina is full (fitness=1.0)", () => {
            // Both call paths must produce the same exp factor; the snapshot
            // path should never diverge from the snapshot-free one.
            for (const exp of [0, 10, 70, 190, 486, 1000, 1e6]) {
                const a = ConditionSystem.calculateMultiplier(9, 9, 5.0, exp);
                const b = ConditionSystem.getMultiplierWithFitnessFactor(9, 9, 5.0, exp).multiplier;
                expect(a).toBeCloseTo(b, 4);
            }
        });
    });

    describe("fitnessFactor monotonicity, calibration, and match-stamina bug fixes", () => {
        const mkPlayer = (id: number, stamina: number, position = "CM"): Player => ({
            id,
            name: `P${id}`,
            position,
            exactAge: [25, 0],
            attributes: {
                finishing: 10,
                composure: 10,
                positioning: 10,
                strength: 10,
                pace: 10,
                dribbling: 10,
                passing: 10,
                defending: 10,
                freeKicks: 10,
                penalties: 10,
            },
            currentStamina: stamina,
            form: 5.0,
            experience: 10,
        });

        it("is monotonically non-decreasing in starting stamina at min 45 and min 90 across 1..8.99", () => {
            const staminas = [1.0, 1.5, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 8.99];
            const ff45: number[] = [];
            const ff90: number[] = [];

            for (let idx = 0; idx < staminas.length; idx++) {
                const s0 = staminas[idx];
                const tp: TacticalPlayer = {
                    player: mkPlayer(idx + 1, s0),
                    positionKey: "CM",
                };
                const team = new Team("StaminaTest", [tp]);
                for (let t = 1; t <= 45; t++) {
                    team.updateCondition(1, false);
                }
                ff45.push(ConditionSystem.getFitnessFactor(team.playerFitness[0], s0));
                for (let t = 46; t <= 90; t++) {
                    team.updateCondition(1, t === 46);
                }
                ff90.push(ConditionSystem.getFitnessFactor(team.playerFitness[0], s0));
            }

            // Low stamina (1.0) must suffer clear fatigue by 90', not stay at 1.0
            expect(ff90[0]).toBeLessThan(0.3);
            expect(ff45[0]).toBeLessThan(0.3);
            // Peak 8-tier stamina (8.99) finishes 90' at 100% fitnessFactor
            expect(ff90[ff90.length - 1]).toBe(1.0);
            // Sharp tier separation: 7 (~83%) vs 5 (~58.5%) separated by > 20 pts at 90'
            const idx5 = staminas.indexOf(5.0);
            const idx7 = staminas.indexOf(7.0);
            expect(ff90[idx7]).toBeGreaterThan(0.8);
            expect(ff90[idx7]).toBeLessThan(0.88);
            expect(ff90[idx5]).toBeGreaterThan(0.55);
            expect(ff90[idx5]).toBeLessThan(0.63);
            expect(ff90[idx7] - ff90[idx5]).toBeGreaterThan(0.2);

            for (let i = 1; i < staminas.length; i++) {
                expect(ff45[i]).toBeGreaterThanOrEqual(ff45[i - 1]);
                expect(ff90[i]).toBeGreaterThanOrEqual(ff90[i - 1]);
            }
        });

        it("REGRESSION: currentStamina === 0 is preserved instead of falling back to 4.5", () => {
            const tp: TacticalPlayer = {
                player: mkPlayer(1, 0),
                positionKey: "CM",
            };
            const team = new Team("ZeroStaminaTest", [tp]);
            expect(team.playerFitness[0]).toBe(0);
            expect(ConditionSystem.getFitnessFactor(team.playerFitness[0], 0)).toBeLessThan(0.3);
        });

        it("REGRESSION: extra time (91' = 0.4x, 106' = 0.15x) makes 120' strictly more fatigued than 105'", () => {
            const simulateTo120 = (s0: number) => {
                const tp: TacticalPlayer = {
                    player: mkPlayer(1, s0),
                    positionKey: "CM",
                };
                const team = new Team("ETTest", [tp]);
                for (let t = 1; t <= 90; t++) {
                    team.updateCondition(1, t === 46 ? 1.0 : 0, t);
                }
                const ff90 = ConditionSystem.getFitnessFactor(team.playerFitness[0], s0);
                for (let t = 91; t <= 105; t++) {
                    team.updateCondition(1, t === 91 ? 0.4 : 0, t);
                }
                const ff105 = ConditionSystem.getFitnessFactor(team.playerFitness[0], s0);
                for (let t = 106; t <= 120; t++) {
                    team.updateCondition(1, t === 106 ? 0.15 : 0, t);
                }
                const ff120 = ConditionSystem.getFitnessFactor(team.playerFitness[0], s0);
                return { ff90, ff105, ff120 };
            };

            const peak = simulateTo120(8.99);
            expect(peak.ff90).toBe(1.0);
            expect(peak.ff105).toBeLessThan(peak.ff90);
            expect(peak.ff120).toBeLessThan(peak.ff105);
            expect(peak.ff120).toBeGreaterThan(0.82);

            const solid = simulateTo120(7.0);
            expect(solid.ff90).toBeLessThan(0.88);
            expect(solid.ff105).toBeLessThan(solid.ff90);
            expect(solid.ff120).toBeLessThan(solid.ff105);
            expect(solid.ff120).toBeLessThan(0.7);
        });

        it("REGRESSION: goalkeepers decay at 0.4x the outfield rate", () => {
            const gk: TacticalPlayer = {
                player: mkPlayer(1, 6.0, "GK"),
                positionKey: "GK",
            };
            const cm: TacticalPlayer = {
                player: mkPlayer(2, 6.0, "CM"),
                positionKey: "CM",
            };
            const team = new Team("GKDecayTest", [gk, cm]);
            for (let t = 1; t <= 90; t++) {
                team.updateCondition(1, t === 46 ? 1.0 : 0, t);
            }
            expect(team.playerFitness[0]).toBeGreaterThan(team.playerFitness[1]);
            expect(ConditionSystem.getFitnessFactor(team.playerFitness[0], 6.0)).toBe(1.0);
            expect(ConditionSystem.getFitnessFactor(team.playerFitness[1], 6.0)).toBeLessThan(1.0);
        });

        it("handles non-positive / NaN startFit gracefully without NaN or Infinity", () => {
            for (const bad of [0, -1, NaN]) {
                const ff = ConditionSystem.getFitnessFactor(0, bad);
                const mult = ConditionSystem.calculateMultiplier(0, bad, 5.0, 10);
                expect(Number.isFinite(ff)).toBe(true);
                expect(Number.isFinite(mult)).toBe(true);
                expect(ff).toBeGreaterThan(0);
                expect(ff).toBeLessThanOrEqual(1);
            }
        });
    });
});
