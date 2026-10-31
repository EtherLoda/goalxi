import { teamInitials } from '@/lib/team-initials';

describe('teamInitials', () => {
  it('keeps two Han characters, not one', () => {
    expect(teamInitials('镇江建工')).toBe('镇江');
    expect(teamInitials('天津雄狮')).toBe('天津');
  });

  it('takes initials of the first two Latin words', () => {
    expect(teamInitials('Hello Goalxi FC')).toBe('HG');
    expect(teamInitials('Snack Attack United')).toBe('SA');
  });

  it('falls back to two letters when there is only one word', () => {
    expect(teamInitials('Arsenal')).toBe('AR');
    expect(teamInitials('McGray')).toBe('MC');
  });

  it('treats hyphens and underscores as word breaks', () => {
    expect(teamInitials('Red-Bull Salzburg')).toBe('RB');
  });

  it('handles surrounding whitespace, empty and nullish input', () => {
    expect(teamInitials('  镇江建工  ')).toBe('镇江');
    expect(teamInitials('')).toBe('');
    expect(teamInitials(null)).toBe('');
    expect(teamInitials(undefined)).toBe('');
  });

  it('never returns more than two characters', () => {
    for (const name of ['Hello Goalxi FC', '镇江建工', 'A B C D', 'FC']) {
      expect([...teamInitials(name)].length).toBeLessThanOrEqual(2);
    }
  });
});
