import type {
  MatchEvent,
  SpecialtyContributionKind,
} from '@/lib/api';
import { getSpecialtyLabel, type SpecialtyTier } from '@/lib/specialties';
import {
  getPartnerSpecialty,
  getPrimarySpecialty,
  getSpecialtyScenarioBadge,
  resolveSpecialtyTone,
  type SpecialtyVisualTone,
} from '@/lib/specialty-scenarios';
import { resolveSide } from './match-event-side';
import { resolveMarkerMinute } from './match-timeline';

export interface SpecialtyImpactHighlight {
  eventId: string | null;
  minute: number;
  side: 'home' | 'away';
  playerId: number;
  playerName: string;
  code: string;
  specialtyLabel: string;
  tier: SpecialtyTier;
  kind: SpecialtyContributionKind;
  tone: SpecialtyVisualTone;
  scenarioCode?: string;
  badgeText: string;
  isNegative: boolean;
  partnerCode?: string;
  partnerTier?: SpecialtyTier;
  partnerName?: string;
  eventType: string;
}

export interface TeamSpecialtySummary {
  total: number;
  proactive: number;
  decisive: number;
  counter: number;
  negative: number;
}

export interface SpecialtyImpactSummary {
  home: TeamSpecialtySummary;
  away: TeamSpecialtySummary;
  highlights: SpecialtyImpactHighlight[];
}

export interface BuildSpecialtyImpactOptions {
  rosterById: Map<string, { name: string }>;
  homePlayerIds?: Set<number>;
  awayPlayerIds?: Set<number>;
  homeTeamId?: number | string | null;
  awayTeamId?: number | string | null;
  locale?: 'zh' | 'en';
}

const SHOOT_SIDE_ATTRIBUTED_TYPES = new Set([
  'save',
  'shot_on_target',
  'shot_off_target',
  'miss',
  'goal',
  'penalty_miss',
]);

function emptyTeamSummary(): TeamSpecialtySummary {
  return {
    total: 0,
    proactive: 0,
    decisive: 0,
    counter: 0,
    negative: 0,
  };
}

export function buildSpecialtyImpact(
  events: readonly MatchEvent[],
  options: BuildSpecialtyImpactOptions,
): SpecialtyImpactSummary {
  const locale: 'zh' | 'en' = options.locale ?? 'zh';
  const home = emptyTeamSummary();
  const away = emptyTeamSummary();
  const highlights: SpecialtyImpactHighlight[] = [];

  for (const ev of events) {
    const primary = getPrimarySpecialty(ev);
    if (!primary) continue;

    let side: 'home' | 'away' | null = null;
    if (options.homePlayerIds?.has(primary.playerId)) {
      side = 'home';
    } else if (options.awayPlayerIds?.has(primary.playerId)) {
      side = 'away';
    } else {
      const resolved = resolveSide(ev, options.homeTeamId, options.awayTeamId);
      const rawSide: 'home' | 'away' = resolved === 'away' ? 'away' : 'home';
      const typeName = (ev.typeName ?? ev.type ?? '').toLowerCase();
      const isDefRole =
        primary.role === 'gk' ||
        primary.role === 'defender' ||
        primary.role === 'tackler';
      if (isDefRole && SHOOT_SIDE_ATTRIBUTED_TYPES.has(typeName)) {
        side = rawSide === 'home' ? 'away' : 'home';
      } else {
        side = rawSide;
      }
    }

    const isNeg = Boolean(primary.isNegative || primary.kind === 'negative');
    const kind: SpecialtyContributionKind = primary.kind ?? (isNeg ? 'negative' : 'signature');
    const bucket = side === 'home' ? home : away;

    bucket.total += 1;
    if (isNeg || kind === 'negative') {
      bucket.negative += 1;
    } else if (kind === 'override') {
      bucket.decisive += 1;
    } else if (kind === 'counter') {
      bucket.counter += 1;
    } else {
      bucket.proactive += 1;
    }

    const data = ev.data as Record<string, unknown> | undefined;
    const playerName =
      options.rosterById.get(String(primary.playerId))?.name ??
      (primary.role === 'gk' || primary.role === 'defender' || primary.role === 'tackler'
        ? ((data?.defenderName as string | undefined) ??
            (data?.tacklerName as string | undefined) ??
            (data?.gkName as string | undefined))
        : undefined) ??
      (primary.role === 'assister'
        ? (data?.assistName as string | undefined)
        : undefined) ??
      (data?.playerName as string | undefined) ??
      '?';

    const partner = getPartnerSpecialty(ev, primary);
    const partnerId = partner?.playerId ?? primary.partnerPlayerId;
    const partnerName =
      partnerId != null ? options.rosterById.get(String(partnerId))?.name : undefined;

    highlights.push({
      eventId: ev.id ?? null,
      minute: resolveMarkerMinute(ev),
      side,
      playerId: primary.playerId,
      playerName,
      code: primary.specialtyCode,
      specialtyLabel:
        getSpecialtyLabel(primary.specialtyCode, locale) || primary.specialtyCode,
      tier: primary.tier,
      kind,
      tone: resolveSpecialtyTone(primary),
      scenarioCode: primary.scenarioCode,
      badgeText: getSpecialtyScenarioBadge(primary.scenarioCode, locale, kind),
      isNegative: isNeg,
      partnerCode: partner?.specialtyCode,
      partnerTier: partner?.tier,
      partnerName,
      eventType: (ev.typeName ?? ev.type ?? '').toLowerCase(),
    });
  }

  return { home, away, highlights };
}
