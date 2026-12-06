"use client";

import { use, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { clsx } from "clsx";
import { AppIcon, type MaterialIconName } from "@/components/icons/AppIcon";
import { TeamCrest } from "@/components/match/TeamCrest";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { KickerLabel } from "@/components/ui/KickerLabel";
import { TrophyCabinetPanel } from "@/components/team/TrophyCabinetPanel";
import { TeamHistoryPanel } from "@/components/team/TeamHistoryPanel";
import { VisitTracker } from "@/components/visits/VisitTracker";
import { VisitorsPanel } from "@/components/visits/VisitorsPanel";
import { api, type TeamSummary, type VisitList } from "@/lib/api";
import { formatDate, formatFoundedDate } from "@/lib/format-datetime";
import { getMoraleTierInfo } from "@/lib/morale";
import { getCountryLabel, getProvinceLabel } from "@/lib/regions";
import { useGameStore } from "@/stores/gameStore";

interface PageProps {
  params: Promise<{ locale: string; id: string }>;
}

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function safeHex(value: string | null | undefined, fallback: string): string {
  return value && HEX_COLOR_RE.test(value) ? value : fallback;
}

/**
 * Public club page — focused purely on club identity & profile details,
 * paired with a dedicated right sidebar for Trophy Room, Club History,
 * and Recent Visitors.
 */
export default function TeamPublicPage({ params }: PageProps) {
  const resolved = use(params);
  const locale = resolved.locale;
  const teamId = resolved.id;
  const t = useTranslations("team_profile");
  const tAcademy = useTranslations("youth.academy.public");

  const myTeamId = useGameStore((s) => s.teamId);
  const setViewTeam = useGameStore((s) => s.setViewTeam);

  useEffect(() => {
    const numericTeamId = teamId ? Number(teamId) : null;
    if (!numericTeamId || !Number.isFinite(numericTeamId) || !myTeamId) return;
    const next = numericTeamId === myTeamId ? null : numericTeamId;
    if (useGameStore.getState().viewTeamId !== next) setViewTeam(next);
  }, [teamId, myTeamId, setViewTeam]);

  const [result, setResult] = useState<{
    id: string;
    data?: TeamSummary;
    visits?: VisitList | null;
    academy?: { id: number; name: string } | null;
    failed?: boolean;
  } | null>(null);

  useEffect(() => {
    if (!teamId) return;

    let cancelled = false;

    Promise.all([
      api.teams.getSummary(teamId),
      api.visits.list("team", teamId).catch(() => null),
      api.academy
        .publicViewByTeam(teamId)
        .then((res) =>
          res.academy ? { id: res.academy.id, name: res.academy.name } : null,
        )
        .catch(() => null),
    ])
      .then(([data, visits, academy]) => {
        if (!cancelled) setResult({ id: teamId, data, visits, academy });
      })
      .catch(() => {
        if (!cancelled) setResult({ id: teamId, failed: true });
      });

    return () => {
      cancelled = true;
    };
  }, [teamId]);

  const [copiedCode, setCopiedCode] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current != null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopyShortCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = code;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
    }
    setCopiedCode(true);
    if (copyTimerRef.current != null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => setCopiedCode(false), 1800);
  };

  const settled = result && result.id === teamId ? result : null;

  if (settled?.failed) {
    return (
      <div className="mx-auto w-full max-w-[720px] p-4 md:p-6 lg:p-8">
        <GlassPanel>
          <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
            <AppIcon name="shield" className="text-4xl text-outline" />
            <p className="font-headline text-title font-black text-on-surface">
              {t("notFound")}
            </p>
            <p className="max-w-[36ch] text-label text-on-surface-variant">
              {t("notFoundHint")}
            </p>
          </div>
        </GlassPanel>
      </div>
    );
  }

  if (!settled?.data) {
    return <TeamPageSkeleton />;
  }

  const team = settled.data;
  const visits = settled.visits ?? null;
  const isOwnClub = Boolean(myTeamId && team.id === myTeamId);
  const lang = locale === "zh" ? "zh" : "en";

  const primaryColor = safeHex(team.jerseyColorPrimary, "#00e479");
  const secondaryColor = safeHex(team.jerseyColorSecondary, "#ffffff");
  const tertiaryColor = safeHex(team.jerseyColorTertiary, "#1c2d29");

  const foundedText = formatFoundedDate(team.managerSince, team.foundedYear, {
    locale,
  });
  const managerSinceText = team.managerSince
    ? formatDate(team.managerSince, { locale })
    : null;

  const regionParts = [
    team.province ? getProvinceLabel(team.province, locale) : null,
    team.country ? getCountryLabel(team.country, locale) : null,
  ].filter(Boolean);
  const regionDisplay = regionParts.join(" · ");

  const stadiumHref = team.stadium?.id
    ? `/${locale}/stadium/${team.stadium.id}`
    : `/${locale}/club/stadium?team=${team.id}`;

  const morale =
    team.moraleLevel != null ? getMoraleTierInfo(team.moraleLevel) : null;

  const trophies = team.trophies ?? [];
  const seasonHistory = team.seasonHistory ?? [];

  return (
    <div className="mx-auto w-full max-w-[1040px] p-4 md:p-6 lg:p-8">
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_320px]">
        {/* Main Column — Club Identity & Details */}
        <div className="min-w-0 space-y-6">
          {/* Club Identity Hero */}
          <GlassPanel className="relative overflow-hidden !p-0 border border-white/[0.06]">
            {/* 3-color kit hairline along top edge */}
            <div aria-hidden className="flex h-1 w-full">
              <span className="flex-[5]" style={{ backgroundColor: primaryColor }} />
              <span className="flex-[3]" style={{ backgroundColor: secondaryColor }} />
              <span className="flex-[2]" style={{ backgroundColor: tertiaryColor }} />
            </div>

            {/* Subtle ambient tint from club's primary colour */}
            <div
              aria-hidden
              className="pointer-events-none absolute -top-24 -left-16 h-64 w-72 rounded-full opacity-[0.12] blur-3xl"
              style={{ backgroundColor: primaryColor }}
            />

            <div className="relative px-5 py-6 sm:px-7 sm:py-7">
              <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
                <div className="shrink-0 self-start rounded-2xl border border-white/[0.08] bg-surface-container-lowest/60 p-1.5 shadow-card">
                  <TeamCrest
                    name={team.name}
                    logo={team.logoUrl}
                    tone="home"
                    size={92}
                  />
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="font-headline text-2xl font-black tracking-tight text-on-surface sm:text-3xl">
                      {team.name}
                    </h1>
                    <button
                      type="button"
                      onClick={() => void handleCopyShortCode(team.shortCode)}
                      title={copiedCode ? t("shortCodeCopied") : t("copyShortCode")}
                      aria-label={copiedCode ? t("shortCodeCopied") : t("copyShortCode")}
                      className={clsx(
                        "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-kicker font-bold tabular-nums transition-all duration-quick active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50",
                        copiedCode
                          ? "border-primary/40 bg-primary/15 text-primary"
                          : "border-white/[0.08] bg-white/[0.04] text-on-surface-variant hover:border-primary/40 hover:bg-primary/10 hover:text-primary",
                      )}
                    >
                      <span>{copiedCode ? t("shortCodeCopied") : team.shortCode}</span>
                      <AppIcon
                        name={copiedCode ? "check" : "content_copy"}
                        className="text-[11px]"
                      />
                    </button>
                    {team.isBot && (
                      <span className="rounded-md border border-outline-variant/40 bg-surface-container-high/60 px-1.5 py-0.5 font-mono text-kicker font-bold uppercase tracking-wider text-outline">
                        {t("botBadge")}
                      </span>
                    )}
                  </div>

                  {/* Metadata row */}
                  <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-label text-on-surface-variant">
                    {team.league ? (
                      <Link
                        href={`/${locale}/league/${team.league.id}?team=${team.id}`}
                        className="inline-flex items-center gap-1.5 font-bold text-primary transition-colors hover:text-primary-fixed hover:underline"
                      >
                        <AppIcon name="emoji_events" className="text-sm" />
                        <span>{team.league.name}</span>
                        <span className="rounded bg-primary/15 px-1.5 py-0.2 font-mono text-[10px] font-bold text-primary">
                          L{team.league.tier}
                        </span>
                      </Link>
                    ) : (
                      <span>{t("noLeague")}</span>
                    )}

                    {regionDisplay && (
                      <>
                        <span aria-hidden className="text-outline/50">
                          ·
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <AppIcon name="place" className="text-[13px] text-outline" />
                          {regionDisplay}
                        </span>
                      </>
                    )}

                    {foundedText && (
                      <>
                        <span aria-hidden className="text-outline/50">
                          ·
                        </span>
                        <span>
                          {t("founded")} {foundedText}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                {isOwnClub && (
                  <Link
                    href={`/${locale}/settings/team`}
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 self-start rounded-lg border border-outline-variant/40 px-3 font-label text-label font-bold text-on-surface-variant transition-colors hover:border-primary/40 hover:bg-primary/10 hover:text-primary sm:self-center"
                  >
                    <AppIcon name="edit" className="text-[15px]" />
                    <span>{t("editClub")}</span>
                  </Link>
                )}
              </div>

              {team.bio && team.bio.trim().length > 0 && (
                <div className="mt-6 border-t border-white/[0.06] pt-5">
                  <KickerLabel>{t("bio")}</KickerLabel>
                  <p className="mt-2 max-w-[65ch] whitespace-pre-wrap text-body leading-relaxed text-on-surface/90">
                    {team.bio.trim()}
                  </p>
                </div>
              )}
            </div>
          </GlassPanel>

          {/* Club Details */}
          <GlassPanel className="border border-white/[0.06] sm:p-6">
            <div className="flex items-center gap-2">
              <AppIcon name="shield" className="text-base text-primary/80" />
              <KickerLabel>{t("profile")}</KickerLabel>
            </div>

            <dl className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {/* Manager */}
              <DetailTile icon="person" label={t("manager")}>
                {team.manager ? (
                  <div className="min-w-0">
                    <Link
                      href={`/${locale}/managers/${team.manager.id}`}
                      className="block truncate font-headline text-title font-bold text-primary transition-colors hover:underline"
                    >
                      {team.manager.name ?? t("unknownManager")}
                    </Link>
                    {managerSinceText && (
                      <span className="mt-0.5 block text-kicker text-on-surface-variant/80">
                        {t("managerSince", { date: managerSinceText })}
                      </span>
                    )}
                  </div>
                ) : (
                  <span className="text-body text-on-surface-variant">
                    {t("noManager")}
                  </span>
                )}
              </DetailTile>

              {/* Stadium */}
              <DetailTile icon="stadium" label={t("stadium")}>
                {team.stadium ? (
                  <div className="min-w-0">
                    <Link
                      href={stadiumHref}
                      className="block truncate font-headline text-title font-bold text-primary transition-colors hover:underline"
                    >
                      {team.stadium.name}
                    </Link>
                    <span className="mt-0.5 block font-mono text-kicker tabular-nums text-on-surface-variant/80">
                      {team.stadium.capacity.toLocaleString("en-US")}{" "}
                      {t("seatsUnit")}
                    </span>
                  </div>
                ) : (
                  <span className="text-body text-on-surface-variant">—</span>
                )}
              </DetailTile>

              {/* League */}
              <DetailTile icon="emoji_events" label={t("league")}>
                {team.league ? (
                  <div className="flex min-w-0 items-center gap-2">
                    <Link
                      href={`/${locale}/league/${team.league.id}?team=${team.id}`}
                      className="truncate font-headline text-title font-bold text-primary transition-colors hover:underline"
                    >
                      {team.league.name}
                    </Link>
                    <span className="shrink-0 rounded bg-primary/15 px-1.5 py-0.5 font-mono text-kicker font-bold text-primary">
                      L{team.league.tier}
                    </span>
                  </div>
                ) : (
                  <span className="text-body text-on-surface-variant">
                    {t("noLeague")}
                  </span>
                )}
              </DetailTile>

              {/* Youth Academy */}
              <DetailTile icon="school" label={tAcademy("clubLink")}>
                {settled.academy ? (
                  <Link
                    href={`/${locale}/academy/public/${settled.academy.id}`}
                    className="block truncate font-headline text-title font-bold text-primary transition-colors hover:underline"
                  >
                    {settled.academy.name}
                  </Link>
                ) : (
                  <span className="text-body text-on-surface-variant">
                    {tAcademy("noAcademy")}
                  </span>
                )}
              </DetailTile>

              {/* Supporters */}
              <DetailTile icon="groups" label={t("fans")}>
                <span className="font-headline text-xl font-black leading-none tabular-nums text-on-surface">
                  {team.fans ? team.fans.totalFans.toLocaleString("en-US") : "—"}
                </span>
              </DetailTile>

              {/* Team Morale */}
              <DetailTile
                icon="local_fire_department"
                iconClassName={morale ? morale.textClass : undefined}
                label={t("morale")}
              >
                {morale ? (
                  <div className="space-y-2">
                    <span
                      className={clsx(
                        "block font-headline text-title font-black leading-none",
                        morale.textClass,
                      )}
                    >
                      {morale.label[lang]}
                    </span>
                    <div className="flex items-center gap-0.5" aria-hidden>
                      {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((step) => (
                        <span
                          key={step}
                          className={clsx(
                            "h-1.5 flex-1 rounded-full",
                            step <= morale.level
                              ? morale.barClass
                              : "bg-white/10 opacity-40",
                          )}
                        />
                      ))}
                    </div>
                  </div>
                ) : (
                  <span className="text-body text-on-surface-variant">—</span>
                )}
              </DetailTile>

              {/* Region */}
              <DetailTile icon="public" label={t("region")}>
                <span className="font-headline text-title font-bold text-on-surface">
                  {regionDisplay || "—"}
                </span>
              </DetailTile>

              {/* Club Colors */}
              <DetailTile icon="checkroom" label={t("kitColors")}>
                <div className="flex flex-wrap items-center gap-1.5">
                  {[primaryColor, secondaryColor, tertiaryColor].map(
                    (color, index) => (
                      <span
                        key={`${color}-${index}`}
                        title={color.toUpperCase()}
                        className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-surface-container-lowest/60 py-0.5 pr-2 pl-1"
                      >
                        <span
                          className="h-3 w-3 rounded-full ring-1 ring-white/25"
                          style={{ backgroundColor: color }}
                        />
                        <span className="font-mono text-[10px] font-semibold uppercase text-on-surface-variant">
                          {color}
                        </span>
                      </span>
                    ),
                  )}
                </div>
              </DetailTile>
            </dl>
          </GlassPanel>
        </div>

        {/* Right Sidebar: Trophy Room · Club History · Recent Visitors */}
        <aside className="space-y-5 lg:sticky lg:top-22">
          <TrophyCabinetPanel trophies={trophies} />

          <TeamHistoryPanel
            teamId={team.id}
            seasonCount={seasonHistory.length}
            locale={locale}
          />

          <GlassPanel className="overflow-hidden !p-0 border border-white/[0.06]">
            <VisitorsPanel visits={visits} />
          </GlassPanel>
        </aside>
      </div>

      <VisitTracker subjectType="team" subjectId={teamId} />
    </div>
  );
}

function DetailTile({
  icon,
  iconClassName,
  label,
  children,
}: {
  icon: MaterialIconName;
  iconClassName?: string;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-3.5 rounded-xl border border-white/[0.05] bg-surface-container/45 px-4 py-3.5 transition-colors hover:border-white/[0.1] hover:bg-surface-container/65">
      <span
        className={clsx(
          "mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/[0.06] bg-surface-container-high/70 text-on-surface-variant",
          iconClassName,
        )}
      >
        <AppIcon name={icon} className="text-lg" />
      </span>
      <div className="min-w-0 flex-1">
        <dt className="font-label text-kicker font-semibold uppercase tracking-[0.14em] text-outline">
          {label}
        </dt>
        <dd className="mt-1">{children}</dd>
      </div>
    </div>
  );
}

function TeamPageSkeleton() {
  return (
    <div className="mx-auto w-full max-w-[1040px] p-4 md:p-6 lg:p-8">
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          <GlassPanel className="animate-pulse">
            <div className="flex items-center gap-5">
              <div className="h-24 w-24 rounded-2xl bg-white/[0.05]" />
              <div className="flex-1 space-y-3">
                <div className="h-7 w-48 rounded bg-white/[0.06]" />
                <div className="h-4 w-64 rounded bg-white/[0.04]" />
              </div>
            </div>
          </GlassPanel>

          <GlassPanel className="animate-pulse">
            <div className="h-3.5 w-24 rounded bg-white/[0.05]" />
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
                <div key={i} className="h-20 rounded-xl bg-white/[0.04]" />
              ))}
            </div>
          </GlassPanel>
        </div>

        <aside className="space-y-5">
          <div className="glass-panel h-48 animate-pulse rounded-2xl border border-white/[0.05]" />
          <div className="glass-panel h-56 animate-pulse rounded-2xl border border-white/[0.05]" />
          <div className="glass-panel h-40 animate-pulse rounded-2xl border border-white/[0.05]" />
        </aside>
      </div>
    </div>
  );
}
