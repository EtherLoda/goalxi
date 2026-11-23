import { derivePotentialLevel } from '@goalxi/database';
import { generatePlayerData } from './player-generator';

/**
 * Plan C (docs/design/potential-level-plan.md §3): the player-facing
 * potential level of newly generated senior players should peak at 12-13
 * and keep 16+ rare (~7%). Statistical, so the bands are generous.
 */
describe('generatePlayerData potential distribution (plan C)', () => {
  const N = 20000;
  const counts = new Array<number>(21).fill(0);

  beforeAll(() => {
    for (let i = 0; i < N; i++) {
      const player = generatePlayerData();
      counts[derivePotentialLevel(player.potentialSkills)]++;
    }
  });

  const share = (from: number, to = 20) =>
    counts.slice(from, to + 1).reduce((a, b) => a + b, 0) / N;

  it('peaks at level 12 or 13', () => {
    const peak = counts.indexOf(Math.max(...counts));
    expect([12, 13]).toContain(peak);
  });

  it('puts roughly a third to a half of players in 12-13', () => {
    expect(share(12, 13)).toBeGreaterThan(0.3);
    expect(share(12, 13)).toBeLessThan(0.5);
  });

  it('keeps level 16+ rare (about 7%)', () => {
    expect(share(16)).toBeGreaterThan(0.04);
    expect(share(16)).toBeLessThan(0.11);
  });

  it('keeps level 18+ very rare', () => {
    expect(share(18)).toBeLessThan(0.02);
  });

  it('PA tracks the level (PA ≈ top-4 average / 20 × 100)', () => {
    for (let i = 0; i < 200; i++) {
      const p = generatePlayerData();
      const level = derivePotentialLevel(p.potentialSkills);
      const avgFromPa = p.potentialAbility / 5; // rounding error ≤ 0.1
      expect(avgFromPa).toBeGreaterThanOrEqual(level - 0.1);
      expect(avgFromPa).toBeLessThan(level + 1.1);
    }
  });
});
