/**
 * Pure helper for `MatchKeyEvents`. Kept in a `.ts` file (no React) so
 * it can be unit-tested under the current Jest setup, which is
 * deliberately scoped to pure functions and doesn't transform `.tsx`
 * (see `web/jest.config.ts`).
 *
 * `icon` is a React.FC component (not a string glyph) so the sidebar
 * can render the D-style chunky SVG set from `commentary-icons.tsx`
 * instead of the previous emoji set. The component is a value, not a
 * rendered element, so the helper stays test-friendly: assertions
 * compare component identity (`toBe(GoalCenterIcon)`), not rendered
 * markup.
 */
import type { MatchEvent, SpecialtyContributionKind } from '@/lib/api';
import { resolveSide, type EventSide } from './match-event-side';
import { formatSpecialtyBonus } from '@/lib/specialty-bonus';
import { getSpecialtyLabel } from '@/lib/specialties';
import {
  getPartnerSpecialty,
  getPrimarySpecialty,
  getSpecialtyScenarioBadge,
  isV3SpecialtyContribution,
  resolveSpecialtyTone,
  type SpecialtyVisualTone,
} from '@/lib/specialty-scenarios';
import { resolveMarkerMinute } from './match-timeline';
import { injurySeverityOf } from '@/lib/injury';
import { commentaryTooltipKeys } from '@/lib/commentary-tooltip';
import {
  eventIcon,
  YellowCardIcon,
  RedCardIcon,
  SubstitutionIcon,
  type CommentaryIconProps,
} from './commentary-icons';

export type EventEntry = {
  minute: number;
  /**
   * The source event's id, when it has one. The key-events column reports
   * this on row click so the commentary feed can highlight the exact
   * sentence describing the moment — matching rows by (minute, label)
   * would collide on double bookings and two goals in the same minute.
   */
  eventId: string | null;
  /**
   * i18n keys (relative to the `commentary` namespace) for the icon hover
   * label: lane, shot type, outcome — the same three facts the commentary
   * feed reports, so both panels answer the glyph the same way.
   */
  tooltipKeys: string[];
  /**
   * The player the row is about — scorer, booked player, the man coming on,
   * the injured player. Drives the rail's player card on click; null when
   * the event carries no player (e.g. a team-level stoppage).
   */
  playerId: number | null;
  /**
   * D-style SVG icon component. The sidebar renders it with
   * `<entry.icon size={13} />`. One of the goal / shot / card / sub /
   * injury family — the helper never returns a non-key event.
   */
  icon: React.FC<CommentaryIconProps>;
  /**
   * RFC 0002 classId + outcomeId tuple. Rendered as a `title`
   * tooltip on the icon so the user can hover to verify which
   * underlying category each row belongs to (debug / dev
   * affordance — the helper is also the test surface for the
   * classification contract).
   *
   * `outcomeId` is `null` for class-only events (INJURY, OWN_GOAL,
   * KICKOFF, etc. — the outcome lives in `data` JSONB). The fields
   * are `number | null | undefined` to match the underlying
   * `MatchEvent` shape (the source columns are nullable, the FE
   * DTO marks them optional).
   */
  classId: number | null | undefined;
  outcomeId: number | null | undefined;
  /**
   * Short, human-readable outcome tag pulled from the event's
   * `outcomeCode` (RFC 0002). Shown in the icon `title` only —
   * kept here for test pin + tooltip composition. The user-facing
   * sublabel on the row still comes from the category-specific
   * sublabel field below.
   */
  outcomeCode: string | null | undefined;
  label: string;
  sublabel?: string;
  /**
   * Row category. `MatchKeyEvents` needs it to fold the running score
   * (goals only) without re-deriving the classification from the icon or
   * from an English sublabel — both would be stringly-typed guesswork.
   */
  kind: 'goal' | 'shot' | 'card' | 'substitution' | 'injury' | 'specialty';
  /**
   * Secondary line, only for substitutions: who came off. Every other
   * row stays single-line — a 268px rail has no room for an assist
   * credit, and the scorer is the part readers scan for.
   */
  note?: string;
  /**
   * RFC 0003 / Specialty v3 — Specialty Attribution. For v3 events
   * (`kind` / `scenarioCode`), carries concise scenario tag + visual tone +
   * optional combo partner. For legacy v2 rows, keeps formatted % boost.
   */
  specialtyChip?: {
    code: string;
    label: string;
    bonusText: string;
    tagText: string;
    tier: 'DIAMOND' | 'GOLD' | 'SILVER';
    kind?: SpecialtyContributionKind;
    scenarioCode?: string;
    tone?: SpecialtyVisualTone;
    isNegative?: boolean;
    decisive?: boolean;
    partnerCode?: string;
    partnerTier?: 'DIAMOND' | 'GOLD' | 'SILVER';
  };
  /** Always 'home' or 'away' — neutral events (KICKOFF, etc.) aren't goals/cards/subs so
   *  they never reach this list, so the union is tighter than `EventSide`. */
  side: 'home' | 'away';
};

/**
 * RFC 0002 — Two-Axis Event Coding. Classify an event into the
 * key-event categories the sidebar cares about. Prefers the
 * new (eventClassId, outcomeId) tuple when present; falls
 * back to the legacy `typeName` string for rows from before
 * Phase 2 shipped.
 *
 * The class ids and outcome ids come from
 * `libs/database/src/constants/event-two-axis.ts` — keep
 * them in sync.
 *
 * Categories:
 *   - goal        — shot that scored (incl. own goal + penalty goal)
 *   - shot        — shot that didn't score (saved / missed / turnover
 *                   / penalty miss). Pre-duel `shot_on_target` rows
 *                   (classId=3, outcomeId=null) are NOT classified —
 *                   they're a transition state the engine later
 *                   resolves to goal / save / miss, so showing them
 *                   would duplicate the row.
 *   - card        — foul that drew a card (yellow / 2nd yellow / red)
 *   - substitution — player swap
 *   - injury      — player injury
 */
type EventCategory = 'goal' | 'shot' | 'card' | 'substitution' | 'injury' | null;

function classifyEvent(ev: MatchEvent): EventCategory {
  // RFC 0002 Phase 3 — the new (eventClassId, outcomeId)
  // tuple is the SINGLE source of truth. The legacy typeName
  // fallback is gone. Every event (whether written by the
  // Phase 2+ engine or backfilled by the Phase 1 SQL
  // function) has the tuple populated.
  if (ev.eventClassId == null) {
    // Defensive: a row with no classId is malformed and
    // must not classify as anything. Phase 3 set
    // event_class_id NOT NULL so this case shouldn't exist
    // in production; the null check is here for tests
    // that build raw event objects without the tuple.
    return null;
  }
  // GOAL: class SHOT(3) or PENALTY(7) + outcome GOAL(1), or
  //       class OWN_GOAL(11) (outcome is null there — the
  //       data field carries the "scored into own net" flag).
  if (
    ((ev.eventClassId === 3 || ev.eventClassId === 7) && ev.outcomeId === 1) ||
    ev.eventClassId === 11
  ) {
    return 'goal';
  }
  // SHOT (no goal): class SHOT(3) with a non-GOAL outcome —
  //   outcomeId=2 (SAVE)   → GK saved
  //   outcomeId=4 (MISS)   → off-target / blocked / cleared
  //   outcomeId=null (pre-duel shot_on_target) → NOT classified.
  //     The engine will resolve this to goal / save / miss and
  //     the resolved row already classifies; showing the
  //     pre-duel row would double-list the same physical event.
  // Plus class PENALTY(7) + outcomeId=4 (penalty miss).
  if (
    (ev.eventClassId === 3 && (ev.outcomeId === 2 || ev.outcomeId === 4)) ||
    (ev.eventClassId === 7 && ev.outcomeId === 4)
  ) {
    return 'shot';
  }
  // CARD: class FOUL(4) + outcome YELLOW(6) / SECOND_YELLOW(7) / RED(8)
  if (
    ev.eventClassId === 4 &&
    (ev.outcomeId === 6 || ev.outcomeId === 7 || ev.outcomeId === 8)
  ) {
    return 'card';
  }
  // SUBSTITUTION: class SUBSTITUTION(8). Exclude `tactical_change` rows
  // (position moves and in-match defensive-line / pitch-width switches share
  // class 8 + outcome 14) so they stay in the commentary feed rather than
  // rendering as broken "? ↔ ?" substitutions in the highlights rail.
  if (ev.eventClassId === 8) {
    if ((ev.typeName ?? '').toLowerCase() === 'tactical_change') return null;
    return 'substitution';
  }
  // INJURY: class INJURY(9)
  if (ev.eventClassId === 9) return 'injury';
  return null;
}

export function extractKeyEvents(
  events: MatchEvent[],
  rosterById: Map<string, { name: string }>,
  homeTeamId?: number | string | null,
  awayTeamId?: number | string | null,
  locale: 'zh' | 'en' = 'zh',
): EventEntry[] {
  const entries: EventEntry[] = [];

  // Resolve a player's display name from the event payload + roster map.
  // `ev.playerId` is a runtime number (the entity column is `int`), so we
  // stringify before the Map lookup — the map is keyed by `String(p.id)`,
  // see `MatchLiveView.rosterByIdForKeys`. The old `ev.playerId?.slice(0, 6)`
  // fallback threw a `TypeError` the moment a real substitution arrived,
  // because `Number.prototype.slice` doesn't exist.
  const resolveName = (
    ev: MatchEvent,
    dataNameKeys: string | readonly string[],
  ): string => {
    // Keys are tried in order. Callers pass the engine's current key first and
    // the retired ones behind it, so rows written before a payload rename still
    // render instead of falling through to "?".
    const keys = typeof dataNameKeys === 'string' ? [dataNameKeys] : dataNameKeys;
    for (const key of keys) {
      const fromData = ev.data?.[key] as string | undefined;
      if (fromData) return fromData;
    }
    const fromRoster = ev.playerId != null ? rosterById.get(String(ev.playerId))?.name : undefined;
    return fromRoster ?? '?';
  };

  for (const ev of events) {
    // Side derivation lives in `resolveSide` (see match-event-side.ts) so
    // the same rule is shared with the commentary feed's `EventBubble`.
    // Neutral events can't be GOAL / CARD / SUB so we never reach the
    // entries.push with `side: 'neutral'` below, but we narrow the type
    // here anyway to keep the row tinting strict.
    const resolved: EventSide = resolveSide(ev, homeTeamId, awayTeamId);
    const side: 'home' | 'away' = resolved === 'away' ? 'away' : 'home';

    // RFC 0003 / Specialty v3 — pick the headline (primary) specialty chip.
    const primary = getPrimarySpecialty(ev);
    const specialtyChip: EventEntry['specialtyChip'] = primary
      ? (() => {
          const label =
            getSpecialtyLabel(primary.specialtyCode, locale) ||
            primary.specialtyCode;
          if (isV3SpecialtyContribution(primary)) {
            const tagText = getSpecialtyScenarioBadge(
              primary.scenarioCode,
              locale,
              primary.kind,
            );
            const partner = getPartnerSpecialty(ev, primary);
            return {
              code: primary.specialtyCode,
              label,
              bonusText: tagText,
              tagText,
              tier: primary.tier,
              kind: primary.kind,
              scenarioCode: primary.scenarioCode,
              tone: resolveSpecialtyTone(primary),
              isNegative: Boolean(primary.isNegative || primary.kind === 'negative'),
              decisive: primary.decisive,
              partnerCode: partner?.specialtyCode,
              partnerTier: partner?.tier,
            };
          }
          const bonus = formatSpecialtyBonus(primary.multiplier, locale);
          if (!bonus) return undefined; // mult was 1.0 somehow on legacy v2
          return {
            code: primary.specialtyCode,
            label,
            bonusText: bonus,
            tagText: bonus,
            tier: primary.tier,
          };
        })()
      : undefined;

    // RFC 0002 — Two-Axis Event Coding. `classifyEvent` prefers
    // the new (eventClassId, outcomeId) tuple and falls back to
    // typeName for legacy rows. The specific kind within a
    // category (own goal vs goal, red card vs yellow) is still
    // derived from `typeName` because the new tuple's
    // outcomeId-→kind mapping isn't exhaustive enough yet (e.g.
    // distinguishing own goal from regular goal would require
    // a separate outcome id). The tuple gives us the category,
    // typeName gives us the sub-kind — both are stable for the
    // 1-week Phase 2 soak.
    const category = classifyEvent(ev);
    const typeName = ev.typeName?.toLowerCase() ?? '';

    if (category === 'goal') {
      const scorer = resolveName(ev, 'playerName');
      // PENALTY_GOAL gets a "Penalty" sublabel so the row reads
      // as a spot-kick goal (otherwise it's identical to a regular
      // goal in the icon + name). OWN_GOAL keeps the existing "OG"
      // sublabel.
      const goalSublabel =
        typeName === 'own_goal' ? 'OG'
          : typeName === 'penalty_goal' ? 'Penalty'
            : undefined;
      entries.push({
        minute: resolveMarkerMinute(ev),
        eventId: ev.id ?? null,
        tooltipKeys: commentaryTooltipKeys(ev),
        playerId: ev.playerId ?? null,
        classId: ev.eventClassId,
        outcomeId: ev.outcomeId,
        outcomeCode: ev.outcomeCode,
        // Same glyph the commentary feed draws for a goal: `eventIcon`
        // resolves through `shotIcon` (ball + green halo + scene marker).
        // The sidebar used to hard-code `GoalCenterIcon`, the older
        // ball-with-a-triangle, so a goal looked different depending on
        // which panel you read it in.
        icon: eventIcon('GOAL', ev.data),
        label: scorer,
        kind: 'goal',
        sublabel: goalSublabel,
        specialtyChip,
        side,
      });
    } else if (category === 'shot') {
      // SHOT that didn't score. Icon + sublabel depend on the
      // outcome (or the typeName for the turnover case):
      //   - classId=3 + outcomeId=2  → SaveIcon,    "Saved"
      //   - classId=3 + outcomeId=4 + typeName='turnover' → TurnoverIcon, "Turnover"
      //   - classId=3 + outcomeId=4  → MissCenterIcon, "Missed"  (shot_off_target / miss)
      //   - classId=7 + outcomeId=4  → MissCenterIcon, "Penalty miss"  (penalty_miss)
      //
      // The shooter is the player on the event. Unlike GOAL we
      // don't have a `data.assistName` for shot rows (the assist
      // is recorded on the FOLLOW-UP goal row, not the shot
      // itself), so the label is just the player name.
      const shooter = resolveName(ev, 'playerName');
      const isTurnover = typeName === 'turnover';
      const isPenaltyMiss = ev.eventClassId === 7;
      const isDefensiveHero =
        Boolean(primary && isV3SpecialtyContribution(primary)) &&
        (primary?.role === 'gk' ||
          primary?.role === 'defender' ||
          primary?.role === 'tackler');
      const actorPlayerId =
        isDefensiveHero && primary?.playerId != null
          ? primary.playerId
          : (ev.playerId ?? null);
      const actorLabel = isDefensiveHero && primary
        ? (rosterById.get(String(primary.playerId))?.name ??
          (ev.data?.defenderName as string | undefined) ??
          (ev.data?.tacklerName as string | undefined) ??
          (ev.data?.gkName as string | undefined) ??
          shooter)
        : shooter;
      const shotIcon = ev.outcomeId === 2
        ? eventIcon('SAVE', ev.data)
        : isTurnover
          ? eventIcon('TURNOVER', ev.data)
          : eventIcon(isPenaltyMiss ? 'PENALTY_MISS' : 'MISS', ev.data);
      const shotSublabel = ev.outcomeId === 2
        ? 'Saved'
        : isTurnover
          ? 'Turnover'
          : isPenaltyMiss
            ? 'Penalty miss'
            : 'Missed';
      entries.push({
        minute: resolveMarkerMinute(ev),
        eventId: ev.id ?? null,
        tooltipKeys: commentaryTooltipKeys(ev),
        playerId: actorPlayerId,
        classId: ev.eventClassId,
        outcomeId: ev.outcomeId,
        outcomeCode: ev.outcomeCode,
        icon: shotIcon,
        label: actorLabel,
        kind: 'shot',
        sublabel: shotSublabel,
        specialtyChip,
        side,
      });
    } else if (category === 'card') {
      const player = resolveName(ev, 'playerName');
      const cardType =
        typeName === 'second_yellow'
          ? '2nd Yellow'
          : typeName === 'red_card'
            ? 'Red'
            : 'Yellow';
      entries.push({
        minute: resolveMarkerMinute(ev),
        eventId: ev.id ?? null,
        tooltipKeys: commentaryTooltipKeys(ev),
        playerId: ev.playerId ?? null,
        classId: ev.eventClassId,
        outcomeId: ev.outcomeId,
        outcomeCode: ev.outcomeCode,
        icon: typeName === 'red_card' || typeName === 'second_yellow' ? RedCardIcon : YellowCardIcon,
        label: player,
        kind: 'card',
        sublabel: cardType,
        specialtyChip,
        side,
      });
    } else if (category === 'substitution') {
      // The engine writes `playerInName` / `playerOutName` on both sub paths
      // (a manager-queued swap spreads the instruction object, an injury sub
      // builds the payload by hand). `substitutePlayerName` / `playerOut`
      // are older keys that no producer emits any more, so reading only them
      // left every row as "Xiao Ming ↔ ?".
      const playerIn = resolveName(ev, ['playerInName', 'substitutePlayerName', 'playerIn']);
      const playerOut =
        (ev.data?.playerOutName as string | undefined) ??
        (ev.data?.playerOut as string | undefined) ??
        '?';
      entries.push({
        minute: resolveMarkerMinute(ev),
        eventId: ev.id ?? null,
        tooltipKeys: commentaryTooltipKeys(ev),
        playerId: ev.playerId ?? null,
        classId: ev.eventClassId,
        outcomeId: ev.outcomeId,
        outcomeCode: ev.outcomeCode,
        // D-style: red ← (out) on the left + green → (in) on the
        // right, horizontal. Larger silhouette than the v1 ⇄ emoji
        // so the row reads as a sub at a glance.
        icon: SubstitutionIcon,
        label: playerIn,
        kind: 'substitution',
        // Who came off belongs on the second line, not glued to the
        // incoming player's name with an arrow and a Japanese-style space.
        note: `↔ ${playerOut}`,
        sublabel: `↔ ${playerOut}`,
        side,
      });
    } else if (category === 'injury') {
      const player = resolveName(ev, 'playerName');
      // The tier lives under `data.injuryData.severity` in the engine's
      // payload; the old top-level read never matched, so every injury
      // looked the same. `injurySeverityOf` also folds the retired
      // minor/moderate vocabulary.
      const tier = injurySeverityOf(ev.data as Record<string, unknown> | null);
      entries.push({
        minute: resolveMarkerMinute(ev),
        eventId: ev.id ?? null,
        tooltipKeys: commentaryTooltipKeys(ev),
        playerId: ev.playerId ?? null,
        classId: ev.eventClassId,
        outcomeId: ev.outcomeId,
        outcomeCode: ev.outcomeCode,
        // A knock gets the plaster, a forced exit keeps the red cross.
        icon: eventIcon('INJURY', ev.data as Record<string, unknown> | null),
        label: player,
        kind: 'injury',
        sublabel: tier === 'mild' ? 'minor' : tier === 'severe' ? 'severe' : undefined,
        side,
      });
    } else if (
      specialtyChip &&
      primary &&
      isV3SpecialtyContribution(primary) &&
      (typeName === 'foul' ||
        typeName === 'turnover' ||
        typeName === 'free_kick' ||
        typeName === 'corner')
    ) {
      const actorId = primary.playerId ?? ev.playerId ?? null;
      const actorName =
        (actorId != null ? rosterById.get(String(actorId))?.name : undefined) ??
        (ev.data?.defenderName as string | undefined) ??
        (ev.data?.tacklerName as string | undefined) ??
        resolveName(ev, 'playerName');
      entries.push({
        minute: resolveMarkerMinute(ev),
        eventId: ev.id ?? null,
        tooltipKeys: commentaryTooltipKeys(ev),
        playerId: actorId,
        classId: ev.eventClassId,
        outcomeId: ev.outcomeId,
        outcomeCode: ev.outcomeCode,
        icon: eventIcon(typeName.toUpperCase(), ev.data),
        label: actorName,
        kind: 'specialty',
        sublabel: specialtyChip.tagText,
        specialtyChip,
        side,
      });
    }
  }

  return entries;
}
