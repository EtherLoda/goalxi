"use client";

import { useLocale, useTranslations } from "next-intl";
import { useRouter, useSearchParams } from "next/navigation";
import { AppIcon } from "@/components/icons/AppIcon";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { useAuth } from "@/contexts/AuthContext";
import { isViewingOwnTeam, ownDashboardHref } from "@/lib/team-view";
import { useGameStore } from "@/stores/gameStore";

/**
 * Shared access check for pages that only manage the signed-in club.
 * Callers must render inside a `<Suspense>` boundary because `useSearchParams`
 * opts the subtree into client rendering.
 */
export function useOwnTeamAccess() {
  const { team, isLoading: authLoading } = useAuth();
  const { viewTeamId, teamId } = useGameStore();
  const searchParams = useSearchParams();
  const urlTeamId = searchParams.get("team");
  const ownTeamId = team?.id || teamId || null;
  const isOwnTeam = isViewingOwnTeam({
    viewTeamId,
    ownTeamId,
    authLoading,
    urlTeamId,
  });

  return { isOwnTeam, ownTeamId, authLoading };
}

export function OwnTeamOnlyNotice({ message }: { message?: string }) {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const clearViewTeam = useGameStore((s) => s.clearViewTeam);

  const handleBack = () => {
    clearViewTeam();
    router.push(ownDashboardHref(locale));
  };

  return (
    <div className="mx-auto w-full max-w-[720px] p-6">
      <GlassPanel>
        <div className="flex flex-col items-center gap-4 px-6 py-14 text-center">
          <AppIcon name="lock" className="text-4xl text-outline" />
          <p className="font-headline text-sm font-bold text-on-surface-variant">
            {message ?? t("common.ownTeamOnly")}
          </p>
          <button
            type="button"
            onClick={handleBack}
            className="inline-flex h-9 items-center rounded-lg bg-primary px-4 font-label text-label font-bold text-on-primary transition hover:bg-primary/90"
          >
            {t("dashboard.backToMyTeam")}
          </button>
        </div>
      </GlassPanel>
    </div>
  );
}
