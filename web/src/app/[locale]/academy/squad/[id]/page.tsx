"use client";

import { AppIcon } from "@/components/icons/AppIcon";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { PotentialLevelLabel } from "@/components/PotentialLevelLabel";
import {
  api,
  type AcademyPlayerDetail,
} from "@/lib/api";
import { ConfirmDialog, Toast } from "@/components/academy/AcademyUi";
import { AcademySkillGrid, FogLegend } from "@/components/academy/AcademyFog";
import { MetaCell, StatTile } from "@/components/player/profile/player-profile-primitives";
import { Tooltip } from "@/components/ui/Tooltip";
import { splitClubTenure } from "@/lib/club-tenure";
import { formatDate } from "@/lib/format-datetime";
import { displayPlayerName, playerInitials } from "@/lib/player-name";
import { playerEpilogueKey } from "@/lib/player-epilogue";


export default function AcademyDossierPage() {
  const t = useTranslations("youth.academy");
  const tSkills = useTranslations("squad.skills");
  const tCommon = useTranslations("common");
  const tProfile = useTranslations("player_profile");
  const tEpilogue = useTranslations("playerEpilogue");
  const locale = useLocale();
  const params = useParams<{ id: string }>();
  const playerId = Number(params?.id);

  const [detail, setDetail] = useState<AcademyPlayerDetail | null>(null);
  const [observationPoints, setObservationPoints] = useState(1);
  const [observationMax, setObservationMax] = useState(1);
  const [academyName, setAcademyName] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<"promote" | "release" | null>(null);
  const [toast, setToast] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const load = useCallback(async () => {
    if (!Number.isFinite(playerId)) return;
    const [player, ov] = await Promise.all([
      api.academy.player(playerId),
      api.academy.overview(),
    ]);
    setDetail(player);
    setObservationPoints(ov.academy?.observationPoints ?? 1);
    setObservationMax(ov.academy?.observationMax ?? 1);
    setAcademyName(ov.academy?.name ?? null);
  }, [playerId]);

  useEffect(() => {
    let cancelled = false;
    load()
      .catch((err: unknown) => {
        if (!cancelled) {
          setToast({ kind: "error", text: err instanceof Error ? err.message : t("errors.load") });
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [load]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(id);
  }, [toast]);


  const runAction = async () => {
    if (!pending || !detail) return;
    const kind = pending;
    setPending(null);
    setBusy(true);
    try {
      if (kind === "promote") {
        await api.academy.promote(detail.id);
        setToast({ kind: "success", text: t("promoted", { name: detail.name }) });
      } else {
        await api.academy.release(detail.id);
        setToast({ kind: "success", text: t("released", { name: detail.name }) });
      }
      window.location.href = "/" + locale + "/academy/squad";
    } catch (err) {
      setToast({ kind: "error", text: err instanceof Error ? err.message : t("errors.action") });
    } finally {
      setBusy(false);
    }
  };

  const observe = async (kind: "physical" | "review") => {
    if (!detail) return;
    setBusy(true);
    try {
      const result = await api.academy.observe(detail.id, kind);
      setDetail(result);
      setObservationPoints(result.observationPoints);
      setObservationMax(result.observationMax ?? observationMax);
      setToast({
        kind: "success",
        text: kind === "physical" ? t("player.observedPhysical") : t("player.observedReview"),
      });
    } catch (err) {
      setToast({ kind: "error", text: err instanceof Error ? err.message : t("errors.observe") });
    } finally {
      setBusy(false);
    }
  };



  if (loading) {
    return (
      <div className="mx-auto w-full max-w-[1000px] p-6 pt-10">
        <div className="h-48 animate-pulse rounded-2xl bg-white/5" />
        <div className="mt-4 h-64 animate-pulse rounded-2xl bg-white/5" />
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="mx-auto w-full max-w-[600px] p-6 pt-10">
        <div className="glass-panel flex flex-col items-center gap-4 rounded-2xl px-8 py-14 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-primary/20 bg-primary/10 text-primary">
            <AppIcon name="travel_explore" className="text-3xl" />
          </div>
          <p className="max-w-[38ch] font-body text-base leading-relaxed text-on-surface">
            {tEpilogue(playerEpilogueKey(playerId))}
          </p>
          <Link
            href={"/" + locale + "/academy/squad"}
            className="mt-2 inline-flex items-center gap-2 text-sm font-bold text-primary transition-colors hover:text-primary/80"
          >
            <AppIcon name="arrow_back" className="text-lg" />
            {t("player.back")}
          </Link>
        </div>
      </div>
    );
  }

  const initials = playerInitials(detail.name, detail.latinName);
  const shownName = displayPlayerName(detail, locale);

  const lastTp = detail.history[0];
  /** Mirrors the API rule: promotion opens at 17y 0d. */
  const canPromote = detail.age >= 17;
  const tenure =
    detail.daysAtClub != null ? splitClubTenure(detail.daysAtClub) : null;
  const joinedDateLabel = detail.joinedAt
    ? formatDate(detail.joinedAt, { locale, timeZone: "UTC" })
    : null;
  const showClubTenureRow = Boolean(joinedDateLabel || tenure);

  return (
    <div className="flex-grow p-6 pt-10">
      <div className="mx-auto grid w-full max-w-[1000px] items-start gap-panel pb-8 md:grid-cols-[minmax(0,1fr)_300px] lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-panel">
          {/* Identity + tiles + skills — one card, as on the senior profile */}
          <div className="glass-panel flex flex-col overflow-hidden rounded-2xl">
            <div className="flex flex-col gap-gutter p-panel sm:flex-row sm:items-start">
              <div
                className="flex h-24 w-24 shrink-0 items-center justify-center rounded-2xl border border-white/[0.08] font-headline text-3xl font-black text-on-surface"
                style={{ background: "linear-gradient(135deg, #00e47926, #00e4790a)" }}
                aria-hidden="true"
              >
                {initials}
              </div>

              <div className="flex min-w-0 flex-1 flex-col gap-tight">
                <div className="flex flex-wrap items-center gap-tight">
                  <h1 className="font-headline text-2xl font-black leading-none tracking-tight text-on-surface">
                    {shownName}
                  </h1>
                  <span className="rounded-md border border-white/[0.08] bg-white/[0.03] px-1.5 py-0.5 font-label text-kicker font-bold tabular-nums tracking-[0.04em] text-outline">
                    #{detail.id}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-tight">
                  <Link
                    href={"/" + locale + "/academy/squad"}
                    className="inline-flex items-center gap-micro rounded-full border border-white/[0.08] bg-white/[0.04] px-tight py-micro font-label text-kicker transition-colors hover:border-primary/30"
                  >
                    <span className="uppercase tracking-[0.08em] text-outline">{t("title")}</span>
                    <span className="font-bold text-on-surface">{academyName ?? "—"}</span>
                  </Link>

                  {detail.isGoalkeeper ? (
                    <span className="rounded-md border border-secondary/30 bg-secondary/10 px-1.5 py-0.5 font-label text-kicker font-bold uppercase tracking-[0.08em] text-secondary">
                      GK
                    </span>
                  ) : null}
                  <span className="rounded-md border border-tertiary/30 bg-tertiary/10 px-1.5 py-0.5 font-label text-kicker font-bold uppercase tracking-[0.08em] text-tertiary">
                    {t("player.youthChip")}
                  </span>
                  {detail.slotIndex !== null ? (
                    <span className="inline-flex items-center gap-micro rounded-md border border-primary/30 bg-primary/10 px-1.5 py-0.5 font-label text-kicker font-bold uppercase tracking-[0.08em] text-primary">
                      <AppIcon name="fitness_center" className="text-kicker" />
                      {t("training.inSlot", { n: detail.slotIndex + 1 })}
                    </span>
                  ) : null}
                </div>

                <div className="mt-tight grid grid-cols-2 gap-x-gutter gap-y-tight">
                  <MetaCell label={t("age")}>{tCommon("ageFormat", { y: detail.age, d: detail.ageDays })}</MetaCell>
                  <MetaCell label={t("player.potential")}>
                    <span className="text-primary">
                      <PotentialLevelLabel level={detail.potentialLevel} fallback={t("player.unknown")} />
                    </span>
                  </MetaCell>
                  {showClubTenureRow ? (
                    <>
                      <MetaCell label={tProfile("joinedAt")}>
                        <span className="tabular-nums text-on-surface">
                          {joinedDateLabel ?? "—"}
                        </span>
                      </MetaCell>
                      <MetaCell label={tProfile("timeAtClub")}>
                        {tenure ? (
                          tenure.seasons > 0 ? (
                            <Tooltip
                              label={tProfile("tenureTotalDays", {
                                days: tenure.totalDays,
                              })}
                            >
                              <span className="tabular-nums text-on-surface">
                                {tProfile("tenureSeasonsDays", {
                                  s: tenure.seasons,
                                  d: tenure.days,
                                })}
                              </span>
                            </Tooltip>
                          ) : (
                            <span className="tabular-nums text-on-surface">
                              {tProfile("tenureDays", { d: tenure.days })}
                            </span>
                          )
                        ) : (
                          "—"
                        )}
                      </MetaCell>
                    </>
                  ) : null}
                </div>
              </div>
            </div>

            {/* Three-up strip, same tile as PlayerStatTiles */}
            <div className="px-panel pb-panel">
              <div className="flex gap-tight">
                <StatTile
                  label={t("player.observeTitle")}
                  value={observationPoints}
                  suffix={"/" + observationMax}
                  tone="text-primary"
                />
                <StatTile
                  label={t("lastTraining")}
                  value={lastTp && lastTp.tp > 0 ? "+" + lastTp.tp.toFixed(1) : "—"}
                  tone={lastTp && lastTp.tp > 0 ? "text-accent" : "text-on-surface-variant"}
                />
                <StatTile
                  label={t("player.weeksTrained")}
                  value={detail.history.filter((row) => row.tp > 0).length}
                />
              </div>
            </div>

            <div className="border-t border-outline-variant/30 p-panel">
              <div className="mb-panel flex flex-wrap items-center justify-between gap-2">
                <span className="font-label text-kicker font-bold uppercase tracking-[0.12em] text-on-surface-variant">
                  {t("skills")}
                </span>
                <FogLegend />
              </div>
              <AcademySkillGrid
                skills={detail.skills}
                isGoalkeeper={detail.isGoalkeeper}
                nameOf={(key) => tSkills(key)}
                columns={2}
              />
            </div>
          </div>

          {/* Training log — the youth counterpart of "recent matches" */}
          <div className="glass-panel overflow-hidden rounded-2xl">
            <div className="flex items-center justify-between px-panel py-tight">
              <span className="font-label text-kicker font-bold uppercase tracking-[0.12em] text-on-surface-variant">
                {t("player.history")}
              </span>
              <Link
                href={"/" + locale + "/academy/training"}
                className="font-label text-kicker font-bold uppercase tracking-[0.08em] text-primary transition-colors duration-quick hover:text-primary/80"
              >
                {t("player.toTraining")}
              </Link>
            </div>
            <div className="px-tight pb-tight">
              {detail.history.length === 0 ? (
                <p className="px-tight py-panel text-center text-label text-on-surface-variant">{t("player.noHistory")}</p>
              ) : (
                <ul className="flex flex-col">
                  {detail.history.map((row) => (
                    <li
                      key={row.season + "-" + row.week}
                      className="flex items-center gap-tight rounded-xl px-tight py-2 transition-colors hover:bg-white/[0.03]"
                    >
                      <span className="w-20 shrink-0 font-label text-kicker uppercase tracking-[0.08em] text-outline">
                        {t("overview.week", { season: row.season, week: row.week })}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-label font-semibold text-on-surface">
                        {row.skillKey ? tSkills(row.skillKey) : t("never")}
                      </span>
                      <span className="shrink-0 font-label text-kicker tabular-nums text-on-surface-variant">
                        {row.exposureMinutes}&apos;
                      </span>
                      <span
                        className={
                          "w-14 shrink-0 text-right font-headline text-sm font-black tabular-nums " +
                          (row.tp > 0 ? "text-accent" : "text-outline")
                        }
                      >
                        {row.tp > 0 ? "+" + row.tp.toFixed(1) : "0"}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>

        {/* Right column — same card rhythm as PlayerProfileNav */}
        <aside className="flex min-w-0 flex-col gap-panel">
          <div className="glass-panel rounded-2xl p-panel">
            <span className="font-headline text-title font-bold text-on-surface">{t("player.observeTitle")}</span>
            <div className="mt-1.5 flex items-center gap-1.5">
              {Array.from({ length: observationMax }, (_, i) => i).map((i) => (
                <span key={i} className={"h-2 w-2 rounded-full " + (i < observationPoints ? "bg-primary" : "bg-white/10")} />
              ))}
              <span className="ml-1 font-label text-kicker tabular-nums text-outline">
                {t("player.observePoints", { points: observationPoints, max: observationMax })}
              </span>
            </div>
            <p className="mt-2 text-label leading-relaxed text-on-surface-variant">{t("player.observeHint")}</p>
            <div className="mt-panel flex gap-tight">
              <button
                type="button"
                disabled={busy || observationPoints < 1}
                onClick={() => observe("physical")}
                className="flex-1 rounded-lg border border-outline-variant/40 px-2 py-2 font-label text-kicker font-bold uppercase tracking-[0.08em] text-on-surface transition-colors duration-quick hover:border-primary/40 hover:text-primary disabled:opacity-30"
              >
                {t("player.observePhysical")}
                <span className="ml-1 text-outline">{t("player.observeCost", { cost: 1 })}</span>
              </button>
              <button
                type="button"
                disabled={busy || observationPoints < 2 || detail.potentialKnown}
                onClick={() => observe("review")}
                className="flex-1 rounded-lg border border-outline-variant/40 px-2 py-2 font-label text-kicker font-bold uppercase tracking-[0.08em] text-on-surface transition-colors duration-quick hover:border-primary/40 hover:text-primary disabled:opacity-30"
              >
                {t("player.observeReview")}
                <span className="ml-1 text-outline">{t("player.observeCost", { cost: 2 })}</span>
              </button>
            </div>
          </div>

          <div className="glass-panel flex flex-col gap-tight rounded-2xl p-panel">
            <span className="font-label text-kicker font-bold uppercase tracking-[0.12em] text-on-surface-variant">
              {t("actions.title")}
            </span>
            <div className="flex gap-tight">
              <button
                type="button"
                disabled={busy || !canPromote}
                title={canPromote ? t("actions.promote") : t("player.promoteTooYoung")}
                onClick={() => setPending("promote")}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-primary/30 bg-primary/12 px-3 py-2.5 font-label text-label font-bold text-primary transition-colors duration-quick hover:bg-primary/20 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <AppIcon name="north" className="text-sm" />
                <span>{t("actions.promote")}</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setPending("release")}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-outline-variant/40 bg-white/[0.02] px-3 py-2.5 font-label text-label font-bold text-on-surface-variant transition-colors duration-quick hover:border-error/40 hover:bg-error/10 hover:text-error disabled:cursor-not-allowed disabled:opacity-40"
              >
                <AppIcon name="person_remove" className="text-sm" />
                <span>{t("actions.release")}</span>
              </button>
            </div>
            {!canPromote ? (
              <p className="text-kicker text-outline">{t("player.promoteTooYoung")}</p>
            ) : null}
          </div>

          <Link
            href={"/" + locale + "/academy/squad"}
            className="glass-panel group flex items-center justify-between rounded-2xl p-panel transition-colors duration-quick hover:border-primary/40"
          >
            <span className="flex min-w-0 flex-col gap-micro">
              <span className="font-headline text-title font-bold text-on-surface">{t("player.back")}</span>
              <span className="text-label text-on-surface-variant">{academyName ?? t("title")}</span>
            </span>
            <span aria-hidden className="shrink-0 font-headline text-2xl leading-none text-outline transition-colors duration-quick group-hover:text-primary">
              ›
            </span>
          </Link>
        </aside>
      </div>

      <ConfirmDialog
        open={pending !== null}
        title={pending === "release" ? t("actions.release") : t("actions.promote")}
        body={
          pending === "promote"
            ? t("promoteConfirm", { name: detail.name })
            : t("releaseConfirm", { name: detail.name })
        }
        confirmLabel={t("confirm")}
        cancelLabel={t("cancel")}
        danger={pending === "release"}
        onConfirm={runAction}
        onCancel={() => setPending(null)}
      />

      {toast ? <Toast kind={toast.kind} text={toast.text} /> : null}
    </div>
  );
}
