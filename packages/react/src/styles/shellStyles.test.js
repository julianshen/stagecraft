import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../../../..');
const readCss = rel => readFileSync(resolve(root, rel), 'utf8');

function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function extractBlocks(css) {
  const cleaned = stripComments(css);
  const blocks = [];
  let i = 0;
  while (i < cleaned.length) {
    const open = cleaned.indexOf('{', i);
    if (open === -1) break;
    const selector = cleaned.slice(i, open).trim();
    let depth = 1;
    let j = open + 1;
    while (j < cleaned.length && depth > 0) {
      if (cleaned[j] === '{') depth++;
      else if (cleaned[j] === '}') depth--;
      j++;
    }
    const body = cleaned.slice(open + 1, j - 1).trim();
    if (selector.startsWith('@')) {
      blocks.push(...extractBlocks(body));
    } else {
      blocks.push({ selector, body });
    }
    i = j;
  }
  return blocks;
}

function splitTopLevelCommas(selector) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < selector.length; i++) {
    if (selector[i] === '(') depth++;
    else if (selector[i] === ')') depth = Math.max(0, depth - 1);
    else if (selector[i] === ',' && depth === 0) {
      parts.push(selector.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(selector.slice(start).trim());
  return parts;
}

function hasFocusVisibleOutline(blocks, token) {
  return blocks.some(({ selector, body }) => {
    if (!selector.includes(':focus-visible')) return false;
    const matchesSelector = splitTopLevelCommas(selector).some(
      part => part.includes(':focus-visible') && part.includes(token),
    );
    if (!matchesSelector) return false;
    return /outline\s*:\s*(?!0\b|none\b)[^;]+/i.test(body);
  });
}

describe('shell stylesheet focus-visible, dark-mode contrast, and ancestor selectors', () => {
  const mainCss = readCss('packages/react/src/styles/main.css');
  const mainBlocks = extractBlocks(mainCss);

  // The title is the contract's name and stays put; part of the contract now lives in the UI layer, so
  // the assertions below cover both sources (main.css selectors + the shadcn focus-visible ring).
  it('provides a :focus-visible outline for all interactive controls in main.css', () => {
    // .btn, .iconbtn and .topbar-nav .tab moved to the UI layer (UI-SHADCN PR-2): their ring comes from
    // the shadcn focus-visible utilities, which the UI stylesheet test pins. Everything else is still
    // main.css's business.
    const uiCss = readCss('packages/react/src/styles/ui.css');
    // V1: the ring is one utility now — `.focus-ring:focus-visible` carries the outline.
    expect(uiCss).toContain('.focus-ring');
    expect(uiCss).toContain('outline-color: var(--sc-ring)');
    // Menu rows (context menu, popovers, palette) moved to the shared row vocabulary, which carries the
    // ring itself — asserted here so the contract cannot silently lose it.
    const menuParts = readFileSync('packages/react/src/ui/menu-parts.jsx', 'utf8');
    // V1: the ring is one shared utility now; the menu rows carry it.
    expect(menuParts).toContain('focus-ring');
    expect(menuParts).toContain('focus-ring');
    const requiredSelectors = [
      '.inspector-tabs button',
      '.seg button',
      '.menu-item',
      '.chip',
      '.sorter-card',
      'input',
      'textarea',
      'select',
    ];
    for (const sel of requiredSelectors) {
      expect(hasFocusVisibleOutline(mainBlocks, sel), `missing :focus-visible outline for ${sel} in main.css`).toBe(true);
    }
  });

  it('does not strip input/textarea outline unconditionally in main.css', () => {
    const baseInputRule = mainBlocks.find(
      b => b.selector.includes('.stagecraft-editor input') && b.selector.includes('.stagecraft-editor textarea') && !b.selector.includes(':focus'),
    );
    expect(baseInputRule).toBeTruthy();
    expect(baseInputRule.body).not.toMatch(/outline\s*:\s*(0|none)\b/i);
  });

  it('supports ancestor [data-theme="dark"] and [data-density] selectors only when the editor has no own attribute', () => {
    expect(mainCss).toContain('[data-theme="dark"] .stagecraft-editor:not([data-theme])');
    expect(mainCss).toContain('[data-density="compact"] .stagecraft-editor:not([data-density])');
    expect(mainCss).toContain('[data-density="cozy"] .stagecraft-editor:not([data-density])');
    expect(mainCss).toContain('[data-theme="dark"] .stagecraft-editor:not([data-theme]) .theme-sw');
    expect(mainCss).toContain('[data-theme="dark"] .stagecraft-editor:not([data-theme]) .swatch');
  });

  it('uses theme-aware contrast for Home primary cards, accent fills, and swatch borders', () => {
    const homeSource = readFileSync(resolve(root, 'apps/playground/src/components/views/HomeView.jsx'), 'utf8');
    const uiCss = readCss('packages/react/src/styles/ui.css');
    expect(homeSource).toContain("'primary !border-foreground !bg-foreground !text-background hover:!border-foreground'");
    expect(homeSource).toContain("'bg-black/20 text-background'");
    expect(homeSource).toContain("'text-background/70'");
    expect(uiCss).toContain('background-color: color-mix(in srgb, #000 20%, transparent)');
    expect(uiCss).toContain('.text-background\\/70');

    // The accent fill moved to the shadcn Button's primary variant, which uses the darker filled-control
    // accent (bg-primary-strong) with a white label so the pairing clears 4.5:1; --sc-primary itself stays
    // the ring/underline colour.
    // alias --accent / --accent-ink — so the contrast contract is asserted where it now lives.
    const buttonSource = readFileSync('packages/react/src/ui/button.jsx', 'utf8');
    expect(buttonSource).toContain('bg-primary-strong text-white');
    const tokens = readFileSync('packages/react/src/ui/tokens.css', 'utf8');
    // A3: the alias carries the palette as a fallback; the token is what matters.
    expect(tokens).toMatch(/--sc-primary-foreground: var\(--accent-ink[,)]/);

    const darkSwatchRule = mainBlocks.find(
      b => b.selector.includes('[data-theme="dark"]') && (b.selector.includes('.theme-sw') || b.selector.includes('.swatch')),
    );
    const themeSw = mainBlocks.find(b => b.selector === '.stagecraft-editor .theme-sw');
    expect(Boolean(darkSwatchRule) || themeSw.body.includes('var(--line')).toBe(true);
  });

  it('provides :focus-visible outlines in presentation-scope.css, presentation-slides.css, canonical.css, and SourceWorkspace.css', () => {
    const presBlocks = [
      ...extractBlocks(readCss('packages/react/src/styles/presentation-scope.css')),
      ...extractBlocks(readCss('packages/react/src/styles/presentation-slides.css')),
    ];
    for (const sel of ['button', 'input', 'textarea', 'select', '.stagecraft-presentation-canvas']) {
      expect(hasFocusVisibleOutline(presBlocks, sel), `missing :focus-visible outline for ${sel} in presentation-scope.css`).toBe(true);
    }

    const canonicalBlocks = extractBlocks(readCss('packages/react/src/styles/canonical.css'));
    for (const sel of ['button', 'input', 'textarea', 'select']) {
      expect(hasFocusVisibleOutline(canonicalBlocks, sel), `missing :focus-visible outline for ${sel} in canonical.css`).toBe(true);
    }

    const sourceBlocks = extractBlocks(readCss('apps/playground/src/components/views/SourceWorkspace.css'));
    for (const sel of ['a', 'input', 'button', 'select', 'textarea']) {
      expect(hasFocusVisibleOutline(sourceBlocks, sel), `missing :focus-visible outline for ${sel} in SourceWorkspace.css`).toBe(true);
    }
  });

  it('guards every [data-theme="dark"] .stagecraft-editor ancestor selector with :not([data-theme])', () => {
    const matches = mainCss.match(/\[data-theme="dark"\]\s+\.stagecraft-editor[^\s,{]*/g) ?? [];
    expect(matches.length).toBeGreaterThan(0);
    for (const m of matches) {
      expect(m, `unguarded dark ancestor selector: ${m}`).toContain(':not([data-theme])');
    }
  });

  it('defines and applies density-aware control tokens in main.css', () => {
    const rootBlock = mainBlocks.find(b => b.selector === '.stagecraft-editor');
    for (const token of ['--ctrl-h: 26px', '--ctrl-h-sm: 24px', '--ctrl-h-lg: 32px', '--pane-pad: 10px 12px']) {
      expect(rootBlock.body).toContain(token);
    }
    const compactBlock = mainBlocks.find(b => b.selector.includes('[data-density="compact"]'));
    const cozyBlock = mainBlocks.find(b => b.selector.includes('[data-density="cozy"]'));
    for (const block of [compactBlock, cozyBlock]) {
      expect(block.body).toContain('--ctrl-h:');
      expect(block.body).toContain('--ctrl-h-sm:');
      expect(block.body).toContain('--ctrl-h-lg:');
      expect(block.body).toContain('--pane-pad:');
    }
    const expectBody = (sel, expected) => {
      const block = mainBlocks.find(b => b.selector === sel);
      expect(block, `missing block for ${sel}`).toBeTruthy();
      expect(block.body).toContain(expected);
    };
    // The buttons take their height from --sc-control-h, which aliases --ctrl-h (tokens.css), so the
    // density scale still has one source; the remaining chrome keeps using --ctrl-h directly.
    const tokens = readFileSync('packages/react/src/ui/tokens.css', 'utf8');
    expect(tokens).toContain('--sc-control-h: var(--ctrl-h, 26px)');
    // The toolbar's layout/theme pickers take their height from the same token through utilities.
    expect(readFileSync('packages/react/src/components/editor/menus/LayoutMenu.jsx', 'utf8')).toContain('h-[var(--sc-control-h)]');
    for (const file of ['button.jsx', 'input.jsx', 'toggle.jsx']) {
      expect(readFileSync(`packages/react/src/ui/${file}`, 'utf8'), `${file} must use the density token`).toContain('var(--sc-control-h)');
    }
    for (const sel of ['.stagecraft-editor .input-group', '.stagecraft-editor .seg', '.stagecraft-editor .tmpl-filter .chip']) {
      expectBody(sel, 'var(--ctrl-h)');
    }
    for (const sel of ['.stagecraft-editor .format-toolbar .seg', '.stagecraft-editor .format-toolbar button', '.stagecraft-editor .format-toolbar input[type="color"]', '.stagecraft-editor .cell-input']) {
      expectBody(sel, 'var(--ctrl-h-sm)');
    }
    expect(readFileSync('packages/react/src/ui/button.jsx', 'utf8')).toContain('h-[calc(var(--sc-control-h)+6px)]');
    // The inspector tab strip moved to utilities (h-8, accent underline); its height is asserted on the
    // component below. The remaining chrome still takes --ctrl-h-lg from main.css.
    expect(readFileSync('packages/react/src/components/editor/inspector/InspectorBody.jsx', 'utf8')).toContain('border-b-2');
    expectBody('.stagecraft-editor .pane-header', 'var(--ctrl-h-lg)');
    const paneSection = mainBlocks.find(b => b.selector === '.stagecraft-editor .pane-section');
    expect(paneSection.body).toContain('padding-block');
    expect(paneSection.body).toContain('padding-inline: 0');
    const inspectorBody = mainBlocks.find(b => b.selector === '.stagecraft-editor .inspector-body');
    expect(inspectorBody.body).toContain('padding-inline: 12px');
  });

  it('maps presentation-scope.css, canonical.css, and SourceWorkspace.css to design.md tokens with light fallbacks', () => {
    const presCss = readCss('packages/react/src/styles/presentation-scope.css');
    for (const tok of ['var(--sc-card)', 'var(--sc-background)', 'var(--sc-foreground)', 'var(--sc-ring', 'var(--sc-border)', 'var(--sc-font-sans)', 'var(--sc-radius']) {
      expect(presCss, `presentation-scope.css missing ${tok}`).toContain(tok);
    }

    const canonicalCss = readCss('packages/react/src/styles/canonical.css');
    for (const tok of ['var(--ink,', 'var(--bg-2,', 'var(--line,', 'var(--panel,', 'var(--accent,', 'var(--danger,', 'var(--f-sans,', 'var(--radius', 'color: var(--ink, FieldText)', 'background: var(--panel, Field)']) {
      expect(canonicalCss, `canonical.css missing ${tok}`).toContain(tok);
    }

    const sourceCss = readCss('apps/playground/src/components/views/SourceWorkspace.css');
    for (const tok of ['var(--sc-foreground)', 'var(--sc-background)', 'var(--sc-muted-foreground)', 'var(--sc-ring)', 'var(--sc-card)', 'var(--sc-destructive)', 'var(--sc-font-sans)', 'var(--sc-radius']) {
      expect(sourceCss, `SourceWorkspace.css missing ${tok}`).toContain(tok);
    }
    expect(sourceCss).not.toContain('color-mix(');
  });

  it('replaces shell border-radius literals (3/4/5/6/8/10/12px) with --radius tokens in main.css and aligns .format-toolbar .seg button', () => {
    const disallowed = /\bborder-radius\s*:\s*(3|4|5|6|8|10|12)px\b/;
    for (const { selector, body } of mainBlocks) {
      expect(body, `hardcoded border-radius in ${selector}`).not.toMatch(disallowed);
    }
    const fmtSegBtn = mainBlocks.find(b => b.selector === '.stagecraft-editor .format-toolbar .seg button');
    expect(fmtSegBtn).toBeTruthy();
    expect(fmtSegBtn.body).toContain('var(--ctrl-h-sm)');
  });
});
