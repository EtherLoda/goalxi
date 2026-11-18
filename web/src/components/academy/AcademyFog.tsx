"use client";

import clsx from "clsx";
import { useTranslations } from "next-intl";
import type { AcademySkill } from "@/lib/api";
import { groupSkills, skillSpecsFor } from "@/components/player/skill-groups";
import {
  CATEGORY_ACCENT,
  groupTitleKey,
} from "@/components/player/profile/player-profile-primitives";

/**
 * Youth fog, 2026-11-18 (revised): the current level and the ceiling are
 * revealed independently, so one skill has three visible states:
 *   both null      -> the row is not rendered at all
 *   current only   -> solid bar, one number
 *   potential only -> hollow dashed track with a pale fill
 *   both           -> pale ceiling bar behind the solid current bar
 * Training reveals the current level, a video review reveals a ceiling.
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
  const hasCurrent = skill.current !== null;
  const hasPotential = skill.potential !== null;
  if (!hasCurrent && !hasPotential) return null;
  if (!hasCurrent) {
    return (
      <div className="relative h-1.5 w-full overflow-hidden rounded-full border border-dashed border-primary/40 bg-primary/[0.06]">
        <div
          className="absolute inset-y-0 left-0 rounded-full bg-primary/20 transition-all duration-300 motion-reduce:transition-none"
          style={{ width: fillWidth(skill.potential as number) + "%" }}
        />
      </div>
    );
  }
  const current = skill.current as number;
  const potential = Math.max(current, skill.potential ?? current);
  return (
    <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-surface-container-highest">
      {hasPotential ? (
        <div
          className="absolute inset-y-0 left-0 rounded-full bg-primary/25 transition-all duration-300 motion-reduce:transition-none"
          style={{ width: fillWidth(potential) + "%" }}
        />
      ) : null}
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
  const hasCurrent = skill.current !== null;
  const hasPotential = skill.potential !== null;
  if (!hasCurrent && !hasPotential) return null;
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-2">
        <span className="truncate font-headline text-xs text-on-surface-variant">
          {name}
        </span>
        <span className="flex items-baseline gap-1 font-label text-kicker font-bold tabular-nums">
          <span className={hasCurrent ? "text-on-surface" : "text-outline"}>
            {hasCurrent ? skill.current : "?"}
          </span>
          <span className="text-outline">/</span>
          <span className={hasPotential ? "text-primary/85" : "text-outline"}>
            {hasPotential ? skill.potential : "?"}
          </span>
        </span>
      </div>
      <FogSkillBar skill={skill} />
    </div>
  );
}

/**
 * The academy skill grid: same four category columns and the same heading
 * bar as the senior `PlayerSkillGrid`, but rows whose both numbers are still
 * fogged are dropped instead of being drawn as an empty track.
 */
export function AcademySkillGrid({
  skills,
  isGoalkeeper,
  nameOf,
}: {
  skills: AcademySkill[];
  isGoalkeeper: boolean;
  nameOf: (key: string) => string;
}) {
  const t = useTranslations("squad.skills");
  const byKey = new Map(skills.map((skill) => [skill.key, skill]));
  const groups = groupSkills(skillSpecsFor(isGoalkeeper))
    .map((group) => ({
      category: group.category,
      rows: group.specs
        .map((spec) => byKey.get(spec.key))
        .filter(
          (skill): skill is AcademySkill =>
            !!skill && (skill.current !== null || skill.potential !== null),
        ),
    }))
    .filter((group) => group.rows.length > 0);
  if (groups.length === 0) return null;
  return (
    <div className="grid min-w-0 max-w-[980px] gap-x-gutter gap-y-panel sm:grid-cols-2 lg:grid-cols-4">
      {groups.map((group) => (
        <div key={group.category} className="min-w-0 space-y-2">
          <div className="flex items-center gap-1.5">
            <span className={clsx("h-3 w-1 rounded-full", CATEGORY_ACCENT[group.category])} />
            <span className="font-label text-kicker font-bold uppercase tracking-[0.12em] text-on-surface-variant">
              {t(groupTitleKey(group.category, isGoalkeeper))}
            </span>
          </div>
          {group.rows.map((skill) => (
            <FogSkillRow key={skill.key} skill={skill} name={nameOf(skill.key)} />
          ))}
        </div>
      ))}
    </div>
  );
}

/** Legend for the three states a skill row can be in. */
export function FogLegend() {
  const t = useTranslations("youth.academy");
  return (
    <div className="flex flex-wrap items-center gap-3 font-label text-kicker uppercase tracking-[0.12em] text-outline">
      <span className="flex items-center gap-1.5">
        <span aria-hidden className="inline-block h-1.5 w-6 rounded-full border border-dashed border-outline-variant/40" />
        {t("fogUnknown")}
      </span>
      <span className="flex items-center gap-1.5">
        <span aria-hidden className="inline-block h-1.5 w-6 rounded-full bg-primary/25" />
        {t("fogCurrent")}
      </span>
      <span className="flex items-center gap-1.5">
        <span aria-hidden className="inline-block h-1.5 w-6 rounded-full border border-dashed border-primary/50 bg-primary/20" />
        {t("fogPotential")}
      </span>
    </div>
  );
}
