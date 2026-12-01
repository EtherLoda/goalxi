'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';

import { AppIcon } from '@/components/icons/AppIcon';
import ImageCropDialog from '@/components/media/ImageCropDialog';
import { UserAvatar } from '@/components/user/UserAvatar';
import { api, type User } from '@/lib/api';

/** Matches `USER_AVATAR_SIZE` on the API: the browser encodes what it uploads. */
export const AVATAR_OUTPUT_PX = 256;

interface AvatarFieldProps {
  user: User;
  onSaved: (user: User) => void;
  onError?: (message: string | null) => void;
}

/**
 * The avatar row in user settings: preview, upload, remove.
 *
 * Uploads go through `POST /users/me/avatar`, which stores the file and writes
 * the resulting URL onto the user — the client never sends a URL, so an avatar
 * can't point at somebody else's host.
 */
export default function AvatarField({ user, onSaved, onError }: AvatarFieldProps) {
  const t = useTranslations('settings.user.profile');
  const tCommon = useTranslations();

  const [isOpen, setIsOpen] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fail = (message: string) => {
    setError(message);
    onError?.(message);
  };

  const handleUpload = async (file: File) => {
    setError(null);
    onError?.(null);
    try {
      const updated = await api.users.uploadAvatar(file);
      onSaved(updated);
    } catch (err: unknown) {
      fail(err instanceof Error ? err.message : tCommon('common.error'));
    }
  };

  const handleRemove = async () => {
    setIsRemoving(true);
    setError(null);
    try {
      const updated = await api.users.updateMe({ avatar: null });
      onSaved(updated);
    } catch (err: unknown) {
      fail(err instanceof Error ? err.message : tCommon('common.error'));
    } finally {
      setIsRemoving(false);
    }
  };

  return (
    <div>
      <label className="mb-1.5 block font-label text-[10px] font-black uppercase tracking-widest text-on-surface-variant">
        {t('avatarLabel')}
      </label>

      <div className="flex flex-wrap items-center gap-5">
        <UserAvatar
          name={user.nickname || user.username || user.email || ''}
          avatar={user.avatar}
          size={80}
        />

        <div className="min-w-0 flex-1">
          <p className="text-xs text-on-surface-variant">{t('avatarFormats')}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIsOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-primary/40 bg-primary/10 px-3 py-1.5 text-xs font-bold text-primary transition-colors hover:bg-primary/20"
            >
              <AppIcon name="upload" className="text-sm" />
              {user.avatar ? t('avatarReplace') : t('avatarUpload')}
            </button>
            {user.avatar && (
              <button
                type="button"
                onClick={() => void handleRemove()}
                disabled={isRemoving}
                className="inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold text-on-surface-variant transition-colors hover:bg-white/5 hover:text-on-surface disabled:opacity-40"
              >
                {t('avatarRemove')}
              </button>
            )}
          </div>
          {error && <p className="mt-2 text-xs text-error">{error}</p>}
        </div>
      </div>

      {isOpen && (
        <ImageCropDialog
          currentUrl={user.avatar}
          namespace="settings.user.profile.avatarDialog"
          outputPx={AVATAR_OUTPUT_PX}
          onUpload={handleUpload}
          onClose={() => setIsOpen(false)}
          onError={fail}
        />
      )}
    </div>
  );
}
