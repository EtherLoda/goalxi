"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { api, type OnboardingState } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import StadiumBackdrop from "@/components/auth/StadiumBackdrop";

const POLL_INTERVAL_MS = 2000;
const POLL_ATTEMPTS = 15;

export default function OnboardingBankruptPage() {
  const router = useRouter();
  const params = useParams();
  const t = useTranslations();
  const { refreshOnboarding } = useAuth();
  const [state, setState] = useState<OnboardingState | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [claiming, setClaiming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const locale = (params.locale as string) || "en";
  const bankruptcyUntil = state?.bankruptcyUntil
    ? new Date(state.bankruptcyUntil).getTime()
    : null;
  const remainingMs = bankruptcyUntil
    ? Math.max(0, bankruptcyUntil - now)
    : 0;
  const cooldownActive = remainingMs > 0;

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const load = useCallback(async () => {
    try {
      const next = await api.onboarding.getState();
      setState(next);
      if (next.hasTeam && next.team) {
        const synced = await refreshOnboarding();
        if (synced) {
          router.push(`/${locale}/dashboard?team=${next.team.id}`);
        }
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load bankruptcy state",
      );
    }
  }, [locale, refreshOnboarding, router]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleClaim = useCallback(async () => {
    setClaiming(true);
    setError(null);
    try {
      await api.onboarding.claim();
      // The worker owns the actual claim. Poll a few times so the user
      // lands on the dashboard as soon as it finishes instead of having
      // to refresh manually.
      for (let attempt = 0; attempt < POLL_ATTEMPTS; attempt += 1) {
        await new Promise((resolve) =>
          window.setTimeout(resolve, POLL_INTERVAL_MS),
        );
        const next = await api.onboarding.getState();
        setState(next);
        if (next.hasTeam && next.team) {
          const synced = await refreshOnboarding();
          if (synced) {
            router.push(`/${locale}/dashboard?team=${next.team.id}`);
          }
          return;
        }
      }
      setError(t("onboarding.bankrupt.processing"));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t("onboarding.bankrupt.error"),
      );
    } finally {
      setClaiming(false);
    }
  }, [locale, refreshOnboarding, router, t]);

  const days = Math.floor(remainingMs / 86_400_000);
  const hours = Math.floor((remainingMs % 86_400_000) / 3_600_000);
  const minutes = Math.floor((remainingMs % 3_600_000) / 60_000);
  const seconds = Math.floor((remainingMs % 60_000) / 1000);

  return (
    <div className="min-h-screen flex items-center justify-center px-4 bg-surface">
      <StadiumBackdrop />

      <div className="relative z-10 w-full max-w-md">
        <div className="text-center mb-10">
          <Link href={`/${locale}`} className="inline-block">
            <span className="font-headline font-black text-2xl tracking-tighter text-primary uppercase">
              GoalXi
            </span>
          </Link>
        </div>

        <div className="glass-panel rounded-2xl p-10 text-center">
          <h1 className="font-headline text-2xl font-black text-on-surface mb-2">
            {t("onboarding.bankrupt.title")}
          </h1>
          <p className="font-body text-sm text-on-surface-variant mb-6">
            {t("onboarding.bankrupt.subtitle")}
          </p>

          {cooldownActive ? (
            <p
              className="font-body text-sm text-on-surface mb-6"
              data-testid="bankruptcy-countdown"
            >
              {t("onboarding.bankrupt.cooldown", {
                days,
                hours,
                minutes,
                seconds,
              })}
            </p>
          ) : (
            <p className="font-body text-sm text-primary mb-6">
              {t("onboarding.bankrupt.ready")}
            </p>
          )}

          {bankruptcyUntil && (
            <p className="font-body text-xs text-on-surface-variant/70 mb-6">
              {t("onboarding.bankrupt.until", {
                date: new Date(bankruptcyUntil).toLocaleString(locale),
              })}
            </p>
          )}

          <button
            onClick={handleClaim}
            disabled={cooldownActive || claiming}
            data-testid="bankruptcy-claim"
            className="w-full py-3 bg-primary text-on-primary font-headline font-bold text-xs uppercase tracking-widest rounded-lg hover:opacity-90 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {claiming
              ? t("onboarding.bankrupt.claiming")
              : t("onboarding.bankrupt.claim")}
          </button>

          {error && (
            <div className="mt-6 p-3 bg-error/20 border border-error/30 rounded-xl text-error text-sm">
              {error}
            </div>
          )}

          <p className="mt-6 font-body text-xs text-on-surface-variant/70">
            {t("onboarding.bankrupt.mailHint")}
          </p>
        </div>
      </div>
    </div>
  );
}
