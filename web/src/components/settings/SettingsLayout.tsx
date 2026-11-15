"use client";

import type { ReactNode } from "react";
import SettingsNav from "./SettingsNav";

interface SettingsLayoutProps {
  locale: string;
  children: ReactNode;
}

/**
 * Shell for the three Settings sub-pages. Sidebar on desktop collapses to
 * a top tab bar on narrow viewports (see the .lg: breakpoint).
 *
 * The page-specific header (eyebrow / title / subtitle) is rendered by each
 * child page inside the middle column — this layout only owns the chrome.
 *
 * The desktop grid is deliberately three columns with an empty mirror track:
 * the nav is only as wide as its labels, so a plain `240px 1fr` split shoved
 * the content column ~200px right of the page centre. The matching spacer on
 * the right keeps <main> optically centred while the nav still sits flush
 * left.
 */
export default function SettingsLayout({
  locale,
  children,
}: SettingsLayoutProps) {
  return (
    <div className="px-6 py-8 lg:px-10 lg:py-10 max-w-7xl mx-auto">
      <div className="grid grid-cols-1 lg:grid-cols-[220px_minmax(0,1fr)_220px] gap-8">
        <aside className="lg:sticky lg:top-6 lg:self-start">
          <SettingsNav locale={locale} />
        </aside>
        <main className="min-w-0 space-y-8">{children}</main>
        <div aria-hidden className="hidden lg:block" />
      </div>
    </div>
  );
}
