'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { AppIcon, type MaterialIconName } from '@/components/icons/AppIcon';
import { api, type Player } from '@/lib/api';
import {
  POSITION_GROUPS,
  POSITION_GROUP_TONE,
  SHIRT_NUMBER_MAX,
  positionGroupOf,
} from '@/lib/player-labels';

/* ------------------------------------------------------------------ */
/* Shell                                                               */
/* ------------------------------------------------------------------ */

function ModalShell({
  open,
  icon,
  title,
  subtitle,
  onClose,
  children,
  footer,
}: {
  open: boolean;
  icon: MaterialIconName;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  footer: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-sm overflow-visible rounded-2xl border border-white/10 bg-surface-container shadow-2xl shadow-black/50">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-24 rounded-t-2xl bg-gradient-to-b from-primary/10 to-transparent" />
        <div className="relative flex items-start gap-tight px-6 pt-6">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-primary/25 bg-primary/12 text-primary">
            <AppIcon name={icon} className="text-lg" />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="font-headline text-lg font-black leading-tight text-on-surface">{title}</h3>
            {subtitle ? <p className="mt-0.5 truncate text-kicker text-on-surface-variant">{subtitle}</p> : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full text-outline transition-colors hover:bg-white/5 hover:text-on-surface"
            aria-label="close"
          >
            <AppIcon name="close" className="text-lg" />
          </button>
        </div>
        <div className="relative px-6 pb-2 pt-5">{children}</div>
        <div className="relative flex justify-end gap-2 px-6 pb-6 pt-4">{footer}</div>
      </div>
    </div>
  );
}

const btnGhost =
  'rounded-lg border border-white/10 px-4 py-2 font-label text-[11px] font-bold uppercase tracking-wider text-on-surface-variant transition-colors hover:text-on-surface';
const btnPrimary =
  'rounded-lg bg-primary px-4 py-2 font-label text-[11px] font-bold uppercase tracking-wider text-on-primary transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40';

/* ------------------------------------------------------------------ */
/* Dropdown                                                            */
/* ------------------------------------------------------------------ */

interface DropdownOption<V> {
  value: V;
  /** Group header shown above this option when it changes. */
  group?: string;
  render: ReactNode;
  disabled?: boolean;
}

function Dropdown<V extends string | number | null>({
  value,
  options,
  placeholder,
  renderValue,
  onChange,
}: {
  value: V;
  options: DropdownOption<V>[];
  placeholder: string;
  renderValue: (v: V) => ReactNode;
  onChange: (v: V) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    // Bring the current choice into view.
    listRef.current?.querySelector('[data-selected="true"]')?.scrollIntoView({ block: 'center' });
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  let lastGroup: string | undefined;
  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`flex h-12 w-full items-center justify-between gap-tight rounded-xl border bg-surface-container-high px-4 text-left transition-colors duration-quick ${
          open ? 'border-primary/50 ring-2 ring-primary/15' : 'border-white/10 hover:border-white/20'
        }`}
      >
        <span className="min-w-0 flex-1 truncate">
          {value === null ? <span className="text-label text-outline">{placeholder}</span> : renderValue(value)}
        </span>
        <AppIcon
          name="expand_more"
          className={`text-lg text-outline transition-transform duration-quick ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open ? (
        <ul
          ref={listRef}
          role="listbox"
          className="absolute left-0 right-0 top-[calc(100%+6px)] z-10 max-h-72 overflow-y-auto rounded-xl border border-white/10 bg-surface-container-high p-1 shadow-2xl shadow-black/60"
        >
          {options.map((opt) => {
            const header = opt.group && opt.group !== lastGroup ? opt.group : null;
            lastGroup = opt.group;
            const selected = opt.value === value;
            return (
              <li key={String(opt.value)}>
                {header ? (
                  <div className="px-3 pb-1 pt-2.5 font-label text-[9px] font-black uppercase tracking-[0.2em] text-outline">
                    {header}
                  </div>
                ) : null}
                <button
                  type="button"
                  role="option"
                  aria-selected={selected}
                  data-selected={selected}
                  disabled={opt.disabled}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`flex w-full items-center gap-tight rounded-lg px-3 py-2 text-left transition-colors ${
                    selected ? 'bg-primary/15' : 'hover:bg-white/[0.05]'
                  } disabled:cursor-not-allowed disabled:opacity-40`}
                >
                  <span className="min-w-0 flex-1">{opt.render}</span>
                  {selected ? <AppIcon name="check" className="text-base text-primary" /> : null}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

function useSave<T>(save: () => Promise<T>, onDone: (r: T) => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      onDone(await save());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'error');
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run, setError };
}

/* ------------------------------------------------------------------ */
/* Shirt number                                                        */
/* ------------------------------------------------------------------ */

export function ShirtNumberModal({
  open,
  player,
  onClose,
  onSaved,
}: {
  open: boolean;
  player: Player;
  onClose: () => void;
  onSaved: (shirtNumber: number | null) => void;
}) {
  const t = useTranslations('player_profile.labels');
  const [value, setValue] = useState<number | null>(player.shirtNumber ?? null);
  const [squad, setSquad] = useState<Player[] | null>(null);

  useEffect(() => {
    if (!open) return;
    setValue(player.shirtNumber ?? null);
    if (!player.teamId) return;
    let cancelled = false;
    api.players
      .getByTeam(player.teamId)
      .then((r) => !cancelled && setSquad(r.items))
      .catch(() => !cancelled && setSquad([]));
    return () => {
      cancelled = true;
    };
  }, [open, player.teamId, player.shirtNumber]);

  const holders = useMemo(() => {
    const map = new Map<number, Player>();
    for (const p of squad ?? []) if (p.shirtNumber != null && p.id !== player.id) map.set(p.shirtNumber, p);
    return map;
  }, [squad, player.id]);

  const { busy, error, run, setError } = useSave(
    () => api.players.updateLabels(player.id, { shirtNumber: value }),
    (r) => {
      onSaved(r.shirtNumber);
      onClose();
    },
  );
  useEffect(() => setError(null), [value, setError]);

  const options: DropdownOption<number | null>[] = [
    {
      value: null,
      render: <span className="text-label text-on-surface-variant">{t('noNumber')}</span>,
    },
    ...Array.from({ length: SHIRT_NUMBER_MAX }, (_, i) => i + 1).map((n) => {
      const holder = holders.get(n);
      return {
        value: n,
        render: (
          <span className="flex items-center gap-tight">
            <span
              className={`flex h-7 w-9 shrink-0 items-center justify-center rounded-md border font-headline text-sm font-black tabular-nums ${
                holder ? 'border-white/10 bg-white/[0.03] text-outline' : 'border-primary/25 bg-primary/10 text-primary'
              }`}
            >
              {n}
            </span>
            <span className={`truncate text-label ${holder ? 'text-on-surface-variant' : 'text-outline'}`}>
              {holder ? holder.name : t('free')}
            </span>
          </span>
        ),
      };
    }),
  ];

  const takenBy = value != null ? holders.get(value) : undefined;

  return (
    <ModalShell
      open={open}
      icon="checkroom"
      title={t('numberTitle')}
      subtitle={player.name}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={btnGhost}>
            {t('cancel')}
          </button>
          <button
            type="button"
            onClick={() => void run()}
            disabled={busy || !!takenBy || value === (player.shirtNumber ?? null)}
            className={btnPrimary}
          >
            {busy ? t('saving') : t('save')}
          </button>
        </>
      }
    >
      <div className="flex items-center gap-panel">
        {/* Jersey preview */}
        <div className="relative flex h-20 w-20 shrink-0 items-center justify-center">
          <AppIcon name="checkroom" fill className="absolute text-[80px] text-primary/15" />
          <span className="relative font-headline text-3xl font-black tabular-nums text-on-surface">
            {value ?? '–'}
          </span>
        </div>
        <div className="min-w-0 flex-1">
          <Dropdown
            value={value}
            options={options}
            placeholder={t('pickNumber')}
            onChange={setValue}
            renderValue={(v) => (
              <span className="font-headline text-base font-black tabular-nums text-on-surface">#{v}</span>
            )}
          />
        </div>
      </div>
      {squad === null && player.teamId ? <p className="mt-tight text-kicker text-outline">{t('loading')}</p> : null}
      {takenBy ? <p className="mt-tight text-kicker text-error">{t('taken', { name: takenBy.name })}</p> : null}
      {error ? <p className="mt-tight text-kicker text-error">{error}</p> : null}
    </ModalShell>
  );
}

/* ------------------------------------------------------------------ */
/* Position                                                            */
/* ------------------------------------------------------------------ */

export function PositionChip({ code, size = 'md' }: { code: string; size?: 'sm' | 'md' }) {
  const group = positionGroupOf(code);
  const tone = group ? POSITION_GROUP_TONE[group] : 'border-white/10 bg-white/5 text-on-surface-variant';
  return (
    <span
      className={`inline-flex items-center justify-center rounded-md border font-headline font-black tracking-wide ${tone} ${
        size === 'sm' ? 'h-5 min-w-[30px] px-1 text-[10px]' : 'h-7 min-w-[40px] px-1.5 text-xs'
      }`}
    >
      {code}
    </span>
  );
}

export function PositionModal({
  open,
  player,
  onClose,
  onSaved,
}: {
  open: boolean;
  player: Player;
  onClose: () => void;
  onSaved: (position: string | null) => void;
}) {
  const t = useTranslations('player_profile.labels');
  const [value, setValue] = useState<string | null>(player.position ?? null);
  useEffect(() => {
    if (open) setValue(player.position ?? null);
  }, [open, player.position]);

  const { busy, error, run } = useSave(
    () => api.players.updateLabels(player.id, { position: value }),
    (r) => {
      onSaved(r.position);
      onClose();
    },
  );

  const options: DropdownOption<string | null>[] = [
    { value: null, render: <span className="text-label text-on-surface-variant">{t('noPosition')}</span> },
    ...POSITION_GROUPS.flatMap((g) =>
      g.codes.map((code) => ({
        value: code,
        group: t(`groups.${g.key}`),
        render: (
          <span className="flex items-center gap-tight">
            <PositionChip code={code} />
            <span className="truncate text-label text-on-surface-variant">{t(`positions.${code}`)}</span>
          </span>
        ),
      })),
    ),
  ];

  return (
    <ModalShell
      open={open}
      icon="sports_soccer"
      title={t('positionTitle')}
      subtitle={player.name}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={btnGhost}>
            {t('cancel')}
          </button>
          <button
            type="button"
            onClick={() => void run()}
            disabled={busy || value === (player.position ?? null)}
            className={btnPrimary}
          >
            {busy ? t('saving') : t('save')}
          </button>
        </>
      }
    >
      <Dropdown
        value={value}
        options={options}
        placeholder={t('pickPosition')}
        onChange={setValue}
        renderValue={(v) => (
          <span className="flex items-center gap-tight">
            <PositionChip code={v as string} />
            <span className="text-label text-on-surface">{t(`positions.${v}`)}</span>
          </span>
        )}
      />
      <p className="mt-tight text-kicker text-on-surface-variant/70">{t('positionHint')}</p>
      {error ? <p className="mt-tight text-kicker text-error">{error}</p> : null}
    </ModalShell>
  );
}
