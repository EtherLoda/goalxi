'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';

import { AppIcon } from '@/components/icons/AppIcon';
import ImageCropDialog from '@/components/media/ImageCropDialog';
import { useAuth } from '@/contexts/AuthContext';
import { api, type Team } from '@/lib/api';
import { teamInitials } from '@/lib/team-initials';

interface CrestFieldProps {
  team: Team;
  onSaved: (team: Team) => void;
}

/**
 * The crest row in team settings: preview, upload, remove.
 *
 * Uploads go through `POST /teams/me/logo`, which puts the file in object
 * storage and writes the resulting URL onto the team itself — the client never
 * sends a URL, so there is no way to point `logoUrl` at somebody else's host.
 *
 * The auth team is refreshed too: it is the copy the dashboard and the sidebar
 * draw, and it comes from the onboarding summary rather than this page's fetch,
 * so without the refresh a new crest would only appear after a page reload.
 */
export default function CrestField({ team, onSaved }: CrestFieldProps) {
  const t = useTranslations('settings.team.crest');
  const tCommon = useTranslations('common');
  const { refreshOnboarding } = useAuth();

  const [isOpen, setIsOpen] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleUpload = async (file: File) => {
    setError(null);
    const updated = await api.teams.uploadLogo(file);
    onSaved(updated);
    await refreshOnboarding();
  };

  const handleRemove = async () => {
    setIsRemoving(true);
    setError(null);
    try {
      const updated = await api.teams.updateMine({ logoUrl: '' });
      onSaved(updated);
      await refreshOnboarding();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : tCommon('error'));
    } finally {
      setIsRemoving(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-5">
      <div className="flex h-24 w-24 items-center justify-center overflow-hidden rounded-2xl border border-outline-variant/20 bg-surface-container">
        {team.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={team.logoUrl}
            alt={t('previewAlt', { team: team.name })}
            className="h-full w-full object-cover"
          />
        ) : (
          <span className="font-headline text-2xl font-black tracking-wide text-primary">
            {teamInitials(team.name)}
          </span>
        )}
      </div>

      <div className="min-w-0 flex-1">
        <p className="font-label text-[10px] font-black uppercase tracking-widest text-on-surface-variant">
          {t('label')}
        </p>
        <p className="mt-1 text-xs text-on-surface-variant">{t('formats')}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setIsOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-primary/40 bg-primary/10 px-3 py-1.5 text-xs font-bold text-primary transition-colors hover:bg-primary/20"
          >
            <AppIcon name="upload" className="text-sm" />
            {team.logoUrl ? t('replace') : t('upload')}
          </button>
          {team.logoUrl && (
            <button
              type="button"
              onClick={() => void handleRemove()}
              disabled={isRemoving}
              className="inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold text-on-surface-variant transition-colors hover:bg-white/5 hover:text-on-surface disabled:opacity-40"
            >
              {t('remove')}
            </button>
          )}
        </div>
        {error && <p className="mt-2 text-xs text-error">{error}</p>}
      </div>

      {isOpen && (
        <ImageCropDialog
          currentUrl={team.logoUrl}
          onUpload={handleUpload}
          onClose={() => setIsOpen(false)}
          onError={setError}
        />
      )}
    </div>
  );
}
