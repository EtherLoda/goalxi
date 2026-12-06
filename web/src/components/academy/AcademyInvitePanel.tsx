"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { AppIcon } from "@/components/icons/AppIcon";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { KickerLabel } from "@/components/ui/KickerLabel";
import { Toast } from "@/components/academy/AcademyUi";
import { useAuth } from "@/contexts/AuthContext";
import { api, type AcademyFixturesState } from "@/lib/api";

interface AcademyInvitePanelProps {
  targetTeamId: number;
  locale: string;
}

type ViewerState =
  | { status: "loading" }
  | { status: "no_academy" }
  | { status: "ready"; fixtures: AcademyFixturesState };

/**
 * Right-sidebar direct youth match invite panel on another club's academy
 * overview (`/academy/public/[id]`).
 */
export function AcademyInvitePanel({
  targetTeamId,
  locale,
}: AcademyInvitePanelProps) {
  const t = useTranslations("youth.academy");
  const tf = useTranslations("youth.academy.fixtures");
  const { user, team } = useAuth();

  const isLoggedIn = Boolean(user?.id);
  const isOwnClub = Boolean(team?.id && team.id === targetTeamId);

  const [viewer, setViewer] = useState<ViewerState>({ status: "loading" });
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (!isLoggedIn || isOwnClub) return;
    let cancelled = false;

    api.academy
      .overview()
      .then(async (ov) => {
        if (cancelled) return;
        if (!ov.academy) {
          setViewer({ status: "no_academy" });
          return;
        }
        const fixtures = await api.academy.fixtures();
        if (!cancelled) setViewer({ status: "ready", fixtures });
      })
      .catch(() => {
        if (!cancelled) setViewer({ status: "no_academy" });
      });

    return () => {
      cancelled = true;
    };
  }, [isLoggedIn, isOwnClub]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(id);
  }, [toast]);

  if (!isLoggedIn || isOwnClub) {
    return null;
  }

  const reloadFixtures = async () => {
    const fixtures = await api.academy.fixtures();
    setViewer({ status: "ready", fixtures });
  };

  const run = async (fn: () => Promise<unknown>, successText?: string) => {
    setBusy(true);
    try {
      await fn();
      await reloadFixtures();
      if (successText) setToast({ kind: "success", text: successText });
    } catch (err: unknown) {
      setToast({
        kind: "error",
        text: err instanceof Error ? err.message : t("errors.action"),
      });
    } finally {
      setBusy(false);
    }
  };

  if (viewer.status === "loading") {
    return (
      <GlassPanel className="border border-white/[0.06] animate-pulse">
        <div className="h-3.5 w-24 rounded bg-white/[0.06]" />
        <div className="mt-3 h-9 w-full rounded-lg bg-white/[0.04]" />
      </GlassPanel>
    );
  }

  if (viewer.status === "no_academy") {
    return (
      <GlassPanel className="border border-white/[0.06]">
        <div className="flex items-center gap-2">
          <AppIcon name="sports_soccer" className="text-base text-primary/80" />
          <KickerLabel>{tf("invitePanelTitle")}</KickerLabel>
        </div>
        <p className="mt-3 text-label leading-relaxed text-on-surface-variant">
          {tf("needAcademyHint")}
        </p>
        <Link
          href={`/${locale}/academy/overview`}
          className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-primary/35 bg-primary/10 px-3 py-2 font-label text-label font-bold text-primary transition-colors hover:bg-primary/20"
        >
          <AppIcon name="school" className="text-sm" />
          <span>{tf("foundAcademyCta")}</span>
        </Link>
      </GlassPanel>
    );
  }

  const { fixtures } = viewer;
  const played = fixtures.recent.some(
    (row) => row.season === fixtures.season && row.week === fixtures.week,
  );
  const scheduledRequest =
    !played &&
    fixtures.request &&
    (fixtures.request.status === "accepted" ||
      fixtures.request.status === "matched")
      ? fixtures.request
      : null;
  const scheduledWithThisClub = Boolean(
    scheduledRequest &&
      (scheduledRequest.fromTeamId === targetTeamId ||
        scheduledRequest.toTeamId === targetTeamId),
  );

  const sentToThisClub =
    fixtures.request?.kind === "invite" &&
    fixtures.request.toTeamId === targetTeamId &&
    fixtures.request.status === "open"
      ? fixtures.request
      : null;

  const incomingFromThisClub =
    fixtures.incoming.find(
      (row) => row.fromTeamId === targetTeamId && row.status === "open",
    ) ?? null;

  const hasOtherRequest =
    !sentToThisClub && Boolean(fixtures.request && fixtures.request.status === "open");

  return (
    <>
      <GlassPanel className="relative overflow-hidden border border-white/[0.06]">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/45 to-transparent"
        />

        <div className="flex items-center gap-2">
          <AppIcon name="sports_soccer" className="text-base text-primary/80" />
          <KickerLabel>{tf("invitePanelTitle")}</KickerLabel>
        </div>

        {played ? (
          <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-primary/20 bg-primary/[0.06] px-3 py-2.5">
            <AppIcon name="check_circle" className="mt-0.5 shrink-0 text-base text-primary" />
            <div>
              <p className="font-headline text-label font-bold text-on-surface">
                {tf("alreadyPlayed")}
              </p>
              <p className="mt-0.5 text-kicker text-on-surface-variant">
                {tf("nextWeekHint")}
              </p>
            </div>
          </div>
        ) : scheduledRequest ? (
          <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-primary/25 bg-primary/[0.08] px-3 py-2.5">
            <AppIcon name="calendar_month" className="mt-0.5 shrink-0 text-base text-primary" />
            <div>
              <p className="font-headline text-label font-bold text-on-surface">
                {tf("scheduled")}
              </p>
              <p className="mt-0.5 text-kicker text-on-surface-variant">
                {scheduledWithThisClub
                  ? tf("scheduledThisClub")
                  : tf("scheduledHint")}
              </p>
            </div>
          </div>
        ) : incomingFromThisClub ? (
          <div className="mt-3 space-y-3">
            <p className="text-label leading-relaxed text-on-surface">
              {tf("incomingFromClub")}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void run(
                    () => api.academy.acceptFixture(incomingFromThisClub.id),
                    t("accepted"),
                  )
                }
                className="flex-1 rounded-xl bg-primary px-3 py-2 font-label text-label font-bold text-on-primary transition-opacity hover:opacity-90 disabled:opacity-40"
              >
                {t("accept")}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void run(() => api.academy.declineFixture(incomingFromThisClub.id))
                }
                className="flex-1 rounded-xl border border-white/10 px-3 py-2 font-label text-label font-bold text-on-surface-variant transition-colors hover:border-error/40 hover:text-error disabled:opacity-40"
              >
                {t("decline")}
              </button>
            </div>
          </div>
        ) : sentToThisClub ? (
          <div className="mt-3 space-y-3">
            <div className="flex items-start gap-2.5 rounded-xl border border-signal-amber/25 bg-signal-amber/[0.08] px-3 py-2.5">
              <AppIcon
                name="schedule"
                className="mt-0.5 shrink-0 text-base text-signal-amber"
              />
              <div>
                <p className="font-headline text-label font-bold text-signal-amber">
                  {tf("waiting")}
                </p>
                <p className="mt-0.5 text-kicker text-on-surface-variant">
                  {tf("inviteWaitingHint")}
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void run(() => api.academy.cancelFixture(sentToThisClub.id))
              }
              className="w-full rounded-xl border border-white/10 px-3 py-2 font-label text-label font-bold text-on-surface-variant transition-colors hover:border-error/40 hover:text-error disabled:opacity-40"
            >
              {tf("cancelInvite")}
            </button>
          </div>
        ) : hasOtherRequest ? (
          <div className="mt-3 space-y-3">
            <p className="text-label leading-relaxed text-on-surface-variant">
              {tf("otherRequestHint")}
            </p>
            <Link
              href={`/${locale}/academy/matches`}
              className="inline-flex w-full items-center justify-center gap-1 rounded-xl border border-white/10 px-3 py-2 font-label text-label font-bold text-on-surface-variant transition-colors hover:border-primary/40 hover:text-primary"
            >
              <span>{tf("manageFixtures")}</span>
              <AppIcon name="chevron_right" className="text-sm" />
            </Link>
          </div>
        ) : (
          <div className="mt-3 space-y-3">
            <p className="text-label leading-relaxed text-on-surface-variant">
              {tf("inviteDirectHint")}
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void run(
                  () => api.academy.requestFixture("invite", targetTeamId),
                  tf("sent"),
                )
              }
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 font-label text-label font-black text-on-primary transition-all duration-quick hover:bg-primary/90 active:scale-[0.98] disabled:opacity-40"
            >
              <AppIcon name="send" className="text-sm" />
              <span>{tf("inviteDirectCta")}</span>
            </button>
          </div>
        )}
      </GlassPanel>

      {toast ? <Toast kind={toast.kind} text={toast.text} /> : null}
    </>
  );
}
