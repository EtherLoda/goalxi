/**
 * Geometry for the crest cropper.
 *
 * The uploader shows a square window over the picked image and lets the manager
 * zoom and drag. Both the on-screen preview (CSS transform) and the 512×512
 * export (canvas draw) derive their numbers from here, so what you see is
 * literally what gets uploaded — no second, slightly different crop maths in
 * the exporter.
 */

export interface CrestSource {
  width: number;
  height: number;
}

export interface CrestView {
  /** 1 = the image exactly covers the window; up to `MAX_CREST_ZOOM`. */
  zoom: number;
  /** Pan in window pixels, measured from the centred position. */
  offsetX: number;
  offsetY: number;
}

export interface CrestGeometry {
  scale: number;
  /** Top-left of the scaled image, in window pixels. */
  left: number;
  top: number;
  width: number;
  height: number;
}

export const MIN_CREST_ZOOM = 1;
export const MAX_CREST_ZOOM = 3;
/** The exported file must match what the API accepts. */
export const CREST_OUTPUT_PX = 512;
export const CREST_OUTPUT_QUALITY = 0.92;

export const INITIAL_CREST_VIEW: CrestView = { zoom: 1, offsetX: 0, offsetY: 0 };

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return MIN_CREST_ZOOM;
  return Math.min(MAX_CREST_ZOOM, Math.max(MIN_CREST_ZOOM, zoom));
}

/**
 * "Cover" at zoom 1: the shorter edge fills the window, so no letterboxing is
 * ever visible. Offsets are then clamped so an edge can never be dragged
 * inside the window.
 */
export function crestGeometry(
  source: CrestSource,
  viewportPx: number,
  view: CrestView,
): CrestGeometry {
  const safeWidth = Math.max(1, source.width);
  const safeHeight = Math.max(1, source.height);
  const base = viewportPx / Math.min(safeWidth, safeHeight);
  const scale = base * clampZoom(view.zoom);
  const width = safeWidth * scale;
  const height = safeHeight * scale;

  const maxOffsetX = Math.max(0, (width - viewportPx) / 2);
  const maxOffsetY = Math.max(0, (height - viewportPx) / 2);
  const offsetX = Math.min(maxOffsetX, Math.max(-maxOffsetX, view.offsetX));
  const offsetY = Math.min(maxOffsetY, Math.max(-maxOffsetY, view.offsetY));

  return {
    scale,
    left: (viewportPx - width) / 2 + offsetX,
    top: (viewportPx - height) / 2 + offsetY,
    width,
    height,
  };
}

/** Same clamp as above, returned as view state (used by drag and zoom). */
export function clampCrestView(
  source: CrestSource,
  viewportPx: number,
  view: CrestView,
): CrestView {
  const zoom = clampZoom(view.zoom);
  const geometry = crestGeometry(source, viewportPx, { ...view, zoom });
  return {
    zoom,
    offsetX: geometry.left - (viewportPx - geometry.width) / 2,
    offsetY: geometry.top - (viewportPx - geometry.height) / 2,
  };
}

/**
 * Read the picked file into an image plus its natural size. Kept separate from
 * the geometry so the maths stays testable without a DOM.
 *
 * The object URL is handed back untouched: the caller renders it in an `<img>`
 * and only revokes it when the picture is replaced or the dialog closes.
 * Revoking at `onload` would leave the resolved image pointing at a dead URL,
 * which renders as an empty black frame.
 */
export function readImageFile(
  file: File,
): Promise<{ image: HTMLImageElement; source: CrestSource; url: string }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      const source = { width: image.naturalWidth, height: image.naturalHeight };
      resolve({ image, source, url });
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('That file could not be read as an image'));
    };
    image.src = url;
  });
}

/**
 * Draw the current crop into a square canvas and encode it as WebP.
 *
 * `outputPx` defaults to the crest size; the avatar dialog asks for 256.
 */
export function exportCrestBlob(
  image: CanvasImageSource,
  geometry: CrestGeometry,
  viewportPx: number,
  outputPx: number = CREST_OUTPUT_PX,
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = outputPx;
  canvas.height = outputPx;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return Promise.reject(new Error('This browser cannot draw the crop'));
  }

  // The window is square, so one ratio maps window pixels to output pixels.
  const ratio = outputPx / Math.max(1, viewportPx);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(
    image,
    geometry.left * ratio,
    geometry.top * ratio,
    geometry.width * ratio,
    geometry.height * ratio,
  );

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Could not encode the crest'));
      },
      'image/webp',
      CREST_OUTPUT_QUALITY,
    );
  });
}
