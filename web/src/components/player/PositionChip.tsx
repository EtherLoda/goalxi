import { POSITION_GROUP_TONE, positionGroupOf } from '@/lib/player-labels';

export interface PositionChipProps {
  code: string;
  size?: 'xs' | 'sm' | 'md';
}

const SIZE_CLASSES: Record<NonNullable<PositionChipProps['size']>, string> = {
  xs: 'h-[18px] min-w-[24px] px-1 text-[9px] leading-none',
  sm: 'h-5 min-w-[30px] px-1 text-[10px]',
  md: 'h-7 min-w-[40px] px-1.5 text-xs',
};

export function PositionChip({ code, size = 'md' }: PositionChipProps) {
  const group = positionGroupOf(code);
  const tone = group ? POSITION_GROUP_TONE[group] : 'border-white/10 bg-white/5 text-on-surface-variant';
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-md border font-headline font-black tracking-wide ${tone} ${SIZE_CLASSES[size]}`}
    >
      {code}
    </span>
  );
}
