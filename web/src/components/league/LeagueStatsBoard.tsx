"use client";

import { AppIcon } from "@/components/icons/AppIcon";
import { clsx } from "clsx";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";
import type { MaterialIconName } from "@/components/icons/AppIcon";
import type {
  LeagueAttendanceRecord,
  LeagueBoardEntry,
  LeagueBoardMetric,
  LeagueCardEntry,
  LeagueGoalRecord,
  LeagueRecordMatch,
  LeagueStats,
  LeagueTeamStatsRow,
} from "@/lib/api";

interface LeagueStatsBoardProps {
  stats: LeagueStats;
  locale: string;
  leagueId: number | string;
  /** Rows belonging to the viewer's club get a tint — they are the reason to look. */
  userTeamId?: number | null;
}

/**
 * The league's season in numbers: four leaderboards, one club table, the
 * record book.
 *
 * Everything here is a season slice, never an all-time one — the header
 * season selector decides which slice, and every block reads the same
 * `stats.season`, so the panels can never disagree about which season it is.
 */
export default function LeagueStatsBoard({
  stats,
  locale,
  leagueId,
  userTeamId,
}: LeagueStatsBoardProps) {
  const t = useTranslations("league.stats");

  const boards: {
    key: LeagueBoardMetric;
    icon: MaterialIconName;
    title: string;
    rows: (LeagueBoardEntry | LeagueCardEntry)[];
  }[] = [
    {
      key: "goals",
      icon: "sports_soccer",
      title: t("boards.goals"),
      rows: stats.leaderboards.goals,
    },
    {
      key: "assists",
      icon: "sports_handshake",
      title: t("boards.assists"),
      rows: stats.leaderboards.assists,
    },
    {
      key: "saves",
      icon: "back_hand",
      title: t("boards.saves"),
      rows: stats.leaderboards.saves,
    },
    {
      key: "tackles",
      icon: "sports_boot",
      title: t("boards.tackles"),
      rows: stats.leaderboards.tackles,
    },
  ];

  const empty =
    stats.teams.length === 0 &&
    boards.every((board) => board.rows.length === 0);

  if (empty) {
    return (
      <div className="glass-panel rounded-2xl flex items-center justify-center border border-white/5 py-16">
        <div className="text-center max-w-sm">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-primary/10 border border-primary/20 mb-4">
            <AppIcon name="analytics" className="text-4xl text-primary" />
          </div>
          <p className="font-headline text-sm font-black text-on-surface mb-1">
            {t("empty.title")}
          </p>
          <p className="font-body text-xs text-on-surface-variant">
            {t("empty.desc")}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {boards.map((board) => (
          <LeaderboardCard
            key={board.key}
            icon={board.icon}
            title={board.title}
            rows={board.rows}
            isCards={board.key === "cards"}
            userTeamId={userTeamId}
            locale={locale}
            leagueId={leagueId}
            metric={board.key}
          />
        ))}
      </div>

      <ClubTable rows={stats.teams} userTeamId={userTeamId} locale={locale} />

      <section className="space-y-3">
        <SectionHeading icon="military_tech" title={t("records.title")} />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <RecordTile
            icon="trending_up"
            label={t("records.biggestWin")}
            match={stats.records.biggestWin}
            locale={locale}
          />
          <RecordTile
            icon="sports_soccer"
            label={t("records.mostGoals")}
            match={stats.records.mostGoals}
            locale={locale}
          />
          <GoalTile
            icon="bolt"
            label={t("records.fastestGoal")}
            goal={stats.records.fastestGoal}
            locale={locale}
          />
          <GoalTile
            icon="schedule"
            label={t("records.latestGoal")}
            goal={stats.records.latestGoal}
            locale={locale}
          />
          <AttendanceTile
            label={t("records.topAttendance")}
            record={stats.records.topAttendance}
            locale={locale}
          />
        </div>
      </section>
    </div>
  );
}

function SectionHeading({
  icon,
  title,
}: {
  icon: MaterialIconName;
  title: string;
}) {
  return (
    <div className="flex items-center gap-2">
      <AppIcon name={icon} className="text-base text-primary" />
      <h2 className="font-label text-[10px] font-black uppercase tracking-[0.25em] text-on-surface">
        {title}
      </h2>
    </div>
  );
}

function LeaderboardCard({
  icon,
  title,
  rows,
  isCards,
  userTeamId,
  locale,
  leagueId,
  metric,
}: {
  icon: MaterialIconName;
  title: string;
  rows: (LeagueBoardEntry | LeagueCardEntry)[];
  isCards: boolean;
  userTeamId?: number | null;
  locale: string;
  leagueId: number | string;
  metric: LeagueBoardMetric;
}) {
  const t = useTranslations("league.stats");

  return (
    <div className="glass-panel rounded-2xl border border-white/5 overflow-hidden">
      <header className="flex items-center gap-2 px-4 py-2.5 border-b border-white/5">
        <AppIcon name={icon} className="text-base text-primary" />
        <h3 className="font-label text-[10px] font-black uppercase tracking-[0.2em] text-on-surface">
          {title}
        </h3>
        {/* Ten rows is what fits a card; the rest of the league is one click
            away rather than a taller panel that breaks the grid. */}
        <Link
          href={`/${locale}/league/${leagueId}/stats/${metric}`}
          className="ml-auto inline-flex items-center gap-0.5 font-label text-[9px] font-black uppercase tracking-[0.12em] text-on-surface-variant/70 hover:text-primary transition-colors"
        >
          {t("boards.viewAll")}
          <AppIcon name="chevron_right" className="text-sm" />
        </Link>
      </header>

      {rows.length === 0 ? (
        <p className="px-4 py-6 text-center font-body text-[11px] text-on-surface-variant/70">
          {t("boards.empty")}
        </p>
      ) : (
        <ol>
          {rows.map((row, index) => {
            const mine = !!userTeamId && row.teamId === userTeamId;
            return (
              <li
                key={row.playerId}
                className={clsx(
                  "grid grid-cols-[16px_1fr_auto] items-center gap-2 px-3 py-[7px] border-t border-white/[0.04] first:border-t-0",
                  mine && "bg-primary/[0.07]",
                )}
              >
                <span className="font-label text-[10px] tabular-nums text-on-surface-variant/50">
                  {index + 1}
                </span>
                <span className="min-w-0">
                  {row.isReleased ? (
                    <span className="block truncate font-body text-xs font-semibold text-on-surface-variant">
                      {row.name}
                    </span>
                  ) : (
                    <Link
                      href={`/${locale}/players/${row.playerId}`}
                      className="block truncate font-body text-xs font-semibold text-on-surface hover:text-primary transition-colors"
                    >
                      {row.name}
                    </Link>
                  )}
                  {row.teamName && (
                    <span className="block truncate font-label text-[10px] text-on-surface-variant/70">
                      {row.teamId ? (
                        <Link
                          href={`/${locale}/teams/${row.teamId}`}
                          className="hover:text-primary transition-colors"
                        >
                          {row.teamName}
                        </Link>
                      ) : (
                        row.teamName
                      )}
                    </span>
                  )}
                </span>
                {isCards ? (
                  <CardTally row={row as LeagueCardEntry} />
                ) : (
                  <span className="font-headline text-sm font-black tabular-nums text-on-surface">
                    {(row as LeagueBoardEntry).value}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

function CardTally({ row }: { row: LeagueCardEntry }) {
  const t = useTranslations("league.stats");

  return (
    <span className="flex items-center gap-1 font-label text-[10px] font-black tabular-nums">
      <span
        className="inline-flex h-4 min-w-4 items-center justify-center rounded bg-tertiary/15 px-1 text-tertiary"
        title={t("cards.yellow")}
      >
        {row.yellow}
      </span>
      <span
        className="inline-flex h-4 min-w-4 items-center justify-center rounded bg-error/15 px-1 text-error"
        title={t("cards.red")}
      >
        {row.red}
      </span>
    </span>
  );
}

function ClubTable({
  rows,
  userTeamId,
  locale,
}: {
  rows: LeagueTeamStatsRow[];
  userTeamId?: number | null;
  locale: string;
}) {
  const t = useTranslations("league.stats");

  // The server already orders by goals, so opening the page costs no sort.
  // Every header is a toggle: first click sorts descending (the interesting
  // end for a stat), second flips it.
  const [sort, setSort] = useState<{ key: ClubSortKey; desc: boolean }>({
    key: "goalsFor",
    desc: true,
  });

  if (rows.length === 0) {
    return (
      <section className="space-y-3">
        <SectionHeading icon="groups" title={t("teams.title")} />
        <div className="glass-panel rounded-2xl border border-white/5 px-4 py-8 text-center font-body text-xs text-on-surface-variant/70">
          {t("teams.empty")}
        </div>
      </section>
    );
  }

  const columns: ClubColumn[] = [
    {
      key: "played",
      label: t("teams.columns.played"),
      format: (row) => String(row.played),
      value: (row) => row.played,
    },
    {
      key: "goalsFor",
      label: t("teams.columns.goalsFor"),
      format: (row) => String(row.goalsFor),
      value: (row) => row.goalsFor,
      strong: true,
    },
    {
      key: "goalsAgainst",
      label: t("teams.columns.goalsAgainst"),
      format: (row) => String(row.goalsAgainst),
      value: (row) => row.goalsAgainst,
    },
    {
      key: "assists",
      label: t("teams.columns.assists"),
      format: (row) => String(row.assists),
      value: (row) => row.assists,
    },
    {
      key: "tackles",
      label: t("teams.columns.tackles"),
      format: (row) => String(row.tackles),
      value: (row) => row.tackles,
    },
    {
      key: "possession",
      label: t("teams.columns.possession"),
      format: (row) => percent(row.possession),
      value: (row) => row.possession,
    },
    {
      key: "shots",
      label: t("teams.columns.shots"),
      format: (row) => oneDecimal(row.shots),
      value: (row) => row.shots,
    },
    {
      key: "conversion",
      label: t("teams.columns.conversion"),
      format: (row) => percent(row.conversion),
      value: (row) => row.conversion,
    },
  ];

  const sorted = sortClubRows(rows, sort, locale);

  function toggle(key: ClubSortKey) {
    setSort((current) =>
      current.key === key
        ? { key, desc: !current.desc }
        : { key, desc: true },
    );
  }

  return (
    <section className="space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <SectionHeading icon="groups" title={t("teams.title")} />
        <span className="font-label text-[10px] uppercase tracking-[0.15em] text-on-surface-variant/50">
          {t("teams.caption")}
        </span>
      </div>

      <div className="glass-panel rounded-2xl border border-white/5 overflow-x-auto">
        <table className="w-full min-w-[760px] text-xs">
          <thead>
            <tr className="border-b border-white/5">
              <th
                aria-sort={
                  sort.key === "name"
                    ? sort.desc
                      ? "descending"
                      : "ascending"
                    : "none"
                }
                className="px-4 py-2 text-left font-label text-[10px] font-black uppercase tracking-[0.15em] text-on-surface-variant/60"
              >
                <SortButton
                  label={t("teams.columns.team")}
                  active={sort.key === "name"}
                  desc={sort.desc}
                  onClick={() => toggle("name")}
                  srLabel={t("teams.sortBy", { column: t("teams.columns.team") })}
                />
              </th>
              {columns.map((column) => (
                <th
                  key={column.key}
                  aria-sort={
                    sort.key === column.key
                      ? sort.desc
                        ? "descending"
                        : "ascending"
                      : "none"
                  }
                  className="px-2 py-2 text-right font-label text-[10px] font-black uppercase tracking-[0.15em] text-on-surface-variant/60"
                >
                  <SortButton
                    label={column.label}
                    active={sort.key === column.key}
                    desc={sort.desc}
                    onClick={() => toggle(column.key)}
                    srLabel={t("teams.sortBy", { column: column.label })}
                    align="end"
                  />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((row) => (
              <tr
                key={row.teamId}
                className={clsx(
                  "border-t border-white/[0.04]",
                  row.teamId === userTeamId && "bg-primary/[0.07]",
                )}
              >
                <td className="px-4 py-[7px] font-body font-semibold text-on-surface">
                  <Link
                    href={`/${locale}/teams/${row.teamId}`}
                    className="hover:text-primary transition-colors"
                  >
                    {row.name}
                  </Link>
                </td>
                {columns.map((column) => (
                  <td
                    key={column.key}
                    className={clsx(
                      "px-2 py-[7px] text-right tabular-nums",
                      column.strong
                        ? "font-body text-on-surface"
                        : "font-label text-on-surface-variant",
                    )}
                  >
                    {column.format(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** One numeric column of the club table: how to show it, how to rank it. */
type ClubColumn = {
  key: ClubSortKey;
  label: string;
  format: (row: LeagueTeamStatsRow) => string;
  value: (row: LeagueTeamStatsRow) => number | null;
  strong?: boolean;
};

type ClubSortKey =
  | "name"
  | "played"
  | "goalsFor"
  | "goalsAgainst"
  | "assists"
  | "tackles"
  | "possession"
  | "shots"
  | "conversion";

/**
 * Sort the club table, keeping empty cells at the bottom either way.
 *
 * A club that has not taken a shot has no conversion, and ranking it as 0%
 * would put it next to the wasteful clubs. `null` therefore never wins a
 * comparison; two nulls fall back to the team name so the order is stable.
 */
function sortClubRows(
  rows: LeagueTeamStatsRow[],
  sort: { key: ClubSortKey; desc: boolean },
  locale: string,
): LeagueTeamStatsRow[] {
  const direction = sort.desc ? -1 : 1;

  return [...rows].sort((a, b) => {
    if (sort.key === "name") return a.name.localeCompare(b.name, locale) * direction;

    const column = CLUB_SORT_ACCESSORS[sort.key];
    const left = column(a);
    const right = column(b);

    if (left === null && right === null) return a.name.localeCompare(b.name, locale);
    if (left === null) return 1;
    if (right === null) return -1;
    if (left === right) return a.name.localeCompare(b.name, locale);
    return (left - right) * direction;
  });
}

const CLUB_SORT_ACCESSORS: Record<
  Exclude<ClubSortKey, "name">,
  (row: LeagueTeamStatsRow) => number | null
> = {
  played: (row) => row.played,
  goalsFor: (row) => row.goalsFor,
  goalsAgainst: (row) => row.goalsAgainst,
  assists: (row) => row.assists,
  tackles: (row) => row.tackles,
  possession: (row) => row.possession,
  shots: (row) => row.shots,
  conversion: (row) => row.conversion,
};

/** A table header that sorts, with the arrow living in the label. */
function SortButton({
  label,
  active,
  desc,
  onClick,
  srLabel,
  align = "start",
}: {
  label: string;
  active: boolean;
  desc: boolean;
  onClick: () => void;
  srLabel: string;
  align?: "start" | "end";
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={clsx(
        "inline-flex w-full items-center gap-1 uppercase transition-colors hover:text-on-surface",
        align === "end" ? "justify-end" : "justify-start",
        active ? "text-primary" : "text-on-surface-variant/60",
      )}
    >
      <span aria-hidden>{label}</span>
      <span className="sr-only">{srLabel}</span>
      <AppIcon
        name={active ? (desc ? "south" : "north") : "swap_vert"}
        className={clsx("text-[12px]", !active && "opacity-40")}
        aria-hidden
      />
    </button>
  );
}

function RecordTile({
  icon,
  label,
  match,
  locale,
}: {
  icon: MaterialIconName;
  label: string;
  match: LeagueRecordMatch | null;
  locale: string;
}) {
  const t = useTranslations("league.stats");

  return (
    <div className="rounded-xl border border-white/5 bg-white/[0.02] px-4 py-3">
      <TileLabel icon={icon} label={label} />
      {match ? (
        <>
          <p className="mt-1.5 font-headline text-xl font-black tabular-nums text-on-surface leading-none">
            {match.homeScore}–{match.awayScore}
          </p>
          <Link
            href={`/${locale}/matches/${match.matchId}`}
            className="mt-1 block truncate font-label text-[10px] text-on-surface-variant hover:text-primary transition-colors"
          >
            {match.homeTeamName} · {match.awayTeamName}
          </Link>
        </>
      ) : (
        <p className="mt-1.5 font-body text-[11px] text-on-surface-variant/60">
          {t("records.empty")}
        </p>
      )}
    </div>
  );
}

function GoalTile({
  icon,
  label,
  goal,
  locale,
}: {
  icon: MaterialIconName;
  label: string;
  goal: LeagueGoalRecord | null;
  locale: string;
}) {
  const t = useTranslations("league.stats");

  return (
    <div className="rounded-xl border border-white/5 bg-white/[0.02] px-4 py-3">
      <TileLabel icon={icon} label={label} />
      {goal ? (
        <>
          <p className="mt-1.5 font-headline text-xl font-black tabular-nums text-on-surface leading-none">
            {t("records.minute", { minute: goal.minute })}
          </p>
          <Link
            href={`/${locale}/matches/${goal.matchId}`}
            className="mt-1 block truncate font-label text-[10px] text-on-surface-variant hover:text-primary transition-colors"
          >
            {goal.playerName}
          </Link>
        </>
      ) : (
        <p className="mt-1.5 font-body text-[11px] text-on-surface-variant/60">
          {t("records.empty")}
        </p>
      )}
    </div>
  );
}

function AttendanceTile({
  label,
  record,
  locale,
}: {
  label: string;
  record: LeagueAttendanceRecord | null;
  locale: string;
}) {
  const t = useTranslations("league.stats");

  return (
    <div className="rounded-xl border border-white/5 bg-white/[0.02] px-4 py-3">
      <TileLabel icon="stadium" label={label} />
      {record ? (
        <>
          <p className="mt-1.5 font-headline text-xl font-black tabular-nums text-on-surface leading-none">
            {record.attendance.toLocaleString()}
          </p>
          <Link
            href={`/${locale}/matches/${record.matchId}`}
            className="mt-1 block truncate font-label text-[10px] text-on-surface-variant hover:text-primary transition-colors"
          >
            {record.homeTeamName} · {record.awayTeamName}
          </Link>
        </>
      ) : (
        <p className="mt-1.5 font-body text-[11px] text-on-surface-variant/60">
          {t("records.empty")}
        </p>
      )}
    </div>
  );
}

function TileLabel({ icon, label }: { icon: MaterialIconName; label: string }) {
  return (
    <div className="flex items-center gap-1.5">
      <AppIcon name={icon} className="text-sm text-primary" />
      <span className="font-label text-[9px] font-black uppercase tracking-[0.18em] text-on-surface-variant/70">
        {label}
      </span>
    </div>
  );
}

function percent(value: number | null): string {
  return value == null ? "—" : `${Math.round(value * 100)}%`;
}

function oneDecimal(value: number | null): string {
  return value == null ? "—" : value.toFixed(1);
}
