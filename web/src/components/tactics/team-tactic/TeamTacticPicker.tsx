'use client';

/**
 * TeamTacticPicker.tsx — the five team tactics plus the default neutral option.
 *
 * All five tactics are freely selectable with any 11-player lineup (no slot
 * requirements or shortfall prompts). Each card shows an icon and label, with
 * the selected tactic's qualitative summary underneath.
 */
import { useTranslations } from 'next-intl';
import {
  TEAM_TACTIC_CODES,
  type TeamTacticCodeValue,
} from '../types';
import { TacticIcon } from './tactic-icon';

export interface TeamTacticPickerProps {
  value: TeamTacticCodeValue | null;
  disabled: boolean;
  onChange: (tactic: TeamTacticCodeValue | null) => void;
}

export function TeamTacticPicker({
  value,
  disabled,
  onChange,
}: TeamTacticPickerProps) {
  const t = useTranslations('tactics.teamTactic');

  return (
    <div className="flex flex-col gap-3">
      <div
        role="radiogroup"
        aria-label={t('title')}
        className="grid grid-cols-2 gap-2"
      >
        <TacticCard
          code={null}
          label={t('none')}
          isActive={value === null}
          disabled={disabled}
          onClick={() => onChange(null)}
          testId="team-tactic-none"
        />
        {TEAM_TACTIC_CODES.map((code) => (
          <TacticCard
            key={code}
            code={code}
            label={t(`codes.${code}`)}
            isActive={value === code}
            disabled={disabled}
            onClick={() => onChange(code)}
            testId={`team-tactic-${code}`}
          />
        ))}
      </div>

      <p className="text-label leading-relaxed text-on-surface-variant/75">
        {value === null ? t('noneHint') : t(`desc.${value}`)}
      </p>
    </div>
  );
}

interface TacticCardProps {
  code: TeamTacticCodeValue | null;
  label: string;
  isActive: boolean;
  disabled: boolean;
  onClick: () => void;
  testId: string;
}

function TacticCard({
  code,
  label,
  isActive,
  disabled,
  onClick,
  testId,
}: TacticCardProps) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={isActive}
      aria-disabled={disabled}
      onClick={() => !disabled && onClick()}
      data-testid={testId}
      className={[
        'group flex items-center gap-2 rounded-lg border px-3 py-2.5 text-left',
        'transition-[border-color,background-color,box-shadow,transform] duration-quick',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60',
        isActive
          ? 'border-primary/45 bg-primary/12 text-primary shadow-[inset_0_0_0_1px_rgba(0,228,121,0.22)]'
          : 'border-white/8 bg-white/[0.04] text-on-surface-variant',
        disabled
          ? 'cursor-not-allowed opacity-60'
          : !isActive &&
            'hover:-translate-y-px hover:border-primary/35 hover:bg-white/[0.07] hover:text-on-surface hover:shadow-[0_10px_24px_-16px_rgba(0,228,121,0.65)]',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <TacticIcon
        code={code}
        className={`shrink-0 ${
          isActive ? 'text-primary' : 'text-on-surface-variant/70'
        }`}
      />
      <span className="min-w-0 font-headline text-xs font-bold leading-snug">{label}</span>
    </button>
  );
}
