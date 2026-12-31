import { readdirSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import postcss from 'postcss';
import { splitSelectors } from '../../../../scripts/ui-css-scope.mjs';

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
    if (/^@(?:-webkit-)?keyframes\b/.test(selector)) {
      i = j;
      continue;
    }
    if (selector.startsWith('@')) {
      blocks.push(...extractBlocks(body));
    } else {
      blocks.push({ selector, body });
    }
    i = j;
  }
  return blocks;
}

const EDITOR_ROOT = /\.stagecraft-editor(?![\w-])/;

function closingParen(selector, open) {
  let depth = 0;
  for (let i = open; i < selector.length; i++) {
    if (selector[i] === '\\') i++;
    else if (selector[i] === '(') depth++;
    else if (selector[i] === ')' && --depth === 0) return i;
  }
  return -1;
}

// `:where(a, b) x` matches what `a x` and `b x` match, so a group holding the editor root is spread out.
function withRootGroupsSpread(selector) {
  for (const match of selector.matchAll(/:(?:where|is)\(/g)) {
    const open = match.index + match[0].length - 1;
    const close = closingParen(selector, open);
    if (close < 0) break;
    const inner = selector.slice(open + 1, close);
    if (!EDITOR_ROOT.test(inner)) continue;
    const before = selector.slice(0, match.index);
    const after = selector.slice(close + 1);
    return splitSelectors(inner).flatMap(arg => withRootGroupsSpread(before + arg + after));
  }
  return [selector];
}

function startsWithBareControl(selector) {
  if (/^(?:button|input|textarea|select)(?=$|[:\[\s>+~])/.test(selector)) return true;
  const group = /^:(?:where|is)\(/.exec(selector);
  if (!group) return false;
  let depth = 1;
  for (let end = group[0].length; end < selector.length; end++) {
    if (selector[end] === '(') depth++;
    if (selector[end] === ')') depth--;
    if (depth === 0) {
      if (/^[.#]/.test(selector.slice(end + 1))) return false;
      return splitSelectors(selector.slice(group[0].length, end)).some(startsWithBareControl);
    }
  }
  return false;
}

function expandedSelectors(rule) {
  const selector = stripComments(rule.selector).replace(/\s+/g, ' ').trim();
  const parts = splitSelectors(selector);
  let parent = rule.parent;
  while (parent && parent.type !== 'rule') {
    if (parent.type === 'atrule' && parent.name === 'scope' && parent.params.startsWith('(')) {
      // A rule inside `@scope (roots)` matches each root's descendants, like `root rule`.
      const roots = splitSelectors(parent.params.slice(1, closingParen(parent.params, 0)));
      return roots.flatMap(scopeRoot => parts.map(part =>
        /:scope|&/.test(part) ? part.replace(/:scope|&/g, scopeRoot) : `${scopeRoot} ${part}`));
    }
    parent = parent.parent;
  }
  if (!parent) return parts;
  return expandedSelectors(parent).flatMap(prefix =>
    parts.map(part => part.includes('&') ? part.replaceAll('&', prefix) : `${prefix} ${part}`),
  );
}

// Cheap early-warning classifier for common retired-rule respellings; the browser sweep in
// tests/ui-c6c-sweep.browser.test.jsx is the authoritative gate.
function hasRetiredControlSelector(selector) {
  const scoped = withRootGroupsSpread(selector).flatMap(spread => spread.split(EDITOR_ROOT).slice(1));
  return scoped.some(part => {
    // What may follow the root in its own compound: classes, ids, attributes and pseudo-classes.
    const descendant = /^(?:[.#][\w-]+|\[[^\]]+\]|:[\w-]+(?:\([^()]*\))?)*(?:\s*>\s*|\s+)(.+)$/.exec(part);
    if (!descendant) return false;
    const subject = descendant[1].replace(/^(?:\*(?:\s*>\s*|\s+))+/, '');
    if (/^\.input-group :is\(\s*(?:input\s*,\s*textarea|textarea\s*,\s*input)\s*\):focus-visible$/.test(subject)) {
      return true;
    }
    return startsWithBareControl(subject);
  });
}

function hasFocusVisibleOutline(blocks, token) {
  return blocks.some(({ selector, body }) => {
    if (!selector.includes(':focus-visible')) return false;
    const matchesSelector = splitSelectors(selector).some(
      part => part.includes(':focus-visible') && part.includes(token),
    );
    if (!matchesSelector) return false;
    return /outline\s*:\s*(?!0\b|none\b)[^;]+/i.test(body);
  });
}

describe('shell stylesheet focus-visible, dark-mode contrast, and ancestor selectors', () => {
  const mainCss = readCss('packages/react/src/styles/main.css');
  const uiRoot = postcss.parse(readCss('packages/react/src/styles/ui.css'));
  const mainBlocks = extractBlocks(mainCss);
  const baseCss = readCss('packages/react/src/styles/editor-base.css');
  const baseBlocks = extractBlocks(baseCss);
  const entry = stripComments(readCss('packages/react/src/styles/index.css'));
  const imports = [...entry.matchAll(/@import\s+(['"])([^'"]+)\1/g)].map(match => match[2]);

  it('bundles each entry sheet once: no product module imports a sheet index.css already carries', () => {
    const styles = resolve(root, 'packages/react/src/styles');
    const bundled = new Set(imports.map(file => resolve(styles, file)));
    const sheetPath = (file, specifier) => specifier.startsWith('@stagecraft/react/styles/')
      ? resolve(styles, specifier.slice('@stagecraft/react/styles/'.length))
      : resolve(dirname(file), specifier);
    const doubled = ['packages/react/src', 'apps/playground/src'].flatMap(directory => {
      const source = resolve(root, directory);
      return readdirSync(source, { recursive: true })
        .filter(file => /\.m?[jt]sx?$/.test(file) && !/\.(test|spec)\.|__tests__/.test(file))
        .map(file => resolve(source, file));
    }).flatMap(file => [...readFileSync(file, 'utf8').matchAll(/\b(?:import|from)\s*\(?\s*(['"])([^'"]+\.css)\1/g)]
      .filter(([, , specifier]) => bundled.has(sheetPath(file, specifier)))
      .map(([, , specifier]) => `${relative(root, file)} imports ${specifier}`));
    expect(imports).toContain('./ui.css');
    expect(doubled).toEqual([]);
  });

  it('ships the shared focus-visible ring and uses it for menu rows', () => {
    const uiCss = readCss('packages/react/src/styles/ui.css');
    expect(uiCss).toContain('.focus-ring');
    expect(uiCss).toContain('outline-color: var(--sc-ring)');
    expect(readFileSync('packages/react/src/ui/menu-parts.jsx', 'utf8')).toContain('focus-ring');
  });

  it.each([
    ['.stagecraft-editor button', true],
    ['.stagecraft-editor > input:focus-visible', true],
    ['.stagecraft-editor :is(.btn, input, select):focus-visible', true],
    [':where(.stagecraft-editor) button', true],
    [':where(.stagecraft-editor, .stagecraft-presentation) button', true],
    [':is(.stagecraft-presentation, .stagecraft-editor) > select', true],
    ['.stagecraft-editor :is(input)[type="text"]', true],
    ['.stagecraft-editor.dark button', true],
    ['.stagecraft-editor#app[data-theme="dark"]:not([data-density]) textarea', true],
    ['.stagecraft-editor input[type="text"]', true],
    ['.stagecraft-editor .input-group :is(input, textarea):focus-visible', true],
    ['.stagecraft-editor .toolbar button', false],
    ['.stagecraft-editor .palette-search > input:focus-visible', false],
    ['.stagecraft-editor button.select', false],
    ['.stagecraft-editor-wrap button', false],
    ['.host button', false],
    [':not(.stagecraft-editor) button', false],
    ['.stagecraft-editor .transition-\\[color\\,box-shadow\\] button', false],
  ])('classifies %s as a retired element-wide control rule: %s', (selector, retired) => {
    expect(hasRetiredControlSelector(selector)).toBe(retired);
  });

  it.each([
    ['@scope (.stagecraft-editor) { button { padding: 0 } }', ['.stagecraft-editor button']],
    ['@scope (.stagecraft-editor) to (.slide) { :scope > input { border: 0 } }', ['.stagecraft-editor > input']],
    ['@media (hover: hover) { .stagecraft-editor { & select { color: red } } }', ['.stagecraft-editor select']],
    ['@scope (.stagecraft-editor, .stagecraft-presentation) { button { padding: 0 } }', ['.stagecraft-editor button', '.stagecraft-presentation button']],
    ['@scope (:where(.stagecraft-editor)) { & > button { padding: 0 } }', [':where(.stagecraft-editor) > button']],
  ])('expands %s to the selectors it matches', (css, expected) => {
    const selectors = [];
    postcss.parse(css).walkRules(rule => {
      if (rule.nodes.some(node => node.type === 'decl')) selectors.push(...expandedSelectors(rule));
    });
    expect(selectors).toEqual(expected);
    expect(selectors.some(hasRetiredControlSelector)).toBe(true);
  });

  it('keeps retired control resets and focus rules out of the editor sheets', () => {
    for (const sheet of imports) {
      const css = readCss(resolve(root, 'packages/react/src/styles', sheet));
      const regressions = [];
      postcss.parse(css).walkRules(rule => {
        const selectors = expandedSelectors(rule);
        if (selectors.some(hasRetiredControlSelector)) regressions.push(selectors.join(', '));
      });
      expect(regressions, sheet).toEqual([]);
    }
  });

  it('leaves native appearance to the browser except on the custom-painted controls', () => {
    const declarations = [];
    for (const sheet of imports) {
      postcss.parse(readCss(resolve(root, 'packages/react/src/styles', sheet))).walkDecls(/^(?:-webkit-|-moz-)?appearance$/, decl => {
        const [target] = splitSelectors(decl.parent.selector).map(part => part.replace(/^\.stagecraft-editor\s+/, ''));
        declarations.push(`${target} { ${decl.prop}: ${decl.value} }`);
      });
    }
    // The only appearance utilities are the ones Settings uses for its custom slider and selects.
    const settingsUtilities = readCss('apps/playground/src/components/views/SettingsView.jsx')
      .match(/\[?-?[\w-]*appearance[\w:-]*\]?/g)
      .filter(token => /[-[]/.test(token))
      .map(token => {
        const declaration = token.startsWith('[') ? token.slice(1, -1).replace(':', ': ') : token.replace(/-(?=[^-]*$)/, ': ');
        return `.${token.replace(/[[\]:]/g, '\\$&')} { ${declaration} }`;
      });
    expect(new Set(settingsUtilities).size).toBe(2);
    expect(declarations.sort()).toEqual([
      ...new Set(settingsUtilities),
      '.range-thumb::-webkit-slider-thumb { -webkit-appearance: none }',
      '.range-thumb::-webkit-slider-thumb { appearance: none }',
      '.select-field-control { -webkit-appearance: none }',
      '.select-field-control { appearance: none }',
      '.stagecraft-presentation-inline-editor { appearance: none }',
    ].sort());
  });

  it('suppresses the palette input outline for any focused child input', () => {
    const nested = [];
    uiRoot.walkRules(rule => {
      if (rule.parent.type === 'rule' && rule.parent.selector.includes('.palette-search')) {
        nested.push([rule.selector, rule.nodes.map(String).join('; ')]);
      }
    });
    expect(nested).toContainEqual(['& > input:focus-visible', 'outline-style: none']);
    expect(nested.filter(([selector]) => selector.includes('[role='))).toEqual([]);
  });

  it('imports the retained base and limits it to sizing, selection and the spinner', () => {
    expect(imports).toContain('./editor-base.css');
    const rules = baseBlocks.flatMap(({ selector, body }) =>
      splitSelectors(selector).map(part => [
        part.replace(/\s+/g, ' '),
        body.replace(/\s+/g, ' ').replace(/\s*([:;])\s*/g, '$1'),
      ]),
    );
    expect(rules.sort()).toEqual([
      ['.stagecraft-editor *', 'box-sizing:border-box;'],
      ['.stagecraft-editor *::after', 'box-sizing:border-box;'],
      ['.stagecraft-editor *::before', 'box-sizing:border-box;'],
      ['.stagecraft-editor ::selection', 'background:var(--accent-wash);'],
    ]);
    const uncommentedBase = stripComments(baseCss);
    const atRules = [];
    postcss.parse(uncommentedBase).walkAtRules(rule => { atRules.push([rule.name, rule.params]); });
    expect(atRules).toEqual([['keyframes', 'stagecraft-spin']]);
    expect(uncommentedBase).toMatch(/@keyframes\s+stagecraft-spin\s*\{/);
  });

  it('supports ancestor [data-theme="dark"] and [data-density] selectors only when the editor has no own attribute', () => {
    expect(mainCss).toContain('[data-theme="dark"] .stagecraft-editor:not([data-theme])');
    expect(mainCss).toContain('[data-density="compact"] .stagecraft-editor:not([data-density])');
    expect(mainCss).toContain('[data-density="cozy"] .stagecraft-editor:not([data-density])');
  });

  it('uses theme-aware contrast for accent fills and theme picker borders', () => {
    // The accent fill moved to the shadcn Button's primary variant, which uses the darker filled-control
    // accent (bg-primary-strong) with a white label so the pairing clears 4.5:1; --sc-primary itself stays
    // the ring/underline colour.
    // alias --accent / --accent-ink — so the contrast contract is asserted where it now lives.
    const buttonSource = readFileSync('packages/react/src/ui/button.jsx', 'utf8');
    expect(buttonSource).toContain('bg-primary-strong text-white');
    const tokens = readFileSync('packages/react/src/ui/tokens.css', 'utf8');
    // A3: the alias carries the palette as a fallback; the token is what matters.
    expect(tokens).toMatch(/--sc-primary-foreground: var\(--accent-ink[,)]/);

    const themeSw = extractBlocks(readCss('packages/react/src/styles/ui.css'))
      .find(b => b.selector.includes('.stagecraft-editor .theme-sw'));
    expect(themeSw?.body).toMatch(/border-width:\s*1px/);
    expect(themeSw?.body).toMatch(/border-color:\s*oklch\(1 0 0 \/ 0\.18\)/);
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
    // `.input-group`, `.seg`, `.cell-input`, and `.inspector-body` moved to utilities in Primitives /
    // inspector/classes.js / InspectorBody and are verified at computed density heights in ui-inspector.browser.test.jsx.
    // The format bar's controls are verified at computed density sizes in ui-c6b-chrome.browser.test.jsx.
    // The inspector tab strip moved to utilities (h-8, accent underline); its height is asserted on the
    // component below. `.pane-header` and `.pane-section` moved to `@utility` in theme-inline.css (C6a)
    // and are verified at computed density heights in ui-c6a-chrome.browser.test.jsx.
    expect(readFileSync('packages/react/src/components/editor/inspector/InspectorBody.jsx', 'utf8')).toContain('border-b-2');
    const themeInline = readCss('packages/react/tailwind/theme-inline.css');
    const paneHeaderMatch = themeInline.match(/@utility pane-header\s*\{[\s\S]*?\n\}/);
    expect(paneHeaderMatch?.[0]).toContain('var(--ctrl-h-lg)');
    const paneSectionMatch = themeInline.match(/@utility pane-section\s*\{[\s\S]*?\n\}/);
    expect(paneSectionMatch?.[0]).toContain('padding-block-start: 10px');
    expect(paneSectionMatch?.[0]).toContain('padding-block-end: 10px');
    expect(paneSectionMatch?.[0]).toContain('padding-inline-start: 0');
    expect(paneSectionMatch?.[0]).toContain('padding-inline-end: 0');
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

  it('replaces shell border-radius literals (3/4/5/6/8/10/12px) with --radius tokens in main.css', () => {
    const disallowed = /\bborder-radius\s*:\s*(3|4|5|6|8|10|12)px\b/;
    for (const { selector, body } of mainBlocks) {
      expect(body, `hardcoded border-radius in ${selector}`).not.toMatch(disallowed);
    }
  });
});

describe('the editor on a touch screen', () => {
  // A tap on a button's label must press the button, not start selecting the label (iOS selects text under a
  // press that lingers): the editor's chrome is not selectable on a touch screen. The text being edited on the
  // slide is, or the caret could not be placed.
  const touch = [];
  const sheet = postcss.parse(readCss('packages/react/src/styles/main.css'));
  sheet.walkAtRules('media', (media) => {
    if (/pointer:\s*coarse/.test(media.params)) media.walkRules((rule) => touch.push(rule));
  });
  const declared = (selector, prop) => touch
    .filter((rule) => rule.selectors.includes(selector))
    .flatMap((rule) => rule.nodes)
    .find((d) => d.prop === prop)?.value;

  it('makes the chrome unselectable and keeps the callout menu off it', () => {
    expect(declared('.stagecraft-editor', 'user-select')).toBe('none');
    expect(declared('.stagecraft-editor', '-webkit-user-select')).toBe('none');
    expect(declared('.stagecraft-editor', '-webkit-touch-callout')).toBe('none');
  });

  it('keeps the text being edited selectable', () => {
    expect(declared('.stagecraft-editor [contenteditable="true"]', 'user-select')).toBe('text');
    expect(declared('.stagecraft-editor [contenteditable="true"]', '-webkit-user-select')).toBe('text');
  });

  // The text typed on the slide is the user's: it can be selected, and a long press offers Paste.
  it.each(['.table-cell-field', '.text-box-field'])('keeps text selectable in %s, with its Paste menu', (field) => {
    const selector = `.stagecraft-editor ${field}`;
    expect(declared(selector, 'user-select')).toBe('text');
    expect(declared(selector, '-webkit-user-select')).toBe('text');
    expect(declared(selector, '-webkit-touch-callout')).toBe('default');
  });

  // The Touch density (Figma: Density collection, Touch mode) is chosen by the input, not by the window: a finger
  // needs a 44 px control on a phone and on an iPad held landscape alike, and a narrow desktop window keeps its own.
  const TOUCH = {
    '--ctrl-h': '44px', '--ctrl-h-sm': '36px', '--ctrl-h-lg': '52px',
    '--topbar-h': '48px', '--toolbar-h': '48px', '--statusbar-h': '48px',
    '--left-w': '240px', '--right-w': '312px', '--pane-pad': '16px 16px', '--swatch-gap': '16px',
  };
  // Every way the editor root can be written, so the Touch sizes win over a Compact or Cozy choice made on the
  // root itself (0,2,0) or on an ancestor (0,3,0): each selector ties the density block's and comes after it.
  const TOUCH_SELECTOR = ['.stagecraft-editor', '.stagecraft-editor[data-density]', '[data-density] .stagecraft-editor:not([data-density])'];
  const touchDensity = () => touch.find((rule) => rule.nodes.some((d) => d.prop === '--ctrl-h'));

  it('sizes every control for a finger', () => {
    const rule = touchDensity();
    expect(rule?.selectors).toEqual(TOUCH_SELECTOR);
    expect(Object.fromEntries(rule.nodes.filter((d) => d.type === 'decl').map((d) => [d.prop, d.value]))).toEqual(TOUCH);
  });

  it('overrides a Compact or Cozy density chosen on the editor or around it', () => {
    const order = [];
    sheet.walkRules((rule) => order.push(rule));
    const densities = order.filter((rule) => rule.selectors.some((s) => s.includes('[data-density="')));
    expect(densities.length).toBe(2);
    for (const density of densities) expect(order.indexOf(touchDensity())).toBeGreaterThan(order.indexOf(density));
  });

  it('gives the phone layout the same top bar on any pointer', () => {
    const host = postcss.parse(readCss('apps/playground/src/host.css'));
    const bars = [];
    host.walkDecls('--topbar-h', (d) => bars.push(d.value));
    expect(bars).toEqual([TOUCH['--topbar-h']]);
  });

  // Safari on an iPhone and an iPad zooms the page when a focused field's text is under 16 px. The rule
  // out-specifies a field's own size class; a size set inline would still win.
  it('gives every field in the app 16 px text on a touch screen', () => {
    const rules = [];
    postcss.parse(readCss('apps/playground/src/host.css')).walkAtRules('media', (media) => {
      if (/pointer:\s*coarse/.test(media.params)) media.walkRules((rule) => rules.push(rule));
    });
    const rule = rules.find((r) => r.selectors.includes('.app.stagecraft-editor :is(input, select, textarea)'));
    expect(rule?.nodes.find((d) => d.prop === 'font-size')?.value).toBe('16px');
  });

  it('draws a large button at the large control height', () => {
    const tokens = readCss('packages/react/src/ui/tokens.css');
    expect(tokens).toContain('--sc-control-h-lg: var(--ctrl-h-lg, 32px)');
    expect(readCss('packages/react/src/ui/button.jsx')).toContain("md: 'h-[var(--sc-control-h-lg)]");
  });
});

describe('hover styles on a touch screen', () => {
  // A touch screen has no hover, but after a tap Safari keeps :hover on the element under the lifted finger, and a
  // following tap there could be taken as hover and not click (End right after Present, which sit at the same spot
  // on a phone). Every hover style applies only where the device can hover, as Tailwind's own hover variant does.
  const projectCss = (dir) => readdirSync(resolve(root, dir), { recursive: true })
    .filter((file) => file.endsWith('.css'))
    .map((file) => `${dir}/${file}`);
  const sheets = [...projectCss('packages/react/src'), ...projectCss('packages/react/tailwind'), ...projectCss('apps/playground/src')];
  it('finds the stylesheets it guards', () => {
    expect(sheets).toEqual(expect.arrayContaining(['packages/react/src/styles/slides.css', 'packages/react/tailwind/theme-inline.css', 'apps/playground/src/host.css']));
  });
  it.each(sheets)('keeps every :hover rule in %s under @media (hover: hover)', (sheet) => {
    const loose = [];
    postcss.parse(readCss(sheet)).walkRules((rule) => {
      if (!/:hover\b/.test(rule.selector)) return;
      let guarded = false;
      for (let node = rule.parent; node; node = node.parent) {
        if (node.type === 'atrule' && node.name === 'media' && /\(hover:\s*hover\)/.test(node.params)) guarded = true;
      }
      if (!guarded) loose.push(rule.selector.replace(/\s+/g, ' ').slice(0, 120));
    });
    expect(loose).toEqual([]);
  });
});
