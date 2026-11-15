/**
 * The editor's position model, kept free of React and of `next/navigation` so
 * it stays unit-testable (the web jest project runs in a node environment with
 * `.spec.ts` only, so a module that imports a hook cannot be imported at all).
 *
 * `use-url-tab.ts` owns the hook and re-exports everything here.
 */

/**
 * Where the player is inside the editor.
 *
 * The editor is a four-step wizard: 加载 → 阵容 → 球队指示 → 检阅, and 发出指令 is
 * the action at the end rather than a fifth step:
 *
 *  - `load`         recent lineups from the last five completed matches + presets
 *  - `lineup`       the pitch, the bench and the roster — the default landing spot
 *  - `instructions` pitch width / defensive line / team tactic + the substitution plan
 *  - `review`       read-only recap of lineup + shape + tactic before submitting
 *
 * `changes` and `tactics` are the pre-wizard values. They are still accepted on
 * the way in (a bookmarked `?tab=changes` should not drop the player on 阵容)
 * but they are folded into `instructions`, which now owns the substitution plan.
 */
export type EditorTab = 'load' | 'lineup' | 'instructions' | 'review';

export const EDITOR_TABS: readonly EditorTab[] = ['load', 'lineup', 'instructions', 'review'];

/** 阵容 is where the editor opens; 加载 is an optional shortcut, not a gate. */
export const DEFAULT_EDITOR_TAB: EditorTab = 'lineup';

/**
 * Old URL values → new steps. A Map (not an object literal) so a hostile
 * `?tab=__proto__` cannot resolve to anything at all.
 */
const LEGACY_TABS = new Map<string, EditorTab>([
  ['tactics', 'instructions'],
  ['changes', 'instructions'],
]);

/** Anything unrecognised (including a missing parameter) means "阵容". */
export function parseEditorTab(raw: string | null | undefined): EditorTab {
  if (typeof raw === 'string') {
    const legacy = LEGACY_TABS.get(raw);
    if (legacy) return legacy;
  }
  return EDITOR_TABS.includes(raw as EditorTab) ? (raw as EditorTab) : DEFAULT_EDITOR_TAB;
}

/**
 * The URL for a tab, given the current path and query string.
 *
 * `lineup` is the default, so it is never written — the canonical address of
 * a fresh editor is the bare path, and a round trip through the tabs leaves
 * no residue. Other query parameters (a debugging flag, a campaign tag) are
 * preserved: switching tabs must not drop them.
 */
export function tabHref(
  pathname: string,
  currentQuery: string,
  tab: EditorTab,
): string {
  const params = new URLSearchParams(currentQuery);
  if (tab === DEFAULT_EDITOR_TAB) params.delete('tab');
  else params.set('tab', tab);
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}
