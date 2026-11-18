"use client";

import clsx from "clsx";
import { useTranslations } from "next-intl";
import type { AcademySkill } from "@/lib/api";

/**
 * Youth fog has two states since 2026-11-18 (RFC 0002 6.2, revised):
 *   unknown -> dashed, striped track and a literal `?`
 *   known   -> two concrete numbers, current and potential, on one 20-level
 *              track: the pale bar is the ceiling, the solid bar is today.
 * The old +/-4 / +/-2 bands are gone; a scout either knows a skill or he does
 * not, and once he knows it there is nothing left to narrow.
 */
const SCALE = 20;

function pct(level: number): number {
  return ((Math.max(1, Math.min(SCALE, Math.round(level))) - 1) / SCALE) * 100;
}

/** Width of a bar that reaches `level` on the 20-level track. */
function fillWidth(level: number): number {
  return Math.max(3, pct(level));
}

export function FogSkillBar({ skill }: { skill: AcademySkill }) {
  if (!skill.known || skill.current === null) {
    return (
      <div
        aria-hidden
        className="h-2 w-full rounded-full border border-dashed border-outline-variant/30"
        style={{
          backgroundImage:
            "repeating-linear-gradient(45deg, rgba(255,255,255,0.05) 0 2px, transparent 2px 6px)",
        }}
      />
    );
  }
  const current = skill.current;
  const potential = Math.max(current, skill.potential ?? current);
  return (
    <div className="relative h-2 w-full overflow-hidden rounded-full bg-white/5">
      <div
        className="absolute inset-y-0 left-0 rounded-full bg-primary/25 transition-all duration-300 motion-reduce:transition-none"
        style={{ width: fillWidth(potential) + "%" }}
      />
      <div
        className="absolute inset-y-0 left-0 rounded-full bg-primary transition-all duration-300 motion-reduce:transition-none"
        style={{ width: fillWidth(current) + "%" }}
      />
    </div>
  );
}

export function FogSkillRow({
  skill,
  name,
}: {
  skill: AcademySkill;
  name: string;
}) {
  const known = skill.known && skill.current !== null;
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <span
          className={clsx(
            "truncate font-headline text-xs",
            known ? "text-muted" : "text-faint",
          )}
        >
          {name}
        </span>
        {known ? (
          <span className="flex items-baseline gap-1 font-label text-[10px] font-bold tabular-nums">
            <span className="text-frost">{skill.current}</span>
            <span className="text-faint">→ {skill.potential ?? skill.current}</span>
          </span>
        ) : (
          <span className="font-label text-[10px] font-bold text-faint">?</span>
        )}
      </div>
      <FogSkillBar skill={skill} />
    </div>
  );
}

export function AcademySkillGrid({
  skills,
  nameOf,
  columns = 2,
}: {
  skills: AcademySkill[];
  nameOf: (key: string) => string;
  columns?: 1 | 2;
}) {
  return (
    <div
      className={clsx(
        "grid gap-x-8 gap-y-3",
        columns === 2 ? "sm:grid-cols-2" : "grid-cols-1",
      )}
    >
      {skills.map((skill) => (
        <FogSkillRow key={skill.key} skill={skill} name={nameOf(skill.key)} />
      ))}
    </div>
  );
}

/** Two-line key: `?` vs `current → potential`. */
export function FogLegend() {
  const t = useTranslations("youth.academy");
  return (
    <div className="flex flex-wrap items-center gap-4 font-label text-[9px] uppercase tracking-wider text-faint">
      <span className="flex items-center gap-1.5">
        <span
          aria-hidden
          className="inline-block h-2 w-6 rounded-full border border-dashed border-outline-variant/30"
        />
        {t("fogUnknown")}
      </span>
      <span className="flex items-center gap-1.5">
        <span aria-hidden className="relative inline-block h-2 w-6 overflow-hidden rounded-full bg-primary/25">
          <span className="absolute inset-y-0 left-0 w-2/5 rounded-full bg-primary" />
        </span>
        {t("fogKnown")}
      </span>
    </div>
  );
}
