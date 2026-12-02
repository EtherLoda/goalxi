/**
 * coach-level.ts — coach/staff level (1-5) → Lv1-Lv5 label + colour.
 *
 * Senior staff span Lv1-Lv5; academy staff span Lv1-Lv3. The underlying API
 * contract uses integers 1-5 (`StaffLevel` enum in libs/database), so this
 * module handles display formatting and tier colours consistently across
 * staff, academy staff, training, and medical pages.
 *
 * Pure module — no React / no i18n — so unit tests can pin every
 * boundary case (level out of range, 0, negative).
 */
export type CoachLevelLabel = 'Lv1' | 'Lv2' | 'Lv3' | 'Lv4' | 'Lv5';
export type CoachGrade = CoachLevelLabel;

const LEVEL_TO_LABEL: Readonly<Record<number, CoachLevelLabel>> = Object.freeze({
  1: 'Lv1',
  2: 'Lv2',
  3: 'Lv3',
  4: 'Lv4',
  5: 'Lv5',
});

const LEVEL_COLOR_CLASS: Readonly<Record<CoachLevelLabel, string>> = Object.freeze({
  Lv5: 'text-orange-400',
  Lv4: 'text-purple-400',
  Lv3: 'text-blue-400',
  Lv2: 'text-green-400',
  Lv1: 'text-on-surface',
});

export function coachLevelLabel(level: number): CoachLevelLabel {
  return LEVEL_TO_LABEL[level] ?? 'Lv1';
}

export function coachLevelColorClass(level: number): string {
  return LEVEL_COLOR_CLASS[coachLevelLabel(level)];
}
