/**
 * PitchStatsOverlay.tsx — the "阵容评级" read as a dominance heat map.
 *
 * Shared by the live view (`MatchLiveView`) and the match report
 * (`TacticalMatchDetail`) through `MatchPitch mode="grid"`.
 *
 *   ● 主队  进攻方向 →     主队压制 ▬▬▬▬ 客队压制     ← 进攻方向  客队 ●
 *   ┌──────────────┬──────────────┬──────────────┐
 *   │ 防守 vs 进攻  │ 控球 vs 控球  │ 进攻 vs 防守  │   ← top band =
 *   │     63%  ›››  │     59%   ››  │     59%   ››  │     home's left
 *   │   8.8 : 5.2  │   8.2 : 5.8  │  10.2 : 7.2  │
 *   ├──────────────┼──────────────┼──────────────┤
 *   │            … centre band, bottom band …     │
 *   └──────────────┴──────────────┴──────────────┘
 *
 * The previous version split every zone into two solid panes at the
 * share. Colour area was always close to half-and-half, so 51/49 and
 * 63/37 looked alike and the eye had nothing to latch on to. Now each
 * zone carries ONE colour — the side that holds it — and the *depth* of
 * that colour is the size of the edge (`zoneDominance`): a near-even zone
 * is almost clear, a lopsided one glows. Only the winner's percentage is
 * printed; the raw ratings are a team-coloured footnote.
 *
 * Context the old map lacked is added back sparingly: a header with both
 * team names and their attacking directions (the colour legend sits
 * between them), faint pitch markings drawn *over* the low-opacity tints,
 * a corner caption naming the duel (防守 vs 进攻), push chevrons, and a
 * dashed outline on the two key zones (`keyZones`).
 *
 * Detail is shed by the pitch's own width (container queries), not the
 * viewport: the pitch can sit in a narrow column on a wide screen.
 * `pitch-duels.ts` owns the geometry and the mirroring.
 */

"use client";

import type { CSSProperties } from "react";
import { useTranslations } from "next-intl";
import type { MatchSnapshot } from "./match-pitch-data";
import {
  buildDuels,
  keyZones,
  zoneDominance,
  type DuelPhase,
  type DuelZone,
} from "./pitch-duels";

interface PitchStatsOverlayProps {
  snapshot: MatchSnapshot;
  homeTeamName?: string;
  awayTeamName?: string;
}

const HOME = "var(--color-primary)";
const AWAY = "var(--color-secondary)";
/** Brighter ink for numbers sitting on a tint of the same hue. */
const HOME_INK = "color-mix(in srgb, var(--color-primary) 55%, white)";
const AWAY_INK = "color-mix(in srgb, var(--color-secondary) 80%, white)";
const EVEN_INK = "rgba(230, 239, 233, 0.85)";

const PHASE_KEY: Record<DuelPhase, "atk" | "poss" | "def"> = {
  atk: "atk",
  pos: "poss",
  def: "def",
};

export function PitchStatsOverlay({
  snapshot,
  homeTeamName,
  awayTeamName,
}: PitchStatsOverlayProps) {
  const t = useTranslations("matches.live");
  const zones = buildDuels(snapshot);
  const { best, worst } = keyZones(zones);
  const home = homeTeamName ?? t("home");
  const away = awayTeamName ?? t("away");

  return (
    <div
      className="absolute inset-0 grid grid-cols-3 grid-rows-3 gap-[3px] p-[3px]"
      data-testid="pitch-stats-grid"
    >
      {zones.map((zone) => (
        <ZoneCell
          key={`${zone.column}-${zone.row}`}
          zone={zone}
          homeTeamName={home}
          awayTeamName={away}
          highlight={zone === best ? "best" : zone === worst ? "worst" : null}
        />
      ))}
    </div>
  );
}

// ============================================================================
// ZoneCell — one zone tinted by whoever holds it
// ============================================================================

function ZoneCell({
  zone,
  homeTeamName,
  awayTeamName,
  highlight,
}: {
  zone: DuelZone;
  homeTeamName: string;
  awayTeamName: string;
  highlight: "best" | "worst" | null;
}) {
  const tZone = useTranslations("matches.zone");
  const dom = zoneDominance(zone);
  const color = dom.side === "home" ? HOME : dom.side === "away" ? AWAY : null;
  const ink = dom.side === "home" ? HOME_INK : dom.side === "away" ? AWAY_INK : EVEN_INK;
  // Tint on the cell itself (no opacity layer) so the cell does not open a
  // stacking context and the markings SVG can sit between tint and text.
  const style: CSSProperties = color
    ? { background: `color-mix(in srgb, ${color} ${Math.round((0.07 + 0.43 * dom.strength) * 100)}%, transparent)` }
    : {};
  const highlightInk = highlight === "best" ? HOME_INK : AWAY_INK;
  const homePhase = tZone(PHASE_KEY[zone.homePhase]);
  const awayPhase = tZone(PHASE_KEY[zone.awayPhase]);

  return (
    <div
      className="relative rounded-md"
      style={style}
      data-testid={`duel-${zone.column}-${zone.row}`}
      data-side={dom.side ?? "even"}
      title={`${homeTeamName} ${homePhase} ${zone.home.toFixed(1)} · ${awayTeamName} ${awayPhase} ${zone.away.toFixed(1)}`}
    >
      <span className="absolute left-2 top-1.5 z-20 hidden text-[10px] leading-none text-white/40 @lg:block">
        {homePhase} {tZone("versus")} {awayPhase}
      </span>

      {highlight && (
        <>
          <span
            aria-hidden
            className="absolute inset-1 z-20 rounded border-2 border-dashed"
            style={{ borderColor: highlightInk }}
          />
          <span
            className="absolute right-1.5 top-1.5 z-20 hidden rounded-full px-2 py-0.5 text-[10px] font-bold leading-none text-[#07130c] @md:inline-flex"
            style={{ background: highlightInk }}
          >
            {tZone(highlight === "best" ? "bestZone" : "worstZone")}
          </span>
        </>
      )}

      {dom.side && (
        <Chevrons
          count={dom.chevrons}
          direction={dom.side === "home" ? "right" : "left"}
          color={ink}
        />
      )}

      <div className="relative z-20 flex h-full flex-col items-center justify-center gap-1">
        <span
          className="font-headline text-lg font-black leading-none tabular-nums [text-shadow:0_1px_3px_rgba(0,0,0,0.35)] @md:text-2xl @xl:text-3xl"
          style={{ color: ink }}
        >
          {dom.side ? `${dom.pct}%` : tZone("even")}
        </span>
        <span className="text-[10px] font-semibold leading-none tabular-nums @md:text-label">
          <span style={{ color: HOME }}>{zone.home.toFixed(1)}</span>
          <span className="text-white/35"> : </span>
          <span style={{ color: AWAY }}>{zone.away.toFixed(1)}</span>
        </span>
      </div>
    </div>
  );
}

/** Push arrows on the edge the holder attacks toward; more arrows, bigger edge. */
function Chevrons({
  count,
  direction,
  color,
}: {
  count: number;
  direction: "left" | "right";
  color: string;
}) {
  const right = direction === "right";
  return (
    <span
      aria-hidden
      className={`absolute top-1/2 z-20 hidden -translate-y-1/2 gap-0.5 @sm:flex ${
        right ? "right-2" : "left-2 flex-row-reverse"
      }`}
    >
      {Array.from({ length: count }, (_, i) => (
        <svg
          key={i}
          viewBox="0 0 8 12"
          className="h-3 w-2"
          style={{ opacity: 0.45 + 0.2 * i, transform: right ? undefined : "scaleX(-1)" }}
        >
          <path
            d="M2 1.5 L6 6 L2 10.5"
            fill="none"
            stroke={color}
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ))}
    </span>
  );
}
