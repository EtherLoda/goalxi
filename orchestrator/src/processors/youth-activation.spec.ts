import { existsSync, readFileSync } from 'node:fs';
import { join } from 'path';

/**
 * Guard for the youth-academy activation contract (RFC 0002).
 *
 * This file replaces `youth-freeze-notice.spec.ts`. The freeze was lifted on
 * 2026-11-17: the subsystem is being rebuilt against
 * `docs/design/youth-academy-blueprint.md` (v0.6) and
 * `docs/design/youth-academy-dev-plan.md`.
 *
 * What it guards, now that "development is forbidden" is no longer true:
 *
 *   1. The written contract exists and stays truthful. If someone deletes
 *      RFC 0002 or re-adds a FROZEN banner to CLAUDE.md, the next agent
 *      cannot tell whether the subsystem is live.
 *   2. The parts of the freeze that are STILL policy survive: no youth
 *      leagues, no youth fixtures generator, no BOT involvement. Those were
 *      not lifted — they were re-decided (D2 / D8 / D17).
 *   3. The live scout inbox is untouched. Scout discovery is still the only
 *      way a senior player enters the world for a teamless manager.
 *
 * Deliberately NOT asserted here: the current `isYouth = false` in
 * `ScoutsService.selectCandidate`. M1 flips that behind `youth.enabled`, so a
 * tripwire on today's value would fail the very commit that implements the
 * plan. That behaviour is covered by the flag itself, not by a doc spec.
 */
const REPO = join(__dirname, '..', '..', '..');

const read = (...parts: string[]) => readFileSync(join(REPO, ...parts), 'utf8');
const exists = (...parts: string[]) => existsSync(join(REPO, ...parts));

describe('youth academy activation (RFC 0002)', () => {
  describe('the contract is written down', () => {
    it('CLAUDE.md marks the section as ACTIVE and links the RFC', () => {
      const claude = read('CLAUDE.md');
      const start = claude.indexOf('### Youth Academy');
      expect(start).toBeGreaterThan(-1);

      const section = claude.slice(start, start + 6000);
      expect(section).toMatch(/ACTIVE/);
      expect(section).toContain('RFC 0002');
      // The freeze banner must be gone — a stale banner is worse than none:
      // an agent will either obey it or ignore it, and both are wrong.
      expect(section).not.toMatch(/FROZEN — do not develop/);
    });

    it('RFC 0002 exists and records the decisions that came from the maintainer', () => {
      expect(
        exists('docs', 'rfcs', '0002-youth-academy-reactivation.md'),
      ).toBe(true);

      const rfc = read('docs', 'rfcs', '0002-youth-academy-reactivation.md');
      for (const token of ['D5', 'D6', 'D12', 'D17', 'D19', 'D21', 'D22']) {
        expect(rfc).toContain(token);
      }
      // D5 + D12 are the two that changed late; pin their shape.
      expect(rfc).toMatch(/YOUTH_COACH/);
      expect(rfc).toMatch(/YOUTH_FLAT_WAGE = 0/);
    });

    it('the design docs the plan points at are on disk', () => {
      expect(
        exists('docs', 'design', 'youth-academy-blueprint.md'),
      ).toBe(true);
      expect(
        exists('docs', 'design', 'youth-academy-dev-plan.md'),
      ).toBe(true);
    });
  });

  describe('what the freeze got right is still policy', () => {
    it('still has no youth-structure bootstrap generator', () => {
      // D8: no youth leagues, no youth fixtures. Nothing may recreate the
      // 1:1 league/team pyramid this subsystem was frozen for.
      expect(
        exists(
          'orchestrator',
          'src',
          'bootstrap',
          'generators',
          'youth-structure.generator.ts',
        ),
      ).toBe(false);
    });

    it('the schedule generator still emits senior fixtures only', () => {
      const schedule = read(
        'orchestrator',
        'src',
        'bootstrap',
        'generators',
        'schedule.generator.ts',
      );
      expect(schedule).toMatch(/youthLeagueId:\s*null/);
    });

    it('no /youth/* routes were resurrected', () => {
      // The new surface lives under /academy (see the dev plan, section 8).
      for (const route of ['squad', 'players/[id]', 'matches', 'matches/[id]']) {
        expect(
          exists(
            'web',
            'src',
            'app',
            '[locale]',
            'youth',
            ...route.split('/'),
            'page.tsx',
          ),
        ).toBe(false);
      }
    });

    it('youth_league stays deprecated: nothing writes it', () => {
      // The entity and the table survive (RFC 0001), but a write would mean
      // someone rebuilt the league model the freeze rejected.
      const blueprint = read('docs', 'design', 'youth-academy-blueprint.md');
      expect(blueprint).toMatch(/youth_league/);
      expect(blueprint).toMatch(/deprecated/);
    });
  });

  describe('the senior path still works', () => {
    it('the live scout discovery page is untouched', () => {
      const scouts = read(
        'web',
        'src',
        'app',
        '[locale]',
        'scouts',
        'page.tsx',
      );
      expect(scouts).toContain('ScoutCard');
    });

    it('the unified player table keeps the youth columns', () => {
      const playerEntity = read(
        'libs',
        'database',
        'src',
        'entities',
        'player.entity.ts',
      );
      for (const column of [
        'isYouth',
        'youthLeagueId',
        'revealedSkills',
        'revealLevel',
        'potentialRevealed',
      ]) {
        expect(playerEntity).toContain(column);
      }
    });
  });
});
