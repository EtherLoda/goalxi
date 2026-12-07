"use client";

import { AppIcon, type MaterialIconName } from "@/components/icons/AppIcon";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { api, type Notification } from "@/lib/api";

/**
 * One row of the notification feed.
 *
 * Shared by the dashboard panel and the full `/notifications` page so the
 * two never drift: resolution order, icons and the "click through to the
 * match" behaviour all live here.
 */

type IconStyle = {
  icon: MaterialIconName;
  bg: string;
  border: string;
  text: string;
};

/**
 * Match rows carry the *competition*, not the result. A trophy next to a
 * league fixture reads as "this was a cup tie", so the glyph is picked from
 * `data.competition` and every league match shares one look regardless of
 * who won. Result still shows up in the sentence itself.
 */
const COMPETITION_STYLE: Record<string, IconStyle> = {
  league: {
    icon: "emoji_events",
    bg: "bg-white/5",
    border: "border-white/15",
    text: "text-on-surface-variant",
  },
  cup: {
    icon: "workspace_premium",
    bg: "bg-tertiary/10",
    border: "border-tertiary/20",
    text: "text-tertiary",
  },
  playoff: {
    icon: "military_tech",
    bg: "bg-tertiary/10",
    border: "border-tertiary/20",
    text: "text-tertiary",
  },
  tournament: {
    icon: "emoji_events",
    bg: "bg-tertiary/10",
    border: "border-tertiary/20",
    text: "text-tertiary",
  },
  friendly: {
    icon: "sports_handshake",
    bg: "bg-primary/10",
    border: "border-primary/20",
    text: "text-primary",
  },
  national_team: {
    icon: "flag",
    bg: "bg-primary/10",
    border: "border-primary/20",
    text: "text-primary",
  },
};

const MATCH_FALLBACK_STYLE: IconStyle = COMPETITION_STYLE.league;

const ICON_BY_TYPE: Record<string, IconStyle> = {
  PLAYER_SKILL_IMPROVED: {
    icon: "trending_up",
    bg: "bg-primary/10",
    border: "border-primary/20",
    text: "text-primary",
  },
  PLAYER_SKILL_DECREASED: {
    icon: "trending_down",
    bg: "bg-error/10",
    border: "border-error/20",
    text: "text-error",
  },
  PLAYER_INJURED: {
    icon: "medical_services",
    bg: "bg-error/10",
    border: "border-error/20",
    text: "text-error",
  },
  PLAYER_RECOVERED: {
    icon: "healing",
    bg: "bg-primary/10",
    border: "border-primary/20",
    text: "text-primary",
  },
  PLAYER_PURCHASED: {
    icon: "person_add",
    bg: "bg-primary/10",
    border: "border-primary/20",
    text: "text-primary",
  },
  PLAYER_SOLD: {
    icon: "person_remove",
    bg: "bg-white/10",
    border: "border-white/20",
    text: "text-on-surface-variant",
  },
  TRANSFER_SOLIDARITY_RECEIVED: {
    icon: "sell",
    bg: "bg-signal-gold/15",
    border: "border-signal-gold/35",
    text: "text-signal-gold",
  },
  AUCTION_OUTBID: {
    icon: "gavel",
    bg: "bg-tertiary/10",
    border: "border-tertiary/20",
    text: "text-tertiary",
  },
  AUCTION_WON: {
    icon: "workspace_premium",
    bg: "bg-tertiary/10",
    border: "border-tertiary/20",
    text: "text-tertiary",
  },
  AUCTION_LOST: {
    icon: "cancel",
    bg: "bg-white/10",
    border: "border-white/20",
    text: "text-on-surface-variant",
  },
  STADIUM_CONSTRUCTION_COMPLETED: {
    icon: "stadium",
    bg: "bg-tertiary/10",
    border: "border-tertiary/20",
    text: "text-tertiary",
  },
  YOUTH_PROMOTED: {
    icon: "north",
    bg: "bg-primary/10",
    border: "border-primary/20",
    text: "text-primary",
  },
  YOUTH_RETIRED: {
    icon: "school",
    bg: "bg-surface-container-high",
    border: "border-white/10",
    text: "text-on-surface-variant",
  },
  YOUTH_FIXTURE_INVITE: {
    icon: "sports_soccer",
    bg: "bg-tertiary/10",
    border: "border-tertiary/20",
    text: "text-tertiary",
  },
  YOUTH_FIXTURE_ACCEPTED: {
    icon: "handshake",
    bg: "bg-primary/10",
    border: "border-primary/20",
    text: "text-primary",
  },
  ACADEMY_RATING_CHANGED: {
    icon: "trending_up",
    bg: "bg-primary/10",
    border: "border-primary/20",
    text: "text-primary",
  },
  FAN_COUNT_CHANGED: {
    icon: "groups",
    bg: "bg-primary/10",
    border: "border-primary/20",
    text: "text-primary",
  },
  SPONSORSHIP_RECEIVED: {
    icon: "account_balance_wallet",
    bg: "bg-signal-gold/15",
    border: "border-signal-gold/35",
    text: "text-signal-gold",
  },
  STAFF_HIRED: {
    icon: "person_add",
    bg: "bg-primary/10",
    border: "border-primary/20",
    text: "text-primary",
  },
  STAFF_RENEWED: {
    icon: "renewal",
    bg: "bg-primary/10",
    border: "border-primary/20",
    text: "text-primary",
  },
  STAFF_FIRED: {
    icon: "person_remove",
    bg: "bg-white/10",
    border: "border-white/20",
    text: "text-on-surface-variant",
  },
  STAFF_CONTRACT_EXPIRED: {
    icon: "person_remove",
    bg: "bg-tertiary/10",
    border: "border-tertiary/20",
    text: "text-tertiary",
  },
  FRIEND_REQUEST_RECEIVED: {
    icon: "person_add",
    bg: "bg-primary/10",
    border: "border-primary/20",
    text: "text-primary",
  },
  FRIEND_REQUEST_ACCEPTED: {
    icon: "handshake",
    bg: "bg-primary/10",
    border: "border-primary/20",
    text: "text-primary",
  },
};

const FALLBACK_ICON: IconStyle = {
  icon: "notifications",
  bg: "bg-white/10",
  border: "border-white/20",
  text: "text-on-surface-variant",
};

const TYPE_TO_KEY: Record<string, string> = {
  MATCH_RESULT_WIN: "matchResult_win",
  MATCH_RESULT_LOSS: "matchResult_loss",
  MATCH_RESULT_DRAW: "matchResult_draw",
  PLAYER_SKILL_IMPROVED: "playerSkillImproved",
  PLAYER_SKILL_DECREASED: "playerSkillDecreased",
  PLAYER_INJURED: "playerInjured",
  PLAYER_RECOVERED: "playerRecovered",
  PLAYER_PURCHASED: "playerPurchased",
  PLAYER_SOLD: "playerSold",
  TRANSFER_SOLIDARITY_RECEIVED: "transferSolidarityMother",
  AUCTION_OUTBID: "auctionOutbid",
  AUCTION_WON: "auctionWon",
  AUCTION_LOST: "auctionLost",
  STADIUM_CONSTRUCTION_COMPLETED: "stadiumConstructionCompleted",
  YOUTH_RETIRED: "youthRetired",
  YOUTH_PROMOTED: "youthPromoted",
  YOUTH_FIXTURE_INVITE: "youthFixtureInvite",
  YOUTH_FIXTURE_ACCEPTED: "youthFixtureAccepted",
  ACADEMY_RATING_CHANGED: "academyRatingIncreased",
  FAN_COUNT_CHANGED: "fanCountIncreased",
  SPONSORSHIP_RECEIVED: "sponsorshipReceived",
  STAFF_HIRED: "staffHired",
  STAFF_FIRED: "staffFiredNoFee",
  STAFF_RENEWED: "staffRenewed",
  STAFF_CONTRACT_EXPIRED: "staffContractExpired",
  FRIEND_REQUEST_RECEIVED: "friendRequestReceived",
  FRIEND_REQUEST_ACCEPTED: "friendRequestAccepted",
};

function formatAmount(amount: number): string {
  return `$${Math.round(Number(amount)).toLocaleString()}`;
}

export function NotificationRow({
  notification,
  onRead,
}: {
  notification: Notification;
  /** Called once the row flips to read, so the list can keep its count in sync. */
  onRead?: (id: string) => void;
}) {
  const tn = useTranslations("notification");
  const tc = useTranslations("club.stadiumPage.recentMatches");
  const tsr = useTranslations("staff.roles");
  const locale = useLocale();

  // Optimistic: the row dims as soon as the manager clicks through, and rolls
  // back if the API call fails. `readAt` arriving from the parent (e.g. the
  // "mark all read" button) also flips it, so state never disagrees.
  const [optimisticRead, setOptimisticRead] = useState(false);
  const read =
    optimisticRead ||
    (notification.readAt != null && notification.readAt > 0);

  const markRead = () => {
    if (read) return;
    setOptimisticRead(true);
    onRead?.(notification.id);
    window.dispatchEvent(new CustomEvent("goalxi:notification-read"));
    void api.notifications
      .markAsRead([notification.id])
      .catch(() => setOptimisticRead(false));
  };

  const { type, data } = notification;

  const resolveKey = (): string | null => {
    if (notification.messageKey?.startsWith("notification.")) {
      const raw = notification.messageKey.slice("notification.".length);
      // Rows written before the simulator was fixed carry snake_case keys
      // (`match_result_win`) while the bundle ships `matchResult_win`, and
      // some older kinds are fully camelCase (`playerSkillImproved`). Try
      // the raw key, the fully-camelised form, and the "camel head + verb
      // suffix" form before giving up.
      const camel = (s: string) =>
        s.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
      const parts = raw.split("_");
      const candidates = [raw, camel(raw)];
      if (parts.length > 1) {
        candidates.push(
          `${camel(parts.slice(0, -1).join("_"))}_${parts[parts.length - 1]}`,
        );
      }
      return candidates.find((candidate) => tn.has(candidate)) ?? null;
    }
    return TYPE_TO_KEY[type] ?? null;
  };

  const key = resolveKey();
  const isMatch = type.startsWith("MATCH_RESULT");

  // Match rows read as a sentence: who, where, the scoreline and the gate.
  // Everything needed is on the payload for rows written after the API took
  // over the notification (venue name, per-side score, attendance, revenue);
  // older rows fall back to the short legacy templates below.
  const opponent: string = data.opponent ?? "";
  const venueName: string =
    data.venueName ??
    (data.venue === "home" ? data.homeTeamName : data.awayTeamName) ??
    "";
  const ourScore =
    data.ourScore ??
    (data.venue === "away" ? data.awayScore : data.homeScore);
  const theirScore =
    data.theirScore ??
    (data.venue === "away" ? data.homeScore : data.awayScore);
  const hasMatchSentence =
    isMatch &&
    !!opponent &&
    ourScore != null &&
    theirScore != null &&
    data.attendance != null;

  // Legacy match rows (written by the simulator before the API took over)
  // fall back to the short templates; they have no venue/attendance payload.
  const hasGateRevenue = Number(data.ticketRevenue ?? 0) > 0;
  const sentence = hasMatchSentence
    ? tn(hasGateRevenue ? "matchResult" : "matchResultNoRevenue", {
        opponent,
        venue: venueName,
        ourScore,
        theirScore,
        attendance: Number(data.attendance).toLocaleString(),
        revenue: Number(data.ticketRevenue ?? 0).toLocaleString(),
      })
    : null;

  const legacyKey = isMatch ? (TYPE_TO_KEY[type] ?? null) : key;
  const staffRoleLabel =
    data.staffRole && tsr.has(data.staffRole)
      ? tsr(data.staffRole)
      : (data.staffRole ?? "");
  const staffFee =
    data.terminationFee != null
      ? `$${Number(data.terminationFee).toLocaleString()}`
      : "";
  const staffSalary =
    data.salary != null ? `$${Number(data.salary).toLocaleString()}` : "";
  const translated =
    legacyKey && tn.has(legacyKey)
      ? tn(legacyKey, {
          homeTeam: data.homeTeamName ?? "",
          awayTeam: data.awayTeamName ?? "",
          homeScore: data.homeScore ?? 0,
          awayScore: data.awayScore ?? 0,
          player: data.playerName ?? "",
          skill: data.skillType ?? "",
          staff: data.staffName ?? "",
          role: staffRoleLabel,
          fee: staffFee,
          salary: staffSalary,
          amount: data.amount != null ? formatAmount(data.amount) : "",
          price:
            data.transferPrice != null ? formatAmount(data.transferPrice) : "",
          rate: data.rate ?? "",
          buyer: data.buyerTeamName ?? "",
          newCapacity:
            data.newCapacity != null
              ? Number(data.newCapacity).toLocaleString()
              : "",
          level: data.level ?? "",
          academy: data.academyName ?? "",
          team: data.teamName ?? "",
          season: data.season ?? "",
          week: data.week ?? "",
          capacityCap:
            data.capacityCap != null
              ? Number(data.capacityCap).toLocaleString()
              : "",
          delta:
            data.delta != null ? Number(data.delta).toLocaleString() : "",
          points:
            data.points != null ? Number(data.points).toLocaleString() : "",
          ratingPoints:
            data.ratingPoints != null
              ? Number(data.ratingPoints).toLocaleString()
              : "",
          rating: data.rating ?? "",
          previousRating: data.previousRating ?? "",
          totalFans:
            data.totalFans != null
              ? Number(data.totalFans).toLocaleString()
              : "",
          manager: data.requesterName ?? data.accepterName ?? "",
        })
      : null;

  const title = sentence ?? translated ?? data.message ?? type;

  // Second line keeps only what the sentence doesn't say: round + competition.
  const meta: string[] = [];
  if (isMatch) {
    // `week` packs three league rounds, so prefer the matchday (`round`);
    // rows written before the payload carried it fall back to the week.
    if (data.season != null && data.round != null) {
      meta.push(
        tn("metaSeasonRound", { season: data.season, round: data.round }),
      );
    } else if (data.season != null && data.week != null) {
      meta.push(tn("metaSeasonWeek", { season: data.season, week: data.week }));
    }
    const competition = competitionLabel(tc, data.competition);
    if (competition) meta.push(competition);
  }

  const isAcademyLevelUp =
    (type === "ACADEMY_RATING_CHANGED" || type === "YOUTH_PROMOTED") &&
    data.rating != null &&
    data.previousRating != null &&
    Number(data.rating) > Number(data.previousRating);
  const isAcademyLevelDown =
    type === "ACADEMY_RATING_CHANGED" &&
    data.rating != null &&
    data.previousRating != null &&
    Number(data.rating) < Number(data.previousRating);

  const iconStyle = isMatch
    ? (COMPETITION_STYLE[data.competition ?? ""] ?? MATCH_FALLBACK_STYLE)
    : isAcademyLevelUp
      ? {
          icon: "star" as MaterialIconName,
          bg: "bg-signal-gold/15",
          border: "border-signal-gold/35",
          text: "text-signal-gold",
        }
      : isAcademyLevelDown
        ? {
            icon: "trending_down" as MaterialIconName,
            bg: "bg-error/15",
            border: "border-error/35",
            text: "text-error",
          }
        : type === "ACADEMY_RATING_CHANGED" && Number(data.signedDelta ?? 0) < 0
          ? {
              icon: "trending_down" as MaterialIconName,
              bg: "bg-error/10",
              border: "border-error/20",
              text: "text-error",
            }
          : type === "FAN_COUNT_CHANGED" && Number(data.signedDelta ?? 0) < 0
            ? {
                icon: "groups" as MaterialIconName,
                bg: "bg-error/10",
                border: "border-error/20",
                text: "text-error",
              }
            : (ICON_BY_TYPE[type] ?? FALLBACK_ICON);
  const isStaff = type.startsWith("STAFF_");
  const isAcademyStaff =
    Boolean(data.isAcademy) ||
    data.staffRole === "youth_coach" ||
    data.staffRole === "youth_scout" ||
    data.staffRole === "youth_analyst";
  const href =
    type === "SPONSORSHIP_RECEIVED"
      ? `/${locale}/club/finance`
      : type === "FAN_COUNT_CHANGED"
        ? `/${locale}/club`
        : type === "ACADEMY_RATING_CHANGED"
      ? `/${locale}/academy/overview`
      : type === "YOUTH_FIXTURE_INVITE" || type === "YOUTH_FIXTURE_ACCEPTED"
        ? `/${locale}/academy/matches`
      : type === "FRIEND_REQUEST_RECEIVED"
        ? `/${locale}/friends?tab=requests`
      : type === "FRIEND_REQUEST_ACCEPTED"
        ? `/${locale}/friends`
        : isStaff
          ? `/${locale}/${isAcademyStaff ? "academy/staff" : "staff"}`
          : isMatch && data.matchId
            ? `/${locale}/matches/${data.matchId}`
            : data.playerId
              ? `/${locale}/players/${data.playerId}`
              : data.stadiumId
                ? `/${locale}/stadium/${data.stadiumId}`
                : // Rows written before the payload carried `stadiumId` still know
                  // their team, and the entry page resolves it to the ground.
                  data.teamId
                  ? `/${locale}/club/stadium?team=${data.teamId}`
                  : null;

  const content = (
    <div
      className={`p-4 flex items-start gap-3 transition-colors cursor-pointer group ${
        read ? "hover:bg-white/[0.04]" : "bg-primary/[0.04] hover:bg-primary/[0.08]"
      }`}
    >
      <div
        className={`w-9 h-9 rounded-lg ${iconStyle.bg} border ${iconStyle.border} flex items-center justify-center ${iconStyle.text} shrink-0 ${
          read ? "opacity-85" : ""
        }`}
      >
        <AppIcon name={iconStyle.icon} className="text-sm" />
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-start gap-2">
          {!read && (
            <span className="mt-[7px] h-1.5 w-1.5 rounded-full bg-primary shrink-0" />
          )}
          <h4
            className={`text-xs leading-relaxed line-clamp-2 transition-colors ${
              read
                ? "font-normal text-on-surface/85 group-hover:text-on-surface"
                : "font-medium text-on-surface group-hover:text-primary"
            }`}
          >
            {title}
          </h4>
        </div>
        {meta.length > 0 && (
          <p className="mt-1 font-label text-[11px] text-on-surface-variant/85 tracking-wide truncate">
            {meta.join(" · ")}
          </p>
        )}
      </div>
      <div className="flex flex-col items-end gap-1 shrink-0 pt-0.5">
        <span className="text-[10px] text-on-surface-variant/75 whitespace-nowrap">
          {relativeTime(notification.createdAt, tn)}
        </span>
        {href && (
          <AppIcon
            name="chevron_right"
            className="text-on-surface-variant group-hover:text-primary"
          />
        )}
      </div>
    </div>
  );

  return href ? (
    <Link href={href} onClick={markRead}>
      {content}
    </Link>
  ) : (
    <div onClick={markRead}>{content}</div>
  );
}

function competitionLabel(
  t: ReturnType<typeof useTranslations>,
  competition?: string | null,
): string | null {
  switch (competition) {
    case "league":
      return t("compLeague");
    case "cup":
      return t("compCup");
    case "playoff":
      return t("compPlayoff");
    case "tournament":
      return t("compTournament");
    case "friendly":
      return t("compFriendly");
    case "national_team":
      return t("compNational");
    default:
      return null;
  }
}

function relativeTime(
  timestamp: number,
  t: ReturnType<typeof useTranslations>,
): string {
  const diff = Date.now() - timestamp;
  const days = Math.floor(diff / 86_400_000);
  if (days > 0) return t("timeDaysAgo", { count: days });
  const hours = Math.floor(diff / 3_600_000);
  if (hours > 0) return t("timeHoursAgo", { count: hours });
  const minutes = Math.floor(diff / 60_000);
  if (minutes > 0) return t("timeMinutesAgo", { count: minutes });
  return t("timeJustNow");
}
