"use client";

import clsx from "clsx";
import { AppIcon } from "@/components/icons/AppIcon";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { PotentialLevelLabel } from "@/components/PotentialLevelLabel";
import {
  api,
  type AcademyObservationReveal,
  type AcademyPlayerDetail,
  type AcademySkillReveal,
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
  const [guideOpen, setGuideOpen] = useState(false);
  const [lastReveal, setLastReveal] = useState<
    (AcademyObservationReveal & { kind: "physical" | "review" }) | null
  >(null);
  const [sessionReveals, setSessionReveals] = useState<AcademySkillReveal[]>([]);
  const [highlight, setHighlight] = useState<AcademyObservationReveal | null>(null);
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

  useEffect(() => {
    if (!highlight) return;
    const id = setTimeout(() => setHighlight(null), 5000);
    return () => clearTimeout(id);
  }, [highlight]);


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
      const revealed = result.revealed ?? null;
      if (revealed) {
        setLastReveal({ ...revealed, kind });
        setHighlight(revealed);
        if (revealed.skill) {
          const { key, side } = revealed.skill;
          setSessionReveals((prev) =>
            prev.some((r) => r.skill === key && r.side === side)
              ? prev
              : [...prev, { skill: key, side }],
          );
        }
      }
      if (kind === "physical" && revealed?.skill) {
        setToast({
          kind: "success",
          text: t("player.observedPhysicalDetail", {
            skill: tSkills(revealed.skill.key),
            value: revealed.skill.value,
          }),
        });
      } else if (kind === "review" && revealed?.skill) {
        setToast({
          kind: "success",
          text: t("player.observedReviewDetail", {
            skill: tSkills(revealed.skill.key),
            value: revealed.skill.value,
          }),
        });
      } else {
        setToast({
          kind: "success",
          text: kind === "physical" ? t("player.observedPhysical") : t("player.observedReview"),
        });
      }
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
  const allCurrentKnown =
    detail.skills.length > 0 && detail.skills.every((s) => s.current !== null);
  const potentialHighlighted = highlight?.potentialLevel != null;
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

                  <span
                    className={clsx(
                      "inline-flex items-center gap-1.5 rounded-full border px-tight py-micro font-label text-kicker transition-all duration-500 motion-reduce:transition-none",
                      potentialHighlighted
                        ? "border-signal-gold/50 bg-signal-gold/15 ring-1 ring-signal-gold/40 shadow-[0_0_16px_rgba(251,191,36,0.22)]"
                        : detail.potentialKnown
                          ? "border-primary/25 bg-primary/[0.08]"
                          : "border-white/[0.08] bg-white/[0.04]",
                    )}
                  >
                    <span className="uppercase tracking-[0.08em] text-outline">{t("player.potential")}</span>
                    {potentialHighlighted ? (
                      <span className="rounded bg-signal-gold/25 px-1 py-px text-[9px] font-black leading-none tracking-wider text-signal-gold animate-pulse">
                        NEW
                      </span>
                    ) : null}
                    <span
                      className={clsx(
                        "font-bold",
                        potentialHighlighted
                          ? "text-signal-gold"
                          : detail.potentialKnown
                            ? "text-primary"
                            : "text-on-surface-variant",
                      )}
                    >
                      <PotentialLevelLabel level={detail.potentialLevel} fallback={t("player.unknown")} />
                    </span>
                  </span>

                  {detail.isGoalkeeper ? (
                    <span className="rounded-md border border-secondary/30 bg-secondary/10 px-1.5 py-0.5 font-label text-kicker font-bold uppercase tracking-[0.08em] text-secondary">
                      GK
                    </span>
                  ) : null}
                </div>

                <div className="mt-tight flex flex-wrap items-start gap-x-gutter gap-y-tight">
                  <MetaCell label={t("age")}>{tCommon("ageFormat", { y: detail.age, d: detail.ageDays })}</MetaCell>
                  {showClubTenureRow ? (
                    <MetaCell label={tProfile("joinedAt")}>
                      {(() => {
                        const tenureText = tenure
                          ? tenure.seasons > 0
                            ? tProfile("tenureSeasonsDays", {
                                s: tenure.seasons,
                                d: tenure.days,
                              })
                            : tProfile("tenureDays", { d: tenure.days })
                          : null;
                        const label =
                          joinedDateLabel && tenureText
                            ? tProfile("joinedWithTenure", {
                                date: joinedDateLabel,
                                tenure: tenureText,
                              })
                            : joinedDateLabel ?? tenureText ?? "—";
                        return tenure && tenure.seasons > 0 ? (
                          <Tooltip
                            label={tProfile("tenureTotalDays", {
                              days: tenure.totalDays,
                            })}
                          >
                            <span className="tabular-nums text-on-surface">
                              {label}
                            </span>
                          </Tooltip>
                        ) : (
                          <span className="tabular-nums text-on-surface">
                            {label}
                          </span>
                        );
                      })()}
                    </MetaCell>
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
                highlightedSkill={highlight?.skill ?? null}
                recentReveals={[...(detail.recentReveals ?? []), ...sessionReveals]}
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
            <div className="flex items-center justify-between gap-2">
              <span className="font-headline text-title font-bold text-on-surface">{t("player.observeTitle")}</span>
              <button
                type="button"
                onClick={() => setGuideOpen(true)}
                className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/[0.03] px-2 py-1 font-label text-[10px] font-bold uppercase tracking-wider text-on-surface-variant transition-colors duration-quick hover:border-primary/40 hover:text-primary"
              >
                <AppIcon name="info" className="text-[13px]" />
                <span>{t("player.observeDetailsCta")}</span>
              </button>
            </div>
            <div className="mt-1.5 flex items-center gap-1.5">
              {Array.from({ length: observationMax }, (_, i) => i).map((i) => (
                <span key={i} className={"h-2 w-2 rounded-full " + (i < observationPoints ? "bg-primary" : "bg-white/10")} />
              ))}
              <span className="ml-1 font-label text-kicker tabular-nums text-outline">
                {t("player.observePoints", { points: observationPoints, max: observationMax })}
              </span>
            </div>
            <div className="mt-panel flex gap-tight">
              <button
                type="button"
                disabled={busy || observationPoints < 1 || allCurrentKnown}
                title={allCurrentKnown ? t("player.observeAllCurrentKnown") : undefined}
                onClick={() => observe("physical")}
                className="flex-1 rounded-lg border border-outline-variant/40 px-2 py-2 font-label text-kicker font-bold uppercase tracking-[0.08em] text-on-surface transition-colors duration-quick hover:border-primary/40 hover:text-primary disabled:cursor-not-allowed disabled:opacity-30"
              >
                {t("player.observePhysical")}
                <span className="ml-1 text-outline">{t("player.observeCost", { cost: 1 })}</span>
              </button>
              <button
                type="button"
                disabled={busy || observationPoints < 2 || detail.potentialKnown}
                title={detail.potentialKnown ? t("player.observePotentialKnown") : undefined}
                onClick={() => observe("review")}
                className="flex-1 rounded-lg border border-outline-variant/40 px-2 py-2 font-label text-kicker font-bold uppercase tracking-[0.08em] text-on-surface transition-colors duration-quick hover:border-signal-gold/40 hover:text-signal-gold disabled:cursor-not-allowed disabled:opacity-30"
              >
                {t("player.observeReview")}
                <span className="ml-1 text-outline">{t("player.observeCost", { cost: 2 })}</span>
              </button>
            </div>

            {lastReveal ? (
              <div
                className={clsx(
                  "mt-3 rounded-xl border px-3 py-2.5 text-[12px]",
                  lastReveal.kind === "review"
                    ? "border-signal-gold/30 bg-signal-gold/[0.08]"
                    : "border-primary/30 bg-primary/[0.08]",
                )}
              >
                <div className="flex items-center gap-1.5 font-label text-[10px] font-black uppercase tracking-wider">
                  <AppIcon
                    name={lastReveal.kind === "review" ? "play_circle" : "fitness_center"}
                    className={clsx(
                      "text-[14px]",
                      lastReveal.kind === "review" ? "text-signal-gold" : "text-primary",
                    )}
                  />
                  <span className={lastReveal.kind === "review" ? "text-signal-gold" : "text-primary"}>
                    {lastReveal.kind === "review"
                      ? t("player.observeResultReview")
                      : t("player.observeResultPhysical")}
                  </span>
                </div>
                <ul className="mt-1.5 space-y-1 text-on-surface">
                  {lastReveal.potentialLevel != null ? (
                    <li className="flex items-center justify-between gap-2">
                      <span className="text-on-surface-variant">{t("player.potential")}</span>
                      <span className="font-headline font-bold text-signal-gold">
                        <PotentialLevelLabel level={lastReveal.potentialLevel} />
                      </span>
                    </li>
                  ) : null}
                  {lastReveal.skill ? (
                    <li className="flex items-center justify-between gap-2">
                      <span className="text-on-surface-variant">
                        {tSkills(lastReveal.skill.key)} ·{" "}
                        {lastReveal.skill.side === "potential"
                          ? t("player.observeSidePotential")
                          : t("player.observeSideCurrent")}
                      </span>
                      <span
                        className={clsx(
                          "font-headline font-black tabular-nums",
                          lastReveal.skill.side === "potential"
                            ? "text-signal-gold"
                            : "text-primary",
                        )}
                      >
                        {lastReveal.skill.value}
                      </span>
                    </li>
                  ) : null}
                </ul>
              </div>
            ) : null}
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

      <ObserveGuideModal open={guideOpen} onClose={() => setGuideOpen(false)} />

      {toast ? <Toast kind={toast.kind} text={toast.text} /> : null}
    </div>
  );
}

function ObserveGuideModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const t = useTranslations("youth.academy");

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="observe-guide-title"
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-md overflow-hidden rounded-2xl border border-white/10 bg-surface-container-high shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-white/5 p-5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
              <AppIcon name="visibility" className="text-lg" />
            </span>
            <div>
              <h2 id="observe-guide-title" className="font-headline text-lg font-black text-on-surface">
                {t("player.observeGuideTitle")}
              </h2>
              <p className="text-[11px] text-on-surface-variant">{t("player.observeGuideSubtitle")}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("cancel")}
            className="rounded-lg p-1 text-on-surface-variant transition-colors hover:text-on-surface"
          >
            <AppIcon name="close" className="text-base" />
          </button>
        </div>

        <div className="space-y-3 p-5">
          <div className="rounded-xl border border-primary/20 bg-primary/[0.05] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-headline text-sm font-bold text-primary">
                <AppIcon name="fitness_center" className="text-base" />
                <span>{t("player.observePhysical")}</span>
              </div>
              <span className="rounded-md bg-primary/15 px-2 py-0.5 font-label text-[10px] font-bold text-primary">
                {t("player.observeCost", { cost: 1 })}
              </span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-on-surface-variant">
              {t("player.observeGuidePhysicalDesc")}
            </p>
          </div>

          <div className="rounded-xl border border-signal-gold/25 bg-signal-gold/[0.05] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-headline text-sm font-bold text-signal-gold">
                <AppIcon name="play_circle" className="text-base" />
                <span>{t("player.observeReview")}</span>
              </div>
              <span className="rounded-md bg-signal-gold/15 px-2 py-0.5 font-label text-[10px] font-bold text-signal-gold">
                {t("player.observeCost", { cost: 2 })}
              </span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-on-surface-variant">
              {t("player.observeGuideReviewDesc")}
            </p>
          </div>

          <div className="flex items-start gap-2 rounded-xl border border-white/[0.06] bg-surface-container/60 px-3.5 py-2.5 text-[11px] leading-relaxed text-on-surface-variant">
            <AppIcon name="info" className="mt-0.5 shrink-0 text-sm text-outline" />
            <span>{t("player.observeGuideBudgetNote")}</span>
          </div>
        </div>

        <div className="flex justify-end border-t border-white/5 px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-primary px-4 py-2 font-label text-[11px] font-bold uppercase tracking-wider text-on-primary transition-opacity hover:opacity-90"
          >
            {t("player.observeGuideClose")}
          </button>
        </div>
      </div>
    </div>
  );
}
