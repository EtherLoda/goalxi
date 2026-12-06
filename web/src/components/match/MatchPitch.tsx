/**
 * MatchPitch.tsx — horizontal side-by-side pitch for the match report.
 *
 *   ┌────────────────────────────────────────────────────────┐
 *   │   HOME HALF (x: 0–50)         │  AWAY HALF (x: 50–100) │
 *   │                                │                        │
 *   │   GK → CF (left to right)      │ CF → GK (right to left)│
 *   │   x: 4 → 44, all inside half   │ x: 56 → 96            │
 *   │                                │                        │
 *   │              ━━━ halfway line at x=50 ━━━              │
 *   └────────────────────────────────────────────────────────┘
 *
 * Each team stays inside its own half — the most forward slot (CFL / CF
 * / CFR) lands 6 units shy of the center circle, not at the opponent's
 * goal. This is a spectator-side choice (see `pitch-coords.ts` header
 * for the rationale) that keeps the two trios of strikers from
 * overlapping around the goal mouth.
 *
 * Home defends the LEFT goal (attacks right); away defends the RIGHT
 * goal (attacks left). The 180° rotation around (50, 50) lives in
 * `slotToMatchCoords`.
 *
 * Each half applies its own defensiveLine + pitchWidth:
 *   - defensiveLine → translateX (home +X / away -X when high; opposite when low)
 *   - pitchWidth    → scaleY     (counter-applied on each marker card)
 *
 * Markers render at `MATCH_MARKER_SCALE` of the editor's default size,
 * so a 5-player line (LB, CBL, CB, CBR, RB) at y=12/32/50/68/88 fits
 * without overlap on a 16:9 pitch.
 *
 * Data layer (buildCards / snapshot merging) lives in `match-pitch-data.ts`
 * so it can be unit-tested without React.
 */

'use client';

import { useMemo, type CSSProperties } from 'react';
import { type Player, type Tactics } from '@/lib/api';
import {
  slotToMatchCoords,
  computeMatchDimensionOffsets,
  forfeitScore,
  type Side,
} from './pitch-coords';
import {
  buildCards,
  type PitchCard,
  type MatchSnapshot,
} from './match-pitch-data';
import { MatchPlayerMarker, type PitchMarkerMode } from './MatchPlayerMarker';
import { PitchStatsOverlay } from './PitchStatsOverlay';
import { useRailCardOptional } from './rail-card-context';

export type { PitchCard, MatchSnapshot, MatchSnapshotSide, MatchSnapshotPlayer } from './match-pitch-data';
export { buildCards } from './match-pitch-data';

// ============================================================================
// Public types
// ============================================================================

export interface MatchPitchProps {
  homeTactics: Tactics | null;
  awayTactics: Tactics | null;
  homeRoster: Player[];
  awayRoster: Player[];
  /**
   * The snapshot whose player states the pitch should render. The parent
   * (TacticalMatchDetail) owns which minute is "active" — by default it's
   * the latest snapshot, but the SnapshotZonePanel scrubber can swap it
   * out. When `null`, the pitch falls back to submitted tactics (the
   * "predicted lineup" case for kickoff / forfeit / no-snapshot matches).
   */
  activeSnapshot: MatchSnapshot | null;
  /**
   * When `'grid'`, the pitch swaps its player markers for the duel map
   * (see `PitchStatsOverlay`): each third of the pitch shows the home
   * side's rating there against the away side's opposed rating in the
   * mirrored band. The toggle chip is rendered in the top-right corner of
   * the pitch — click it to flip back to the player view. This is purely
   * visual; the data shown comes from the same `activeSnapshot.h.ls` /
   * `.a.ls` the player view uses for marker states, so no extra fetch is
   * needed.
   */
  /** Which of the two pitch reads to print. See `PitchMarkerMode`. */
  mode?: PitchMarkerMode;
  /**
   * Forfeit flags from the API. When either is true, the simulator
   * never ran the match — no SNAPSHOT events were emitted and any
   * submitted lineups were never actually played. The pitch must
   * render empty (no player dots) and surface the forfeit banner
   * instead of falling back to `tactics.lineup`.
   *
   * When neither is true and `activeSnapshot` is null, the page is showing
   * submitted tactics as a "predicted" lineup (pre-game) — that case
   * still renders dots, since the user does want to see their lineup.
   */
  homeForfeit?: boolean;
  awayForfeit?: boolean;
  homeTeamName?: string;
  awayTeamName?: string;
  /**
   * Player ids to spotlight — the names on the commentary line the reader
   * selected (see `involved-players.ts`). Ids that aren't on the pitch in the
   * active snapshot are ignored, so a subbed-off scorer simply doesn't light
   * up once they've been replaced.
   */
  highlightedPlayerIds?: ReadonlySet<number>;
  /** Opens the rail's player card on click; absent on the tactics screens. */
  onPlayerClick?: (playerId: number) => void;
  /** True on youth matches: hide stamina ring on pitch markers. */
  hideCondition?: boolean;
}

// ============================================================================
// HalfPitch — one team's pitch overlay with dimension transforms
// ============================================================================

interface HalfPitchProps {
  side: Side;
  cards: PitchCard[];
  /**
   * Combined playerId → Player lookup. HalfPitch resolves each card's
   * playerId against this map; cards whose playerId can't be resolved
   * are silently dropped (mirrors the editor's PitchField behaviour).
   */
  rosterById: Map<number, Player>;
  defensiveLine: 'low' | 'mid' | 'high';
  mode: PitchMarkerMode;
  pitchWidth: 'narrow' | 'balanced' | 'wide';
  highlightedPlayerIds?: ReadonlySet<number>;
  /** Opens the rail's player card; absent on the tactics screens. */
  onPlayerClick?: (playerId: number) => void;
  hideCondition?: boolean;
}

/**
 * Visual scale applied to each player marker on the match page. The
 * editor's `PlayerMarker` is sized for the full pitch (18 individual
 * slots across a 100-wide editor canvas). On the match page, 11 players
 * per team share a single 50-wide half — a 5-player DEF line (LB, CBL,
 * CB, CBR, RB) at y=12/32/50/68/88 would otherwise overlap vertically
 * on a 16:9 pitch. Scaling the marker down to 90% of editor size
 * preserves readability while leaving breathing room.
 *
 * 0.9 was picked empirically: 5 markers on the DEF line end up ~72 px
 * tall, leaving ~30 px gap on a typical 450 px tall pitch. LM/RM and
 * LW/RW share the LB/RB touchline y, so the three top positions (LB,
 * LM, LW) and three bottom positions (RB, RM, RW) render in clean
 * horizontal rails.
 */
const MATCH_MARKER_SCALE = 0.8;

function HalfPitch({
  side,
  cards,
  rosterById,
  defensiveLine,
  mode,
  pitchWidth,
  highlightedPlayerIds,
  onPlayerClick,
  hideCondition = false,
}: HalfPitchProps) {
  const offsets = computeMatchDimensionOffsets(defensiveLine, pitchWidth, side);
  const counterScaleY = 1 / offsets.scaleY;

  const wrapperStyle: CSSProperties = {
    transform: `translateX(${offsets.translateX}%) scaleY(${offsets.scaleY})`,
    transformOrigin: 'center center',
  };

  // Drop cards whose playerId isn't in the roster (e.g. snapshot data
  // referring to a player neither half fetched). The slot-key null
  // case is also dropped — PlayerMarker requires a canonical slot.
  const renderable = cards.flatMap((card) => {
    if (card.slotKey === null) return [];
    const player = rosterById.get(card.playerId);
    if (!player) return [];
    return [{ card, player, slotKey: card.slotKey }];
  });

  return (
    <div
      className={`absolute inset-0 pointer-events-none transition-transform duration-deliberate ease-standard`}
      style={wrapperStyle}
      data-side={side}
    >
      {renderable.map(({ card, player, slotKey }) => {
        const coords = slotToMatchCoords(slotKey, side);
        return (
          <div
            key={`${side}-${card.playerId}`}
            className="absolute z-10"
            style={{
              left: `clamp(26px, ${coords.x}%, calc(100% - 26px))`,
              top: `clamp(30px, ${coords.y}%, calc(100% - 30px))`,
              transform: 'translate(-50%, -50%)',
            }}
          >
            <div style={{ transform: `scaleY(${counterScaleY})` }}>
              {/* Inner scale wrapper: shrinks the marker to MATCH_MARKER_SCALE
                  of editor size. `transform-origin: center` keeps the marker
                  centered on the (x, y) position after scaling — without it,
                  the marker would visually drift because of the parent's
                  `translate(-50%, -50%)` centering. */}
              <div
                style={{
                  transform: `scale(${MATCH_MARKER_SCALE})`,
                  transformOrigin: 'center center',
                }}
              >
                <MatchPlayerMarker
                  mode={mode}
                  player={player}
                  slot={slotKey}
                  isGkSlot={slotKey === 'GK'}
                  isSubstitute={card.isSubstitute}
                  isHighlighted={highlightedPlayerIds?.has(card.playerId) ?? false}
                  snapshotFitness={card.fitnessFactor}
                  snapshotStarRating={card.starRating}
                  hideCondition={hideCondition}
                  onClick={
                    onPlayerClick ? () => onPlayerClick(card.playerId) : undefined
                  }
                />
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ============================================================================
// MatchPitch — top-level container
// ============================================================================

export function MatchPitch({
  homeTactics,
  awayTactics,
  homeRoster,
  awayRoster,
  activeSnapshot,
  mode = 'lineup',
  homeForfeit = false,
  awayForfeit = false,
  homeTeamName,
  awayTeamName,
  highlightedPlayerIds,
  onPlayerClick: onPlayerClickProp,
  hideCondition = false,
}: MatchPitchProps) {
  // The rail's player card lives in a provider that `MatchPage` sets up, i.e.
  // *inside* this tree — the pages that render `MatchPitch` sit above it and
  // cannot read that context. Resolving it here is what makes the markers
  // clickable at all; the prop stays as an override for callers that bring
  // their own handler.
  const playerCard = useRailCardOptional();
  const onPlayerClick = onPlayerClickProp ?? playerCard?.openPlayer;
  // Combined map for both player lookup (used by HalfPitch render) AND
  // buildCards display-name fallback. Snapshot playerIds may reference
  // either team, and we resolve display names against this single map.
  const rosterById = useMemo(() => {
    const map = new Map<number, Player>();
    for (const p of homeRoster) map.set(p.id, p);
    for (const p of awayRoster) map.set(p.id, p);
    return map;
  }, [homeRoster, awayRoster]);

  // When either team forfeits, the simulator never ran the match and
  // there are no SNAPSHOT events. Render an empty pitch + banner and
  // skip the dot-rendering entirely — even submitted `tactics.lineup`
  // was never actually played (the lineup may be a stale default
  // preset auto-copied by the scheduler, or a partial submission).
  const isForfeit = homeForfeit || awayForfeit;

  const homeCards = useMemo(
    () => buildCards(homeTactics, activeSnapshot?.h.ps ?? null, rosterById),
    [homeTactics, activeSnapshot, rosterById],
  );
  const awayCards = useMemo(
    () => buildCards(awayTactics, activeSnapshot?.a.ps ?? null, rosterById),
    [awayTactics, activeSnapshot, rosterById],
  );

  const homeLine = homeTactics?.defensiveLine ?? 'mid';
  const awayLine = awayTactics?.defensiveLine ?? 'mid';
  const homeWidth = homeTactics?.pitchWidth ?? 'balanced';
  const awayWidth = awayTactics?.pitchWidth ?? 'balanced';

  // The grid read replaces the pitch entirely — it is a map of duels, not
  // an overlay on players, so showing both at once would invite the reader
  // to read a number as a position on the pitch.
  if (mode === 'grid') {
    return (
      <div className="relative w-full aspect-video rounded-none overflow-hidden border border-white/5 bg-ink-750">
        {activeSnapshot ? (
          <PitchStatsOverlay
            snapshot={activeSnapshot}
            homeTeamName={homeTeamName}
            awayTeamName={awayTeamName}
          />
        ) : null}
      </div>
    );
  }
  return (
    <div className="relative w-full aspect-video rounded-none overflow-hidden border border-white/5 bg-ink-750">
          {/* Single SVG: pitch markings span the whole pitch. The viewBox is
              100 x 56.25 — the container's 16:9 ratio, NOT 100 x 100 — because
              `preserveAspectRatio="none"` stretches the box onto the element;
              with a square viewBox every circle rendered as a wide ellipse. */}
          <svg
            className="absolute inset-0 w-full h-full"
            viewBox="0 0 100 56.25"
            preserveAspectRatio="none"
          >
            {/* Outer rectangle */}
            <rect
              x="2"
              y="3.375"
              width="96"
              height="49.5"
              fill="none"
              stroke="rgba(0,228,121,0.18)"
              strokeWidth="0.3"
            />
            {/* Halfway line (vertical at x=50) */}
            <line
              x1="50"
              y1="3.375"
              x2="50"
              y2="52.875"
              stroke="rgba(0,228,121,0.18)"
              strokeWidth="0.3"
            />
            {/* Center circle */}
            <circle
              cx="50"
              cy="28.125"
              r="6"
              fill="none"
              stroke="rgba(0,228,121,0.18)"
              strokeWidth="0.3"
            />
            <circle cx="50" cy="28.125" r="0.4" fill="rgba(0,228,121,0.4)" />

            {/* Home penalty area (left goal) */}
            <path
              d="M 4 16.875 L 16 16.875 L 16 39.375 L 4 39.375"
              fill="none"
              stroke="rgba(0,228,121,0.18)"
              strokeWidth="0.3"
            />
            {/* Away penalty area (right goal) */}
            <path
              d="M 96 16.875 L 84 16.875 L 84 39.375 L 96 39.375"
              fill="none"
              stroke="rgba(0,228,121,0.18)"
              strokeWidth="0.3"
            />
            {/* Home goal area (small box) */}
            <path
              d="M 4 21.375 L 10 21.375 L 10 34.875 L 4 34.875"
              fill="none"
              stroke="rgba(0,228,121,0.12)"
              strokeWidth="0.3"
            />
            {/* Away goal area (small box) */}
            <path
              d="M 96 21.375 L 90 21.375 L 90 34.875 L 96 34.875"
              fill="none"
              stroke="rgba(0,228,121,0.12)"
              strokeWidth="0.3"
            />
          </svg>

          {/* Home half — LEFT, defends left goal */}
          <HalfPitch
            mode={mode}
            side="home"
            cards={homeCards}
            rosterById={rosterById}
            defensiveLine={homeLine}
            pitchWidth={homeWidth}
            highlightedPlayerIds={highlightedPlayerIds}
            onPlayerClick={onPlayerClick}
            hideCondition={hideCondition}
          />

          {/* Away half — RIGHT, defends right goal */}
          <HalfPitch
            mode={mode}
            side="away"
            cards={awayCards}
            rosterById={rosterById}
            defensiveLine={awayLine}
            pitchWidth={awayWidth}
            highlightedPlayerIds={highlightedPlayerIds}
            onPlayerClick={onPlayerClick}
            hideCondition={hideCondition}
          />

          {/* Forfeit chip — sits at the top of the pitch as a banner,
              NOT a full-pitch replacement. Player dots and pitch
              markings stay visible underneath; the chip just surfaces
              the result + reason so the reader doesn't mistake the
              rendered lineups for a real match. */}
          {isForfeit && (
            <ForfeitBanner
              homeForfeit={homeForfeit}
              awayForfeit={awayForfeit}
              homeTeamName={homeTeamName ?? 'Home'}
              awayTeamName={awayTeamName ?? 'Away'}
            />
          )}
    </div>
  );
}

// ============================================================================
// ForfeitBanner — top-strip overlay for forfeit matches.
//
// Players render normally underneath (the page surfaces the submitted
// lineups as "who would have played"). The banner is a thin top strip
// with the score + headline + reason — never covers the pitch.
// ============================================================================

interface ForfeitBannerProps {
  homeForfeit: boolean;
  awayForfeit: boolean;

  homeTeamName: string;
  awayTeamName: string;
}

function ForfeitBanner({
  homeForfeit,
  awayForfeit,
  homeTeamName,
  awayTeamName,
}: ForfeitBannerProps) {
  // Score rule lives in pitch-coords.ts so simulator + frontend can't drift.
  const { home: homeScore, away: awayScore } = forfeitScore(
    homeForfeit,
    awayForfeit,
  );

  const headline =
    homeForfeit && awayForfeit
      ? 'MUTUAL FORFEIT'
      : homeForfeit
        ? `${awayTeamName} wins by forfeit`
        : `${homeTeamName} wins by forfeit`;

  const reason =
    homeForfeit && awayForfeit
      ? 'Neither team fielded a legal roster.'
      : homeForfeit
        ? `${homeTeamName} failed to field a legal roster.`
        : `${awayTeamName} failed to field a legal roster.`;

  return (
    <div
      className="absolute top-3 left-1/2 -translate-x-1/2 z-30 pointer-events-none"
      data-testid="forfeit-banner"
      role="status"
    >
      <div className="flex items-center gap-3 px-4 py-2 rounded-full bg-error/15 border border-error/40 backdrop-blur-sm">
        <span className="font-label text-kicker tracking-[0.3em] uppercase text-error/90">
          Forfeit
        </span>
        <span className="font-headline font-black text-sm text-on-surface tabular-nums">
          {homeScore} – {awayScore}
        </span>
        <span className="font-headline font-bold text-kicker uppercase tracking-wider text-on-surface whitespace-nowrap">
          {headline}
        </span>
      </div>
      <p className="mt-1 text-center font-label text-kicker tracking-widest uppercase text-outline">
        {reason}
      </p>
    </div>
  );
}

