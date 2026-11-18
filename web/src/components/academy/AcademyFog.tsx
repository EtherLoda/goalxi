"use client";

import clsx from "clsx";
import type { AcademySkill } from "@/lib/api";

/**
 * The four fog states share one 20-level track (blueprint 6.2):
 *   0  unknown  -> dashed, striped, no numbers at all
 *   1  rumour   -> a wide band (the API sends value +-4)
 *   2  scouted  -> a narrow band (+-2) with a centre tick
 *   3  known    -> a solid bar, exactly like the senior SkillBar
 * The band width *is* the uncertainty, so the eye reads confidence without
 * a legend; the reveal (0->1->2->3) is a 300ms width transition.
 */
const SCALE = 20;

function pct(level: number) {
  return ((Math.max(1, Math.min(SCALE, level)) - 1) / SCALE) * 100;
}

export function FogSkillBar({ skill }: { skill: AcademySkill }) {
  const known = skill.awareness >= 3 && skill.value !== null;
  const hidden = skill.awareness <= 0;
  const left = pct(skill.min);
  const width = known
    ? Math.max(3, pct(skill.value ?? skill.min))
    : Math.max(4, pct(skill.max + 1) - pct(skill.min));

  if (hidden) {
    return (
      <div
        aria-hidden
        className="h-2 w-full rounded-full border border-dashed border-white/10"
        style={{
          backgroundImage:
            "repeating-linear-gradient(45deg, rgba(255,255,255,0.05) 0 2px, transparent 2px 6px)",
        }}
      />
    );
  }

  return (
    <div className="relative h-2 w-full overflow-hidden rounded-full bg-white/5">
      <div
        className={clsx(
          "absolute inset-y-0 rounded-full transition-all duration-300 motion-reduce:transition-none",
          known ? "bg-primary" : skill.awareness >= 2 ? "bg-primary/45" : "bg-primary/25",
        )}
        style={{ left: left + "%", width: width + "%" }}
      />
      {!known && skill.awareness >= 2 ? (
        <div
          className="absolute inset-y-0 w-[1px] bg-white/50"
          style={{ left: ((pct(skill.min) + pct(skill.max + 1)) / 2) + "%" }}
        />
      ) : null}
      {known ? (
        <div
          className="absolute inset-y-0 w-[2px] bg-white/80"
          style={{ left: pct(skill.value ?? skill.min) + "%" }}
        />
      ) : null}
    </div>
  );
}

export function fogValueLabel(skill: AcademySkill): string {
  if (skill.awareness <= 0) return "?";
  if (skill.awareness >= 3 && skill.value !== null) return String(skill.value);
  return skill.min + "–" + skill.max;
}

export function FogSkillRow({
  skill,
  name,
}: {
  skill: AcademySkill;
  name: string;
}) {
  const exact = skill.awareness >= 3;
  const fogged = skill.awareness <= 0;
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <span
          className={clsx(
            "truncate font-headline text-xs",
            fogged ? "text-faint" : "text-muted",
          )}
        >
          {name}
        </span>
        <span
          className={clsx(
            "font-label text-[10px] font-bold tabular-nums",
            exact ? "text-frost" : fogged ? "text-faint" : "text-muted",
          )}
        >
          {fogValueLabel(skill)}
        </span>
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

/** Overall is a band until every skill is known; the midpoint is the headline. */
export function OverallBand({
  value,
  range,
}: {
  value: number;
  range: { min: number; max: number };
}) {
  return (
    <span className="inline-flex items-baseline gap-1.5">
      <span className="font-headline text-2xl font-black tabular-nums text-frost">{value}</span>
      {range.min !== range.max ? (
        <span className="font-label text-[10px] tabular-nums text-faint">
          {range.min + "–" + range.max}
        </span>
      ) : null}
    </span>
  );
}

export function FogLegend() {
  return (
    <div className="flex flex-wrap items-center gap-4 font-label text-[9px] uppercase tracking-wider text-faint">
      <span className="flex items-center gap-1.5">
        <span
          aria-hidden
          className="inline-block h-2 w-6 rounded-full border border-dashed border-white/15"
        />
        ?
      </span>
      <span className="flex items-center gap-1.5">
        <span aria-hidden className="inline-block h-2 w-6 rounded-full bg-primary/25" />
        +-4
      </span>
      <span className="flex items-center gap-1.5">
        <span aria-hidden className="inline-block h-2 w-6 rounded-full bg-primary/45" />
        +-2
      </span>
      <span className="flex items-center gap-1.5">
        <span aria-hidden className="inline-block h-2 w-6 rounded-full bg-primary" />
        exact
      </span>
    </div>
  );
}
