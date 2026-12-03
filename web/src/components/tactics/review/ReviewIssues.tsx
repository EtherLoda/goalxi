"use client";

import { useTranslations } from "next-intl";
import { AppIcon } from "@/components/icons/AppIcon";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { KickerLabel } from "@/components/ui/KickerLabel";
import type { ValidationResult } from "../lineup-validator";
import type { EditorTab } from "../editor/editor-tab";

/** Errors the change plan owns — everything else is a lineup problem. */
const IS_PLAN_ISSUE = new Set([
  "eventMinuteMissing",
  "eventPlayerMissing",
  "moveToSamePosition",
  "tacticChangeEmpty",
  "tooManySubs",
  "tooManyMoves",
  "tooManyTacticChanges",
]);

interface ReviewIssuesProps {
  validation: ValidationResult;
  canSubmit: boolean;
  isSubmitting: boolean;
  /** False on mobile, where EditorActionBar owns the submit button. */
  showSubmit: boolean;
  onSubmit: () => void;
  onGoTo: (tab: EditorTab) => void;
}

/**
 * 检阅 — the last look before 发出指令.
 *
 * With the pitch and the bench still on screen, the review step no longer has
 * to reprint the eleven, the bench and the change plan: they are right there,
 * and a second copy would drift from them. What it still owes the player is the
 * one thing the board cannot show — what the server would reject. So the rail
 * is the validation list, each row pointing back at the step that owns the
 * problem (阵容 / 球队指示), plus the submit button on desktop (mobile keeps its
 * sticky footer action).
 */
export function ReviewIssues({
  validation,
  canSubmit,
  isSubmitting,
  showSubmit,
  onSubmit,
  onGoTo,
}: ReviewIssuesProps) {
  const t = useTranslations("tactics.review");
  const tVal = useTranslations("tactics.validation");
  const tSubmit = useTranslations("tactics");

  return (
    <GlassPanel size="md" className="flex flex-col gap-3">
      <div className="flex items-center gap-1.5" data-testid="review-issues">
        <AppIcon name="check_circle" className="text-base text-primary" />
        <KickerLabel>{t("issuesTitle")}</KickerLabel>
      </div>

      {validation.isValid ? (
        <div className="flex items-start gap-2 rounded-xl border border-primary/25 bg-primary/10 px-3 py-2.5">
          <AppIcon
            name="check_circle"
            className="mt-0.5 text-base text-primary"
          />
          <div className="min-w-0">
            <p className="font-body text-sm text-on-surface">
              {t("issuesNone")}
            </p>
            <p className="mt-0.5 font-body text-label leading-relaxed text-on-surface-variant/75">
              {t("issuesNoneHint")}
            </p>
          </div>
        </div>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {validation.errors.map((err, index) => (
            <li
              key={`${err.key}-${index}`}
              className="flex items-start gap-2 rounded-xl border border-error/25 bg-error/10 px-3 py-2"
            >
              <AppIcon
                name="error"
                className="mt-0.5 shrink-0 text-base text-error"
              />
              <span className="min-w-0 flex-1 font-body text-label leading-relaxed text-on-surface">
                {tVal(err.key, err.params)}
              </span>
              <button
                type="button"
                onClick={() =>
                  onGoTo(IS_PLAN_ISSUE.has(err.key) ? "instructions" : "lineup")
                }
                className="shrink-0 rounded-lg px-2 py-0.5 font-label text-kicker uppercase tracking-widest text-primary transition hover:bg-primary/10"
              >
                {t("adjust")}
              </button>
            </li>
          ))}
        </ul>
      )}

      {validation.warnings && validation.warnings.length > 0 ? (
        <ul className="flex flex-col gap-1.5">
          {validation.warnings.map((warn, index) => (
            <li
              key={`warn-${warn.key}-${index}`}
              className="flex items-start gap-2 rounded-xl border border-tertiary/30 bg-tertiary/10 px-3 py-2"
            >
              <AppIcon
                name="error"
                className="mt-0.5 shrink-0 text-base text-tertiary"
              />
              <span className="min-w-0 flex-1 font-body text-label leading-relaxed text-on-surface">
                {tVal(warn.key, warn.params)}
              </span>
              <button
                type="button"
                onClick={() => onGoTo("lineup")}
                className="shrink-0 rounded-lg px-2 py-0.5 font-label text-kicker uppercase tracking-widest text-tertiary transition hover:bg-tertiary/15"
              >
                {t("adjust")}
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] pt-3">
        <button
          type="button"
          onClick={() => onGoTo("instructions")}
          className="rounded-lg px-2 py-1 font-label text-kicker uppercase tracking-widest text-on-surface-variant transition hover:bg-white/[0.06] hover:text-on-surface"
        >
          {t("adjustPlan")}
        </button>
        {showSubmit ? (
          <button
            type="button"
            onClick={onSubmit}
            disabled={!canSubmit || isSubmitting}
            data-testid="review-submit"
            className="flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 font-label text-kicker font-bold uppercase tracking-widest text-on-primary transition hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <AppIcon
              name="send"
              className="text-sm"
            />
            {isSubmitting ? tSubmit("submitting") : tSubmit("submit")}
          </button>
        ) : null}
      </div>
    </GlassPanel>
  );
}
