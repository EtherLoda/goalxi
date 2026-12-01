"use client";

import { AppIcon } from "@/components/icons/AppIcon";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";
import { TeamCrest } from "@/components/match/TeamCrest";
import { api, type Team, type StadiumSummary } from "@/lib/api";
import { formatFoundedDate } from "@/lib/format-datetime";
import { getMoraleTierInfo } from "@/lib/morale";
import { useCurrentTeamId } from "@/stores/gameStore";

type Locale = "en" | "zh";

export default function ClubOverviewPage() {
    const t = useTranslations("club.overview");
    const tCommon = useTranslations();
    const params = useParams();
    const { user, isLoading: authLoading } = useAuth();
    const currentTeamId = useCurrentTeamId();
    const locale = (params.locale as Locale) || "en";

    const [team, setTeam] = useState<Team | null>(null);
    const [stadium, setStadium] = useState<StadiumSummary | null>(null);
    const [isLoading, setIsLoading] = useState(true);

    useEffect(() => {
        if (!currentTeamId) return;
        let cancelled = false;
        Promise.all([
            api.teams.getById(currentTeamId).catch(() => null),
            api.stadium.getSummary(currentTeamId).catch(() => null),
        ])
            .then(([teamData, stadiumData]) => {
                if (cancelled) return;
                setTeam(teamData);
                setStadium(stadiumData);
                setIsLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [currentTeamId]);

    if (authLoading) {
        return (
            <div className="flex items-center justify-center min-h-[60vh]">
                <div className="font-headline text-sm font-bold uppercase tracking-widest text-on-surface-variant animate-pulse">
                    {tCommon("common.loading")}
                </div>
            </div>
        );
    }

    if (!user || !currentTeamId) {
        return (
            <div className="flex items-center justify-center min-h-[60vh]">
                <div className="font-headline text-sm font-bold uppercase tracking-widest text-error">
                    {tCommon("auth.loginRequired")}
                </div>
            </div>
        );
    }

    return (
        <div className="px-6 py-8 lg:px-10 lg:py-10 max-w-7xl mx-auto">
            <header className="mb-8 flex items-start gap-4">
                {team && <TeamCrest name={team.name} logo={team.logoUrl} tone="home" shape="square" size={72} />}
                <div className="min-w-0">
                    <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.3em] text-primary/70 mb-3">
                        <AppIcon name="apartment" className="text-base" />
                        <span>{t("eyebrow")}</span>
                    </div>
                    <h1 className="font-headline text-4xl font-black uppercase tracking-tight text-on-surface">
                        {team?.name ?? t("fallbackName")}
                    </h1>
                    <p className="font-body text-sm text-on-surface-variant mt-2 max-w-2xl">
                        {t("subtitle")}
                    </p>
                </div>
            </header>

            {isLoading ? (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="h-32 rounded-xl bg-surface-container/30 animate-pulse" />
                    <div className="h-32 rounded-xl bg-surface-container/30 animate-pulse" />
                    <div className="h-32 rounded-xl bg-surface-container/30 animate-pulse" />
                </div>
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="bg-surface-container-low rounded-xl p-6 border border-outline-variant/10">
                        <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-on-surface-variant mb-3">
                            <AppIcon name="stadium" className="text-base" />
                            <span>{t("stadium.title")}</span>
                        </div>
                        <div className="font-headline text-3xl font-black text-on-surface">
                            {stadium?.name ?? t("stadium.none")}
                        </div>
                        <div className="font-body text-xs text-on-surface-variant mt-2">
                            {t("stadium.capacity", {
                                n: stadium?.capacity?.toLocaleString(locale) ?? "—",
                            })}
                        </div>
                    </div>
                    {(() => {
                        const morale = getMoraleTierInfo(team?.moraleLevel);
                        return (
                            <div className="bg-surface-container-low rounded-xl p-6 border border-outline-variant/10">
                                <div className="flex items-center justify-between gap-2 mb-3">
                                    <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-on-surface-variant">
                                        <AppIcon name="local_fire_department" className="text-base" />
                                        <span>{t("morale.title")}</span>
                                    </div>
                                    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-bold tabular-nums ${morale.chipClass}`}>
                                        {morale.level} / 10
                                    </span>
                                </div>
                                <div className={`font-headline text-3xl font-black ${morale.textClass}`}>
                                    {morale.label[locale]}
                                </div>
                                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10">
                                    <div
                                        className={`h-full rounded-full transition-all ${morale.barClass}`}
                                        style={{ width: `${(morale.level / 10) * 100}%` }}
                                    />
                                </div>
                                <p className="font-body text-xs text-on-surface-variant mt-2">
                                    {t("morale.subtitle")}
                                </p>
                            </div>
                        );
                    })()}
                    <div className="bg-surface-container-low rounded-xl p-6 border border-outline-variant/10">
                        <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-on-surface-variant mb-3">
                            <AppIcon name="info" className="text-base" />
                            <span>{t("info.title")}</span>
                        </div>
                        <div className="font-body text-sm text-on-surface space-y-1">
                            {(team?.country || team?.nationality) && (
                                <div>
                                    <span className="text-on-surface-variant">{t("info.country")}: </span>
                                    {team.country ?? team.nationality}
                                </div>
                            )}
                            {team?.province && (
                                <div>
                                    <span className="text-on-surface-variant">{t("info.province")}: </span>
                                    {team.province}
                                </div>
                            )}
                            {(() => {
                                const founded = formatFoundedDate(
                                    team?.managerSince,
                                    team?.foundedYear,
                                    { locale },
                                );
                                return founded ? (
                                    <div>
                                        <span className="text-on-surface-variant">{t("info.founded")}: </span>
                                        {founded}
                                    </div>
                                ) : null;
                            })()}
                            {!team?.province && !team?.country && !team?.managerSince && team?.foundedYear == null && (
                                <div className="text-on-surface-variant italic">{t("info.empty")}</div>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
