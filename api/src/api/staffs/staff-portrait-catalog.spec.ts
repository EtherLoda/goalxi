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

  it('has unique portrait keys across every role', () => {
    // Every role owns its own art files: the analyst's dedicated
    // `youth_analyst-*` set removed the last cross-role reuse, so no key may
    // appear twice in the catalog any more.
    const keys = STAFF_PORTRAITS.map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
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
