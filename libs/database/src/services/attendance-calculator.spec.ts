import { calculateMatchAttendance } from './attendance-calculator';
import { getFanCap } from '../entities/fan.entity';

describe('calculateMatchAttendance (strictly monotonic concave curve)', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('strictly increases home attendance as fans grow from 0% to 100% and beyond cap (fixes 83.3% regression)', () => {
    // Pin fluctuation to 1.0 (random = 0.5) so we test the pure deterministic curve
    jest.spyOn(Math, 'random').mockReturnValue(0.5);

    const tier = 1;
    const cap = getFanCap(tier);
    const hugeStadium = 500_000;

    let prev = -1;
    for (const frac of [0.01, 0.1, 0.3, 0.5, 0.75, 0.833, 0.9, 1.0, 1.15]) {
      const fans = Math.round(cap * frac);
      const att = calculateMatchAttendance(fans, 0, 50, 50, hugeStadium, tier);
      expect(att).toBeGreaterThan(prev);
      expect(att).toBeLessThanOrEqual(fans);
      prev = att;
    }
  });

  it('never exceeds stadium capacity or home fan count for micro clubs', () => {
    jest.spyOn(Math, 'random').mockReturnValue(1.0); // +5% fluctuation
    const micro = calculateMatchAttendance(500, 0, 100, 50, 10_000, 4);
    expect(micro).toBeLessThanOrEqual(500);
    expect(micro).toBeGreaterThan(200);

    const capped = calculateMatchAttendance(200_000, 100_000, 100, 100, 50_000, 1);
    expect(capped).toBe(50_000);
  });
});
