import type { LeagueNewsItem } from './api';
/** How many sentence variants each type has in `messages/*.json`. */
export const TRANSFER_VARIANTS = 4;

/**
 * Stable per-item choice of wording, so a given transfer keeps the same
 * sentence across renders and pages. Hashing the id (rather than picking at
 * random) also spreads the variants evenly through a long feed.
 */
export function variantIndex(id: string, count: number): number {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 31 + id.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % count;
}

export interface TransferCopy {
  /** `league.recentEvents.transfer.tpl_N` */
  templateKey: string;
  /** Wrapped in the `<player>` tag. */
  playerName: string;
  fromName: string;
  toName: string;
  /** Pre-formatted, because the template just prints it. */
  amount: string;
  /** Undefined when the payload lost the id — the name then renders as text. */
  playerHref?: string;
  fromHref?: string;
  toHref?: string;
}

/**
 * Everything the sentence needs, resolved once: which template to use, the
 * three names, the money, and the three links.
 *
 * Kept out of the component so it can be tested without rendering — the web
 * suite is pure-function only.
 */
export function transferCopy(
  item: LeagueNewsItem,
  locale: string,
  fallbacks: { player: string; team: string; amount: string },
): TransferCopy {
  const format = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'GBP',
    maximumFractionDigits: 0,
  });

  return {
    // When nobody published a fee, the four amount-bearing sentences all read
    // badly ("a move of an undisclosed fee"), so bail out to one that drops the
    // money entirely rather than papering over it with a placeholder.
    templateKey:
      typeof item.amount === 'number'
        ? `transfer.tpl_${variantIndex(item.id, TRANSFER_VARIANTS)}`
        : 'transfer.tpl_undisclosed',
    playerName: item.playerName ?? fallbacks.player,
    fromName: item.fromTeam?.name ?? fallbacks.team,
    toName: item.toTeam?.name ?? fallbacks.team,
    amount:
      typeof item.amount === 'number'
        ? format.format(item.amount)
        : fallbacks.amount,
    playerHref:
      item.playerId !== undefined && item.playerId !== null
        ? `/${locale}/players/${item.playerId}`
        : undefined,
    fromHref: item.fromTeam?.id
      ? `/${locale}/teams/${item.fromTeam.id}`
      : undefined,
    toHref: item.toTeam?.id ? `/${locale}/teams/${item.toTeam.id}` : undefined,
  };
}

/** How many sentence variants each of the non-transfer types has. */
export const MANAGER_VARIANTS = 3;
export const MOVE_VARIANTS = 2;

export interface ManagerCopy {
  /** `league.recentEvents.manager.tpl_N` */
  templateKey: string;
  teamName: string;
  managerName: string;
  teamHref?: string;
  managerHref?: string;
}

/** A club changed hands. */
export function managerCopy(
  item: LeagueNewsItem,
  locale: string,
  fallbacks: { team: string; manager: string },
): ManagerCopy {
  return {
    templateKey: `manager.tpl_${variantIndex(item.id, MANAGER_VARIANTS)}`,
    teamName: item.team?.name ?? fallbacks.team,
    managerName: item.managerName ?? fallbacks.manager,
    teamHref: item.team?.id ? `/${locale}/teams/${item.team.id}` : undefined,
    managerHref: item.managerId
      ? `/${locale}/managers/${item.managerId}`
      : undefined,
  };
}

export interface MoveCopy {
  /** `league.recentEvents.move.{promotion,relegation}.tpl_N` */
  templateKey: string;
  teamName: string;
  fromLeagueName: string;
  teamHref?: string;
  leagueHref?: string;
}

/**
 * A club arrived in this league — up from below, or down from above.
 *
 * Both directions share one shape; only the template folder differs, which is
 * what keeps the wording ("came up from" vs "came down from") in the messages
 * file rather than in a ternary here.
 */
export function moveCopy(
  item: LeagueNewsItem,
  locale: string,
  fallbacks: { team: string; league: string },
): MoveCopy {
  const direction = item.type === 'RELEGATION' ? 'relegation' : 'promotion';
  return {
    templateKey: `move.${direction}.tpl_${variantIndex(item.id, MOVE_VARIANTS)}`,
    teamName: item.team?.name ?? fallbacks.team,
    fromLeagueName: item.fromLeagueName ?? fallbacks.league,
    teamHref: item.team?.id ? `/${locale}/teams/${item.team.id}` : undefined,
    leagueHref: item.fromLeagueId
      ? `/${locale}/league/${item.fromLeagueId}`
      : undefined,
  };
}
