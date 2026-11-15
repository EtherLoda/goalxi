"use client";

import { AppIcon } from "@/components/icons/AppIcon";
import { useTranslations } from "next-intl";
import type { Preset } from "@/lib/api";

interface PresetCardProps {
  preset: Preset;
  disabled: boolean;
  isActive: boolean;
  onApply: (preset: Preset) => void;
  onDelete: (preset: Preset) => void;
  onOverwrite: (preset: Preset) => void;
  onSetDefault: (preset: Preset) => void;
}

export function PresetCard({
  preset,
  disabled,
  isActive,
  onApply,
  onDelete,
  onOverwrite,
  onSetDefault,
}: PresetCardProps) {
  const t = useTranslations("tactics.presets");

  return (
    <div
      className={`rounded-lg border p-3 transition ${
        isActive
          ? "border-tertiary/50 bg-tertiary/10 shadow-[0_0_15px_rgba(233,195,73,0.15)]"
          : "border-outline-variant/30 bg-surface-container hover:border-primary/40"
      }`}
      data-testid={`preset-${preset.id}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          {preset.isDefault ? (
            <AppIcon
              name="star"
              className="shrink-0 fill-current text-base text-tertiary"
              label={t("isDefault")}
            />
          ) : null}
          <span
            className={`truncate font-headline text-sm font-bold ${
              preset.isDefault ? "text-on-surface" : "text-on-surface-variant"
            }`}
            title={preset.name}
          >
            {preset.name}
          </span>
        </div>
        <span className="shrink-0 font-headline text-xs font-black tracking-tight text-primary">
          {preset.formation}
        </span>
      </div>
      <div className="mt-2 flex items-center justify-end gap-1.5 border-t border-outline-variant/15 pt-2">
        <button
          type="button"
          onClick={() => onDelete(preset)}
          disabled={disabled}
          className="rounded p-1 text-outline transition-colors hover:text-error disabled:opacity-50"
          aria-label={t("delete")}
        >
          <AppIcon name="delete" className="text-base" />
        </button>
        {preset.isDefault ? (
          // Already the default: keep the spot occupied so the other buttons do
          // not shift when the default moves between cards.
          <span
            className="inline-flex items-center gap-1 rounded-full border border-tertiary/40 bg-tertiary/15 px-2 py-0.5 font-label text-kicker font-bold uppercase tracking-widest text-tertiary"
            data-testid={`preset-is-default-${preset.id}`}
          >
            <AppIcon name="star" className="fill-current text-kicker" />
            {t("isDefault")}
          </span>
        ) : (
          <button
            type="button"
            onClick={() => onSetDefault(preset)}
            disabled={disabled}
            title={t("setDefaultHint")}
            data-testid={`preset-default-${preset.id}`}
            className="inline-flex items-center gap-1 rounded-full border border-outline-variant/40 px-2 py-0.5 font-label text-kicker font-bold uppercase tracking-widest text-on-surface-variant transition-colors hover:border-tertiary/50 hover:text-tertiary disabled:opacity-50"
          >
            <AppIcon name="star" className="text-kicker" />
            {t("setDefault")}
          </button>
        )}
        <button
          type="button"
          onClick={() => onOverwrite(preset)}
          disabled={disabled}
          aria-label={t("overwrite")}
          title={t("overwriteHint")}
          data-testid={`preset-overwrite-${preset.id}`}
          className="inline-flex items-center gap-1 rounded-full border border-outline-variant/40 px-2 py-0.5 font-label text-kicker font-bold uppercase tracking-widest text-on-surface-variant transition-colors hover:border-primary/40 hover:text-primary disabled:opacity-50"
        >
          <AppIcon name="save" className="text-kicker" />
          {t("overwrite")}
        </button>
        <button
          type="button"
          onClick={() => onApply(preset)}
          disabled={disabled}
          className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-primary/15 px-2 py-0.5 font-label text-kicker font-bold uppercase tracking-widest text-primary transition-colors hover:bg-primary/25 disabled:opacity-50"
        >
          <AppIcon name="play_arrow" className="text-kicker" />
          {t("apply")}
        </button>
      </div>
    </div>
  );
}
