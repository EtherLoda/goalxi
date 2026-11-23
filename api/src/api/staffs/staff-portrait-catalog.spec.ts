import { StaffRole } from '@goalxi/database';
import { generateStaffName } from './staff-name-pools';
import { pickStaffPortrait, STAFF_PORTRAITS } from './staff-portrait-catalog';

describe('staff portrait catalog', () => {
  it('covers every staff role with at least five variants', () => {
    for (const role of Object.values(StaffRole)) {
      const variants = STAFF_PORTRAITS.filter((p) => p.role === role);
      expect(variants.length).toBeGreaterThanOrEqual(5);
      expect(pickStaffPortrait(role).role).toBe(role);
    }
  });

  it('has unique portrait keys, except the documented analyst reuse', () => {
    // Every role owns its own art files; YOUTH_ANALYST is the single
    // exception: it has no dedicated portraits yet and borrows the youth
    // scout set, so those keys appear twice in the catalog. Guard both halves
    // of that bargain — nothing else may share a key, and the analyst may not
    // repeat one inside its own pool or point at a file no scout owns.
    const owned = STAFF_PORTRAITS.filter(
      (p) => p.role !== StaffRole.YOUTH_ANALYST,
    ).map((p) => p.key);
    expect(new Set(owned).size).toBe(owned.length);

    const scoutKeys = STAFF_PORTRAITS.filter(
      (p) => p.role === StaffRole.YOUTH_SCOUT,
    ).map((p) => p.key);
    const analystKeys = STAFF_PORTRAITS.filter(
      (p) => p.role === StaffRole.YOUTH_ANALYST,
    ).map((p) => p.key);

    expect(new Set(analystKeys).size).toBe(analystKeys.length);
    for (const key of analystKeys) {
      expect(scoutKeys).toContain(key);
    }
  });

  it('uses role-appropriate honorifics', () => {
    expect(generateStaffName(StaffRole.TEAM_DOCTOR, 'female', 'GB')).toMatch(
      /^Dr\. /,
    );
    expect(
      generateStaffName(StaffRole.PSYCHOLOGY_EXPERT, 'male', 'JP'),
    ).toMatch(/^Dr\. /);
    expect(generateStaffName(StaffRole.FINANCE_DIRECTOR, 'male', 'US')).toMatch(
      /^Director /,
    );
    expect(
      generateStaffName(StaffRole.TECHNICAL_COACH, 'female', 'IT'),
    ).not.toMatch(/^Coach /);
  });

  it('draws names from the portrait nationality pool', () => {
    const names = new Set(
      Array.from({ length: 20 }, () =>
        generateStaffName(StaffRole.STRENGTH_COACH, 'male', 'JP'),
      ),
    );
    for (const name of names) {
      expect(name).toMatch(/(Nakamura|Kobayashi|Sato|Tanaka|Watanabe|Ito)$/);
    }
  });
});
