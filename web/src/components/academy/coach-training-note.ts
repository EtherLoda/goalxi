import type { AcademyTrainingUpdateEntry } from "@/lib/api";
import { getSkillTierLabel, type SkillTierLocale } from "@/lib/skill-tier";

function pickVariant<T>(seed: number, options: readonly T[]): T {
  const index = Math.abs(seed) % options.length;
  return options[index];
}

function noteSeed(season: number, week: number, playerId: number, salt = 0): number {
  return ((season * 97 + week * 31 + playerId * 17 + salt * 13) >>> 0);
}

/**
 * Build natural coach-voice commentary for one youth player's latest weekly
 * training update. Strictly reads only revealed levels returned by the server,
 * never guessing or leaking fogged values.
 */
export function buildCoachTrainingNote(params: {
  season: number;
  week: number;
  entry: AcademyTrainingUpdateEntry;
  displayName: string;
  skillName: (key: string) => string;
  locale: SkillTierLocale;
}): string {
  const { season, week, entry, displayName, skillName, locale } = params;
  const seed = noteSeed(season, week, entry.playerId);
  const tier = (level: number) => getSkillTierLabel(level, locale);
  const reveal = entry.reveals[0] ?? null;

  // Non-slotted surprise observation
  if (!entry.inSlot) {
    if (reveal && reveal.level !== null) {
      const s = skillName(reveal.skill);
      const t = tier(reveal.level);
      if (reveal.side === "potential") {
        return locale === "zh"
          ? pickVariant(seed, [
              `顺便一提，没在重点名额里的 ${displayName} 这周合练表现很亮眼，我看他的${s}上限有望达到「${t}」水平。`,
              `对了，${displayName} 虽然没进本周重点名额，但日常合练挺出彩，他的${s}将来可能练到「${t}」水平。`,
            ])
          : pickVariant(seed, [
              `By the way, ${displayName} caught my eye in general drills even outside the main slots — his ${s} looks like it could reach ${t}.`,
              `One side note: ${displayName} stood out in squad drills this week, and his ${s} ceiling appears to be around ${t}.`,
            ]);
      }
      return locale === "zh"
        ? pickVariant(seed, [
            `顺便一提，没在重点名额里的 ${displayName} 这周日常合练挺抢眼，目前看他的${s}已经有「${t}」水平。`,
            `对了，这周队内合练里我留意了一下 ${displayName}，他的${s}现在大概在「${t}」水平。`,
          ])
        : pickVariant(seed, [
            `By the way, ${displayName} looked sharp in general drills this week — I'd put his ${s} at around ${t} right now.`,
            `One side note: watching ${displayName} in squad sessions, his ${s} already looks ${t}.`,
          ]);
    }
    return locale === "zh"
      ? `${displayName} 这周跟着大部队完成了日常合练，状态保持得挺稳定。`
      : `${displayName} completed general squad drills this week and kept a steady rhythm.`;
  }

  const trainedSkill = entry.skillKey ? skillName(entry.skillKey) : null;
  const parts: string[] = [];
  let mentionedCurrentOnTrained = false;

  if (entry.exposureMinutes <= 0) {
    if (trainedSkill) {
      parts.push(
        locale === "zh"
          ? pickVariant(seed, [
              `${displayName} 这周没上场踢比赛，光靠训练场缺少实战强度，${trainedSkill}没能拿到有效提升。`,
              `${displayName} 本周没有出场时间，${trainedSkill}的训练节奏受了些影响。`,
            ])
          : pickVariant(seed, [
              `${displayName} didn't get match minutes this week, so his ${trainedSkill} session lacked real match intensity.`,
              `${displayName} sat out this week's match, which held back his progress in ${trainedSkill}.`,
            ]),
      );
    } else {
      parts.push(
        locale === "zh"
          ? `${displayName} 这周没有获得出场时间，训练收效比较有限。`
          : `${displayName} had no match minutes this week, limiting his training gains.`,
      );
    }
  } else if (entry.leveledUp && trainedSkill && entry.trainedCurrentLevel !== null) {
    const t = tier(entry.trainedCurrentLevel);
    mentionedCurrentOnTrained = true;
    parts.push(
      locale === "zh"
        ? pickVariant(seed, [
            `${displayName} 这周进展不错，${trainedSkill}已经提升到了「${t}」水平。`,
            `${displayName} 本周练得很扎实，${trainedSkill}正式跨进了「${t}」水平。`,
            `${displayName} 这周状态火热，经过实战和加练，${trainedSkill}现在已经是「${t}」水平了。`,
          ])
        : pickVariant(seed, [
            `${displayName} made solid progress this week — his ${trainedSkill} has stepped up to ${t}.`,
            `${displayName} put in a strong week and pushed his ${trainedSkill} up to ${t}.`,
            `Great week from ${displayName}: his ${trainedSkill} is now at a ${t} level.`,
          ]),
    );
  } else if (entry.leveledUp && trainedSkill) {
    parts.push(
      locale === "zh"
        ? `${displayName} 这周在${trainedSkill}上进步很明显，训练效果已经体现出来了。`
        : `${displayName} showed clear improvement in ${trainedSkill} this week.`,
    );
  } else if (trainedSkill && entry.trainedCurrentLevel !== null) {
    const t = tier(entry.trainedCurrentLevel);
    mentionedCurrentOnTrained = true;
    parts.push(
      locale === "zh"
        ? pickVariant(seed, [
            `${displayName} 这周进展不错，目前看他的${trainedSkill}大概是「${t}」水平。`,
            `${displayName} 本周重点打磨了${trainedSkill}，现在已经展现出「${t}」水平。`,
            `${displayName} 这周练${trainedSkill}很投入，目前水准稳定在「${t}」左右。`,
          ])
        : pickVariant(seed, [
            `${displayName} had a productive week — his ${trainedSkill} is currently around ${t}.`,
            `${displayName} focused on ${trainedSkill} this week and looks to be at a ${t} level right now.`,
            `${displayName} worked hard on ${trainedSkill} and is showing ${t} ability at the moment.`,
          ]),
    );
  } else if (trainedSkill) {
    parts.push(
      locale === "zh"
        ? pickVariant(seed, [
            `${displayName} 这周跟着练了${trainedSkill}，整体投入度不错，正在稳步积累中。`,
            `${displayName} 本周重点练了${trainedSkill}，还需要再多观察几次才能摸准他现在的底子。`,
          ])
        : pickVariant(seed, [
            `${displayName} put in steady work on ${trainedSkill} this week and is building up nicely.`,
            `${displayName} trained ${trainedSkill} this week — I'll need a little more time to pin down his exact current level.`,
          ]),
    );
  }

  // Follow-up remark ("顺便一提...") for newly revealed side or known ceiling
  const seed2 = noteSeed(season, week, entry.playerId, 1);
  if (reveal && reveal.level !== null) {
    const rs = skillName(reveal.skill);
    const rt = tier(reveal.level);
    const isSameSkill = reveal.skill === entry.skillKey;

    if (isSameSkill && reveal.side === "potential") {
      parts.push(
        locale === "zh"
          ? pickVariant(seed2, [
              `顺便一提，他的${rs}以后可能达到「${rt}」水平。`,
              `另外我看他的${rs}上限不低，未来有望练到「${rt}」水平。`,
            ])
          : pickVariant(seed2, [
              `By the way, his ${rs} could eventually reach ${rt}.`,
              `Also worth noting: his ${rs} ceiling looks to be around ${rt}.`,
            ]),
      );
    } else if (isSameSkill && reveal.side === "current" && !mentionedCurrentOnTrained) {
      parts.push(
        locale === "zh"
          ? `不过这周还是摸清了他的${rs}目前大概在「${rt}」水平。`
          : `Still, I got a clear read on him — his ${rs} is currently around ${rt}.`,
      );
    } else if (!isSameSkill) {
      if (reveal.side === "potential") {
        parts.push(
          locale === "zh"
            ? pickVariant(seed2, [
                `顺便一提，这周我还留意到他的${rs}潜力不错，未来可能达到「${rt}」水平。`,
                `另外我顺带观察了下他的${rs}，上限大概能摸到「${rt}」水平。`,
              ])
            : pickVariant(seed2, [
                `By the way, I also noticed his ${rs} has real upside — it could reach ${rt}.`,
                `Side note: his ${rs} ceiling looks like it could top out around ${rt}.`,
              ]),
        );
      } else {
        parts.push(
          locale === "zh"
            ? pickVariant(seed2, [
                `顺便一提，这周我还看清了他的${rs}，目前大概在「${rt}」水平。`,
                `另外顺带摸了下底，他的${rs}现在已经是「${rt}」水平了。`,
              ])
            : pickVariant(seed2, [
                `By the way, I also got a read on his ${rs} — it's currently around ${rt}.`,
                `Side note: his ${rs} already looks to be at a ${rt} level.`,
              ]),
        );
      }
    } else if (entry.trainedPotentialLevel !== null && trainedSkill) {
      const pt = tier(entry.trainedPotentialLevel);
      parts.push(
        locale === "zh"
          ? `顺便一提，他的${trainedSkill}上限大概能达到「${pt}」水平。`
          : `By the way, his ${trainedSkill} could reach ${pt}.`,
      );
    }
  } else if (entry.trainedPotentialLevel !== null && trainedSkill) {
    const pt = tier(entry.trainedPotentialLevel);
    parts.push(
      locale === "zh"
        ? `顺便一提，他的${trainedSkill}上限大概能达到「${pt}」水平。`
        : `By the way, his ${trainedSkill} looks like it could reach ${pt}.`,
    );
  }

  return parts.join(locale === "zh" ? "" : " ");
}
