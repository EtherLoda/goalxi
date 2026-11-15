"use client";

import { useEffect, useState } from "react";
import { AppIcon } from "@/components/icons/AppIcon";
import { formatClock } from "@/lib/format-datetime";

/**
 * The game's canonical clock: GoalXI runs on Beijing time (UTC+8).
 *
 * Deliberately NOT wired to `gameStore.timezone` — that setting exists so a
 * user can read kickoff times in their own zone, but this chip answers
 * "what time is it in the game world", which is Beijing regardless of where
 * the reader lives. `useTimezone()` remains the source for every other
 * timestamp on the page.
 */
const GAME_TIMEZONE = "Asia/Shanghai";

interface HeaderClockProps {
  /** Localised label; used as tooltip + accessible name. */
  label: string;
  /** UI locale — affects digit shaping only, never the timezone. */
  locale: string;
}

export default function HeaderClock({ label, locale }: HeaderClockProps) {
  // `null` until mount: rendering a real time during SSR would hydrate
  // against a string that is already a second stale, and every tick would
  // then be a mismatch for React to reconcile.
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    const tick = () => setNow(new Date());
    // The first tick goes through a timer rather than running inline: a
    // synchronous setState in an effect body renders twice before paint.
    const start = window.setTimeout(tick, 0);
    const timer = window.setInterval(tick, 1000);
    return () => {
      window.clearTimeout(start);
      window.clearInterval(timer);
    };
  }, []);

  return (
    <span
      title={label}
      aria-label={label}
      className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-surface-container/60 border border-white/5"
    >
      <AppIcon
        name="schedule"
        className="text-[13px] text-on-surface-variant/70"
      />
      <span className="font-label text-[10px] font-black tracking-widest text-on-surface-variant tabular-nums">
        {now ? formatClock(now, { locale, timeZone: GAME_TIMEZONE }) : "--:--:--"}
      </span>
      <span className="font-label text-[9px] font-black uppercase tracking-widest text-primary/70">
        UTC+8
      </span>
    </span>
  );
}
