'use client';

import React, { useCallback, useRef } from 'react';
import { useTranslations } from 'next-intl';
import { motion } from 'motion/react';
import { AppIcon } from '@/components/icons/AppIcon';
import type { EditorTab } from './use-url-tab';
import { EDITOR_TABS } from './use-url-tab';
import { DURATION, EASE } from '@/lib/motion';

interface EditorTabsProps {
  active: EditorTab;
  onChange: (tab: EditorTab) => void;
  tabs?: readonly EditorTab[];
}

/**
 * Desktop step bar. All four steps are visible — it is a wizard, so the
 * player should be able to see where 发出指令 sits without walking there:
 *
 *   加载 → 阵容 → 球队指示 → 检阅
 *
 * 加载 is not on the critical path (阵容 is the landing step and most matches
 * never load anything), so it is rendered as the first step rather than as a
 * gate: opening it never empties the draft.
 */
const TAB_ICONS = {
  load: 'place_item',
  lineup: 'view_module',
  instructions: 'tune',
  review: 'done_all',
} as const;

export function EditorTabs({
  active,
  onChange,
  tabs = EDITOR_TABS,
}: EditorTabsProps) {
  const t = useTranslations('tactics');
  const listRef = useRef<HTMLDivElement>(null);

  // Roving tabindex: only the selected tab is in the tab order, and the
  // arrow keys move both focus and selection. This is the ARIA tabs
  // pattern; without it a keyboard user has to tab through every tab
  // before reaching the panel.
  const onKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      const current = tabs.indexOf(active);
      let next = -1;
      if (event.key === 'ArrowRight') next = (current + 1) % tabs.length;
      else if (event.key === 'ArrowLeft') next = (current + tabs.length - 1) % tabs.length;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = tabs.length - 1;
      if (next < 0) return;
      event.preventDefault();
      onChange(tabs[next]);
      const buttons = listRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
      buttons?.[next]?.focus();
    },
    [active, onChange, tabs],
  );

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label={t('tabs.label')}
      onKeyDown={onKeyDown}
      // No glass of its own: the tab bar now lives INSIDE the header panel,
      // and a second translucent surface on top of the first read as a seam.
      className="flex shrink-0 items-center gap-1 rounded-xl bg-surface-container/70 p-1"
    >
      {tabs.map((tab, index) => {
        const selected = tab === active;
        const done = index < tabs.indexOf(active);
        return (
          <button
            key={tab}
            type="button"
            role="tab"
            id={`editor-tab-${tab}`}
            aria-selected={selected}
            aria-controls="editor-tabpanel"
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(tab)}
            className={[
              // `whitespace-nowrap` is load-bearing: the CJK labels are wide
              // glyphs with wide tracking, and without it a label breaks across
              // two lines and makes the bar 60px tall.
              'relative flex items-center gap-1.5 whitespace-nowrap px-3 py-2 rounded-xl font-label text-xs tracking-widest uppercase',
              'transition-colors duration-quick',
              selected
                ? 'text-primary'
                : 'text-on-surface-variant border border-transparent hover:text-on-surface hover:bg-surface-container-high/60',
            ].join(' ')}
          >
            {/* The selected tab is a shared-layout element, so the highlight
                slides between the buttons instead of fading out of one and into
                the other. `layoutId` is what makes it continuous — two
                independent highlights read as two separate states. */}
            {selected && (
              <motion.span
                layoutId="editor-tab-indicator"
                className="absolute inset-0 rounded-xl border border-primary/30 bg-primary/15"
                transition={{ duration: DURATION.base, ease: EASE.standard }}
              />
            )}
            <AppIcon
              name={TAB_ICONS[tab]}
              className={[
                'relative z-10 text-[15px]',
                done && !selected ? 'text-primary/60' : '',
              ].join(' ')}
            />
            <span className="relative z-10">{t(`tabs.${tab}`)}</span>
          </button>
        );
      })}
    </div>
  );
}
