import { describe, it, expect, vi } from 'vitest';
import {
  COMMANDS, commandById, parseCombo, matchesCombo, formatCombo, formatKeys,
  findKeyCommand, dispatchKey, runCommand, tooltip, tooltipLabel, menuItems, paletteCommands, shortcutGroups, isMacPlatform,
} from './commands.js';

const key = (k, mods = {}) => ({ key: k, code: '', metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...mods });

// A context with every editor action wired, `sel` elements selected and
// `els` elements on the slide.
const ctxWith = ({ sel = 0, els = 3, ...rest } = {}) => {
  const act = new Proxy({}, { get: (t, p) => (t[p] ??= vi.fn()) });
  return { scope: 'editor', sel, els, act, ...rest };
};

describe('parseCombo / matchesCombo', () => {
  it('parses modifiers and the key', () => {
    expect(parseCombo('Mod+Shift+G')).toEqual({ mod: true, ctrl: false, shift: true, alt: false, key: 'G' });
    expect(parseCombo('PageDown')).toEqual({ mod: false, ctrl: false, shift: false, alt: false, key: 'PageDown' });
  });

  it('Mod matches ⌘ or Ctrl (so Windows/Linux get every shortcut)', () => {
    expect(matchesCombo(key('d', { metaKey: true }), 'Mod+D')).toBe(true);
    expect(matchesCombo(key('d', { ctrlKey: true }), 'Mod+D')).toBe(true);
    expect(matchesCombo(key('D', { ctrlKey: true }), 'Mod+D')).toBe(true);
  });

  it('modifiers must match exactly', () => {
    expect(matchesCombo(key('d', { ctrlKey: true, shiftKey: true }), 'Mod+D')).toBe(false);
    expect(matchesCombo(key('d'), 'Mod+D')).toBe(false);
    expect(matchesCombo(key('v', { metaKey: true }), 'V')).toBe(false);
    expect(matchesCombo(key('g', { metaKey: true, altKey: true }), 'Mod+G')).toBe(false);
  });

  it('matches brackets by code too (Shift turns ] into } on US layouts)', () => {
    expect(matchesCombo({ ...key('}', { metaKey: true, shiftKey: true }), code: 'BracketRight' }, 'Mod+Shift+]')).toBe(true);
    expect(matchesCombo({ ...key('{', { ctrlKey: true, shiftKey: true }), code: 'BracketLeft' }, 'Mod+Shift+[')).toBe(true);
  });

  it('matches named keys and Space', () => {
    expect(matchesCombo(key('Enter', { ctrlKey: true }), 'Mod+Enter')).toBe(true);
    expect(matchesCombo(key(' '), 'Space')).toBe(true);
    expect(matchesCombo(key('ArrowLeft', { shiftKey: true }), 'Shift+ArrowLeft')).toBe(true);
    expect(matchesCombo(key('ArrowLeft'), 'Shift+ArrowLeft')).toBe(false);
  });
});

describe('formatCombo / formatKeys', () => {
  it('uses Mac glyphs on macOS', () => {
    expect(formatCombo('Mod+Shift+G', true)).toBe('⌘⇧G');
    expect(formatCombo('Mod+Enter', true)).toBe('⌘⏎');
    expect(formatCombo('Backspace', true)).toBe('⌫');
    expect(formatCombo('Alt+X', true)).toBe('⌥X');
  });

  it('spells out Ctrl/Shift elsewhere', () => {
    expect(formatCombo('Mod+Shift+G', false)).toBe('Ctrl+Shift+G');
    expect(formatCombo('Mod+Enter', false)).toBe('Ctrl+Enter');
    expect(formatCombo('PageDown', false)).toBe('PgDn');
    expect(formatCombo('Alt+X', false)).toBe('Alt+X');
  });

  it('formats a command’s keys (first only, or all)', () => {
    const del = commandById('edit.delete');
    expect(formatKeys(del, { mac: true })).toBe('⌫');
    expect(formatKeys(del, { mac: false, all: true })).toBe('Backspace / Del');
    expect(formatKeys(commandById('slide.duplicate'), { mac: true })).toBe('');
    expect(formatKeys(undefined, { mac: true })).toBe('');
  });

  it('detects macOS from the platform string', () => {
    expect(isMacPlatform('MacIntel')).toBe(true);
    expect(isMacPlatform('macOS')).toBe(true); // navigator.userAgentData.platform on Chromium
    expect(isMacPlatform('iPad')).toBe(true);
    expect(isMacPlatform('Win32')).toBe(false);
    expect(isMacPlatform(undefined)).toBe(false);
  });
});

describe('registry integrity', () => {
  it('ids are unique and every command has a label', () => {
    const ids = COMMANDS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of COMMANDS) expect(c.label).toBeTruthy();
  });

  it('no two commands in one scope share a key combo', () => {
    const seen = new Map();
    for (const c of COMMANDS) {
      for (const k of c.keys || []) {
        const slot = `${c.scope}:${k}`;
        expect(seen.get(slot), `${slot} bound by ${seen.get(slot)} and ${c.id}`).toBeUndefined();
        seen.set(slot, c.id);
      }
    }
  });

  it('commandById returns undefined for an unknown id', () => {
    expect(commandById('nope')).toBeUndefined();
  });
});

describe('findKeyCommand', () => {
  it('types in the selected table or text box, or with nothing selected in the slide\'s own text', () => {
    const found = (ctx) => findKeyCommand(key('Enter'), ctxWith(ctx))?.id;
    expect(found({ sel: 1, selType: 'text' })).toBe('edit.text');
    expect(found({ sel: 1, selType: 'image', slideText: true })).toBeUndefined();
    expect(found({ sel: 2, slideText: true })).toBeUndefined();
    expect(found({ sel: 0, slideText: true })).toBe('edit.text');
    expect(found({ sel: 0, slideText: true, onControl: true })).toBeUndefined();
    expect(found({ sel: 0 })).toBeUndefined();
  });

  it('finds the editor command for a key and respects its selection rule', () => {
    expect(findKeyCommand(key('d', { metaKey: true }), ctxWith({ sel: 1 }))?.id).toBe('edit.duplicate');
    expect(findKeyCommand(key('d', { metaKey: true }), ctxWith({ sel: 0 }))).toBeNull();
    expect(findKeyCommand(key('g', { ctrlKey: true }), ctxWith({ sel: 1 }))).toBeNull(); // group needs 2+
    expect(findKeyCommand(key('g', { ctrlKey: true }), ctxWith({ sel: 2 }))?.id).toBe('arrange.group');
    expect(findKeyCommand(key('v', { metaKey: true }), ctxWith({ sel: 0 }))?.id).toBe('edit.paste');
    expect(findKeyCommand(key('PageDown'), ctxWith())?.id).toBe('slide.next');
    expect(findKeyCommand(key('ArrowUp', { metaKey: true, shiftKey: true }), ctxWith({ sel: 1 }))?.id).toBe('arrange.front');
  });

  it('select-all needs elements on the slide', () => {
    expect(findKeyCommand(key('a', { metaKey: true }), ctxWith({ els: 0 }))).toBeNull();
    expect(findKeyCommand(key('a', { metaKey: true }), ctxWith({ els: 2 }))?.id).toBe('edit.selectAll');
  });

  it('skips a command whose action is not wired', () => {
    expect(findKeyCommand(key('m', { metaKey: true }), { sel: 0, els: 0, act: {} })).toBeNull();
  });

  it('leaves a Mac its own Ctrl keys in a text (Ctrl+B goes back a character)', () => {
    const text = { scope: 'text', act: { bold: vi.fn() } };
    expect(findKeyCommand(key('b', { ctrlKey: true }), text, { mac: true })).toBeNull();
    expect(findKeyCommand(key('b', { metaKey: true }), text, { mac: true })?.id).toBe('text.bold');
    expect(findKeyCommand(key('b', { ctrlKey: true }), text, { mac: false })?.id).toBe('text.bold');
  });

  it('only fires commands of the dispatching scope (editor by default)', () => {
    expect(findKeyCommand(key('Enter', { metaKey: true }), ctxWith())).toBeNull(); // app scope
    expect(findKeyCommand(key('b'), ctxWith())).toBeNull(); // presenter scope
    const app = { scope: 'app', textEditing: false, act: { present: vi.fn(), undo: vi.fn(), redo: vi.fn() } };
    expect(findKeyCommand(key('Enter', { ctrlKey: true }), app)?.id).toBe('show.present');
    expect(findKeyCommand(key('y', { ctrlKey: true }), app)?.id).toBe('edit.redo');
    expect(findKeyCommand(key('k', { ctrlKey: true }), { scope: 'home', act: { focusSearch: vi.fn() } })?.id).toBe('home.search');
  });

  it('undo/redo defer to native text undo while editing text (when)', () => {
    const app = { scope: 'app', textEditing: true, act: { undo: vi.fn() } };
    expect(findKeyCommand(key('z', { metaKey: true }), app)).toBeNull();
  });

  it('a noRepeat command ignores key auto-repeat', () => {
    const show = { scope: 'presenter', act: { blackout: vi.fn() } };
    expect(findKeyCommand(key('b'), show)?.id).toBe('show.blackout');
    expect(findKeyCommand({ ...key('b'), repeat: true }, show)).toBeNull();
  });

  it('runCommand passes the event to the nudge (direction from the arrow key)', () => {
    const ctx = ctxWith({ sel: 1 });
    const e = key('ArrowLeft', { shiftKey: true });
    runCommand(findKeyCommand(e, ctx), ctx, e);
    expect(ctx.act.nudge).toHaveBeenCalledWith(-1, 0, e);
  });

  it('dispatchKey runs the bound command and consumes the event; false when none', () => {
    const ctx = ctxWith({ sel: 1 });
    const e = { ...key('c', { ctrlKey: true }), preventDefault: vi.fn() };
    expect(dispatchKey(e, ctx)).toBe(true);
    expect(e.preventDefault).toHaveBeenCalled();
    expect(ctx.act.copy).toHaveBeenCalled();
    const miss = { ...key('q'), preventDefault: vi.fn() };
    expect(dispatchKey(miss, ctx)).toBe(false);
    expect(miss.preventDefault).not.toHaveBeenCalled();
  });

  it('tooltip names the bound shortcut, or just the label when unbound', () => {
    expect(tooltip('Pen', 'tool.pen', { mac: true })).toBe('Pen · P');
    expect(tooltip('Dup', 'slide.duplicate', { mac: true })).toBe('Dup');
    expect(tooltipLabel(tooltip('Pen', 'tool.pen', { mac: true }))).toBe('Pen');
    expect(tooltipLabel('Dup')).toBe('Dup');
  });
});

describe('menuItems', () => {
  it('builds Menu items with formatted kbd and runnable onClick', () => {
    const ctx = ctxWith({ sel: 1 });
    const items = menuItems(['edit.copy', '-', 'edit.delete'], ctx, { mac: true });
    expect(items).toEqual([
      expect.objectContaining({ label: 'Copy', kbd: '⌘C', icon: 'copy' }),
      '-',
      expect.objectContaining({ label: 'Delete', kbd: '⌫' }),
    ]);
    items[0].onClick();
    expect(ctx.act.copy).toHaveBeenCalled();
  });

  it('drops unavailable commands and collapses stray separators', () => {
    const items = menuItems(['-', 'edit.copy', '-', '-', 'arrange.group', '-', 'edit.paste', '-'], ctxWith({ sel: 0 }), { mac: false });
    expect(items).toEqual([expect.objectContaining({ label: 'Paste', kbd: 'Ctrl+V' })]);
  });

  it('passes through raw items and headers', () => {
    const raw = { icon: 'layers', label: 'Change layout', onClick: () => {} };
    expect(menuItems([{ header: 'Slide' }, raw], ctxWith(), { mac: true })).toEqual([{ header: 'Slide' }, raw]);
  });

  it('drops an unknown id', () => {
    expect(menuItems(['nope'], ctxWith(), { mac: true })).toEqual([]);
  });
});

describe('paletteCommands', () => {
  it('lists runnable editor commands, filtered by a case-insensitive query', () => {
    const ctx = ctxWith({ sel: 1 });
    const all = paletteCommands(ctx, '', { mac: true });
    expect(all.map((c) => c.id)).toContain('edit.duplicate');
    expect(all.map((c) => c.id)).not.toContain('view.palette'); // the palette doesn't list itself
    expect(all.every((c) => typeof c.run === 'function')).toBe(true);
    expect(all.every((c) => !('group' in c))).toBe(true);
    const dup = paletteCommands(ctx, 'DUPL', { mac: true });
    expect(dup.map((c) => c.label)).toEqual(['Duplicate', 'Duplicate slide']);
    expect(dup[0].kbd).toBe('⌘D');
    dup[0].run();
    expect(ctx.act.duplicate).toHaveBeenCalled();
  });

  it('omits commands not applicable now (group with one selected)', () => {
    expect(paletteCommands(ctxWith({ sel: 1 }), 'group', { mac: true }).map((c) => c.id)).toEqual(['arrange.ungroup']);
  });

  it('omits palette:false commands (the nudge key family)', () => {
    expect(paletteCommands(ctxWith({ sel: 1 }), 'nudge', { mac: true })).toEqual([]);
  });
});

describe('shortcutGroups', () => {
  it('groups every bound shortcut (all scopes) for the Settings page', () => {
    const groups = shortcutGroups({ mac: true });
    const rows = Object.fromEntries(groups.flatMap((g) => g.rows));
    expect(rows.Duplicate).toBe('⌘D');
    expect(rows.Present).toBe('⌘⏎');
    expect(rows.Redo).toBe('⌘⇧Z / ⌘Y');
    expect(rows['Next slide (slide show)']).toBe('→ / Space');
    expect(rows['Nudge selection']).toBe('↑ ↓ ← → (⇧ ×5)');
    expect(Object.values(rows).every(Boolean)).toBe(true); // no unbound rows
    expect(rows['Command palette']).toBe('⌘K');
    expect(rows['Search templates']).toBe('⌘F');
    expect(groups.map((g) => g.g)).toEqual(['Edit', 'Text', 'Arrange', 'Insert & tools', 'Slides', 'Slide show', 'Search']);
  });

  it('spells modifiers out off-Mac', () => {
    const rows = Object.fromEntries(shortcutGroups({ mac: false }).flatMap((g) => g.rows));
    expect(rows['Bring to front']).toBe('Ctrl+Shift+↑');
  });
});

describe('code-review fixes', () => {
  it('Ctrl is a literal Control modifier (⌃ on Mac), distinct from Mod', () => {
    expect(matchesCombo(key('m', { ctrlKey: true }), 'Ctrl+M')).toBe(true);
    expect(matchesCombo(key('m', { metaKey: true }), 'Ctrl+M')).toBe(false); // ⌘M = minimize on macOS
    expect(formatCombo('Ctrl+M', true)).toBe('⌃M');
    expect(formatCombo('Ctrl+M', false)).toBe('Ctrl+M');
  });

  it('avoids browser/OS-reserved Mac chords (⌘M minimize, ⌘⇧[ ] tab switching)', () => {
    expect(formatKeys(commandById('slide.new'), { mac: true })).toBe('⌃M');
    expect(formatKeys(commandById('arrange.front'), { mac: true })).toBe('⌘⇧↑');
    expect(formatKeys(commandById('arrange.back'), { mac: false })).toBe('Ctrl+Shift+↓');
    const reserved = ['Mod+M', 'Mod+Shift+]', 'Mod+Shift+[', 'Mod+W', 'Mod+T', 'Mod+Q', 'Mod+N'];
    for (const c of COMMANDS) for (const k of c.keys || []) expect(reserved).not.toContain(k);
  });

  it('ignores key auto-repeat unless the command opts in (nudge, navigation, undo)', () => {
    const ctx = ctxWith({ sel: 1 });
    expect(findKeyCommand({ ...key('d', { metaKey: true }), repeat: true }, ctx)).toBeNull();
    expect(findKeyCommand({ ...key('m', { ctrlKey: true }), repeat: true }, ctx)).toBeNull();
    expect(findKeyCommand({ ...key('ArrowLeft'), repeat: true }, ctx)?.id).toBe('arrange.nudge');
    expect(findKeyCommand({ ...key('PageDown'), repeat: true }, ctx)?.id).toBe('slide.next');
    expect(findKeyCommand({ ...key('z', { metaKey: true }), repeat: true }, { scope: 'app', act: { undo: vi.fn() } })?.id).toBe('edit.undo');
  });

  it('Present does not fire while editing text (Ctrl/⌘+Enter sends in text fields)', () => {
    const app = { scope: 'app', textEditing: true, act: { present: vi.fn() } };
    expect(findKeyCommand(key('Enter', { ctrlKey: true }), app)).toBeNull();
  });

  it('the palette can list other scopes’ commands (app: undo/redo/present)', () => {
    const ctx = { scope: 'editor', sel: 1, els: 1, act: { duplicate: vi.fn(), undo: vi.fn(), present: vi.fn() } };
    expect(paletteCommands(ctx, 'undo', { mac: true })).toEqual([]); // editor scope only by default
    const both = paletteCommands(ctx, '', { mac: true, scopes: ['editor', 'app'] }).map((c) => c.id);
    expect(both).toEqual(expect.arrayContaining(['edit.undo', 'show.present', 'edit.duplicate']));
  });
});
