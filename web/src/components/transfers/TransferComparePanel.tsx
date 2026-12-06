"use client";

import { AppIcon } from "@/components/icons/AppIcon";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { api, type TransferCompare } from "@/lib/api";
import { PotentialLevelLabel } from "@/components/PotentialLevelLabel";

interface Props {
  query: { auctionId: number | string } | { playerId: number };
  /** Current auction price; draws the "below / near / above market" marker. */
  currentPrice?: number;
  formatCurrency: (value: number) => string;
  /** Called with the stats once loaded (null when there are too few sales). */
  onStats?: (stats: TransferCompare["stats"]) => void;
  /** Rows shown before "show all". Default 5. */
  previewCount?: number;
}

/**
 * "Market reference" card (transfer-compare-plan.md §8): price stats for
 * recent comparable sales plus the list. Shows the search conditions so
 * players can see how the comparison was made.
 */
export default function TransferComparePanel({
  query,
  currentPrice,
  formatCurrency,
  onStats,
  previewCount = 5,
}: Props) {
  const t = useTranslations("transfers.compare");
  const tSkill = useTranslations("squad");
  const locale = useLocale();
  const key = "auctionId" in query ? `a:${query.auctionId}` : `p:${query.playerId}`;
  const [data, setData] = useState<TransferCompare | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setState("loading");
    setExpanded(false);
    api.transfers
      .compare(query, { signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return;
        setData(res);
        setState("ready");
        onStats?.(res.stats);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        console.error("Failed to load transfer compare", err);
        setState("error");
      });
    return () => controller.abort();
    // `query` is identified by `key`; re-run only when the target changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (state === "loading") {
    return <div className="h-24 animate-pulse rounded-xl bg-surface-container-high/60" />;
  }
  if (state === "error" || !data) {
    return <p className="text-label text-on-surface-variant">{t("error")}</p>;
  }

  const { stats, confidence, target, sales } = data;
  const skillName = (k: string) => {
    try {
      return tSkill(`skills.${k}`);
    } catch {
      return k;
    }
  };
  const conditions = [
    ...target.topSkills.map((s) => `${skillName(s.key)} ${s.range[0]}–${s.range[1]}`),
    t("ageCondition", { age: target.ageYears }),
  ];
  const position =
    stats && currentPrice !== undefined
      ? currentPrice < stats.p25
        ? "below"
        : currentPrice > stats.p75
          ? "above"
          : "near"
      : null;
  const shown = expanded ? sales : sales.slice(0, previewCount);

  return (
    <div className="flex flex-col gap-tight">
      <div className="flex items-center justify-between gap-tight">
        <div className="flex items-center gap-tight">
          <AppIcon name="analytics" className="text-sm text-primary" />
          <span className="font-label text-kicker font-bold uppercase tracking-[0.08em] text-on-surface-variant">
            {t("title")}
          </span>
        </div>
        <span className="text-kicker text-outline">{t(`ageGroup.${target.ageGroup}`)}</span>
      </div>

      <p className="text-kicker text-outline">
        {t("conditions")}: {conditions.join(" · ")}
        {target.ageGroup !== "veteran" ? (
          <>
            {" · "}
            {t("potential")} <PotentialLevelLabel level={target.potentialLevel} showNumber={false} />
          </>
        ) : null}
        {data.level >= 2 ? ` · ${t("relaxed")}` : ""}
      </p>

      {stats ? (
        <div
          className={
            "rounded-xl border border-outline-variant/30 bg-surface-container-high/50 p-tight" +
            (confidence === "low" ? " opacity-70" : "")
          }
        >
          <div className="flex items-baseline justify-between gap-tight">
            <span className="text-label text-on-surface-variant">{t("median")}</span>
            <span className="font-headline text-lg font-bold tabular-nums text-on-surface">
              {formatCurrency(stats.median)}
            </span>
          </div>
          <div className="mt-micro flex justify-between text-kicker tabular-nums text-outline">
            <span>
              {t("range")} {formatCurrency(stats.p25)} – {formatCurrency(stats.p75)}
            </span>
            <span>{t("samples", { n: stats.sampleSize, days: data.window.gameDays })}</span>
          </div>
          {position ? (
            <p
              className={
                "mt-micro text-kicker font-bold " +
                (position === "below"
                  ? "text-primary"
                  : position === "above"
                    ? "text-error"
                    : "text-on-surface-variant")
              }
            >
              {t(`position.${position}`)}
            </p>
          ) : null}
          {confidence === "low" ? (
            <p className="mt-micro text-kicker text-outline">{t("lowConfidence")}</p>
          ) : null}
        </div>
      ) : (
        <p className="text-label text-on-surface-variant">{t("none")}</p>
      )}

      {sales.length > 0 ? (
        <ul className="flex flex-col divide-y divide-outline-variant/20">
          {shown.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-tight py-1.5">
              <div className="min-w-0">
                {s.playerReleased ? (
                  <span className="block truncate text-label font-medium text-on-surface-variant">
                    {s.playerName}
                  </span>
                ) : (
                  <Link
                    href={`/${locale}/players/${s.playerId}`}
                    className="truncate text-label font-medium text-on-surface hover:text-primary"
                  >
                    {s.playerName}
                  </Link>
                )}
                <p className="truncate text-kicker text-outline">
                  {t("ageShort", { y: s.ageYears, d: s.ageDays })} · {t("potential")}{" "}
                  <PotentialLevelLabel level={s.potentialLevel} /> · {s.seller.name} → {s.buyer.name}
                </p>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-label font-bold tabular-nums text-on-surface">
                  {formatCurrency(s.price)}
                </p>
                <p className="text-kicker text-outline">
                  {t("daysAgo", { n: s.gameDaysAgo })}
                  {s.flags.includes("NO_COMPETITION") ? ` · ${t("flag.noCompetition")}` : ""}
                </p>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {sales.length > previewCount ? (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="self-start text-kicker font-bold text-primary hover:underline"
        >
          {expanded ? t("showLess") : t("showAll", { n: sales.length })}
        </button>
      ) : null}
    </div>
  );
}
