"use client";

import clsx from "clsx";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { AppIcon } from "@/components/icons/AppIcon";
import { api, type AcademyPublicView } from "@/lib/api";
import { useGameStore } from "@/stores/gameStore";
import {
  AcademyHeader,
  AcademyIdChip,
  HeaderDivider,
  HeaderStat,
  RatingStars,
  SectionTitle,
} from "@/components/academy/AcademyUi";
import { GlassPanel } from "@/components/ui/GlassPanel";

function initialsOf(name: string): string {
  return name
    .split(" ")
    .map((part) => part.charAt(0))
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

/**
 * Another club's academy, read-only. Shows names, ages and positions — never
 * skills, ceilings or fog: ability is what the fog hides, and a public page
 * must not become the way around it.
 */
export default function AcademyPublicPage() {
  const t = useTranslations("youth.academy");
  const tCommon = useTranslations("common");
  const locale = useLocale();
  const params = useParams<{ id: string }>();
  const id = params?.id ?? "";
  const [data, setData] = useState<AcademyPublicView | null>(null);
  const [failed, setFailed] = useState(false);
  const myTeamId = useGameStore((s) => s.teamId);
  const setViewTeam = useGameStore((s) => s.setViewTeam);

  useEffect(() => {
    const ownerTeamId = data?.team?.id;
    if (!ownerTeamId || !myTeamId) return;
    const next = ownerTeamId === myTeamId ? null : ownerTeamId;
    if (useGameStore.getState().viewTeamId !== next) setViewTeam(next);
  }, [data?.team?.id, myTeamId, setViewTeam]);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    setFailed(false);
    api.academy
      .publicView(id)
      .then((res) => !cancelled && setData(res))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (failed || (data && !data.academy)) {
    return (
      <div className="mx-auto w-full max-w-[720px] p-4 md:p-6">
        <GlassPanel>
          <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
            <AppIcon name="school" className="text-4xl text-outline" />
            <p className="font-headline text-title font-black text-on-surface">{t("public.notFound")}</p>
            <p className="max-w-[36ch] text-label text-on-surface-variant">{t("public.notFoundHint")}</p>
          </div>
        </GlassPanel>
      </div>
    );
  }

  if (!data?.academy) {
    return (
      <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-5 p-4 md:p-6">
        <div className="h-20 animate-pulse rounded-2xl bg-surface-container-low" />
        <div className="h-80 animate-pulse rounded-2xl bg-surface-container-low" />
      </div>
    );
  }

  const academy = data.academy;
  const roster = data.roster ?? [];
  const recent = data.recent ?? [];

  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-5 p-4 md:p-6">
      <AcademyHeader
        icon="school"
        kicker={
          data.team ? (
            <Link href={"/" + locale + "/teams/" + data.team.id} className="hover:underline">
              {data.team.name}
            </Link>
          ) : undefined
        }
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span className="truncate">{academy.name}</span>
            <AcademyIdChip id={academy.id} />
          </span>
        }
        subtitle={t("public.subtitle")}
      >
        <HeaderStat label={t("capacity")} value={roster.length + "/" + academy.capacity} />
        <HeaderDivider />
        <HeaderStat label={t("season.promotions")} value={academy.season.promotions} tone="text-primary" />
        <HeaderDivider />
        <HeaderStat label={t("season.wins")} value={academy.season.wins} />
        <HeaderDivider />
        <HeaderStat label={t("rating")} value={<RatingStars rating={academy.rating} />} />
      </AcademyHeader>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <GlassPanel>
          <SectionTitle icon="groups" count={roster.length}>
            {t("roster")}
          </SectionTitle>
          {roster.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-outline-variant/25 bg-surface-container-low/40 px-6 py-12 text-center">
              <AppIcon name="school" className="text-3xl text-on-surface-variant/30" />
              <p className="text-label text-on-surface-variant">{t("emptyRoster")}</p>
            </div>
          ) : (
            <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {roster.map((player) => (
                <li
                  key={player.id}
                  className="flex items-center gap-3 rounded-xl bg-surface-container/60 px-3 py-2.5"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-surface-container-high font-headline text-[13px] font-black text-on-surface-variant">
                    {initialsOf(player.name)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-headline text-body font-semibold text-on-surface">{player.name}</div>
                    <div className="mt-0.5 font-label text-kicker uppercase tracking-[0.08em] text-on-surface-variant/75">
                      {tCommon("ageFormat", { y: player.age, d: player.ageDays })}
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full border border-outline-variant/25 px-2 py-0.5 font-label text-kicker uppercase tracking-[0.12em] text-on-surface-variant">
                    {player.position ?? "—"}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-4 flex items-center gap-1.5 border-t border-white/5 pt-3 text-[11px] text-outline">
            <AppIcon name="visibility" className="text-[13px]" />
            {t("public.fogNote")}
          </p>
        </GlassPanel>

        <GlassPanel>
          <SectionTitle icon="history" count={recent.length}>
            {t("fixtures.recent")}
          </SectionTitle>
          {recent.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-outline-variant/25 bg-surface-container-low/40 px-6 py-12 text-center">
              <AppIcon name="history" className="text-3xl text-on-surface-variant/30" />
              <p className="text-label text-on-surface-variant">{t("fixtures.noRecent")}</p>
            </div>
          ) : (
            <ul className="space-y-2">
              {recent.map((row) => {
                const result = row.homeScore > row.awayScore ? "W" : row.homeScore === row.awayScore ? "D" : "L";
                return (
                  <li key={row.id} className="flex items-center gap-3 rounded-xl bg-surface-container/60 p-2.5">
                    <span
                      className={clsx(
                        "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border font-headline text-xs font-black",
                        result === "W" && "border-primary bg-primary text-on-primary",
                        result === "D" && "border-white/10 bg-white/5 text-on-surface-variant",
                        result === "L" && "border-error/30 bg-error/10 text-error",
                      )}
                    >
                      {result === "W" ? t("fixtures.resultW") : result === "D" ? t("fixtures.resultD") : t("fixtures.resultL")}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="font-label text-[10px] uppercase tracking-widest text-on-surface-variant">
                        {t("overview.week", { season: row.season, week: row.week })}
                      </div>
                      <div className="truncate font-headline text-sm font-bold text-on-surface">
                        {row.opponent?.name ?? t("fixtures.sparring")}
                      </div>
                    </div>
                    <span
                      className={clsx(
                        "shrink-0 font-headline text-base font-black tabular-nums",
                        result === "W" && "text-primary",
                        result === "L" && "text-error",
                        result === "D" && "text-on-surface",
                      )}
                    >
                      {row.homeScore} - {row.awayScore}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </GlassPanel>
      </div>
    </div>
  );
}
