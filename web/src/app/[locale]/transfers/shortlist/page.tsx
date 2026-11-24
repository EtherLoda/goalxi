"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useAuth } from "@/contexts/AuthContext";
import { api, type ShortlistRow, type TransferShortlist } from "@/lib/api";
import TransferNav from "@/components/transfers/TransferNav";
import { AppIcon, type MaterialIconName } from "@/components/icons/AppIcon";
import { useTransferWatchlist } from "@/lib/transfer-watchlist";
import { TeamViewLink } from "@/components/transfers/TeamViewLink";

/**
 * Shortlist, one page (2026-11-24). Six groups from `GET /transfer/shortlist`:
 *   竞价中 · 意向·竞价中 · 出售中 · 竞价成交 (48h) · 已出售 (48h) · 意向·已结束 (48h)
 * Each row: player · PWI · price (+ my bid when outbid) · leader / buyer · time.
 */
const EMPTY: TransferShortlist = {
  bidding: [], watching: [], selling: [], settled: [], sold: [], watchEnded: [],
};

type GroupKey = keyof TransferShortlist;
const GROUPS: Array<{ key: GroupKey; live: boolean; icon: MaterialIconName }> = [
  { key: "bidding", live: true, icon: "gavel" },
  { key: "watching", live: true, icon: "local_fire_department" },
  { key: "selling", live: true, icon: "storefront" },
  { key: "settled", live: false, icon: "handshake" },
  { key: "sold", live: false, icon: "sell" },
  { key: "watchEnded", live: false, icon: "history" },
];

export default function ShortlistPage() {
  const t = useTranslations();
  const { team } = useAuth();
  const params = useParams();
  const locale = params.locale as string;
  const [data, setData] = useState<TransferShortlist>(EMPTY);
  const [isLoading, setIsLoading] = useState(true);
  const [, setTick] = useState(0);
  const watchlist = useTransferWatchlist(team?.id);

  const fetchData = useCallback(async () => {
    if (!team) return;
    try {
      setData(await api.transfers.getShortlist());
    } catch (err) {
      console.error(t("shortlist.failedToLoad"), err);
    } finally {
      setIsLoading(false);
    }
  }, [team, t]);

  useEffect(() => {
    fetchData();
    // Prices move while the page is open; refresh every 30s.
    const id = window.setInterval(() => {
      setTick((n) => n + 1);
      fetchData();
    }, 30_000);
    return () => window.clearInterval(id);
  }, [fetchData]);

  const money = (v: number) => `${t("common.currencySymbol")}${v.toLocaleString()}`;

  const timeCell = (row: ShortlistRow, live: boolean) => {
    if (live) {
      const diff = new Date(row.expiresAt).getTime() - Date.now();
      if (diff <= 0) return <Pill tone="muted">{t("shortlist.settling")}</Pill>;
      const h = Math.floor(diff / 3_600_000);
      const m = Math.floor((diff % 3_600_000) / 60_000);
      const text = h >= 24 ? `${Math.floor(h / 24)}d ${h % 24}h` : `${h}h ${m}m`;
      return <Pill tone={diff < 3_600_000 ? "danger" : "muted"}>{text}</Pill>;
    }
    const ago = Math.max(0, Date.now() - new Date(row.endedAt ?? row.expiresAt).getTime());
    const hours = Math.floor(ago / 3_600_000);
    return (
      <span className="font-label text-kicker tabular-nums text-outline">
        {hours < 1 ? t("shortlist.justEnded") : t("shortlist.hoursAgo", { h: hours })}
      </span>
    );
  };

  const outcomeChip = (o: ShortlistRow["outcome"]) => {
    const tone: Record<ShortlistRow["outcome"], string> = {
      leading: "bg-primary/15 text-primary",
      outbid: "bg-danger/15 text-danger",
      watching: "bg-orange-400/15 text-orange-400",
      selling: "bg-surface-container-high text-on-surface-variant",
      bought: "bg-primary/15 text-primary",
      lost: "bg-danger/10 text-danger",
      sold: "bg-primary/15 text-primary",
      unsold: "bg-surface-container-high text-outline",
      ended: "bg-surface-container-high text-outline",
    };
    return (
      <span className={`whitespace-nowrap rounded-full px-tight py-0.5 font-label text-kicker font-bold ${tone[o]}`}>
        {t(`shortlist.outcome.${o}`)}
      </span>
    );
  };

  const leaderCell = (row: ShortlistRow) => {
    if (row.outcome === "unsold") return <span className="text-outline">—</span>;
    if (!row.leaderTeamId) return <span className="text-outline">{t("shortlist.noBidsYet")}</span>;
    if (row.leaderTeamId === team?.id) return <span className="font-bold text-primary">{t("shortlist.me")}</span>;
    return <TeamViewLink teamId={row.leaderTeamId} name={row.leaderTeamName} className="text-on-surface" />;
  };

  const total = GROUPS.reduce((n, g) => n + data[g.key].length, 0);

  return (
    // Same 1480px frame as the market and history pages so the shared
    // TransferNav sits at the exact same spot on all three; the list itself
    // stays 960px wide inside it.
    <div className="mx-auto w-full max-w-[1480px] p-4 md:p-6">
      <header className="mb-gutter flex flex-wrap items-end justify-between gap-tight">
        <div className="min-w-0">
          <p className="font-label text-kicker font-bold uppercase tracking-[0.14em] text-primary">
            {t("transfers.title")}
          </p>
          <h1 className="mt-1 font-headline text-2xl font-black tracking-tight text-on-surface">
            {t("transfers.nav.shortlist")}
          </h1>
          <p className="mt-1 font-label text-label text-on-surface-variant">{t("shortlist.retentionHint")}</p>
        </div>
        <TransferNav />
      </header>

      <div className="max-w-[960px]">
      {isLoading ? (
        <div className="space-y-2">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-12 animate-pulse rounded-xl bg-surface-container" />
          ))}
        </div>
      ) : total === 0 ? (
        <div className="flex flex-col items-center rounded-xl border border-dashed border-outline-variant/40 px-panel py-section text-center font-label text-label text-on-surface-variant">
          <AppIcon name="local_fire_department" className="mb-2 text-xl text-outline" />
          <div>{t("shortlist.allEmpty")}</div>
          <Link href={`/${locale}/transfers`} className="mt-2 font-bold text-primary hover:underline">
            {t("shortlist.goMarket")}
          </Link>
        </div>
      ) : (
        GROUPS.filter((g) => data[g.key].length > 0).map((g) => (
          <section key={g.key} className="mb-section">
            <div className="mb-tight flex items-center gap-micro">
              <AppIcon name={g.icon} className="text-sm text-on-surface-variant" />
              <h2 className="font-label text-kicker font-bold uppercase tracking-widest text-on-surface-variant">
                {t(`shortlist.group.${g.key}`)}
              </h2>
              <span className="font-label text-kicker tabular-nums text-outline">{data[g.key].length}</span>
              {!g.live ? <span className="ml-auto font-label text-[10px] text-outline">{t("shortlist.keep48h")}</span> : null}
            </div>
            <div className="overflow-hidden rounded-xl border border-white/[0.06] bg-surface-container-low">
              <div className="grid grid-cols-[minmax(0,1fr)_64px_128px_minmax(0,160px)_88px_96px] gap-x-6 border-b border-white/[0.05] px-panel py-1.5 font-label text-[10px] uppercase tracking-wider text-outline">
                <span>{t("shortlist.col.player")}</span>
                <span className="text-center">PWI</span>
                <span className="text-right">{g.live ? t("shortlist.col.price") : t("shortlist.col.finalPrice")}</span>
                <span>{g.live ? t("shortlist.col.leader") : t("shortlist.col.buyer")}</span>
                <span className="text-center">{t("shortlist.col.status")}</span>
                <span className="text-right">{g.live ? t("shortlist.col.timeLeft") : t("shortlist.col.ended")}</span>
              </div>
              <div className="divide-y divide-white/[0.05]">
                {data[g.key].map((row) => (
                  <div
                    key={row.auctionId}
                    className={`grid grid-cols-[minmax(0,1fr)_64px_128px_minmax(0,160px)_88px_96px] items-center gap-x-6 px-panel py-2 transition-colors hover:bg-white/[0.03] ${
                      g.live ? "" : "opacity-75"
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-tight">
                      <div
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] font-headline text-xs font-black text-on-surface"
                        style={{ background: "linear-gradient(135deg, #00e47926, #00e4790a)" }}
                        aria-hidden="true"
                      >
                        {row.name.split(" ").map((n) => n[0]).join("").slice(0, 2)}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-micro">
                          <Link
                            href={`/${locale}/players/${row.playerId}`}
                            className="truncate font-headline text-label font-bold text-on-surface hover:text-primary"
                          >
                            {row.name}
                          </Link>
                          {row.watched && row.outcome !== "watching" && row.outcome !== "ended" ? (
                            <AppIcon name="local_fire_department" className="fill-current text-xs text-orange-400" />
                          ) : null}
                        </div>
                        <div className="flex min-w-0 items-center gap-micro truncate font-label text-kicker text-on-surface-variant">
                          <span className="shrink-0">
                            {[t("common.ageFormat", { y: row.age, d: row.ageDays }), row.position].filter(Boolean).join(" · ")}
                          </span>
                          {g.key === "selling" || g.key === "sold" || !row.sellerTeamName ? null : (
                            <>
                              <span className="shrink-0">·</span>
                              <TeamViewLink teamId={row.sellerTeamId} name={row.sellerTeamName} />
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                    <span className="text-center font-headline text-label font-bold tabular-nums text-on-surface">
                      {row.pwi.toLocaleString()}
                    </span>
                    <div className="text-right">
                      <div className="font-headline text-label font-bold tabular-nums text-on-surface">
                        {row.outcome === "unsold" ? money(row.startPrice) : money(row.price)}
                      </div>
                      {row.outcome === "outbid" && row.myBid !== null ? (
                        <div className="font-label text-[10px] tabular-nums text-danger">
                          {t("shortlist.myBid", { amount: money(row.myBid) })}
                        </div>
                      ) : g.key === "selling" ? (
                        <div className="font-label text-[10px] tabular-nums text-outline">
                          {t("shortlist.bidsCount", { count: row.bidCount })}
                        </div>
                      ) : null}
                    </div>
                    <div className="min-w-0 truncate font-label text-label">{leaderCell(row)}</div>
                    <div className="flex justify-center">{outcomeChip(row.outcome)}</div>
                    <div className="flex items-center justify-end gap-micro">
                      {timeCell(row, g.live)}
                      {g.key === "watching" || g.key === "watchEnded" ? (
                        <button
                          type="button"
                          onClick={async () => {
                            await watchlist.remove(row.auctionId);
                            fetchData();
                          }}
                          title={t("transfers.watch.remove")}
                          className="flex h-6 w-6 items-center justify-center rounded-md text-orange-400 hover:bg-white/[0.06]"
                        >
                          <AppIcon name="local_fire_department" className="fill-current text-xs" />
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        ))
      )}
      </div>
    </div>
  );
}

function Pill({ tone, children }: { tone: "muted" | "danger"; children: ReactNode }) {
  return (
    <span
      className={`rounded-md px-tight py-0.5 font-label text-kicker font-bold uppercase tabular-nums ${
        tone === "danger" ? "bg-danger/15 text-danger" : "bg-surface-container-high text-on-surface-variant"
      }`}
    >
      {children}
    </span>
  );
}
