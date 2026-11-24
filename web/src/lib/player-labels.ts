/** Keep in sync with `api/src/utils/position-label.ts`. */
export const SHIRT_NUMBER_MAX = 50;

export type PositionGroupKey = 'gk' | 'def' | 'mid' | 'att';

/** Outfield options only: a goalkeeper is always GK and picks nothing. */
export const POSITION_GROUPS: ReadonlyArray<{ key: PositionGroupKey; codes: readonly string[] }> = [
  { key: 'def', codes: ['CB', 'LB', 'RB', 'WB'] },
  { key: 'mid', codes: ['DM', 'CM', 'AM', 'LM', 'RM'] },
  { key: 'att', codes: ['LW', 'RW', 'CF', 'ST'] },
];

export function positionGroupOf(code: string | null | undefined): PositionGroupKey | null {
  if (!code) return null;
  if (code === 'GK') return 'gk';
  return POSITION_GROUPS.find((g) => g.codes.includes(code))?.key ?? null;
}

/** Accent per line, so a chip reads at a glance. */
export const POSITION_GROUP_TONE: Record<PositionGroupKey, string> = {
  gk: 'border-secondary/40 bg-secondary/12 text-secondary',
  def: 'border-sky-400/35 bg-sky-400/10 text-sky-300',
  mid: 'border-primary/35 bg-primary/10 text-primary',
  att: 'border-tertiary/40 bg-tertiary/12 text-tertiary',
};
