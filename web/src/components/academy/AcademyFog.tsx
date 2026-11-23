"use client";

import clsx from "clsx";
import { useTranslations } from "next-intl";
import type { AcademySkill } from "@/lib/api";
import { CATEGORY_BARS, CATEGORY_COLORS, SKILL_MAX } from "@/components/player/skill-display";
import { groupSkills, skillSpecsFor } from "@/components/player/skill-groups";
import {
  CATEGORY_ACCENT,
  groupTitleKey,
} from "@/components/player/profile/player-profile-primitives";

/**
 * Youth skills, 2026-11-18 (second revision): the same bar the senior
 * `PlayerSkillGrid` draws, except either half of the pair can still be
 * fogged. Every skill of the position is always rendered — a fogged one is
 * not hidden, it just shows `?` and an empty track.
 *
 *   current + potential known -> pale ceiling bar behind the solid bar
 *   current only              -> solid bar, `current/?`
 *   potential only            -> pale ceiling bar only, `?/potential`
 *   neither                   -> empty track, `?/?`
 */

function barPct(level: number): number {
  return Math.max(0, Math.min(100, (level / SKILL_MAX) * 100));
}

export function FogSkillBar({
  skill,
  category,
}: {
  skill: AcademySkill;
  category: keyof typeof CATEGORY_BARS;
}) {
  const currentPct = skill.current === null ? 0 : barPct(skill.current);
  const potentialPct =
    skill.potential === null ? currentPct : Math.max(currentPct, barPct(skill.potential));
  return (
    <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-surface-container-highest">
      {skill.potential !== null ? (
        <div
          className={clsx(
            "absolute inset-y-0 left-0 rounded-full opacity-25 transition-all duration-300 motion-reduce:transition-none",
            CATEGORY_BARS[category],
          )}
          style={{ width: potentialPct + "%" }}
        />
      ) : null}
      {skill.current !== null ? (
        <div
          className={clsx(
            "absolute inset-y-0 left-0 rounded-full transition-all duration-300 motion-reduce:transition-none",
            CATEGORY_BARS[category],
          )}
          style={{ width: currentPct + "%" }}
        />
      ) : null}
    </div>
  );
}

export function FogSkillRow({
  skill,
  name,
  category,
}: {
  skill: AcademySkill;
  name: string;
  category: keyof typeof CATEGORY_BARS;
}) {
  const bothFogged = skill.current === null && skill.potential === null;
  return (
    <div className="space-y-1">
      <div className="flex justify-between text-[10px] font-bold uppercase tracking-wider text-on-surface-variant">
        <span>{name}</span>
        <span className={bothFogged ? "text-on-surface-variant/60" : CATEGORY_COLORS[category]}>
          {skill.current === null ? "?" : Math.floor(skill.current)}
          <span className="text-on-surface-variant/60">
            {"/" + (skill.potential === null ? "?" : Math.floor(skill.potential))}
          </span>
        </span>
      </div>
      <FogSkillBar skill={skill} category={category} />
    </div>
  );
}

/**
 * The academy skill grid: same four category columns, colours and heading bar
 * as the senior `PlayerSkillGrid`, with every skill of the position listed.
 */
export function AcademySkillGrid({
  skills,
  isGoalkeeper,
  nameOf,
  columns = 4,
}: {
  skills: AcademySkill[];
  isGoalkeeper: boolean;
  nameOf: (key: string) => string;
  /** 4 = squad pane; 2 = profile card (same split as the senior PlayerSkillGrid). */
  columns?: 2 | 4;
}) {
  const t = useTranslations("squad.skills");
  const byKey = new Map(skills.map((skill) => [skill.key, skill]));
  const groups = groupSkills(skillSpecsFor(isGoalkeeper));
  return (
    <div
      className={
        columns === 4
          ? "grid min-w-0 max-w-[980px] gap-x-gutter gap-y-panel sm:grid-cols-2 lg:grid-cols-4"
          : "grid min-w-0 justify-items-center gap-x-gutter gap-y-panel sm:grid-cols-2"
      }
    >
      {groups.map((group) => (
        <div
          key={group.category}
          className={columns === 4 ? "min-w-0 space-y-2" : "w-full min-w-0 max-w-[240px] space-y-2"}
        >
          <div className="flex items-center gap-1.5">
            <span className={clsx("h-3 w-1 rounded-full", CATEGORY_ACCENT[group.category])} />
            <span className="font-label text-kicker font-bold uppercase tracking-[0.12em] text-on-surface-variant">
              {t(groupTitleKey(group.category, isGoalkeeper))}
            </span>
          </div>
          <div className="flex flex-col gap-3">
            {group.specs.map((spec) => {
              const skill = byKey.get(spec.key);
              if (!skill) return null;
              return (
                <FogSkillRow
                  key={skill.key}
                  skill={skill}
                  name={nameOf(skill.key)}
                  category={group.category}
                />
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Legend: an empty track is fogged, the pale bar is the ceiling, the solid bar is now. */
export function FogLegend() {
  const t = useTranslations("youth.academy");
  return (
    <div className="flex flex-wrap items-center gap-3 font-label text-kicker uppercase tracking-[0.12em] text-outline">
      <span className="flex items-center gap-1.5">
        <span aria-hidden className="inline-block h-1.5 w-6 rounded-full bg-surface-container-highest" />
        {t("fogUnknown")}
      </span>
      <span className="flex items-center gap-1.5">
        <span aria-hidden className="inline-block h-1.5 w-6 rounded-full bg-primary/25" />
        {t("fogPotential")}
      </span>
      <span className="flex items-center gap-1.5">
        <span aria-hidden className="inline-block h-1.5 w-6 rounded-full bg-primary" />
        {t("fogCurrent")}
      </span>
    </div>
  );
}
