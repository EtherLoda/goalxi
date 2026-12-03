'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { AppIcon } from '@/components/icons/AppIcon';
import { GlassPanel } from '@/components/ui/GlassPanel';
import { KickerLabel } from '@/components/ui/KickerLabel';
import { SquadPlayerDetail } from '@/components/squad/SquadPlayerDetail';
import {
  parseSquadSort,
  serializeSquadSort,
  type SquadSort,
} from '@/components/squad/squad-sort';
import { SquadPlayerList } from '@/components/squad/SquadPlayerList';
import { useAuth } from '@/contexts/AuthContext';
import { isViewingOwnTeam } from '@/lib/team-view';
import { useGameStore } from '@/stores/gameStore';
import { formToneClass, staminaToneClass } from '@/lib/condition-tone';
import { api, type Player, type PlayerEvent, type Team } from '@/lib/api';

/** One "label + value" cell in the page header strip. */
function HeaderStat({ label, value, tone = 'text-on-surface' }: { label: string; value: string | number; tone?: string }) {
  return (
    <div className="flex flex-col items-end gap-0.5">
      <span className={`font-headline text-title font-black leading-none tabular-nums ${tone}`}>{value}</span>
      <span className="font-label text-kicker uppercase tracking-[0.12em] text-outline">{label}</span>
    </div>
  );
}

function SquadSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-gutter p-4 md:p-6" aria-busy="true" aria-live="polite">
      <div className="h-[68px] animate-pulse rounded-2xl bg-surface-container-low" />
      <div className="grid grid-cols-1 items-start gap-section lg:grid-cols-[360px_minmax(0,1fr)]">
        <div className="flex flex-col gap-tight rounded-2xl bg-surface-container-low p-tight">
          {Array.from({ length: 9 }).map((_, index) => (
            <div key={index} className="h-14 animate-pulse rounded-xl bg-surface-container/70" />
          ))}
        </div>
        <div className="flex flex-col gap-tight rounded-2xl bg-surface-container-low p-panel">
          <div className="h-24 w-24 animate-pulse rounded-2xl bg-surface-container" />
          <div className="h-6 w-48 animate-pulse rounded bg-surface-container" />
          <div className="mt-tight h-20 w-full animate-pulse rounded-xl bg-surface-container" />
          <div className="mt-tight h-52 w-full animate-pulse rounded-xl bg-surface-container" />
        </div>
      </div>
    </div>
  );
}

function SquadPageContent() {
  const t = useTranslations();
  const { user, team, isLoading: authLoading, refreshUser } = useAuth();
  const params = useParams();
  const searchParams = useSearchParams();
  const locale = params.locale as string;

  const { viewTeamId, setViewTeam, teamId } = useGameStore();

  const urlTeamIdRaw = searchParams.get('team');
  const urlTeamId = urlTeamIdRaw ? Number(urlTeamIdRaw) : null;
  useEffect(() => {
    if (urlTeamId && Number.isFinite(urlTeamId) && urlTeamId !== useGameStore.getState().viewTeamId) {
      setViewTeam(urlTeamId);
    }
  }, [urlTeamId, setViewTeam]);

  const ownTeamId = team?.id || teamId || null;
  const isViewingMyTeam = isViewingOwnTeam({
    viewTeamId,
    ownTeamId,
    authLoading,
  });
  const currentTeamId = isViewingMyTeam ? ownTeamId : viewTeamId;

  const [players, setPlayers] = useState<Player[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedPlayer, setSelectedPlayer] = useState<Player | null>(null);
  const [playerEvents, setPlayerEvents] = useState<PlayerEvent[]>([]);
  const [viewedTeam, setViewedTeam] = useState<Team | null>(null);
  const [sort, setSort] = useState<SquadSort>(() => parseSquadSort(user?.squadSort));
  const hasLocalSortChangeRef = useRef(false);
  const sortSaveSeqRef = useRef(0);

  // Hydrate saved sort preference once `user` finishes loading from AuthContext,
  // unless the user already changed the sort locally in this mount.
  useEffect(() => {
    if (hasLocalSortChangeRef.current || !user) return;
    setSort(parseSquadSort(user.squadSort));
  }, [user]);

  const handleSortChange = useCallback(
    (next: SquadSort) => {
      hasLocalSortChangeRef.current = true;
      setSort(next);
      if (!user) return;
      const seq = ++sortSaveSeqRef.current;
      api.users
        .updateMe({ squadSort: serializeSquadSort(next) })
        .then(() => {
          if (seq === sortSaveSeqRef.current) {
            return refreshUser();
          }
          return null;
        })
        .catch(() => {
          // Non-fatal: keep the local sort active even if the background save fails.
        });
    },
    [user, refreshUser],
  );

  useEffect(() => {
    if (isViewingMyTeam || !viewTeamId) return;
    let cancelled = false;
    api.teams
      .getById(viewTeamId)
      .then((next) => {
        if (!cancelled) setViewedTeam(next);
      })
      .catch(() => {
        if (!cancelled) setViewedTeam(null);
      });
    return () => {
      cancelled = true;
    };
  }, [viewTeamId, isViewingMyTeam]);

  const resolvedViewedTeam =
    !isViewingMyTeam && viewedTeam?.id === viewTeamId ? viewedTeam : null;
  const displayTeam = isViewingMyTeam ? team : resolvedViewedTeam;

  useEffect(() => {
    if (!currentTeamId) return;
    let cancelled = false;

    setIsLoading(true);
    api.players
      .getByTeam(currentTeamId, isViewingMyTeam)
      .then((data) => {
        if (cancelled) return;
        // Raw roster only — ordering is the user's choice and lives in
        // `sortedPlayers`. Nothing is auto-selected either: the detail pane
        // should describe a player you picked.
        setPlayers(data.items);
      })
      .catch(() => {
        if (!cancelled) setPlayers([]);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [currentTeamId, isViewingMyTeam]);

  const activeSelectedPlayer = useMemo(() => {
    if (!selectedPlayer) return null;
    return players.find((p) => p.id === selectedPlayer.id) ?? null;
  }, [players, selectedPlayer]);

  const selectedPlayerId = activeSelectedPlayer?.id ?? null;

  useEffect(() => {
    if (selectedPlayerId == null) {
      setPlayerEvents([]);
      return;
    }
    let cancelled = false;
    api.players
      .getEvents(selectedPlayerId)
      .then((events) => {
        if (!cancelled) setPlayerEvents(events);
      })
      .catch(() => {
        if (!cancelled) setPlayerEvents([]);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedPlayerId]);

  const averageOverall = useMemo(() => {
    if (players.length === 0) return 0;
    return Math.round(players.reduce((sum, p) => sum + p.overall, 0) / players.length);
  }, [players]);

  const averageCondition = useMemo(() => {
    if (players.length === 0) return { stamina: 0, form: 0 };
    const totals = players.reduce(
      (acc, p) => ({
        stamina: acc.stamina + (p.stamina || 0),
        form: acc.form + (p.form || 0),
      }),
      { stamina: 0, form: 0 },
    );
    return {
      stamina: totals.stamina / players.length,
      form: totals.form / players.length,
    };
  }, [players]);

  const totalWage = useMemo(
    () => players.reduce((sum, p) => sum + (p.currentWage || 0), 0),
    [players],
  );

  if (isLoading) return <SquadSkeleton />;

  return (
    <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-gutter p-4 md:p-6">
      <header className="glass-panel flex flex-wrap items-center justify-between gap-x-gutter gap-y-tight rounded-2xl px-panel py-2.5">
        <div className="flex min-w-0 items-center gap-tight">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary">
            <AppIcon name="groups" className="text-body" />
          </span>
          <div className="flex min-w-0 flex-col gap-0.5">
            <h1 className="truncate font-headline text-title font-bold text-on-surface">
              {displayTeam?.name || t('squad.squad')}
            </h1>
            <KickerLabel>{isViewingMyTeam ? t('squad.title') : t('squad.titleOther')}</KickerLabel>
          </div>
        </div>

        <div className="flex items-center gap-gutter">
          <HeaderStat label={t('squad.players')} value={players.length} />
          <span className="h-7 w-px bg-outline-variant/40" />
          <HeaderStat label={t('squad.avgOverall')} value={averageOverall} tone="text-primary" />
          <span className="h-7 w-px bg-outline-variant/40" />
          <HeaderStat
            label={t('squad.avgStamina')}
            value={averageCondition.stamina.toFixed(1)}
            tone={staminaToneClass(averageCondition.stamina)}
          />
          <span className="h-7 w-px bg-outline-variant/40" />
          <HeaderStat
            label={t('squad.avgForm')}
            value={averageCondition.form.toFixed(1)}
            tone={formToneClass(averageCondition.form)}
          />
          <span className="h-7 w-px bg-outline-variant/40" />
          <HeaderStat
            label={t('squad.payroll')}
            value={`${t('common.currencySymbol')}${totalWage.toLocaleString()}`}
            tone="text-secondary"
          />
        </div>
      </header>

      {players.length === 0 ? (
        <GlassPanel size="md" className="flex flex-col items-center gap-tight py-16">
          <AppIcon name="person" className="text-2xl text-outline" />
          <p className="font-headline text-title font-bold text-on-surface">{t('squad.noPlayers')}</p>
          <p className="max-w-[320px] text-center text-label text-on-surface-variant/75">
            {t('squad.noPlayersHint')}
          </p>
        </GlassPanel>
      ) : (
        <div className="grid grid-cols-1 items-start gap-section lg:grid-cols-[360px_minmax(0,1fr)]">
          <SquadPlayerList
            players={players}
            selectedPlayerId={selectedPlayerId}
            onSelect={setSelectedPlayer}
            locale={locale}
            sort={sort}
            onSortChange={handleSortChange}
            title={t('squad.squad')}
            countLabel={`${players.length} ${t('squad.players')}`}
            emptyText={t('squad.noPlayers')}
            className="lg:sticky lg:top-4 lg:max-h-[calc(100dvh-140px)]"
          />

          <GlassPanel size="sm" className="overflow-hidden lg:sticky lg:top-4 lg:max-h-[calc(100dvh-140px)] lg:overflow-y-auto">
            {activeSelectedPlayer ? (
              <SquadPlayerDetail
                player={activeSelectedPlayer}
                locale={locale}
                events={playerEvents}
                clubName={displayTeam?.name}
              />
            ) : (
              <div className="flex flex-col items-center gap-micro py-16 text-on-surface-variant/75">
                <AppIcon name="person" className="text-2xl text-outline" />
                <span className="text-label">{t('squad.selectPlayer')}</span>
              </div>
            )}
          </GlassPanel>
        </div>
      )}

    </div>
  );
}

function SquadPageLoading() {
  return <SquadSkeleton />;
}

export default function SquadPageWrapper() {
  return (
    <Suspense fallback={<SquadPageLoading />}>
      <Suspense fallback={null}>
        <SquadPageContent />
      </Suspense>
    </Suspense>
  );
}
