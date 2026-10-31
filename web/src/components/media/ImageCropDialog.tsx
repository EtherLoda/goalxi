'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';

import { AppIcon } from '@/components/icons/AppIcon';
import {
  clampCrestView,
  clampZoom,
  CREST_OUTPUT_PX,
  crestGeometry,
  exportCrestBlob,
  INITIAL_CREST_VIEW,
  MAX_CREST_ZOOM,
  MIN_CREST_ZOOM,
  readImageFile,
  type CrestSource,
  type CrestView,
} from '@/lib/crest-image';

const VIEWPORT_PX = 288;

interface ImageCropDialogProps {
  /** Existing picture, shown as the starting point of the dialog. */
  currentUrl?: string | null;
  /**
   * i18n namespace holding `title`/`hint`/`choose`/… — the crest and the avatar
   * say the same things with different nouns, so the copy lives with the
   * calling feature rather than here.
   */
  namespace?: string;
  /** Edge length of the encoded square, in pixels. */
  outputPx?: number;
  onUpload: (file: File) => Promise<void>;
  onClose: () => void;
  onError?: (message: string) => void;
}

/**
 * Square crop dialog: pick a file, drag to position, zoom with the slider (or
 * the wheel), then save. Everything is encoded client-side to an `outputPx`
 * square WebP, so what the API stores is exactly what the preview shows.
 *
 * Shared by the team crest (512 px) and the user avatar (256 px) — the only
 * differences are the size and the wording.
 */
export default function ImageCropDialog({
  currentUrl,
  namespace = 'settings.team.crest',
  outputPx = CREST_OUTPUT_PX,
  onUpload,
  onClose,
  onError,
}: ImageCropDialogProps) {
  const t = useTranslations(namespace);
  const tCommon = useTranslations('common');

  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [source, setSource] = useState<CrestSource | null>(null);
  const [view, setView] = useState<CrestView>(INITIAL_CREST_VIEW);
  const [fileName, setFileName] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);

  const dragState = useRef<{ pointerId: number; startX: number; startY: number; originX: number; originY: number } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSaving) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isSaving, onClose]);

  // The blob URL lives as long as the picked picture does; releasing it on load
  // would blank the preview (and the canvas source) the moment it is set.
  useEffect(() => {
    if (!imageUrl) return;
    return () => URL.revokeObjectURL(imageUrl);
  }, [imageUrl]);

  const pickFile = useCallback(
    async (file: File | undefined) => {
      if (!file) return;
      setFileError(null);
      try {
        const next = await readImageFile(file);
        setImage(next.image);
        setImageUrl(next.url);
        setSource(next.source);
        setView(INITIAL_CREST_VIEW);
        setFileName(file.name);
      } catch {
        setFileError(t('readFailed'));
      }
    },
    [t],
  );

  const geometry = source ? crestGeometry(source, VIEWPORT_PX, view) : null;

  const updateView = useCallback(
    (next: CrestView) => {
      if (!source) return;
      setView(clampCrestView(source, VIEWPORT_PX, next));
    },
    [source],
  );

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!source) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragState.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: view.offsetX,
      originY: view.offsetY,
    };
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragState.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    updateView({
      zoom: view.zoom,
      offsetX: drag.originX + (event.clientX - drag.startX),
      offsetY: drag.originY + (event.clientY - drag.startY),
    });
  };

  const endDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (dragState.current?.pointerId === event.pointerId) {
      dragState.current = null;
    }
  };

  const handleWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    if (!source) return;
    // Scrolling zooms around the centre; dragging is how you pick the spot.
    event.preventDefault();
    const factor = event.deltaY > 0 ? 0.92 : 1.08;
    updateView({ ...view, zoom: clampZoom(view.zoom * factor) });
  };

  const handleSave = async () => {
    if (!image || !geometry) return;
    setIsSaving(true);
    try {
      const blob = await exportCrestBlob(image, geometry, VIEWPORT_PX, outputPx);
      const file = new File([blob], fileName?.replace(/\.\w+$/, '') + '.webp' || 'crest.webp', {
        type: 'image/webp',
      });
      await onUpload(file);
      onClose();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : tCommon('error');
      setFileError(message);
      onError?.(message);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !isSaving) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="crest-dialog-title"
        className="w-full max-w-md rounded-2xl border border-white/10 bg-surface-container-low p-5 shadow-2xl"
      >
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <h2
              id="crest-dialog-title"
              className="font-headline text-lg font-black text-on-surface"
            >
              {t('title')}
            </h2>
            <p className="mt-1 text-xs text-on-surface-variant">{t('hint')}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            aria-label={tCommon('close')}
            className="rounded-full p-1.5 text-on-surface-variant transition-colors hover:bg-white/5 hover:text-on-surface disabled:opacity-40"
          >
            <AppIcon name="close" className="text-base" />
          </button>
        </div>

        {!image && (
          <div className="space-y-3">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex h-40 w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-white/15 bg-white/[0.02] text-on-surface-variant transition-colors hover:border-primary/40 hover:text-on-surface"
            >
              <AppIcon name="add_photo_alternate" className="text-3xl" />
              <span className="text-sm font-semibold">{t('choose')}</span>
              <span className="text-[11px]">{t('formats')}</span>
            </button>
            {currentUrl && (
              <p className="text-[11px] text-on-surface-variant/80">{t('replaceHint')}</p>
            )}
          </div>
        )}

        {image && geometry && (
          <div className="space-y-4">
            <div
              className="relative mx-auto touch-none overflow-hidden rounded-xl bg-black/40 ring-1 ring-white/10"
              style={{ width: VIEWPORT_PX, height: VIEWPORT_PX, cursor: 'grab' }}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              onWheel={handleWheel}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={imageUrl ?? image.src}
                alt=""
                draggable={false}
                // `max-w-none` undoes Tailwind's preflight `img { max-width: 100% }`,
                // which would otherwise clamp the zoomed image back to the frame.
                className="pointer-events-none absolute max-w-none select-none"
                style={{
                  left: geometry.left,
                  top: geometry.top,
                  width: geometry.width,
                  height: geometry.height,
                }}
              />
              {/* Corner guides: the crop is the whole frame, the guides just show
                  how tight the corners are once it becomes a square badge. */}
              <span className="pointer-events-none absolute inset-3 rounded-lg border border-white/15" />
            </div>

            <label className="block">
              <span className="mb-1 flex items-center justify-between text-[11px] font-semibold uppercase tracking-widest text-on-surface-variant">
                {t('zoom')}
                <span className="tabular-nums text-on-surface">{view.zoom.toFixed(2)}×</span>
              </span>
              <input
                type="range"
                min={MIN_CREST_ZOOM}
                max={MAX_CREST_ZOOM}
                step={0.01}
                value={view.zoom}
                onChange={(event) =>
                  updateView({ ...view, zoom: Number(event.target.value) })
                }
                className="w-full accent-[color:var(--color-primary)]"
              />
            </label>

            <div className="flex items-center justify-between text-[11px] text-on-surface-variant">
              <span>
                {t('output', { size: outputPx })}
                {fileName ? ` · ${fileName}` : ''}
              </span>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="font-semibold text-primary hover:underline"
              >
                {t('change')}
              </button>
            </div>
          </div>
        )}

        {fileError && (
          <p className="mt-3 rounded-lg border border-error/30 bg-error/10 px-3 py-2 text-xs text-error">
            {fileError}
          </p>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(event) => {
            void pickFile(event.target.files?.[0]);
            event.target.value = '';
          }}
        />

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="rounded-lg px-4 py-2 text-sm font-semibold text-on-surface-variant transition-colors hover:bg-white/5 hover:text-on-surface disabled:opacity-40"
          >
            {tCommon('cancel')}
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={!image || isSaving}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-black uppercase tracking-wide text-ink-1000 transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {isSaving ? t('saving') : t('save')}
            {!isSaving && <AppIcon name="arrow_forward" className="text-sm" />}
          </button>
        </div>
      </div>
    </div>
  );
}
