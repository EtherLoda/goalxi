"use client";

import React from "react";
import { AppIcon } from "@/components/icons/AppIcon";
import { useTranslations } from "next-intl";

interface OverwritePresetDialogProps {
  presetName: string;
  onCancel: () => void;
  onConfirm: () => void;
}

/**
 * Confirmation for 覆盖. Overwriting replaces a stored lineup with the current
 * draft and cannot be undone, so it is confirmed in a dialog rather than by a
 * second click on the same button — an inline "确认覆盖?" chip was easy to miss
 * and even easier to hit by accident while browsing presets.
 */
export function OverwritePresetDialog({
  presetName,
  onCancel,
  onConfirm,
}: OverwritePresetDialogProps) {
  const t = useTranslations("tactics.presets.overwriteDialog");

  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onCancel]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="overwrite-preset-title"
      // Clicking the backdrop cancels; clicks inside the panel must not.
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <div className="glass-panel w-full max-w-sm rounded-2xl p-5">
        <div className="mb-2 flex items-center gap-2">
          <AppIcon name="error" className="text-lg text-tertiary" />
          <h2
            id="overwrite-preset-title"
            className="font-headline text-base font-bold uppercase tracking-tight text-on-surface"
          >
            {t("title")}
          </h2>
        </div>
        <p className="font-body text-sm leading-relaxed text-on-surface-variant">
          {t("body", { name: presetName })}
        </p>
        <div className="mt-5 flex gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 rounded-lg border border-outline-variant/30 px-3 py-2 font-label text-kicker uppercase tracking-widest text-on-surface-variant transition-colors hover:text-on-surface"
          >
            {t("cancel")}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            data-testid="overwrite-confirm"
            className="flex-1 rounded-lg bg-tertiary px-3 py-2 font-label text-kicker font-bold uppercase tracking-widest text-on-tertiary transition-opacity hover:opacity-90"
          >
            {t("confirm")}
          </button>
        </div>
      </div>
    </div>
  );
}
