/**
 * Specialty Attribution Recorder — RFC 0003 + Specialty v3.
 *
 * Captures which player specialties actually drove or altered an event,
 * attaching `SpecialtyContribution[]` onto emitted `MatchEvent` payloads.
 */

import { Player } from '../../types/player.types';
import type {
  SpecialtyContribution,
  SpecialtyContributionKind,
} from '@goalxi/database';

export interface SpecialtyAttributionMeta {
  kind?: SpecialtyContributionKind;
  scenarioCode?: string;
  isNegative?: boolean;
  decisive?: boolean;
  partnerPlayerId?: number;
}

/**
 * Per-event recorder. Created fresh for emitted events where one or more
 * specialty triggers/overrides/combos/counters/negatives occur.
 */
export class SpecialtyAttributionRecorder {
  private readonly contributions: SpecialtyContribution[] = [];

  /**
   * Record that `player`'s specialty fired on `effectKey` with `multiplier`.
   *
   * Legacy v2 path (`meta?.kind` omitted): no-op when `multiplier === 1.0`.
   * Specialty v3 path (`meta?.kind` set): always records even when
   * `multiplier === 1.0`, because proactive triggers, CRN counterfactual
   * overrides, counters, and negative events are event-level actions rather
   * than passive percentage multipliers.
   */
  record(
    player: Player,
    effectKey: string,
    role: SpecialtyContribution['role'],
    isPrimary: boolean,
    multiplier: number = 1.0,
    meta?: SpecialtyAttributionMeta,
  ): void {
    if (meta?.kind == null && multiplier === 1.0) return;
    const code = player?.attributes?.coreSpecialty;
    if (code == null) return;

    const entry: SpecialtyContribution = {
      playerId: player.id,
      specialtyCode: code,
      tier: player.attributes.coreSpecialtyTier ?? 'SILVER',
      effectKey,
      multiplier,
      role,
      isPrimary,
    };

    if (meta) {
      if (meta.kind !== undefined) entry.kind = meta.kind;
      if (meta.scenarioCode !== undefined) entry.scenarioCode = meta.scenarioCode;
      if (meta.isNegative !== undefined) entry.isNegative = meta.isNegative;
      if (meta.decisive !== undefined) entry.decisive = meta.decisive;
      if (meta.partnerPlayerId !== undefined) {
        entry.partnerPlayerId = meta.partnerPlayerId;
      }
    }

    this.contributions.push(entry);
  }

  /**
   * Snapshot the current contributions (primary first, insertion order preserved
   * within each tier). Returns `undefined` when nothing fired.
   */
  snapshot(): SpecialtyContribution[] | undefined {
    if (this.contributions.length === 0) return undefined;
    const sorted: SpecialtyContribution[] = [...this.contributions].sort(
      (a, b) => {
        if (a.isPrimary && !b.isPrimary) return -1;
        if (!a.isPrimary && b.isPrimary) return 1;
        return 0;
      },
    );
    return sorted;
  }

  /**
   * Attach the snapshot to the given event object in place (no-op if empty).
   */
  attachTo(event: { specialtyContributions?: SpecialtyContribution[] }): void {
    const snap = this.snapshot();
    if (snap) {
      event.specialtyContributions = snap;
    }
  }
}
