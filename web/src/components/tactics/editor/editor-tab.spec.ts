import { DEFAULT_EDITOR_TAB, EDITOR_TABS, parseEditorTab, tabHref } from './editor-tab';

describe('EDITOR_TABS', () => {
  it('walks the wizard in order and opens on 阵容', () => {
    expect(EDITOR_TABS).toEqual(['load', 'lineup', 'instructions', 'review']);
    expect(DEFAULT_EDITOR_TAB).toBe('lineup');
  });
});

describe('parseEditorTab', () => {
  it('accepts every known tab', () => {
    for (const tab of EDITOR_TABS) {
      expect(parseEditorTab(tab)).toBe(tab);
    }
  });

  it('falls back to lineup when the parameter is missing', () => {
    expect(parseEditorTab(null)).toBe('lineup');
    expect(parseEditorTab(undefined)).toBe('lineup');
    expect(parseEditorTab('')).toBe('lineup');
  });

  it('folds the pre-wizard values into the instructions step', () => {
    // A bookmark copied before the redesign must still open a panel, and the
    // substitution plan it was pointing at now lives in 球队指示.
    expect(parseEditorTab('tactics')).toBe('instructions');
    expect(parseEditorTab('changes')).toBe('instructions');
  });

  it('falls back to lineup for a stale or hostile value', () => {
    // A hand-edited URL must never leave the editor with no panel rendered.
    expect(parseEditorTab('lineups')).toBe('lineup');
    expect(parseEditorTab('__proto__')).toBe('lineup');
    expect(parseEditorTab('constructor')).toBe('lineup');
    expect(parseEditorTab('LINEUP')).toBe('lineup');
  });
});

describe('tabHref', () => {
  const path = '/zh/matches/42/tactics';

  it('does not write the default tab into the URL', () => {
    expect(tabHref(path, '', 'lineup')).toBe(path);
    expect(tabHref(path, 'tab=load', 'lineup')).toBe(path);
  });

  it('writes a non-default tab', () => {
    expect(tabHref(path, '', 'load')).toBe(`${path}?tab=load`);
    expect(tabHref(path, '', 'instructions')).toBe(`${path}?tab=instructions`);
    expect(tabHref(path, '', 'review')).toBe(`${path}?tab=review`);
  });

  it('keeps unrelated query parameters', () => {
    expect(tabHref(path, 'debug=1', 'review')).toBe(`${path}?debug=1&tab=review`);
  });

  it('replaces rather than appends the tab parameter', () => {
    // Appending would produce `?tab=review&tab=load`, and the first value
    // wins on read — the player would stay on the previous tab.
    expect(tabHref(path, 'tab=review', 'load')).toBe(`${path}?tab=load`);
  });

  it('never leaves a trailing question mark', () => {
    expect(tabHref(path, '', 'lineup')).not.toContain('?');
    expect(tabHref(path, 'tab=review', 'lineup')).not.toContain('?');
  });
});
