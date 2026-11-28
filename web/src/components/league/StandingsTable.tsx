"use client";

import { useTranslations } from "next-intl";
import { clsx } from "clsx";
import { useRouter } from "next/navigation";
import type { Standing } from "@/lib/api";
import type { LeagueZone, LeagueZoneModel } from "@/lib/league-zones";
import { zoneForPosition, zonesPresent } from "@/lib/league-zones";
import { clubHref } from "@/lib/team-view";
import { useGameStore } from "@/stores/gameStore";
import { FormChipStrip, type FormResult } from "@/components/match/FormChipStrip";

interface StandingsTableProps {
  standings: Standing[];
  userTeamId?: string;
  locale?: string;
  /**
   * Where the promotion / relegation cut-offs sit for THIS league. Without
   * it the table falls back to the default 16-team shape, which is a guess —
   * every real caller passes it.
   */
  zones?: LeagueZoneModel | null;
}


/**
 * Rank badge per zone. A club outside every zone gets no badge at all — the
 * badge is the zone marker, so printing one for "9th, nothing happens" would
 * mean colouring a shape for the absence of news.
 */
const ZONE_BADGE: Record<LeagueZone, string> = {
  promote: "bg-primary text-on-primary",
  promotePlayoff:
    "bg-primary/20 text-primary ring-1 ring-inset ring-primary/40",
  relPlayoff:
    "bg-signal-gold/25 text-signal-gold ring-1 ring-inset ring-signal-gold/40",
  rel: "bg-error-dim text-white",
};

const ZONE_SWATCH: Record<LeagueZone, string> = {
  promote: "bg-primary",
  promotePlayoff: "bg-primary/30 ring-1 ring-inset ring-primary/50",
  relPlayoff: "bg-signal-gold/40 ring-1 ring-inset ring-signal-gold/50",
  rel: "bg-error-dim",
};

const ZONE_LABEL_KEYS: Record<LeagueZone, string> = {
  promote: "league.standings.promote",
  promotePlayoff: "league.standings.promotePlayoff",
  relPlayoff: "league.standings.relPlayoff",
  rel: "league.standings.rel",
};

export default function StandingsTable({
  standings,
  userTeamId,
  locale = "en",
  zones = null,
}: StandingsTableProps) {
  const t = useTranslations();
  const router = useRouter();
  const { viewTeamId, setViewTeam } = useGameStore();

  const handleTeamClick = (clickedTeamId: string) => {
    setViewTeam(clickedTeamId);
    router.push(clubHref(locale, clickedTeamId));
  };

  const isCurrentViewTeam = (teamId: string) => {
    return viewTeamId ? viewTeamId === teamId : teamId === userTeamId;
  };

  // Only advertise the zones this league actually has: 晋级 means nothing in
  // the top flight, and 降级 means nothing in the bottom tier.
  const legendZones = zonesPresent(zones, standings.length);

  return (
    <div className="glass-panel rounded-2xl overflow-hidden flex flex-col">
      <div className="px-5 pt-5 pb-4">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <h3 className="font-headline text-sm font-black tracking-tight text-on-surface">
            {t("league.standings.title")}
          </h3>

          <div className="flex items-center gap-3 flex-wrap">
            {legendZones.map((zone) => (
              <ZoneLegend
                key={zone}
                zone={zone}
                label={t(ZONE_LABEL_KEYS[zone])}
              />
            ))}
          </div>
        </div>
      </div>

      {/* No scroll container of any kind. `overflow-x-auto` alone still makes
          the element a scroll container — and a scroll container shows a
          vertical rail — so the panel grew a scrollbar nobody asked for. The
          table is 16 rows on 11 columns and always fits the panel it lives in,
          so it is allowed to size itself and scroll with the page instead. */}
      <div>
        <table className="w-full text-left">
          {/* No `sticky` header: the table is 16 rows and the PAGE scrolls, so a
              pinned header only managed to swallow the first club underneath
              itself the moment the page moved. */}
          <thead>
            <tr className="font-label text-kicker font-black uppercase tracking-[0.2em] text-on-surface-variant/70 border-b border-white/5">
              {/* Fixed widths on the numeric columns left the club cell to
                  swallow every spare pixel, which read as a chasm between a
                  name and its record. They size to content now and share the
                  slack instead. */}
              <th className="pb-2 pl-3 pr-1 w-11">#</th>
              <th className="pb-2 pr-4">{t("league.standings.club")}</th>
              <th className="pb-2 px-2 text-center whitespace-nowrap">{t("league.standings.pl")}</th>
              <th className="pb-2 px-2 text-center whitespace-nowrap">{t("league.standings.w")}</th>
              <th className="pb-2 px-2 text-center whitespace-nowrap">{t("league.standings.d")}</th>
              <th className="pb-2 px-2 text-center whitespace-nowrap">{t("league.standings.l")}</th>
              <th className="pb-2 px-2 text-center whitespace-nowrap">{t("league.standings.gf")}</th>
              <th className="pb-2 px-2 text-center whitespace-nowrap">{t("league.standings.ga")}</th>
              <th className="pb-2 px-2 text-center whitespace-nowrap">{t("league.standings.gd")}</th>
              <th className="pb-2 px-2 text-center font-black text-on-surface">
                {t("league.standings.pts")}
              </th>
              <th className="pb-2 pl-3 pr-1 text-center hidden xl:table-cell whitespace-nowrap">
                {t("league.standings.form")}
              </th>
            </tr>
          </thead>
          <tbody className="text-xs">
            {standings.map((row) => {
              const zone = zoneForPosition(
                row.position,
                zones,
                standings.length,
              );
              const isUserTeam = row.teamId === userTeamId;
              const isViewingTeam = isCurrentViewTeam(row.teamId);

              // The API sends the newest match first (`recentMatches[0]` is
              // "last match"). The strip reads left to right like a fixture
              // list — oldest on the left, most recent on the right — so take
              // the newest five and flip them.
              const recent = (row.recentMatches ?? []).slice(0, 5).reverse();

              const formResults: FormResult[] = recent.map((m) =>
                m.result === "W" || m.result === "D" || m.result === "L"
                  ? m.result
                  : "pending",
              );

              // Each chip links to its match and carries the fixture as a
              // hover card: the result alone says who won, not against whom,
              // and the strip has no room for names.
              const formLinks = recent.map((m) =>
                m.matchId
                  ? {
                      href: `/${locale}/matches/${m.matchId}`,
                      fixture: m.isHome
                        ? `${row.teamName} ${m.homeScore} - ${m.awayScore} ${m.opponentName}`
                        : `${m.opponentName} ${m.homeScore} - ${m.awayScore} ${row.teamName}`,
                      date: formatMatchDate(m.scheduledAt),
                    }
                  : null,
              );

              return (
                <tr
                  key={row.teamId}
                  className={clsx(
                    "border-b border-white/5 transition-colors",
                    isViewingTeam && "bg-primary/10",
                    isUserTeam && !isViewingTeam && "bg-primary/5",
                  )}
                >
                  {/* Position, as a zone-coloured badge: the rank itself
                      carries the promotion / relegation information, so the
                      row needs no separate rail or arrow. */}
                  <td className="py-[5px] pl-3 pr-1 hidden xl:table-cell">
                    <RankBadge position={row.position} zone={zone} />
                  </td>

                  {/* Club */}
                  <td className="py-[5px] pr-3">
                    <div className="flex items-center gap-2">
                      <span
                        className={clsx(
                          "font-bold cursor-pointer hover:text-primary transition-colors truncate",
                          isViewingTeam
                            ? "text-primary"
                            : isUserTeam
                              ? "text-primary/80"
                              : "text-on-surface",
                        )}
                        onClick={() => handleTeamClick(row.teamId)}
                      >
                        {row.teamName || `Club ${row.teamId.slice(0, 6)}`}
                      </span>
                      {isViewingTeam && !isUserTeam && (
                        <span className="font-label text-kicker font-black uppercase tracking-widest px-1.5 py-0.5 bg-primary/20 text-primary rounded shrink-0">
                          {t("league.viewing")}
                        </span>
                      )}
                    </div>
                  </td>

                  <td className="py-[5px] px-2 text-center whitespace-nowrap font-headline text-on-surface-variant">
                    {row.played}
                  </td>

                  <td className="py-[5px] px-2 text-center whitespace-nowrap">{row.wins}</td>

                  <td className="py-[5px] px-2 text-center whitespace-nowrap">{row.draws}</td>

                  <td className="py-[5px] px-2 text-center whitespace-nowrap">{row.losses}</td>

                  <td className="py-[5px] px-2 text-center whitespace-nowrap tabular-nums">
                    {row.goalsFor}
                  </td>

                  <td className="py-[5px] px-2 text-center whitespace-nowrap tabular-nums">
                    {row.goalsAgainst}
                  </td>

                  <td className="py-[5px] px-2 text-center whitespace-nowrap font-headline">
                    <span
                      className={clsx(
                        row.goalDifference > 0 && "text-primary",
                        row.goalDifference < 0 && "text-error",
                        row.goalDifference === 0 && "text-on-surface-variant",
                      )}
                    >
                      {row.goalDifference > 0 ? "+" : ""}
                      {row.goalDifference}
                    </span>
                  </td>

                  <td className="py-[5px] px-2 text-center whitespace-nowrap font-headline font-black text-primary">
                    {row.points}
                  </td>

                  <td className="py-[5px] pl-3 pr-1">
                    {formResults.length > 0 ? (
                      <FormChipStrip
                        results={formResults}
                        highlightLatest={false}
                        variant="glyph"
                        size="sm"
                        links={formLinks}
                      />
                    ) : (
                      <span className="text-on-surface-variant text-xs">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function formatMatchDate(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())}`;
}

function RankBadge({
  position,
  zone,
}: {
  position: number;
  zone: LeagueZone | null;
}) {
  // No zone, no badge: an unmarked rank is not a state, it is the absence of
  // one, and a grey badge for it would compete with the four that mean
  // something.
  if (!zone) {
    return (
      <span className="inline-flex h-5 w-5 items-center justify-center font-headline text-[11px] font-black tabular-nums text-on-surface-variant/70">
        {position}
      </span>
    );
  }

  return (
    <span
      className={clsx(
        "relative inline-flex h-5 w-5 items-center justify-center overflow-hidden rounded-[5px]",
        "font-headline text-[11px] font-black tabular-nums",
        ZONE_BADGE[zone],
      )}
    >
      {/* The leader's badge carries the diagonal cut from the reference:
          same zone colour, but it also says "this is the top of the table",
          which a promotion colour alone does not. */}
      {position === 1 && (
        <span
          aria-hidden
          className="absolute inset-0"
          style={{
            background:
              "linear-gradient(135deg, rgba(255,255,255,0.30) 0%, rgba(255,255,255,0.30) 46%, transparent 46%)",
          }}
        />
      )}
      <span className="relative">{position}</span>
    </span>
  );
}

function ZoneLegend({
  zone,
  label,
}: {
  zone: LeagueZone;
  label: string;
}) {
  return (
    <div className="flex items-center gap-1.5">
      <span
        className={clsx("inline-flex h-3 w-3 rounded-sm", ZONE_SWATCH[zone])}
        aria-hidden
      />
      <span className="font-label text-kicker font-black uppercase tracking-[0.16em] text-on-surface-variant">
        {label}
      </span>
    </div>
  );
}
