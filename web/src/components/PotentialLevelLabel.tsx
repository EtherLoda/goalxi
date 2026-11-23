"use client";

import { useLocale } from "next-intl";
import { getSkillTierLabel, type SkillTierLocale } from "@/lib/skill-tier";

interface Props {
    /** 0-20 potential level; null/undefined while the ceiling is fogged. */
    level: number | null | undefined;
    className?: string;
    /** Shown when the level is unknown. */
    fallback?: string;
    /** Append the number, e.g. "顶尖 (12)". Default true. */
    showNumber?: boolean;
}

/**
 * Potential level on the same 21-tier scale as skills (potential-level
 * plan P1). "顶尖 (12)" means the player's four strongest skills can average
 * 12. Replaces the old five-band `potentialTier` badge.
 */
export function PotentialLevelLabel({ level, className, fallback = "—", showNumber = true }: Props) {
    const rawLocale = useLocale();
    const locale: SkillTierLocale = rawLocale === "zh" ? "zh" : "en";
    if (typeof level !== "number" || !Number.isFinite(level)) {
        return <span className={className}>{fallback}</span>;
    }
    const safe = Math.max(0, Math.min(20, Math.floor(level)));
    const label = getSkillTierLabel(safe, locale);
    return (
        <span className={className} title={String(safe)}>
            {showNumber ? `${label} (${safe})` : label}
        </span>
    );
}
