"use client";

import clsx from "clsx";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { AppIcon, type MaterialIconName } from "@/components/icons/AppIcon";
import { TeamCrest } from "@/components/match/TeamCrest";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { KickerLabel } from "@/components/ui/KickerLabel";
import { formatDate } from "@/lib/format-datetime";
import { getCountryLabel, getProvinceLabel } from "@/lib/regions";

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function safeHex(value: string | null | undefined, fallback: string): string {
  return value && HEX_COLOR_RE.test(value) ? value : fallback;
}

export interface AcademyProfileSectionProps {
  locale: string;
  academy: {
    id: number;
    name: string;
    rating: number;
    foundedAt?: string | null;
  };
  seniorTeam: {
    id: number;
    name: string;
    logoUrl?: string | null;
    country?: string | null;
    province?: string | null;
    jerseyColorPrimary?: string | null;
    jerseyColorSecondary?: string | null;
    jerseyColorTertiary?: string | null;
  } | null;
  manager: {
    id: number | string;
    name: string;
  } | null;
  /**
   * Owner-only weekly observation budget. Pass `null`/`undefined` on public
   * views so other managers never see this club's observation points.
   */
  observation?: {
    points: number;
    max: number;
  } | null;
  /**
   * Owner-only academy level progress (rating points and next star threshold).
   * Pass `null`/`undefined` on public views so other managers only see stars.
   */
  ratingProgress?: {
    points: number;
    floor: number;
    next: number | null;
    max?: number;
  } | null;
}

/**
 * Shared Youth Academy Hero + Profile Card.
 * Mirrors the Senior Club Overview aesthetic while keeping observation points
 * and rating progress strictly scoped to the owning manager.
 */
export function AcademyProfileSection({
  locale,
  academy,
  seniorTeam,
  manager,
  observation = null,
  ratingProgress = null,
}: AcademyProfileSectionProps) {
  const t = useTranslations("youth.academy");
  const tOverview = useTranslations("youth.academy.overview");

  const [copiedId, setCopiedId] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current != null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopyId = async (id: number) => {
    const code = `Y-${id}`;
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
    setCopiedId(true);
    if (copyTimerRef.current != null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => setCopiedId(false), 1800);
  };

  const primaryColor = safeHex(seniorTeam?.jerseyColorPrimary, "#00e479");
  const secondaryColor = safeHex(seniorTeam?.jerseyColorSecondary, "#ffffff");
  const tertiaryColor = safeHex(seniorTeam?.jerseyColorTertiary, "#1c2d29");

  const foundedText = academy.foundedAt
    ? formatDate(academy.foundedAt, { locale })
    : null;

  const regionParts = [
    seniorTeam?.province ? getProvinceLabel(seniorTeam.province, locale) : null,
    seniorTeam?.country ? getCountryLabel(seniorTeam.country, locale) : null,
  ].filter(Boolean);
  const regionDisplay = regionParts.join(" · ");

  const obsMax = observation ? Math.max(1, observation.max) : 0;
  const obsPoints = observation ? Math.max(0, observation.points) : 0;

  const ratingPts = ratingProgress ? Math.max(0, ratingProgress.points) : 0;
  const ratingFloor = ratingProgress ? Math.max(0, ratingProgress.floor) : 0;
  const ratingNext = ratingProgress?.next ?? null;
  const ratingMax = ratingProgress?.max ?? 600;
  const ratingAtMax = ratingProgress !== null && ratingNext === null;
  const ratingTarget = ratingAtMax ? ratingMax : (ratingNext ?? ratingFloor);
  const ratingSpan = Math.max(1, ratingTarget - ratingFloor);
  const ratingPct = Math.max(
    0,
    Math.min(100, ((ratingPts - ratingFloor) / ratingSpan) * 100),
  );

  return (
    <div className="space-y-6">
      {/* Academy Identity Hero */}
      <GlassPanel className="relative overflow-hidden !p-0 border border-white/[0.06]">
        {/* 3-color parent kit hairline */}
        <div aria-hidden className="flex h-1 w-full">
          <span className="flex-[5]" style={{ backgroundColor: primaryColor }} />
          <span className="flex-[3]" style={{ backgroundColor: secondaryColor }} />
          <span className="flex-[2]" style={{ backgroundColor: tertiaryColor }} />
        </div>

        {/* Ambient glow tinted by club primary colour */}
        <div
          aria-hidden
          className="pointer-events-none absolute -top-24 -left-16 h-64 w-72 rounded-full opacity-[0.12] blur-3xl"
          style={{ backgroundColor: primaryColor }}
        />

        <div className="relative px-5 py-6 sm:px-7 sm:py-7">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
            <div className="shrink-0 self-start rounded-2xl border border-white/[0.08] bg-surface-container-lowest/60 p-1.5 shadow-card">
              <TeamCrest
                name={academy.name}
                logo={seniorTeam?.logoUrl ?? ""}
                tone="home"
                size={92}
              />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-headline text-2xl font-black tracking-tight text-on-surface sm:text-3xl">
                  {academy.name}
                </h1>
                <span
                  aria-label={`${t("rating")} ${academy.rating}/5`}
                  title={`${t("rating")} ★${academy.rating}`}
                  className="inline-flex items-center gap-0.5 rounded-md border border-signal-gold/25 bg-signal-gold/10 px-2 py-0.5"
                >
                  {[1, 2, 3, 4, 5].map((i) => (
                    <AppIcon
                      key={i}
                      name="star"
                      fill={i <= academy.rating}
                      className={clsx(
                        "text-[13px]",
                        i <= academy.rating ? "text-signal-gold" : "text-white/20",
                      )}
                    />
                  ))}
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyId(academy.id)}
                  title={copiedId ? tOverview("idCopied") : tOverview("copyId")}
                  aria-label={copiedId ? tOverview("idCopied") : tOverview("copyId")}
                  className={clsx(
                    "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-kicker font-bold tabular-nums transition-all duration-quick active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50",
                    copiedId
                      ? "border-primary/40 bg-primary/15 text-primary"
                      : "border-white/[0.08] bg-white/[0.04] text-on-surface-variant hover:border-primary/40 hover:bg-primary/10 hover:text-primary",
                  )}
                >
                  <span>{copiedId ? tOverview("idCopied") : `Y-${academy.id}`}</span>
                  <AppIcon
                    name={copiedId ? "check" : "content_copy"}
                    className="text-[11px]"
                  />
                </button>
              </div>

              {/* Metadata row */}
              <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-label text-on-surface-variant">
                {seniorTeam && (
                  <Link
                    href={`/${locale}/teams/${seniorTeam.id}`}
                    className="inline-flex items-center gap-1.5 font-bold text-primary transition-colors hover:text-primary-fixed hover:underline"
                  >
                    <AppIcon name="shield" className="text-sm" />
                    <span>{seniorTeam.name}</span>
                  </Link>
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
                      {tOverview("foundedPrefix")} {foundedText}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      </GlassPanel>

      {/* Academy Profile Details */}
      <GlassPanel className="border border-white/[0.06] sm:p-6">
        <div className="flex items-center gap-2">
          <AppIcon name="school" className="text-base text-primary/80" />
          <KickerLabel>{tOverview("profileTitle")}</KickerLabel>
        </div>

        <dl
          className={clsx(
            "mt-4 grid grid-cols-1 gap-3",
            observation ? "sm:grid-cols-2" : "sm:grid-cols-3",
          )}
        >
          {/* Senior Club */}
          <DetailTile icon="shield" label={tOverview("seniorClub")}>
            {seniorTeam ? (
              <Link
                href={`/${locale}/teams/${seniorTeam.id}`}
                className="block truncate font-headline text-title font-bold text-primary transition-colors hover:underline"
              >
                {seniorTeam.name}
              </Link>
            ) : (
              <span className="text-body text-on-surface-variant">—</span>
            )}
          </DetailTile>

          {/* Manager */}
          <DetailTile icon="person" label={tOverview("manager")}>
            {manager ? (
              <Link
                href={`/${locale}/managers/${manager.id}`}
                className="block truncate font-headline text-title font-bold text-primary transition-colors hover:underline"
              >
                {manager.name}
              </Link>
            ) : (
              <span className="text-body text-on-surface-variant">—</span>
            )}
          </DetailTile>

          {/* Academy Level */}
          <DetailTile
            icon="star"
            iconClassName="text-signal-gold"
            label={t("rating")}
            labelRight={
              ratingProgress ? (
                <span className="font-mono text-kicker font-bold tabular-nums text-on-surface-variant">
                  {ratingPts} / {ratingTarget}
                </span>
              ) : null
            }
          >
            <div className="flex h-6 items-center gap-2.5">
              <span className="inline-flex shrink-0 items-center gap-0.5">
                {[1, 2, 3, 4, 5].map((i) => (
                  <AppIcon
                    key={i}
                    name="star"
                    fill={i <= academy.rating}
                    className={clsx(
                      "text-[15px]",
                      i <= academy.rating ? "text-signal-gold" : "text-white/15",
                    )}
                  />
                ))}
              </span>

              {ratingProgress ? (
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full bg-signal-gold transition-all duration-500"
                    style={{ width: `${ratingPct}%` }}
                  />
                </div>
              ) : null}
            </div>
          </DetailTile>

          {/* Weekly Observation Points — owner-only */}
          {observation && (
            <DetailTile
              icon="visibility"
              iconClassName="text-primary"
              label={tOverview("weeklyObservation")}
            >
              <div className="flex items-center gap-2.5">
                <span className="inline-flex items-center gap-1.5" aria-hidden>
                  {Array.from({ length: obsMax }).map((_, i) => (
                    <span
                      key={i}
                      className={clsx(
                        "h-2.5 w-2.5 rounded-full transition-colors",
                        i < obsPoints
                          ? "bg-primary shadow-[0_0_8px_rgba(0,228,121,0.5)]"
                          : "bg-white/12",
                      )}
                    />
                  ))}
                </span>
                <span className="font-headline text-title font-black tabular-nums text-on-surface">
                  {obsPoints} / {obsMax}
                </span>
              </div>
            </DetailTile>
          )}
        </dl>
      </GlassPanel>
    </div>
  );
}

function DetailTile({
  icon,
  iconClassName,
  label,
  labelRight,
  children,
}: {
  icon: MaterialIconName;
  iconClassName?: string;
  label: string;
  labelRight?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center gap-3.5 rounded-xl border border-white/[0.05] bg-surface-container/45 px-4 py-3.5 transition-colors hover:border-white/[0.1] hover:bg-surface-container/65">
      <span
        className={clsx(
          "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/[0.06] bg-surface-container-high/70 text-on-surface-variant",
          iconClassName,
        )}
      >
        <AppIcon name={icon} className="text-lg" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <dt className="font-label text-kicker font-semibold uppercase tracking-[0.14em] text-outline">
            {label}
          </dt>
          {labelRight}
        </div>
        <dd className="mt-1.5">{children}</dd>
      </div>
    </div>
  );
}
