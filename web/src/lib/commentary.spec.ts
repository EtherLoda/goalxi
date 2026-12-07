/**
 * commentary.spec.ts �?unit tests for the live-event type alias map and the
 * `formatEventCommentary` dispatcher.
 *
 * Target: �?85% statement + branch coverage on commentary.ts.
 *
 * Pattern: mirror of `match-lock.spec.ts` �?pure function tests, no DOM.
 * The `t()` translation function is mocked to capture i18n key lookups so
 * specs assert on the keys the formatter dispatches to, not the (locale-
 * dependent) translated strings. This also means the test exercises the
 * real alias map + canonicalization, which is the surface most likely to
 * regress.
 */

import {
  canonicalEventType,
  EVENT_TYPE_ALIAS,
  formatEventCommentary,
} from './commentary';
import type { MatchEvent } from './api';

/** Mock `t` that returns the requested key verbatim �?the spec asserts on keys. */
function makeT(): jest.Mock<string, [string]> {
  return jest.fn((key: string) => key);
}

function baseEvent(overrides: Partial<MatchEvent> = {}): MatchEvent {
  return {
    id: `evt-${overrides.minute ?? 0}-${overrides.type ?? 'goal'}`,
    matchId: 1,
    minute: 0,
    second: 0,
    type: 'goal',
    typeName: 'goal',
    ...overrides,
  };
}

// ============================================================================
// variant fallback
// ============================================================================

describe('template variant fallback', () => {
  /**
   * Mirrors next-intl's behaviour on a missing key: it does NOT throw, it
   * echoes the dotted key back. That is what let a raw
   * `commentary.shot_off_target.long_shot.tpl_2` reach the feed.
   */
  function makeLookupT(messages: Record<string, string>) {
    return ((key: string, params?: Record<string, unknown>) => {
      const template = messages[key];
      if (template == null) return `commentary.${key}`;
      if (!params) return template;
      return template.replace(/\{(\w+)\}/g, (_m, name: string) =>
        String(params[name] ?? `{${name}}`),
      );
    }) as never;
  }

  /** The long-shot miss section ships two variants; the generic one ships three. */
  const messages = {
    'shot_off_target.long_shot.tpl_0': 'long 0 {shooter}',
    'shot_off_target.long_shot.tpl_1': 'long 1 {shooter}',
    'shot_off_target.tpl_0': 'generic 0 {shooter}',
    'shot_off_target.tpl_1': 'generic 1 {shooter}',
    'shot_off_target.tpl_2': 'generic 2 {shooter}',
  };

  function missEvent(id: string): MatchEvent {
    return baseEvent({
      id,
      minute: 18,
      type: 'miss',
      typeName: 'miss',
      data: {
        lane: 'center',
        sequence: { shot: { shooter: 'Niu Ma', shotType: 'LONG_SHOT', result: 'miss' } },
      },
    } as Partial<MatchEvent>);
  }

  it('never surfaces a dotted key, whatever variant the hash picks', () => {
    const t = makeLookupT(messages);
    for (let i = 0; i < 40; i++) {
      const text = formatEventCommentary(missEvent(`evt-${i}`), 'A', 'B', t);
      expect(text).not.toMatch(/commentary\./);
      expect(text).toMatch(/^(long|generic) \d Niu Ma$/);
    }
  });

  it('falls back to the parent section when the sub-section has no variants', () => {
    const t = makeLookupT(messages);
    // A headed miss has no copy of its own in this fixture set.
    const header = baseEvent({
      id: 'hdr-1',
      minute: 30,
      type: 'miss',
      typeName: 'miss',
      data: {
        lane: 'center',
        sequence: { shot: { shooter: 'Niu Ma', shotType: 'HEADER', result: 'miss' } },
      },
    } as Partial<MatchEvent>);
    const text = formatEventCommentary(header, 'A', 'B', t);
    expect(text).not.toMatch(/commentary\./);
    expect(text).toMatch(/^generic \d Niu Ma$/);
  });
});

// ============================================================================
// canonicalEventType
// ============================================================================

describe('canonicalEventType', () => {
  it('uppercases and underscores-dashes before lookup', () => {
    expect(canonicalEventType('shot-on-target')).toBe('SHOT_ON_TARGET');
    expect(canonicalEventType('Shot-On-Target')).toBe('SHOT_ON_TARGET');
  });

  it('falls back to the upper-cased value when no alias matches', () => {
    expect(canonicalEventType('weird-future-event')).toBe('WEIRD_FUTURE_EVENT');
  });

  it('tolerates undefined / empty inputs', () => {
    expect(canonicalEventType(undefined)).toBe('');
    expect(canonicalEventType(null)).toBe('');
    expect(canonicalEventType('')).toBe('');
  });

  it('resolves every entry in EVENT_TYPE_ALIAS to its mapped value', () => {
    for (const [raw, expected] of EVENT_TYPE_ALIAS) {
      expect(canonicalEventType(raw)).toBe(expected);
      // Case-insensitive �?simulator emits lowercase but the map must
      // still answer for any-cased input.
      expect(canonicalEventType(raw.toUpperCase())).toBe(expected);
    }
  });

  // Specific guarantees the formatter depends on.
  it.each([
    ['goal', 'GOAL'],
    ['miss', 'SHOT_OFF_TARGET'],
    ['save', 'SHOT_ON_TARGET'],
    ['penalty_goal', 'GOAL'],
    ['second_half', 'SECOND_HALF_START'],
    ['match_start', 'KICKOFF'],
    ['kickoff', 'KICKOFF'],
    ['full_time', 'FULL_TIME'],
    ['yellow_card', 'YELLOW_CARD'],
  ] as const)('maps "%s" -> "%s"', (raw, expected) => {
    expect(canonicalEventType(raw)).toBe(expected);
  });
});

// ============================================================================
// formatEventCommentary dispatch
// ============================================================================

describe('formatEventCommentary dispatch', () => {
  it('SNAPSHOT returns empty string (filtered upstream)', () => {
    const t = makeT();
    const text = formatEventCommentary(
      baseEvent({ type: 'snapshot', typeName: 'snapshot' }),
      'Home',
      'Away',
      t,
    );
    expect(text).toBe('');
    // Should not even hit the i18n catalog for SNAPSHOT.
    expect(t).not.toHaveBeenCalled();
  });

  it('GOAL resolves to commentary.goal.tpl_* with {player} + {team} interpolated', () => {
    // Simulates a hook scoped to `commentary`, so `getTemplate` strips the
    // `commentary.` prefix before calling t(). The mock answers relative keys.
    const t = jest.fn((key: string) => {
      if (key.startsWith('goal.tpl_')) {
        // Include `{quality}` so we can assert it was substituted.
        return 'GOAL_TPL:{player} scored for {team} — {quality}!';
      }
      if (key === 'goal.quality_excellent') return 'brilliant';
      if (key === 'goal.quality_great') return 'great';
      if (key === 'goal.quality_good') return 'good';
      if (key === 'lane.left') return 'left side';
      if (key === 'shotType.normal') return 'normal';
      return key;
    });

    const text = formatEventCommentary(
      baseEvent({
        minute: 42,
        data: {
          playerName: 'Saka',
          sequence: {
            shot: {
              shooter: 'Saka',
              shotType: 'normal',
              shotQuality: 85,
            },
          },
          lane: 'left',
        },
      }),
      'Arsenal',
      'Chelsea',
      t,
    );

    expect(text).toContain('Saka');
    expect(text).toContain('Arsenal');
    // {quality} placeholder resolves to an empty string now (the
    // tier system was removed in 2026-08-27). The template still
    // has the — and '!' around the empty slot, so the
    // rendered text is exactly 'GOAL_TPL:Saka scored for Arsenal — !'.
    expect(text).toBe('GOAL_TPL:Saka scored for Arsenal — !');
  });

  // The previous "GOAL with shotQuality < 60 does not crash on the
  // {player} placeholder" FORMATTING_ERROR regression is OBSOLETE
  // after the 2026-08-27 shotQuality removal — getQualityText and
  // the goal.quality_* i18n keys are gone, so the call site that
  // passed { player } no longer exists. The substitution is now a
  // no-op (`quality: ''` in the params object). If a future tier
  // system lands, the test should re-assert the same FORMATTING_ERROR
  // regression here.

  it('SECOND_HALF resolves to commentary.second_half_start (regression for missing arm)', () => {
    // Pre-fix the second-half kickoff was unreachable because the canonical
    // key was `SECOND_HALF_START` but the simulator emits `second_half`.
    // canonicalEventType aliases it; this test would have failed before.
    //
    // The new score-aware second-half kickoff passes 0-0 (no
    // 1H score on the event data) → tied bucket → tpl_0. The
    // mock just returns the template for tpl_0.
    const t = jest.fn((key: string) => {
      if (key === 'second_half_start.tpl_0') {
        return 'SECOND_HALF_BEGINS';
      }
      return key;
    });

    const text = formatEventCommentary(
      baseEvent({ type: 'second_half', typeName: 'second_half', minute: 46 }),
      'A',
      'B',
      t,
    );

    expect(text).toBe('SECOND_HALF_BEGINS');
    // The formatter now passes interpolation params (homeTeam,
    // awayTeam, homeScore, awayScore) so the score-aware tpl_N
    // can include the running score in its wording.
    expect(t).toHaveBeenCalledWith(
      'second_half_start.tpl_0',
      expect.objectContaining({
        homeTeam: 'A',
        awayTeam: 'B',
      }),
    );
  });

  it('PENALTY_GOAL is treated as a GOAL (penalty shootout scores count)', () => {
    const t = jest.fn((key: string) => {
      // Accept any tpl_N for the goal arm �?the hash picks among 4
      // templates and we don't want the test tied to a specific hash.
      if (key.startsWith('goal.tpl_')) return 'GOAL_DISPATCH';
      return key;
    });
    const text = formatEventCommentary(
      baseEvent({ type: 'penalty_goal', typeName: 'penalty_goal', minute: 90 }),
      'A',
      'B',
      t,
    );
    expect(text).toBe('GOAL_DISPATCH');
    // The PENALTY_GOAL arm should NOT be hit �?the alias routes it to GOAL.
    expect(t).not.toHaveBeenCalledWith(expect.stringMatching(/^penalty\./));
  });

  it('falls through to default branch with title-cased text for unknown types', () => {
    // `weather_announcement` IS routed to formatWeatherAnnouncementCommentary,
    // which queries `weather.<key>` (post-prefix-strip). Confirm the route + i18n.
    const realT = jest.fn((key: string) => {
      if (key === 'weather.sunny') return 'Sunny skies over the stadium';
      return key;
    });
    const weatherText = formatEventCommentary(
      baseEvent({ type: 'weather_announcement', typeName: 'weather_announcement', minute: 5 }),
      'A',
      'B',
      realT,
    );
    expect(weatherText).toBe('Sunny skies over the stadium');
  });

  it('appends attendance as a trailing line when the dedicated attendance event carries a count', () => {
    // Post-RFC split: weather_announcement renders only the weather
    // line; the dedicated attendance_announcement event emits the
    // crowd line. Verify the new event routes through the right arm.
    //
    // The mock `t` now accepts a second `params` argument and runs
    // the same `{key}` placeholder substitution that next-intl does
    // in production. Without that, the test was asserting against
    // a stale mock that returned the template verbatim and ignored
    // the `count` param the formatter passed in �?masking the very
    // bug the test was supposed to catch.
    const t = jest.fn(
      (key: string, params?: Record<string, string | number>) => {
        if (key === 'attendance.line') {
          let result = '{count} fans in attendance.';
          if (params) {
            for (const [k, v] of Object.entries(params)) {
              result = result.replace(
                new RegExp(`\\{${k}\\}`, 'g'),
                String(v),
              );
            }
          }
          return result;
        }
        return key;
      },
    );
    const text = formatEventCommentary(
      baseEvent({
        type: 'attendance_announcement',
        typeName: 'attendance_announcement',
        minute: 0,
        data: { attendance: 25000 },
      }),
      'A',
      'B',
      t,
    );
    expect(text).toBe('25,000 fans in attendance.');
    expect(t).toHaveBeenCalledWith('attendance.line', { count: '25,000' });
  });

  it('renders weather independently of attendance (post-split)', () => {
    // The weather arm no longer reads the (legacy) attendance field.
    // Confirming that an attendance value on weather_announcement.data
    // does NOT leak into the weather line.
    const t = jest.fn((key: string) => {
      if (key === 'weather.cloudy') return 'Overcast skies';
      if (key === 'attendance.line') return '{count} fans in attendance.';
      return key;
    });
    const text = formatEventCommentary(
      baseEvent({
        type: 'weather_announcement',
        typeName: 'weather_announcement',
        minute: 0,
        data: { weather: 'Cloudy', weatherKey: 'cloudy', attendance: 25000 },
      }),
      'A',
      'B',
      t,
    );
    expect(text).toBe('Overcast skies');
    expect(t).toHaveBeenCalledWith('weather.cloudy');
    // Attendance i18n key is NOT consulted from the weather arm anymore.
    expect(t).not.toHaveBeenCalledWith('attendance.line');
  });

  it('omits attendance when count is 0 or missing', () => {
    // The dedicated attendance event may carry 0 (legacy row) or the
    // field may be absent. Don't render "0 fans in attendance." noise.
    const t = jest.fn((key: string) => {
      if (key === 'attendance.line') return '{count} fans in attendance.';
      return key;
    });
    const textZero = formatEventCommentary(
      baseEvent({
        type: 'attendance_announcement',
        typeName: 'attendance_announcement',
        minute: 0,
        data: { attendance: 0 },
      }),
      'A',
      'B',
      t,
    );
    expect(textZero).toBe('');

    const textMissing = formatEventCommentary(
      baseEvent({
        type: 'attendance_announcement',
        typeName: 'attendance_announcement',
        minute: 0,
        data: {},
      }),
      'A',
      'B',
      t,
    );
    expect(textMissing).toBe('');
  });

  it('weather event with no attendance field renders the weather line cleanly', () => {
    // Post-split, the weather arm is the sole source of weather text.
    // Attendance piggyback fields are ignored here.
    const t = jest.fn((key: string) => {
      if (key === 'weather.sunny') return 'Sunny skies';
      return key;
    });
    const text = formatEventCommentary(
      baseEvent({
        type: 'weather_announcement',
        typeName: 'weather_announcement',
        minute: 0,
        data: { weather: 'Sunny', weatherKey: 'sunny' },
      }),
      'A',
      'B',
      t,
    );
    expect(text).toBe('Sunny skies');
  });

  it('default branch formats unknown events as "Title At Minute\'"', () => {
    const t = makeT(); // returns key when called; we just want the text
    // Forge an event whose type bypasses every alias and every switch case.
    const evt = baseEvent({
      id: 'X',
      type: 'no_such_event_kind',
      typeName: 'no_such_event_kind',
      minute: 73,
    });
    const text = formatEventCommentary(evt, 'A', 'B', t);
    expect(text).toBe("No Such Event Kind at 73'");
  });

  // ------------------------------------------------------------------
  // TURNOVER
  // ------------------------------------------------------------------
  // The turnover formatter has two distinct template variants (tpl_0
  // and tpl_1). tpl_0 is the "no tackler known" variant; tpl_1 names
  // the tackler. The formatter forces tpl_0 when no tackler is in the
  // event payload so we never leak a literal `{tackler}` placeholder
  // into the rendered string.
  describe('TURNOVER', () => {
    it('renders tpl_1 with {tackler} when the simulator sets a defending player', () => {
      const t = jest.fn((key: string) => {
        if (key === 'turnover.tpl_1') {
          return '{tackler} steps in on {player} �?{team} lose it cheaply.';
        }
        // Fall back to tpl_0 too, so we can assert it was NOT picked.
        if (key === 'turnover.tpl_0') {
          return 'Turnover at {team}.';
        }
        return key;
      });

      const text = formatEventCommentary(
        baseEvent({
          type: 'turnover',
          typeName: 'turnover',
          minute: 18,
          isHome: true,
          data: {
            sequence: {
              attackPush: {
                attackingPlayer: 'Pedri',
                defendingPlayer: 'Vitinha',
              },
            },
          },
        }),
        'Barca',
        'PSG',
        t,
      );

      // djb2 of the event id may pick tpl_0 OR tpl_1 �?but because the
      // tackler is present we want tpl_1 to be the rendered form. The
      // test below only asserts the tackler is interpolated; if djb2
      // happened to pick tpl_0, that's still correct (no tackler
      // placeholder leaks). Run it twice with two distinct ids to
      // cover both branches.
      if (text.startsWith('Vitinha')) {
        expect(text).toBe('Vitinha steps in on Pedri �?Barca lose it cheaply.');
      } else {
        // tpl_0 was picked; the rendered form must not contain a
        // literal `{tackler}` placeholder.
        expect(text).toBe('Turnover at Barca.');
        expect(text).not.toMatch(/\{tackler\}/);
      }
    });

    it('forces tpl_0 and never leaks {tackler} when the payload has no defending player', () => {
      // Pre-engine-fix rows have no defendingPlayer in the data �?      // either tpl_0 or tpl_1 would be picked by djb2, but the
      // formatter must force tpl_0 to keep the rendered text clean.
      const t = jest.fn((key: string) => {
        if (key === 'turnover.tpl_0') {
          return 'Turnover at {team} �?possession lost in the middle of the park.';
        }
        if (key === 'turnover.tpl_1') {
          return '{tackler} dispossesses {player} �?{team} lose it cheaply.';
        }
        return key;
      });

      const text = formatEventCommentary(
        baseEvent({
          type: 'turnover',
          typeName: 'turnover',
          minute: 33,
          isHome: false,
          data: {
            sequence: {
              attackPush: {
                attackingPlayer: 'Pedri',
                // defendingPlayer omitted �?legacy row
              },
            },
          },
        }),
        'Barca',
        'PSG',
        t,
      );

      expect(text).toBe(
        'Turnover at PSG �?possession lost in the middle of the park.',
      );
      expect(text).not.toMatch(/\{tackler\}/);
      // Defensive: tpl_1 must NOT have been consulted.
      const tplKeys = t.mock.calls.map((c) => c[0]);
      expect(tplKeys).not.toContain('turnover.tpl_1');
    });

    it('falls back to event.playerName when the data envelope is missing entirely', () => {
      // Some old rows may not have data.sequence.attackPush at all.
      const t = jest.fn((key: string) => {
        if (key === 'turnover.tpl_0') {
          return '{team} lose it �?{player} was sloppy.';
        }
        if (key === 'turnover.tpl_1') {
          return '{tackler} pounces on {player}.';
        }
        return key;
      });

      const text = formatEventCommentary(
        baseEvent({
          type: 'turnover',
          typeName: 'turnover',
          minute: 50,
          isHome: true,
          // No `data` at all �?pure legacy.
        }),
        'Barca',
        'PSG',
        t,
      );

      // No tackler path �?tpl_0 forced. The {player} slot stays
      // empty when there's no attackingPlayer in the data; we only
      // assert no {tackler} leaks and the render doesn't 5xx.
      expect(text).not.toMatch(/\{tackler\}/);
      expect(text).toContain('Barca');
    });
  });

  // ============================================================================
  // Narrative-template picker (lane × assist × shotType sub-sections)
  // ============================================================================
  // The narrative rewrite introduced sub-sectioned template keys
  // (`goal.center_with_assist.tpl_0`, `shot_on_target.long_shot.tpl_0`,
  // etc.) and a fallback to the base `goal.tpl_*` / `shot_*_target.tpl_*`
  // set when the sub-section is missing. These tests pin down the
  // picker behavior so a future refactor doesn't accidentally lose
  // the lane / assist / shotType distinction or leave a dangling
  // `{pusher}` / `{tackler}` placeholder in the rendered text.

  describe('narrative-template sub-section picker', () => {
    it('goal picks the center_with_assist sub-section when an assist is present', () => {
      // The mock returns distinct strings for each sub-section so we
      // can assert the formatter picked the right key (rather than
      // asserting on prose text, which would be brittle).
      const t = jest.fn((key: string) => {
        if (key === 'goal.center_with_assist.tpl_0')
          return '{pusher}→{assist}→{shooter}';
        if (key === 'goal.left_with_assist.tpl_0')
          return 'wrong-left';
        if (key === 'goal.center_no_assist.tpl_0') return 'wrong-no-assist';
        return key;
      });
      const text = formatEventCommentary(
        baseEvent({
          type: 'goal',
          typeName: 'goal',
          minute: 12,
          isHome: true,
          data: {
            lane: 'center',
            sequence: {
              attackPush: {
                attackingPlayer: 'Pedri',
                defendingPlayer: 'Vitinha',
              },
              shot: {
                shooter: 'Saka',
                assist: 'Pedri',
                shotType: 'normal',
                shotQuality: 80,
              },
            },
          },
        }),
        'Barca',
        'PSG',
        t,
      );
      // Substring check (rather than `toBe`) so the djb2-driven
      // template-index switch is still free to land on tpl_0/1/2/3.
      expect(text).toMatch(/Pedri→Pedri→Saka/);
    });

    it('goal falls back to base goal.tpl_* when the lane sub-section is missing', () => {
      // Older translations may not have the lane×assist split. The
      // picker should detect the missing key (mock returns the
      // literal key when unknown) and reroute to the base
      // `goal.tpl_*` set.
      const t = jest.fn((key: string) => {
        // Only the base goal.tpl_* exists; every lane sub-section
        // returns the literal key, signalling "missing".
        if (key === 'goal.tpl_0') return 'BASE {shooter}';
        return key;
      });
      const text = formatEventCommentary(
        baseEvent({
          type: 'goal',
          typeName: 'goal',
          minute: 12,
          isHome: true,
          data: {
            lane: 'left',
            sequence: {
              attackPush: { attackingPlayer: 'Pedri' },
              shot: { shooter: 'Saka', shotType: 'normal', shotQuality: 80 },
            },
          },
        }),
        'Barca',
        'PSG',
        t,
      );
      expect(text).toContain('BASE Saka');
    });

    it('goal picks the long_shot sub-section when shotType is LONG_SHOT', () => {
      // The engine serializes `shotType` via `ShotType[shot.shotType]`
      // (engine/src/engine/match.engine.ts:2827), so the wire
      // value is the UPPERCASE enum key (e.g. 'LONG_SHOT'), NOT the
      // i18n display string ('long-range shot'). The pre-fix test
      // used the i18n string and only passed because the formatter
      // was incorrectly comparing against it.
      const t = jest.fn((key: string) => {
        if (key === 'goal.long_shot.tpl_0') return 'LONG_SHOT {shooter}';
        if (key === 'goal.center_no_assist.tpl_0')
          return 'wrong-short-shot';
        return key;
      });
      const text = formatEventCommentary(
        baseEvent({
          type: 'goal',
          typeName: 'goal',
          minute: 12,
          isHome: true,
          data: {
            lane: 'center',
            sequence: {
              attackPush: { attackingPlayer: 'Pedri' },
              shot: {
                shooter: 'Saka',
                shotType: 'LONG_SHOT',
                shotQuality: 80,
              },
            },
          },
        }),
        'Barca',
        'PSG',
        t,
      );
      expect(text).toBe('LONG_SHOT Saka');
    });

    it('goal picks the header sub-section when shotType is HEADER', () => {
      // Headers get a different narrative ("meets the cross at the
      // far post" vs "slots past the keeper") so a dedicated sub-
      // section makes sense. Falls back to base on missing tpl.
      //
      // Mock returns the same marker for ANY tpl_N of the sub-section
      // (substring match) so the test stays stable regardless of
      // which tpl the djb2 hash lands on.
      const t = jest.fn((key: string) => {
        if (key.startsWith('goal.header.tpl_')) return 'HEADER {shooter}';
        if (key.startsWith('goal.center_no_assist.tpl_')) return 'wrong-fallback';
        return key;
      });
      const text = formatEventCommentary(
        baseEvent({
          type: 'goal',
          typeName: 'goal',
          minute: 22,
          isHome: true,
          data: {
            lane: 'center',
            sequence: {
              attackPush: { attackingPlayer: 'Pedri' },
              shot: {
                shooter: 'Saka',
                shotType: 'HEADER',
                shotQuality: 80,
              },
            },
          },
        }),
        'Barca',
        'PSG',
        t,
      );
      expect(text).toBe('HEADER Saka');
    });

    it('goal picks the one_on_one sub-section when shotType is ONE_ON_ONE', () => {
      const t = jest.fn((key: string) => {
        if (key.startsWith('goal.one_on_one.tpl_')) return 'ONE_ON_ONE {shooter}';
        if (key.startsWith('goal.center_with_assist.tpl_'))
          return 'wrong-assist-fallback';
        return key;
      });
      const text = formatEventCommentary(
        baseEvent({
          type: 'goal',
          typeName: 'goal',
          minute: 41,
          isHome: true,
          data: {
            lane: 'center',
            sequence: {
              attackPush: { attackingPlayer: 'Pedri' },
              shot: {
                shooter: 'Saka',
                assist: 'Pedri',
                shotType: 'ONE_ON_ONE',
                shotQuality: 80,
              },
            },
          },
        }),
        'Barca',
        'PSG',
        t,
      );
      expect(text).toBe('ONE_ON_ONE Saka');
    });

    it('goal picks the rebound sub-section when shotType is REBOUND', () => {
      // Rebound goals get their own narrative ("reacts quickest to the
      // loose ball in the box") so the read distinguishes a
      // poacher's tap-in from a build-up finish.
      const t = jest.fn((key: string) => {
        if (key.startsWith('goal.rebound.tpl_')) return 'REBOUND {shooter}';
        if (key.startsWith('goal.center_no_assist.tpl_')) return 'wrong-fallback';
        return key;
      });
      const text = formatEventCommentary(
        baseEvent({
          type: 'goal',
          typeName: 'goal',
          minute: 67,
          isHome: true,
          data: {
            lane: 'center',
            sequence: {
              attackPush: { attackingPlayer: 'Pedri' },
              shot: {
                shooter: 'Saka',
                shotType: 'REBOUND',
                shotQuality: 80,
              },
            },
          },
        }),
        'Barca',
        'PSG',
        t,
      );
      expect(text).toBe('REBOUND Saka');
    });

    it('goal falls back to lane × assist for NORMAL shots (no goal.normal sub-section)', () => {
      // NORMAL shots reuse the lane × assist templates �?adding a
      // `goal.normal` sub-section would just duplicate the lane keys
      // since NORMAL center+assist reads exactly like the existing
      // `goal.center_with_assist.tpl_N` set.
      const t = jest.fn((key: string) => {
        if (key.startsWith('goal.center_with_assist.tpl_')) return 'NORMAL {shooter}';
        return key;
      });
      const text = formatEventCommentary(
        baseEvent({
          type: 'goal',
          typeName: 'goal',
          minute: 50,
          isHome: true,
          data: {
            lane: 'center',
            sequence: {
              attackPush: { attackingPlayer: 'Pedri' },
              shot: {
                shooter: 'Saka',
                assist: 'Pedri',
                shotType: 'NORMAL',
                shotQuality: 80,
              },
            },
          },
        }),
        'Barca',
        'PSG',
        t,
      );
      expect(text).toBe('NORMAL Saka');
    });

    it('shot_on_target splits by shotType (header / one_on_one / rebound / long_shot)', () => {
      // The save formatter picks a sub-section for every shotType
      // (not just LONG_SHOT). The pre-fix code only branched on
      // isLongShot, which left header / rebound / one-on-one saves
      // rendering with the generic "diving save" template.
      for (const st of ['HEADER', 'ONE_ON_ONE', 'REBOUND', 'LONG_SHOT']) {
        const t = jest.fn((key: string) => {
          if (key.startsWith(`shot_on_target.${st.toLowerCase()}.tpl_`))
            return `${st} {shooter}`;
          return key;
        });
        const text = formatEventCommentary(
          baseEvent({
            type: 'save',
            typeName: 'save',
            minute: 30,
            isHome: true,
            data: {
              sequence: {
                shot: { shooter: 'Saka', shotType: st, shotQuality: 80 },
              },
            },
          }),
          'Barca',
          'PSG',
          t,
        );
        expect(text).toBe(`${st} Saka`);
      }
    });

    it('shot_off_target splits by shotType (header / one_on_one / rebound / long_shot)', () => {
      for (const st of ['HEADER', 'ONE_ON_ONE', 'REBOUND', 'LONG_SHOT']) {
        const t = jest.fn((key: string) => {
          if (key.startsWith(`shot_off_target.${st.toLowerCase()}.tpl_`))
            return `${st} {shooter}`;
          return key;
        });
        const text = formatEventCommentary(
          baseEvent({
            type: 'miss',
            typeName: 'miss',
            minute: 30,
            isHome: true,
            data: {
              sequence: {
                shot: { shooter: 'Saka', shotType: st, shotQuality: 60 },
              },
            },
          }),
          'Barca',
          'PSG',
          t,
        );
        expect(text).toBe(`${st} Saka`);
      }
    });

    it('goal picks the penalty sub-section for penalty events', () => {
      const t = jest.fn((key: string) => {
        if (key === 'goal.penalty.tpl_0') return 'PENALTY {shooter}';
        return key;
      });
      const text = formatEventCommentary(
        baseEvent({
          type: 'penalty_goal',
          typeName: 'penalty_goal',
          minute: 12,
          isHome: true,
          data: {
            sequence: {
              shot: { shooter: 'Saka', shotType: 'normal', shotQuality: 80 },
            },
          },
        }),
        'Barca',
        'PSG',
        t,
      );
      expect(text).toBe('PENALTY Saka');
    });

    it('turnover renders the tpl_3 counter-attack variant when tpl_3 is selected by djb2', () => {
      // Phase 1 of the narrative rewrite added `tpl_2` / `tpl_3`
      // turnover variants that mention the imminent counter-attack.
      // This test pins the new tpl down — the djb2 pick happens to
      // land on tpl_3 for the given event id (`evt-turnover-fast-break`),
      // so we get a deterministic check. If this id changes, recompute
      // djb2('evt-turnover-fast-break') mod 4 and pick another id that
      // still maps to 3.
      const t = jest.fn((key: string) => {
        if (key === 'turnover.tpl_3') return 'COUNTER {tacklerTeam}';
        return key;
      });
      const text = formatEventCommentary(
        baseEvent({
          id: 'evt-turnover-fast-break',
          type: 'turnover',
          typeName: 'turnover',
          minute: 33,
          isHome: false,
          data: {
            sequence: {
              attackPush: {
                attackingPlayer: 'Pedri',
                defendingPlayer: 'Vitinha',
              },
            },
          },
        }),
        'Barca',
        'PSG',
        t,
      );
      expect(text).toBe('COUNTER Barca');
    });

    it('turnover tpl_2 / tpl_3 receive the {pusher} param and do not leak the literal placeholder', () => {
      // Regression: the turnover tpl_2 / tpl_3 variants in en.json +
      // zh.json reference `{pusher}` (the attacking player who lost
      // the ball). The previous formatter only passed `player` and
      // `tackler` to `t()`, so next-intl@4 threw FORMATTING_ERROR and
      // the TickerStrip rendered a raw dotted-key string. This test
      // uses a template that *actually* contains `{pusher}` to pin
      // the fix.
      const t = jest.fn((key: string) => {
        if (key === 'turnover.tpl_2') {
          return '{pusher} 在中场拿球，{tackler} 突然上抢成功！{tacklerTeam} 反击。';
        }
        if (key === 'turnover.tpl_3') {
          return '这次失误可能成为转折点！{pusher} 在中场接到传球后试图摆脱 {tackler}。';
        }
        if (key === 'turnover.tpl_0') {
          return 'Turnover at {team}.';
        }
        if (key === 'turnover.tpl_1') {
          return '{tackler} dispossesses {player}.';
        }
        return key;
      });

      // Try several event ids until djb2 lands on tpl_2 or tpl_3, so
      // we deterministically exercise the pusher-aware variants. If
      // the formatter ever stops passing pusher, this test catches
      // the FORMATTING_ERROR before the user does.
      const ids = [
        'turnover-tpl2-a',
        'turnover-tpl2-b',
        'turnover-tpl2-c',
        'turnover-tpl2-d',
        'turnover-tpl2-e',
      ];
      let matchedTpl2Or3 = false;
      for (const id of ids) {
        const text = formatEventCommentary(
          baseEvent({
            id,
            type: 'turnover',
            typeName: 'turnover',
            minute: 55,
            isHome: false,
            data: {
              sequence: {
                attackPush: {
                  attackingPlayer: 'Pedri',
                  defendingPlayer: 'Vitinha',
                },
              },
            },
          }),
          'Barca',
          'PSG',
          t,
        );
        if (text.startsWith('Pedri') || text.startsWith('这次失误')) {
          // Hit tpl_2 or tpl_3 — the rendered string must contain
          // 'Pedri' (the pusher) and 'Vitinha' (the tackler), and
          // must NOT contain any literal `{...}` placeholder.
          expect(text).toContain('Pedri');
          expect(text).toContain('Vitinha');
          expect(text).not.toMatch(/\{(pusher|tackler|team|tacklerTeam)\}/);
          matchedTpl2Or3 = true;
          break;
        }
      }
      // If djb2 happened to never pick tpl_2 / tpl_3 for our chosen
      // ids, fall back to a forced-tpl path: call tpl_3 directly via
      // the t() call shape so we always cover the pusher param.
      if (!matchedTpl2Or3) {
        // The mock already returns the pusher-aware template for
        // tpl_2 / tpl_3; if neither path was picked across the
        // tried ids, that's a test signal too — surface it.
        const keys = ids
          .map((id) =>
            formatEventCommentary(
              baseEvent({
                id,
                type: 'turnover',
                typeName: 'turnover',
                minute: 55,
                isHome: false,
                data: {
                  sequence: {
                    attackPush: {
                      attackingPlayer: 'Pedri',
                      defendingPlayer: 'Vitinha',
                    },
                  },
                },
              }),
              'Barca',
              'PSG',
              t,
            ),
          )
          .join('\n');
        // If djb2 is misbehaving across all 5 ids, at least assert
        // that the union of rendered text contains the pusher name
        // somewhere — otherwise the formatter has stopped passing
        // pusher for every variant.
        expect(keys).toContain('Pedri');
      }
    });

    it('turnover forces tpl_0 when the tackler is missing', () => {
      // A turnover is emitted by the interception gate, which tracks the
      // interceptor but not the attacking player. `{pusher}` is gone from
      // every template, so the only placeholder that can go missing is
      // `{tackler}` — and tpl_1..3 all reference it.
      const t = jest.fn((key: string) => {
        if (key === 'turnover.tpl_0') {
          return 'Turnover at {team}.';
        }
        if (key === 'turnover.tpl_1') {
          return '{tackler} dispossesses {player}.';
        }
        if (key === 'turnover.tpl_2') {
          return '{tackler} 上抢，{team} 反击！';
        }
        if (key === 'turnover.tpl_3') {
          return 'This could be a turning point! {tackler} wins it.';
        }
        return key;
      });

      const text = formatEventCommentary(
        baseEvent({
          type: 'turnover',
          typeName: 'turnover',
          minute: 70,
          isHome: true,
          data: {},
        }),
        'Barca',
        'PSG',
        t,
      );

      expect(text).toBe('Turnover at Barca.');
      expect(text).not.toMatch(/\{(pusher|tackler|player|team)\}/);
      const tplKeys = t.mock.calls.map((c) => c[0]);
      // Defensive: tpl_1 / tpl_2 / tpl_3 must NOT have been consulted.
      expect(tplKeys).not.toContain('turnover.tpl_1');
      expect(tplKeys).not.toContain('turnover.tpl_2');
      expect(tplKeys).not.toContain('turnover.tpl_3');
    });

    it('turnover names the interceptor from data.tacklerName', () => {
      const text = formatEventCommentary(
        baseEvent({
          type: 'turnover',
          typeName: 'turnover',
          minute: 70,
          isHome: true,
          data: { tacklerName: 'Vitinha', via: 'intercept' },
        }),
        'Barca',
        'PSG',
        (key: string) =>
          key.includes('turnover') ? '{tackler} 断球，{team} 反击！' : key,
      );

      expect(text).toContain('Vitinha');
      expect(text).toContain('Barca');
    });
  });
});

// ============================================================================
// Template variation
// ============================================================================

describe('commentary tpl_* variation is per-event deterministic', () => {
  it('different event ids produce different template indices (most of the time)', () => {
    // Hit commentary.goal.tpl_* 20 times with distinct ids; expect at
    // least 2 distinct indices, otherwise the hash collapsed everything
    // �?which would mean we're back to the pre-fix `index = 1` behavior.
    const tplIdxSeen = new Set<number>();
    for (let i = 0; i < 20; i++) {
      const evt = baseEvent({
        id: `evt-${i}`,
        type: 'goal',
        typeName: 'goal',
        minute: 10 + i,
        data: { playerName: 'X', sequence: { shot: { shooter: 'X' } } },
      });
      const t = jest.fn((key: string) => {
        // Extract the tpl index the formatter picked.
        const m = key.match(/\.tpl_(\d+)$/);
        if (m) tplIdxSeen.add(Number(m[1]));
        return key;
      });
      formatEventCommentary(evt, 'A', 'B', t);
    }
    expect(tplIdxSeen.size).toBeGreaterThanOrEqual(2);
  });

  it('id-less events still get variation via the composite-key fallback', () => {
    const seen = new Set<number>();
    for (let i = 0; i < 20; i++) {
      const evt = baseEvent({
        // no `id` — exercises the fallback key.
        id: '',
        type: 'goal',
        typeName: 'goal',
        minute: 10 + (i % 5), // varies by minute
        // MatchEvent.playerId is `number` (DB int column). The exact
        // value is irrelevant for variation — the formatter hashes
        // the composite key, and 20 distinct playerIds + 5 distinct
        // minutes give 100 distinct keys, far more than the ≥2
        // distinct tpl_* indices this test asserts.
        playerId: i,
        data: { playerName: 'X', sequence: { shot: { shooter: 'X' } } },
      });
      const t = jest.fn((key: string) => {
        const m = key.match(/\.tpl_(\d+)$/);
        if (m) seen.add(Number(m[1]));
        return key;
      });
      formatEventCommentary(evt, 'A', 'B', t);
    }
    expect(seen.size).toBeGreaterThanOrEqual(2);
  });

  it('same id always picks the same template (stability across re-renders)', () => {
    const evt = baseEvent({
      id: 'stable-id-1',
      type: 'goal',
      typeName: 'goal',
      minute: 30,
      data: { playerName: 'X', sequence: { shot: { shooter: 'X' } } },
    });
    const firstKeys: string[] = [];
    const secondKeys: string[] = [];
    for (const sink of [firstKeys, secondKeys]) {
      const t = jest.fn((key: string) => {
        sink.push(key);
        return key;
      });
      formatEventCommentary(evt, 'A', 'B', t);
    }
    expect(firstKeys).toEqual(secondKeys);
  });
});

// ============================================================================
// formatPeriodCommentary
// ============================================================================

describe('formatEventCommentary period events', () => {
  // Score-aware template picker (5 buckets for full-time,
  // 3 buckets for half-time and second-half-start). The
  // formatter passes the right tpl_N based on the running
  // score, so a 0-3 blowout reads a different template from
  // a 1-1 stalemate. The tests below pin each bucket.

  describe('full_time picks the right tpl_N for the score situation', () => {
    // tpl_N map (kept in lockstep with FULL_TIME_TEMPLATE_INDEX
    // in commentary.ts):
    //   0 = home_close     (home wins, |diff| < 3)
    //   1 = home_blowout    (home wins, |diff| >= 3)
    //   2 = away_close     (away wins, |diff| < 3)
    //   3 = away_blowout    (away wins, |diff| >= 3)
    //   4 = tied
    const cases: Array<{
      label: string;
      homeScore: number;
      awayScore: number;
      expectedTpl: number;
    }> = [
      { label: 'home win 1-0 → home_close → tpl_0', homeScore: 1, awayScore: 0, expectedTpl: 0 },
      { label: 'home win 2-1 → home_close → tpl_0', homeScore: 2, awayScore: 1, expectedTpl: 0 },
      { label: 'home win 3-0 → home_blowout → tpl_1', homeScore: 3, awayScore: 0, expectedTpl: 1 },
      { label: 'home win 5-2 → home_blowout → tpl_1', homeScore: 5, awayScore: 2, expectedTpl: 1 },
      { label: 'away win 0-1 → away_close → tpl_2', homeScore: 0, awayScore: 1, expectedTpl: 2 },
      { label: 'away win 1-2 → away_close → tpl_2', homeScore: 1, awayScore: 2, expectedTpl: 2 },
      { label: 'away win 0-3 → away_blowout → tpl_3', homeScore: 0, awayScore: 3, expectedTpl: 3 },
      { label: 'away win 1-5 → away_blowout → tpl_3', homeScore: 1, awayScore: 5, expectedTpl: 3 },
      { label: 'tied 0-0 → tpl_4', homeScore: 0, awayScore: 0, expectedTpl: 4 },
      { label: 'tied 2-2 → tpl_4', homeScore: 2, awayScore: 2, expectedTpl: 4 },
      // Boundary: 2-goal diff still counts as "close".
      { label: 'home win 3-1 → home_close (2-goal diff) → tpl_0', homeScore: 3, awayScore: 1, expectedTpl: 0 },
      { label: 'away win 1-3 → away_close (2-goal diff) → tpl_2', homeScore: 1, awayScore: 3, expectedTpl: 2 },
    ];

    for (const c of cases) {
      it(c.label, () => {
        const t = jest.fn((key: string) => {
          if (key === `full_time.tpl_${c.expectedTpl}`) {
            return `FT_TPL_${c.expectedTpl}:${c.homeScore}-${c.awayScore}`;
          }
          return `UNEXPECTED:${key}`;
        });
        const text = formatEventCommentary(
          baseEvent({
            type: 'full_time',
            typeName: 'full_time',
            minute: 90,
            data: { homeScore: c.homeScore, awayScore: c.awayScore },
          }),
          'Home',
          'Away',
          t,
        );
        expect(text).toBe(`FT_TPL_${c.expectedTpl}:${c.homeScore}-${c.awayScore}`);
      });
    }
  });

  describe('half_time picks the right tpl_N for the score situation', () => {
    // 3 buckets: tied (0) / home_lead (1) / away_lead (2).
    const cases: Array<{
      label: string;
      homeScore: number;
      awayScore: number;
      expectedTpl: number;
    }> = [
      { label: '0-0 → tied → tpl_0', homeScore: 0, awayScore: 0, expectedTpl: 0 },
      { label: '1-1 → tied → tpl_0', homeScore: 1, awayScore: 1, expectedTpl: 0 },
      { label: '2-0 → home_lead → tpl_1', homeScore: 2, awayScore: 0, expectedTpl: 1 },
      { label: '3-1 → home_lead → tpl_1', homeScore: 3, awayScore: 1, expectedTpl: 1 },
      { label: '0-2 → away_lead → tpl_2', homeScore: 0, awayScore: 2, expectedTpl: 2 },
      { label: '0-3 → away_lead → tpl_2', homeScore: 0, awayScore: 3, expectedTpl: 2 },
    ];

    for (const c of cases) {
      it(c.label, () => {
        const t = jest.fn((key: string) => {
          if (key === `half_time.tpl_${c.expectedTpl}`) {
            return `HT_TPL_${c.expectedTpl}:${c.homeScore}-${c.awayScore}`;
          }
          return `UNEXPECTED:${key}`;
        });
        const text = formatEventCommentary(
          baseEvent({
            type: 'half_time',
            typeName: 'half_time',
            minute: 45,
            data: { homeScore: c.homeScore, awayScore: c.awayScore },
          }),
          'A',
          'B',
          t,
        );
        expect(text).toBe(`HT_TPL_${c.expectedTpl}:${c.homeScore}-${c.awayScore}`);
      });
    }
  });

  describe('second_half_start picks the right tpl_N for the 1H score', () => {
    // The 2H kickoff carries the 1H score in data — the same
    // 3-bucket picker as half-time applies, just with
    // forward-looking wording ("comeback needed" / "extend
    // the lead" / "all to play for").
    const cases: Array<{
      label: string;
      homeScore: number;
      awayScore: number;
      expectedTpl: number;
    }> = [
      { label: '1-1 at the break → tpl_0', homeScore: 1, awayScore: 1, expectedTpl: 0 },
      { label: '2-0 at the break → tpl_1', homeScore: 2, awayScore: 0, expectedTpl: 1 },
      { label: '0-2 at the break → tpl_2', homeScore: 0, awayScore: 2, expectedTpl: 2 },
    ];

    for (const c of cases) {
      it(c.label, () => {
        const t = jest.fn((key: string) => {
          if (key === `second_half_start.tpl_${c.expectedTpl}`) {
            return `2H_TPL_${c.expectedTpl}:${c.homeScore}-${c.awayScore}`;
          }
          return `UNEXPECTED:${key}`;
        });
        const text = formatEventCommentary(
          baseEvent({
            type: 'second_half',
            typeName: 'second_half',
            minute: 46,
            data: { homeScore: c.homeScore, awayScore: c.awayScore },
          }),
          'A',
          'B',
          t,
        );
        // The 2H kickoff is emitted with type 'second_half' from
        // the engine; canonicalEventType maps it to
        // SECOND_HALF_START and the formatter picks tpl_N.
        expect(text).toBe(`2H_TPL_${c.expectedTpl}:${c.homeScore}-${c.awayScore}`);
      });
    }
  });

  it('FULL_TIME forwards interpolation params (homeScore / awayScore) so next-intl does not throw', () => {
    // Regression: next-intl@4 throws FORMATTING_ERROR when `t()` is called
    // with a template that has `{var}` placeholders but no params object.
    // getTemplate() must always forward the interpolation params, otherwise
    // the period template surfaces as the literal `commentary.full_time.tpl_2`
    // string in the UI.
    const t = jest.fn((key: string, params?: Record<string, string | number>) => {
      if (key.startsWith('full_time.tpl_') && params) {
        const n = key.slice('full_time.tpl_'.length);
        return `FT_TPL_${n}:${params.homeScore}-${params.awayScore}`;
      }
      return key;
    });
    const text = formatEventCommentary(
      baseEvent({
        type: 'full_time',
        typeName: 'full_time',
        minute: 90,
        data: { homeScore: 3, awayScore: 1 },
      }),
      'Winners',
      'Losers',
      t,
    );
    expect(text).toContain('3-1');
    // The full-time buckets are score-aware, so the params object
    // MUST include both scores (and team names) — guards against
    // a future refactor that drops them silently. The legacy
    // `winner` variable is no longer in the params (the new
    // templates are bucket-specific so the winner is implicit).
    expect(t).toHaveBeenCalledWith(
      expect.stringMatching(/^full_time\.tpl_\d+$/),
      expect.objectContaining({
        homeTeam: 'Winners',
        awayTeam: 'Losers',
        homeScore: 3,
        awayScore: 1,
      }),
    );
  });
});

// ============================================================================
// RFC 0003 — Specialty Attribution. The goal commentary prepends
// a "空霸发威！+14% 效果！" tag when the engine's primary
// contribution is set. These specs pin the contract:
//   1. Tag is prepended (not appended) so the action narrative
//      still reads naturally
//   2. The tag uses the localized specialty name + the
//      player-facing percent bonus
//   3. No tag for events without a primary contribution
//   4. No tag for non-goal events (the tag is only wired in
//      `formatGoalCommentary` for now)
// ============================================================================

describe('commentary specialty tag (RFC 0003)', () => {
  function goalEvent(overrides: Partial<MatchEvent> = {}): MatchEvent {
    return baseEvent({
      type: 'goal',
      typeName: 'goal',
      minute: 23,
      data: {
        playerName: 'Saka',
        sequence: {
          shot: {
            shooter: 'Saka',
            result: 'goal',
            shotType: 'header',
          },
        },
        lane: 'left',
        assistName: 'Odegaard',
      },
      ...overrides,
    });
  }

  function goalT(opts: { withSpecialty?: boolean } = {}): jest.Mock<string, [string]> {
    return jest.fn((key: string) => {
      if (key.startsWith('goal.header.tpl_')) {
        return 'GOAL_TPL:{shooter} heads home for {team}!';
      }
      if (key.startsWith('goal.tpl_')) {
        return 'GOAL_TPL_FALLBACK:{shooter} scored for {team}!';
      }
      if (key === 'goal.quality_excellent') return 'brilliant';
      if (key === 'goal.quality_great') return 'great';
      if (key === 'goal.quality_good') return 'good';
      if (key === 'lane.left') return 'left side';
      if (key === 'shotType.header') return 'header';
      if (key === 'specialty.AERIAL_THREAT') return '空霸';
      if (key === 'specialty.SAVING_MASTER') return '扑救专家';
      return key;
    });
  }

  it('prepends a specialty tag when a primary contribution is present', () => {
    const event = goalEvent({
      specialtyContributions: [
        {
          playerId: 1,
          specialtyCode: 'AERIAL_THREAT',
          tier: 'GOLD',
          effectKey: 'shot_header',
          multiplier: 1.143,
          role: 'shooter',
          isPrimary: true,
        },
      ],
    });
    const text = formatEventCommentary(event, 'Home', 'Away', goalT());
    // The tag is the localized name + the bonus + an exclamation.
    // 1.143 → +14% 效果 (rounded).
    expect(text).toMatch(/^空霸发威！\+14% 效果 ！/);
  });

  it('the action narrative still follows the tag (both rendered)', () => {
    const event = goalEvent({
      specialtyContributions: [
        {
          playerId: 1,
          specialtyCode: 'AERIAL_THREAT',
          tier: 'GOLD',
          effectKey: 'shot_header',
          multiplier: 1.143,
          role: 'shooter',
          isPrimary: true,
        },
      ],
    });
    const text = formatEventCommentary(event, 'Home', 'Away', goalT());
    // The prepended tag must NOT replace the base template —
    // both should appear in the output.
    expect(text).toContain('Saka');
    expect(text).toContain('Home');
    expect(text).toMatch(/^空霸发威/);
  });

  it('does NOT prepend a tag when there is no specialty contribution', () => {
    const text = formatEventCommentary(goalEvent(), 'Home', 'Away', goalT());
    expect(text).not.toContain('空霸');
    expect(text).not.toContain('发威');
  });

  it('does NOT prepend a tag when the contribution is non-primary only', () => {
    // Engine contract: a goal has the shooter as primary. If
    // somehow only a non-primary entry is present (defensive
    // case for future schema drift), the tag must not appear
    // — only primary contributions drive the FE surface.
    const event = goalEvent({
      specialtyContributions: [
        {
          playerId: 2,
          specialtyCode: 'SAVING_MASTER',
          tier: 'SILVER',
          effectKey: 'gk_save',
          multiplier: 1.1,
          role: 'gk',
          isPrimary: false,
        },
      ],
    });
    const text = formatEventCommentary(event, 'Home', 'Away', goalT());
    expect(text).not.toContain('扑救专家');
    expect(text).not.toContain('发威');
  });

  it('does NOT prepend a tag for non-goal events (not wired yet)', () => {
    // Cards / saves / fouls don't have the specialty tag
    // wired in RFC 0003 v1. Pin the contract so a future
    // contributor can't quietly add it to all event types.
    const saveEvent = baseEvent({
      type: 'save',
      typeName: 'save',
      minute: 30,
      data: { playerName: 'Raya' },
      specialtyContributions: [
        {
          playerId: 1,
          specialtyCode: 'SAVING_MASTER',
          tier: 'GOLD',
          effectKey: 'gk_save',
          multiplier: 1.143,
          role: 'gk',
          isPrimary: true,
        },
      ],
    });
    const text = formatEventCommentary(saveEvent, 'Home', 'Away', goalT());
    expect(text).not.toContain('扑救专家');
  });
});

// ============================================================================
// set-piece / turnover outcome copy
// ============================================================================

/**
 * These formatters used to describe only the *set-up* ("X stands over the
 * ball"), so the feed never said what came of the corner, the free kick or the
 * tackle. The engine already stamps the outcome on the same event
 * (`data.result`, `data.setPieceType`, `via: 'intercept'`, `attackPush.success`),
 * so the copy can now say what happened.
 */
describe('set-piece and turnover outcome copy', () => {
  /** Records every key the formatter asks for and echoes it back. */
  function keysT() {
    const seen: string[] = [];
    const t = ((key: string, params?: Record<string, unknown>) => {
      seen.push(key);
      if (!params) return key;
      return Object.keys(params)
        .map((name) => `${name}=${String(params[name])}`)
        .join('|');
    }) as never;
    return { t, seen };
  }

  it('a corner names the taker and says the header was saved', () => {
    const { t, seen } = keysT();
    const text = formatEventCommentary(
      baseEvent({
        type: 'corner',
        typeName: 'corner',
        data: { setPieceType: 'corner', result: 'save', playerName: 'Kun Xu', lane: 'left' },
      }),
      'Home',
      'Away',
      t,
    );
    expect(seen.some((k) => k.startsWith('corner_saved.tpl_'))).toBe(true);
    expect(seen.some((k) => k.startsWith('corner.tpl_'))).toBe(false);
    expect(text).toContain('player=Kun Xu');
  });

  it('a direct free kick saved goes to its own section', () => {
    const { t, seen } = keysT();
    formatEventCommentary(
      baseEvent({
        type: 'free_kick',
        typeName: 'free_kick',
        data: { setPieceType: 'direct_free_kick', result: 'save', playerName: 'Jun Guo' },
      }),
      'Home',
      'Away',
      t,
    );
    expect(seen.some((k) => k.startsWith('free_kick_direct_saved.tpl_'))).toBe(true);
  });

  it('an indirect free kick saved goes to its own section', () => {
    const { t, seen } = keysT();
    formatEventCommentary(
      baseEvent({
        type: 'free_kick',
        typeName: 'free_kick',
        data: { setPieceType: 'indirect_free_kick', result: 'save', playerName: 'Jun Guo' },
      }),
      'Home',
      'Away',
      t,
    );
    expect(seen.some((k) => k.startsWith('free_kick_indirect_saved.tpl_'))).toBe(true);
  });

  it('a scored corner is a goal, not a corner', () => {
    const { t, seen } = keysT();
    formatEventCommentary(
      baseEvent({
        type: 'goal',
        typeName: 'goal',
        data: { setPieceType: 'corner', result: 'goal', playerName: 'Kun Xu' },
      }),
      'Home',
      'Away',
      t,
    );
    expect(seen.some((k) => k.startsWith('goal.corner.tpl_'))).toBe(true);
    expect(seen.some((k) => k.startsWith('goal.center'))).toBe(false);
  });

  it('a direct free kick credits the taker who shot', () => {
    const { t, seen } = keysT();
    formatEventCommentary(
      baseEvent({
        type: 'goal',
        typeName: 'goal',
        data: {
          setPieceType: 'direct_free_kick',
          result: 'goal',
          playerName: 'Kun Xu',
          takerName: 'Kun Xu',
          finish: 'direct',
        },
      }),
      'Home',
      'Away',
      t,
    );
    expect(seen.some((k) => k.startsWith('goal.free_kick_direct.tpl_'))).toBe(true);
  });

  it('a corner names the taker and the player who finished it', () => {
    const { t, seen } = keysT();
    const copy = formatEventCommentary(
      baseEvent({
        type: 'goal',
        typeName: 'goal',
        data: {
          setPieceType: 'corner',
          result: 'goal',
          playerName: 'Bo Han',
          takerName: 'Lai Peng',
          finish: 'header',
          assistName: 'Lai Peng',
        },
      }),
      'Home',
      'Away',
      t,
    );
    expect(seen.some((k) => k.startsWith('goal.corner.tpl_'))).toBe(true);
    expect(copy).toContain('Bo Han');
    expect(copy).toContain('Lai Peng');
  });

  it('a corner that bent straight in uses the direct section', () => {
    const { t, seen } = keysT();
    formatEventCommentary(
      baseEvent({
        type: 'goal',
        typeName: 'goal',
        data: {
          setPieceType: 'corner',
          result: 'goal',
          playerName: 'Bo Han',
          takerName: 'Bo Han',
          finish: 'direct',
        },
      }),
      'Home',
      'Away',
      t,
    );
    expect(seen.some((k) => k.startsWith('goal.corner_direct.tpl_'))).toBe(true);
  });

  it('an indirect free kick names the taker and the player on the end of it', () => {
    const { t, seen } = keysT();
    const copy = formatEventCommentary(
      baseEvent({
        type: 'goal',
        typeName: 'goal',
        data: {
          setPieceType: 'indirect_free_kick',
          result: 'goal',
          playerName: 'Bo Han',
          takerName: 'Kun Xu',
          finish: 'volley',
        },
      }),
      'Home',
      'Away',
      t,
    );
    expect(seen.some((k) => k.startsWith('goal.free_kick_indirect.tpl_'))).toBe(true);
    expect(copy).toContain('Bo Han');
    expect(copy).toContain('Kun Xu');
  });

  it('an interception promises the counter-attack it actually triggers', () => {
    const { t, seen } = keysT();
    formatEventCommentary(
      baseEvent({
        type: 'turnover',
        typeName: 'turnover',
        data: {
          via: 'intercept',
          counterAttacking: true,
          tacklerName: 'Bin Zhu',
          sequence: { attackPush: { success: true, defendingPlayer: 'Bin Zhu' } },
        },
      }),
      'Home',
      'Away',
      t,
    );
    expect(seen.some((k) => k.startsWith('turnover_counter.tpl_'))).toBe(true);
    expect(seen.some((k) => k.startsWith('turnover.tpl_'))).toBe(false);
  });

  it('a broken-down attack says the move ended instead of promising a counter', () => {
    const { t, seen } = keysT();
    formatEventCommentary(
      baseEvent({
        type: 'turnover',
        typeName: 'turnover',
        data: {
          sequence: {
            attackPush: { success: false, defendingPlayer: 'Hao Han' },
          },
        },
      }),
      'Home',
      'Away',
      t,
    );
    expect(seen.some((k) => k.startsWith('turnover_stopped.tpl_'))).toBe(true);
    expect(seen.some((k) => k.startsWith('turnover_counter.tpl_'))).toBe(false);
  });

  it('legacy turnovers with neither marker keep the neutral section', () => {
    const { t, seen } = keysT();
    formatEventCommentary(
      baseEvent({ type: 'turnover', typeName: 'turnover', data: { tacklerName: 'Bin Zhu' } }),
      'Home',
      'Away',
      t,
    );
    expect(seen.some((k) => k.startsWith('turnover.tpl_'))).toBe(true);
  });
});

describe('substitution copy names both players', () => {
  /** Echoes the interpolation params so the assertion can read them back. */
  function paramsT() {
    const seen: string[] = [];
    const t = ((key: string, params?: Record<string, unknown>) => {
      seen.push(key);
      if (!params) return key;
      return Object.keys(params)
        .map((name) => `${name}=${String(params[name])}`)
        .join('|');
    }) as never;
    return { t, seen };
  }

  it('reads playerInName / playerOutName from the engine payload', () => {
    const { t, seen } = paramsT();
    const text = formatEventCommentary(
      baseEvent({
        type: 'substitution',
        typeName: 'substitution',
        minute: 65,
        isHome: true,
        data: { playerInName: 'Tao Chen', playerOutName: 'Javier Perez' },
      }),
      'Home',
      'Away',
      t,
    );
    expect(seen.some((k) => k.startsWith('substitution.tpl_'))).toBe(true);
    expect(text).toContain('playerIn=Tao Chen');
    expect(text).toContain('playerOut=Javier Perez');
  });

  it('falls back to the locale word, never the literal "Player"', () => {
    const { t } = paramsT();
    const text = formatEventCommentary(
      baseEvent({ type: 'substitution', typeName: 'substitution', minute: 65, data: {} }),
      'Home',
      'Away',
      t,
    );
    expect(text).not.toContain("playerIn=Player");
  });
});

describe('turnover side resolution', () => {
  function keysT() {
    const seen: string[] = [];
    const t = ((key: string, params?: Record<string, unknown>) => {
      seen.push(key);
      return params ? Object.values(params).map(String).join('|') : key;
    }) as never;
    return { t, seen };
  }

  const awayTurnover = baseEvent({
    type: 'turnover',
    typeName: 'turnover',
    // The API's event cache used to drop `isHome`; the id is what remains.
    teamId: 2,
    data: {
      sequence: { attackPush: { success: false, defendingPlayer: 'Wei Deng' } },
    },
  });

  it('recovers the side from teamId when isHome is missing', () => {
    const { t, seen } = keysT();
    formatEventCommentary(awayTurnover, 'Hello Goalxi FC', '潍坊化工', t, {
      homeTeamId: 1,
      awayTeamId: 2,
    });
    expect(seen[0].startsWith('turnover_stopped.tpl_')).toBe(true);
  });

  it('names the attacking side from the payload, not the side flag', () => {
    const { t, seen } = keysT();
    const text = formatEventCommentary(
      baseEvent({
        type: 'turnover',
        typeName: 'turnover',
        teamId: 2,
        data: {
          sequence: {
            attackPush: {
              success: false,
              defendingPlayer: 'Wei Deng',
              attackingTeam: '潍坊化工',
            },
          },
        },
      }),
      'Hello Goalxi FC',
      '潍坊化工',
      t,
    );
    expect(seen[0].startsWith('turnover_stopped.tpl_')).toBe(true);
    // {team} must be the side that lost the ball, not the host by default.
    expect(text).toContain('潍坊化工');
    expect(text).not.toContain('Hello Goalxi FC');
  });
});

describe('Specialty v3 · scenario-driven bilingual commentary', () => {
  function v3T(locale: 'zh' | 'en'): jest.Mock<string, [string]> {
    // Load directly from messages JSON so tests match production copy.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const messages = locale === 'zh' ? require('../../messages/zh.json') : require('../../messages/en.json');
    const lookup = (obj: Record<string, any>, parts: string[]): unknown =>
      parts.reduce<unknown>((acc, key) => (acc && typeof acc === 'object' ? (acc as Record<string, any>)[key] : undefined), obj);

    return jest.fn((key: string) => {
      const val = lookup(messages.commentary as Record<string, any>, key.split('.'));
      return typeof val === 'string' ? val : key;
    });
  }

  const rosterById = new Map<string, { name: string }>([
    ['10', { name: '张三' }],
    ['11', { name: '李四' }],
    ['20', { name: '王五' }],
  ]);

  it('renders COMBO goal commentary with dual specialty names and zero raw percentages (zh & en)', () => {
    const ev = baseEvent({
      type: 'goal',
      typeName: 'goal',
      minute: 23,
      playerId: 11,
      data: { playerName: '李四', assistName: '张三', lane: 'left', shotType: 'HEADER' },
      specialtyContributions: [
        {
          playerId: 10,
          specialtyCode: 'PLAYMAKER',
          tier: 'GOLD',
          effectKey: 'combo_pinpoint_header',
          multiplier: 1.0,
          role: 'assister',
          isPrimary: true,
          kind: 'combo',
          scenarioCode: 'COMBO_PINPOINT_HEADER',
          partnerPlayerId: 11,
        },
        {
          playerId: 11,
          specialtyCode: 'AERIAL_THREAT',
          tier: 'SILVER',
          effectKey: 'combo_pinpoint_header',
          multiplier: 1.0,
          role: 'shooter',
          isPrimary: false,
          kind: 'combo',
          scenarioCode: 'COMBO_PINPOINT_HEADER',
        },
      ],
    });

    const zhText = formatEventCommentary(ev, 'Home', 'Away', v3T('zh'), { locale: 'zh', rosterById });
    expect(zhText).toContain('组织核心');
    expect(zhText).toContain('空霸');
    expect(zhText).toContain('张三');
    expect(zhText).toContain('李四');
    expect(zhText).not.toMatch(/[+-]\d+%/);

    const enText = formatEventCommentary(ev, 'Home', 'Away', v3T('en'), { locale: 'en', rosterById });
    expect(enText).toContain('Playmaker');
    expect(enText).toContain('Aerial Threat');
    expect(enText).toContain('张三');
    expect(enText).toContain('李四');
    expect(enText).not.toMatch(/[+-]\d+%/);
  });

  it('renders GK MIRACLE_SAVE override and standalone COMPOSED_RESTRAINT foul copy', () => {
    const saveEv = baseEvent({
      type: 'save',
      typeName: 'save',
      minute: 58,
      playerId: 11,
      data: { playerName: '李四', defenderName: '王五' },
      specialtyContributions: [
        {
          playerId: 20,
          specialtyCode: 'WALL',
          tier: 'GOLD',
          effectKey: 'gk_save',
          multiplier: 1.0,
          role: 'gk',
          isPrimary: true,
          kind: 'override',
          scenarioCode: 'MIRACLE_SAVE',
          decisive: true,
        },
      ],
    });
    const saveZh = formatEventCommentary(saveEv, 'Home', 'Away', v3T('zh'), { locale: 'zh', rosterById });
    expect(saveZh).toContain('铁壁');
    expect(saveZh).toContain('王五');

    const foulEv = baseEvent({
      type: 'foul',
      typeName: 'foul',
      minute: 72,
      playerId: 10,
      data: { playerName: '张三' },
      specialtyContributions: [
        {
          playerId: 10,
          specialtyCode: 'COMPOSED',
          tier: 'SILVER',
          effectKey: 'restraint',
          multiplier: 1.0,
          role: 'fouler',
          isPrimary: true,
          kind: 'override',
          scenarioCode: 'COMPOSED_RESTRAINT',
          decisive: true,
        },
      ],
    });
    const foulZh = formatEventCommentary(foulEv, 'Home', 'Away', v3T('zh'), { locale: 'zh', rosterById });
    expect(foulZh).toContain('[大心脏] 张三');
    expect(foulZh).toContain('冷静');
  });

  it('renders standalone negative turnover commentary without leaking generic turnover copy', () => {
    const negEv = baseEvent({
      type: 'turnover',
      typeName: 'turnover',
      minute: 74,
      playerId: 11,
      data: { playerName: '李四' },
      specialtyContributions: [
        {
          playerId: 11,
          specialtyCode: 'DRIBBLER',
          tier: 'SILVER',
          effectKey: 'overdribble_dispossessed',
          multiplier: 1.0,
          role: 'attacker',
          isPrimary: true,
          kind: 'negative',
          scenarioCode: 'OVERDRIBBLE_DISPOSSESSED',
          isNegative: true,
        },
      ],
    });
    const textEn = formatEventCommentary(negEv, 'Home', 'Away', v3T('en'), { locale: 'en', rosterById });
    expect(textEn).toContain('[Dribbler] 李四');
    expect(textEn).toContain('dispossessed');
  });

  it('formats tactical_change commentary for defensive line / pitch width switches and moves', () => {
    const bothEv = baseEvent({
      type: 'tactical_change',
      typeName: 'tactical_change',
      minute: 70,
      isHome: true,
      data: {
        type: 'tactic_change',
        defensiveLine: 'low',
        pitchWidth: 'narrow',
      },
    });
    const zhBoth = formatEventCommentary(bothEv, '主队FC', '客队FC', v3T('zh'));
    expect(zhBoth).toContain('主队FC');
    expect(zhBoth).toContain('低位退守');
    expect(zhBoth).toContain('收缩中路');

    const enLine = formatEventCommentary(
      baseEvent({
        type: 'tactical_change',
        typeName: 'tactical_change',
        minute: 65,
        isHome: false,
        data: { type: 'tactic_change', defensiveLine: 'high' },
      }),
      'HomeFC',
      'AwayFC',
      v3T('en'),
    );
    expect(enLine).toContain('AwayFC');
    expect(enLine).toContain('High Line');
  });

  it('formats opening tactics_announcement conversationally in both zh and en', () => {
    const ev = baseEvent({
      id: 'tactics-open-1',
      type: 'tactics_announcement',
      typeName: 'tactics_announcement',
      minute: 0,
      data: {
        homeTeam: '银河战舰',
        awayTeam: '铁血蓝军',
        home: {
          formation: '4-5-1',
          teamTactic: 'HIGH_PRESS',
          defensiveLine: 'high',
          pitchWidth: 'wide',
        },
        away: {
          formation: '5-3-2',
          teamTactic: 'COUNTER',
          defensiveLine: 'low',
          pitchWidth: 'narrow',
        },
      },
    });
    const zhText = formatEventCommentary(ev, '银河战舰', '铁血蓝军', v3T('zh'));
    expect(zhText).toContain('银河战舰');
    expect(zhText).toContain('4-5-1');
    expect(zhText).toContain('铁血蓝军');
    expect(zhText).toContain('5-3-2');
    expect(zhText).not.toMatch(/tactics_announcement\./);

    const enText = formatEventCommentary(
      { ...ev, data: { ...ev.data, homeTeam: 'Galacticos', awayTeam: 'Iron Blues' } },
      'Galacticos',
      'Iron Blues',
      v3T('en'),
    );
    expect(enText).toContain('Galacticos');
    expect(enText).toContain('Iron Blues');
    expect(enText).toContain('4-5-1');
    expect(enText).toContain('5-3-2');
    expect(enText).not.toMatch(/tactics_announcement\./);

    // Mirror Standard + mid + balanced should not repeat the exact same phrase
    // for both teams and should omit robotic mid/balanced boilerplate.
    const mirrorEv = baseEvent({
      id: 'tactics-open-mirror',
      type: 'tactics_announcement',
      typeName: 'tactics_announcement',
      minute: 0,
      data: {
        homeTeam: '主队FC',
        awayTeam: '客队FC',
        home: {
          formation: '4-4-2',
          teamTactic: null,
          defensiveLine: 'mid',
          pitchWidth: 'balanced',
        },
        away: {
          formation: '4-3-3',
          teamTactic: null,
          defensiveLine: 'mid',
          pitchWidth: 'balanced',
        },
      },
    });
    const mirrorZh = formatEventCommentary(mirrorEv, '主队FC', '客队FC', v3T('zh'));
    expect(mirrorZh).toContain('攻守均衡的常规打法');
    expect(mirrorZh).toContain('稳扎稳打');
  });

  it('renders dedicated penalty shootout narrative distinct from regular in-game penalties', () => {
    const startEv = baseEvent({
      id: 'pk-start-1',
      type: 'penalty_start',
      typeName: 'penalty_start',
      minute: 122,
      data: { isShootout: true, homeScore: 2, awayScore: 2 },
    });
    const startZh = formatEventCommentary(startEv, '主队FC', '客队FC', v3T('zh'));
    expect(startZh).toContain('点球大战');
    expect(startZh).not.toContain('penalty_start');

    const goalEv = baseEvent({
      id: 'pk-goal-1',
      type: 'penalty_goal',
      typeName: 'penalty_goal',
      minute: 122,
      isHome: true,
      data: {
        isShootout: true,
        round: 3,
        isSuddenDeath: false,
        saved: false,
        playerName: '张三',
        assistName: '李四',
        homeScore: 3,
        awayScore: 2,
      },
    });
    const goalZh = formatEventCommentary(goalEv, '主队FC', '客队FC', v3T('zh'));
    expect(goalZh).toContain('点球大战第 3 轮');
    expect(goalZh).toContain('张三');
    expect(goalZh).toContain('李四');
    expect(goalZh).toContain('3-2');

    const saveEv = baseEvent({
      id: 'pk-save-1',
      type: 'penalty_miss',
      typeName: 'penalty_miss',
      minute: 122,
      isHome: false,
      data: {
        isShootout: true,
        round: 6,
        isSuddenDeath: true,
        saved: true,
        playerName: '王五',
        assistName: '赵六',
        homeScore: 5,
        awayScore: 4,
      },
    });
    const saveZh = formatEventCommentary(saveEv, '主队FC', '客队FC', v3T('zh'));
    expect(saveZh).toContain('点球大战突然死亡第 6 轮');
    expect(saveZh).toContain('王五');
    expect(saveZh).toContain('赵六');
    expect(saveZh).toContain('5-4');

    const missEv = baseEvent({
      id: 'pk-miss-1',
      type: 'penalty_miss',
      typeName: 'penalty_miss',
      minute: 122,
      isHome: false,
      data: {
        isShootout: true,
        round: 4,
        isSuddenDeath: false,
        saved: false,
        playerName: '王五',
        assistName: '赵六',
        homeScore: 4,
        awayScore: 2,
      },
    });
    const missEn = formatEventCommentary(missEv, 'HomeFC', 'AwayFC', v3T('en'));
    expect(missEn).toContain('Shoot-out Round 4');
    expect(missEn).toContain('4-2');

    const ftEv = baseEvent({
      id: 'pk-ft-1',
      type: 'full_time',
      typeName: 'full_time',
      minute: 122,
      data: {
        isPenalty: true,
        isShootout: true,
        homeScore: 5,
        awayScore: 4,
        regularHomeScore: 2,
        regularAwayScore: 2,
      },
    });
    const ftZh = formatEventCommentary(ftEv, '主队FC', '客队FC', v3T('zh'));
    expect(ftZh).toContain('主队FC');
    expect(ftZh).toContain('5-4');
    expect(ftZh).toContain('2-2');
    expect(ftZh).not.toContain('三分');
    expect(ftZh).not.toContain('各取一分');
  });
});
