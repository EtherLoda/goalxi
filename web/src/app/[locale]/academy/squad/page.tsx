"use client";

import clsx from "clsx";
import { AppIcon } from "@/components/icons/AppIcon";
import Link from "next/link";
import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { OwnTeamOnlyNotice, useOwnTeamAccess } from "@/components/OwnTeamOnlyNotice";
import { PotentialLevelLabel } from "@/components/PotentialLevelLabel";
import {
  api,
  type AcademyOverview,
  type AcademyPlayer,
} from "@/lib/api";
import { AcademyFoundPanel } from "@/components/academy/AcademyFound";
import { Toast, AcademyLoading, AcademyIdChip } from "@/components/academy/AcademyUi";
import { AcademySkillGrid, FogLegend } from "@/components/academy/AcademyFog";
import { AcademyListSkeleton, AcademyPlayerRow } from "@/components/academy/AcademyPlayerList";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { KickerLabel } from "@/components/ui/KickerLabel";
import { Tooltip } from "@/components/ui/Tooltip";
import { MetaCell } from "@/components/player/profile/player-profile-primitives";
import { splitClubTenure } from "@/lib/club-tenure";
import { formatDate } from "@/lib/format-datetime";
import { displayPlayerName, playerInitials } from "@/lib/player-name";

type SortKey = "age" | "awareness" | "slot";

function HeaderStat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex flex-col items-end gap-0.5">
      <span className="font-headline text-title font-black leading-none tabular-nums text-on-surface">{value}</span>
      <span className="font-label text-kicker uppercase tracking-[0.12em] text-outline">{label}</span>
    </div>
  );
}

function SquadPage() {
  return (
    <Suspense
      fallback={<AcademyLoading />}
    >
      <SquadPageInner />
    </Suspense>
  );
}

function SquadPageInner() {
  const t = useTranslations("youth.academy");
  const tSkills = useTranslations("squad.skills");
  const tCommon = useTranslations("common");
  const tProfile = useTranslations("player_profile");
  const locale = useLocale();
  const { isOwnTeam } = useOwnTeamAccess();

  const [overview, setOverview] = useState<AcademyOverview | null>(null);
  const [players, setPlayers] = useState<AcademyPlayer[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [slots, setSlots] = useState<number[]>([]);
  const [loading, setLoading] = useState(true);
  const [sortKey, setSortKey] = useState<SortKey>("awareness");
  const [toast, setToast] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const load = useCallback(async () => {
    const ov = await api.academy.overview();
    setOverview(ov);
    if (!ov.academy) {
      setPlayers([]);
      return;
    }
    const roster = await api.academy.players();
    setPlayers(roster);
    setSlots(ov.academy.slots.slice(0, 3));
    setSelectedId((prev) =>
      prev !== null && roster.some((p) => p.id === prev) ? prev : null,
    );
  }, []);

  useEffect(() => {
    if (!isOwnTeam) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    load()
      .catch((err: unknown) => {
        if (!cancelled) {
          setToast({
            kind: "error",
            text: err instanceof Error ? err.message : t("errors.load"),
          });
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOwnTeam, load]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(id);
  }, [toast]);

  const sorted = useMemo(() => {
    const list = [...players];
    if (sortKey === "age") {
      list.sort((a, b) => a.age - b.age || a.ageDays - b.ageDays);
    } else if (sortKey === "slot") {
      const index = (id: number) => {
        const at = slots.indexOf(id);
        return at < 0 ? 99 : at;
      };
      list.sort((a, b) => index(a.id) - index(b.id) || a.age - b.age);
    } else {
      list.sort((a, b) => b.awareness - a.awareness || a.age - b.age);
    }
    return list;
  }, [players, slots, sortKey]);

  const selected = players.find((p) => p.id === selectedId) ?? null;
  const selectedTenure =
    selected && selected.daysAtClub != null
      ? splitClubTenure(selected.daysAtClub)
      : null;
  const selectedJoinedDate =
    selected && selected.joinedAt
      ? formatDate(selected.joinedAt, { locale, timeZone: "UTC" })
      : null;



  if (!isOwnTeam) {
    return <OwnTeamOnlyNotice message={t("ownTeamOnly")} />;
  }

  const academy = overview?.academy;

  if (!loading && !academy) {
    return <AcademyFoundPanel onFounded={load} />;
  }

  const counts = overview?.counts;

  return (
    <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-gutter p-4 md:p-6">
      {/* Same strip as the senior /teams/squad header: compact, one row. */}
      <header className="glass-panel flex flex-wrap items-center justify-between gap-x-gutter gap-y-tight rounded-2xl px-panel py-2.5">
        <div className="flex min-w-0 items-center gap-tight">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary">
            <AppIcon name="groups" className="text-body" />
          </span>
          <div className="flex min-w-0 flex-col gap-0.5">
            <div className="flex min-w-0 items-center gap-2">
              <h1 className="truncate font-headline text-title font-bold text-on-surface">
                {academy?.name ?? t("title")}
              </h1>
              {academy?.id ? <AcademyIdChip id={academy.id} /> : null}
            </div>
            <KickerLabel>{t("title")}</KickerLabel>
          </div>
        </div>

        <div className="flex items-center gap-gutter">
          <HeaderStat label={t("capacity")} value={(counts?.total ?? 0) + "/" + (academy?.capacity ?? 0)} />
        </div>
      </header>

      <div className="grid grid-cols-1 items-start gap-section lg:grid-cols-[360px_minmax(0,1fr)]">
        <GlassPanel
          size="sm"
          className="flex flex-col lg:sticky lg:top-4 lg:max-h-[calc(100dvh-140px)]"
        >
          <div className="mb-tight flex items-center justify-between gap-2">
            <div className="flex items-baseline gap-2">
              <KickerLabel>{t("roster")}</KickerLabel>
              <span className="font-label text-kicker tabular-nums text-outline">{players.length}</span>
            </div>
            <label className="flex items-center gap-1.5 font-label text-kicker uppercase tracking-[0.12em] text-outline">
              <span>{t("sort")}</span>
              <select
                value={sortKey}
                onChange={(event) => setSortKey(event.target.value as SortKey)}
                className="rounded border border-outline-variant/30 bg-surface px-1.5 py-1 font-label text-kicker uppercase tracking-[0.12em] text-on-surface focus:border-primary/40 focus:outline-none"
              >
                <option value="age">{t("sortAge")}</option>
                <option value="awareness">{t("sortAwareness")}</option>
              </select>
            </label>
          </div>
          <div className="custom-scrollbar min-h-0 flex-1 space-y-tight overflow-y-auto pr-1">
            {loading ? (
              <AcademyListSkeleton />
            ) : sorted.length === 0 ? (
              <div className="py-14 text-center">
                <AppIcon name="school" className="text-3xl text-outline" />
                <p className="mt-3 font-headline text-sm text-on-surface-variant">{t("emptyRoster")}</p>
              </div>
            ) : (
              sorted.map((player) => (
                <AcademyPlayerRow
                  key={player.id}
                  player={player}
                  selected={player.id === selectedId}
                  onSelect={() => setSelectedId(player.id)}
                />
              ))
            )}
          </div>
        </GlassPanel>

        <GlassPanel className="lg:sticky lg:top-4 lg:max-h-[calc(100dvh-140px)] lg:overflow-y-auto">
          {!selected ? (
            <>
              <div className="py-16 text-center">
                <AppIcon name="person" className="text-3xl text-outline" />
                <p className="mt-3 font-headline text-sm text-on-surface-variant">{t("pickHint")}</p>
                <p className="mt-1 font-headline text-xs text-outline">{t("fogHint")}</p>
              </div>
            </>
          ) : (
            <div className="flex flex-col gap-section">
              <div className="flex flex-col gap-gutter sm:flex-row">
                <div className="flex h-24 w-24 shrink-0 items-center justify-center rounded-2xl border border-primary/20 bg-primary/10 font-headline text-2xl font-black text-primary">
                  {playerInitials(selected.name, selected.latinName)}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="truncate font-headline text-2xl font-black leading-none tracking-tight text-on-surface">
                      {displayPlayerName(selected, locale)}
                    </h2>
                    <span className="rounded-full border border-outline-variant/25 px-2 py-0.5 font-label text-kicker tabular-nums text-outline">
                      {"#" + String(selected.id).padStart(8, "0")}
                    </span>
                  </div>
                  <div className="mt-tight flex flex-wrap items-center gap-tight">
                    <span
                      className={clsx(
                        "inline-flex items-center gap-1.5 rounded-full border px-tight py-micro font-label text-kicker",
                        selected.potentialKnown
                          ? "border-primary/25 bg-primary/[0.08]"
                          : "border-white/[0.08] bg-white/[0.04]",
                      )}
                    >
                      <span className="uppercase tracking-[0.08em] text-outline">
                        {t("player.potential")}
                      </span>
                      <span
                        className={clsx(
                          "font-bold",
                          selected.potentialKnown
                            ? "text-primary"
                            : "text-on-surface-variant",
                        )}
                      >
                        <PotentialLevelLabel
                          level={selected.potentialLevel}
                          fallback={t("potentialUnknown")}
                        />
                      </span>
                    </span>
                    {selected.isGoalkeeper ? (
                      <span className="rounded-md border border-secondary/30 bg-secondary/10 px-1.5 py-0.5 font-label text-kicker font-bold uppercase tracking-[0.08em] text-secondary">
                        GK
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-tight flex flex-wrap items-start gap-x-gutter gap-y-tight">
                    <MetaCell label={t("age")}>
                      {tCommon("ageFormat", { y: selected.age, d: selected.ageDays })}
                    </MetaCell>
                    {selectedJoinedDate || selectedTenure ? (
                      <MetaCell label={tProfile("joinedAt")}>
                        {(() => {
                          const tenureText = selectedTenure
                            ? selectedTenure.seasons > 0
                              ? tProfile("tenureSeasonsDays", {
                                  s: selectedTenure.seasons,
                                  d: selectedTenure.days,
                                })
                              : tProfile("tenureDays", { d: selectedTenure.days })
                            : null;
                          const label =
                            selectedJoinedDate && tenureText
                              ? tProfile("joinedWithTenure", {
                                  date: selectedJoinedDate,
                                  tenure: tenureText,
                                })
                              : selectedJoinedDate ?? tenureText ?? "—";
                          return selectedTenure && selectedTenure.seasons > 0 ? (
                            <Tooltip
                              label={tProfile("tenureTotalDays", {
                                days: selectedTenure.totalDays,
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


              <div>
                <div className="mb-tight flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-headline text-body font-bold text-on-surface">
                    {t("skills")}
                  </h3>
                  <FogLegend />
                </div>
                <AcademySkillGrid
                  skills={selected.skills}
                  isGoalkeeper={selected.isGoalkeeper}
                  nameOf={(key) => tSkills(key)}
                  recentReveals={selected.recentReveals}
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href={"/" + locale + "/academy/squad/" + selected.id}
                  className="inline-flex items-center gap-1 rounded-full border border-white/10 px-2.5 py-1 font-label text-[10px] font-black uppercase tracking-[0.14em] text-on-surface-variant transition-colors hover:border-primary/40 hover:text-primary"
                >
                  {t("actions.detail")}
                  <AppIcon name="chevron_right" className="text-[12px]" />
                </Link>
              </div>

              {selected.lastTraining ? (
                <div className="rounded-xl bg-surface-container/60 px-tight py-2 font-label text-kicker uppercase tracking-[0.12em] text-outline">
                  {t("lastTraining")}:{" "}
                  <span className="text-primary/80">
                    {selected.lastTraining.skillKey
                      ? tSkills(selected.lastTraining.skillKey) + " +" + selected.lastTraining.tp.toFixed(1)
                      : t("never")}
                  </span>
                </div>
              ) : null}
            </div>
          )}
        </GlassPanel>
      </div>


      {toast ? <Toast kind={toast.kind} text={toast.text} /> : null}
    </div>
  );
}

export default SquadPage;
