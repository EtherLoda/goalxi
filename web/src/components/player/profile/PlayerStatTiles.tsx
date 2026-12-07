'use client';

import { useLocale, useTranslations } from 'next-intl';
import {
  conditionLabel,
  conditionLevel,
  formToneClass,
  staminaToneClass,
} from '@/lib/condition-tone';
import { getExperienceLevel } from '@/lib/skill-tier';
import { ExperienceTierLabel } from '@/components/ExperienceTierLabel';
import type { Player } from '@/lib/api';
import { StatTile } from './player-profile-primitives';

/**
 * The three-up condition strip: 体能 / 状态 / 经验.
 *
 * Stamina and Form are mapped onto the shared 1–8 `SKILL_TIERS` ladder
 * (`1=糟糕/Terrible` … `8=优秀/Excellent`) so every attribute on the player
 * dossier speaks the same vocabulary.
 */
export function PlayerStatTiles({ player }: { player: Player }) {
  const t = useTranslations();
  const locale = useLocale();

  return (
    <div className="flex min-w-0 flex-1 gap-tight">
      <StatTile
        label={t('squad.stamina')}
        value={<span className="text-body font-black">{conditionLabel(player.stamina, locale)}</span>}
        tooltip={String(conditionLevel(player.stamina))}
        tone={staminaToneClass(player.stamina)}
      />
      <StatTile
        label={t('squad.form')}
        value={<span className="text-body font-black">{conditionLabel(player.form, locale)}</span>}
        tooltip={String(conditionLevel(player.form))}
        tone={formToneClass(player.form)}
      />
      <StatTile
        label={t('squad.exp')}
        value={
          <ExperienceTierLabel
            value={player.experience}
            className="text-body font-black leading-tight"
            showTitle={false}
          />
        }
        tooltip={String(getExperienceLevel(player.experience ?? 0))}
        tone="text-on-surface"
      />
    </div>
  );
}
