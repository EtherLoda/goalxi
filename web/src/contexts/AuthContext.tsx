'use client';

import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  type ReactNode,
} from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { api, type User, type Team, type OnboardingState } from '@/lib/api';
import { flushPendingCrest } from '@/lib/pending-crest';
import { useGameStore } from '@/stores/gameStore';
import { routing } from '@/i18n/routing';

interface AuthContextType {
  user: User | null;
  team: Team | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (account: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  /**
   * Re-fetch `/users/me` and swap the result into context. Use
   * after a settings form that mutates the user (profile, locale,
   * timezone, etc.) so the rest of the app reads the new value
   * without a full reload.
   *
   * Returns the fresh `User`, or `null` if the request failed
   * (which also logs the user out, matching the boot path's
   * behaviour on a 401).
   */
  refreshUser: () => Promise<User | null>;
  /**
   * Re-fetch `/onboarding/state` and swap the result into
   * context. Use this when a page (e.g. `/onboarding/select`)
   * has just learned that the worker's claim finished and
   * needs to push the user to `/dashboard`. Without this the
   * pathname guard in this provider still sees the boot-time
   * snapshot (`hasTeam=false`) and bounces the user back to
   * `/onboarding/select` in a flicker loop.
   *
   * Returns the fresh `OnboardingState`, or `null` on failure
   * (caller is responsible for surfacing a retry UI — this
   * helper does not log the user out, since onboarding-state
   * errors are usually transient and recoverable).
   */
  refreshOnboarding: () => Promise<OnboardingState | null>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

/**
 * Routes that are off-limits to users whose onboarding worker
 * has not yet finished. We allow `/onboarding/select` itself
 * and the auth pages, otherwise the user gets bounced to
 * `/onboarding/select` on every navigation. Match the whitelist
 * pattern on the server too if you ever add one — the
 * `AuthGuard` decorator marks the endpoint as `@Public()`.
 */
const ONBOARDING_ALLOWED_PATHS = [
  /^\/[^/]+\/auth\//,
  /^\/[^/]+\/onboarding\//,
  /^\/[^/]+\/mail(?:\/|$)/,
];

function isOnboardingAllowedPath(pathname: string): boolean {
  return ONBOARDING_ALLOWED_PATHS.some((re) => re.test(pathname));
}

/**
 * Resolve which locale segment to use for redirect targets
 * after login. Priority:
 *   1. `user.preferredLanguage` if it's a locale we actually
 *      support (matches `routing.locales`).
 *   2. Fall back to `routing.defaultLocale` (`'en'`).
 *
 * Why a whitelist check: a malicious or stale DB row could
 * carry a value that isn't in `routing.locales` (e.g. an
 * older schema, a test fixture, a row that pre-dates the
 * column being added). Dropping an unsupported code straight
 * into `router.push` would produce a `/xx/dashboard` URL the
 * middleware can't resolve, and the user would get a 404
 * instead of a dashboard. `defaultLocale` is the safe
 * fallback because next-intl guarantees it exists.
 */
function pickRedirectLocale(user: User | null | undefined): string {
  const preferred = user?.preferredLanguage;
  if (
    preferred &&
    (routing.locales as readonly string[]).includes(preferred)
  ) {
    return preferred;
  }
  return routing.defaultLocale;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [team, setTeam] = useState<Team | null>(null);
  const [onboarding, setOnboarding] = useState<OnboardingState | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const router = useRouter();
  const pathname = usePathname();

  const logout = useCallback(async () => {
    try {
      await api.auth.logout();
    } catch {
      // ignore logout API errors
    } finally {
      setUser(null);
      setTeam(null);
      setOnboarding(null);
      useGameStore.getState().clear();
      router.push('/');
    }
  }, [router]);

  /**
   * Apply a fresh `OnboardingState` snapshot to React + Zustand
   * in one place. Centralising this matters because three call
   * sites all need to do the same trio — and getting one of
   * them out of sync is exactly the bug that caused the
   * post-registration flicker (see `refreshOnboarding` below).
   *
   * When `hasTeam` flips to `true` we promote the onboarding
   * summary into the full `Team` shape the rest of the app
   * reads from `useAuth().team` / `useGameStore.teamId`.
   * Fields we don't have at the onboarding endpoint
   * (`jerseyColorPrimary`, etc.) default to safe empty values
   * — pages that care about them refetch via `api.teams.getById`.
   */
  const applyOnboardingState = useCallback(
    (onboardingState: OnboardingState) => {
      setOnboarding(onboardingState);
      if (onboardingState.hasTeam && onboardingState.team) {
        setTeam({
          id: onboardingState.team.id,
          name: onboardingState.team.name,
          leagueId: onboardingState.team.leagueId ?? null,
          isBot: onboardingState.team.isBot,
          jerseyColorPrimary: '#FF0000',
          jerseyColorSecondary: '#FFFFFF',
          // Carried through so the sidebar can link straight to /stadium/:id
          // instead of resolving the ground on every navigation.
          stadiumId: onboardingState.team.stadiumId ?? null,
          // The crest rides along with the same summary, so pages that draw
          // the auth team (dashboard) show the uploaded badge without a refetch.
          logoUrl: onboardingState.team.logoUrl ?? "",
          moraleLevel: onboardingState.team.moraleLevel,
          powerRating: onboardingState.team.powerRating,
        });
        useGameStore.getState().setTeam({
          teamId: onboardingState.team.id,
          teamName: onboardingState.team.name,
          leagueId: onboardingState.team.leagueId,
          leagueName: '',
        });
      } else {
        setTeam(null);
      }
    },
    [],
  );

  /**
   * Re-fetch `/onboarding/state` and apply it. Designed for
   * the `/onboarding/select` page: the user lands there with
   * a stale `onboarding.hasTeam=false` (set at register time),
   * waits for the worker, then tries to `router.push('/dashboard')`.
   * Without this refresh the pathname guard below sees the
   * stale `false` and bounces them straight back to
   * `/onboarding/select` — repeat until the user gives up
   * and refreshes the tab (which triggers the boot path and
   * finally hydrates the fresh state).
   *
   * On failure we return `null` and let the caller surface a
   * retry — we deliberately do NOT call `logout()` here, the
   * way `fetchUserAndOnboarding` does, because a transient
   * onboarding-state failure is usually just a 5xx from the
   * orchestrator worker and the user can recover by clicking
   * "Check status" again.
   */
  const refreshOnboarding = useCallback(async (): Promise<OnboardingState | null> => {
    try {
      const onboardingState = await api.onboarding.getState();
      applyOnboardingState(onboardingState);
      return onboardingState;
    } catch (error) {
      console.error('Failed to refresh onboarding state:', error);
      return null;
    }
  }, [applyOnboardingState]);

  /**
   * After a successful login (or page refresh) we need to:
   *   1. Know who the user is.
   *   2. Know their team.
   *   3. Know their onboarding state — because step (2) is a
   *      no-op for a freshly-registered user whose claim job
   *      is still in flight.
   *
   * `api.onboarding.getState()` is the single source of truth
   * for step (3) and also returns the team summary when
   * status=active. We use it as the routing input: if
   * `hasTeam=true`, send the user to /dashboard; otherwise
   * send them to /onboarding/select (which polls until
   * `hasTeam` flips).
   *
   * Returns the resolved `userData` and `onboardingState`
   * directly so callers (e.g. `login`) can branch on the
   * fresh values — `setUser`/`setOnboarding` only schedule
   * a re-render, the surrounding closure variables (`user`,
   * `onboarding`) are still the stale snapshots from the
   * previous render. Reading the return value is the only
   * race-free way to route by `preferredLanguage` and
   * `hasTeam` in the same tick.
   */
  const fetchUserAndOnboarding = useCallback(
    async (
      userId: string,
    ): Promise<{ userData: User; onboardingState: OnboardingState } | null> => {
      try {
        const [userData, onboardingState, gameState] = await Promise.all([
          api.users.me(),
          api.onboarding.getState(),
          api.game.getCurrent(),
        ]);

        setUser(userData);
        applyOnboardingState(onboardingState);

        useGameStore.getState().setSeason(gameState.season);
        useGameStore.getState().setWeek(gameState.week);
        // Mirror the server-side `user.timezone` into the global
        // store so every `formatDatetime` call (see
        // `web/src/lib/format-datetime.ts`) picks it up without
        // having to plumb the value through. A failed `setTimezone`
        // would have no observable effect — the helper falls back
        // to `'UTC'` — so we don't bother wrapping in try/catch.
        if (userData.timezone) {
          useGameStore.getState().setTimezone(userData.timezone);
        }

        return { userData, onboardingState };
      } catch (error) {
        console.error('Failed to fetch user/onboarding:', error);
        logout();
        return null;
      }
    },
    [logout, applyOnboardingState],
  );

  useEffect(() => {
    const token = localStorage.getItem('goalxi_token');
    if (!token) {
      setIsLoading(false);
      return;
    }

    // Boot path: hydrate from localStorage. The pathname guard
    // below only reads the cached `onboarding` state, so a
    // freshly-registered user lands here first and gets their
    // teamless status into context. After the worker finishes,
    // `refreshOnboarding` (called from `/onboarding/select`)
    // is the only way the guard learns `hasTeam` flipped —
    // we deliberately don't poll from this provider because
    // that would double the requests the polling page already
    // makes.
    api.users
      .me()
      .then((userData) => {
        setUser(userData);
        if (userData.timezone) {
          useGameStore.getState().setTimezone(userData.timezone);
        }
        return Promise.all([api.onboarding.getState(), api.game.getCurrent()]);
      })
      .then(([onboardingState, gameState]) => {
        applyOnboardingState(onboardingState);
        useGameStore.getState().setSeason(gameState.season);
        useGameStore.getState().setWeek(gameState.week);
      })
      .catch(() => {
        localStorage.removeItem('goalxi_token');
        setUser(null);
        setTeam(null);
        setOnboarding(null);
        useGameStore.getState().clear();
      })
      .finally(() => {
        setIsLoading(false);
      });
    // `applyOnboardingState` is a stable useCallback (empty
    // deps) so the effect still only runs once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applyOnboardingState]);

  /**
   * Page-level guard. On every navigation we re-check the
   * onboarding state: if the user is authenticated but still
   * teamless, we silently send them to /onboarding/select
   * unless they are already on an allowed path.
   *
   * Polling cadence: the onboarding page is the right place
   * to set up its own interval (it owns the loading UI);
   * this effect just routes people who wander away from it.
   */
  useEffect(() => {
    if (!user) return;
    if (!onboarding) return;
    if (onboarding.hasTeam) return;
    if (isOnboardingAllowedPath(pathname)) return;
    const locale = pathname.split('/')[1] || 'en';
    const destination =
      onboarding.status === 'bankrupt' ? 'bankrupt' : 'select';
    router.push(`/${locale}/onboarding/${destination}`);
  }, [user, onboarding, pathname, router]);

  /**
   * Locale auto-correction on page refresh / cold load.
   *
   * The user might have registered under `/zh` but is
   * currently looking at `/en/dashboard` (e.g. they shared a
   * link, restored a tab, or followed an in-app link built
   * from a stale locale). Once `user` is hydrated we redirect
   * to the right locale by swapping the URL's first segment.
   *
   * Skip the auth pages and the onboarding screen because
   * those are the exact places the user is most likely to
   * have navigated deliberately to the "wrong" locale (e.g.
   * signing up from `/en/register` for an English friend).
   * Letting them stay there respects the URL they typed.
   *
   * Also skip when the current locale is already a match —
   * no need to push a no-op redirect that would also
   * interrupt client-side navigation animation.
   */
  useEffect(() => {
    if (!user) return;
    if (isOnboardingAllowedPath(pathname)) return;
    const segments = pathname.split('/');
    const currentLocale = segments[1];
    if (
      currentLocale &&
      (routing.locales as readonly string[]).includes(currentLocale)
    ) {
      const target = pickRedirectLocale(user);
      if (target !== currentLocale) {
        // Reuse the rest of the URL — only swap the locale
        // segment. This preserves any query string / hash
        // and any deep link the user was on.
        segments[1] = target;
        router.push(segments.join('/') || '/');
      }
    }
  }, [user, pathname, router]);

  const refreshUser = useCallback(async (): Promise<User | null> => {
    try {
      const userData = await api.users.me();
      setUser(userData);
      if (userData.timezone) {
        useGameStore.getState().setTimezone(userData.timezone);
      }
      return userData;
    } catch (err) {
      console.error('Failed to refresh user:', err);
      // If the refresh failed with 401, the session is gone
      // (e.g. another tab was killed by `changePassword`).
      // Trigger the same flow the boot path uses.
      await logout();
      return null;
    }
  }, [logout]);

  const login = async (account: string, password: string) => {
    const { userId } = await api.auth.login(account, password);
    // Read the fresh user/onboarding from the return value —
    // the closure-local `user`/`onboarding` are the previous
    // render's snapshots and would race the `setUser` call
    // we just made inside `fetchUserAndOnboarding`.
    const result = await fetchUserAndOnboarding(userId);
    if (!result) return;
    const { userData, onboardingState } = result;
    // Route by the user's persisted `preferredLanguage` (set
    // at register time) — NOT the locale segment of whatever
    // page they happened to hit the login button on. Without
    // this, a user who registered under `/zh` but is currently
    // looking at `/en/auth/login` would get bounced back to
    // `/en/dashboard` and have to manually flip the language
    // switcher every time. `pickRedirectLocale` whitelists
    // against `routing.locales` so a stale or unsupported DB
    // value can't 404 the redirect.
    const locale = pickRedirectLocale(userData);
    if (onboardingState.hasTeam && onboardingState.team) {
      // Fast-worker path: the claim job already finished before login
      // returned, so `/onboarding/select` will be skipped. Flush any crest
      // picked during registration right here and refresh context so the
      // dashboard immediately renders the uploaded badge.
      const uploadedCrest = await flushPendingCrest((file) =>
        api.teams.uploadLogo(file),
      );
      if (uploadedCrest) {
        await refreshOnboarding();
      }
      const teamId = onboardingState.team.id;
      router.push(`/${locale}/dashboard?team=${teamId}`);
    } else {
      router.push(`/${locale}/onboarding/select`);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        team,
        isLoading,
        isAuthenticated: !!user,
        login,
        logout,
        refreshUser,
        refreshOnboarding,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
