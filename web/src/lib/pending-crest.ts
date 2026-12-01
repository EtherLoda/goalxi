/**
 * Bridges an optional club crest chosen during Step 2 of `/auth/register` to
 * `/onboarding/select`, where the team row actually exists after the async
 * claim worker finishes and authenticated `POST /teams/me/logo` can run.
 *
 * Stored in memory first (zero serialization cost on client-side navigation)
 * and mirrored into `sessionStorage` as a data URL so a browser refresh on the
 * onboarding wait screen still uploads the crest cleanly.
 */

const STORAGE_KEY = 'goalxi_pending_crest';

let memoryCrest: File | null = null;

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('Read failed'));
    reader.readAsDataURL(file);
  });
}

async function dataUrlToFile(dataUrl: string): Promise<File | null> {
  try {
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    return new File([blob], 'crest.webp', { type: blob.type || 'image/webp' });
  } catch {
    return null;
  }
}

export async function setPendingCrest(file: File | null): Promise<void> {
  memoryCrest = file;
  if (typeof window === 'undefined') return;
  try {
    if (!file) {
      window.sessionStorage.removeItem(STORAGE_KEY);
      return;
    }
    const dataUrl = await fileToDataUrl(file);
    window.sessionStorage.setItem(STORAGE_KEY, dataUrl);
  } catch {
    // Quota or private-mode restriction — in-memory copy still works across
    // client-side router navigation.
  }
}

export async function consumePendingCrest(): Promise<File | null> {
  const fromMemory = memoryCrest;
  memoryCrest = null;
  let fromStorage: string | null = null;
  if (typeof window !== 'undefined') {
    try {
      fromStorage = window.sessionStorage.getItem(STORAGE_KEY);
      window.sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      fromStorage = null;
    }
  }
  if (fromMemory) return fromMemory;
  if (fromStorage) return dataUrlToFile(fromStorage);
  return null;
}

export function clearPendingCrest(): void {
  memoryCrest = null;
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

/**
 * Consume and upload any crest chosen during registration once the manager's
 * team exists. Returns `true` if a crest was uploaded so callers can refresh
 * the cached team summary (`logoUrl`) before entering the dashboard.
 */
export async function flushPendingCrest(
  uploadLogo: (file: File) => Promise<unknown>,
): Promise<boolean> {
  const file = await consumePendingCrest();
  if (!file) return false;
  try {
    await uploadLogo(file);
    return true;
  } catch (err) {
    console.warn('Pending crest upload skipped:', err);
    return false;
  }
}
